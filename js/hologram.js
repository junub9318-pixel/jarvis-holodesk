// ═══════════════════════════════════════════════════════════════
// J.A.R.V.I.S. HOLODESK — Three.js procedural wireframe holograms
// Each scanned object type maps to a hand-built hologram primitive.
// ═══════════════════════════════════════════════════════════════
import * as THREE from 'three';

const PRIMARY = 0x00e5ff;
const SECONDARY = 0x168cff;
const SOFT = 0x8ff8ff;
const ACCENT = 0xffbe5c;

const PI = Math.PI;

function colorFromHex(hex, fallback = ACCENT) {
  try {
    const c = new THREE.Color(/^#[0-9a-f]{6}$/i.test(hex || '') ? hex : fallback);
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    if (hsl.l < 0.28) c.setHSL(hsl.h, Math.min(1, hsl.s + 0.25), 0.52);
    return c.getHex();
  } catch { return fallback; }
}

function resolveTone(tone, palette) {
  const p = palette || {};
  if (tone === 'secondary') return p.secondary ?? SECONDARY;
  if (tone === 'accent') return p.accent ?? ACCENT;
  if (tone === 'soft') return p.soft ?? SOFT;
  return p.primary ?? PRIMARY;
}

/**
 * A wireframe part = additive solid ghost + triangulated wire + crisp silhouette edges.
 */
function part(geometry, opts = {}) {
  const {
    tone = 'primary', pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1],
    wire = 0.2, surface = 0.045, edge = 0.9, threshold = 28, palette,
  } = opts;
  const pal = palette || {
    primary: opts.primary ?? PRIMARY,
    secondary: opts.secondary ?? SECONDARY,
    soft: opts.soft ?? SOFT,
    accent: opts.accent ?? ACCENT,
  };
  const g = new THREE.Group();
  const color = resolveTone(tone, pal);
  const solid = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: surface, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, wireframe: true, transparent: true, opacity: wire,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, threshold), new THREE.LineBasicMaterial({
    color, transparent: true, opacity: edge, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  g.add(solid, mesh, edges);
  g.position.set(...pos);
  g.rotation.set(...rot);
  g.scale.set(...scale);
  return g;
}

function boxPart(w, h, d, opts = {}) {
  return part(new THREE.BoxGeometry(w, h, d, opts.segX || 1, opts.segY || 1, opts.segZ || 1), opts);
}
function cylPart(rTop, rBot, h, opts = {}) {
  return part(new THREE.CylinderGeometry(rTop, rBot, h, opts.seg || 24, opts.hSeg || 2, !!opts.open), opts);
}
function torusPart(r, tube, opts = {}) {
  return part(new THREE.TorusGeometry(r, tube, opts.rSeg || 8, opts.tSeg || 40, opts.arc || PI * 2), { threshold: 40, wire: 0.14, ...opts });
}
function spherePart(r, opts = {}) {
  return part(new THREE.SphereGeometry(r, opts.wSeg || 18, opts.hSeg || 12, 0, PI * 2, 0, opts.theta || PI), { threshold: 50, wire: 0.17, ...opts });
}

// ───────────────────────── individual object forms ─────────────────────────
function buildCup(p) {
  const g = new THREE.Group();
  g.add(part(new THREE.CylinderGeometry(0.36, 0.285, 0.7, 28, 3, true), { ...p, wire: 0.21, surface: 0.06 }));
  g.add(torusPart(0.36, 0.022, { pos: [0, 0.35, 0], rot: [PI / 2, 0, 0], tone: 'soft' }));
  g.add(torusPart(0.285, 0.02, { pos: [0, -0.35, 0], rot: [PI / 2, 0, 0] }));
  g.add(torusPart(0.33, 0.015, { pos: [0, 0.1, 0], rot: [PI / 2, 0, 0], tone: 'accent', edge: 0.7 }));
  g.add(torusPart(0.2, 0.034, { pos: [0.34, 0.03, 0], rot: [0, 0, PI * 0.67], arc: PI * 1.36, tone: 'primary' }));
  g.add(cylPart(0.33, 0.33, 0.015, { pos: [0, 0.335, 0], surface: 0.12, wire: 0.1, tone: 'secondary' }));
  return g;
}

function buildCupNoodle(p) {
  const g = new THREE.Group();
  g.add(part(new THREE.CylinderGeometry(0.44, 0.31, 0.66, 24, 3, true), { ...p, wire: 0.22, surface: 0.065 }));
  g.add(torusPart(0.44, 0.026, { pos: [0, 0.33, 0], rot: [PI / 2, 0, 0], tone: 'soft' }));
  g.add(torusPart(0.31, 0.022, { pos: [0, -0.33, 0], rot: [PI / 2, 0, 0] }));
  g.add(torusPart(0.4, 0.018, { pos: [0, 0.04, 0], rot: [PI / 2, 0, 0], tone: 'accent' }));
  g.add(torusPart(0.36, 0.018, { pos: [0, -0.1, 0], rot: [PI / 2, 0, 0], tone: 'accent', edge: 0.65 }));
  // lid + lifted peel corner
  g.add(cylPart(0.445, 0.445, 0.02, { pos: [0, 0.352, 0], surface: 0.14, wire: 0.13, tone: 'secondary' }));
  g.add(torusPart(0.445, 0.015, { pos: [0, 0.36, 0], rot: [PI / 2, 0, 0], tone: 'soft' }));
  g.add(boxPart(0.22, 0.014, 0.17, { pos: [0.27, 0.43, 0.06], rot: [-0.52, 0, 0.22], tone: 'accent' }));
  // noodle curls
  for (let i = 0; i < 4; i++) {
    g.add(torusPart(0.18 + i * 0.025, 0.015, { pos: [Math.sin(i * 1.7) * 0.07, 0.3 + i * 0.008, Math.cos(i * 1.3) * 0.06], rot: [PI / 2 + i * 0.2, i * 0.4, 0], tone: i % 2 ? 'accent' : 'soft', edge: 0.8 }));
  }
  return g;
}

function buildBottle(p) {
  const g = new THREE.Group();
  const pts = [
    new THREE.Vector2(0.0, -0.55), new THREE.Vector2(0.28, -0.55), new THREE.Vector2(0.31, -0.47),
    new THREE.Vector2(0.31, 0.05), new THREE.Vector2(0.27, 0.2), new THREE.Vector2(0.13, 0.36),
    new THREE.Vector2(0.11, 0.5), new THREE.Vector2(0.11, 0.57), new THREE.Vector2(0.0, 0.57),
  ];
  g.add(part(new THREE.LatheGeometry(pts, 24), { ...p, wire: 0.22, surface: 0.055, edge: 0.75 }));
  g.add(cylPart(0.125, 0.125, 0.13, { pos: [0, 0.63, 0], tone: 'accent' }));
  g.add(torusPart(0.125, 0.016, { pos: [0, 0.57, 0], rot: [PI / 2, 0, 0], tone: 'soft' }));
  g.add(torusPart(0.3, 0.017, { pos: [0, -0.36, 0], rot: [PI / 2, 0, 0], tone: 'secondary' }));
  g.add(torusPart(0.31, 0.015, { pos: [0, -0.12, 0], rot: [PI / 2, 0, 0], tone: 'secondary', edge: 0.7 }));
  return g;
}

function buildCan(p) {
  const g = new THREE.Group();
  g.add(part(new THREE.CylinderGeometry(0.28, 0.28, 0.74, 28, 3, true), { ...p, wire: 0.22, surface: 0.065 }));
  g.add(torusPart(0.28, 0.018, { pos: [0, 0.37, 0], rot: [PI / 2, 0, 0], tone: 'soft' }));
  g.add(torusPart(0.28, 0.018, { pos: [0, -0.37, 0], rot: [PI / 2, 0, 0] }));
  g.add(torusPart(0.245, 0.012, { pos: [0, 0.385, 0], rot: [PI / 2, 0, 0], tone: 'secondary' }));
  g.add(part(new THREE.CylinderGeometry(0.1, 0.1, 0.018, 18, 2, true), { pos: [0.03, 0.4, 0], tone: 'accent' }));
  g.add(torusPart(0.085, 0.012, { pos: [0.03, 0.41, 0], rot: [PI / 2, 0, 0], tone: 'accent' }));
  g.add(part(new THREE.CylinderGeometry(0.281, 0.281, 0.17, 28, 4, true), { pos: [0, 0.02, 0], tone: 'accent', wire: 0.26, surface: 0.09, edge: 0.45 }));
  return g;
}

function buildSpeaker(p) {
  const g = new THREE.Group();
  g.add(boxPart(0.88, 0.58, 0.44, { ...p, segX: 4, segY: 3, segZ: 2, wire: 0.16 }));
  for (const x of [-0.22, 0.22]) {
    g.add(torusPart(0.145, 0.024, { pos: [x, 0.02, 0.235], tone: x < 0 ? 'primary' : 'soft' }));
    g.add(torusPart(0.09, 0.016, { pos: [x, 0.02, 0.24], tone: 'secondary', edge: 0.7 }));
    g.add(cylPart(0.036, 0.036, 0.035, { pos: [x, 0.02, 0.24], rot: [PI / 2, 0, 0], tone: 'soft' }));
  }
  g.add(boxPart(0.68, 0.035, 0.045, { pos: [0, 0.24, 0.225], tone: 'accent' }));
  g.add(boxPart(0.76, 0.045, 0.36, { pos: [0, -0.33, 0], tone: 'secondary' }));
  g.add(cylPart(0.035, 0.035, 0.03, { pos: [0, 0.16, 0.235], rot: [PI / 2, 0, 0], tone: 'accent' }));
  return g;
}

function buildPhone(p) {
  const g = new THREE.Group();
  g.add(boxPart(0.48, 0.94, 0.065, { ...p, segX: 4, segY: 8, segZ: 1, wire: 0.15 }));
  g.add(boxPart(0.4, 0.77, 0.012, { pos: [0, -0.015, 0.04], tone: 'secondary', wire: 0.08, surface: 0.14, edge: 0.6 }));
  g.add(boxPart(0.34, 0.015, 0.02, { pos: [0, 0.4, 0.044], tone: 'soft' }));
  g.add(boxPart(0.15, 0.015, 0.02, { pos: [0, -0.415, 0.044], tone: 'soft' }));
  for (const x of [-0.145, -0.03]) {
    g.add(torusPart(0.055, 0.012, { pos: [x, 0.345, 0.045], tone: 'accent', edge: 0.75 }));
  }
  g.add(torusPart(0.18, 0.015, { pos: [0, 0, 0.04], tone: 'soft', edge: 0.45 }));
  return g;
}

function buildLaptop(p) {
  const g = new THREE.Group();
  g.add(boxPart(1.0, 0.06, 0.66, { pos: [0, -0.31, 0.12], ...p, segX: 4, segY: 1, segZ: 4, wire: 0.14 }));
  g.add(boxPart(0.96, 0.61, 0.035, { pos: [0, 0.03, -0.36], rot: [-0.25, 0, 0], tone: 'primary', segX: 4, segY: 4, segZ: 1, wire: 0.14 }));
  g.add(boxPart(0.84, 0.49, 0.012, { pos: [0, 0.033, -0.335], rot: [-0.25, 0, 0], tone: 'secondary', wire: 0.07, surface: 0.13, edge: 0.55 }));
  // keyboard suggestion bars
  for (let row = 0; row < 4; row++) {
    g.add(boxPart(0.7, 0.009, 0.038, { pos: [0, -0.276, 0.02 + row * 0.075], tone: 'soft', edge: 0.5, wire: 0.04, surface: 0.015 }));
  }
  g.add(boxPart(0.26, 0.012, 0.15, { pos: [0, -0.276, 0.3], tone: 'accent', edge: 0.6 }));
  g.add(cylPart(0.028, 0.028, 0.98, { pos: [0, -0.3, -0.24], rot: [0, 0, PI / 2], tone: 'soft' }));
  return g;
}

function buildBook(p) {
  const g = new THREE.Group();
  g.add(boxPart(0.8, 1.0, 0.14, { ...p, segX: 2, segY: 3, segZ: 1, wire: 0.16 }));
  g.add(boxPart(0.75, 0.92, 0.09, { pos: [0.025, 0, 0.02], tone: 'soft', wire: 0.16, surface: 0.08, edge: 0.5 }));
  g.add(cylPart(0.085, 0.085, 0.99, { pos: [-0.4, 0, 0], tone: 'secondary' }));
  g.add(boxPart(0.025, 0.98, 0.155, { pos: [-0.405, 0, 0], tone: 'soft' }));
  g.add(boxPart(0.56, 0.12, 0.016, { pos: [0.04, 0.19, 0.08], tone: 'accent' }));
  g.add(boxPart(0.1, 0.34, 0.012, { pos: [0.09, -0.44, 0.075], rot: [0, 0, -0.1], tone: 'accent' }));
  return g;
}

function buildPen(p) {
  const g = new THREE.Group();
  g.add(cylPart(0.085, 0.07, 0.88, { ...p, rot: [0, 0, 0.35], wire: 0.22 }));
  g.add(cylPart(0.075, 0.02, 0.2, { pos: [-0.12, -0.52, 0], rot: [0, 0, 0.35], tone: 'accent' }));
  g.add(torusPart(0.085, 0.015, { pos: [-0.115, -0.38, 0], rot: [0, 0, 0.35 + PI / 2], tone: 'soft' }));
  g.add(boxPart(0.045, 0.26, 0.03, { pos: [0.19, 0.28, 0.08], rot: [0, 0, 0.35], tone: 'secondary' }));
  g.add(torusPart(0.085, 0.016, { pos: [0.13, 0.4, 0], rot: [0, 0, 0.35 + PI / 2], tone: 'soft' }));
  return g;
}

function buildLamp(p) {
  const g = new THREE.Group();
  g.add(cylPart(0.3, 0.34, 0.08, { pos: [0, -0.74, 0], ...p }));
  g.add(cylPart(0.035, 0.045, 1.18, { pos: [0.16, -0.14, 0], tone: 'primary' }));
  g.add(torusPart(0.16, 0.032, { pos: [0.02, 0.44, 0], rot: [0, PI / 2, 0], arc: PI, tone: 'secondary' }));
  g.add(part(new THREE.CylinderGeometry(0.22, 0.44, 0.38, 24, 2, true), { pos: [-0.08, 0.42, 0], ...p, tone: 'primary', wire: 0.24, surface: 0.1 }));
  g.add(spherePart(0.13, { pos: [-0.08, 0.34, 0], tone: 'accent', wire: 0.3, surface: 0.22, edge: 0.8 }));
  g.add(torusPart(0.44, 0.018, { pos: [-0.08, 0.23, 0], rot: [PI / 2, 0, 0], tone: 'soft' }));
  return g;
}

function buildChair(p) {
  const g = new THREE.Group();
  g.add(boxPart(0.72, 0.09, 0.7, { pos: [0, -0.06, 0], ...p, segX: 3, segY: 1, segZ: 3, wire: 0.14 }));
  g.add(boxPart(0.72, 0.82, 0.07, { pos: [0, 0.36, -0.33], rot: [-0.1, 0, 0], segX: 3, segY: 3, wire: 0.14 }));
  for (const x of [-0.29, 0.29]) {
    for (const z of [-0.27, 0.27]) {
      g.add(cylPart(0.035, 0.03, 0.62, { pos: [x, -0.41, z], tone: 'secondary' }));
    }
    g.add(boxPart(0.07, 0.055, 0.55, { pos: [x, 0.11, -0.02], tone: 'soft' }));
    g.add(cylPart(0.035, 0.035, 0.22, { pos: [x, 0.01, -0.25], tone: 'soft' }));
  }
  return g;
}

function buildBox(p) {
  const g = new THREE.Group();
  g.add(boxPart(0.86, 0.74, 0.74, { ...p, segX: 3, segY: 3, segZ: 3, wire: 0.14 }));
  g.add(boxPart(0.88, 0.16, 0.76, { pos: [0, 0, 0], tone: 'accent', wire: 0.16, surface: 0.06, edge: 0.75 }));
  g.add(boxPart(0.1, 0.76, 0.76, { pos: [0, 0, 0], tone: 'accent', wire: 0.14, surface: 0.04, edge: 0.65 }));
  g.add(boxPart(0.35, 0.02, 0.18, { pos: [0.22, 0.38, 0.12], tone: 'soft' }));
  return g;
}

function buildClock(p) {
  const g = new THREE.Group();
  g.add(cylPart(0.57, 0.57, 0.16, { rot: [PI / 2, 0, 0], ...p, seg: 36, wire: 0.16, surface: 0.06 }));
  g.add(torusPart(0.57, 0.038, { pos: [0, 0, 0.08], tone: 'soft' }));
  g.add(torusPart(0.48, 0.012, { pos: [0, 0, 0.09], tone: 'secondary', edge: 0.6 }));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2;
    g.add(boxPart(i % 3 === 0 ? 0.03 : 0.016, i % 3 === 0 ? 0.085 : 0.045, 0.02, {
      pos: [Math.sin(a) * 0.405, Math.cos(a) * 0.405, 0.096], rot: [0, 0, -a], tone: i % 3 === 0 ? 'accent' : 'soft', edge: 0.7,
    }));
  }
  g.add(boxPart(0.032, 0.28, 0.02, { pos: [0.07, 0.1, 0.105], rot: [0, 0, -0.55], tone: 'accent' }));
  g.add(boxPart(0.024, 0.36, 0.02, { pos: [-0.07, 0.12, 0.11], rot: [0, 0, 0.35], tone: 'soft' }));
  g.add(cylPart(0.045, 0.045, 0.04, { pos: [0, 0, 0.1], rot: [PI / 2, 0, 0], tone: 'soft' }));
  return g;
}

