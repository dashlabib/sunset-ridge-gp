// ai.js — the four rival drivers. Each one follows the racing line (the
// centreline, pulled toward the inside of the corner ahead) at a speed its
// own courage allows, and each has a different balance of top speed,
// acceleration and cornering so the field spreads out and bunches up again.
// A little rubber-banding keeps the race close to the end: a car far ahead
// lifts, a car far behind finds a little extra.

import { curvatureAhead, pointAt } from './tracks.js';

export const DRIVERS = [
  {
    name: 'Comet',
    short: 'YOU',
    number: 7,
    color: '#f5a623',
    dark: '#b97a12',
    suit: '#fff3d6',
    topSpeed: 640,
    accel: 430,
    brake: 760,
    reverseAccel: 260,
    reverseMax: 170,
    steer: 2.7,
    cornering: 0.86,
    wobble: 0,
    isPlayer: true,
  },
  {
    name: 'Vex',
    short: 'VEX',
    number: 3,
    color: '#e84c3d',
    dark: '#a02c22',
    suit: '#ffd9d4',
    topSpeed: 668,
    accel: 415,
    brake: 700,
    reverseAccel: 250,
    reverseMax: 160,
    steer: 2.45,
    cornering: 0.72,
    wobble: 0.05,
    isPlayer: false,
  },
  {
    name: 'Mira',
    short: 'MIRA',
    number: 12,
    color: '#2fb8a6',
    dark: '#1c7a6e',
    suit: '#d2f5ef',
    topSpeed: 632,
    accel: 440,
    brake: 800,
    reverseAccel: 260,
    reverseMax: 170,
    steer: 2.8,
    cornering: 0.92,
    wobble: 0.02,
    isPlayer: false,
  },
  {
    name: 'Bolt',
    short: 'BOLT',
    number: 27,
    color: '#8b5cf6',
    dark: '#5b34ad',
    suit: '#e6dcff',
    topSpeed: 612,
    accel: 500,
    brake: 780,
    reverseAccel: 270,
    reverseMax: 170,
    steer: 2.75,
    cornering: 0.84,
    wobble: 0.03,
    isPlayer: false,
  },
  {
    name: 'Pip',
    short: 'PIP',
    number: 5,
    color: '#7ac74f',
    dark: '#4d8a2c',
    suit: '#eefadf',
    topSpeed: 596,
    accel: 420,
    brake: 740,
    reverseAccel: 250,
    reverseMax: 160,
    steer: 2.9,
    cornering: 0.95,
    wobble: 0.01,
    isPlayer: false,
  },
];

// Steer toward a point: returns -1..1. Shared by the AI and by the
// playtest autopilot (window.__ridge.autosteer).
export function steerToward(car, tx, ty) {
  const want = Math.atan2(ty - car.y, tx - car.x);
  let diff = want - car.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.max(-1, Math.min(1, diff * 2.4));
}

// One AI decision per step. `racePos` is the car's current race position
// (1 = leading); `leaderProgress` is the leader's total progress so the
// rubber band can measure the gap.
export function driveAI(car, track, racePos, leaderProgress, dt) {
  const d = car.driver;
  const speed = Math.abs(car.speed);
  const look = 110 + speed * 0.65;

  // Aim at the racing line ahead: the centreline, shifted toward the inside
  // of the bend coming up. The shift is the difference between the heading
  // now and the heading at the lookahead point.
  const ahead = pointAt(track, car.trackDist + look);
  const far = pointAt(track, car.trackDist + look * 1.8);
  let turn = far.angle - ahead.angle;
  while (turn > Math.PI) turn -= Math.PI * 2;
  while (turn < -Math.PI) turn += Math.PI * 2;
  const inside = Math.max(-1, Math.min(1, turn * 3.2)) * track.halfWidth * 0.42;
  const nx = Math.cos(ahead.angle + Math.PI / 2);
  const ny = Math.sin(ahead.angle + Math.PI / 2);
  const tx = ahead.x + nx * inside + (Math.sin(performance.now() / 1400 + car.driver.number) * d.wobble * 30);
  const ty = ahead.y + ny * inside;

  const steer = steerToward(car, tx, ty);

  // Brake for the corner ahead: the sharper it is, the slower the target.
  // Curvature here is mean heading change per pixel; on these circuits it
  // runs about 0.0015 on the flowing parts and 0.004 in the hairpins.
  const curve = curvatureAhead(track, car.trackDist, look);
  let target = d.topSpeed * d.cornering;
  if (curve > 0.0008) target = Math.min(target, 720 - curve * 150000 * d.cornering);
  target = Math.max(340, target);

  // Rubber band: trailing cars get a nudge, the leader gets none.
  const gap = leaderProgress - car.progress;
  if (racePos > 1 && gap > 300) target *= 1 + Math.min(0.15, gap / 7000);
  if (racePos === 1 && gap < -300) target *= 0.97;

  // Off the road: lift and steer back to the middle.
  if (car.offTrack) target = Math.min(target, 300);

  const throttle = speed < target ? 1 : 0;
  const brake = speed > target + 40 ? 1 : 0;
  return { throttle, brake, steer, handbrake: false };
}
