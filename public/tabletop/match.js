// A match: one game being played at one table. Runs in the browser (local
// play against bots) and on the server (online play) with the same code.
//
// The game module owns the rules (see docs/tabletop-architecture.md); a match
// owns the table: the state, its random generator, the seats, the move list,
// and the bots. Nothing outside reads the state directly: each seat sees a
// frame built from game.view(), which hides what that seat must not know.

import {createRandom, newSeed} from './random.js';

export class MatchError extends Error {
  /** code: 'turn' | 'stale' | 'illegal' | 'seat' | 'closed' */
  constructor(code, message) {
    super(message);
    this.name = 'MatchError';
    this.code = code;
  }
}

const FUNCTIONS = ['setup', 'actors', 'apply', 'view', 'bot'];

/** Throw unless game looks like a game module. */
export function checkGame(game) {
  if (!game || typeof game !== 'object') throw new TypeError('A game must be an object.');
  if (typeof game.id !== 'string' || !/^[a-z0-9-]+$/.test(game.id)) throw new TypeError('A game needs an id of lowercase letters, digits and dashes.');
  if (typeof game.title !== 'string') throw new TypeError(`Game ${game.id} needs a title.`);
  const {min, max} = game.seats ?? {};
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min) throw new TypeError(`Game ${game.id} needs seats {min, max}.`);
  for (const name of FUNCTIONS) if (typeof game[name] !== 'function') throw new TypeError(`Game ${game.id} needs a ${name}() function.`);
  if (game.result !== undefined && typeof game.result !== 'function') throw new TypeError(`Game ${game.id}: result must be a function.`);
  return game;
}

const BOT_CAP = 100_000;

export class Match {
  #state;
  #rng;              // saved 32-bit state of the game's random generator
  #bots;             // the bots' own generator, never touches the game's
  #botMemory;
  #moves = [];
  #listeners = new Map();   // seat (or null) -> Set of callbacks
  #timer = null;
  #autoplay;
  #botsRunning = false;

  /**
   * seats: [{kind: 'human' | 'bot', name?}] (a bare 'human' / 'bot' string works too).
   * moves: [{seat, move}] already played, replayed before the match goes live.
   * botDelay: ms before a bot moves; 0 plays bots synchronously.
   */
  constructor(game, {id = null, seats, seed = newSeed(), options = {}, botDelay = 700, moves = [], autoplay = true} = {}) {
    this.game = checkGame(game);
    if (!Array.isArray(seats) || seats.length < game.seats.min || seats.length > game.seats.max) {
      throw new MatchError('seat', `${game.title} takes ${game.seats.min}–${game.seats.max} seats.`);
    }
    this.id = id;
    this.seed = seed >>> 0;
    this.options = structuredClone(options ?? {});
    this.botDelay = botDelay;
    this.closed = false;
    this.seq = 0;
    this.seats = seats.map((seat, i) => {
      const kind = typeof seat === 'string' ? seat : seat?.kind;
      if (kind !== 'human' && kind !== 'bot') throw new MatchError('seat', `Seat ${i} must be 'human' or 'bot'.`);
      const name = typeof seat === 'object' && typeof seat.name === 'string' ? seat.name : null;
      return {kind, name, joined: kind === 'bot'};
    });
    const random = createRandom(this.seed);
    this.#state = game.setup({seats: this.seats.length, random, options: structuredClone(this.options)});
    this.#rng = random.state();
    this.#bots = createRandom(this.seed ^ 0x9e3779b9);
    this.#botMemory = this.seats.map(() => ({}));
    this.#autoplay = false;
    for (const {seat, move} of moves) this.#commit(seat, move);
    this.#autoplay = autoplay;
    this.#schedule();
  }

