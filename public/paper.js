// Paper surfaces for board game simulations. Styling lives in paper.css.
// Paper is springy: this module tracks the pointer so paper can lean and give
// under it, and plays the spring motions CSS can't express on its own
// (picking up, landing, flipping). Every animation touches only transform,
// scale, translate and opacity.

export const SHAPES = Object.freeze(['card', 'card-mini', 'tile', 'hex', 'hex-flat', 'token', 'sheet', 'board', 'chip', 'custom']);
export const ELEVATIONS = Object.freeze([0, 1, 2, 3]);
export const SPRINGS = Object.freeze({
  soft: {stiffness: 150, damping: 20},
  bouncy: {stiffness: 320, damping: 15},
  snappy: {stiffness: 700, damping: 40}
});

/**
 * Turn a damped spring (mass 1) into a CSS linear() easing and a duration.
 * The CSS presets in paper.css were generated with this function.
 */
export function springEasing({stiffness, damping, mass = 1}, {points = 40, precision = .002} = {}) {
  if (!(stiffness > 0) || !(damping > 0) || !(mass > 0)) throw new RangeError('Spring stiffness, damping and mass must be positive.');
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  const position = t => {
    if (zeta < 1) {
      const wd = w0 * Math.sqrt(1 - zeta * zeta);
      return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t));
    }
    return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  };
  let end = 0;
  for (let t = 0; t < 5; t += .001) if (Math.abs(position(t) - 1) > precision) end = t;
  const values = Array.from({length: points + 1}, (_, i) => i === points ? 1 : +position(end * i / points).toFixed(4));
  return {easing: `linear(${values.join(', ')})`, duration: Math.round(end * 1000), overshoot: +(Math.max(...values) - 1).toFixed(3)};
}

const number = (value, name) => {
  if (value === undefined || value === null || value === '') return undefined;
  const result = Number(value);
  if (!Number.isFinite(result) || result < 0) throw new RangeError(`Paper ${name} must be a non-negative number.`);
  return result;
};
const cssUrl = value => `url("${String(value).replace(/"/g, '%22')}")`;
const reduceMotion = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const springOf = element => {
  const style = getComputedStyle(element);
  return {easing: style.getPropertyValue('--paper-spring').trim() || 'ease-out', duration: parseFloat(style.getPropertyValue('--paper-spring-time')) || 800};
};

/** Resolve options into data attributes and custom properties. Pure, for tests. */
export function paperAttributes(options = {}) {
  const shape = options.shape ?? 'card';
  if (!SHAPES.includes(shape)) throw new RangeError(`Unknown paper shape "${shape}". Use one of: ${SHAPES.join(', ')}.`);
  const elevation = Number(options.elevation ?? 1);
  if (!ELEVATIONS.includes(elevation)) throw new RangeError('Paper elevation must be a whole number from 0 to 3.');
  if (shape === 'custom' && !options.mask) throw new RangeError('A custom paper needs a mask image URL.');

  const dataset = {shape, elevation: String(elevation), side: options.side === 'back' ? 'back' : 'front'};
  if (options.interactive) dataset.interactive = '';
  if (options.draggable) dataset.draggable = '';

  const style = {};
  for (const [property, name] of [['--paper-w', 'width'], ['--paper-h', 'height'], ['--paper-radius', 'radius']]) {
    const value = number(options[name], name);
    if (value !== undefined) style[property] = String(value);
  }
  if (options.color) style['--paper-surface'] = String(options.color);
  if (options.ink) style['--paper-ink'] = String(options.ink);
  if (options.backColor) style['--paper-back'] = String(options.backColor);
  if (options.mask) style['--paper-mask'] = cssUrl(options.mask);
  if (options.shadowMask) style['--paper-shadow-mask'] = cssUrl(options.shadowMask);
  return {dataset, style};
}

/**
 * Create a paper element. front/back take a Node or text (never parsed as HTML).
 * interactive: true renders a <button>; give it a label for its accessible name.
 */
export function createPaper(options = {}, doc = globalThis.document) {
  const {dataset, style} = paperAttributes(options);
  const element = doc.createElement(options.interactive ? 'button' : 'div');
  element.className = ['paper', options.className].filter(Boolean).join(' ');
  if (options.interactive) element.type = 'button';
  Object.assign(element.dataset, dataset);
  for (const [property, value] of Object.entries(style)) element.style.setProperty(property, value);
  if (options.label) element.setAttribute('aria-label', options.label);

  const face = (side, content) => {
    const node = doc.createElement('span');
    node.className = `paper__face paper__${side}`;
    if (content instanceof doc.defaultView.Node) node.append(content);
    else if (content !== undefined && content !== null) node.textContent = String(content);
    return node;
  };
  element.append(face('front', options.front));
  if (options.back !== false) element.append(face('back', options.back));
  if (options.draggable) makeDraggable(element, typeof options.draggable === 'object' ? options.draggable : {});
  return element;
}

