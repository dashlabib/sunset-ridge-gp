// tracks.js — the two hand-built circuits of Sunset Ridge Grand Prix.
// A circuit is a closed Catmull-Rom spline through control points. We sample
// it to an even arc-length grid so the game can ask, for any point on the
// ground, "how far along the lap is this, and how far off the centreline?"
// No external data: every point below was laid out by hand for this game.

export const TRACK_WIDTH = 150; // asphalt width in px (half-width 75)
export const CAR_HALF = 13; // a car body is 34 x 18 px

// Deterministic little RNG so the scenery never changes between loads.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TRACK_DEFS = [
  {
    id: 'ridge',
    name: 'Sunset Ridge Circuit',
    tagline: 'Fast main straight, diving hairpin, climbing S-bend',
    world: { w: 2600, h: 1800 },
    // Clockwise loop, starting on the bottom straight at the start line.
    points: [
      [600, 1480], [900, 1520], [1500, 1500], [2050, 1420],
      [2320, 1100], [2280, 700], [1950, 420], [1500, 520],
      [1150, 300], [700, 380], [500, 690], [370, 1060],
    ],
    boosts: [{ at: 0.10 }, { at: 0.58 }],
    seed: 7101,
  },
  {
    id: 'hollow',
    name: 'Ember Hollow Loop',
    tagline: 'Short and tight — two hairpins, no place to rest',
    world: { w: 2000, h: 1500 },
    points: [
      [600, 1160], [800, 1180], [1350, 1100], [1700, 850],
      [1650, 500], [1300, 300], [900, 380], [550, 300],
      [340, 610], [310, 880], [400, 1150],
    ],
    boosts: [{ at: 0.18 }, { at: 0.66 }],
    seed: 5150,
  },
];

// One Catmull-Rom segment, uniform parameterisation.
function cr(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (
    (2 * p1)
    + (-p0 + p2) * t
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

export function buildTrack(def) {
  const pts = def.points;
  const n = pts.length;
  // Dense raw sampling first, then resample to an even ~6 px spacing.
  const raw = [];
  const PER_SEG = 24;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let k = 0; k < PER_SEG; k++) {
      const t = k / PER_SEG;
      raw.push({ x: cr(p0[0], p1[0], p2[0], p3[0], t), y: cr(p0[1], p1[1], p2[1], p3[1], t) });
    }
  }
  // Cumulative length of the raw polyline.
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1], b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const length = cum[raw.length];
  // Even spacing.
  const step = 6;
  const count = Math.max(64, Math.floor(length / step));
  const samples = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const target = (i / count) * length;
    while (j < raw.length - 1 && cum[j + 1] < target) j++;
    const segLen = cum[j + 1] - cum[j] || 1;
    const f = (target - cum[j]) / segLen;
    const a = raw[j], b = raw[(j + 1) % raw.length];
    samples.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, s: target });
  }
  // Tangent angle + curvature per sample.
  for (let i = 0; i < count; i++) {
    const a = samples[(i - 1 + count) % count], b = samples[(i + 1) % count];
    samples[i].angle = Math.atan2(b.y - a.y, b.x - a.x);
  }
  for (let i = 0; i < count; i++) {
    const a = samples[(i - 4 + count) % count], b = samples[(i + 4) % count];
    let d = b.angle - a.angle;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    samples[i].curv = d / (8 * step); // radians per px, signed
  }

  const track = {
    ...def,
    length,
    samples,
    halfWidth: TRACK_WIDTH / 2,
    startAngle: samples[0].angle,
    boosts: def.boosts.map((b) => ({ s: b.at * length, len: 110 })),
  };

  // Position + heading at arc length s (wraps).
  track.pointAt = (s) => {
    const w = ((s % length) + length) % length;
    const fi = (w / length) * count;
    const i0 = Math.floor(fi) % count;
    const i1 = (i0 + 1) % count;
    const f = fi - Math.floor(fi);
    const a = samples[i0], b = samples[i1];
    return {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      angle: a.angle + (shortAngle(b.angle - a.angle)) * f,
    };
  };

  // Nearest sample to (x, y): coarse stride scan, then refine neighbours.
  track.nearest = (x, y) => {
    let best = -1, bestD2 = Infinity;
    for (let i = 0; i < count; i += 4) {
      const dx = samples[i].x - x, dy = samples[i].y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
    for (let k = -4; k <= 4; k++) {
      const i = (best + k + count) % count;
      const dx = samples[i].x - x, dy = samples[i].y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
    const p = samples[best];
    // Signed lateral offset: + means left of the direction of travel.
    const nx = -Math.sin(p.angle), ny = Math.cos(p.angle);
    const d = (x - p.x) * nx + (y - p.y) * ny;
    return { s: p.s, d, x: p.x, y: p.y, angle: p.angle, curv: p.curv, dist: Math.sqrt(bestD2) };
  };

  track.curvatureAt = (s) => {
    const w = ((s % length) + length) % length;
    return samples[Math.floor((w / length) * count) % count].curv;
  };

  // Scenery: trees and tyre stacks placed off the asphalt, seeded so the
  // layout is identical every load.
  const rnd = mulberry32(def.seed);
  track.trees = [];
  track.tyres = [];
  let guard = 0;
  while (track.trees.length < 90 && guard++ < 3000) {
    const x = 60 + rnd() * (def.world.w - 120);
    const y = 60 + rnd() * (def.world.h - 120);
    const near = track.nearest(x, y);
    if (near.dist > track.halfWidth + 55) {
      track.trees.push({ x, y, r: 16 + rnd() * 14, hue: rnd() });
    }
  }
  guard = 0;
  while (track.tyres.length < 26 && guard++ < 2000) {
    const s = rnd() * length;
    const p = track.pointAt(s);
    const side = rnd() > 0.5 ? 1 : -1;
    const off = track.halfWidth + 26 + rnd() * 30;
    const nx = -Math.sin(p.angle), ny = Math.cos(p.angle);
    track.tyres.push({ x: p.x + nx * off * side, y: p.y + ny * off * side, r: 12 + rnd() * 6 });
  }
  return track;
}

function shortAngle(d) {
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

export function angleDiff(a, b) {
  return shortAngle(a - b);
}
