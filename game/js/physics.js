// physics.js — how a car moves: arcade handling with drift, grip, gravel and
// walls. A car is a point with a heading and a speed; steering bites harder
// the faster it goes (up to a point), the handbrake trades grip for rotation,
// and leaving the asphalt costs speed. Collisions between cars are soft
// circles that shove each other apart.

import { nearestOnTrack, pointAt } from './tracks.js';

export const CAR_HALF_LENGTH = 17;
export const CAR_HALF_WIDTH = 10;

// A fresh car on the grid. `driver` holds the per-car tuning (top speed,
// acceleration, grip, cornering) so the five cars genuinely drive differently.
export function makeCar(driver, x, y, angle) {
  return {
    driver,
    x,
    y,
    angle,
    speed: 0,
    // Track state, refreshed every step by updateCarTrack.
    trackDist: 0,
    lateral: 0,
    gap: 0,
    onTrack: true,
    offTrack: false,
    drifting: false,
    boostTimer: 0,
    // Race bookkeeping lives in race.js; the lap the car is on is mirrored here
    // so the renderer can colour the leader's nameplate.
    lap: 1,
    progress: 0,
    finished: false,
    finishTime: 0,
    // Skid / smoke emitters read these.
    slip: 0,
    scrape: false,
  };
}

// One physics step. `input` is { throttle 0..1, brake 0..1, steer -1..1,
// handbrake bool }. `dt` is seconds, clamped by the caller.
export function stepCar(car, input, track, dt) {
  const d = car.driver;
  const topSpeed = d.topSpeed * (car.boostTimer > 0 ? 1.35 : 1);
  const accel = d.accel * (car.boostTimer > 0 ? 1.6 : 1);
  if (car.boostTimer > 0) car.boostTimer -= dt;

  // Lengthwise: throttle pulls toward top speed, brake and reverse pull back.
  if (input.throttle > 0) {
    car.speed += accel * input.throttle * dt * (1 - Math.max(0, car.speed) / topSpeed);
  }
  if (input.brake > 0) {
    if (car.speed > 20) car.speed -= d.brake * input.brake * dt;
    else car.speed -= d.reverseAccel * input.brake * dt;
  }
  // Rolling drag, and a lot more of it on the grass. Scraping the wall
  // costs speed too, as a steady drag (set by last step's track check).
  car.speed -= car.speed * (car.offTrack ? 0.9 : 0.12) * dt;
  if (car.scrape) car.speed -= car.speed * 1.2 * dt;
  if (car.speed < -d.reverseMax) car.speed = -d.reverseMax;
  if (car.speed > topSpeed * 1.15) car.speed = topSpeed * 1.15;

  // Steering: bite grows with speed, then falls off at the very top so the
  // car stays stable on the straight. The handbrake doubles the turn rate
  // and kills lateral grip — that is the drift.
  const speedFactor = Math.min(1, Math.abs(car.speed) / 220);
  const steerRate = d.steer * speedFactor * (input.handbrake ? 1.9 : 1);
  car.angle += input.steer * steerRate * dt * Math.sign(car.speed || 1);
  while (car.angle > Math.PI) car.angle -= Math.PI * 2;
  while (car.angle < -Math.PI) car.angle += Math.PI * 2;

  // Velocity follows the heading, with a slide factor: normally the car goes
  // where it points; while drifting it keeps some of its old direction.
  const grip = input.handbrake ? 0.35 : 1;
  const vx = Math.cos(car.angle) * car.speed;
  const vy = Math.sin(car.angle) * car.speed;
  car.slip = input.handbrake && Math.abs(car.speed) > 180 ? 1 : 0;
  car.drifting = car.slip === 1;
  car.x += vx * dt * grip + (car.prevVx ?? vx) * dt * (1 - grip);
  car.y += vy * dt * grip + (car.prevVy ?? vy) * dt * (1 - grip);
  car.prevVx = vx;
  car.prevVy = vy;

  updateCarTrack(car, track);
}

export function updateCarTrack(car, track) {
  const near = nearestOnTrack(track, car.x, car.y);
  car.trackDist = near.dist;
  car.lateral = near.lateral;
  car.gap = near.gap;
  const edge = track.halfWidth + CAR_HALF_WIDTH;
  car.offTrack = Math.abs(near.lateral) > track.halfWidth;
  car.onTrack = Math.abs(near.lateral) <= edge + 14;
  car.scrape = false;

  // The wall: past the edge the car is pushed back onto the road. The push
  // is strong so a car does not ride the wall, and the speed cost is a
  // steady drag (per second, not per frame) with a scrape flag the renderer
  // turns into sparks.
  if (Math.abs(near.lateral) > edge) {
    const over = Math.abs(near.lateral) - edge;
    const push = Math.min(over + 10, 42);
    const dir = near.lateral > 0 ? 1 : -1;
    const nx = Math.cos(near.angle + Math.PI / 2) * dir;
    const ny = Math.sin(near.angle + Math.PI / 2) * dir;
    car.x += nx * push;
    car.y += ny * push;
    car.scrape = true;
  }
}

// Soft circle collision between two cars: push apart, and trade only a
// little speed, so a bump does not drag the whole pack down to the
// slowest car's pace.
export function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d2 = dx * dx + dy * dy;
  const min = 30;
  if (d2 >= min * min || d2 === 0) return;
  const d = Math.sqrt(d2);
  const push = (min - d) / 2;
  const ux = dx / d;
  const uy = dy / d;
  a.x -= ux * push;
  a.y -= uy * push;
  b.x += ux * push;
  b.y += uy * push;
  const avg = (a.speed + b.speed) / 2;
  a.speed = a.speed * 0.94 + avg * 0.06;
  b.speed = b.speed * 0.94 + avg * 0.06;
}

// Grid slot for position `i` of `n`: two abreast behind the start line.
export function gridSpot(track, i, n) {
  const row = Math.floor(i / 2);
  const side = i % 2 === 0 ? -1 : 1;
  const back = 46 + row * 52;
  const p = pointAt(track, -back);
  const nx = Math.cos(p.angle + Math.PI / 2);
  const ny = Math.sin(p.angle + Math.PI / 2);
  return {
    x: p.x + nx * side * (track.halfWidth * 0.45),
    y: p.y + ny * side * (track.halfWidth * 0.45),
    angle: p.angle,
  };
}
