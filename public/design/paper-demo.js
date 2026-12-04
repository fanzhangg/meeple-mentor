import {createPaper, flipPaper, initPaper, SHAPES} from '../paper.js';

initPaper(document);

const $ = selector => document.querySelector(selector);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const figure = (paper, title, detail) => {
  const wrap = el('figure');
  const caption = el('figcaption');
  caption.append(el('b', '', title));
  if (detail) caption.append(detail);
  wrap.append(paper, caption);
  return wrap;
};
const label = text => el('span', 'label', text);

const SUITS = [{s: '♠', red: false}, {s: '♥', red: true}, {s: '♦', red: true}, {s: '♣', red: false}];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const cardFace = ({rank, suit}) => {
  const face = el('span', `demo-card${suit.red ? ' red' : ''}`);
  for (const position of ['tl', 'br']) {
    const corner = el('span', `corner ${position}`, rank);
    corner.append(el('small', '', suit.s));
    face.append(corner);
  }
  face.append(el('span', 'pip', suit.s));
  return face;
};
const cardBack = () => {
  const mark = el('span', 'back-mark');
  const img = el('img');
  img.src = '../brand/meeple-mentor-icon-blue-gold-rims.png';
  img.alt = '';
  mark.append(img);
  return mark;
};

/* 01 · Elevation */
{
  const stage = $('#elevation-stage');
  const notes = ['与桌面齐平', '静置的卡牌', '手牌、板块', '浮起的面板', '对话框', '拖动中'];
  for (let z = 0; z <= 5; z += 1) {
    stage.append(figure(createPaper({shape: 'tile', elevation: z, interactive: true, back: false, label: `高度 ${z}`, front: label(`z${z}`)}), `z${z}`, notes[z]));
  }
}

/* 02 · Shapes */
{
  const stage = $('#shape-stage');
  const items = [
    [{shape: 'card', front: cardFace({rank: 'A', suit: SUITS[0]})}, '卡牌 card', '63 × 88'],
    [{shape: 'card-mini', side: 'back', back: cardBack()}, '小卡 card-mini', '44 × 63 · 背面'],
    [{shape: 'tile', front: label('tile')}, '板块 tile', '40 × 40'],
    [{shape: 'hex', color: '#6f9d5f', front: label('')}, '六角格 hex', '尖顶'],
    [{shape: 'hex-flat', color: '#4f86b5', front: label('')}, '六角格 hex-flat', '平顶'],
    [{shape: 'token', color: '#d8aa3a', front: Object.assign(el('span', 'token-num'), {textContent: '5'})}, '指示物 token', '直径 24'],
    [{shape: 'sheet', front: label('sheet')}, '纸张 sheet', '148 × 210'],
    [{shape: 'board', elevation: 0, color: '#e7efe1', front: label('board · z0')}, '版图 board', '300 × 200 · 平放']
  ];
  for (const [options, title, detail] of items) {
    stage.append(figure(createPaper({interactive: true, label: title, back: options.back ?? false, ...options}), title, detail));
  }
}

/* 03 · States */
{
  const stage = $('#state-stage');
  const states = [['rest', '静置'], ['hover', '悬停'], ['pressed', '按下'], ['selected', '选中'], ['focus', '键盘焦点'], ['dragging', '拖动'], ['disabled', '不可用']];
  for (const [state, name] of states) {
    const paper = createPaper({shape: 'card', back: false, front: label(name)});
    if (state !== 'rest') paper.dataset.state = state;
    stage.append(figure(paper, name, state === 'rest' ? '' : `data-state="${state}"`));
  }
}

/* 04 · Motion: flip and drag */
{
  const wrap = $('#flip-demo');
  const card = createPaper({shape: 'card', interactive: true, label: '翻面示例', front: cardFace({rank: 'K', suit: SUITS[1]}), back: cardBack()});
  card.addEventListener('click', () => flipPaper(card));
  wrap.append(card, el('p', 'note', '点击卡牌翻面'));

  const board = $('#drag-board');
  const colors = ['#b9473f', '#2f6f9f', '#d8aa3a'];
  colors.forEach((color, i) => {
    const token = createPaper({shape: 'token', color, back: false, label: `指示物 ${i + 1}`, draggable: {
      bounds: (next, element) => {
        const max = {x: board.clientWidth - element.offsetWidth - element.offsetLeft, y: board.clientHeight - element.offsetHeight - element.offsetTop};
        return {x: Math.min(Math.max(next.x, -element.offsetLeft), max.x), y: Math.min(Math.max(next.y, -element.offsetTop), max.y)};
      }
    }});
    token.style.setProperty('--paper-unit', '2px');
    token.style.left = `${40 + i * 80}px`;
    token.style.top = '80px';
    board.append(token);
  });
  board.append(Object.assign(el('p', 'note', '拖动指示物'), {style: 'position:absolute;left:12px;bottom:4px;margin:0'}));
}

