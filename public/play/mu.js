// Mü table: you (south) against three simple bots. Everything on the table is
// a paper from /paper.js; this file decides what each paper shows, where it
// sits, and lets papers travel between places when the table re-renders.
import {createPaper, flipPaper, initPaper, landPaper, paperLabel, travelPaper} from '../paper.js';
import * as mu from './mu-engine.js';
import {botBid, botPartner, botPlay, botTrump} from './mu-bots.js';
import {SUITS, installArt, roleIcon} from './mu-art.js';

initPaper(document);
installArt(document);

const YOU = 0;
const SEATS = ['你', '西家', '北家', '东家'];
const TIER_TAG = ['', '副', '主', '超'];
// 6 and 9 carry a dot so they read the same upside down.
const numeral = n => (n === 6 || n === 9 ? `${n}.` : String(n));

const $ = selector => document.querySelector(selector);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const cardName = card => `${SUITS[card.color].name}${card.n}`;
const trumpName = trump => (!trump || trump.type === 'none' ? '无将' : trump.type === 'color' ? `${SUITS[trump.value].name}色` : `数字 ${trump.value}`);
const suitName = suit => (suit === 'trump' ? '将牌' : `${SUITS[suit].name}色`);

let state;
let totals = [0, 0, 0, 0];
let handNo = 0;
let dealer = Math.floor(Math.random() * 4);
let selected = new Set();
let shownTrick = null;       // a finished trick held on the table before it is collected
let lastEvent = '';          // the latest thing that happened, shown under the prompt
let stepping = false;
let fresh = false;           // a new deal: cards in your hand fly in from the centre
let generation = 0;          // bumps on restart so a running bot loop stops

/* ---------------- Papers ---------------- */

/** A plain card face: suit colour in a cream border, two corner numbers, point dots. */
function cardFace(card) {
  const face = el('span', 'mu-card');
  face.append(el('span', 'n tl', numeral(card.n)), el('span', 'n br', numeral(card.n)));
  if (card.points) {
    const dots = el('span', 'pts');
    for (let i = 0; i < card.points; i += 1) dots.append(el('i'));
    face.append(dots);
  }
  const tier = state.phase === 'play' || state.phase === 'scored' ? mu.trumpTier(state, card) : 0;
  if (tier) face.append(el('span', 'paper__badge tier', TIER_TAG[tier]));
  return face;
}
function backFace(label) {
  const face = el('span', 'mu-back');
  face.append(label ?? el('span', 'mark', 'Mü'));
  return face;
}
const still = (paper, label) => {
  paper.setAttribute('role', 'img');
  paper.setAttribute('aria-label', label);
  return paper;
};

/** A card paper that remembers which card it is, so it can travel when re-rendered. */
function cardPaper(card, {shape = 'card', owner, interactive = false, label, elevation = 1}) {
  const paper = createPaper({
    shape, elevation, interactive, back: backFace(), front: cardFace(card),
    color: SUITS[card.color].main, backColor: '#2f3034', label: label ?? cardName(card)
  });
  if (!interactive) still(paper, label ?? cardName(card));
  paper.dataset.card = card.id;
  paper.dataset.owner = owner;
  return paper;
}

/** A text action printed on a chip of paper. */
function chip(text, onClick, {primary = false, disabled = false} = {}) {
  const paper = createPaper({shape: 'chip', interactive: true, back: false, front: text, elevation: primary ? 2 : 1,
    color: primary ? 'var(--paper-accent)' : '#ffffff', ink: primary ? '#ffffff' : 'var(--paper-ink)'});
  paper.disabled = disabled;
  paper.addEventListener('click', onClick);
  return paper;
}

