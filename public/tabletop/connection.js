// How a table page talks to a match. Two kinds of connection, one interface:
//   {seat, kind, subscribe(fn) -> unsubscribe, onStatus(fn), send(move, {seq}) -> Promise<{seq}>, close()}
// localConnection runs the match in this page (works on a static host such as
// GitHub Pages); remoteConnection follows a match on the server over SSE.
import {Match, MatchError} from './match.js';
import {readSse} from '../sse.js';

/** Play in this page: seats like ['human', 'bot', 'bot', 'bot'], you sit at seat. */
export function localConnection(game, {seats, seed, seat = 0, options, botDelay = 700} = {}) {
  const match = new Match(game, {id: 'local', seats, seed, options, botDelay});
  match.join(seat);
  return {
    seat,
    kind: 'local',
    match,
    subscribe: fn => match.subscribe(seat, fn),
    onStatus(fn) { fn('open'); return () => {}; },
    async send(move, {seq} = {}) {
      return {seq: match.submit(seat, move, {seq})};
    },
    close: () => match.close()
  };
}

const KEY = id => `tabletop:${id}`;
const apiUrl = (base, rest = '') => new URL(`api/matches${rest}`, base ?? new URL('/', globalThis.location?.href ?? 'http://localhost/')).href;

/** A failure talking to the server. code: a MatchError code, 'gone' (404), 'offline', or 'http'. */
export class ConnectionError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'ConnectionError';
    this.code = code;
    this.status = status;
  }
}

async function request(url, {method = 'GET', token, body} = {}) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {...(body ? {'content-type': 'application/json'} : {}), ...(token ? {authorization: `Bearer ${token}`} : {})},
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new ConnectionError('offline', 'The game server cannot be reached.');
  }
  const type = response.headers.get('content-type') ?? '';
  const data = type.includes('application/json') ? await response.json().catch(() => ({})) : {};
  if (response.ok) return data;
  if (!type.includes('application/json')) throw new ConnectionError('offline', 'Online play needs the game server.', response.status);
  const code = data.code ?? (response.status === 404 ? 'gone' : 'http');
  throw new ConnectionError(code, data.error ?? `HTTP ${response.status}`, response.status);
}

/** The seat and token this browser tab holds for a match, if any. */
export function savedSeat(id) {
  try {
    const saved = JSON.parse(globalThis.sessionStorage?.getItem(KEY(id)) ?? 'null');
    return saved && Number.isInteger(saved.seat) && typeof saved.token === 'string' ? saved : null;
  } catch {
    return null;
  }
}
function saveSeat(id, seat, token) {
  try { globalThis.sessionStorage?.setItem(KEY(id), JSON.stringify({seat, token})); } catch { /* private mode: reload will spectate */ }
}
export function forgetSeat(id) {
  try { globalThis.sessionStorage?.removeItem(KEY(id)); } catch { /* ignore */ }
}

/** Start an online match; this tab takes the first human seat. */
export async function createRemoteMatch({game, seats, options, base} = {}) {
  const created = await request(apiUrl(base), {method: 'POST', body: {game, seats, options}});
  saveSeat(created.id, created.seat, created.token);
  return created;
}

/**
 * Sit down at an online match: reuse this tab's seat after a reload, else
 * take an open seat. Resolves with {seat, token}, or {seat: null} to watch
 * when every seat is taken.
 */
export async function joinRemoteMatch(id, {seat, base} = {}) {
  const saved = savedSeat(id);
  if (saved) return saved;
  try {
    const joined = await request(apiUrl(base, `/${id}/join`), {method: 'POST', body: seat === undefined ? {} : {seat}});
    saveSeat(id, joined.seat, joined.token);
    return {seat: joined.seat, token: joined.token};
  } catch (error) {
    if (error.code === 'seat') return {seat: null, token: null};
    throw error;
  }
}

export const matchSummary = (id, {base} = {}) => request(apiUrl(base, `/${id}`));

/** Follow an online match. Reconnects with backoff; status: 'connecting' | 'open' | 'retrying' | 'gone'. */
export function remoteConnection({id, token = null, seat = null, base} = {}) {
  const listeners = new Set();
  const watchers = new Set();
  let status = 'connecting';
  let controller = null;
  let closed = false;
  let started = false;
  let last = null;

  const setStatus = next => {
    status = next;
    for (const fn of watchers) fn(next);
  };

  async function follow() {
    let failures = 0;
    while (!closed) {
      controller = new AbortController();
      try {
        const response = await fetch(apiUrl(base, `/${id}/events`), {
          headers: {accept: 'text/event-stream', ...(token ? {authorization: `Bearer ${token}`} : {})},
          signal: controller.signal
        });
        if (response.status === 404 || response.status === 401) {
          await response.body?.cancel();
          setStatus('gone');
          return;
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        for await (const event of readSse(response.body)) {
          if (event.event !== 'frame') continue;
          last = JSON.parse(event.data);
          if (status !== 'open') setStatus('open');
          failures = 0;
          for (const fn of listeners) fn(last);
        }
      } catch (error) {
        if (closed) return;
      }
      if (closed) return;
      setStatus('retrying');
      failures += 1;
      await new Promise(resolve => setTimeout(resolve, Math.min(15_000, 500 * 2 ** Math.min(failures, 5))));
    }
  }

  return {
    seat,
    kind: 'remote',
    id,
    subscribe(fn) {
      listeners.add(fn);
      if (last) fn(last);
      if (!started) { started = true; follow(); }
      return () => listeners.delete(fn);
    },
    onStatus(fn) {
      watchers.add(fn);
      fn(status);
      return () => watchers.delete(fn);
    },
    async send(move, {seq} = {}) {
      if (!token) throw new MatchError('seat', 'Watching only.');
      return request(apiUrl(base, `/${id}/moves`), {method: 'POST', token, body: {move, seq}});
    },
    close() {
      closed = true;
      controller?.abort();
    }
  };
}