function buildHeadphone(p) {
  const g = new THREE.Group();
  g.add(torusPart(0.55, 0.06, { pos: [0, 0.1, 0], tone: 'primary', wire: 0.2 }));
  g.add(torusPart(0.55, 0.022, { pos: [0, 0.1, 0.065], tone: 'soft', edge: 0.65 }));
  for (const s of [-1, 1]) {
    g.add(cylPart(0.19, 0.19, 0.14, { pos: [s * 0.57, -0.17, 0], rot: [0, 0, PI / 2], ...p, tone: s < 0 ? 'primary' : 'secondary' }));
    g.add(torusPart(0.19, 0.028, { pos: [s * 0.63, -0.17, 0], rot: [0, PI / 2, 0], tone: 'soft' }));
    g.add(torusPart(0.1, 0.022, { pos: [s * 0.645, -0.17, 0], rot: [0, PI / 2, 0], tone: 'accent' }));
    g.add(boxPart(0.05, 0.2, 0.08, { pos: [s * 0.56, 0.03, 0], rot: [0, 0, s * -0.22], tone: 'soft' }));
  }
  return g;
}

function buildKeyboard(p) {
  const g = new THREE.Group();
  g.add(boxPart(1.34, 0.075, 0.5, { pos: [0, -0.1, 0], ...p, segX: 5, segY: 1, segZ: 3, wire: 0.13 }));
  g.add(boxPart(1.18, 0.03, 0.34, { pos: [0, -0.045, 0], tone: 'soft', edge: 0.45, wire: 0.07, surface: 0.05 }));
  const keyGeo = new THREE.BoxGeometry(0.075, 0.035, 0.07);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 10; col++) {
      const isSpace = row === 3 && col > 2 && col < 7;
      if (isSpace && col !== 3) continue;
      const k = part(keyGeo, {
        palette: p, tone: row === 0 && (col === 0 || col === 9) ? 'accent' : 'soft',
        pos: [-0.47 + col * 0.105, -0.01, -0.13 + row * 0.09],
        wire: 0.08, surface: 0.035, edge: 0.55,
        scale: isSpace ? [4.1, 0.75, 1] : [1, 0.75, 1],
      });
      g.add(k);
    }
  }
  return g;
}