  /** Seats whose move the game is waiting for. */
  get actors() {
    return this.result ? [] : [...this.game.actors(this.#state)];
  }

  get result() {
    return this.game.result?.(this.#state) ?? null;
  }

  /** Every human seat has someone sitting in it. */
  get full() {
    return this.seats.every(seat => seat.joined);
  }

  /** What one seat sees (seat null: a spectator). Plain JSON, safe to send. */
  frame(seat = null) {
    const you = Number.isInteger(seat) && seat >= 0 && seat < this.seats.length ? seat : null;
    return {
      id: this.id,
      game: this.game.id,
      seq: this.seq,
      you,
      seats: this.seats.map(({kind, name, joined}) => ({kind, name, joined})),
      actors: this.actors,
      view: structuredClone(this.game.view(this.#state, you)),
      result: structuredClone(this.result)
    };
  }

  /** Call fn with every new frame for seat; fn is called once right away. Returns an unsubscribe function. */
  subscribe(seat, fn) {
    const key = Number.isInteger(seat) ? seat : null;
    if (!this.#listeners.has(key)) this.#listeners.set(key, new Set());
    this.#listeners.get(key).add(fn);
    fn(this.frame(key));
    return () => this.#listeners.get(key)?.delete(fn);
  }

  /** Take an empty human seat. */
  join(seat) {
    if (this.closed) throw new MatchError('closed', 'This match is over.');
    const place = this.seats[seat];
    if (!place || place.kind !== 'human') throw new MatchError('seat', 'There is no such human seat.');
    if (place.joined) throw new MatchError('seat', 'That seat is taken.');
    place.joined = true;
    this.#notify();
    this.#schedule();
    return seat;
  }

  /** The first human seat nobody has taken, or null. */
  openSeat() {
    const index = this.seats.findIndex(seat => !seat.joined);
    return index < 0 ? null : index;
  }

  /**
   * Play a move for seat. seq, when given, must be the seq of the frame the
   * player acted on, so a move made on an outdated table is refused.
   * Returns the new seq.
   */
  submit(seat, move, {seq} = {}) {
    if (this.closed) throw new MatchError('closed', 'This match is over.');
    if (!this.seats[seat]) throw new MatchError('seat', 'There is no such seat.');
    if (seq !== undefined && seq !== null && seq !== this.seq) throw new MatchError('stale', 'The table changed; look again.');
    if (!this.full) throw new MatchError('turn', 'Waiting for everyone to sit down.');
    if (!this.actors.includes(seat)) throw new MatchError('turn', 'It is not your turn.');
    this.#commit(seat, move);
    return this.seq;
  }

  close() {
    this.closed = true;
    clearTimeout(this.#timer);
    this.#timer = null;
    this.#listeners.clear();
  }

  /** Everything needed to replay this match exactly. */
  record() {
    return {
      game: this.game.id,
      seed: this.seed,
      options: structuredClone(this.options),
      seats: this.seats.map(({kind, name}) => ({kind, name})),
      moves: structuredClone(this.#moves)
    };
  }

  /** Rebuild a match from record(); bots stay still. */
  static replay(game, record) {
    const match = new Match(game, {seats: record.seats, seed: record.seed, options: record.options, moves: record.moves, autoplay: false});
    for (const seat of match.seats) seat.joined = true;
    return match;
  }

  /**
   * Apply a move to a copy of the state with a generator rebuilt from the
   * saved one; keep both only if the game accepted the move. A refused move
   * leaves the table and the dice exactly as they were.
   */
  #commit(seat, move) {
    let copy;
    try {
      copy = structuredClone(move);
    } catch {
      throw new MatchError('illegal', 'A move must be plain data.');
    }
    const random = createRandom(this.#rng);
    const next = structuredClone(this.#state);
    try {
      this.game.apply(next, seat, copy, {random});
    } catch (error) {
      if (error instanceof MatchError) throw error;
      throw new MatchError('illegal', error?.message || 'That move is not allowed.');
    }
    this.#state = next;
    this.#rng = random.state();
    this.seq += 1;
    this.#moves.push({seat, move: structuredClone(move)});
    if (this.#autoplay) {
      this.#notify();
      this.#schedule();
    }
  }

  #notify() {
    for (const [seat, fns] of this.#listeners) {
      if (!fns.size) continue;
      const frame = this.frame(seat);
      for (const fn of fns) {
        try { fn(frame); } catch (error) { console.error(error); }
      }
    }
  }

  #botSeat() {
    if (this.closed || !this.full) return null;
    const seat = this.actors.find(actor => this.seats[actor]?.kind === 'bot');
    return seat === undefined ? null : seat;
  }

  #playBot(seat) {
    const view = structuredClone(this.game.view(this.#state, seat));
    const move = this.game.bot(view, seat, {random: this.#bots, memory: this.#botMemory[seat]});
    this.#commit(seat, move);
  }

  #schedule() {
    if (!this.#autoplay || this.#timer || this.#botsRunning) return;
    if (this.botDelay === 0) {
      this.#botsRunning = true;
      try {
        for (let count = 0, seat; (seat = this.#botSeat()) !== null; count += 1) {
          if (count >= BOT_CAP) throw new Error(`Bots made ${BOT_CAP} moves without stopping.`);
          this.#playBot(seat);
        }
      } finally {
        this.#botsRunning = false;
      }
      return;
    }
    if (this.#botSeat() === null) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      const seat = this.#botSeat();
      if (seat === null) return;
      try {
        this.#playBot(seat);
      } catch (error) {
        // A bot that breaks the rules is a bug in the game module; stop the bots, keep the table.
        console.error(`Bot at seat ${seat} failed:`, error);
        this.botError = error.message;
      }
    }, this.botDelay);
    this.#timer.unref?.();
  }
}
