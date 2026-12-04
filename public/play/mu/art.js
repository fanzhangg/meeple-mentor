// Mü's look for this page, simplified from the real components: suit
// coloured cards with cream side panels and outlined numbers, grey Crown,
// charcoal Shield. Card faces are plain CSS (see index.html); this file holds
// the suit colours and a small SVG sprite for the role marks.

export const SUITS = Object.freeze([
  {key: 'green', name: '绿', main: '#2f8a4e', light: '#5fae6e', deep: '#1f5f37'},
  {key: 'yellow', name: '黄', main: '#f0a51f', light: '#f6c443', deep: '#b66a0c'},
  {key: 'purple', name: '紫', main: '#4b3f79', light: '#7a6aa6', deep: '#2e264f'},
  {key: 'blue', name: '蓝', main: '#2b7fd0', light: '#5fa6e6', deep: '#1b5794'},
  {key: 'red', name: '红', main: '#d0392f', light: '#e9675a', deep: '#8f1f1a'}
]);

const svgNS = 'http://www.w3.org/2000/svg';

/* Role marks from the indicators: a crown, a shield. */
const ROLES = `
<symbol id="mu-crown" viewBox="0 0 12 10"><path d="M1.5 8.5 V3 L4 5.5 L6 1.5 L8 5.5 L10.5 3 V8.5 Z" fill="none" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/></symbol>
<symbol id="mu-shield" viewBox="0 0 12 12"><path d="M2.5 1.5 H9.5 V6 C9.5 9 6 10.8 6 10.8 C6 10.8 2.5 9 2.5 6 Z" fill="none" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/></symbol>
<symbol id="mu-plus" viewBox="0 0 10 10"><path d="M5 1.5 V8.5 M1.5 5 H8.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></symbol>`;

/** Put the sprite into the page once. */
export function installArt(doc = document) {
  if (doc.getElementById('mu-art')) return;
  const sprite = doc.createElementNS(svgNS, 'svg');
  sprite.id = 'mu-art';
  sprite.setAttribute('aria-hidden', 'true');
  sprite.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  sprite.innerHTML = ROLES;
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