function buildMouse(p) {
  const g = new THREE.Group();
  const dome = spherePart(0.45, { theta: PI / 2, wSeg: 20, hSeg: 10, tone: 'primary', wire: 0.22, surface: 0.07 });
  dome.scale.set(0.86, 1.15, 1.35);
  dome.position.set(0, -0.14, 0);
  g.add(dome);
  g.add(part(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 24), { pos: [0, -0.15, 0], tone: 'secondary', wire: 0.14, surface: 0.06 }));
  g.add(boxPart(0.04, 0.02, 0.32, { pos: [0, 0.25, 0.03], tone: 'soft', edge: 0.6 }));
  g.add(torusPart(0.085, 0.025, { pos: [0, 0.15, 0.15], rot: [0, 0, 0], tone: 'accent' }));
  g.add(boxPart(0.08, 0.055, 0.035, { pos: [0, 0.13, 0.21], tone: 'accent', edge: 0.8 }));
  return g;
}

function buildShoe(p) {
  const g = new THREE.Group();
  g.add(boxPart(0.42, 0.06, 0.98, { pos: [0, -0.28, 0.08], ...p, segX: 2, segY: 1, segZ: 5, wire: 0.14, tone: 'secondary' }));
  const upper = spherePart(0.42, { theta: PI * 0.58, wSeg: 18, hSeg: 10, tone: 'primary', wire: 0.2, surface: 0.07 });
  upper.scale.set(0.82, 0.64, 1.22);
  upper.position.set(0, -0.2, 0.08);
  g.add(upper);
  g.add(boxPart(0.4, 0.34, 0.28, { pos: [0, -0.02, -0.2], tone: 'secondary', wire: 0.16, surface: 0.05 }));
  g.add(torusPart(0.17, 0.028, { pos: [0, -0.13, -0.08], rot: [0.2, 0, 0], arc: PI, tone: 'soft' }));
  for (let i = 0; i < 4; i++) {
    g.add(torusPart(0.11, 0.014, { pos: [0, 0.0 + i * 0.025, -0.05 + i * 0.11], rot: [0.25 + i * 0.12, 0, 0], arc: PI, tone: 'accent', edge: 0.75 }));
  }
  return g;
}

