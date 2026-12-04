// Mü's look, drawn for this page. The layout follows the real cards (a suit
// coloured card, an illustrated band down the middle, cream side panels,
// big outlined numbers in every corner, point icons on the panels) but the
// art is original and abstract: line motifs, not the published illustrations.
// Everything is one SVG sprite injected once; faces reference it with <use>,
// so 60 cards share the same few shapes.

export const SUITS = Object.freeze([
  {key: 'green', name: '绿', main: '#2f8a4e', light: '#5fae6e', deep: '#1f5f37'},
  {key: 'yellow', name: '黄', main: '#f0a51f', light: '#f6c443', deep: '#b66a0c'},
  {key: 'purple', name: '紫', main: '#4b3f79', light: '#7a6aa6', deep: '#2e264f'},
  {key: 'blue', name: '蓝', main: '#2b7fd0', light: '#5fa6e6', deep: '#1b5794'},
  {key: 'red', name: '红', main: '#d0392f', light: '#e9675a', deep: '#8f1f1a'}
]);

const INK = '#2b2b2e';
const svgNS = 'http://www.w3.org/2000/svg';

/* Card frame (63 × 88): cream side panels with wavy edges and white strands in the coloured corners. */
const FRAME = `
<symbol id="mu-frame" viewBox="0 0 63 88" preserveAspectRatio="none">
  <path d="M1.5 23.5 C6 20.5 12 23.5 18 20.5 V67.5 C12 64.5 6 67.5 1.5 64.5 Z" fill="#f7f2e6" stroke="#fff" stroke-width=".8"/>
  <path d="M45 20.5 C51 23.5 57 20.5 61.5 23.5 V64.5 C57 67.5 51 64.5 45 67.5 Z" fill="#f7f2e6" stroke="#fff" stroke-width=".8"/>
  <g fill="none" stroke="#fff" stroke-linecap="round">
    <path d="M18 0 V88 M45 0 V88" stroke-width="1.1"/>
    <path d="M18 15 C13 17 9 12 2 16 M18 73 C13 71 9 76 2 72 M45 15 C50 17 54 12 61 16 M45 73 C50 71 54 76 61 72" stroke-width=".7" opacity=".9"/>
    <path d="M10 0 C12 7 7 13 11 21 M53 0 C51 7 56 13 52 21 M10 88 C12 81 7 75 11 67 M53 88 C51 81 56 75 52 67" stroke-width=".55" opacity=".75"/>
  </g>
</symbol>`;

