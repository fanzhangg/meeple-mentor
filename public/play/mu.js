// Mü table: you (south) against three simple bots. Everything on the table is
// a paper from /paper.js; this file only decides what each paper shows and
// where it sits, and lets the papers travel between places.
import {createPaper, flipPaper, initPaper, landPaper, paperLabel, travelPaper} from '../paper.js';
import * as mu from './mu-engine.js';
import {botBid, botPartner, botPlay, botTrump} from './mu-bots.js';

initPaper(document);

const YOU = 0;
const SEATS = ['你', '西家', '北家', '东家'];
const COLOR_LOOK = [
  {name: '绿', surface: '#4f8f5b', glyph: '●'},
  {name: '黄', surface: '#e2b13a', ink: '#3b2c06', glyph: '▲'},
  {name: '紫', surface: '#7461b0', glyph: '■'},
  {name: '蓝', surface: '#2f7fc1', glyph: '◆'},
  {name: '红', surface: '#c4473d', glyph: '★'}
];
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
const cardName = card => `${COLOR_LOOK[card.color].name}${card.n}`;
const trumpName = trump => (!trump || trump.type === 'none' ? '无将' : trump.type === 'color' ? `${COLOR_LOOK[trump.value].name}色` : `数字 ${trump.value}`);
const suitName = suit => (suit === 'trump' ? '将牌' : `${COLOR_LOOK[suit].name}色`);

let state;
let totals = [0, 0, 0, 0];
let handNo = 0;
let dealer = Math.floor(Math.random() * 4);
let selected = new Set();
let shownTrick = null;       // a finished trick held on the table before it is collected
let history = [];            // what happened this hand, for the coach's log
let stepping = false;
let fresh = false;           // a new deal: cards in your hand fly in from the centre
let generation = 0;          // bumps on restart so a running bot loop stops

/* ---------------- Papers ---------------- */

function cardFace(card) {
  const look = COLOR_LOOK[card.color];
  const face = el('span', 'mu-card');
  if (look.ink) face.style.setProperty('--card-ink', look.ink);
  const side = el('span', 'side');
  const dots = el('span', 'dots');
  for (let i = 0; i < card.points; i += 1) dots.append(el('i'));
  side.append(el('span', 'n', numeral(card.n)), el('span', 'g', look.glyph), dots);
  const tier = state.phase === 'play' || state.phase === 'scored' ? mu.trumpTier(state, card) : 0;
  if (tier) side.append(el('span', 'paper__badge', TIER_TAG[tier]));
  face.append(el('span', 'glyph', look.glyph), side, el('span', 'n br', numeral(card.n)));
  return face;
}
const backFace = () => el('span', 'back-mark', 'Mü');
const still = (paper, label) => {
  paper.setAttribute('role', 'img');
  paper.setAttribute('aria-label', label);
  return paper;
};

