// Cardboard / paper pieces. Styling lives in cardboard.css; this module only
// builds the markup and animates flips, so plain HTML pieces work without it.

export const SHAPES = Object.freeze(['card', 'card-mini', 'tile', 'hex', 'hex-flat', 'token', 'board', 'sheet', 'custom']);
export const MATERIALS = Object.freeze(['paper', 'card', 'cardboard', 'board']);
export const TEXTURES = Object.freeze(['smooth', 'linen', 'matte', 'kraft']);
export const FOLDS = Object.freeze(['none', 'half', 'quarter']);

const finite = (value, name) => {
  if (value === undefined || value === null || value === '') return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new RangeError(`Piece ${name} must be a non-negative number of millimetres.`);
  return number;
};

const oneOf = (value, list, name) => {
  if (value === undefined || value === null || value === '') return undefined;
  if (!list.includes(value)) throw new RangeError(`Unknown piece ${name} "${value}". Use one of: ${list.join(', ')}.`);
  return value;
};

/**
 * Resolve piece options into data attributes and CSS custom properties.
 * Pure, so it can be tested without a DOM.
 * Sizes and thickness are real millimetres; colours are any CSS colour.
 */
export function pieceAttributes(options = {}) {
  const shape = oneOf(options.shape ?? 'card', SHAPES, 'shape');
  const dataset = {shape};
  const material = oneOf(options.material, MATERIALS, 'material');
  const texture = oneOf(options.texture, TEXTURES, 'texture');
  const fold = oneOf(options.fold, FOLDS, 'fold');
  if (material) dataset.material = material;
  if (texture) dataset.texture = texture;
  if (fold && fold !== 'none') dataset.fold = fold;
  dataset.side = options.side === 'back' ? 'back' : 'front';

  const style = {};
  const numbers = {'--piece-w': ['width', options.width], '--piece-h': ['height', options.height], '--piece-thickness': ['thickness', options.thickness], '--piece-radius': ['radius', options.radius]};
  for (const [property, [name, value]] of Object.entries(numbers)) {
    const number = finite(value, name);
    if (number !== undefined) style[property] = String(number);
  }
  if (options.color) style['--piece-color'] = String(options.color);
  if (options.backColor) style['--piece-back'] = String(options.backColor);
  if (options.edgeColor) style['--piece-edge'] = String(options.edgeColor);
  if (options.mask) style['--piece-mask'] = `url("${String(options.mask).replace(/"/g, '%22')}")`;
  if (shape === 'custom' && !options.mask) throw new RangeError('A custom piece needs a mask image URL.');
  return {dataset, style};
}

/**
 * Create a piece element.
 * front/back accept a Node or a string (set as text, never HTML).
 * interactive: true renders a <button>; pass label for its accessible name.
 */
export function createPiece(options = {}, doc = globalThis.document) {
  const {dataset, style} = pieceAttributes(options);
  const element = doc.createElement(options.interactive ? 'button' : 'div');
  element.className = ['piece', options.className].filter(Boolean).join(' ');
  if (options.interactive) element.type = 'button';
  Object.assign(element.dataset, dataset);
  for (const [property, value] of Object.entries(style)) element.style.setProperty(property, value);
  if (options.label) element.setAttribute('aria-label', options.label);

  const face = (side, content) => {
    const node = doc.createElement('span');
    node.className = `piece__face piece__${side}`;
    if (content instanceof doc.defaultView.Node) node.append(content);
    else if (content !== undefined && content !== null) node.textContent = String(content);
    return node;
  };
  element.append(face('front', options.front));
  if (options.back !== false) element.append(face('back', options.back));
  return element;
}

/**
 * Flip a piece to the given side (or the other side) by squashing it edge-on,
 * swapping faces, and opening it again. Resolves when the flip has finished.
 */
export async function flipPiece(element, side, {duration = 280} = {}) {
  const next = side ?? (element.dataset.side === 'back' ? 'front' : 'back');
  if (element.dataset.side === next) return next;
  const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduce || typeof element.animate !== 'function') {
    element.dataset.side = next;
    return next;
  }
  element.dataset.flipping = '';
  const base = getComputedStyle(element).transform;
  const half = duration / 2;
  const squash = base === 'none' ? 'scaleX(0)' : `${base} scaleX(0)`;
  const open = base === 'none' ? 'scaleX(1)' : `${base} scaleX(1)`;
  try {
    await element.animate([{transform: open}, {transform: squash}], {duration: half, easing: 'ease-in'}).finished;
    element.dataset.side = next;
    await element.animate([{transform: squash}, {transform: open}], {duration: half, easing: 'ease-out'}).finished;
  } finally {
    delete element.dataset.flipping;
  }
  return next;
}
