// Showing frames on a paper table. Frames arrive whenever the match moves; the
// stage plays them strictly in order and gives the page a pacing hook, so it
// can hold a moment (a finished trick, a fresh deal) before the next frame.
// reconcile() moves papers between re-renders: a paper whose data-entity was
// on the table before travels from where it was; a new one gets enter().
import {travelPaper} from '../paper.js';

export const wait = ms => new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));

/**
 * render(frame, previous): draw a frame (synchronous).
 * pace(frame, previous): optional async hook run before each frame is drawn;
 * it may draw interim states itself and wait.
 * maxBacklog: when more frames than this are waiting, only the newest is kept.
 */
export function createStage({render, pace, maxBacklog = 8} = {}) {
  const queue = [];
  let current = null;
  let running = false;

  async function run() {
    running = true;
    try {
      while (queue.length) {
        const frame = queue.shift();
        const previous = current;
        try {
          await pace?.(frame, previous);
        } catch (error) {
          console.error(error);
        }
        current = frame;
        render(frame, previous);
      }
    } finally {
      running = false;
    }
  }

  return {
    push(frame) {
      queue.push(frame);
      // Far behind (a tab that slept): skip to the newest frame rather than replay every step.
      if (queue.length > maxBacklog) queue.splice(0, queue.length - 1);
      if (!running) run();
    },
    /** The frame on the table now. */
    get frame() { return current; },
    /** True while frames are waiting or being paced: the table is not settled. */
    get busy() { return running || queue.length > 0; },
    /** Draw the current frame again (after a local change such as a selection). */
    redraw() { if (current && !running) render(current, current); },
    clear() { queue.length = 0; }
  };
}

/**
 * Measure every [data-entity] in root, run update(), then send each entity
 * that is still there travelling from its old box. New entities are passed
 * to enter(element, index) so the page decides where they come from.
 */
export function reconcile(root, update, {enter} = {}) {
  const before = new Map();
  for (const element of root.querySelectorAll('[data-entity]')) before.set(element.dataset.entity, element.getBoundingClientRect());
  update();
  let index = 0;
  for (const element of root.querySelectorAll('[data-entity]')) {
    const from = before.get(element.dataset.entity);
    if (from) travelPaper(element, {from});
    else enter?.(element, index++);
  }
}

/** Send papers away to a box and fade them; never waits longer than limit ms (paused tabs). */
export function collect(elements, to, {limit = 700} = {}) {
  return Promise.race([Promise.all([...elements].map(element => travelPaper(element, {to, fade: true}))), wait(limit)]);
}