/** A card paper that remembers which card it is, so it can travel when re-rendered. */
function cardPaper(card, {shape = 'card', owner, interactive = false, label, elevation = 1}) {
  const paper = createPaper({
    shape, elevation, interactive, back: backFace(), front: cardFace(card),
    color: COLOR_LOOK[card.color].surface, label: label ?? cardName(card)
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
  crown: {text: '冠', color: '#d8aa3a', ink: '#20374b', name: '皇冠'},
  shield: {text: '盾', color: '#20374b', ink: '#ffffff', name: '盾牌'},
  partner: {text: '伴', color: '#f1dc9c', ink: '#20374b', name: '搭档'}
};
const roleToken = (role, size = 1) => {
  const look = ROLE_LOOK[role];
  const token = still(createPaper({shape: 'token', color: look.color, ink: look.ink, back: false, front: paperLabel(look.text)}), look.name);
  if (size !== 1) token.style.setProperty('--paper-unit', `calc(var(--paper-unit-base, 1.1px) * ${size})`);
  return token;
};
const rolesOf = seat => [state.crown === seat && 'crown', state.shield === seat && 'shield', state.partner === seat && 'partner'].filter(Boolean);

/** Name row shared by every seat: turn dot, name, role tokens, team. */
function seatName(seat, box) {
  box.replaceChildren(el('span', 'now'), el('b', '', SEATS[seat]), ...rolesOf(seat).map(role => roleToken(role)));
  const notes = [];
  if (state.partner !== null) notes.push(mu.teamOf(state, seat) === 'crown' ? '皇冠队' : '盾牌队');
  if (state.dealer === seat) notes.push('发牌');
  if (notes.length) box.append(el('span', 'team', notes.join(' · ')));
}

/* ---------------- Table ---------------- */

const actor = () => (state.phase === 'partner' ? state.crown : state.turn);
const yourMove = () => !stepping && ['auction', 'trump-shield', 'trump-crown', 'partner', 'play'].includes(state.phase) && actor() === YOU && !shownTrick;
const turnOf = seat => !shownTrick && state.phase !== 'scored' && state.phase !== 'redeal' && actor() === seat;

function renderSeat(seat) {
  const box = $(`#seat-${seat}`);
  const name = el('div', 'seat-name');
  seatName(seat, name);

  // Counts are printed on the piles themselves.
  const piles = el('div', 'piles mini');
  const count = state.hands[seat].length;
  const handPaper = still(createPaper({shape: 'card-mini', elevation: 2, side: 'back', back: paperLabel(count, '手牌'), front: ''}), `${count} 张手牌`);
  handPaper.dataset.stack = seat;
  if (!count) handPaper.style.opacity = '0';
  const tricks = state.won[seat].length / 4;
  const wonPaper = still(createPaper({shape: 'card-mini', elevation: 1, side: 'back', back: paperLabel(tricks, '墩'), front: '', backColor: '#c5d3de'}), `赢了 ${tricks} 墩`);
  wonPaper.style.setProperty('--paper-back-ink', '#20374b');
  wonPaper.dataset.won = seat;
  piles.append(handPaper, wonPaper);

  const display = el('div', 'fan mini');
  display.setAttribute('aria-label', `${SEATS[seat]}的展示区`);
  for (const card of state.display[seat]) display.append(cardPaper(card, {shape: 'card-mini', owner: seat, label: `${SEATS[seat]}展示的${cardName(card)}`}));

  box.replaceChildren(name, piles, display);
  box.toggleAttribute('data-turn', turnOf(seat));
}

function trumpLook(trump) {
  if (!trump || trump.type === 'none') return {color: '#ffffff', ink: 'var(--paper-ink)', title: '✕', caption: '无将'};
  if (trump.type === 'number') return {color: '#ffffff', ink: 'var(--paper-ink)', title: numeral(trump.value), caption: '数字'};
  const look = COLOR_LOOK[trump.value];
  return {color: look.surface, ink: look.ink ?? '#ffffff', title: look.glyph, caption: `${look.name}色`};
}
const tile = (look, {width = 44, interactive = false, label, elevation = 1} = {}) =>
  createPaper({shape: 'tile', width, elevation, interactive, back: false, color: look.color, ink: look.ink, front: paperLabel(look.title, look.caption), label});

/** The hand's settings: who holds Crown and Shield, and the trumps. */
function renderSetup() {
  const items = [];
  const figure = (paper, ...caption) => {
    const wrap = el('figure');
    const text = el('figcaption');
    text.append(...caption);
    wrap.append(paper, text);
    items.push(wrap);
  };
  for (const role of ['crown', 'shield']) {
    const seat = state[role];
    if (seat === null) continue;
    const count = mu.bid(state, seat);
    const caption = role === 'crown' ? `目标 ${mu.teamGoal(count)}` : `奖励 ${count}×5`;
    const paper = still(tile({color: '#ffffff', ink: 'var(--paper-ink)', title: `${count} 张`, caption}, {width: 52}), `${ROLE_LOOK[role].name}：${SEATS[seat]}，展示 ${count} 张，${caption}`);
    figure(paper, roleToken(role, .8), `${ROLE_LOOK[role].name} · ${SEATS[seat]}`);
  }
  const {major, minor} = state.trumps;
  if (major && minor && major.type !== 'none' && minor.type !== 'none' && major.type !== minor.type) {
    const color = major.type === 'color' ? major.value : minor.value;
    const number = major.type === 'number' ? major.value : minor.value;
    const look = COLOR_LOOK[color];
    figure(still(tile({color: look.surface, ink: look.ink ?? '#ffffff', title: numeral(number), caption: `${look.name}色`}), `超级将牌：${cardName({color, n: number})}`), '超级将牌');
  }
  if (major) figure(still(tile(trumpLook(major)), `主将：${trumpName(major)}`), `主将 · +${mu.trumpBonus(major)}`);
  if (minor && state.shield !== null) figure(still(tile(trumpLook(minor)), `副将：${trumpName(minor)}`), `副将 · +${mu.trumpBonus(minor)}`);
  $('#setup').replaceChildren(...items);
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
  seatName(YOU, $('#you-name'));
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
        renderCoach();
      });
    } else if (playing) playable(paper, card);
    return paper;
  }));
}

