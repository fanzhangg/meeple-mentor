import {createPiece, flipPiece, SHAPES, MATERIALS, TEXTURES} from '../cardboard.js';

const $ = selector => document.querySelector(selector);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const figure = (piece, title, detail) => {
  const wrap = el('figure');
  const caption = el('figcaption');
  caption.append(el('b', '', title));
  if (detail) caption.append(detail);
  wrap.append(piece, caption);
  return wrap;
};
const label = text => el('span', 'face-label', text);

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
  const mark = el('span', 'demo-back-mark');
  const img = el('img');
  img.src = '../brand/meeple-mentor-icon-blue-gold-rims.png';
  img.alt = '';
  mark.append(img);
  return mark;
};
const art = className => el('span', className);

/* 01 · Shapes */
{
  const stage = $('#shape-stage');
  const sheet = art('sheet-art');
  for (let i = 0; i < 6; i += 1) sheet.append(el('i'));
  const token = art('token-art'); token.textContent = '5';
  const tileArt = label('40 × 40');
  const items = [
    [{shape: 'card', material: 'card', front: cardFace({rank: 'A', suit: SUITS[0]})}, '卡牌 card', '63 × 88 mm'],
    [{shape: 'card-mini', material: 'card', side: 'back', back: cardBack()}, '小卡 card-mini', '44 × 63 mm · 背面'],
    [{shape: 'tile', material: 'cardboard', front: tileArt}, '板块 tile', '40 × 40 mm'],
    [{shape: 'hex', material: 'cardboard', front: art('hex-art')}, '六角格 hex', '尖顶 · 50 mm'],
    [{shape: 'hex-flat', material: 'cardboard', front: art('hex-art')}, '六角格 hex-flat', '平顶 · 50 mm'],
    [{shape: 'token', material: 'cardboard', front: token}, '指示物 token', '直径 24 mm'],
    [{shape: 'sheet', material: 'paper', front: sheet}, '纸张 sheet', 'A5 · 148 × 210 mm'],
    [{shape: 'board', material: 'board', fold: 'quarter', front: art('board-art')}, '版图 board', '300 × 200 mm · 四折']
  ];
  for (const [options, title, detail] of items) stage.append(figure(createPiece({back: options.back ?? false, ...options}), title, detail));
}

/* 02 · Thickness */
{
  const stage = $('#thickness-stage');
  for (const [mm, name] of [[0.1, '纸张'], [0.35, '卡牌'], [1, '薄纸板'], [2, '标准纸板'], [3, '厚纸板'], [4.5, '双层板']]) {
    stage.append(figure(createPiece({shape: 'tile', material: 'cardboard', thickness: mm, back: false, front: label(`${mm} mm`)}), name, `${mm} mm`));
  }
  const deck = el('div', 'deck');
  for (let i = 0; i < 12; i += 1) {
    const card = createPiece({shape: 'card', material: 'card', side: 'back', back: cardBack(), front: ''});
    card.style.top = `calc(${(11 - i) * 1.2} * var(--piece-mm))`;
    deck.append(card);
  }
  stage.append(figure(deck, '牌堆', '12 张 × 0.35 mm'));
}

/* 03 · Materials and textures */
{
  const materials = $('#material-stage');
  const notes = {paper: '0.1 mm · 哑光', card: '0.35 mm · 亚麻', cardboard: '2 mm · 灰芯', board: '2.5 mm · 黑色包边'};
  for (const material of MATERIALS) materials.append(figure(createPiece({shape: 'tile', material, back: false}), material, notes[material]));
  const textures = $('#texture-stage');
  const textureNotes = {smooth: '覆膜光面', linen: '亚麻压纹', matte: '哑光颗粒', kraft: '牛皮纸纤维'};
  for (const texture of TEXTURES) {
    textures.append(figure(createPiece({shape: 'tile', material: 'cardboard', texture, color: texture === 'kraft' ? '#c9a77c' : undefined, back: false}), texture, textureNotes[texture]));
  }
}

