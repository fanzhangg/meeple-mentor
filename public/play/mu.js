// Mü table: you (south) against three simple bots. Everything on the table is
// a paper from /paper.js; this file only decides what each paper shows and
// where it sits, and lets the papers travel between places.
import {createPaper, flipPaper, initPaper, landPaper, travelPaper} from '../paper.js';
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
let news = [];               // what happened since your last move, shown above the prompt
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
  if (tier) side.append(el('span', 'tag', TIER_TAG[tier]));
  face.append(el('span', 'glyph', look.glyph), side, el('span', 'n br', numeral(card.n)));
  return face;
}
const backFace = () => {
  const mark = el('span', 'back-mark');
  mark.append(el('span', '', 'Mü'));
  return mark;
};
const faceText = (title, detail) => {
  const node = el('span', 'face-text', title);
  if (detail) node.append(el('small', '', detail));
  return node;
};
const still = (paper, label) => {
  paper.setAttribute('role', 'img');
  paper.setAttribute('aria-label', label);
  return paper;
};

/** A card paper that remembers which card it is, so it can travel when re-rendered. */
function cardPaper(card, {shape = 'card', owner, hidden = false, interactive = false, label, elevation = 1}) {
  const paper = createPaper({
    shape, elevation, interactive, back: backFace(), front: cardFace(card),
    color: COLOR_LOOK[card.color].surface, side: hidden ? 'back' : 'front',
    label: label ?? cardName(card)
  });
  if (!interactive) still(paper, label ?? cardName(card));
  paper.dataset.card = card.id;
  paper.dataset.owner = owner;
  return paper;
}

function roleTokens(seat) {
  const tokens = [];
  const token = (text, color, ink, label) => tokens.push(still(createPaper({shape: 'token', color, ink, back: false, front: faceText(text)}), label));
  if (state.crown === seat) token('冠', '#d8aa3a', '#20374b', `皇冠，展示 ${mu.bid(state, seat)} 张`);
  if (state.shield === seat) token('盾', '#20374b', '#ffffff', `盾牌，展示 ${mu.bid(state, seat)} 张`);
  if (state.partner === seat) token('伴', '#f1dc9c', '#20374b', '皇冠的搭档');
  return tokens;
}

/* ---------------- Rendering ---------------- */

const actor = () => (state.phase === 'partner' ? state.crown : state.turn);
const yourMove = () => !stepping && ['auction', 'trump-shield', 'trump-crown', 'partner', 'play'].includes(state.phase) && actor() === YOU && !shownTrick;

function renderSeat(seat) {
  const box = $(`#seat-${seat}`);
  const name = el('div', 'seat-name', SEATS[seat]);
  if (state.dealer === seat) name.append(el('small', '', '发牌'));
  name.append(...roleTokens(seat));
  if (state.partner !== null) name.append(el('small', '', mu.teamOf(state, seat) === 'crown' ? '皇冠队' : '盾牌队'));

  const row = el('div', 'seat-row mini');
  const stack = el('div', 'pile');
  const handPaper = still(createPaper({shape: 'card-mini', elevation: 2, side: 'back', back: backFace(), front: ''}), `${state.hands[seat].length} 张手牌`);
  handPaper.dataset.stack = seat;
  if (!state.hands[seat].length) handPaper.style.opacity = '0';
  stack.append(handPaper, el('span', '', `手牌 ${state.hands[seat].length}`));
  const tricks = state.won[seat].length / 4;
  const wonPile = el('div', 'pile');
  const wonPaper = still(createPaper({shape: 'card-mini', elevation: 1, side: 'back', back: '', front: '', backColor: '#9fb3c3'}), `赢了 ${tricks} 墩`);
  wonPaper.dataset.won = seat;
  wonPile.append(wonPaper, el('span', '', `赢 ${tricks} 墩`));
  row.append(stack, wonPile);

  const display = el('div', 'fan mini');
  display.dataset.empty = state.phase === 'auction' ? '尚未展示' : '';
  for (const card of state.display[seat]) display.append(cardPaper(card, {shape: 'card-mini', owner: seat, label: `${SEATS[seat]}展示的${cardName(card)}`}));

  box.replaceChildren(name, row, display);
  if (actor() === seat && state.phase !== 'scored') box.dataset.turn = ''; else delete box.dataset.turn;
}

