import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pieceAttributes, SHAPES, MATERIALS, TEXTURES, FOLDS} from '../public/cardboard.js';

const css = await readFile(new URL('../public/cardboard.css', import.meta.url), 'utf8');

test('every shape, material, texture and fold in the module has CSS', () => {
  for (const shape of SHAPES.filter(shape => shape !== 'custom')) assert.match(css, new RegExp(`data-shape="${shape}"`), shape);
  for (const material of MATERIALS) assert.match(css, new RegExp(`data-material="${material}"`), material);
  for (const texture of TEXTURES) assert.match(css, new RegExp(`data-texture="${texture}"`), texture);
  for (const fold of FOLDS.filter(fold => fold !== 'none')) assert.match(css, new RegExp(`data-fold="${fold}"`), fold);
});

test('defaults to a face-up card with no inline overrides', () => {
  assert.deepEqual(pieceAttributes(), {dataset: {shape: 'card', side: 'front'}, style: {}});
});

test('maps millimetre sizes and colours to custom properties', () => {
  const {dataset, style} = pieceAttributes({shape: 'hex', material: 'cardboard', texture: 'kraft', thickness: 2.5, width: 60, color: '#c9a77c', side: 'back', fold: 'none'});
  assert.deepEqual(dataset, {shape: 'hex', material: 'cardboard', texture: 'kraft', side: 'back'});
  assert.deepEqual(style, {'--piece-w': '60', '--piece-thickness': '2.5', '--piece-color': '#c9a77c'});
});

test('rejects unknown names, bad sizes and custom shapes without a mask', () => {
  assert.throws(() => pieceAttributes({shape: 'octagon'}), /Unknown piece shape/);
  assert.throws(() => pieceAttributes({texture: 'glitter'}), /Unknown piece texture/);
  assert.throws(() => pieceAttributes({thickness: -1}), /non-negative/);
  assert.throws(() => pieceAttributes({width: 'wide'}), /non-negative/);
  assert.throws(() => pieceAttributes({shape: 'custom'}), /mask/);
  assert.equal(pieceAttributes({shape: 'custom', mask: 'meeple.svg'}).style['--piece-mask'], 'url("meeple.svg")');
});
