// Mü rules engine for 4 players (revised edition, HeidelBÄR 2024). Pure data,
// no DOM: the page and the tests drive it. Seats run clockwise from 0.
//
// Guesses where the rulebook is silent are marked GUESS.

export const COLORS = Object.freeze(['green', 'yellow', 'purple', 'blue', 'red']);
export const PLAYERS = 4;

/**
 * Card points (the dots on each card): 1s and 9s score 0, 6s and 7s score 2,
 * every other card 1. Each color totals 12, the deck 60.
 * Read off the card art in the rulebook (page 1 and 7) and the card list.
 */
export const cardPoints = n => (n === 1 || n === 9 ? 0 : n === 6 || n === 7 ? 2 : 1);

/** 60 cards: 5 colors × 0–9, with two 1s and two 7s in each color. */
export function makeDeck() {
  const deck = [];
  for (let color = 0; color < COLORS.length; color += 1) {
    for (const n of [0, 1, 1, 2, 3, 4, 5, 6, 7, 7, 8, 9]) {
      deck.push({id: `${COLORS[color]}-${n}-${deck.filter(c => c.color === color && c.n === n).length}`, color, n, points: cardPoints(n)});
    }
  }
  return deck;
}

/** Crown team goal for 4 players: 30 for 1 card up to 58 for 15 (classic scoring overview, turquoise tokens). */
export const teamGoal = displayed => 28 + 2 * displayed;
/**
 * Trump bonus printed on the trump tokens: color 10, the doubled numbers
 * (1 and 7) 20, every other number 30, no-trump 40 (HeidelBÄR's
 * classic-vs-new comparison and the classic scoring overview).
 */
export const trumpBonus = trump => (!trump || trump.type === 'none' ? 40 : trump.type === 'color' ? 10 : trump.value === 1 || trump.value === 7 ? 20 : 30);

