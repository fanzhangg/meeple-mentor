// Mü table. The page owns no game state: it draws frames from a connection
// (a match in this page against bots, or an online match on the server) and
// sends moves back. Everything on the table is a paper from /paper.js; this
// file decides what each paper shows and where it sits. Frames are played in
// order by the stage, which holds a finished trick on the table for a beat.
import {createPaper, flipPaper, initPaper, landPaper, paperLabel, travelPaper} from '../../paper.js';
import {collect, createStage, reconcile, wait} from '../../tabletop/stage.js';
import {createRemoteMatch, forgetSeat, joinRemoteMatch, localConnection, remoteConnection} from '../../tabletop/connection.js';
import * as mu from './engine.js';
import game from './game.js';
import {SUITS, installArt, roleIcon} from './art.js';

initPaper(document);
installArt(document);

const POS_NAMES = ['南家', '西家', '北家', '东家'];
const TIER_TAG = ['', '副', '主', '超'];
const PLAYING = ['auction', 'trump-shield', 'trump-crown', 'partner', 'play'];
const DOING = {auction: '叫牌中', 'trump-shield': '选将中', 'trump-crown': '选将中', partner: '选搭档', play: '出牌中'};
const TRICK_HOLD = 1300;
const FRAME_GAP = 450;
const DEAL_HOLD = 1300;
// 6 and 9 carry a dot so they read the same upside down.
const numeral = n => (n === 6 || n === 9 ? `${n}.` : String(n));

const $ = selector => document.querySelector(selector);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const cardName = card => `${SUITS[card.color].name}${card.n}`;
const trumpName = trump => (!trump || trump.type === 'none' ? '无将' : trump.type === 'color' ? `${SUITS[trump.value].name}色` : `数字 ${trump.value}`);
const suitName = suit => (suit === 'trump' ? '将牌' : `${SUITS[suit].name}色`);
const handKey = view => `${view.handNo}:${view.redeals}`;

/* ---------------- What is on the table now ---------------- */

let connection = null;
let stage = null;
let frame = null;            // the frame drawn now
let v = null;                // frame.view
let status = 'connecting';
let selected = new Set();
let held = null;             // a finished trick held on the table: {plays, winner, totals}
let sentSeq = null;          // a move was sent from the frame with this seq; wait for the next frame
let lastEvent = '';
let notice = '';             // an error to show under the prompt
let holdUntil = 0;
let fresh = false;           // a new deal: your cards fly in from the centre

const you = () => frame?.you ?? null;
const pos = seat => (seat - (you() ?? 0) + 4) % 4;
const who = seat => (seat === you() ? '你' : POS_NAMES[pos(seat)]);
const humans = () => frame.seats.filter(seat => seat.kind === 'human').length;
const missing = () => frame.seats.flatMap((seat, i) => (seat.joined ? [] : [i]));
const actor = () => frame.actors[0];
const settled = () => status === 'open' && !held && !frame.result && !missing().length && sentSeq !== frame.seq;
const yourMove = () => settled() && you() !== null && PLAYING.includes(v.phase) && frame.actors.includes(you());
const turnOf = seat => !held && PLAYING.includes(v.phase) && frame.actors.includes(seat) && !missing().length;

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
  const tier = v.phase === 'play' || v.phase === 'scored' ? mu.trumpTier(v, card) : 0;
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

/** A card paper that remembers which card it is (data-entity), so it can travel when re-rendered. */
function cardPaper(card, {shape = 'card', owner, interactive = false, label, elevation = 1}) {
  const paper = createPaper({
    shape, elevation, interactive, back: backFace(), front: cardFace(card),
    color: SUITS[card.color].main, backColor: '#2f3034', label: label ?? cardName(card)
  });
  if (!interactive) still(paper, label ?? cardName(card));
  paper.dataset.entity = card.id;
  paper.dataset.owner = owner;
  return paper;
}

