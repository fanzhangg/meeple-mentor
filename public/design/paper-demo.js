import {createPaper, flipPaper, initPaper, landPaper, springEasing, SHAPES, SPRINGS} from '../paper.js';

initPaper(document);

const $ = selector => document.querySelector(selector);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const svg = (tag, attrs = {}) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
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

/* Feel switch */
{
  const main = $('#main');
  const buttons = [...document.querySelectorAll('[data-feel]')];
  for (const button of buttons) {
    button.addEventListener('click', () => {
      main.dataset.paperSpring = button.dataset.feel;
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
    });
  }
}

/* Spring curve: easing values plotted over time, with the target line. */
const curve = (spring, {width = 240, height = 110} = {}) => {
  const {easing, duration, overshoot} = springEasing(spring);
  const values = easing.slice(7, -1).split(',').map(Number);
  const top = 1.35;
  const y = v => height - 14 - (v / top) * (height - 24);
  const path = values.map((v, i) => `${i ? 'L' : 'M'}${(i / (values.length - 1) * width).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const plot = svg('svg', {viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': `弹簧曲线，${duration} 毫秒，回弹 ${Math.round(overshoot * 100)}%`});
  plot.append(svg('line', {x1: 0, x2: width, y1: y(1), y2: y(1)}), svg('path', {class: 'curve', d: path}));
  const caption = svg('text', {x: 0, y: height});
  caption.textContent = `${duration}ms · 回弹 ${Math.round(overshoot * 100)}%`;
  plot.append(caption);
  return plot;
};

/* 01 · Springs */
{
  const stage = $('#springs');
  const names = {soft: ['柔软', '临界阻尼，几乎不越过目标，像厚纸板。'], bouncy: ['弹跳', '明显回弹一两次，像扑克牌。默认手感。'], snappy: ['干脆', '很快到位，轻微回弹，适合频繁操作。']};
  for (const [key, spring] of Object.entries(SPRINGS)) {
    const column = el('div', 'spring');
    column.dataset.paperSpring = key;
    const tile = createPaper({shape: 'card', elevation: 2, interactive: true, back: false, label: `${names[key][0]}：点击落下`, front: cardFace({rank: 'A', suit: SUITS[key === 'bouncy' ? 1 : 0]})});
    tile.addEventListener('click', () => landPaper(tile));
    column.append(el('h3', '', `${names[key][0]} · k${spring.stiffness} / c${spring.damping}`), curve(spring), tile, el('p', '', names[key][1]));
    stage.append(column);
  }
}

/* 02 · States */
{
  const stage = $('#state-stage');
  const states = [['rest', '静置'], ['hover', '悬停'], ['pressed', '按下'], ['selected', '选中'], ['dragging', '拿起'], ['focus', '键盘焦点'], ['disabled', '不可用']];
  for (const [state, name] of states) {
    const paper = createPaper({shape: 'card', back: false, front: label(name)});
    if (state !== 'rest') paper.dataset.state = state;
    stage.append(figure(paper, name, state === 'rest' ? '' : `data-state="${state}"`));
  }
}

/* 03 · Shapes and heights */
{
  const stage = $('#shape-stage');
  const items = [
    [{shape: 'card', front: cardFace({rank: 'A', suit: SUITS[0]})}, '卡牌 card', '63 × 88 · 高度 1'],
    [{shape: 'card-mini', elevation: 2, side: 'back', back: cardBack()}, '小卡 card-mini', '44 × 63 · 高度 2'],
    [{shape: 'tile', front: label('tile')}, '板块 tile', '40 × 40'],
    [{shape: 'hex', color: '#6f9d5f', front: label('')}, '六角格 hex', '尖顶'],
    [{shape: 'hex-flat', color: '#4f86b5', front: label('')}, '六角格 hex-flat', '平顶'],
    [{shape: 'token', color: '#d8aa3a', front: Object.assign(el('span', 'token-num'), {textContent: '5'})}, '指示物 token', '直径 24'],
    [{shape: 'sheet', front: label('sheet')}, '纸张 sheet', '148 × 210'],
    [{shape: 'board', elevation: 0, color: '#e7efe1', front: label('board · 高度 0')}, '版图 board', '300 × 200 · 平放']
  ];
  for (const [options, title, detail] of items) {
    stage.append(figure(createPaper({interactive: true, label: title, back: options.back ?? false, ...options}), title, detail));
  }
}

/* 04 · Motion: flip and drag */
{
  const wrap = $('#flip-demo');
  const card = createPaper({shape: 'card', elevation: 2, interactive: true, label: '翻面示例', front: cardFace({rank: 'K', suit: SUITS[1]}), back: cardBack()});
  card.addEventListener('click', () => flipPaper(card));
  wrap.append(card, el('p', 'note', '点击卡牌翻面'));

  const board = $('#drag-board');
  ['#b9473f', '#2f6f9f', '#d8aa3a'].forEach((color, i) => {
    const token = createPaper({shape: 'token', color, back: false, label: `指示物 ${i + 1}`, draggable: {
      bounds: (next, element) => ({
        x: Math.min(Math.max(next.x, -element.offsetLeft), board.clientWidth - element.offsetWidth - element.offsetLeft),
        y: Math.min(Math.max(next.y, -element.offsetTop), board.clientHeight - element.offsetHeight - element.offsetTop)
      })
    }});
    token.style.setProperty('--paper-unit', '2px');
    token.style.left = `${40 + i * 80}px`;
    token.style.top = '80px';
    board.append(token);
  });
  board.append(Object.assign(el('p', 'note', '拖动指示物：拿起会卷一下，放下会弹一下'), {style: 'position:absolute;left:12px;bottom:4px;margin:0'}));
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
    const spring = {stiffness: Number(form.stiffness.value), damping: Number(form.damping.value)};
    const {easing, duration, overshoot} = springEasing(spring);
    form.stiffnessOut.value = spring.stiffness;
    form.dampingOut.value = `${spring.damping}（回弹 ${Math.round(overshoot * 100)}%，${duration}ms）`;
    form.elevationOut.value = form.elevation.value;
    preview.style.setProperty('--paper-spring', easing);
    preview.style.setProperty('--paper-spring-time', `${duration}ms`);
    const options = {shape: form.shape.value, elevation: Number(form.elevation.value), color: form.color.value, interactive: true, side};
    const wide = {board: 300, sheet: 148}[options.shape] ?? 63;
    preview.style.setProperty('--paper-unit', `${Math.max(.5, Math.min(2.4, (preview.clientWidth - 48) / wide))}px`);
    const front = options.shape.startsWith('card') ? cardFace({rank: 'Q', suit: SUITS[1]}) : label(options.shape);
    const paper = createPaper({...options, front, back: cardBack(), label: '预览'});
    paper.addEventListener('click', () => landPaper(paper));
    preview.replaceChildren(paper);
    snippet.textContent = `// 弹簧\nconst {easing, duration} = springEasing({stiffness: ${spring.stiffness}, damping: ${spring.damping}});\ntable.style.setProperty('--paper-spring', easing);\ntable.style.setProperty('--paper-spring-time', duration + 'ms');\n\n// 纸张\ncreatePaper({shape: '${options.shape}', elevation: ${options.elevation}, color: '${options.color}', interactive: true, front, back});`;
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
    const paper = createPaper({shape: 'card', elevation: 1, front: cardFace(card), back: cardBack(), side: faceDown ? 'back' : 'front', label: `${who}：${name(card)}`});
    paper.setAttribute('role', 'img');
    trick.append(figure(paper, who));
    // Turn the card over as soon as it touches the table; the bounce and the flip overlap.
    const landing = landPaper(paper, {enter: true});
    await wait(280);
    return faceDown ? flipPaper(paper, 'front') : landing;
  };

  const opponentPlays = async seat => {
    const cards = hands[seat.id];
    const follow = cards.filter(card => card.suit === lead.suit);
    const card = (follow.length ? follow : cards).sort((a, b) => value(b) - value(a))[0];
    cards.splice(cards.indexOf(card), 1);
    const shown = playToTrick(card, seat.name, true);
    renderSeats();
    await wait(650);   // the next player starts while this card is still settling
    return {card, who: seat.name, shown};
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
    await wait(200);
    played.push(await opponentPlays(seats[1]));
    played.push(await opponentPlays(seats[2]));
    await Promise.all(played.map(play => play.shown));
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
