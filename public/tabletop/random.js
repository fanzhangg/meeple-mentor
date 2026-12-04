// Seeded randomness for tabletop games. Runs in the browser and in Node.
// A match stores its seed and the moves played; replaying them with the same
// seed reproduces every shuffle exactly.

/**
 * mulberry32: a small, fast 32-bit generator. Returns a function giving
 * numbers in [0, 1); random.state() is the current 32-bit state, so a
 * generator can be rebuilt later with createRandom(random.state()).
 */
export function createRandom(seed) {
  let a = seed >>> 0;
  const random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  random.state = () => a;
  return random;
}

/** A fresh 32-bit seed from the platform's secure generator. */
export function newSeed() {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
}
