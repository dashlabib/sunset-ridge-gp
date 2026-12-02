// tracks.js — the two circuits of Sunset Ridge Grand Prix and the geometry that
// turns a list of control points into a drivable track.
//
// A track is a closed loop. The designer lists rough control points; a
// Catmull-Rom spline smooths them into a dense centreline (one point every few
// pixels) with a distance-along-track value on each. Cars, the AI and the
// renderer all work from that dense centreline: nearest point, heading and
// lateral offset. Nothing here knows about racing rules — that lives in race.js.

export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Two control points plus their neighbours give one Catmull-Rom segment.
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

// Sample a closed control-point loop into dense centreline points.
function sampleLoop(control, stepPx) {
  const raw = [];
  const n = control.length;
  for (let i = 0; i < n; i++) {
    const p0 = control[(i - 1 + n) % n];
    const p1 = control[i];
    const p2 = control[(i + 1) % n];
    const p3 = control[(i + 2) % n];
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const steps = Math.max(2, Math.round(segLen / stepPx));
    for (let s = 0; s < steps; s++) {
      raw.push(catmullRom(p0, p1, p2, p3, s / steps));
    }
  }
  // Walk the raw points, stamping distance and heading on each.
  const pts = [];
  let dist = 0;
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    const next = raw[(i + 1) % raw.length];
    const d = Math.hypot(next.x - p.x, next.y - p.y);
    pts.push({ x: p.x, y: p.y, angle: Math.atan2(next.y - p.y, next.x - p.x), dist });
    dist += d;
  }
  return { points: pts, length: dist };
}

export const TRACK_DEFS = [
  {
    id: 'sunset-ridge',
    name: 'Sunset Ridge Circuit',
    blurb: 'The long way round the ridge: a fast main straight, a diving hairpin and a climbing S-bend.',
    width: 118,
    sky: ['#2b1a4d', '#7a2d5e'],
    ground: '#3d6b35',
    groundAlt: '#35602f',
    asphalt: '#3a3a42',
    kerbA: '#e84c3d',
    kerbB: '#f5f0e6',
    // Clockwise loop, start/finish on the bottom straight.
    control: [
      { x: 520, y: 1450 },
      { x: 950, y: 1460 },
      { x: 1400, y: 1450 },
      { x: 1850, y: 1440 },
      { x: 2160, y: 1330 },
      { x: 2300, y: 1120 },
      { x: 2240, y: 900 },
      { x: 2060, y: 800 },
      { x: 1920, y: 620 },
      { x: 1760, y: 460 },
      { x: 1500, y: 370 },
      { x: 1200, y: 330 },
      { x: 950, y: 400 },
      { x: 800, y: 540 },
      { x: 640, y: 690 },
      { x: 470, y: 780 },
      { x: 340, y: 940 },
      { x: 310, y: 1140 },
      { x: 380, y: 1330 },
    ],
    boosts: [0.16, 0.55],
    // Decor is scattered deterministically, clear of the asphalt.
    decorSeed: 4107,
  },
  {
    id: 'ember-hollow',
    name: 'Ember Hollow Loop',
    blurb: 'Short, tight and twisty: two hairpins back to back and nowhere to hide a mistake.',
    width: 104,
    sky: ['#1c2340', '#5e2a3a'],
    ground: '#4a5a2e',
    groundAlt: '#42552a',
    asphalt: '#38383f',
    kerbA: '#f0a13c',
    kerbB: '#f5f0e6',
    control: [
      { x: 420, y: 1080 },
      { x: 800, y: 1100 },
      { x: 1150, y: 1080 },
      { x: 1420, y: 960 },
      { x: 1520, y: 760 },
      { x: 1440, y: 560 },
      { x: 1240, y: 470 },
      { x: 1040, y: 560 },
      { x: 900, y: 700 },
      { x: 700, y: 620 },
      { x: 520, y: 480 },
      { x: 330, y: 560 },
      { x: 260, y: 780 },
      { x: 300, y: 980 },
    ],
    boosts: [0.3],
    decorSeed: 9021,
  },
];

// Build a playable track object from a definition: dense centreline, bounds,
// boost pads, and a scatter of trees and rocks that never sits on the road.
export function buildTrack(def) {
  const { points, length } = sampleLoop(def.control, 6);
  const track = {
    ...def,
    points,
    length,
    halfWidth: def.width / 2,
    boosts: def.boosts.map((f) => ({ at: f * length, taken: 0 })),
  };
  // World bounds from the control points, padded.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of def.control) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  track.bounds = { x: minX - 260, y: minY - 260, w: maxX - minX + 520, h: maxY - minY + 520 };

  // Decor: seeded scatter, kept off the asphalt by the nearest-point test.
  const rng = makeRng(def.decorSeed);
  track.trees = [];
  track.rocks = [];
  for (let i = 0; i < 900; i++) {
    const x = track.bounds.x + rng() * track.bounds.w;
    const y = track.bounds.y + rng() * track.bounds.h;
    const near = nearestOnTrack(track, x, y);
    if (near.lateral < track.halfWidth + 90) continue;
    if (rng() < 0.72) {
      track.trees.push({ x, y, r: 12 + rng() * 16, shade: rng() });
    } else {
      track.rocks.push({ x, y, r: 6 + rng() * 12, shade: rng() });
    }
  }
  return track;
}

// Centreline point at a distance along the track (wraps).
export function pointAt(track, dist) {
  const d = ((dist % track.length) + track.length) % track.length;
  const pts = track.points;
  // Dense points are ~6px apart; a linear scan is cheap and exact enough.
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].dist <= d) lo = mid;
    else hi = mid - 1;
  }
  const a = pts[lo];
  const b = pts[(lo + 1) % pts.length];
  const span = b.dist > a.dist ? b.dist - a.dist : track.length - a.dist + b.dist;
  const t = span > 0 ? (d - a.dist) / span : 0;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: a.angle,
    dist: d,
  };
}

// Closest centreline point to (x, y): distance along track, signed lateral
// offset (positive = left of travel), and straight-line gap.
export function nearestOnTrack(track, x, y) {
  const pts = track.points;
  let best = 0;
  let bestD2 = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const dx = pts[i].x - x;
    const dy = pts[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  const p = pts[best];
  const ahead = pts[(best + 1) % pts.length];
  const nx = ahead.x - p.x;
  const ny = ahead.y - p.y;
  const len = Math.hypot(nx, ny) || 1;
  // Signed lateral offset: cross product of travel direction and offset.
  const lateral = ((x - p.x) * ny - (y - p.y) * nx) / len;
  return { index: best, dist: p.dist, lateral, gap: Math.sqrt(bestD2), angle: p.angle };
}

// How sharply the track turns ahead of a distance: mean absolute heading
// change over the next stretch, radians per pixel. The AI brakes on this.
export function curvatureAhead(track, dist, lookAhead) {
  const a0 = pointAt(track, dist).angle;
  const a1 = pointAt(track, dist + lookAhead * 0.5).angle;
  const a2 = pointAt(track, dist + lookAhead).angle;
  const wrap = (a) => {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  };
  return (Math.abs(wrap(a1 - a0)) + Math.abs(wrap(a2 - a1))) / lookAhead;
}