function buildBag(p) {
  const g = new THREE.Group();
  g.add(boxPart(0.92, 0.82, 0.42, { ...p, segX: 3, segY: 3, segZ: 2, wire: 0.17 }));
  g.add(boxPart(0.94, 0.34, 0.06, { pos: [0, 0.18, 0.235], tone: 'primary', wire: 0.14, surface: 0.07 }));
  g.add(torusPart(0.28, 0.036, { pos: [0, 0.56, 0], arc: PI, tone: 'soft' }));
  g.add(torusPart(0.14, 0.02, { pos: [0, 0.42, 0.25], tone: 'accent' }));
  g.add(boxPart(0.1, 0.9, 0.05, { pos: [-0.32, 0, 0.215], rot: [0, 0, 0.12], tone: 'secondary', edge: 0.55 }));
  g.add(boxPart(0.1, 0.9, 0.05, { pos: [0.32, 0, 0.215], rot: [0, 0, -0.12], tone: 'secondary', edge: 0.55 }));
  g.add(boxPart(0.28, 0.2, 0.07, { pos: [0, -0.18, 0.24], tone: 'accent' }));
  return g;
}

function buildBall(p) {
  const g = new THREE.Group();
  g.add(part(new THREE.IcosahedronGeometry(0.62, 2), { ...p, wire: 0.24, surface: 0.075, threshold: 12, edge: 0.4 }));
  g.add(torusPart(0.63, 0.016, { rot: [PI / 2, 0, 0], tone: 'secondary', edge: 0.65 }));
  g.add(torusPart(0.63, 0.016, { rot: [0, PI / 2, 0], tone: 'soft', edge: 0.5 }));
  g.add(cylPart(0.07, 0.09, 0.12, { pos: [0.05, 0.68, 0], rot: [0.3, 0, -0.35], tone: 'accent' }));
  return g;
}

