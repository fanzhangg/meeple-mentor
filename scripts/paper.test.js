import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {paperAttributes, SHAPES, ELEVATIONS} from '../public/paper.js';

const css = await readFile(new URL('../public/paper.css', import.meta.url), 'utf8');

test('every shape and elevation in the module has CSS', () => {
  for (const shape of SHAPES.filter(shape => shape !== 'custom')) assert.match(css, new RegExp(`data-shape="${shape}"`), shape);
  for (const z of ELEVATIONS) assert.match(css, new RegExp(`data-elevation="${z}"`), `z${z}`);
});

test('the system stays abstract and cheap: no materials, textures or CSS filters', () => {
  const rules = css.replace(/url\("data:[^"]*"\)/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(rules, /(^|[^-])filter\s*:/);
  assert.doesNotMatch(rules, /backdrop-filter|mix-blend-mode|data-material|data-texture/);
  assert.doesNotMatch(rules, /transition:[^;]*(box-shadow|width|height|top|left)/);
});

test('defaults to a face-up card at elevation 1', () => {
  assert.deepEqual(paperAttributes(), {dataset: {shape: 'card', elevation: '1', side: 'front'}, style: {}});
});

test('maps options to data attributes and custom properties', () => {
  const {dataset, style} = paperAttributes({shape: 'hex', elevation: 3, color: '#6f9d5f', width: 60, side: 'back', interactive: true, draggable: true});
  assert.deepEqual(dataset, {shape: 'hex', elevation: '3', side: 'back', interactive: '', draggable: ''});
  assert.deepEqual(style, {'--paper-w': '60', '--paper-surface': '#6f9d5f'});
});

test('rejects unknown shapes, bad elevations and sizes, and custom shapes without a mask', () => {
  assert.throws(() => paperAttributes({shape: 'octagon'}), /Unknown paper shape/);
  assert.throws(() => paperAttributes({elevation: 6}), /elevation/);
  assert.throws(() => paperAttributes({elevation: 1.5}), /elevation/);
  assert.throws(() => paperAttributes({width: -1}), /non-negative/);
  assert.throws(() => paperAttributes({shape: 'custom'}), /mask/);
  assert.equal(paperAttributes({shape: 'custom', mask: 'meeple.svg'}).style['--paper-mask'], 'url("meeple.svg")');
});
