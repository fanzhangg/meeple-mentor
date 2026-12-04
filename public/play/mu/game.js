// Mü as a tabletop game module: a whole session of hands around the per-hand
// engine in engine.js. See docs/tabletop-architecture.md for the contract.
import * as mu from './engine.js';
import {botBid, botPartner, botPlay, botTrump} from './bots.js';

const SEATS = [0, 1, 2, 3];

function check(condition, message) {
  if (!condition) throw new Error(message);
}

/** A trump from a move, reduced to the fields the engine reads. */
function readTrump(trump) {
  check(trump && typeof trump === 'object', 'Choose a trump.');
  if (trump.type === 'none') return {type: 'none'};
  check(['color', 'number'].includes(trump.type) && Number.isInteger(trump.value), 'That trump cannot be chosen.');
  return {type: trump.type, value: trump.value};
}

function deal(table, random) {
  table.hand = mu.newHand({dealer: table.dealer, random});
}

export default {
  id: 'mu',
  title: 'Mü',
  seats: {min: 4, max: 4},

  /** options.hands: stop after this many hands (default: play on). */
  setup({seats, random, options = {}}) {
    check(seats === mu.PLAYERS, 'Mü is played by 4.');
    const hands = options.hands ?? null;
    check(hands === null || (Number.isInteger(hands) && hands >= 1 && hands <= 1000), 'hands must be a whole number from 1 to 1000.');
    const table = {handNo: 1, totals: [0, 0, 0, 0], ready: [], redeals: 0, hands, over: false, dealer: Math.floor(random() * mu.PLAYERS), hand: null};
    deal(table, random);
    return table;
  },

  actors(table) {
    if (table.over) return [];
    const {hand} = table;
    if (hand.phase === 'scored') return SEATS.filter(seat => !table.ready.includes(seat));
    if (hand.phase === 'partner') return [hand.crown];
    return [hand.turn];
  },

  apply(table, seat, move, {random}) {
    check(!table.over, 'The game is over.');
    check(move && typeof move === 'object', 'A move needs a type.');
    const {hand} = table;
    switch (move.type) {
      case 'reveal':
        check(Array.isArray(move.ids) && move.ids.every(id => typeof id === 'string') && new Set(move.ids).size === move.ids.length, 'Reveal a list of different cards.');
        mu.reveal(hand, seat, move.ids);
        return;
      case 'pass':
        if (hand.phase === 'redeal') {
          // Nobody revealed: the same dealer shuffles and deals again.
          check(seat === hand.turn, 'Not your turn.');
          deal(table, random);
          table.redeals += 1;
          table.hand.log.push({type: 'redeal'});
          return;
        }
        mu.pass(hand, seat);
        return;
      case 'trump':
        mu.chooseTrump(hand, seat, readTrump(move.trump));
        return;
      case 'partner':
        mu.choosePartner(hand, seat, move.seat);
        return;
      case 'play':
        check(typeof move.id === 'string', 'Play a card.');
        mu.playCard(hand, seat, move.id);
        if (hand.phase === 'scored') for (const row of hand.score.rows) table.totals[row.seat] += row.total;
        return;
      case 'ready':
        check(hand.phase === 'scored' && !table.ready.includes(seat), 'Nothing to wait for.');
        table.ready.push(seat);
        if (table.ready.length < mu.PLAYERS) return;
        if (table.hands !== null && table.handNo >= table.hands) {
          table.over = true;
          return;
        }
        table.dealer = mu.next(table.dealer);
        table.handNo += 1;
        table.redeals = 0;
        table.ready = [];
        deal(table, random);
        return;
      default:
        throw new Error(`Unknown move ${JSON.stringify(move.type)}.`);
    }
  },

  /** The hand as seat sees it: every other hand emptied, with counts instead. */
  view(table, seat) {
    const hand = structuredClone(table.hand);
    hand.hands = hand.hands.map((cards, i) => (i === seat ? cards : []));
    return {
      ...hand,
      handCounts: table.hand.hands.map(cards => cards.length),
      handNo: table.handNo,
      redeals: table.redeals,
      totals: [...table.totals],
      ready: [...table.ready],
      handLimit: table.hands,
      over: table.over
    };
  },

  bot(view, seat, {random, memory}) {
    // A bot remembers its plan for one deal only.
    const key = `${view.handNo}:${view.redeals}`;
    if (memory.key !== key) {
      for (const name of Object.keys(memory)) delete memory[name];
      memory.key = key;
    }
    switch (view.phase) {
      case 'scored': return {type: 'ready'};
      case 'redeal': return {type: 'pass'};
      case 'auction': {
        const ids = botBid(view, seat, random, memory);
        return ids.length ? {type: 'reveal', ids} : {type: 'pass'};
      }
      case 'trump-shield':
      case 'trump-crown': return {type: 'trump', trump: botTrump(view, seat)};
      case 'partner': return {type: 'partner', seat: botPartner(view)};
      default: return {type: 'play', id: botPlay(view, seat)};
    }
  },

  result(table) {
    if (!table.over) return null;
    const best = Math.max(...table.totals);
    return {totals: [...table.totals], winners: SEATS.filter(seat => table.totals[seat] === best), hands: table.handNo};
  }
};