function buildFood(p) {
  const g = new THREE.Group();
  g.add(cylPart(0.68, 0.72, 0.06, { pos: [0, -0.46, 0], ...p, tone: 'secondary' }));
  g.add(torusPart(0.68, 0.025, { pos: [0, -0.43, 0], rot: [PI / 2, 0, 0], tone: 'soft' }));
  g.add(torusPart(0.55, 0.018, { pos: [0, -0.43, 0], rot: [PI / 2, 0, 0], tone: 'soft', edge: 0.5 }));
  const dome = spherePart(0.48, { theta: PI / 2, wSeg: 20, hSeg: 10, tone: 'primary', wire: 0.22, surface: 0.08 });
  dome.position.set(0, -0.43, 0);
  g.add(dome);
  g.add(spherePart(0.08, { pos: [0, 0.08, 0], tone: 'accent' }));
  g.add(torusPart(0.08, 0.018, { pos: [0, 0.03, 0], rot: [PI / 2, 0, 0], tone: 'accent' }));
  g.add(boxPart(0.6, 0.015, 0.02, { pos: [0.22, 0.03, 0.39], tone: 'soft', edge: 0.6 }));
  return g;
}

function buildToy(p) {
  const g = new THREE.Group();
  g.add(boxPart(0.62, 0.62, 0.44, { pos: [0, -0.06, 0], ...p, segX: 3, segY: 3, segZ: 2, wire: 0.16 }));
  g.add(boxPart(0.5, 0.4, 0.4, { pos: [0, 0.49, 0], tone: 'primary', segX: 2, segY: 2, segZ: 2, wire: 0.17 }));
  g.add(boxPart(0.34, 0.11, 0.03, { pos: [0, 0.48, 0.22], tone: 'secondary', edge: 0.6 }));
  for (const x of [-0.11, 0.11]) g.add(spherePart(0.045, { pos: [x, 0.5, 0.235], tone: 'accent', wire: 0.3, surface: 0.25 }));
  g.add(cylPart(0.018, 0.018, 0.22, { pos: [0, 0.8, 0], tone: 'soft' }));
  g.add(spherePart(0.05, { pos: [0, 0.93, 0], tone: 'accent' }));
  for (const s of [-1, 1]) {
    g.add(cylPart(0.06, 0.06, 0.5, { pos: [s * 0.42, -0.04, 0], rot: [0, 0, s * 0.42], tone: 'secondary' }));
    g.add(spherePart(0.08, { pos: [s * 0.53, -0.24, 0], tone: 'soft' }));
    g.add(boxPart(0.19, 0.34, 0.24, { pos: [s * 0.17, -0.52, 0], tone: 'secondary', wire: 0.15 }));
    g.add(boxPart(0.23, 0.09, 0.35, { pos: [s * 0.17, -0.7, 0.05], tone: 'primary' }));
  }
  g.add(torusPart(0.19, 0.022, { pos: [0, -0.06, 0.235], tone: 'accent' }));
  return g;
}

