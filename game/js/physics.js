// physics.js — arcade car movement for Sunset Ridge Grand Prix.
// A car keeps a velocity vector; the engine pushes along its nose, the tyres
// bleed off sideways slide (grip), and the track edges push a car back onto
// the asphalt. Speeds are px/s, angles are radians, y grows downwards.

import { CAR_HALF, angleDiff } from './tracks.js';

export const DRIVERS = [
  // The player. Balanced: quick enough to win, honest in the corners.
  { name: 'Comet', num: 7, color: '#f5a623', dark: '#8a5a00', top: 545, accel: 430, grip: 9.0, steer: 2.9, lane: 0, look: 300, braking: 0.92, isPlayer: true },
  // Rivals, each with a personality you can feel in a race.
  { name: 'Vex', num: 3, color: '#e5484d', dark: '#7a1d20', top: 575, accel: 400, grip: 7.2, steer: 2.5, lane: -26, look: 260, braking: 0.62 },
  { name: 'Mira', num: 12, color: '#3e9bff', dark: '#144a86', top: 540, accel: 415, grip: 9.4, steer: 2.8, lane: 22, look: 330, braking: 0.95 },
  { name: 'Bolt', num: 27, color: '#7ee081', dark: '#2c6e2e', top: 515, accel: 480, grip: 8.4, steer: 3.0, lane: 10, look: 280, braking: 0.85 },
  { name: 'Pip', num: 5, color: '#c77dff', dark: '#5b2a86', top: 490, accel: 390, grip: 9.8, steer: 2.7, lane: -8, look: 360, braking: 0.98 },
];

export function makeCar(driver, track, slot, totalCars) {
  // Grid: two rows behind the start line, player at the back.
  const row = Math.floor(slot / 2);
  const col = slot % 2;
  const back = 46 + row * 52;
  const side = col === 0 ? -34 : 34;
  const start = track.pointAt(-back);
  const nx = -Math.sin(start.angle), ny = Math.cos(start.angle);
  return {
    driver,
    name: driver.name,
    num: driver.num,
    color: driver.color,
    dark: driver.dark,
    x: start.x + nx * side,
    y: start.y + ny * side,
    angle: start.angle,
    vx: 0, vy: 0,
    speed: 0, // signed forward speed, px/s
    top: driver.top,
    accel: driver.accel,
    grip: driver.grip,
    steerRate: driver.steer,
    throttle: 0, brake: false, steer: 0, drift: false,
    offTrack: false, scraping: false, boosting: false,
    boostTimer: 0, driftTimer: 0, smokeTimer: 0,
    finished: false, finishTime: null,
  };
}