/* 05 · Playground */
{
  const form = $('#controls');
  const preview = $('#preview');
  const snippet = $('#snippet');
  for (const shape of SHAPES.filter(shape => shape !== 'custom')) form.shape.add(new Option(shape, shape));
  form.shape.value = 'card';
  let side = 'front';
  let frame = 0;
  let lastWidth = 0;

  const render = () => {
    frame = 0;
    const options = {shape: form.shape.value, elevation: Number(form.elevation.value), color: form.color.value, interactive: form.interactive.checked, side};
    form.elevationOut.value = `z${options.elevation}`;
    const wide = {board: 300, sheet: 148}[options.shape] ?? 63;
    preview.style.setProperty('--paper-unit', `${Math.max(.5, Math.min(2.4, (preview.clientWidth - 48) / wide))}px`);
    const front = options.shape.startsWith('card') ? cardFace({rank: 'Q', suit: SUITS[1]}) : label(options.shape);
    preview.replaceChildren(createPaper({...options, front, back: cardBack(), label: '预览'}));
    const shown = Object.entries(options).filter(([key, value]) => !(key === 'side' && value === 'front') && !(key === 'interactive' && !value))
      .map(([key, value]) => `${key}: ${typeof value === 'string' ? `'${value}'` : value}`);
    snippet.textContent = `createPaper({${shown.join(', ')}, front, back})`;
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(render); };
  form.addEventListener('input', schedule);
  form.addEventListener('change', schedule);
  $('#flip-button').addEventListener('click', async () => {
    side = side === 'front' ? 'back' : 'front';
    await flipPaper(preview.firstElementChild, side);
  });
  new ResizeObserver(([entry]) => {
    const width = Math.round(entry.contentRect.width);
    if (width !== lastWidth) { lastWidth = width; schedule(); }
  }).observe(preview);
}

/* 06 · Trick-taking table */
{
  const seats = [{name: '西家', id: 'west'}, {name: '北家', id: 'north'}, {name: '东家', id: 'east'}];
  const trick = $('#trick');
  const hand = $('#hand');
  const status = $('#trick-status');
  const seatRow = $('#seats');
  let hands;
  let lead;
  let leadPlay;
  let busy = false;

  const shuffle = list => {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  const name = card => `${card.suit.s}${card.rank}`;
  const value = card => RANKS.indexOf(card.rank);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

  const playToTrick = async (card, who, faceDown) => {
    const paper = createPaper({shape: 'card', elevation: 2, front: cardFace(card), back: cardBack(), side: faceDown ? 'back' : 'front', label: `${who}：${name(card)}`});
    paper.setAttribute('role', 'img');
    const slot = figure(paper, who);
    trick.append(slot);
    if (typeof slot.animate === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await slot.animate([{opacity: 0, transform: 'translateY(16px)'}, {opacity: 1, transform: 'none'}], {duration: 240, easing: 'cubic-bezier(0, 0, .2, 1)'}).finished;
    }
    if (faceDown) {
      await wait(200);
      await flipPaper(paper, 'front');
    }
  };

  const opponentPlays = async seat => {
    const cards = hands[seat.id];
    const follow = cards.filter(card => card.suit === lead.suit);
    const card = (follow.length ? follow : cards).sort((a, b) => value(b) - value(a))[0];
    cards.splice(cards.indexOf(card), 1);
    await playToTrick(card, seat.name, true);
    renderSeats();
    return {card, who: seat.name};
  };

  const renderSeats = () => {
    seatRow.replaceChildren(...seats.map(seat => {
      const box = el('div', 'seat');
      const paper = createPaper({shape: 'card-mini', side: 'back', back: cardBack(), front: ''});
      paper.setAttribute('aria-hidden', 'true');
      box.append(paper, el('span', '', `${seat.name} · ${hands[seat.id].length} 张`));
      return box;
    }));
  };

  const renderHand = () => {
    const canFollow = lead && hands.you.some(card => card.suit === lead.suit);
    hand.replaceChildren(...hands.you.map(card => {
      const playable = !busy && lead && (!canFollow || card.suit === lead.suit);
      const paper = createPaper({shape: 'card', elevation: 2, front: cardFace(card), back: false, interactive: true, label: `出 ${name(card)}`});
      if (!playable) paper.setAttribute('aria-disabled', 'true');
      paper.addEventListener('click', () => playable && playYours(card));
      return paper;
    }));
  };

  const playYours = async card => {
    busy = true;
    hands.you.splice(hands.you.indexOf(card), 1);
    renderHand();
    const played = [leadPlay, {card, who: '你'}];
    await playToTrick(card, '你', false);
    played.push(await opponentPlays(seats[1]));
    played.push(await opponentPlays(seats[2]));
    const winner = played.filter(play => play.card.suit === lead.suit).sort((a, b) => value(b.card) - value(a.card))[0];
    status.textContent = `${winner.who}以 ${name(winner.card)} 赢得这一墩。${winner.who === '你' ? '' : '跟同花色、点数最大的牌获胜。'}`;
    busy = false;
    lead = null;
    renderHand();
  };

  const deal = async () => {
    busy = true;
    const deck = shuffle(SUITS.flatMap(suit => RANKS.map(rank => ({rank, suit}))));
    hands = {west: deck.slice(0, 5), north: deck.slice(5, 10), east: deck.slice(10, 15), you: deck.slice(15, 20).sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || value(a) - value(b))};
    trick.replaceChildren();
    lead = null;
    renderSeats();
    renderHand();
    status.textContent = '西家先出牌…';
    lead = hands.west.shift();
    leadPlay = {card: lead, who: seats[0].name};
    await playToTrick(lead, seats[0].name, true);
    renderSeats();
    busy = false;
    renderHand();
    status.textContent = hands.you.some(card => card.suit === lead.suit)
      ? `西家首出 ${name(lead)}。你有${lead.suit.s}，必须跟出同花色。`
      : `西家首出 ${name(lead)}。你没有${lead.suit.s}，可以出任意一张。`;
  };
  $('#deal').addEventListener('click', () => !busy && deal());
  deal();
}