const ROLE_LOOK = {
  crown: {color: '#e4e4e1', ink: '#2b2b2e', name: '皇冠'},
  shield: {color: '#2f3034', ink: '#ffffff', name: '盾牌'},
  partner: {color: '#e4e4e1', ink: '#2b2b2e', name: '搭档'}
};
/** A round token with the indicator's mark: crown, shield, or plus for the partner. */
function roleToken(role) {
  const look = ROLE_LOOK[role];
  const mark = el('span', 'mu-token');
  mark.append(roleIcon(role === 'partner' ? 'plus' : role));
  return still(createPaper({shape: 'token', color: look.color, ink: look.ink, back: false, front: mark}), look.name);
}
const rolesOf = seat => [state.crown === seat && 'crown', state.shield === seat && 'shield', state.partner === seat && 'partner'].filter(Boolean);

/* ---------------- Table ---------------- */

const actor = () => (state.phase === 'partner' ? state.crown : state.turn);
const yourMove = () => !stepping && ['auction', 'trump-shield', 'trump-crown', 'partner', 'play'].includes(state.phase) && actor() === YOU && !shownTrick;
const turnOf = seat => !shownTrick && !['scored', 'redeal'].includes(state.phase) && actor() === seat;
const DOING = {auction: '叫牌中', 'trump-shield': '选将中', 'trump-crown': '选将中', partner: '选搭档', play: '出牌中'};

/** Name plate: name, role tokens, team; it lights up on that seat's turn. */
function namePlate(seat) {
  const plate = el('div', 'plate');
  plate.append(el('b', '', SEATS[seat]), ...rolesOf(seat).map(role => roleToken(role)));
  const notes = [];
  if (state.partner !== null) notes.push(mu.teamOf(state, seat) === 'crown' ? '皇冠队' : '盾牌队');
  if (state.dealer === seat) notes.push('发牌');
  if (notes.length) plate.append(el('span', 'note', notes.join(' · ')));
  if (turnOf(seat) && seat !== YOU) plate.append(el('span', 'doing', DOING[state.phase]));
  return plate;
}

function renderSeat(seat) {
  const box = $(`#seat-${seat}`);
  const piles = el('div', 'piles');
  const count = state.hands[seat].length;
  const handPaper = still(createPaper({shape: 'card-mini', elevation: 2, side: 'back', backColor: '#2f3034', back: backFace(paperLabel(count, '手牌')), front: ''}), `${count} 张手牌`);
  handPaper.dataset.stack = seat;
  if (!count) handPaper.style.opacity = '0';
  const tricks = state.won[seat].length / 4;
  const wonPaper = still(createPaper({shape: 'card-mini', elevation: 1, side: 'back', back: paperLabel(tricks, '墩'), front: '', backColor: '#d3dde6'}), `赢了 ${tricks} 墩`);
  wonPaper.style.setProperty('--paper-back-ink', '#20374b');
  wonPaper.dataset.won = seat;
  piles.append(handPaper, wonPaper);

  const display = el('div', 'fan display');
  display.setAttribute('aria-label', `${SEATS[seat]}的展示区`);
  for (const card of state.display[seat]) display.append(cardPaper(card, {shape: 'card-mini', owner: seat, label: `${SEATS[seat]}展示的${cardName(card)}`}));

  box.replaceChildren(namePlate(seat), piles, display);
  box.toggleAttribute('data-turn', turnOf(seat));
}

/** A trump token as printed: the bonus on a white strip, the trump below it. */
function trumpToken(trump) {
  const token = el('span', 'mu-ttoken');
  token.append(el('b', 'bonus', String(mu.trumpBonus(trump))));
  const body = el('span', 'body');
  if (!trump || trump.type === 'none') {
    body.dataset.kind = 'none';
    body.textContent = '✕';
  } else if (trump.type === 'number') {
    body.dataset.kind = 'number';
    body.append(el('span', 'n', numeral(trump.value)));
  } else {
    body.dataset.kind = 'color';
    body.style.background = SUITS[trump.value].main;
  }
  token.append(body);
  return token;
}

