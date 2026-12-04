import test from 'node:test';
import assert from 'node:assert/strict';
import {createRandom} from '../public/tabletop/random.js';
import {Match, MatchError, checkGame} from '../public/tabletop/match.js';

/**
 * A fictional mini game: two or three players draw secret numbers from a
 * shuffled bag in turn; the first to hold a sum of 10 or more wins. Enough to
 * exercise turns, hidden information, randomness and bots.
 */
const mini = {
  id: 'mini',
  title: 'Mini',
  seats: {min: 2, max: 3},
  setup({seats, random}) {
    const bag = Array.from({length: 12}, (_, i) => (i % 6) + 1);
    for (let i = bag.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    return {turn: 0, bag, hands: Array.from({length: seats}, () => []), log: []};
  },
  actors: state => [state.turn],
  apply(state, seat, move, {random}) {
    if (move.type === 'draw') {
      if (!state.bag.length) throw new Error('The bag is empty.');
      const index = Math.floor(random() * state.bag.length);
      state.hands[seat].push(...state.bag.splice(index, 1));
    } else if (move.type !== 'wait') throw new Error('Draw or wait.');
    state.log.push({seat, type: move.type});
    state.turn = (seat + 1) % state.hands.length;
  },
  view: (state, seat) => ({
    turn: state.turn,
    bag: state.bag.length,
    log: state.log,
    hands: state.hands.map((hand, i) => (i === seat ? hand : hand.map(() => null)))
  }),
  bot: (view, seat, {random}) => ({type: view.bag && random() < .8 ? 'draw' : 'wait'}),
  result(state) {
    const winner = state.hands.findIndex(hand => hand.reduce((a, b) => a + b, 0) >= 10);
    return winner >= 0 ? {winner} : state.bag.length ? null : {winner: null};
  }
};

test('random: the same seed gives the same numbers, and state() resumes a stream', () => {
  const a = createRandom(123);
  const b = createRandom(123);
  const first = [a(), a(), a()];
  assert.deepEqual(first, [b(), b(), b()]);
  assert.ok(first.every(x => x >= 0 && x < 1));
  const resumed = createRandom(a.state());
  assert.equal(resumed(), a());
});

test('checkGame refuses incomplete modules', () => {
  assert.equal(checkGame(mini), mini);
  assert.throws(() => checkGame({...mini, view: undefined}), /view/);
  assert.throws(() => checkGame({...mini, id: 'Bad Id'}), /id/);
  assert.throws(() => new Match(mini, {seats: ['human']}), MatchError);
});

test('turns: only the actor moves, and nothing moves until every human sits down', () => {
  const match = new Match(mini, {seats: ['human', 'human'], seed: 1});
  assert.throws(() => match.submit(0, {type: 'draw'}), {code: 'turn'});
  match.join(0);
  assert.throws(() => match.join(0), {code: 'seat'});
  assert.equal(match.openSeat(), 1);
  match.join(1);
  assert.throws(() => match.submit(1, {type: 'draw'}), {code: 'turn'});
  assert.equal(match.submit(0, {type: 'draw'}), 1);
  assert.deepEqual(match.frame(0).actors, [1]);
  assert.throws(() => match.submit(7, {type: 'draw'}), {code: 'seat'});
});

test('an illegal move leaves the table and the dice untouched', () => {
  const match = new Match(mini, {seats: ['human', 'human'], seed: 99});
  match.join(0);
  match.join(1);
  const before = match.frame(null);
  assert.throws(() => match.submit(0, {type: 'cheat'}), {code: 'illegal'});
  assert.deepEqual(match.frame(null), before);
  match.submit(0, {type: 'draw'});
  // Compare with a twin that never saw the illegal move: same draw.
  const twin = new Match(mini, {seats: ['human', 'human'], seed: 99});
  twin.join(0);
  twin.join(1);
  twin.submit(0, {type: 'draw'});
  assert.deepEqual(match.frame(0).view, twin.frame(0).view);
});

test('stale moves are refused', () => {
  const match = new Match(mini, {seats: ['human', 'human'], seed: 5});
  match.join(0);
  match.join(1);
  match.submit(0, {type: 'draw'}, {seq: 0});
  assert.throws(() => match.submit(1, {type: 'draw'}, {seq: 0}), {code: 'stale'});
  assert.equal(match.submit(1, {type: 'draw'}, {seq: 1}), 2);
});

test('views hide other seats; spectators see no hand', () => {
  const match = new Match(mini, {seats: ['human', 'human'], seed: 3});
  match.join(0);
  match.join(1);
  match.submit(0, {type: 'draw'});
  match.submit(1, {type: 'draw'});
  assert.equal(typeof match.frame(0).view.hands[0][0], 'number');
  assert.equal(match.frame(0).view.hands[1][0], null);
  assert.equal(match.frame(1).view.hands[0][0], null);
  assert.deepEqual(match.frame(null).view.hands, [[null], [null]]);
  assert.equal(match.frame(null).you, null);
});

test('subscribers get a frame at once and after every move; close stops everything', () => {
  const match = new Match(mini, {seats: ['human', 'human'], seed: 8});
  const seen = [];
  const stop = match.subscribe(0, frame => seen.push(frame.seq));
  match.join(0);
  match.join(1);
  match.submit(0, {type: 'draw'});
  stop();
  match.submit(1, {type: 'draw'});
  assert.deepEqual(seen, [0, 0, 0, 1]);
  match.close();
  assert.throws(() => match.submit(0, {type: 'draw'}), {code: 'closed'});
});

test('bots play synchronously with botDelay 0, and a replay reproduces the match exactly', () => {
  for (let seed = 1; seed <= 30; seed += 1) {
    const match = new Match(mini, {seats: ['bot', 'bot', 'bot'], seed, botDelay: 0});
    assert.ok(match.result, 'an all-bot match finishes');
    const record = match.record();
    assert.equal(record.moves.length, match.seq);
    const replay = Match.replay(mini, JSON.parse(JSON.stringify(record)));
    assert.deepEqual(replay.frame(null), match.frame(null));
    assert.deepEqual(replay.frame(1).view, match.frame(1).view);
  }
});

test('timed bots move after botDelay and stop at a human turn', async () => {
  const match = new Match(mini, {seats: ['bot', 'human'], seed: 4, botDelay: 5});
  match.join(1);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(match.seq, 1);
  assert.deepEqual(match.actors, [1]);
  match.close();
});