function renderIndicators() {
  const box = $('#indicators');
  const items = [];
  const indicator = (paper, caption) => {
    const wrap = el('div', 'indicator');
    wrap.append(paper, el('span', '', caption));
    items.push(wrap);
  };
  if (state.crown !== null) {
    const count = mu.bid(state, state.crown);
    indicator(still(createPaper({shape: 'tile', width: 64, elevation: 1, back: false, color: '#fbf3dc', front: faceText(`${SEATS[state.crown]} ${count} 张`, `目标 ${mu.teamGoal(count)} 分`)}), `皇冠：${SEATS[state.crown]}，目标 ${mu.teamGoal(count)}`), `皇冠 · 奖励 ${count}×10`);
  }
  if (state.shield !== null) {
    const count = mu.bid(state, state.shield);
    indicator(still(createPaper({shape: 'tile', width: 64, elevation: 1, back: false, color: '#2c4357', ink: '#fff', front: faceText(`${SEATS[state.shield]} ${count} 张`)}), `盾牌：${SEATS[state.shield]}`), `盾牌 · 奖励 ${count}×5`);
  }
  const {major, minor} = state.trumps;
  const trumpTile = (trump, caption) => {
    if (!trump) return;
    const colored = trump.type === 'color';
    const look = colored ? COLOR_LOOK[trump.value] : null;
    const front = trump.type === 'number' ? faceText(String(trump.value), '数字') : faceText(colored ? look.glyph : '✕', colored ? `${look.name}色` : '无将');
    indicator(still(createPaper({shape: 'tile', width: 44, elevation: 1, back: false, color: look?.surface ?? '#ffffff', ink: look?.ink ?? (colored ? '#fff' : '#20374b'), front}), `${caption}：${trumpName(trump)}`), `${caption} +${mu.trumpBonus(trump)}`);
  };
  if (major && minor && major.type !== 'none' && minor.type !== 'none' && major.type !== minor.type) {
    const color = major.type === 'color' ? major.value : minor.value;
    const number = major.type === 'number' ? major.value : minor.value;
    indicator(still(createPaper({shape: 'tile', width: 44, elevation: 1, back: false, color: COLOR_LOOK[color].surface, ink: COLOR_LOOK[color].ink ?? '#fff', front: faceText(String(number), '超级')}), `超级将牌：${COLOR_LOOK[color].name}${number}`), '超级将牌');
  }
  trumpTile(major, '主将');
  trumpTile(minor, '副将');
  box.replaceChildren(...items);
}