/** A small swatch for a trump: a colour square, a numeral, both, or a cross. */
function trumpSwatch(trump, number) {
  const swatch = el('span', 'swatch');
  if (trump === 'super') {
    swatch.style.background = SUITS[number.color].main;
    swatch.append(el('b', '', numeral(number.n)));
    swatch.dataset.kind = 'card';
  } else if (!trump || trump.type === 'none') {
    swatch.textContent = '✕';
    swatch.dataset.kind = 'none';
  } else if (trump.type === 'number') {
    swatch.append(el('b', '', numeral(trump.value)));
    swatch.dataset.kind = 'number';
  } else {
    swatch.style.background = SUITS[trump.value].main;
    swatch.dataset.kind = 'color';
  }
  return swatch;
}

/**
 * The hand's settings as two plain lines: who bid what and the goal, then
 * the trumps from strongest to weakest.
 */
function renderSetup() {
  const box = $('#setup');
  const rows = [];
  const roles = el('div', 'setup-row');
  for (const role of ['crown', 'shield']) {
    const seat = state[role];
    if (seat === null) continue;
    const count = mu.bid(state, seat);
    const item = el('span', `role role--${role}`);
    const icon = el('span', 'role-icon');
    icon.append(roleIcon(role));
    item.append(icon, el('b', '', `${ROLE_LOOK[role].name} ${SEATS[seat]}`), el('span', '', `亮 ${count} 张`));
    if (role === 'crown') item.append(el('span', 'goal', `目标 ${mu.teamGoal(count)} 分`));
    roles.append(item);
  }
  if (roles.childElementCount) rows.push(roles);

  const {major, minor} = state.trumps;
  if (major || (minor && state.shield !== null)) {
    const order = el('div', 'setup-row trumps');
    order.append(el('span', 'label', '将牌 大→小'));
    const steps = [];
    if (major && minor && major.type !== 'none' && minor.type !== 'none' && major.type !== minor.type) {
      const color = major.type === 'color' ? major.value : minor.value;
      const n = major.type === 'number' ? major.value : minor.value;
      steps.push(['超级', trumpSwatch('super', {color, n}), cardName({color, n})]);
    }
    if (major) steps.push(['主将', trumpSwatch(major), trumpName(major)]);
    if (minor && state.shield !== null) steps.push(['副将', trumpSwatch(minor), trumpName(minor)]);
    steps.forEach(([name, swatch, text], i) => {
      if (i) order.append(el('span', 'gt', '›'));
      const step = el('span', 'step');
      step.append(swatch, el('span', 'step-text', `${name} ${text}`));
      order.append(step);
    });
    rows.push(order);
  } else if (['trump-shield', 'trump-crown'].includes(state.phase)) {
    rows.push(el('div', 'setup-row trumps', '将牌待定'));
  }
  box.replaceChildren(...rows);
  box.hidden = !rows.length;
}

function renderTrick() {
  const box = $('#trick');
  if (state.phase === 'scored' && !shownTrick) {
    box.replaceChildren(scoreSheet());
    return;
  }
  const plays = shownTrick ?? state.trick;
  const best = plays.length ? mu.trickWinner(state, plays) : -1;
  box.replaceChildren(...plays.map(({seat, card}, i) => {
    const slot = el('div', `slot slot-${seat}`);
    const paper = cardPaper(card, {owner: seat, label: `${SEATS[seat]}出的${cardName(card)}${i === best ? '，目前最大' : ''}`});
    if (i === best) paper.dataset.mark = '';
    slot.append(paper);
    return slot;
  }));
}

function scoreSheet() {
  const {score} = state;
  const body = el('div', 'score');
  body.append(el('h2', '', score.winner === 'crown' ? '皇冠队获胜' : '盾牌队获胜'));
  body.append(el('p', '', `皇冠队（${mu.crownTeam(state).map(s => SEATS[s]).join('、')}）拿到 ${score.crownPoints} 分，目标 ${score.goal} 分。`));
  const table = el('table');
  const head = el('tr');
  for (const text of ['', '牌点', '叫牌奖励', '将牌奖励', '本手', '累计']) head.append(el('th', '', text));
  table.append(head);
  for (const row of score.rows) {
    const tr = el('tr', mu.teamOf(state, row.seat) === score.winner ? 'win' : '');
    for (const value of [SEATS[row.seat], row.cards, row.bidBonus || '—', row.trumpBonus || '—', row.total, totals[row.seat]]) tr.append(el('td', '', String(value)));
    table.append(tr);
  }
  body.append(table);
  const sheet = still(createPaper({shape: 'sheet', width: 300, height: 214, elevation: 2, back: false, front: body}), '本手计分');
  sheet.dataset.sheet = '';
  return sheet;
}