/**
 * The text printed on a tile, token or chip: a title and an optional
 * caption, set in the paper's own type. Both are inserted as text.
 */
export function paperLabel(title, caption, doc = globalThis.document) {
  const node = doc.createElement('span');
  node.className = 'paper__label';
  const main = doc.createElement('b');
  main.textContent = String(title);
  node.append(main);
  if (caption !== undefined && caption !== null && caption !== '') {
    const small = doc.createElement('small');
    small.textContent = String(caption);
    node.append(small);
  }
  return node;
}

const isActive = element => !element.disabled && element.getAttribute('aria-disabled') !== 'true' && !element.hasAttribute('data-flipping');
const LIVE = '.paper:is(button, [data-interactive], [data-draggable])';

/**
 * Make every interactive paper inside root respond to the pointer: it leans
 * toward the pointer on hover and gives way under it on press. One set of
 * delegated listeners per root; pointer moves are batched to one per frame.
 */
export function initPaper(root = globalThis.document) {
  if (root.__paperReady) return;
  root.__paperReady = true;
  let pending = null;
  let frame = 0;
  const track = (element, x, y) => {
    pending = {element, x, y};
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const {element: target, x: px, y: py} = pending;
      const box = target.getBoundingClientRect();
      target.style.setProperty('--paper-px', ((px - box.left) / box.width - .5).toFixed(3));
      target.style.setProperty('--paper-py', ((py - box.top) / box.height - .5).toFixed(3));
    });
  };
  const settle = element => {
    element.style.removeProperty('--paper-px');
    element.style.removeProperty('--paper-py');
  };
  root.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' && !event.target.closest?.('[data-pressed]')) return;
    const element = event.target.closest?.(LIVE);
    if (element && isActive(element)) track(element, event.clientX, event.clientY);
  });
  root.addEventListener('pointerout', event => {
    const element = event.target.closest?.(LIVE);
    if (element && !element.contains(event.relatedTarget) && !element.hasAttribute('data-dragging')) settle(element);
  });
  root.addEventListener('pointerdown', event => {
    const element = event.target.closest?.(LIVE);
    if (!element || !isActive(element) || event.button > 0) return;
    track(element, event.clientX, event.clientY);
    if (element.hasAttribute('data-draggable')) return;   // dragging has its own motion
    element.dataset.pressed = '';
    const end = () => {
      delete element.dataset.pressed;
      if (event.pointerType === 'touch') settle(element);
      for (const type of ['pointerup', 'pointercancel']) globalThis.removeEventListener(type, end);
    };
    for (const type of ['pointerup', 'pointercancel']) globalThis.addEventListener(type, end);
  });
  // Keyboard presses give way at the centre and spring back.
  root.addEventListener('keydown', event => {
    if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
    const element = event.target.closest?.(LIVE);
    if (!element || !isActive(element)) return;
    element.dataset.pressed = '';
    setTimeout(() => delete element.dataset.pressed, 110);
  });
}

/**
 * Let a paper be picked up and dragged. It curls slightly as it leaves the
 * table, rides high while held, and lands with a small bounce.
 * onDrop receives the paper and its final offset.
 */
export function makeDraggable(element, {onDrop, bounds} = {}) {
  element.dataset.draggable = '';
  let start = null;
  let offset = {x: 0, y: 0};
  const place = ({x, y}) => { element.style.translate = `${x}px ${y}px`; };
  element.addEventListener('pointerdown', event => {
    if (!isActive(element) || event.button > 0) return;
    element.setPointerCapture(event.pointerId);
    start = {x: event.clientX - offset.x, y: event.clientY - offset.y};
    element.dataset.dragging = '';
    if (!reduceMotion()) {
      // A quick curl: stretched along one axis, pinched along the other, then flat.
      element.animate([{scale: '1 1'}, {scale: '1.05 .95', offset: .35}, {scale: '1 1'}], {duration: 320, easing: 'ease-out'});
    }
  });
  element.addEventListener('pointermove', event => {
    if (!start) return;
    let next = {x: event.clientX - start.x, y: event.clientY - start.y};
    if (bounds) next = bounds(next, element) ?? next;
    offset = next;
    place(offset);
  });
  const finish = () => {
    if (!start) return;
    start = null;
    delete element.dataset.dragging;
    element.style.removeProperty('--paper-px');
    element.style.removeProperty('--paper-py');
    landPaper(element, {from: 'drop'});
    onDrop?.(element, offset);
  };
  element.addEventListener('pointerup', finish);
  element.addEventListener('pointercancel', finish);
  return {reset() { offset = {x: 0, y: 0}; place(offset); }};
}

/**
 * Land a paper on the table with a springy bounce.
 * from: 'above' falls onto the table; 'drop' settles a paper released in place.
 * enter: true fades the paper in as it falls (for a paper just added to the
 * page); otherwise an existing paper hops up first, so it never vanishes.
 */