function renderTrick() {
  const box = $('#trick');
  box.toggleAttribute('data-idle', !['play', 'scored'].includes(state.phase));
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
  const box = $('#seat-0');
  const name = $('#you-name');
  name.replaceChildren(document.createTextNode('你'));
  if (state.dealer === YOU) name.append(el('small', '', '发牌'));
  name.append(...roleTokens(YOU));
  if (state.partner !== null) name.append(el('small', '', mu.teamOf(state, YOU) === 'crown' ? '皇冠队' : '盾牌队'));
  if (yourMove()) box.dataset.turn = ''; else delete box.dataset.turn;

  const playing = state.phase === 'play' && yourMove();
  const legal = playing ? new Set(mu.legalCards(state, YOU).map(card => card.id)) : null;
  const bidding = state.phase === 'auction' && yourMove();
  const byOrder = (a, b) => a.color - b.color || a.n - b.n;
  const sortKey = card => (state.phase === 'play' ? (mu.trumpTier(state, card) ? 10 + mu.trumpTier(state, card) : card.color) : card.color);

  const display = $('#your-display');
  display.replaceChildren(...[...state.display[YOU]].sort(byOrder).map(card => {
    const paper = cardPaper(card, {shape: 'card-mini', owner: YOU, interactive: playing, label: playing ? `出 ${cardName(card)}（展示区）` : `你展示的${cardName(card)}`});
    if (playing) {
      if (!legal.has(card.id)) paper.setAttribute('aria-disabled', 'true');
      paper.addEventListener('click', () => legal.has(card.id) && humanPlay(card));
    }
    return paper;
  }));

  const hand = $('#your-hand');
  const cards = [...state.hands[YOU]].sort((a, b) => sortKey(a) - sortKey(b) || a.n - b.n);
  hand.replaceChildren(...cards.map(card => {
    const paper = cardPaper(card, {owner: YOU, interactive: true, elevation: 2, label: bidding ? `选择 ${cardName(card)} 展示` : playing ? `出 ${cardName(card)}` : cardName(card)});
    if (bidding) {
      paper.setAttribute('aria-pressed', String(selected.has(card.id)));
      paper.addEventListener('click', () => {
        if (selected.has(card.id)) selected.delete(card.id); else selected.add(card.id);
        paper.setAttribute('aria-pressed', String(selected.has(card.id)));
        renderPrompt();
      });
    } else if (playing) {
      if (!legal.has(card.id)) paper.setAttribute('aria-disabled', 'true');
      paper.addEventListener('click', () => legal.has(card.id) && humanPlay(card));
    }
    return paper;
  }));
}

function renderTotals() {
  const box = $('#totals');
  box.replaceChildren(el('span', '', `第 ${handNo} 手`), ...SEATS.map((name, seat) => {
    const item = el('span', '', `${name} `);
    item.append(el('b', '', String(totals[seat])));
    return item;
  }));
}

/* ---------------- Prompt and choices ---------------- */

function auctionHint() {
  const own = mu.bid(state, YOU);
  const crownCount = mu.bid(state, state.crown);
  const lines = [];
  if (state.crown === null) lines.push('还没人展示。亮出任意张手牌就能拿到皇冠。');
  else if (state.crown === YOU) lines.push(`你是皇冠（${own} 张）。可以继续加牌，也可以过。`);
  else {
    lines.push(`皇冠是${SEATS[state.crown]}（${crownCount} 张）。你一共展示到 ${crownCount + 1} 张就能抢到皇冠`);
    if (state.shield !== YOU) lines[0] += state.shield === null ? '，少一点也能拿盾牌。' : `，超过 ${mu.bid(state, state.shield)} 张能抢盾牌。`;
    else lines[0] += '。';
  }
  lines.push(`亮出的牌决定你能选哪些将：只能选展示区里有的颜色或数字。已选 ${selected.size} 张。`);
  return lines.join(' ');
}

function playHint() {
  if (!state.trick.length) return `轮到你领出第 ${16 - state.hands[YOU].length - state.display[YOU].length} 墩。手牌和展示区的牌都能出。`;
  const led = mu.suitOf(state, state.trick[0].card);
  const canFollow = mu.holding(state, YOU).some(card => mu.suitOf(state, card) === led);
  if (!canFollow) return `领出的是${suitName(led)}，你没有，可以出任意一张。`;
  return led === 'trump'
    ? '领出的是将牌，你必须跟任意一张将牌（超级、主将或副将都行）。'
    : `领出的是${suitName(led)}，你必须跟${suitName(led)}。将牌已经不算原来的颜色。`;
}