function renderYou() {
  $('#you-plate').replaceChildren(namePlate(YOU));
  $('#seat-0').toggleAttribute('data-turn', yourMove());

  const playing = state.phase === 'play' && yourMove();
  const legal = playing ? new Set(mu.legalCards(state, YOU).map(card => card.id)) : null;
  const bidding = state.phase === 'auction' && yourMove();
  const byOrder = (a, b) => a.color - b.color || a.n - b.n;
  const sortKey = card => (state.phase === 'play' ? (mu.trumpTier(state, card) ? 10 + mu.trumpTier(state, card) : card.color) : card.color);
  const playable = (paper, card) => {
    if (!legal.has(card.id)) paper.setAttribute('aria-disabled', 'true');
    paper.addEventListener('click', () => legal.has(card.id) && humanPlay(card));
  };

  $('#your-display').replaceChildren(...[...state.display[YOU]].sort(byOrder).map(card => {
    const paper = cardPaper(card, {shape: 'card-mini', owner: YOU, interactive: playing, label: playing ? `出 ${cardName(card)}（展示区）` : `你展示的${cardName(card)}`});
    if (playing) playable(paper, card);
    return paper;
  }));

  const cards = [...state.hands[YOU]].sort((a, b) => sortKey(a) - sortKey(b) || a.n - b.n);
  $('#your-hand').replaceChildren(...cards.map(card => {
    const paper = cardPaper(card, {owner: YOU, interactive: true, elevation: 2, label: bidding ? `选择 ${cardName(card)} 展示` : playing ? `出 ${cardName(card)}` : cardName(card)});
    if (bidding) {
      paper.setAttribute('aria-pressed', String(selected.has(card.id)));
      paper.addEventListener('click', () => {
        if (selected.has(card.id)) selected.delete(card.id); else selected.add(card.id);
        paper.setAttribute('aria-pressed', String(selected.has(card.id)));
        renderBar();
      });
    } else if (playing) playable(paper, card);
    return paper;
  }));
}

function renderTotals() {
  $('#totals').replaceChildren(el('span', 'hand-no', `第 ${handNo} 手`), ...SEATS.map((name, seat) => {
    const item = el('span', '', name);
    item.append(el('b', '', String(totals[seat])));
    return item;
  }));
}

/* ---------------- Action bar (just above your hand) ---------------- */

/** One short line: whose move, and what to do next. */
function promptText() {
  if (state.phase === 'scored') return {text: state.score.winner === 'crown' ? '本手结束 · 皇冠队获胜' : '本手结束 · 盾牌队获胜', yours: false};
  if (state.phase === 'redeal') return {text: '没人亮牌，重新发牌', yours: false};
  if (shownTrick) {
    const win = shownTrick[mu.trickWinner(state, shownTrick)];
    const points = shownTrick.reduce((sum, play) => sum + play.card.points, 0);
    return {text: `${SEATS[win.seat]}赢下这一墩 · ${points} 分`, yours: false};
  }
  if (!yourMove()) return {text: `${SEATS[actor()]}${DOING[state.phase]}…`, yours: false};
  if (state.phase === 'auction') {
    const crown = state.crown === null ? '' : ` · 皇冠${SEATS[state.crown]} ${mu.bid(state, state.crown)} 张`;
    return {text: `选牌亮出，或者过${crown}`, yours: true};
  }
  if (state.phase === 'trump-shield') return {text: '选副将', yours: true};
  if (state.phase === 'trump-crown') return {text: `选主将 · 副将是${trumpName(state.trumps.minor)}`, yours: true};
  if (state.phase === 'partner') return {text: '选一位搭档', yours: true};
  if (!state.trick.length) return {text: '领出一张牌', yours: true};
  const led = mu.suitOf(state, state.trick[0].card);
  const canFollow = mu.holding(state, YOU).some(card => mu.suitOf(state, card) === led);
  return {text: canFollow ? `跟出${suitName(led)}` : `没有${suitName(led)}，出任意一张`, yours: true};
}