/** A text action printed on a chip of paper. */
function chip(text, onClick, {primary = false, disabled = false, pressed} = {}) {
  const paper = createPaper({shape: 'chip', interactive: true, back: false, front: text, elevation: primary ? 2 : 1,
    color: primary ? 'var(--paper-accent)' : '#ffffff', ink: primary ? '#ffffff' : 'var(--paper-ink)'});
  paper.disabled = disabled;
  if (pressed !== undefined) paper.setAttribute('aria-pressed', String(pressed));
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
const rolesOf = seat => [v.crown === seat && 'crown', v.shield === seat && 'shield', v.partner === seat && 'partner'].filter(Boolean);

/* ---------------- Table ---------------- */

/** Name plate: name, role tokens, team; it lights up on that seat's turn. */
function namePlate(seat) {
  const plate = el('div', 'plate');
  plate.append(el('b', '', who(seat)), ...rolesOf(seat).map(role => roleToken(role)));
  const notes = [];
  const place = frame.seats[seat];
  if (!place.joined) notes.push('未加入');
  else if (humans() > 1 && seat !== you()) notes.push(place.kind === 'bot' ? '电脑' : '玩家');
  if (v.partner !== null) notes.push(mu.teamOf(v, seat) === 'crown' ? '皇冠队' : '盾牌队');
  if (v.dealer === seat) notes.push('发牌');
  if (notes.length) plate.append(el('span', 'note', notes.join(' · ')));
  if (turnOf(seat) && seat !== you()) plate.append(el('span', 'doing', DOING[v.phase]));
  if (v.phase === 'scored' && !held && humans() > 1 && v.ready.includes(seat)) plate.append(el('span', 'note', '✓'));
  return plate;
}

/** A face-down stack showing how many cards a seat holds. */
function handStack(seat) {
  const count = v.handCounts[seat];
  const paper = still(createPaper({shape: 'card-mini', elevation: 2, side: 'back', backColor: '#2f3034', back: backFace(paperLabel(count, '手牌')), front: ''}), `${count} 张手牌`);
  paper.dataset.stack = seat;
  if (!count) paper.style.opacity = '0';
  return paper;
}

function wonPile(seat) {
  const tricks = v.won[seat].length / 4;
  const paper = still(createPaper({shape: 'card-mini', elevation: 1, side: 'back', back: paperLabel(tricks, '墩'), front: '', backColor: '#d3dde6'}), `赢了 ${tricks} 墩`);
  paper.style.setProperty('--paper-back-ink', '#20374b');
  paper.dataset.won = seat;
  return paper;
}

function renderSeat(seat) {
  const box = $(`#pos-${pos(seat)}`);
  const piles = el('div', 'piles');
  piles.append(handStack(seat), wonPile(seat));
  const display = el('div', 'fan display');
  display.setAttribute('aria-label', `${who(seat)}的展示区`);
  for (const card of v.display[seat]) display.append(cardPaper(card, {shape: 'card-mini', owner: seat, label: `${who(seat)}展示的${cardName(card)}`}));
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

/** The hand's settings as two plain lines: who bid what and the goal, then the trumps, strongest first. */
function renderSetup() {
  const box = $('#setup');
  const rows = [];
  const roles = el('div', 'setup-row');
  for (const role of ['crown', 'shield']) {
    const seat = v[role];
    if (seat === null) continue;
    const count = mu.bid(v, seat);
    const item = el('span', `role role--${role}`);
    const icon = el('span', 'role-icon');
    icon.append(roleIcon(role));
    item.append(icon, el('b', '', `${ROLE_LOOK[role].name} ${who(seat)}`), el('span', '', `亮 ${count} 张`));
    if (role === 'crown') item.append(el('span', 'goal', `目标 ${mu.teamGoal(count)} 分`));
    roles.append(item);
  }
  if (roles.childElementCount) rows.push(roles);

  const {major, minor} = v.trumps;
  if (major || (minor && v.shield !== null)) {
    const order = el('div', 'setup-row trumps');
    order.append(el('span', 'label', '将牌 大→小'));
    const steps = [];
    if (major && minor && major.type !== 'none' && minor.type !== 'none' && major.type !== minor.type) {
      const color = major.type === 'color' ? major.value : minor.value;
      const n = major.type === 'number' ? major.value : minor.value;
      steps.push(['超级', trumpSwatch('super', {color, n}), cardName({color, n})]);
    }
    if (major) steps.push(['主将', trumpSwatch(major), trumpName(major)]);
    if (minor && v.shield !== null) steps.push(['副将', trumpSwatch(minor), trumpName(minor)]);
    steps.forEach(([name, swatch, text], i) => {
      if (i) order.append(el('span', 'gt', '›'));
      const step = el('span', 'step');
      step.append(swatch, el('span', 'step-text', `${name} ${text}`));
      order.append(step);
    });
    rows.push(order);
  } else if (['trump-shield', 'trump-crown'].includes(v.phase)) {
    rows.push(el('div', 'setup-row trumps', '将牌待定'));
  }
  box.replaceChildren(...rows);
  box.hidden = !rows.length;
}

function renderCenter() {
  const box = $('#trick');
  if (missing().length && connection?.kind === 'remote') {
    box.replaceChildren(inviteSheet());
    return;
  }
  if ((v.phase === 'scored' && !held) || frame.result) {
    box.replaceChildren(scoreSheet());
    return;
  }
  const plays = held?.plays ?? v.trick;
  const best = plays.length ? mu.trickWinner(v, plays) : -1;
  box.replaceChildren(...plays.map(({seat, card}, i) => {
    const slot = el('div', `slot slot-${pos(seat)}`);
    const paper = cardPaper(card, {owner: seat, label: `${who(seat)}出的${cardName(card)}${i === best ? '，目前最大' : ''}`});
    if (i === best) paper.dataset.mark = '';
    slot.append(paper);
    return slot;
  }));
}

function scoreSheet() {
  const {score} = v;
  const body = el('div', 'score');
  if (frame.result) {
    body.append(el('h2', '', `比赛结束 · ${frame.result.winners.map(who).join('、')}获胜`));
    body.append(el('p', '', `共打了 ${frame.result.hands} 手。`));
  } else {
    body.append(el('h2', '', score.winner === 'crown' ? '皇冠队获胜' : '盾牌队获胜'));
    body.append(el('p', '', `皇冠队（${mu.crownTeam(v).map(who).join('、')}）拿到 ${score.crownPoints} 分，目标 ${score.goal} 分。`));
  }
  const table = el('table');
  const head = el('tr');
  for (const text of ['', '牌点', '叫牌奖励', '将牌奖励', '本手', '累计']) head.append(el('th', '', text));
  table.append(head);
  for (const row of score.rows) {
    const tr = el('tr', mu.teamOf(v, row.seat) === score.winner ? 'win' : '');
    for (const value of [who(row.seat), row.cards, row.bidBonus || '—', row.trumpBonus || '—', row.total, v.totals[row.seat]]) tr.append(el('td', '', String(value)));
    table.append(tr);
  }
  body.append(table);
  const sheet = still(createPaper({shape: 'sheet', width: 300, height: 214, elevation: 2, back: false, front: body}), '本手计分');
  sheet.dataset.sheet = `${handKey(v)}:${Boolean(frame.result)}`;
  return sheet;
}

const inviteLink = () => new URL(`?match=${encodeURIComponent(connection.id)}`, location.href).href;

/** While seats are empty: the link to send, on a sheet in the middle of the table. */
function inviteSheet() {
  const body = el('div', 'invite');
  const names = missing().map(who).join('、');
  body.append(el('h2', '', '把链接发给朋友'), el('p', '', `打开就能入座，还差 ${names}。人齐了就开始。`));
  const link = el('input', 'invite-link');
  link.readOnly = true;
  link.value = inviteLink();
  link.setAttribute('aria-label', '邀请链接');
  link.addEventListener('focus', () => link.select());
  const row = el('div', 'invite-actions');
  row.append(chip('复制链接', async event => {
    try {
      await navigator.clipboard.writeText(link.value);
      event.currentTarget.querySelector('.paper__front').textContent = '已复制';
    } catch {
      link.focus();
    }
  }, {primary: true}));
  if (navigator.share) row.append(chip('分享', () => navigator.share({title: 'Mü', text: '来和我打一局 Mü', url: link.value}).catch(() => {})));
  body.append(link, row);
  const sheet = createPaper({shape: 'sheet', width: 300, height: 196, elevation: 2, back: false, front: body});
  sheet.dataset.sheet = 'invite';
  return sheet;
}

function renderYou() {
  const seat = you();
  if (seat === null) return renderWatcher();
  $('#you-plate').replaceChildren(namePlate(seat));
  $('#pos-0').toggleAttribute('data-turn', yourMove() || (v.phase === 'scored' && frame.actors.includes(seat) && settled()));

  const playing = v.phase === 'play' && yourMove();
  const legal = playing ? new Set(mu.legalCards(v, seat).map(card => card.id)) : null;
  const bidding = v.phase === 'auction' && yourMove();
  const byOrder = (a, b) => a.color - b.color || a.n - b.n;
  const sortKey = card => (v.phase === 'play' ? (mu.trumpTier(v, card) ? 10 + mu.trumpTier(v, card) : card.color) : card.color);
  const playable = (paper, card) => {
    if (!legal.has(card.id)) paper.setAttribute('aria-disabled', 'true');
    paper.addEventListener('click', () => legal.has(card.id) && act({type: 'play', id: card.id}));
  };

  $('#your-display').replaceChildren(...[...v.display[seat]].sort(byOrder).map(card => {
    const paper = cardPaper(card, {shape: 'card-mini', owner: seat, interactive: playing, label: playing ? `出 ${cardName(card)}（展示区）` : `你展示的${cardName(card)}`});
    if (playing) playable(paper, card);
    return paper;
  }));

  const cards = [...v.hands[seat]].sort((a, b) => sortKey(a) - sortKey(b) || a.n - b.n);
  for (const id of selected) if (!cards.some(card => card.id === id)) selected.delete(id);
  $('#your-hand').replaceChildren(...cards.map(card => {
    const paper = cardPaper(card, {owner: seat, interactive: true, elevation: 2, label: bidding ? `选择 ${cardName(card)} 展示` : playing ? `出 ${cardName(card)}` : cardName(card)});
    if (bidding) {
      paper.setAttribute('aria-pressed', String(selected.has(card.id)));
      paper.addEventListener('click', () => {
        if (selected.has(card.id)) selected.delete(card.id); else selected.add(card.id);
        paper.setAttribute('aria-pressed', String(selected.has(card.id)));
        renderBar();
      });
    } else if (playing) playable(paper, card);
    else paper.setAttribute('aria-disabled', 'true');
    return paper;
  }));
}

/** Watching: the south seat is drawn like any other seat. */
function renderWatcher() {
  $('#you-plate').replaceChildren(namePlate(0));
  $('#pos-0').toggleAttribute('data-turn', turnOf(0));
  $('#your-display').replaceChildren(...v.display[0].map(card => cardPaper(card, {shape: 'card-mini', owner: 0, label: `南家展示的${cardName(card)}`})));
  $('#your-hand').replaceChildren(handStack(0));
}

function renderTotals() {
  const totals = held?.totals ?? v.totals;
  $('#totals').replaceChildren(el('span', 'hand-no', `第 ${v.handNo} 手`), ...[0, 1, 2, 3].map(p => {
    const seat = ((you() ?? 0) + p) % 4;
    const item = el('span', '', who(seat));
    item.append(el('b', '', String(totals[seat])));
    return item;
  }));
}

/* ---------------- Action bar (just above your hand) ---------------- */

/** One short line: whose move, and what to do next. */
function promptText() {
  if (status === 'gone') return {text: '这个对局已经结束了（服务器可能重启过）', yours: false};
  if (status !== 'open') return {text: '连接断了，正在重连…', yours: false};
  if (frame.result) return {text: `比赛结束 · ${frame.result.winners.map(who).join('、')}获胜`, yours: false};
  if (missing().length) return {text: `等待${missing().map(who).join('、')}加入…`, yours: false};
  if (held) {
    const win = held.plays[mu.trickWinner(v, held.plays)];
    const points = held.plays.reduce((sum, play) => sum + play.card.points, 0);
    return {text: `${who(win.seat)}赢下这一墩 · ${points} 分`, yours: false};
  }
  if (v.phase === 'scored') {
    const end = v.score.winner === 'crown' ? '本手结束 · 皇冠队获胜' : '本手结束 · 盾牌队获胜';
    if (you() !== null && (!frame.actors.includes(you()) || sentSeq === frame.seq)) return {text: `${end} · 等其他玩家…`, yours: false};
    return {text: end, yours: false};
  }
  if (v.phase === 'redeal') return {text: actor() === you() ? '没人亮牌，请重新发牌' : `没人亮牌，等${who(actor())}重新发牌`, yours: actor() === you()};
  if (!yourMove()) return {text: `${who(actor())}${DOING[v.phase]}…`, yours: false};
  if (v.phase === 'auction') {
    const crown = v.crown === null ? '' : ` · 皇冠${who(v.crown)} ${mu.bid(v, v.crown)} 张`;
    return {text: `选牌亮出，或者过${crown}`, yours: true};
  }
  if (v.phase === 'trump-shield') return {text: '选副将', yours: true};
  if (v.phase === 'trump-crown') return {text: `选主将 · 副将是${trumpName(v.trumps.minor)}`, yours: true};
  if (v.phase === 'partner') return {text: '选一位搭档', yours: true};
  if (!v.trick.length) return {text: '领出一张牌', yours: true};
  const led = mu.suitOf(v, v.trick[0].card);
  const canFollow = mu.holding(v, you()).some(card => mu.suitOf(v, card) === led);
  return {text: canFollow ? `跟出${suitName(led)}` : `没有${suitName(led)}，出任意一张`, yours: true};
}

function barActions() {
  if (status === 'gone') return [chip('和电脑玩', playLocal, {primary: true})];
  if (!settled() || you() === null) return [];
  if (v.phase === 'scored') return frame.actors.includes(you()) ? [chip('下一手', () => act({type: 'ready'}), {primary: true})] : [];
  if (v.phase === 'redeal') return actor() === you() ? [chip('重新发牌', () => act({type: 'pass'}), {primary: true})] : [];
  if (!yourMove()) return [];
  if (v.phase === 'auction') {
    return [
      chip(selected.size ? `亮出 ${selected.size} 张` : '亮出', () => act({type: 'reveal', ids: [...selected]}), {primary: true, disabled: !selected.size}),
      chip('过', () => act({type: 'pass'}))
    ];
  }
  if (v.phase === 'trump-shield' || v.phase === 'trump-crown') {
    return mu.trumpOptions(v, you()).map(option => {
      const paper = createPaper({shape: 'tile', width: 34, height: 52, elevation: 2, interactive: true, back: false, color: '#ffffff', front: trumpToken(option), label: `选${trumpName(option)}，奖励 ${mu.trumpBonus(option)}`});
      paper.addEventListener('click', () => act({type: 'trump', trump: option}));
      return paper;
    });
  }
  if (v.phase === 'partner') {
    return mu.partnerOptions(v).map(seat => {
      const trumps = v.display[seat].filter(card => mu.trumpTier(v, card)).length;
      return chip(`${who(seat)} · 展示将牌 ${trumps}`, () => act({type: 'partner', seat}));
    });
  }
  return [];
}

function renderBar() {
  const {text, yours} = promptText();
  const prompt = $('#prompt');
  prompt.textContent = text;
  prompt.toggleAttribute('data-yours', yours);
  $('#last').textContent = notice || lastEvent;
  $('#last').toggleAttribute('data-error', Boolean(notice));
  $('#actions').replaceChildren(...barActions());
}

/* ---------------- Drawing a frame ---------------- */

function describe(entry) {
  if (!entry) return '';
  const name = who(entry.seat);
  if (entry.type === 'redeal') return `没人亮牌，${who(v.dealer)}重新发牌`;
  if (entry.type === 'reveal') return `${name}亮出 ${entry.count} 张（共 ${entry.total} 张）${entry.became === 'crown' ? '，拿到皇冠' : entry.became === 'shield' ? '，拿到盾牌' : ''}`;
  if (entry.type === 'pass') return `${name}过`;
  if (entry.type === 'auction-end') return `叫牌结束：皇冠${who(entry.crown)}${entry.shield === null ? '，没有盾牌' : `，盾牌${who(entry.shield)}`}`;
  if (entry.type === 'trump') return `${name}选了${trumpName(entry.trump)}作${entry.role === 'major' ? '主将' : '副将'}`;
  if (entry.type === 'partner') return `${name}选了${who(entry.partner)}当搭档`;
  if (entry.type === 'trick') {
    const win = entry.plays[mu.trickWinner(v, entry.plays)];
    return `${who(entry.winner)}用${cardName(win.card)}赢下上一墩`;
  }
  return '';
}

/**
 * Draw a frame. Papers that show the same card as before travel from where
 * they were; a card that was hidden in another seat's hand comes from that
 * seat's stack and turns face up on the way; a new deal flies in from the centre.
 */
function draw(next, previous) {
  frame = next;
  v = next.view;
  const newDeal = !previous || handKey(previous.view) !== handKey(v);
  if (newDeal) {
    fresh = true;
    selected = new Set();
    lastEvent = v.log[0]?.type === 'redeal' ? describe(v.log[0]) : `${who(v.dealer)}发牌`;
  } else if (v.log.length > previous.view.log.length) {
    lastEvent = describe(v.log.at(-1)) || lastEvent;
  }
  if (previous && next.seq !== previous.seq) notice = '';

  const centre = $('#trick').getBoundingClientRect();
  const deck = new DOMRect(centre.left + centre.width / 2 - 20, centre.top + centre.height / 2 - 28, 40, 56);
  let dealt = 0;
  reconcile($('#main'), () => {
    renderTotals();
    for (const seat of [0, 1, 2, 3]) if (seat !== (you() ?? 0)) renderSeat(seat);
    renderSetup();
    renderCenter();
    renderYou();
    renderBar();
  }, {
    enter(paper) {
      const owner = Number(paper.dataset.owner);
      if (owner === you()) {
        if (fresh && paper.closest('#your-hand')) travelPaper(paper, {from: deck, delay: dealt++ * 35});
        return;
      }
      const stack = document.querySelector(`[data-stack="${owner}"]`);
      if (!stack) return;
      paper.dataset.side = 'back';
      // Turn it over while it is still in the air: the two motions overlap.
      travelPaper(paper, {from: stack.getBoundingClientRect()});
      setTimeout(() => paper.isConnected && flipPaper(paper, 'front'), 260);
    }
  });
  const sheet = document.querySelector('[data-sheet]');
  if (sheet && sheet.dataset.sheet !== draw.sheet) landPaper(sheet, {enter: true});
  draw.sheet = sheet?.dataset.sheet;
  holdUntil = performance.now() + (fresh ? DEAL_HOLD : FRAME_GAP);
  fresh = false;
}

/**
 * Pacing: keep frames apart, and when the new frame finished a trick, show
 * the full trick (winner marked) for a beat, then sweep it to the winner.
 */
async function pace(next, previous) {
  await wait(holdUntil - performance.now());
  if (!previous || handKey(previous.view) !== handKey(next.view)) return;
  const done = next.view.log.slice(previous.view.log.length).filter(entry => entry.type === 'trick').at(-1);
  if (!done) return;
  held = {plays: done.plays, winner: done.winner, totals: previous.view.totals};
  try {
    draw(next, previous);
    await wait(TRICK_HOLD);
    const target = document.querySelector(`[data-won="${done.winner}"]`) ?? $('#you-plate');
    await collect(document.querySelectorAll('#trick [data-entity]'), target.getBoundingClientRect());
  } finally {
    held = null;
  }
}

/** Draw the frame on the table again after something local changed. */
function redraw() {
  if (!frame || stage?.busy) return;
  renderTotals();
  renderYou();
  renderBar();
}

async function act(move) {
  if (!frame || !connection || sentSeq === frame.seq) return;
  const seq = frame.seq;
  sentSeq = seq;
  if (move.type === 'reveal' || move.type === 'pass') selected = new Set();
  redraw();
  try {
    await connection.send(move, {seq});
  } catch (error) {
    sentSeq = null;
    // A stale table or a turn that moved on fixes itself with the next frame.
    if (error.code !== 'stale' && error.code !== 'turn') notice = error.code === 'offline' ? '连不上服务器，没能出牌' : `没能出牌：${error.message}`;
    redraw();
  }
}

/* ---------------- Connections ---------------- */

let unsubscribe = [];

function connect(next) {
  for (const stop of unsubscribe) stop();
  connection?.close();
  connection = next;
  const own = createStage({render: (f, p) => own === stage && draw(f, p), pace: (f, p) => (own === stage ? pace(f, p) : undefined)});
  stage = own;
  frame = null;
  held = null;
  sentSeq = null;
  notice = '';
  draw.sheet = undefined;
  $('#invite-open-slot').hidden = connection.kind !== 'local';
  $('#restart-slot .paper__front').textContent = connection.kind === 'local' ? '重新开局' : '和电脑玩';
  unsubscribe = [
    connection.onStatus(value => {
      status = value;
      if (frame) redraw(); else message(value === 'gone' ? '这个对局已经结束了（服务器可能重启过）' : '正在连接…', value === 'gone' ? [chip('和电脑玩', playLocal, {primary: true})] : []);
    }),
    connection.subscribe(f => own === stage && stage.push(f))
  ];
}

/** Before any frame: an empty table with one line of text. */
function message(text, actions = []) {
  frame = null;
  for (const id of ['#pos-1', '#pos-2', '#pos-3', '#setup', '#trick', '#your-display', '#your-hand', '#you-plate', '#totals']) $(id).replaceChildren();
  $('#setup').hidden = true;
  $('#prompt').textContent = text;
  $('#prompt').removeAttribute('data-yours');
  $('#last').textContent = '';
  $('#actions').replaceChildren(...actions);
}

function playLocal() {
  if (location.search) history.replaceState(null, '', location.pathname);
  connect(localConnection(game, {seats: ['human', 'bot', 'bot', 'bot']}));
}

async function playOnline(id) {
  message('正在入座…');
  $('#invite-open-slot').hidden = true;
  try {
    const {seat, token} = await joinRemoteMatch(id);
    connect(remoteConnection({id, token, seat}));
  } catch (error) {
    forgetSeat(id);
    const text = error.code === 'gone' ? '找不到这个对局：可能已经结束，或者服务器重启过' : '在线对局需要游戏服务器，现在连不上';
    message(text, [chip('和电脑玩', playLocal, {primary: true})]);
  }
}

/* ---------------- Inviting friends ---------------- */

const dialog = $('#invite');
let friends = 1;

function renderInvite(error = '') {
  const body = el('div', 'invite');
  body.append(el('h2', '', '邀请朋友'), el('p', '', '选几位朋友一起打，其余座位由电脑来坐。'));
  const counts = el('div', 'invite-actions');
  counts.setAttribute('role', 'group');
  counts.setAttribute('aria-label', '朋友人数');
  for (const n of [1, 2, 3]) counts.append(chip(`${n} 位朋友`, () => { friends = n; renderInvite(); }, {pressed: friends === n}));
  const go = el('div', 'invite-actions');
  go.append(chip('创建对局', createOnline, {primary: true}), chip('取消', () => dialog.close()));
  body.append(counts, go);
  if (error) body.append(el('p', 'invite-error', error));
  const sheet = createPaper({shape: 'sheet', width: 310, height: error ? 236 : 196, elevation: 3, back: false, front: body});
  $('#invite-sheet').replaceChildren(sheet);
}

async function createOnline() {
  try {
    const seats = ['human', ...Array.from({length: 3}, (_, i) => (i < friends ? 'human' : 'bot'))];
    const created = await createRemoteMatch({game: game.id, seats});
    dialog.close();
    history.pushState(null, '', `?match=${encodeURIComponent(created.id)}`);
    connect(remoteConnection({id: created.id, token: created.token, seat: created.seat}));
  } catch (error) {
    renderInvite(error.code === 'offline' ? '在线对局需要游戏服务器。这个网址只放了静态页面，只能和电脑玩。' : `没能创建对局：${error.message}`);
  }
}

$('#invite-open-slot').append(Object.assign(chip('邀请朋友', () => { renderInvite(); dialog.showModal(); }), {id: 'invite-open'}));
$('#restart-slot').append(chip('重新开局', playLocal));
dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
addEventListener('popstate', () => start());

function start() {
  const id = new URLSearchParams(location.search).get('match');
  if (id && /^[A-Za-z0-9_-]{6,32}$/.test(id)) playOnline(id);
  else playLocal();
}
start();
