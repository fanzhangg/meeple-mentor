import test from 'node:test';
import assert from 'node:assert/strict';
import {createAppServer} from '../server.js';
import {readSse} from '../public/sse.js';

async function start() {
  const server = createAppServer({botDelay: 0});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, {method = 'GET', token, body} = {}) => {
    const response = await fetch(base + path, {
      method,
      headers: {...(body !== undefined ? {'content-type': 'application/json'} : {}), ...(token ? {authorization: `Bearer ${token}`} : {})},
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    });
    return {status: response.status, data: await response.json()};
  };
  const stop = () => new Promise(resolve => {
    server.closeAllConnections();
    server.close(resolve);
  });
  return {base, call, stop};
}

/** Open the event stream for a seat; next() resolves with the next frame. */
function follow(base, id, token) {
  const controller = new AbortController();
  const queue = [];
  const waiting = [];
  (async () => {
    const response = await fetch(`${base}/api/matches/${id}/events`, {headers: token ? {authorization: `Bearer ${token}`} : {}, signal: controller.signal});
    try {
      for await (const event of readSse(response.body)) {
        if (event.event !== 'frame') continue;
        const frame = JSON.parse(event.data);
        if (waiting.length) waiting.shift()(frame); else queue.push(frame);
      }
    } catch { /* aborted */ }
  })();
  return {
    next: () => (queue.length ? Promise.resolve(queue.shift()) : new Promise(resolve => waiting.push(resolve))),
    /** Skip to the frame with this seq. */
    async at(seq) {
      for (;;) {
        const frame = await this.next();
        if (frame.seq >= seq) return frame;
      }
    },
    close: () => controller.abort()
  };
}

test('online match: create, join, stream frames, move, and the error cases', async () => {
  const {base, call, stop} = await start();
  try {
    assert.equal((await call('/api/matches', {method: 'POST', body: {game: '../x', seats: ['human']}})).status, 404);
    assert.equal((await call('/api/matches', {method: 'POST', body: {game: 'mu', seats: ['bot', 'bot', 'bot', 'bot']}})).status, 400);
    assert.equal((await call('/api/matches', {method: 'POST', body: {game: 'mu', seats: ['human', 'bot']}})).status, 400);
    assert.equal((await call('/api/matches', {method: 'POST', body: '{nope'})).status, 400);

    const created = await call('/api/matches', {method: 'POST', body: {game: 'mu', seats: ['human', 'human', 'bot', 'bot']}});
    assert.equal(created.status, 201);
    const {id, token: first, seat: firstSeat} = created.data;
    assert.equal(firstSeat, 0);
    assert.match(first, /^[A-Za-z0-9_-]{32}$/);
    assert.deepEqual(created.data.open, [1]);

    const summary = await call(`/api/matches/${id}`);
    assert.equal(summary.status, 200);
    assert.equal(summary.data.title, 'Mü');
    assert.equal(JSON.stringify(summary.data).includes(first), false, 'tokens never leave in a summary');

    // Nobody moves before the table is full.
    assert.equal((await call(`/api/matches/${id}/moves`, {method: 'POST', token: first, body: {move: {type: 'pass'}, seq: 0}})).status, 409);

    const joined = await call(`/api/matches/${id}/join`, {method: 'POST', body: {}});
    assert.equal(joined.status, 200);
    assert.equal(joined.data.seat, 1);
    const second = joined.data.token;
    assert.equal((await call(`/api/matches/${id}/join`, {method: 'POST', body: {}})).status, 409);

    const streams = [follow(base, id, first), follow(base, id, second), follow(base, id, null)];
    const [mine, theirs, watcher] = streams;
    let frame = await mine.next();
    assert.equal(frame.you, 0);
    assert.equal((await theirs.next()).you, 1);
    assert.equal((await watcher.next()).you, null);

    // Missing, bad and wrong tokens.
    assert.equal((await call(`/api/matches/${id}/moves`, {method: 'POST', body: {move: {type: 'pass'}}})).status, 401);
    assert.equal((await call(`/api/matches/${id}/moves`, {method: 'POST', token: 'not-a-token', body: {move: {type: 'pass'}}})).status, 401);
    assert.equal((await fetch(`${base}/api/matches/${id}/events`, {headers: {authorization: 'Bearer wrong'}})).status, 401);

    // Bots run instantly here (botDelay 0), so the table waits on one of the humans.
    const actor = frame.actors[0];
    assert.ok([0, 1].includes(actor));
    const tokens = [first, second];
    const idle = 1 - actor;
    assert.equal((await call(`/api/matches/${id}/moves`, {method: 'POST', token: tokens[idle], body: {move: {type: 'pass'}, seq: frame.seq}})).status, 409, 'not your turn');
    assert.equal((await call(`/api/matches/${id}/moves`, {method: 'POST', token: tokens[actor], body: {move: {type: 'pass'}, seq: frame.seq - 1}})).status, 409, 'stale');
    assert.equal((await call(`/api/matches/${id}/moves`, {method: 'POST', token: tokens[actor], body: {move: {type: 'play', id: 'x'}, seq: frame.seq}})).status, 400, 'illegal');
    assert.equal((await call(`/api/matches/${id}/moves`, {method: 'POST', token: tokens[actor], body: {seq: frame.seq}})).status, 400, 'no move');

    const moved = await call(`/api/matches/${id}/moves`, {method: 'POST', token: tokens[actor], body: {move: {type: 'pass'}, seq: frame.seq}});
    assert.equal(moved.status, 200);
    assert.ok(moved.data.seq > frame.seq);
    frame = await mine.at(moved.data.seq);
    assert.ok(frame.seq >= moved.data.seq);

    // Play the whole first hand through the API and check every frame for leaks.
    const seen = {0: frame, 1: await theirs.at(moved.data.seq), null: await watcher.at(moved.data.seq)};
    const followers = {0: mine, 1: theirs};
    const memory = [{}, {}];
    const {default: mu} = await import('../public/play/mu/game.js');
    let guard = 0;
    while (seen[0].view.phase !== 'scored') {
      assert.ok(guard++ < 400, 'the hand finishes');
      const current = seen[0];
      for (const seat of [0, 1]) {
        const view = seen[seat].view;
        assert.equal(view.hands.filter((hand, i) => i !== seat && hand.length).length, 0, 'other hands never reach a seat');
      }
      assert.deepEqual(seen.null.view.hands, [[], [], [], []]);
      const seat = current.actors.find(s => s === 0 || s === 1);
      const view = seen[seat].view;
      const move = mu.bot(view, seat, {random: Math.random, memory: memory[seat]});
      const result = await call(`/api/matches/${id}/moves`, {method: 'POST', token: tokens[seat], body: {move, seq: current.seq}});
      assert.equal(result.status, 200, JSON.stringify(result.data));
      seen[0] = await followers[0].at(result.data.seq);
      seen[1] = await followers[1].at(result.data.seq);
      seen.null = await watcher.at(result.data.seq);
    }
    assert.equal(seen[0].view.won.flat().length, 60);
    for (const stream of streams) stream.close();
  } finally {
    await stop();
  }
});

test('online match: unknown ids are 404 and the API leaves other routes alone', async () => {
  const {call, stop} = await start();
  try {
    assert.equal((await call('/api/matches/abcdefgh')).status, 404);
    assert.equal((await call('/api/matches/abcdefgh/join', {method: 'POST', body: {}})).status, 404);
    assert.equal((await call('/api/matches')).status, 405);
    assert.equal((await call('/api/nothing')).status, 404);
  } finally {
    await stop();
  }
});
