import test from 'node:test';
import assert from 'node:assert/strict';
import {Match} from '../public/tabletop/match.js';
import mu from '../public/play/mu/game.js';

const bots = ['bot', 'bot', 'bot', 'bot'];

test('Mü: four bots play a fixed number of hands through Match; a replay is identical', () => {
  for (const seed of [1, 2, 3]) {
    const match = new Match(mu, {seats: bots, seed, options: {hands: 8}, botDelay: 0});
    const replay = Match.replay(mu, JSON.parse(JSON.stringify(match.record())));
    const result = match.result;
    assert.ok(result, 'the match ends');
    assert.equal(result.hands, 8);
    assert.deepEqual(result.totals, match.frame(null).view.totals);
    assert.equal(JSON.stringify(replay.frame(null)), JSON.stringify(match.frame(null)));
    for (let seat = 0; seat < 4; seat += 1) assert.equal(JSON.stringify(replay.frame(seat)), JSON.stringify(match.frame(seat)));
  }
});

test('Mü: every hand deals and wins all 60 cards', () => {
  const match = new Match(mu, {seats: ['human', 'bot', 'bot', 'bot'], seed: 11, botDelay: 0});
  match.join(0);
  // Play seat 0 with the bot as well, watching each hand end.
  const memory = {};
  let scored = 0;
  const random = () => .5;
  for (let guard = 0; scored < 5; guard += 1) {
    assert.ok(guard < 5000);
    const frame = match.frame(0);
    const view = frame.view;
    if (view.phase === 'scored' && frame.actors.includes(0)) {
      assert.equal(view.won.flat().length, 60);
      assert.equal(view.handCounts.reduce((a, b) => a + b, 0), 0);
      scored += 1;
    }
    if (!frame.actors.includes(0)) continue;
    match.submit(0, mu.bot(view, 0, {random, memory}), {seq: frame.seq});
  }
});

test('Mü: a seat sees only its own hand; spectators see none', () => {
  const table = new Match(mu, {seats: ['human', 'human', 'human', 'human'], seed: 5});
  for (const seat of [0, 1, 2, 3]) {
    const view = table.frame(seat).view;
    assert.equal(view.hands[seat].length, 15);
    for (const other of [0, 1, 2, 3]) if (other !== seat) assert.deepEqual(view.hands[other], []);
    assert.deepEqual(view.handCounts, [15, 15, 15, 15]);
  }
  assert.deepEqual(table.frame(null).view.hands, [[], [], [], []]);
});

test('Mü: illegal moves are refused without changing the table', () => {
  const table = new Match(mu, {seats: ['human', 'human', 'human', 'human'], seed: 9});
  for (const seat of [0, 1, 2, 3]) table.join(seat);
  const actor = table.actors[0];
  const before = JSON.stringify(table.frame(null));
  const other = table.frame((actor + 1) % 4).view.hands[(actor + 1) % 4][0].id;
  assert.throws(() => table.submit(actor, {type: 'reveal', ids: [other]}), {code: 'illegal'});
  assert.throws(() => table.submit(actor, {type: 'play', id: 'x'}), {code: 'illegal'});
  assert.throws(() => table.submit(actor, {type: 'ready'}), {code: 'illegal'});
  assert.throws(() => table.submit(actor, {type: 'nope'}), {code: 'illegal'});
  assert.equal(JSON.stringify(table.frame(null)), before);
});

test('Mü: when nobody reveals, the same dealer deals again', () => {
  const table = new Match(mu, {seats: ['human', 'human', 'human', 'human'], seed: 21});
  for (const seat of [0, 1, 2, 3]) table.join(seat);
  const dealer = table.frame(null).view.dealer;
  for (let i = 0; i < 4; i += 1) table.submit(table.actors[0], {type: 'pass'});
  assert.equal(table.frame(null).view.phase, 'redeal');
  assert.deepEqual(table.actors, [dealer]);
  table.submit(dealer, {type: 'pass'});
  const view = table.frame(null).view;
  assert.equal(view.phase, 'auction');
  assert.equal(view.dealer, dealer);
  assert.equal(view.redeals, 1);
  assert.deepEqual(view.log, [{type: 'redeal'}]);
});