/* The illustrated band (27 × 88), one abstract motif per suit. */
function band(suit) {
  const id = `mu-band-${suit.key}`;
  const grad = `<linearGradient id="${id}-g" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="${suit.deep}"/><stop offset=".5" stop-color="${suit.main}"/><stop offset="1" stop-color="${suit.deep}"/></linearGradient>`;
  const line = (d, w = .7, color = '#fff', extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
  const outlined = (d, w = 1.1) => line(d, w + .8, INK, 'opacity=".55"') + line(d, w);
  let art = '';
  if (suit.key === 'yellow') {
    // Tufts of fire stacked down the band, crossed by loose strands.
    for (let i = 0; i < 8; i += 1) {
      const x = i % 2 ? 15 : 6;
      const y = 5 + i * 10.5;
      art += `<path d="M${x} ${y + 5} q1 -6 4 -5 q-1 2 2 3 q1 -3 4 -2 q-2 3 0 5 q-5 2 -10 -1 z" fill="${suit.light}" stroke="${INK}" stroke-width=".45"/>`;
      art += `<circle cx="${x + 7.5}" cy="${y + 3.2}" r="1.1" fill="#fff" stroke="${INK}" stroke-width=".35"/>`;
    }
    art += line('M3 0 C10 20 0 40 9 60 S5 80 12 88', .5) + line('M24 0 C17 22 27 44 18 64 S22 82 15 88', .5) + line('M13 0 C20 30 6 55 14 88', .4, '#fff', 'opacity=".8"');
  } else if (suit.key === 'green') {
    // Wing arcs over a spiral.
    for (let i = 0; i < 5; i += 1) art += outlined(`M2 ${10 + i * 6} C10 ${4 + i * 6} 20 ${8 + i * 7} 25 ${20 + i * 7}`, .7);
    art += outlined('M13.5 74 m-7 0 a7 7 0 1 1 14 0 a5.5 5.5 0 1 1 -11 0 a4 4 0 1 1 8 0 a2.5 2.5 0 1 1 -5 0', .8);
    art += line('M4 50 C9 46 16 54 23 48', .6, '#d8ecd9');
  } else if (suit.key === 'red') {
    // A braid down the left, a sweeping plume on the right.
    let a = 'M7 0';
    let b = 'M3 0';
    for (let y = 0; y < 88; y += 6) {
      a += ` C9.5 ${y + 1.5} 0.5 ${y + 4.5} 3 ${y + 6}`;
      b += ` C0.5 ${y + 1.5} 9.5 ${y + 4.5} 7 ${y + 6}`;
    }
    art += line(a, .6) + line(b, .6);
    art += `<path d="M24 12 C12 18 11 34 17 46 C21 54 14 62 18 76 C10 64 9 50 12 40 C14 30 16 18 24 12 Z" fill="${suit.light}" stroke="${INK}" stroke-width=".5"/>`;
    art += outlined('M22 20 C16 26 15 36 19 44', .6) + outlined('M24 52 C18 58 17 68 21 80', .6);
  } else if (suit.key === 'blue') {
    // Long waves pouring down, splashing at the foot.
    for (let i = 0; i < 6; i += 1) {
      const x = 3 + i * 4.2;
      art += line(`M${x} 0 C${x + 5} 18 ${x - 4} 34 ${x + 2} 52 S${x - 3} 70 ${x + 1} 80`, i % 2 ? .45 : .7, '#fff', `opacity="${i % 2 ? .7 : .95}"`);
    }
    art += `<path d="M1 82 C6 74 10 80 13.5 72 C17 80 21 74 26 82 L26 88 L1 88 Z" fill="#e6f2fb" opacity=".85"/>`;
  } else {
    // A knot of loops with a crouching curve over it.
    for (let i = 0; i < 4; i += 1) art += outlined(`M13.5 ${52 + i * 9} c-9 -5 -9 6 0 3 c9 -3 9 8 0 3`, .55);
    art += `<path d="M4 34 C6 22 16 16 24 20 C20 22 18 26 20 30 C16 28 12 30 12 36 C12 42 18 44 22 48 C14 50 6 44 4 34 Z" fill="#cfcadf" stroke="${INK}" stroke-width=".5"/>`;
    art += outlined('M6 10 C12 4 18 8 22 4', .6);
  }
  return `<symbol id="${id}" viewBox="0 0 27 88" preserveAspectRatio="none"><defs>${grad}</defs><rect width="27" height="88" fill="url(#${id}-g)"/>${art}</symbol>`;
}

/* Point icons: one small mark per suit, printed dark in a white disc. */
const ICON = {
  yellow: 'M2 7.5 q.5 -4 3 -3.5 q-.5 1.5 1.5 2 q.5 -2 2.5 -1 q-1 2 0 3.5 q-3.5 1 -7 -1 z',
  green: 'M1.5 6 C3 2 6 2 8.5 3 C7 4 6.5 5 7 6.5 C5.5 5.5 4 6 1.5 6 Z M3 7 C5 6.5 7 7 8.5 8',
  red: 'M8.5 1.5 C4 3 3 6 4.5 8.5 C5 6 6.5 4 8.5 1.5 Z M2 8.5 C3 7.5 4 7.5 4.5 8.5',
  blue: 'M1 6 C2.5 4 4 4 5 6 S7.5 8 9 6 M1 3.5 C2.5 1.5 4 1.5 5 3.5 S7.5 5.5 9 3.5',
  purple: 'M5 5.5 C3 5.5 2.5 8.5 5 8.5 S7 5.5 5 5.5 Z M2.5 4.5 a1 1 0 1 0 .1 0 M4.2 2.8 a1 1 0 1 0 .1 0 M6 2.8 a1 1 0 1 0 .1 0 M7.6 4.5 a1 1 0 1 0 .1 0'
};
const icons = () => SUITS.map(suit => {
  const stroke = suit.key === 'blue' || suit.key === 'green' ? `stroke="${INK}" stroke-width=".9" fill="${suit.key === 'green' ? INK : 'none'}"` : `fill="${INK}"`;
  return `<symbol id="mu-icon-${suit.key}" viewBox="0 0 10 10"><path d="${ICON[suit.key]}" ${stroke} stroke-linecap="round"/></symbol>`;
}).join('');

/* Role marks from the indicators: a crown, a shield. */
const ROLES = `
<symbol id="mu-crown" viewBox="0 0 12 10"><path d="M1.5 8.5 V3 L4 5.5 L6 1.5 L8 5.5 L10.5 3 V8.5 Z" fill="none" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/></symbol>
<symbol id="mu-shield" viewBox="0 0 12 12"><path d="M2.5 1.5 H9.5 V6 C9.5 9 6 10.8 6 10.8 C6 10.8 2.5 9 2.5 6 Z" fill="none" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/></symbol>
<symbol id="mu-plus" viewBox="0 0 10 10"><path d="M5 1.5 V8.5 M1.5 5 H8.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></symbol>`;

/* Card back: charcoal with interlaced strands. */
const BACK = `
<symbol id="mu-back" viewBox="0 0 63 88" preserveAspectRatio="none">
  <rect width="63" height="88" fill="#2f3034"/>
  <g fill="none" stroke="#8d8f96" stroke-width=".7" stroke-linecap="round">
    <path d="M0 18 C16 10 22 30 31.5 22 S48 10 63 18 M0 70 C16 78 22 58 31.5 66 S48 78 63 70"/>
    <path d="M14 0 C8 20 20 30 12 44 S8 70 14 88 M49 0 C55 20 43 30 51 44 S55 70 49 88"/>
    <rect x="4" y="4" width="55" height="80" rx="3"/>
  </g>
</symbol>`;

/** Put the sprite into the page once. */
export function installArt(doc = document) {
  if (doc.getElementById('mu-art')) return;
  const sprite = doc.createElementNS(svgNS, 'svg');
  sprite.id = 'mu-art';
  sprite.setAttribute('aria-hidden', 'true');
  sprite.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  sprite.innerHTML = FRAME + SUITS.map(band).join('') + icons() + ROLES + BACK;
  doc.body.prepend(sprite);
}

/** An inline SVG that draws one or more sprite symbols. */
export function art(parts, {viewBox = '0 0 63 88', className = ''} = {}, doc = document) {
  const svg = doc.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  for (const {id, x = 0, y = 0, width, height} of parts) {
    const use = doc.createElementNS(svgNS, 'use');
    use.setAttribute('href', `#${id}`);
    for (const [k, v] of Object.entries({x, y, width, height})) if (v !== undefined) use.setAttribute(k, v);
    svg.append(use);
  }
  return svg;
}

/** A small role icon (crown, shield, plus) in the current text colour. */
const ROLE_BOX = {crown: [12, 10], shield: [12, 12], plus: [10, 10]};
export const roleIcon = (role, doc = document) => {
  const [width, height] = ROLE_BOX[role];
  return art([{id: `mu-${role}`, width, height}], {viewBox: `0 0 ${width} ${height}`, className: 'mu-icon'}, doc);
};