export function shuffle(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const next = seat => (seat + 1) % PLAYERS;

/** Start a hand. The dealer opens the auction. */
export function newHand({dealer = 0, random = Math.random, deck} = {}) {
  const cards = deck ?? shuffle(makeDeck(), random);
  const per = cards.length / PLAYERS;
  return {
    dealer,
    phase: 'auction',
    turn: dealer,
    hands: Array.from({length: PLAYERS}, (_, i) => cards.slice(i * per, (i + 1) * per)),
    display: Array.from({length: PLAYERS}, () => []),
    passes: 0,
    bids: null,
    crown: null,
    shield: null,
    trumps: {major: null, minor: null},
    partner: null,
    trick: [],
    leader: null,
    won: Array.from({length: PLAYERS}, () => []),
    lastTrick: null,
    log: []
  };
}

const say = (state, entry) => state.log.push(entry);
export const holding = (state, seat) => [...state.hands[seat], ...state.display[seat]];
/** Cards a seat has revealed: live during the auction, fixed once it ends (displayed cards get played later). */
export const bid = (state, seat) => (seat === null ? 0 : state.bids ? state.bids[seat] : state.display[seat].length);

/* ---------------- Auction ---------------- */

/**
 * Reveal cards from hand into the display, then move the Crown and Shield
 * the way the rulebook describes.
 */
export function reveal(state, seat, ids) {
  if (state.phase !== 'auction' || state.turn !== seat) throw new Error('Not your turn to bid.');
  if (!ids.length) throw new Error('Reveal at least one card, or pass.');
  for (const id of ids) {
    const index = state.hands[seat].findIndex(card => card.id === id);
    if (index < 0) throw new Error(`Card ${id} is not in hand.`);
    state.display[seat].push(...state.hands[seat].splice(index, 1));
  }
  const total = state.display[seat].length;
  const before = {crown: state.crown, shield: state.shield};
  if (state.crown === null) state.crown = seat;
  else if (seat === state.crown) { /* the Crown raising its own bid keeps the Crown */ }
  else if (total > bid(state, state.crown)) { state.shield = state.crown; state.crown = seat; }
  else if (seat === state.shield) { /* already the Shield */ }
  else if (state.shield === null || total > bid(state, state.shield)) state.shield = seat;
  say(state, {type: 'reveal', seat, count: ids.length, total, became: state.crown === seat && before.crown !== seat ? 'crown' : state.shield === seat && before.shield !== seat ? 'shield' : null});
  state.passes = 0;
  state.turn = next(seat);
  return state;
}

export function pass(state, seat) {
  if (state.phase !== 'auction' || state.turn !== seat) throw new Error('Not your turn to bid.');
  state.passes += 1;
  say(state, {type: 'pass', seat});
  state.turn = next(seat);
  if (state.passes >= PLAYERS) endAuction(state);
  return state;
}

function endAuction(state) {
  state.bids = state.display.map(pile => pile.length);
  if (state.crown === null) {
    state.phase = 'redeal';      // nobody revealed: shuffle and deal again
    return;
  }
  say(state, {type: 'auction-end', crown: state.crown, shield: state.shield});
  if (state.shield === null) {
    // Only one player revealed: no Shield, no Shield trump.
    state.trumps.minor = {type: 'none'};
    state.phase = 'trump-crown';
    state.turn = state.crown;
  } else {
    state.phase = 'trump-shield';
    state.turn = state.shield;
  }
}

/* ---------------- Trumps ---------------- */

export const sameTrump = (a, b) => Boolean(a && b && a.type === b.type && a.value === b.value);
/** Trump choices for a seat: colors and numbers in its display, or no-trump. */
export function trumpOptions(state, seat) {
  const options = [];
  const seen = new Set();
  for (const card of state.display[seat]) {
    for (const option of [{type: 'color', value: card.color}, {type: 'number', value: card.n}]) {
      const key = `${option.type}:${option.value}`;
      if (!seen.has(key)) { seen.add(key); options.push(option); }
    }
  }
  options.sort((a, b) => (a.type === b.type ? a.value - b.value : a.type === 'color' ? -1 : 1));
  options.push({type: 'none'});
  // GUESS: the Crown may not pick the exact trump the Shield already took
  // (no-trump excepted).
  const taken = state.phase === 'trump-crown' ? state.trumps.minor : null;
  return options.filter(option => option.type === 'none' || !sameTrump(option, taken));
}

export function chooseTrump(state, seat, trump) {
  const legal = trumpOptions(state, seat).some(option => option.type === trump.type && (option.type === 'none' || option.value === trump.value));
  if (state.turn !== seat || !legal) throw new Error('That trump cannot be chosen.');
  if (state.phase === 'trump-shield') {
    state.trumps.minor = trump;
    say(state, {type: 'trump', seat, role: 'minor', trump});
    state.phase = 'trump-crown';
    state.turn = state.crown;
  } else if (state.phase === 'trump-crown') {
    state.trumps.major = trump;
    say(state, {type: 'trump', seat, role: 'major', trump});
    state.phase = 'partner';
  } else throw new Error('Not choosing trumps now.');
  return state;
}

/* ---------------- Partner ---------------- */

export const partnerOptions = state => [0, 1, 2, 3].filter(seat => seat !== state.crown && seat !== state.shield);
export function choosePartner(state, seat, partner) {
  if (state.phase !== 'partner' || seat !== state.crown || !partnerOptions(state).includes(partner)) throw new Error('That partner cannot be chosen.');
  state.partner = partner;
  say(state, {type: 'partner', seat, partner});
  state.phase = 'play';
  state.leader = state.crown;
  state.turn = state.crown;
  return state;
}
export const crownTeam = state => [state.crown, state.partner].filter(seat => seat !== null);
export const teamOf = (state, seat) => (crownTeam(state).includes(seat) ? 'crown' : 'shield');

/* ---------------- Tricks ---------------- */

const matches = (trump, card) => Boolean(trump && ((trump.type === 'color' && trump.value === card.color) || (trump.type === 'number' && trump.value === card.n)));
/** 3 super (both trumps), 2 major, 1 minor, 0 not a trump. */
export function trumpTier(state, card) {
  const major = matches(state.trumps.major, card);
  const minor = matches(state.trumps.minor, card);
  return major && minor ? 3 : major ? 2 : minor ? 1 : 0;
}
/** What a card follows: 'trump', or its color (trumps leave their color suit). */
export const suitOf = (state, card) => (trumpTier(state, card) ? 'trump' : card.color);

export function legalCards(state, seat) {
  const cards = holding(state, seat);
  if (!state.trick.length) return cards;
  const led = suitOf(state, state.trick[0].card);
  const follow = cards.filter(card => suitOf(state, card) === led);
  return follow.length ? follow : cards;
}

/** Index of the winning play: highest trump (tier, then number), else highest of the led color; first played wins ties. */
export function trickWinner(state, trick = state.trick) {
  const led = suitOf(state, trick[0].card);
  const rank = ({card}) => {
    const tier = trumpTier(state, card);
    if (tier) return 100 + tier * 10 + card.n;
    return suitOf(state, card) === led ? card.n : -1;
  };
  let best = 0;
  trick.forEach((play, i) => { if (rank(play) > rank(trick[best])) best = i; });
  return best;
}

export function playCard(state, seat, id) {
  if (state.phase !== 'play' || state.turn !== seat) throw new Error('Not your turn to play.');
  const card = legalCards(state, seat).find(c => c.id === id);
  if (!card) throw new Error('That card must not be played now.');
  for (const pile of [state.hands[seat], state.display[seat]]) {
    const index = pile.indexOf(card);
    if (index >= 0) pile.splice(index, 1);
  }
  state.trick.push({seat, card});
  if (state.trick.length < PLAYERS) {
    state.turn = next(seat);
    return state;
  }
  const winner = state.trick[trickWinner(state)].seat;
  state.won[winner].push(...state.trick.map(play => play.card));
  state.lastTrick = {plays: state.trick, winner};
  say(state, {type: 'trick', winner, plays: state.trick});
  state.trick = [];
  state.leader = winner;
  state.turn = winner;
  if (state.hands.every(hand => !hand.length) && state.display.every(pile => !pile.length)) {
    state.phase = 'scored';
    state.score = scoreHand(state);
  }
  return state;
}

/* ---------------- Scoring ---------------- */

export function scoreHand(state) {
  const cardScore = state.won.map(pile => pile.reduce((sum, card) => sum + card.points, 0));
  const crownSeats = crownTeam(state);
  const crownPoints = crownSeats.reduce((sum, seat) => sum + cardScore[seat], 0);
  const goal = teamGoal(bid(state, state.crown));
  const winner = crownPoints >= goal ? 'crown' : 'shield';
  const leader = winner === 'crown' ? state.crown : state.shield;
  const rows = [0, 1, 2, 3].map(seat => {
    const onWinningTeam = teamOf(state, seat) === winner && leader !== null;
    const bidBonus = onWinningTeam ? bid(state, leader) * (winner === 'crown' ? 10 : 5) : 0;
    const bonus = onWinningTeam ? trumpBonus(winner === 'crown' ? state.trumps.major : state.trumps.minor) : 0;
    return {seat, cards: cardScore[seat], bidBonus, trumpBonus: bonus, total: cardScore[seat] + bidBonus + bonus};
  });
  return {goal, crownPoints, winner, rows};
}