function renderPrompt() {
  const status = $('#status');
  const actions = $('#actions');
  const lines = [...news];
  const buttons = [];
  const button = (text, primary, onClick, disabled = false) => {
    const b = el('button', `ui-button ${primary ? 'ui-button--primary' : 'ui-button--secondary'}`, text);
    b.type = 'button';
    b.disabled = disabled;
    b.addEventListener('click', onClick);
    buttons.push(b);
  };
  const mine = yourMove();

  if (state.phase === 'scored') {
    lines.push('这一手结束了。');
    button('下一手', true, () => startHand(mu.next(state.dealer)));
  } else if (!mine) {
    if (!shownTrick) lines.push(`等待${SEATS[actor()]}…`);
  } else if (state.phase === 'auction') {
    lines.push(auctionHint());
    button(selected.size ? `展示所选 ${selected.size} 张` : '展示所选', true, humanReveal, !selected.size);
    button('过', false, humanPass);
  } else if (state.phase === 'trump-shield' || state.phase === 'trump-crown') {
    const minor = state.phase === 'trump-shield';
    lines.push(minor
      ? '你是盾牌，先选副将：从你的展示区里挑一个颜色或数字，或者选无将。'
      : `你是皇冠，选主将（比副将大）。副将是${trumpName(state.trumps.minor)}。颜色和数字交叉的牌是超级将牌。`);
    buttons.push(trumpChoices());
  } else if (state.phase === 'partner') {
    lines.push('你是皇冠，挑一位搭档（不能挑盾牌）。看看各家展示区里有多少将牌。');
    buttons.push(partnerChoices());
  } else if (state.phase === 'play') {
    lines.push(playHint());
  }
  // What just happened in grey, what to do now in bold.
  const prompt = lines.length - news.length;
  status.replaceChildren(...lines.map((line, i) => el(i >= news.length && prompt ? 'strong' : 'span', '', line)));
  actions.replaceChildren(...buttons);
}

function trumpChoices() {
  const box = el('div', 'choices');
  for (const option of mu.trumpOptions(state, YOU)) {
    const look = option.type === 'color' ? COLOR_LOOK[option.value] : null;
    const front = option.type === 'color' ? faceText(look.glyph, `${look.name}色`) : option.type === 'number' ? faceText(String(option.value), '数字') : faceText('✕', '无将');
    const tile = createPaper({shape: 'tile', width: 44, elevation: 2, interactive: true, back: false, color: look?.surface ?? '#ffffff', ink: look?.ink ?? (look ? '#fff' : '#20374b'), front, label: `选${trumpName(option)}（奖励 ${mu.trumpBonus(option)}）`});
    tile.addEventListener('click', () => humanAct(() => mu.chooseTrump(state, YOU, option), `你选了${trumpName(option)}作${state.phase === 'trump-shield' ? '副将' : '主将'}。`));
    box.append(tile);
  }
  return box;
}

function partnerChoices() {
  const box = el('div', 'choices');
  for (const seat of mu.partnerOptions(state)) {
    const trumps = state.display[seat].filter(card => mu.trumpTier(state, card)).length;
    const tile = createPaper({shape: 'tile', width: 60, elevation: 2, interactive: true, back: false, front: faceText(SEATS[seat], `展示中将牌 ${trumps}`), label: `选${SEATS[seat]}当搭档`});
    tile.addEventListener('click', () => humanAct(() => mu.choosePartner(state, YOU, seat), `你选了${SEATS[seat]}当搭档。`));
    box.append(tile);
  }
  return box;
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
  renderIndicators();
  renderTrick();
  renderYou();
  renderPrompt();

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
  news.push(...state.log.slice(logged).map(describe).filter(Boolean));
  news = news.slice(-3);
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
        news = ['没有人展示任何牌，重新洗牌发牌。'];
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
  news = [];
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
  news = [`${SEATS[dealer]}发牌，每人 15 张。从${SEATS[dealer]}开始叫牌。`];
  fresh = true;
  render();
  // Let the deal land before anyone bids, so no re-render interrupts it.
  const run = generation;
  wait(1300).then(() => run === generation && advance());
}

$('#restart').addEventListener('click', () => {
  generation += 1;
  stepping = false;
  totals = [0, 0, 0, 0];
  handNo = 0;
  startHand(Math.floor(Math.random() * 4));
});
startHand(dealer);