function buildUmbrella(p) {
  const g = new THREE.Group();
  const canopy = spherePart(0.72, { theta: PI / 2, wSeg: 24, hSeg: 8, tone: 'primary', wire: 0.22, surface: 0.08 });
  canopy.position.set(0, 0.05, 0);
  g.add(canopy);
  g.add(torusPart(0.72, 0.022, { pos: [0, 0.05, 0], rot: [PI / 2, 0, 0], tone: 'soft' }));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    g.add(part(new THREE.CylinderGeometry(0.008, 0.008, 0.98, 4), {
      pos: [Math.sin(a) * 0.23, 0.38, Math.cos(a) * 0.23], rot: [Math.cos(a) * 0.7, 0, -Math.sin(a) * 0.7], tone: 'secondary', wire: 0.1, surface: 0.01, edge: 0.55,
    }));
  }
  g.add(cylPart(0.022, 0.022, 1.32, { pos: [0, -0.5, 0], tone: 'soft' }));
  g.add(torusPart(0.14, 0.03, { pos: [0.13, -1.15, 0], rot: [0, 0, 0], arc: PI, tone: 'accent' }));
  g.add(cylPart(0.035, 0.035, 0.08, { pos: [0, 0.77, 0], tone: 'soft' }));
  return g;
}

function buildGlasses(p) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    g.add(torusPart(0.22, 0.03, { pos: [s * 0.26, 0.08, 0], tone: s < 0 ? 'primary' : 'secondary' }));
    g.add(boxPart(0.035, 0.035, 0.68, { pos: [s * 0.47, 0.08, -0.35], rot: [0, s * -0.12, 0], tone: 'soft' }));
    g.add(torusPart(0.07, 0.016, { pos: [s * 0.2, 0.08, 0.02], tone: 'accent', edge: 0.7 }));
    g.add(cylPart(0.012, 0.012, 0.11, { pos: [s * 0.49, 0.08, 0], rot: [0, 0, PI / 2], tone: 'accent' }));
  }
  g.add(torusPart(0.075, 0.022, { pos: [0, 0.09, 0], arc: PI, rot: [0, 0, PI], tone: 'soft' }));
  return g;
}

function buildUnknown(p) {
  const g = new THREE.Group();
  g.add(part(new THREE.TorusKnotGeometry(0.43, 0.14, 92, 12, 2, 3), { ...p, wire: 0.27, surface: 0.06, edge: 0.28, threshold: 45 }));
  g.add(part(new THREE.IcosahedronGeometry(0.19, 1), { ...p, tone: 'soft', wire: 0.25, surface: 0.1, edge: 0.85 }));
  g.add(torusPart(0.75, 0.014, { rot: [PI / 2.5, 0, 0.3], tone: 'secondary', edge: 0.72 }));
  g.add(torusPart(0.68, 0.012, { rot: [PI / 3.5, 0.8, 0], tone: 'accent', edge: 0.55 }));
  return g;
}