function barActions() {
  if (state.phase === 'scored') return [chip('下一手', () => startHand(mu.next(state.dealer)), {primary: true})];
  if (!yourMove()) return [];
  if (state.phase === 'auction') {
    return [
      chip(selected.size ? `亮出 ${selected.size} 张` : '亮出', humanReveal, {primary: true, disabled: !selected.size}),
      chip('过', humanPass)
    ];
  }
  if (state.phase === 'trump-shield' || state.phase === 'trump-crown') {
    return mu.trumpOptions(state, YOU).map(option => {
      const paper = createPaper({shape: 'tile', width: 34, height: 52, elevation: 2, interactive: true, back: false, color: '#ffffff', front: trumpToken(option), label: `选${trumpName(option)}，奖励 ${mu.trumpBonus(option)}`});
      paper.addEventListener('click', () => humanAct(() => mu.chooseTrump(state, YOU, option)));
      return paper;
    });
  }
  if (state.phase === 'partner') {
    return mu.partnerOptions(state).map(seat => {
      const trumps = state.display[seat].filter(card => mu.trumpTier(state, card)).length;
      return chip(`${SEATS[seat]} · 展示将牌 ${trumps}`, () => humanAct(() => mu.choosePartner(state, YOU, seat)));
    });
  }
  return [];
}

function renderBar() {
  const {text, yours} = promptText();
  const prompt = $('#prompt');
  prompt.textContent = text;
  prompt.toggleAttribute('data-yours', yours);
  $('#last').textContent = lastEvent;
  $('#actions').replaceChildren(...barActions());
}

/**
 * Re-render the table. Papers that show the same card as before travel from
 * where they were; a card that was hidden in a bot's hand comes from that
 * seat's stack and turns face up on the way.
 */
function render() {
  const before = new Map();
  for (const paper of document.querySelectorAll('[data-card]')) before.set(paper.dataset.card, paper.getBoundingClientRect());
  renderTotals();
  for (const seat of [1, 2, 3]) renderSeat(seat);
  renderSetup();
  renderTrick();
  renderYou();
  renderBar();

  const centre = $('#trick').getBoundingClientRect();
  let dealt = 0;
  for (const paper of document.querySelectorAll('[data-card]')) {
    const owner = Number(paper.dataset.owner);
    let from = before.get(paper.dataset.card);
    if (from) { travelPaper(paper, {from}); continue; }
    if (owner === YOU && fresh) {
      const deck = new DOMRect(centre.left + centre.width / 2 - 20, centre.top + centre.height / 2 - 28, 40, 56);
      travelPaper(paper, {from: deck, delay: dealt++ * 35});
      continue;
    }
    if (owner === YOU) continue;
    const stack = document.querySelector(`[data-stack="${owner}"]`);
    if (!stack) continue;
    from = stack.getBoundingClientRect();
    paper.dataset.side = 'back';
    // Turn it over while it is still in the air: the two motions overlap.
    travelPaper(paper, {from});
    setTimeout(() => paper.isConnected && flipPaper(paper, 'front'), 260);
  }
  fresh = false;
  const sheet = document.querySelector('[data-sheet]');
  if (sheet && !sheet.dataset.landed) { sheet.dataset.landed = ''; landPaper(sheet, {enter: true}); }
}

/* ---------------- Turn flow ---------------- */