// One fixed step (dt seconds). `ctl` is {throttle: -1..1, steer: -1..1, drift}.
// Returns nothing; the car is mutated in place.
export function stepCar(car, ctl, dt, track) {
  const fx = Math.cos(car.angle), fy = Math.sin(car.angle);
  const rx = -Math.sin(car.angle), ry = Math.cos(car.angle); // left normal
  let vf = car.vx * fx + car.vy * fy; // forward speed
  let vl = car.vx * rx + car.vy * ry; // sideways slide

  // Engine / brakes. Reverse is capped well below forward speed.
  if (ctl.throttle > 0) vf += car.accel * ctl.throttle * dt;
  else if (ctl.throttle < 0) {
    if (vf > 30) vf += car.accel * 1.6 * ctl.throttle * dt; // braking
    else vf += car.accel * 0.55 * ctl.throttle * dt; // reversing
    if (vf < -170) vf = -170;
  }

  // Steering bites harder at low speed, gentler flat-out; drifting turns sharper.
  const spd = Math.abs(vf);
  const steerAuthority = Math.min(1, spd / 170);
  const driftTurn = ctl.drift && spd > 140 ? 1.3 : 1;
  car.angle += ctl.steer * car.steerRate * steerAuthority * driftTurn * dt * Math.sign(vf || 1);

  // Drift stability: a sliding car is pulled back toward its direction of
  // travel once the slip angle passes ~40°, so a handbrake slide stays a
  // slide instead of becoming a spin.
  if (ctl.drift && Math.abs(car.vx) + Math.abs(car.vy) > 120) {
    const slip = angleDiff(car.angle, Math.atan2(car.vy, car.vx));
    const excess = Math.abs(slip) - 0.7;
    if (excess > 0) car.angle -= Math.sign(slip) * excess * Math.min(1, 5 * dt);
  }

  // Grip: sideways slide decays fast on asphalt, slowly while drifting.
  const gripNow = ctl.drift && spd > 140 ? car.grip * 0.22 : car.grip;
  vl *= Math.exp(-gripNow * dt);
  // Rolling drag, plus a little extra at the very top end.
  vf *= Math.exp(-(0.16 + Math.max(0, spd - 420) * 0.0006) * dt);

  // Recompose velocity from the (possibly rotated) frame.
  const nfx = Math.cos(car.angle), nfy = Math.sin(car.angle);
  const nrx = -Math.sin(car.angle), nry = Math.cos(car.angle);
  car.vx = nfx * vf + nrx * vl;
  car.vy = nfy * vf + nry * vl;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // --- Track limits -------------------------------------------------------
  const near = track.nearest(car.x, car.y);
  const lim = track.halfWidth - CAR_HALF;
  car.offTrack = Math.abs(near.d) > track.halfWidth;
  car.scraping = false;
  if (Math.abs(near.d) > lim) {
    // Push the car back onto the asphalt along the track normal. The sign
    // matters: the push must go *towards* the centreline, never away.
    const over = Math.abs(near.d) - lim;
    const dir = near.d > 0 ? -1 : 1;
    car.x += -Math.sin(near.angle) * dir * over;
    car.y += Math.cos(near.angle) * dir * over;
    // Kill the outward part of the velocity, keep the along-track part.
    const outX = -Math.sin(near.angle) * Math.sign(near.d);
    const outY = Math.cos(near.angle) * Math.sign(near.d);
    const outward = car.vx * outX + car.vy * outY;
    if (outward > 0) {
      car.vx -= outX * outward * 0.85;
      car.vy -= outY * outward * 0.85;
    }
    // A scrape deflects the nose back toward the direction of travel, so a
    // car grinding the wall can pull itself off instead of sitting pinned
    // with its engine pushing into the barrier.
    const align = angleDiff(near.angle, car.angle);
    car.angle += align * Math.min(1, 2.2 * dt);
    // A scrape costs speed over time, not in one hard chop per frame.
    const loss = Math.exp(-1.1 * dt);
    car.vx *= loss; car.vy *= loss;
    car.scraping = true;
  }

  // Gravel / grass beyond the asphalt: heavy drag, lower top speed.
  let cap = car.top;
  if (car.offTrack) {
    const drag = Math.exp(-1.4 * dt);
    car.vx *= drag; car.vy *= drag;
    cap = car.top * 0.55;
  }

  // --- Boost pads ---------------------------------------------------------
  car.boosting = false;
  if (car.boostTimer > 0) car.boostTimer -= dt;
  for (const pad of track.boosts) {
    const ds = arcDelta(near.s, pad.s, track.length);
    if (Math.abs(ds) < pad.len / 2 && Math.abs(near.d) < 62) {
      car.boosting = true;
      car.boostTimer = 0.9;
      break;
    }
  }
  if (car.boosting || car.boostTimer > 0) {
    const fwd = car.vx * nfx + car.vy * nfy + 320 * dt;
    const lat = car.vx * nrx + car.vy * nry;
    car.vx = nfx * fwd + nrx * lat;
    car.vy = nfy * fwd + nry * lat;
    cap = car.top * 1.28;
  }

  // Top-speed clamp (recompute forward speed after all the adjustments).
  const fvx = car.vx * nfx + car.vy * nfy;
  if (fvx > cap) {
    const excess = fvx - cap;
    car.vx -= nfx * excess;
    car.vy -= nfy * excess;
  }
  car.speed = car.vx * nfx + car.vy * nfy;
  car.drift = ctl.drift && spd > 140 && Math.abs(vl) > 26;
  if (car.drift) car.driftTimer += dt; else car.driftTimer = 0;
}

// Signed shortest arc distance from s0 to s1 on a loop of `len`.
export function arcDelta(s0, s1, len) {
  let d = (s1 - s0) % len;
  if (d > len / 2) d -= len;
  if (d < -len / 2) d += len;
  return d;
}

// Soft car-to-car contact: separate the pair and bleed off the closing
// speed along their centre line. Gentle on purpose — a nudge, not a wall.
export function collide(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d2 = dx * dx + dy * dy;
  const min = 36;
  if (d2 >= min * min || d2 < 0.01) return;
  const d = Math.sqrt(d2);
  const nx = dx / d, ny = dy / d;
  const overlap = (min - d) / 2;
  a.x -= nx * overlap; a.y -= ny * overlap;
  b.x += nx * overlap; b.y += ny * overlap;
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel < 0) {
    const push = -rel * 0.32;
    a.vx -= nx * push; a.vy -= ny * push;
    b.vx += nx * push; b.vy += ny * push;
  }
}