const BUILDERS = {
  cup: buildCup, cupnoodle: buildCupNoodle, bottle: buildBottle, can: buildCan,
  speaker: buildSpeaker, phone: buildPhone, laptop: buildLaptop, book: buildBook,
  pen: buildPen, lamp: buildLamp, chair: buildChair, box: buildBox, clock: buildClock,
  headphone: buildHeadphone, keyboard: buildKeyboard, mouse: buildMouse, shoe: buildShoe,
  bag: buildBag, ball: buildBall, food: buildFood, toy: buildToy, umbrella: buildUmbrella,
  glasses: buildGlasses, unknown: buildUnknown,
};

function buildByType(type, palette) {
  const builder = BUILDERS[type] || BUILDERS.unknown;
  return builder(palette);
}

function disposeObject(obj) {
  obj.traverse(child => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach(m => m.dispose());
      else child.material.dispose();
    }
  });
}

function normalizeAndWrap(rawGroup, targetSize = 1.72) {
  const wrap = new THREE.Group();
  rawGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rawGroup);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const scale = targetSize / maxDim;
  rawGroup.scale.setScalar(scale);
  rawGroup.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
  wrap.add(rawGroup);
  return wrap;
}

// ───────────────────────── viewer ─────────────────────────
export class HoloViewer {
  constructor(canvas, { onModelChange } = {}) {
    this.canvas = canvas;
    this.wrap = canvas.parentElement;
    this.onModelChange = typeof onModelChange === 'function' ? onModelChange : () => {};
    this.hasModel = false;
    this.scanning = false;
    this.reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
    this.camera.position.set(0, 0.35, 5.25);
    this.camera.lookAt(0, -0.05, 0);

    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);
    this.modelWrap = null;
    this.currentLabel = '';
    this.currentType = 'unknown';

    this.targetRotX = 0.22;
    this.targetRotY = 0.55;
    this.currentRotX = 0.22;
    this.currentRotY = 0.55;
    this.zoom = 5.25;
    this.targetZoom = 5.25;
    this.lastInteract = 0;