function renderTotals() {
  $('#totals').replaceChildren(el('span', '', `第 ${handNo} 手`), ...SEATS.map((name, seat) => {
    const item = el('span', '', name);
    item.append(el('b', '', String(totals[seat])));
    return item;
  }));
}

/* ---------------- Coach ---------------- */

const STEPS = ['叫牌', '选将', '组队', '出牌', '计分'];
const stepOf = phase => ({auction: 0, redeal: 0, 'trump-shield': 1, 'trump-crown': 1, partner: 2, play: 3, scored: 4})[phase];

function auctionWhy() {
  const own = mu.bid(state, YOU);
  const crownCount = mu.bid(state, state.crown);
  let lead;
  if (state.crown === null) lead = '还没人展示，亮出任意张就能拿到皇冠。';
  else if (state.crown === YOU) lead = `你是皇冠（${own} 张），可以继续加，也可以过。`;
  else {
    lead = `皇冠是${SEATS[state.crown]}（${crownCount} 张）。你一共亮到 ${crownCount + 1} 张就能抢皇冠`;
    lead += state.shield === YOU ? '。' : state.shield === null ? '，少一些也能拿盾牌。' : `，超过 ${mu.bid(state, state.shield)} 张能抢盾牌。`;
  }
  return `${lead}亮出的牌也决定你能选哪些将。已选 ${selected.size} 张。`;
}

function playWhy() {
  if (!state.trick.length) return ['领出一张牌', '这一墩由你先出。手牌和展示区的牌都能出。'];
  const led = mu.suitOf(state, state.trick[0].card);
  const canFollow = mu.holding(state, YOU).some(card => mu.suitOf(state, card) === led);
  if (!canFollow) return ['出任意一张', `领出的是${suitName(led)}，你没有，所以可以出任意一张。`];
  return led === 'trump'
    ? ['跟出一张将牌', '领出的是将牌，你必须跟将牌（超级、主将、副将都算）。']
    : [`跟出${suitName(led)}`, `领出的是${suitName(led)}，你有就必须跟。将牌已经不算原来的颜色。`];
}

/** What the coach says: whose move, what to do, why. */
function coachText() {
  const mine = yourMove();
  if (state.phase === 'scored') {
    return {who: '本手结束', prompt: state.score.winner === 'crown' ? '皇冠队获胜' : '盾牌队获胜', why: `皇冠队拿到 ${state.score.crownPoints} 分，目标 ${state.score.goal} 分。计分表在牌桌中央。`};
  }
  if (state.phase === 'redeal') return {who: '重新发牌', prompt: '', why: '没有人展示任何牌，重新洗牌发牌。'};
  if (shownTrick) {
    const win = shownTrick[mu.trickWinner(state, shownTrick)];
    const points = shownTrick.reduce((sum, play) => sum + play.card.points, 0);
    return {who: '这一墩结束', prompt: `${SEATS[win.seat]}赢下这一墩`, why: `${cardName(win.card)}最大，带走 ${points} 分。赢家领出下一墩。`};
  }
  if (!mine) {
    const why = {
      auction: '叫牌：展示最多的人拿皇冠，第二多的拿盾牌。所有人连续都过，叫牌结束。',
      'trump-shield': '盾牌先从自己的展示区里选副将。',
      'trump-crown': '皇冠再选主将，主将比副将大。',
      partner: '皇冠在挑搭档，不能挑盾牌。',
      play: state.trick.length ? `领出的是${suitName(mu.suitOf(state, state.trick[0].card))}，其他人有就必须跟。` : '赢家领出下一墩。'
    }[state.phase];
    return {who: `等待${SEATS[actor()]}…`, prompt: '', why};
  }
  if (state.phase === 'auction') return {who: '轮到你', prompt: '选几张手牌亮出来，或者过', why: auctionWhy()};
  if (state.phase === 'trump-shield') return {who: '轮到你', prompt: '选副将', why: '你是盾牌，先选。只能从你的展示区里挑颜色或数字，也可以选无将。赢了这手，选中的将牌给你们队加分。'};
  if (state.phase === 'trump-crown') return {who: '轮到你', prompt: '选主将', why: `副将是${trumpName(state.trumps.minor)}。主将比副将大，颜色和数字交叉的牌是超级将牌。`};
  if (state.phase === 'partner') return {who: '轮到你', prompt: '挑一位搭档', why: '不能挑盾牌。看看各家展示区：将牌多的玩家更能帮你拿分。'};
  const [prompt, why] = playWhy();
  return {who: '轮到你', prompt, why};
}