export async function landPaper(element, {from = 'above', enter = false} = {}) {
  if (reduceMotion() || typeof element.animate !== 'function') return;
  const {easing, duration} = springOf(element);
  const squash = () => element.animate([{scale: '1 1'}, {scale: '1.04 .94'}, {scale: '1 1'}], {duration, easing}).finished.catch(() => {});
  if (from === 'drop') {
    await element.animate([{scale: '1.02'}, {scale: '1'}], {duration, easing}).finished.catch(() => {});
    return;
  }
  const height = '-28px';
  if (enter) {
    element.animate([{opacity: 0}, {opacity: 1}], {duration: 120, easing: 'linear'});
  } else {
    // Hop up first, holding the top so no frame shows the paper back in place.
    const hop = element.animate([{translate: '0 0'}, {translate: `0 ${height}`}], {duration: 160, easing: 'cubic-bezier(0, 0, .2, 1)', fill: 'forwards'});
    await hop.finished.catch(() => {});
    const drop = element.animate([{translate: `0 ${height}`}, {translate: '0 0'}], {duration: 170, easing: 'cubic-bezier(.4, 0, 1, 1)'});
    hop.cancel();
    await drop.finished.catch(() => {});
    await squash();
    return;
  }
  const fall = element.animate([{translate: `0 ${height}`}, {translate: '0 0'}], {duration: 170, easing: 'cubic-bezier(.4, 0, 1, 1)'});
  await fall.finished.catch(() => {});
  await squash();
}

/**
 * Turn a paper over: it bends as it rises to its edge, swaps faces, and
 * springs flat on the other side. Resolves with the side now showing.
 */
export async function flipPaper(element, side) {
  const next = side ?? (element.dataset.side === 'back' ? 'front' : 'back');
  if (element.dataset.side === next) return next;
  if (reduceMotion() || typeof element.animate !== 'function') {
    element.dataset.side = next;
    return next;
  }
  const {easing, duration} = springOf(element);
  const p = 'perspective(700px)';
  element.dataset.flipping = '';
  try {
    // Each half holds its end pose (fill: forwards) until the next half has
    // started, so no frame shows the paper flat between them.
    const rise = element.animate([
      {transform: `${p} rotateY(0deg)`},
      {transform: `${p} translateY(-8px) rotateY(90deg) scale(1.02, 1.06) skewY(-5deg)`}
    ], {duration: 150, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards'});
    await rise.finished;
    element.dataset.side = next;
    const settle = element.animate([
      {transform: `${p} translateY(-8px) rotateY(-90deg) scale(1.02, 1.06) skewY(5deg)`},
      {transform: `${p} rotateY(0deg)`}
    ], {duration, easing});
    rise.cancel();
    await settle.finished;
  } finally {
    delete element.dataset.flipping;
  }
  return next;
}

/**
 * Move a paper between two places on the table. Call it after the paper has
 * been put in its new place in the DOM, with the box it occupied before
 * (a DOMRect, e.g. the card in hand or the seat it came from): it is drawn
 * back there and springs across to where it now sits, resizing on the way.
 * to: a DOMRect sends the paper away instead (it ends there and stays until
 * removed); fade: true fades it out on arrival, for papers leaving the table.
 * delay (ms) holds the paper at its start, for dealing several in a row.
 * Only translate, scale and opacity are animated.
 */
export async function travelPaper(element, {from, to, fade = false, delay = 0} = {}) {
  if (reduceMotion() || typeof element.animate !== 'function' || (!from && !to)) return;
  const here = element.getBoundingClientRect();
  if (!here.width || !here.height) return;
  const offset = box => {
    const dx = box.left + box.width / 2 - (here.left + here.width / 2);
    const dy = box.top + box.height / 2 - (here.top + here.height / 2);
    return {translate: `${dx.toFixed(1)}px ${dy.toFixed(1)}px`, scale: `${(box.width / here.width).toFixed(3)} ${(box.height / here.height).toFixed(3)}`};
  };
  const rest = {translate: '0px 0px', scale: '1 1'};
  if (to) {
    const end = offset(to);
    const away = element.animate([rest, {...end, opacity: fade ? 0 : 1}], {duration: 380, easing: 'cubic-bezier(.4, 0, .6, 1)', delay, fill: 'both'});
    await away.finished.catch(() => {});
    return;
  }
  const start = offset(from);
  if (Math.abs(parseFloat(start.translate)) < 2 && Math.abs(parseFloat(start.translate.split(' ')[1])) < 2 && start.scale === '1.000 1.000') return;
  const {easing, duration} = springOf(element);
  element.dataset.travelling = '';
  try {
    await element.animate([start, rest], {duration, easing, delay, fill: 'backwards'}).finished;
  } catch { /* cancelled by a newer move */ } finally {
    delete element.dataset.travelling;
  }
}