/* 04 · Playground */
{
  const form = $('#controls');
  const preview = $('#preview');
  const snippet = $('#snippet');
  const defaults = {paper: 0.1, card: 0.35, cardboard: 2, board: 2.5};
  const colors = {paper: '#fbf8f1', card: '#fffdf8', cardboard: '#f3ead8', board: '#eef1e8'};
  for (const shape of SHAPES.filter(shape => shape !== 'custom')) form.shape.add(new Option(shape, shape));
  for (const material of MATERIALS) form.material.add(new Option(material, material));
  for (const texture of TEXTURES) form.texture.add(new Option(texture, texture));
  form.shape.value = 'hex';
  form.material.value = 'cardboard';
  form.thickness.value = defaults.cardboard;
  let side = 'front';

  const render = () => {
    const scale = Number(form.scale.value);
    const options = {
      shape: form.shape.value,
      material: form.material.value,
      texture: form.texture.value || undefined,
      thickness: Number(form.thickness.value),
      color: form.color.value,
      side
    };
    form.thicknessOut.value = `${options.thickness} mm`;
    form.scaleOut.value = `1 mm = ${scale}px`;
    const fitted = Math.min(scale, (preview.clientWidth - 48) / ({board: 300, sheet: 148}[options.shape] ?? 63));
    preview.style.setProperty('--piece-mm', `${Math.max(fitted, 0.5)}px`);
    const front = options.shape.startsWith('card') ? cardFace({rank: 'Q', suit: SUITS[1]}) : options.shape.startsWith('hex') ? art('hex-art') : undefined;
    preview.replaceChildren(createPiece({...options, front, back: cardBack()}));
    const shown = Object.entries(options).filter(([, value]) => value !== undefined && value !== 'front')
      .map(([key, value]) => `${key}: ${typeof value === 'number' ? value : `'${value}'`}`);
    snippet.textContent = `createPiece({${shown.join(', ')}, front, back})`;
  };
  form.material.addEventListener('change', () => {
    form.thickness.value = defaults[form.material.value];
    form.color.value = colors[form.material.value];
  });
  // Coalesce input/change/resize into one rebuild per frame.
  let queued = 0;
  const schedule = () => { queued ||= requestAnimationFrame(() => { queued = 0; render(); }); };
  form.addEventListener('input', schedule);
  form.addEventListener('change', schedule);
  $('#flip-button').addEventListener('click', async () => {
    side = side === 'front' ? 'back' : 'front';
    await flipPiece(preview.firstElementChild, side);
    render();
  });
  let lastWidth = -1;
  new ResizeObserver(([entry]) => {
    const width = Math.round(entry.contentRect.width);
    if (width !== lastWidth) { lastWidth = width; schedule(); }
  }).observe(preview);
  render();
}

/* 05 · Trick-taking table */
{
  const seats = [{name: '西家', id: 'west'}, {name: '北家', id: 'north'}, {name: '东家', id: 'east'}];
  const trick = $('#trick');
  const hand = $('#hand');
  const status = $('#trick-status');
  const seatRow = $('#seats');
  let hands;
  let lead;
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
    const piece = createPiece({shape: 'card', material: 'card', front: cardFace(card), back: cardBack(), side: faceDown ? 'back' : 'front', label: `${who}：${name(card)}`});
    piece.setAttribute('role', 'img');
    trick.append(figure(piece, who));
    if (faceDown) {
      await wait(250);
      await flipPiece(piece, 'front');
    }
  };

  const opponentPlays = async seat => {
    const cards = hands[seat.id];
    const follow = cards.filter(card => card.suit === lead.suit);
    const pool = follow.length ? follow : cards;
    const card = pool.sort((a, b) => value(b) - value(a))[0];
    cards.splice(cards.indexOf(card), 1);
    await playToTrick(card, seat.name, true);
    renderSeats();
    return {card, who: seat.name};
  };

  const renderSeats = () => {
    seatRow.replaceChildren(...seats.map(seat => {
      const box = el('div', 'seat');
      const piece = createPiece({shape: 'card-mini', material: 'card', side: 'back', back: cardBack(), front: ''});
      piece.setAttribute('aria-hidden', 'true');
      box.append(piece, el('span', '', `${seat.name} · ${hands[seat.id].length} 张`));
      return box;
    }));
  };

  const renderHand = () => {
    const canFollow = lead && hands.you.some(card => card.suit === lead.suit);
    hand.replaceChildren(...hands.you.map(card => {
      const playable = !busy && (!canFollow || card.suit === lead.suit);
      const piece = createPiece({shape: 'card', material: 'card', front: cardFace(card), back: false, interactive: true, label: `出 ${name(card)}`});
      if (!playable) piece.setAttribute('aria-disabled', 'true');
      piece.addEventListener('click', () => playable && playYours(card));
      return piece;
    }));
  };

  const playYours = async card => {
    busy = true;
    hands.you.splice(hands.you.indexOf(card), 1);
    renderHand();
    const played = [trickPlays[0], {card, who: '你'}];
    await playToTrick(card, '你', false);
    played.push(await opponentPlays(seats[1]));
    played.push(await opponentPlays(seats[2]));
    const winner = played.filter(play => play.card.suit === lead.suit).sort((a, b) => value(b.card) - value(a.card))[0];
    status.textContent = `${winner.who}以 ${name(winner.card)} 赢得这一墩。${winner.who === '你' ? '' : '跟同花色、点数最大的牌获胜。'}`;
    busy = false;
    lead = null;
    renderHand();
    hand.querySelectorAll('.piece').forEach(piece => piece.setAttribute('aria-disabled', 'true'));
  };

  let trickPlays = [];
  const deal = async () => {
    busy = true;
    const deck = shuffle(SUITS.flatMap(suit => RANKS.map(rank => ({rank, suit}))));
    hands = {west: deck.slice(0, 5), north: deck.slice(5, 10), east: deck.slice(10, 15), you: deck.slice(15, 20).sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || value(a) - value(b))};
    trick.replaceChildren();
    lead = null;
    renderSeats();
    renderHand();
    status.textContent = '西家先出牌…';
    const westCard = hands.west[0];
    hands.west.splice(0, 1);
    lead = westCard;
    await playToTrick(westCard, seats[0].name, true);
    trickPlays = [{card: westCard, who: seats[0].name}];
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
