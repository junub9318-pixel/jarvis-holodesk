// Run with:  node tests/hand.test.mjs
// Tests the MediaPipe result mapping + pinch hysteresis without a camera or browser.
import assert from 'node:assert/strict';
import { HandTracker } from '../js/handtracker.js';

globalThis.window = { devicePixelRatio: 1 };

const ctx = new Proxy({
  createLinearGradient: () => ({ addColorStop() {} }),
}, {
  get(target, prop) {
    if (prop in target) return target[prop];
    return () => {};
  },
  set(target, prop, value) { target[prop] = value; return true; },
});

const canvas = { width: 0, height: 0, getContext: () => ctx };
const video = {
  videoWidth: 1280, videoHeight: 720,
  getBoundingClientRect: () => ({ left: 100, top: 50, width: 700, height: 500, right: 800, bottom: 550 }),
};

const updates = [];
const statuses = [];
const fps = [];
const tracker = new HandTracker({
  video, canvas,
  onUpdate: (u) => updates.push(u),
  onStatus: (s, d) => statuses.push([s, d]),
  onFps: (f) => fps.push(f),
});
tracker.active = true;

function landmarks({ pinch = false, releaseRatio = 0.7 } = {}) {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  lm[0] = { x: 0.5, y: 0.8, z: 0 };       // wrist
  lm[9] = { x: 0.5, y: 0.5, z: 0 };       // middle MCP -> palm = 0.3
  lm[4] = pinch ? { x: 0.55, y: 0.3, z: 0 } : { x: 0.5, y: 0.3 + 0.3 * releaseRatio, z: 0 }; // thumb tip
  lm[8] = { x: 0.55, y: 0.3, z: 0 };       // index tip
  lm[5] = { x: 0.6, y: 0.5, z: 0 };
  lm[13] = { x: 0.4, y: 0.5, z: 0 };
  lm[17] = { x: 0.35, y: 0.55, z: 0 };
  lm[20] = { x: 0.3, y: 0.6, z: 0 };
  return lm;
}

// 1. open hand -> mapped cursor point, not pinching
tracker._onResults({ multiHandLandmarks: [landmarks({ releaseRatio: 0.8 })] });
let u = updates.at(-1);
assert.equal(u.present, true);
assert.equal(u.pinching, false);
assert.equal(u.landmarks.length, 21);
// object-fit: cover + horizontal mirror mapping for index tip (0.55, 0.3)
assert.ok(Math.abs(u.x - 405.56) < 1.5, `expected mirrored x≈405.6, got ${u.x}`);
assert.ok(Math.abs(u.y - 200) < 1.5, `expected y≈200, got ${u.y}`);
assert.ok(canvas.width > 0 && canvas.height > 0);

// 2. pinch enters under 0.38 ratio, then stays held under hysteresis (0.45)
tracker._onResults({ multiHandLandmarks: [landmarks({ pinch: true })] });
u = updates.at(-1);
assert.equal(u.pinching, true);
assert.equal(u.pinchStarted, true);
tracker._onResults({ multiHandLandmarks: [landmarks({ releaseRatio: 0.45 })] });
u = updates.at(-1);
assert.equal(u.pinching, true, 'hysteresis keeps pinch with ratio 0.45');
assert.equal(u.pinchStarted, false);
assert.equal(u.pinchEnded, false);

// 3. releasing above 0.55 ends pinch
tracker._onResults({ multiHandLandmarks: [landmarks({ releaseRatio: 0.62 })] });
u = updates.at(-1);
assert.equal(u.pinching, false);
assert.equal(u.pinchEnded, true);

// 4. no hand clears cursor and marks presence false
tracker._onResults({ multiHandLandmarks: [] });
u = updates.at(-1);
assert.equal(u.present, false);
assert.equal(u.x, null);
assert.equal(u.pinchEnded, false);

// 5. disappearing hand mid-pinch emits pinchEnded
tracker._onResults({ multiHandLandmarks: [landmarks({ pinch: true })] });
tracker._onResults({ multiHandLandmarks: [] });
u = updates.at(-1);
assert.equal(u.pinchEnded, true);
assert.equal(tracker.pinching, false);

console.log('ALL HAND TRACKER TESTS PASSED');
