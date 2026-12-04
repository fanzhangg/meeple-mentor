import test from 'node:test';
import assert from 'node:assert/strict';
import {makeDeck, trumpBonus, newHand, reveal, pass, chooseTrump, choosePartner, playCard, legalCards, trickWinner, trumpOptions, scoreHand, teamGoal} from '../public/play/mu/engine.js';
import {botBid, botTrump, botPartner, botPlay} from '../public/play/mu/bots.js';

const card = (color, n, k = 0) => ({id: `${color}-${n}-${k}`, color, n, points: 0});

test('the deck has 60 cards worth 60 points, 12 per color', () => {
  const deck = makeDeck();
  assert.equal(deck.length, 60);
  assert.equal(new Set(deck.map(c => c.id)).size, 60);
  assert.equal(deck.reduce((s, c) => s + c.points, 0), 60);
  assert.deepEqual([1, 5, 7, 9, 15].map(teamGoal), [30, 38, 42, 46, 58]);
  assert.deepEqual([{type: 'color', value: 2}, {type: 'number', value: 7}, {type: 'number', value: 4}, {type: 'none'}].map(trumpBonus), [10, 20, 30, 40]);
});

test('Crown and Shield move as in the rulebook example', () => {
  const s = newHand({dealer: 0});
  const ids = seat => n => s.hands[seat].slice(0, n).map(c => c.id);
  reveal(s, 0, ids(0)(2));            // Frank: 2 → Crown
  assert.deepEqual([s.crown, s.shield], [0, null]);
  reveal(s, 1, ids(1)(1));            // Roland: 1 → Shield
  assert.deepEqual([s.crown, s.shield], [0, 1]);
  reveal(s, 2, ids(2)(3));            // Doris: 3 → Crown, Frank → Shield
  assert.deepEqual([s.crown, s.shield], [2, 0]);
  pass(s, 3); pass(s, 0); pass(s, 1);
  assert.equal(s.phase, 'auction');
  pass(s, 2);
  assert.equal(s.phase, 'trump-shield');
  assert.equal(s.turn, 0);
});

test('trumps leave their color; super trump beats major beats minor; first of equals wins', () => {
  const s = newHand();
  s.trumps = {major: {type: 'color', value: 1}, minor: {type: 'number', value: 1}};
  s.phase = 'play';
  const trick = [{seat: 0, card: card(4, 5)}, {seat: 1, card: card(4, 9)}, {seat: 2, card: card(0, 1)}, {seat: 3, card: card(1, 0)}];
  assert.equal(trickWinner(s, trick), 3);           // yellow 0 (major) beats a green 1 (minor)
  trick.push({seat: 0, card: card(1, 1)});
  assert.equal(trickWinner(s, trick), 4);           // yellow 1 is super
  assert.equal(trickWinner(s, [{seat: 0, card: card(0, 1)}, {seat: 1, card: card(3, 1)}]), 0);
  // A red 1 led is a trump: red cards don't follow it.
  s.trick = [{seat: 0, card: card(4, 1)}];
  s.hands[1] = [card(4, 9), card(2, 3)];
  s.display[1] = [card(1, 4)];
  assert.deepEqual(legalCards(s, 1).map(c => c.id), ['1-4-0']);
});

test('only displayed colors and numbers can be chosen as trump', () => {
  const s = newHand();
  s.phase = 'trump-shield'; s.turn = 1; s.shield = 1; s.crown = 0;
  s.display[1] = [card(3, 7)];
  assert.deepEqual(trumpOptions(s, 1), [{type: 'color', value: 3}, {type: 'number', value: 7}, {type: 'none'}]);
  assert.throws(() => chooseTrump(s, 1, {type: 'color', value: 2}));
});

test('scoring: a winning Crown team gets bid ×10 and the major trump bonus', () => {
  const s = newHand();
  Object.assign(s, {crown: 0, shield: 1, partner: 2, trumps: {major: {type: 'color', value: 0}, minor: {type: 'number', value: 1}}});
  s.display[0] = Array(7).fill(card(0, 0)); s.display[1] = Array(6).fill(card(0, 0));
  s.won = [[{points: 30}], [{points: 10}], [{points: 12}], [{points: 8}]];
  const score = scoreHand(s);
  assert.equal(score.goal, 42);
  assert.equal(score.winner, 'crown');
  assert.deepEqual(score.rows.map(r => r.total), [30 + 70 + 10, 10, 12 + 70 + 10, 8]);
});

test('four bots finish many hands with only legal moves', () => {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let game = 0; game < 200; game += 1) {
    let s = newHand({dealer: game % 4, random});
    let guard = 0;
    while (s.phase !== 'scored') {
      assert.ok(guard++ < 500, 'hand finishes');
      if (s.phase === 'redeal') { s = newHand({dealer: game % 4, random}); continue; }
      const seat = s.turn;
      if (s.phase === 'auction') {
        const ids = botBid(s, seat, random);
        ids.length ? reveal(s, seat, ids) : pass(s, seat);
      } else if (s.phase.startsWith('trump')) chooseTrump(s, seat, botTrump(s, seat));
      else if (s.phase === 'partner') choosePartner(s, s.crown, botPartner(s));
      else playCard(s, seat, botPlay(s, seat));
    }
    assert.equal(s.won.flat().length, 60);
  }
});
