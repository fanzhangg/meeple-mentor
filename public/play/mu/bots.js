// Simple, rule-legal opponents for Mü. They play sensibly, not well:
// enough for a learner to see every rule come up in a few hands.
import {COLORS, bid, holding, legalCards, partnerOptions, sameTrump, suitOf, teamOf, trickWinner, trumpOptions, trumpTier} from './engine.js';

const fits = (trump, card) => (trump.type === 'color' ? card.color === trump.value : card.n === trump.value);
const ALL_TRUMPS = [...COLORS.map((_, value) => ({type: 'color', value})), ...Array.from({length: 10}, (_, value) => ({type: 'number', value}))];

/** How well a trump suits these cards: count, with high numbers worth a bit more. */
const trumpStrength = (trump, cards) => cards.filter(card => fits(trump, card)).reduce((sum, card) => sum + 1 + card.n / 12, 0);
const bestTrump = cards => ALL_TRUMPS.map(trump => ({trump, strength: trumpStrength(trump, cards)})).sort((a, b) => b.strength - a.strength)[0];

/**
 * Auction: reveal enough to take the Crown or Shield while the hand supports it. Returns card ids, or [] to pass.
 * memory keeps the bot's resolve for the rest of the auction (memory.want); pass the same object for one hand.
 */
export function botBid(state, seat, random = Math.random, memory = {}) {
  const cards = holding(state, seat);
  const {trump, strength} = bestTrump(cards);
  const nines = cards.filter(card => card.n >= 8).length;
  // How many cards this hand is willing to show in total.
  memory.want ??= Math.max(1, Math.min(9, Math.round(strength * .8 + nines * .3 - 2 + (random() - .5) * 2)));
  const want = memory.want;
  const own = bid(state, seat);
  let target = 0;
  if (seat !== state.crown && bid(state, state.crown) + 1 <= want) target = bid(state, state.crown) + 1;
  else if (seat !== state.crown && seat !== state.shield && (state.shield === null ? 1 : bid(state, state.shield) + 1) <= Math.min(want, bid(state, state.crown))) {
    target = state.shield === null ? Math.max(own + 1, 1) : bid(state, state.shield) + 1;
  }
  const count = target - own;
  if (count <= 0) return [];
  // Show the cards that make the chosen trump available, then the least useful.
  const order = [...state.hands[seat]].sort((a, b) => (fits(trump, b) - fits(trump, a)) || (a.points - b.points) || (a.n - b.n));
  return order.slice(0, count).map(card => card.id);
}

/** Trump choice: the option from the display that best covers the whole holding. */
export function botTrump(state, seat) {
  const cards = holding(state, seat);
  const options = trumpOptions(state, seat).filter(option => option.type !== 'none');
  if (!options.length) return {type: 'none'};
  const scored = options.map(option => {
    let strength = trumpStrength(option, cards);
    // A Crown prefers a trump that combines with the minor into a super trump.
    const minor = state.trumps.minor;
    if (minor && minor.type !== 'none' && minor.type !== option.type) strength += cards.filter(card => fits(option, card) && fits(minor, card)).length * .5;
    if (sameTrump(option, minor)) strength = -1;
    return {option, strength};
  }).sort((a, b) => b.strength - a.strength);
  return scored[0].strength < 1.5 ? {type: 'none'} : scored[0].option;
}

/** Partner: whoever's display holds the most trumps. */
export function botPartner(state) {
  const options = partnerOptions(state);
  const score = seat => state.display[seat].reduce((sum, card) => sum + trumpTier(state, card) * 2 + card.n / 10, 0);
  return options.sort((a, b) => score(b) - score(a))[0];
}

/** Card play: win cheaply when an opponent leads the trick, feed points to a winning partner, otherwise throw low. */
export function botPlay(state, seat) {
  const legal = legalCards(state, seat);
  const power = card => trumpTier(state, card) * 20 + card.n;
  const low = [...legal].sort((a, b) => a.points - b.points || power(a) - power(b));
  if (!state.trick.length) {
    const plain = legal.filter(card => !trumpTier(state, card));
    const trumps = legal.filter(card => trumpTier(state, card));
    if (trumps.length >= 3 || !plain.length) return [...trumps].sort((a, b) => power(b) - power(a))[0].id;
    return [...plain].sort((a, b) => b.n - a.n)[0].id;
  }
  const winningSeat = state.trick[trickWinner(state)].seat;
  const friendly = state.partner !== null && teamOf(state, winningSeat) === teamOf(state, seat);
  const last = state.trick.length === 3;
  if (friendly && (last || trumpTier(state, state.trick[trickWinner(state)].card))) {
    return [...legal].sort((a, b) => b.points - a.points || power(a) - power(b))[0].id;
  }
  const winners = legal.filter(card => trickWinner(state, [...state.trick, {seat, card}]) === state.trick.length).sort((a, b) => power(a) - power(b));
  const atStake = state.trick.reduce((sum, play) => sum + play.card.points, 0);
  if (winners.length && !friendly && (atStake > 0 || last || suitOf(state, winners[0]) !== 'trump')) return winners[0].id;
  return low[0].id;
}