function coachActions() {
  if (state.phase === 'scored') return [chip('下一手', () => startHand(mu.next(state.dealer)), {primary: true})];
  if (!yourMove()) return [];
  if (state.phase === 'auction') {
    return [
      chip(selected.size ? `展示 ${selected.size} 张` : '展示所选', humanReveal, {primary: true, disabled: !selected.size}),
      chip('过', humanPass)
    ];
  }
  if (state.phase === 'trump-shield' || state.phase === 'trump-crown') {
    return mu.trumpOptions(state, YOU).map(option => {
      const look = trumpLook(option);
      const paper = tile({...look, caption: `${look.caption} +${mu.trumpBonus(option)}`}, {interactive: true, elevation: 2, width: 46, label: `选${trumpName(option)}，奖励 ${mu.trumpBonus(option)}`});
      paper.addEventListener('click', () => humanAct(() => mu.chooseTrump(state, YOU, option)));
      return paper;
    });
  }
  if (state.phase === 'partner') {
    return mu.partnerOptions(state).map(seat => {
      const trumps = state.display[seat].filter(card => mu.trumpTier(state, card)).length;
      const paper = tile({color: '#ffffff', ink: 'var(--paper-ink)', title: SEATS[seat], caption: `展示中将牌 ${trumps}`}, {interactive: true, elevation: 2, width: 64, label: `选${SEATS[seat]}当搭档`});
      paper.addEventListener('click', () => humanAct(() => mu.choosePartner(state, YOU, seat)));
      return paper;
    });
  }
  return [];
}

function renderCoach() {
  const current = stepOf(state.phase);
  $('#steps').replaceChildren(...STEPS.map((name, i) => {
    const item = el('li', '', name);
    if (i < current) item.dataset.done = '';
    if (i === current) item.setAttribute('aria-current', 'step');
    return item;
  }));
  const {who, prompt, why} = coachText();
  const whoLine = $('#now-who');
  whoLine.textContent = who;
  whoLine.toggleAttribute('data-yours', who === '轮到你');
  $('#prompt').textContent = prompt;
  $('#why').textContent = why ?? '';
  $('#actions').replaceChildren(...coachActions());
  $('#log').replaceChildren(...history.slice(-6).reverse().map(line => el('li', '', line)));
}

/**
 * Re-render the table. Papers that show the same card as before travel from
 * where they were; a card that was hidden in a bot's hand comes from that
 * seat's stack and turns face up on arrival.
 */
function render() {
  const before = new Map();
  for (const paper of document.querySelectorAll('[data-card]')) before.set(paper.dataset.card, paper.getBoundingClientRect());
  renderTotals();
  for (const seat of [1, 2, 3]) renderSeat(seat);
  renderSetup();
  renderTrick();
  renderYou();
  renderCoach();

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
  if (entry.type === 'reveal') return `${who}展示了 ${entry.count} 张（共 ${entry.total} 张）${entry.became === 'crown' ? '，拿到皇冠' : entry.became === 'shield' ? '，拿到盾牌' : ''}。`;
  if (entry.type === 'pass') return `${who}过。`;
  if (entry.type === 'auction-end') return `叫牌结束：皇冠是${SEATS[entry.crown]}${entry.shield === null ? '，没有盾牌' : `，盾牌是${SEATS[entry.shield]}`}。`;
  if (entry.type === 'trump') return `${who}选了${trumpName(entry.trump)}作${entry.role === 'major' ? '主将' : '副将'}。`;
  if (entry.type === 'partner') return `${who}选了${SEATS[entry.partner]}当搭档。`;
  if (entry.type === 'trick') {
    const win = entry.plays[mu.trickWinner(state, entry.plays)];
    const points = entry.plays.reduce((sum, play) => sum + play.card.points, 0);
    return `${SEATS[entry.winner]}用${cardName(win.card)}赢下这一墩（${points} 分）。`;
  }
  return '';
}

/** Apply one move, then show it: a finished trick stays on the table for a beat, marked, before it is collected. */
async function apply(move) {
  const logged = state.log.length;
  move();
  history.push(...state.log.slice(logged).map(describe).filter(Boolean));
  if (state.phase === 'play' || state.phase === 'scored') {
    const done = state.lastTrick && state.log.at(-1)?.type === 'trick' && state.log.length > logged;
    if (done) {
      shownTrick = state.lastTrick.plays;
      render();
      await wait(1300);
      const target = document.querySelector(`[data-won="${state.lastTrick.winner}"]`) ?? $('#you-name');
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
  history = [`${SEATS[dealer]}发牌，每人 15 张，从${SEATS[dealer]}开始叫牌。`];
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
