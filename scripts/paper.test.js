import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {paperAttributes, springEasing, SHAPES, ELEVATIONS, SPRINGS} from '../public/paper.js';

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
  assert.throws(() => paperAttributes({elevation: 4}), /elevation/);
  assert.throws(() => paperAttributes({elevation: 1.5}), /elevation/);
  assert.throws(() => paperAttributes({width: -1}), /non-negative/);
  assert.throws(() => paperAttributes({shape: 'custom'}), /mask/);
  assert.equal(paperAttributes({shape: 'custom', mask: 'meeple.svg'}).style['--paper-mask'], 'url("meeple.svg")');
});

test('CSS spring presets are exactly what springEasing() generates', () => {
  for (const [name, spring] of Object.entries(SPRINGS)) {
    const {easing, duration} = springEasing(spring);
    assert.ok(css.includes(`--paper-spring-${name}: ${easing};`), `${name} easing`);
    const time = Number(css.match(new RegExp(`--paper-spring-${name}-time: (\\d+)ms`))[1]);
    assert.ok(Math.abs(time - duration) <= 10, `${name} duration ${time} vs ${duration}`);
  }
});

test('springs behave like their names', () => {
  const {soft, bouncy, snappy} = Object.fromEntries(Object.entries(SPRINGS).map(([k, v]) => [k, springEasing(v)]));
  assert.ok(bouncy.overshoot > .15, 'bouncy overshoots visibly');
  assert.ok(soft.overshoot < .03 && snappy.overshoot < .05, 'soft and snappy barely overshoot');
  assert.ok(snappy.duration < soft.duration && snappy.duration < 400, 'snappy settles fastest');
  assert.throws(() => springEasing({stiffness: 0, damping: 10}), /positive/);
});