function describe(entry) {
  if (!entry) return '';
  const who = SEATS[entry.seat];
  if (entry.type === 'reveal') return `${who}亮出 ${entry.count} 张（共 ${entry.total} 张）${entry.became === 'crown' ? '，拿到皇冠' : entry.became === 'shield' ? '，拿到盾牌' : ''}`;
  if (entry.type === 'pass') return `${who}过`;
  if (entry.type === 'auction-end') return `叫牌结束：皇冠${SEATS[entry.crown]}${entry.shield === null ? '，没有盾牌' : `，盾牌${SEATS[entry.shield]}`}`;
  if (entry.type === 'trump') return `${who}选了${trumpName(entry.trump)}作${entry.role === 'major' ? '主将' : '副将'}`;
  if (entry.type === 'partner') return `${who}选了${SEATS[entry.partner]}当搭档`;
  if (entry.type === 'trick') {
    const win = entry.plays[mu.trickWinner(state, entry.plays)];
    return `${SEATS[entry.winner]}用${cardName(win.card)}赢下上一墩`;
  }
  return '';
}

/** Apply one move, then show it: a finished trick stays on the table for a beat, marked, before it is collected. */
async function apply(move) {
  const logged = state.log.length;
  move();
  const lines = state.log.slice(logged).map(describe).filter(Boolean);
  if (lines.length) lastEvent = lines.at(-1);
  if (state.phase === 'play' || state.phase === 'scored') {
    const done = state.lastTrick && state.log.at(-1)?.type === 'trick' && state.log.length > logged;
    if (done) {
      shownTrick = state.lastTrick.plays;
      render();
      await wait(1300);
      const target = document.querySelector(`[data-won="${state.lastTrick.winner}"]`) ?? $('#you-plate');
      const to = target.getBoundingClientRect();
      // Never let a paused animation (a background tab) hold up the game.
      await Promise.race([Promise.all([...document.querySelectorAll('#trick [data-card]')].map(paper => travelPaper(paper, {to, fade: true}))), wait(700)]);
      shownTrick = null;
      if (state.phase === 'scored') for (const row of state.score.rows) totals[row.seat] += row.total;
    }
  }
  render();
}

async function advance() {
  if (stepping) return;
  stepping = true;
  const run = generation;
  try {
    for (;;) {
      if (run !== generation) return;
      if (state.phase === 'scored') break;
      if (state.phase === 'redeal') {
        render();
        await wait(1400);
        startHand(state.dealer, false);
        continue;
      }
      const seat = actor();
      if (seat === YOU) break;
      await wait(state.phase === 'play' ? 650 : 750);
      if (run !== generation) return;
      if (state.phase === 'auction') {
        const ids = botBid(state, seat);
        await apply(() => (ids.length ? mu.reveal(state, seat, ids) : mu.pass(state, seat)));
      } else if (state.phase.startsWith('trump')) await apply(() => mu.chooseTrump(state, seat, botTrump(state, seat)));
      else if (state.phase === 'partner') await apply(() => mu.choosePartner(state, seat, botPartner(state)));
      else await apply(() => mu.playCard(state, seat, botPlay(state, seat)));
    }
  } finally {
    if (run === generation) { stepping = false; render(); }
  }
}

async function humanAct(move) {
  if (!yourMove()) return;
  stepping = true;
  try { await apply(move); } finally { stepping = false; }
  render();
  advance();
}
const humanReveal = () => {
  const ids = [...selected];
  selected = new Set();
  humanAct(() => mu.reveal(state, YOU, ids));
};
const humanPass = () => { selected = new Set(); humanAct(() => mu.pass(state, YOU)); };
const humanPlay = card => humanAct(() => mu.playCard(state, YOU, card.id));

function startHand(nextDealer, count = true) {
  dealer = nextDealer;
  if (count) handNo += 1;
  state = mu.newHand({dealer});
  selected = new Set();
  shownTrick = null;
  lastEvent = `${SEATS[dealer]}发牌`;
  fresh = true;
  render();
  // Let the deal land before anyone bids, so no re-render interrupts it.
  const run = generation;
  wait(1300).then(() => run === generation && advance());
}

$('#restart-slot').append(chip('重新开局', () => {
  generation += 1;
  stepping = false;
  totals = [0, 0, 0, 0];
  handNo = 0;
  startHand(Math.floor(Math.random() * 4));
}));
startHand(dealer);
