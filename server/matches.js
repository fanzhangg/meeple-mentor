// Online matches: the same Match class the browser uses, kept in memory and
// streamed to each seat over SSE. One process holds every match (Render's free
// plan runs a single instance), so a restart ends them all.
//
// A seat token proves which seat a request speaks for. It is only ever sent in
// the Authorization header, never in a URL, so it stays out of logs and links.
import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {Match, MatchError, checkGame} from '../public/tabletop/match.js';

const GAME_ID = /^[a-z0-9-]+$/;
const ROUTE = /^\/api\/matches(?:\/([A-Za-z0-9_-]{6,32})(?:\/(join|events|moves))?)?$/;
const STATUS = {stale: 409, turn: 409, seat: 409, illegal: 400, closed: 410};

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const token = () => randomBytes(24).toString('base64url');
const matchId = () => randomBytes(6).toString('base64url');

export function createMatchService({gamesDir, botDelay = 700, maxMatches = 500, idleMs = 3 * 60 * 60 * 1000, heartbeatMs = 15_000, now = Date.now} = {}) {
  const games = new Map();
  const tables = new Map();   // id -> {match, tokens: Map(token -> seat), streams: Set, touched}

  async function loadGame(id) {
    if (typeof id !== 'string' || !GAME_ID.test(id)) return null;
    if (!games.has(id)) {
      const file = path.join(gamesDir, id, 'game.js');
      if (!existsSync(file)) return null;
      const module = await import(pathToFileURL(file).href);
      games.set(id, checkGame(module.default));
    }
    return games.get(id);
  }

  /** Forget matches nobody has watched or touched for a while. */
  function sweep() {
    for (const [id, table] of tables) {
      if (!table.streams.size && now() - table.touched > idleMs) {
        table.match.close();
        tables.delete(id);
      }
    }
  }
  const sweeper = setInterval(sweep, 10 * 60 * 1000);
  sweeper.unref?.();

  const parse = async readBody => {
    try {
      const body = await readBody();
      return body ? JSON.parse(body) : {};
    } catch {
      throw new HttpError(400, 'The request body must be JSON.');
    }
  };

  function seatOf(req, table, {required}) {
    const header = req.headers.authorization ?? '';
    const match = /^Bearer ([A-Za-z0-9_-]+)$/.exec(header);
    if (!match) {
      if (required || header) throw new HttpError(401, 'A seat token is required.');
      return null;
    }
    const seat = table.tokens.get(match[1]);
    if (seat === undefined) throw new HttpError(401, 'That seat token is not valid for this match.');
    return seat;
  }

  const summary = (id, {match}) => {
    const frame = match.frame(null);
    return {id, game: match.game.id, title: match.game.title, seq: frame.seq, seats: frame.seats, open: frame.seats.flatMap((seat, i) => (seat.joined ? [] : [i])), result: frame.result};
  };

  function claim(id, table, seat) {
    table.match.join(seat);
    const secret = token();
    table.tokens.set(secret, seat);
    table.touched = now();
    return {...summary(id, table), seat, token: secret};
  }

  async function create(req, res, {readBody, json}) {
    const body = await parse(readBody);
    const game = await loadGame(body.game);
    if (!game) throw new HttpError(404, 'No such game.');
    const seats = body.seats;
    if (!Array.isArray(seats) || !seats.every(kind => kind === 'human' || kind === 'bot')) throw new HttpError(400, "seats must be a list of 'human' and 'bot'.");
    if (!seats.includes('human')) throw new HttpError(400, 'A match needs at least one human seat.');
    if (body.options !== undefined && (typeof body.options !== 'object' || body.options === null || Array.isArray(body.options))) throw new HttpError(400, 'options must be an object.');
    sweep();
    if (tables.size >= maxMatches) throw new HttpError(503, 'Too many matches are running; try again later.');
    let id = matchId();
    while (tables.has(id)) id = matchId();
    let match;
    try {
      match = new Match(game, {id, seats: seats.map(kind => ({kind})), options: body.options ?? {}, botDelay});
    } catch (error) {
      throw new HttpError(400, error.message, error.code);
    }
    const table = {match, tokens: new Map(), streams: new Set(), touched: now()};
    tables.set(id, table);
    return json(res, 201, claim(id, table, match.openSeat()));
  }

  function events(req, res, id, table) {
    const seat = seatOf(req, table, {required: false});
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no'
    });
    res.flushHeaders?.();
    const stream = {};
    table.streams.add(stream);
    const unsubscribe = table.match.subscribe(seat, frame => {
      if (!res.destroyed && !res.writableEnded) res.write(`event: frame\ndata: ${JSON.stringify(frame)}\n\n`);
    });
    const heartbeat = setInterval(() => {
      if (!res.destroyed) res.write(': keep-alive\n\n');
    }, heartbeatMs);
    heartbeat.unref?.();
    res.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      table.streams.delete(stream);
      table.touched = now();
    });
  }

  async function handle(req, res, url, {readBody, json}) {
    const route = ROUTE.exec(url.pathname);
    if (!route) return false;
    const [, id, action] = route;
    try {
      if (!id) {
        if (req.method !== 'POST') throw new HttpError(405, 'Use POST to start a match.');
        return await create(req, res, {readBody, json});
      }
      const table = tables.get(id);
      if (!table) throw new HttpError(404, 'No such match. It may have ended when the server restarted.');
      if (!action && req.method === 'GET') return json(res, 200, summary(id, table));
      if (action === 'events' && req.method === 'GET') return events(req, res, id, table);
      if (action === 'join' && req.method === 'POST') {
        const body = await parse(readBody);
        const seat = body.seat ?? table.match.openSeat();
        if (seat === null) throw new HttpError(409, 'Every seat is taken.', 'seat');
        if (!Number.isInteger(seat)) throw new HttpError(400, 'seat must be a seat number.');
        return json(res, 200, claim(id, table, seat));
      }
      if (action === 'moves' && req.method === 'POST') {
        const seat = seatOf(req, table, {required: true});
        const body = await parse(readBody);
        if (!body.move || typeof body.move !== 'object') throw new HttpError(400, 'Send {move, seq}.');
        const seq = table.match.submit(seat, body.move, {seq: body.seq});
        table.touched = now();
        return json(res, 200, {seq});
      }
      throw new HttpError(405, 'Method not allowed.');
    } catch (error) {
      if (error instanceof MatchError) return json(res, STATUS[error.code] ?? 400, {error: error.message, code: error.code});
      if (error instanceof HttpError) return json(res, error.status, {error: error.message, ...(error.code ? {code: error.code} : {})});
      throw error;
    }
  }

  return {
    handle,
    sweep,
    get size() { return tables.size; },
    close() {
      clearInterval(sweeper);
      for (const table of tables.values()) table.match.close();
      tables.clear();
    }
  };
}