    this._buildEnvironment();
    this._onResize = () => this.resize();
    if (window.ResizeObserver) {
      this.resizeObserver = new ResizeObserver(this._onResize);
      this.resizeObserver.observe(this.wrap);
    } else {
      window.addEventListener('resize', this._onResize);
    }
    this.resize();
    this._lastTime = performance.now();
    this._loop = this._animate.bind(this);
    requestAnimationFrame(this._loop);
  }

  _buildEnvironment() {
    const env = new THREE.Group();
    this.env = env;
    this.scene.add(env);

    const grid = new THREE.GridHelper(5.2, 22, 0x00d6f5, 0x0b4d61);
    grid.position.y = -1.05;
    grid.material.transparent = true;
    grid.material.opacity = 0.24;
    grid.material.depthWrite = false;
    env.add(grid);

    const mkRing = (inner, outer, color, opacity, y) => {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(inner, outer, 72),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      mesh.rotation.x = -PI / 2;
      mesh.position.y = y;
      env.add(mesh);
      return mesh;
    };
    this.ringA = mkRing(0.96, 1.0, 0x00e5ff, 0.48, -1.03);
    this.ringB = mkRing(1.1, 1.125, 0x168cff, 0.32, -1.03);
    this.ringC = mkRing(1.55, 1.57, 0x00e5ff, 0.18, -1.035);
    this.ringDashed = new THREE.Mesh(
      new THREE.RingGeometry(1.28, 1.5, 48, 1, 0, PI * 0.34),
      new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.3, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.ringDashed.rotation.x = -PI / 2;
    this.ringDashed.position.y = -1.025;
    env.add(this.ringDashed);

    // vertical scanning halo, visible while a scan is in flight
    this.scanRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.92, 0.012, 8, 80),
      new THREE.MeshBasicMaterial({ color: 0xffbe5c, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.scanRing.rotation.x = PI / 2;
    this.scanRing.position.y = -0.9;
    this.scanRing.visible = false;
    env.add(this.scanRing);

    // ambient hologram dust
    const count = 110;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * PI * 2;
      const r = 0.8 + Math.random() * 1.55;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = -0.95 + Math.random() * 2.0;
      positions[i * 3 + 2] = Math.sin(a) * r;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      color: 0x66efff, size: 0.022, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    env.add(this.dust);
  }

  _palette(accentHex) {
    return { primary: PRIMARY, secondary: SECONDARY, soft: SOFT, accent: colorFromHex(accentHex, ACCENT) };
  }

  _clearModel() {
    if (this.modelWrap) {
      this.pivot.remove(this.modelWrap);
      disposeObject(this.modelWrap);
      this.modelWrap = null;
    }
    this.hasModel = false;
  }

  _mount(rawGroup, targetSize = 1.72) {
    this._clearModel();
    const wrap = normalizeAndWrap(rawGroup, targetSize);
    this.modelWrap = wrap;
    this.pivot.add(wrap);
    this.hasModel = true;
    this.lastInteract = performance.now();
  }

  setModel(analysis) {
    if (!analysis) return;
    const palette = this._palette(analysis.color);
    const raw = buildByType(analysis.modelType, palette);
    // accent ring around every scanned object
    raw.add(torusPart(0.92, 0.01, { rot: [PI / 2, 0, 0], tone: 'accent', edge: 0.55, wire: 0.05 }));
    this._mount(raw, 1.72);
    this.currentType = analysis.modelType;
    this.currentLabel = analysis.name || 'OBJECT';
    this.targetRotX = 0.2;
    this.targetRotY = 0.55;
    this.onModelChange({ label: this.currentLabel, type: this.currentType, mode: 'single' });
  }

  setHybrid(synthesis, first, second) {
    if (!synthesis || !first || !second) return;
    const palette = this._palette(synthesis.accent || '#8fd8ff');
    const raw = new THREE.Group();

    const base = buildByType(synthesis.modelType || first.modelType, palette);
    base.position.set(-0.3, 0, 0);
    base.scale.setScalar(0.86);
    raw.add(base);

    const add = buildByType(second.modelType, palette);
    add.position.set(0.5, 0.14, 0.1);
    add.scale.setScalar(0.58);
    add.rotation.set(0.06, -0.28, -0.14);
    raw.add(add);

    const hub = new THREE.Group();
    hub.add(torusPart(0.4, 0.026, { pos: [0.1, 0.02, 0], tone: 'accent', edge: 0.9, wire: 0.25 }));
    hub.add(torusPart(0.32, 0.018, { pos: [0.1, 0.02, 0], rot: [PI / 2, 0, 0], tone: 'soft', edge: 0.8 }));
    hub.add(torusPart(0.74, 0.016, { pos: [0.06, 0, 0.1], rot: [PI / 2.6, 0.35, 0.2], tone: 'secondary', edge: 0.7 }));
    hub.add(cylPart(0.045, 0.045, 0.5, { pos: [0.13, 0.02, 0], rot: [0, 0, PI / 2], tone: 'accent' }));
    raw.add(hub);
    this._hybridHub = hub;

    this._mount(raw, 1.95);
    this.currentType = 'hybrid';
    this.currentLabel = synthesis.productName || 'HYBRID CONCEPT';
    this.targetRotX = 0.18;
    this.targetRotY = 0.45;
    this.onModelChange({ label: this.currentLabel, type: 'hybrid', mode: 'hybrid' });
  }

  setScanning(on) {
    this.scanning = !!on;
    if (this.scanRing) this.scanRing.visible = this.scanning;
    if (this.scanning && !this.hasModel) {
      // show a spinning observation ring even before a model exists
      this.scanRing.visible = true;
    }
  }

  rotateBy(dx, dy, sensitivity = 0.008) {
    this.targetRotY += dx * sensitivity;
    this.targetRotX += dy * sensitivity;
    this.targetRotX = Math.max(-1.25, Math.min(1.25, this.targetRotX));
    this.lastInteract = performance.now();
  }

  zoomBy(delta) {
    this.targetZoom = Math.max(3.6, Math.min(7.2, this.targetZoom + delta));
    this.lastInteract = performance.now();
  }

  resetView() {
    this.targetRotX = 0.2;
    this.targetRotY = 0.55;
    this.targetZoom = 5.25;
    this.lastInteract = performance.now() - 5000;
  }

  resize() {
    const w = Math.max(1, this.wrap.clientWidth);
    const h = Math.max(1, this.wrap.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _animate(now) {
    requestAnimationFrame(this._loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTime) / 1000));
    this._lastTime = now;
    const t = now / 1000;

    const idle = now - this.lastInteract > 1800;
    if (idle && !this.reduced) {
      if (this.hasModel) this.targetRotY += dt * 0.16;
      else this.targetRotY += dt * 0.05;
    }
    const ease = 1 - Math.pow(0.001, dt);
    this.currentRotX += (this.targetRotX - this.currentRotX) * Math.min(1, ease * 0.8);
    this.currentRotY += (this.targetRotY - this.currentRotY) * Math.min(1, ease * 0.8);
    this.zoom += (this.targetZoom - this.zoom) * Math.min(1, ease);
    this.pivot.rotation.x = this.currentRotX;
    this.pivot.rotation.y = this.currentRotY;
    this.camera.position.z = this.zoom;
    this.camera.lookAt(0, -0.04, 0);

    if (this.modelWrap) {
      this.modelWrap.position.y = Math.sin(t * 1.25) * 0.055;
    }
    if (this.ringA) this.ringA.rotation.z = t * 0.08;
    if (this.ringB) this.ringB.rotation.z = -t * 0.1;
    if (this.ringDashed) this.ringDashed.rotation.z = t * 0.26;
    if (this.dust) this.dust.rotation.y = t * 0.03;
    if (this._hybridHub) {
      this._hybridHub.rotation.y = Math.sin(t * 0.9) * 0.15;
      this._hybridHub.scale.setScalar(1 + Math.sin(t * 2.1) * 0.035);
    }
    if (this.scanRing && this.scanRing.visible) {
      this.scanRing.position.y = -0.92 + ((t * 0.9) % 1) * 1.9;
      this.scanRing.rotation.z = t * 1.6;
      this.scanRing.material.opacity = 0.5 + Math.sin(t * 7) * 0.25;
    }

    this.renderer.render(this.scene, this.camera);
  }
}
