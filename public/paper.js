// Paper surfaces for board game simulations. Styling lives in paper.css.
// This module builds markup and adds the motion CSS can't: ink ripples,
// flips and dragging. Every animation touches only transform and opacity.

export const SHAPES = Object.freeze(['card', 'card-mini', 'tile', 'hex', 'hex-flat', 'token', 'sheet', 'board', 'custom']);
export const ELEVATIONS = Object.freeze([0, 1, 2, 3, 4, 5]);

const number = (value, name) => {
  if (value === undefined || value === null || value === '') return undefined;
  const result = Number(value);
  if (!Number.isFinite(result) || result < 0) throw new RangeError(`Paper ${name} must be a non-negative number.`);
  return result;
};
const cssUrl = value => `url("${String(value).replace(/"/g, '%22')}")`;
const reduceMotion = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/**
 * Resolve options into data attributes and custom properties. Pure, so it can
 * be tested without a DOM. Sizes are in units of --paper-unit.
 */
export function paperAttributes(options = {}) {
  const shape = options.shape ?? 'card';
  if (!SHAPES.includes(shape)) throw new RangeError(`Unknown paper shape "${shape}". Use one of: ${SHAPES.join(', ')}.`);
  const elevation = Number(options.elevation ?? 1);
  if (!ELEVATIONS.includes(elevation)) throw new RangeError('Paper elevation must be a whole number from 0 to 5.');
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

/** Spread an ink ripple from a point (client coordinates) or from the centre. */
export function ripple(element, point) {
  if (reduceMotion()) return;
  const face = element.querySelector(element.dataset.side === 'back' ? '.paper__back' : '.paper__front');
  if (!face || typeof face.animate !== 'function') return;
  const box = face.getBoundingClientRect();
  const x = point ? point.x - box.left : box.width / 2;
  const y = point ? point.y - box.top : box.height / 2;
  const size = 2 * Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y));
  const ink = face.ownerDocument.createElement('span');
  ink.className = 'paper__ripple';
  ink.style.setProperty('--ripple-x', `${x}px`);
  ink.style.setProperty('--ripple-y', `${y}px`);
  ink.style.setProperty('--ripple-size', `${size}px`);
  face.append(ink);
  const time = parseFloat(getComputedStyle(element).getPropertyValue('--paper-ripple-time')) || 450;
  const spread = ink.animate([{transform: 'scale(.1)', opacity: .16}, {transform: 'scale(1)', opacity: .12}], {duration: time, easing: 'cubic-bezier(0, 0, .2, 1)', fill: 'forwards'});
  const release = () => {
    const fade = ink.animate([{opacity: .12}, {opacity: 0}], {duration: 220, delay: Math.max(0, time * .4 - (spread.currentTime ?? 0)), easing: 'linear', fill: 'forwards'});
    fade.finished.then(() => ink.remove(), () => ink.remove());
  };
  return release;
}

const isActive = element => !element.disabled && element.getAttribute('aria-disabled') !== 'true' && !element.hasAttribute('data-flipping');

/**
 * Give every interactive paper inside root its press feedback: ripple from the
 * pointer, data-pressed while held, and a centred ripple for Enter and Space.
 * One delegated listener per root, so it costs nothing per paper.
 */
export function initPaper(root = globalThis.document) {
  if (root.__paperReady) return;
  root.__paperReady = true;
  root.addEventListener('pointerdown', event => {
    const element = event.target.closest?.('.paper:is(button, [data-interactive], [data-draggable])');
    if (!element || !isActive(element) || event.button > 0) return;
    element.dataset.pressed = '';
    const release = ripple(element, {x: event.clientX, y: event.clientY});
    const end = () => {
      delete element.dataset.pressed;
      release?.();
      for (const type of ['pointerup', 'pointercancel', 'pointerleave']) element.removeEventListener(type, end);
    };
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) element.addEventListener(type, end);
  });
  root.addEventListener('keydown', event => {
    if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
    const element = event.target.closest?.('.paper:is(button, [data-interactive])');
    if (element && isActive(element)) ripple(element)?.();
  });
}

/**
 * Let a paper be dragged. It rises to the top elevation while held and settles
 * back with a short glide. onDrop receives the paper and its final offset.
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
    onDrop?.(element, offset);
  };
  element.addEventListener('pointerup', finish);
  element.addEventListener('pointercancel', finish);
  return {reset() { offset = {x: 0, y: 0}; place(offset); }};
}

/**
 * Turn a paper to the given side (or the other side): it narrows to its edge,
 * swaps faces and opens again. Resolves with the side now showing.
 */
export async function flipPaper(element, side, {duration = 300} = {}) {
  const next = side ?? (element.dataset.side === 'back' ? 'front' : 'back');
  if (element.dataset.side === next) return next;
  if (reduceMotion() || typeof element.animate !== 'function') {
    element.dataset.side = next;
    return next;
  }
  element.dataset.flipping = '';
  const half = duration / 2;
  try {
    await element.animate([{scale: '1 1'}, {scale: '0 1.04'}], {duration: half, easing: 'cubic-bezier(.4, 0, 1, 1)'}).finished;
    element.dataset.side = next;
    await element.animate([{scale: '0 1.04'}, {scale: '1 1'}], {duration: half, easing: 'cubic-bezier(0, 0, .2, 1)'}).finished;
  } finally {
    delete element.dataset.flipping;
  }
  return next;
}
