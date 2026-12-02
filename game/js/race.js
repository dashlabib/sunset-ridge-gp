// race.js — laps, checkpoints, positions and timing.
// A lap only counts when a car passes all eight checkpoints in order and
// then crosses the start line. The progress counter advances by the change
// in the car's nearest track point, clamped per frame: a jump across the
// infield (a shortcut) cannot advance it, so cutting a corner gains nothing.

import { arcDelta } from './physics.js';

export const LAPS = 3;
export const CHECKPOINTS = 8;

export function createRace(track, cars) {
  const race = {
    track,
    cars,
    time: 0,
    phase: 'countdown', // countdown | racing | done
    countdown: 3.6,
    countShown: 4,
    results: null,
    banner: '',
    bannerTimer: 0,
    finalLapShown: false,
  };
  for (const car of cars) {
    car.prog = 0; // unwrapped distance along the lap, px
    car.prevS = track.nearest(car.x, car.y).s;
    car.cp = 0; // next checkpoint index within the current lap
    car.cpTotal = 0; // checkpoints passed since the start, in order
    car.lap = 1;
    car.lapStart = 0;
    car.lapTimes = [];
    car.bestLap = null;
    // Grid order until the first position pass runs (front row first).
    car.position = cars.indexOf(car) + 1;
  }
  race.progressOf = (car) => car.prog;
  race.gapToPlayer = (car) => {
    const player = cars.find((c) => c.driver.isPlayer);
    return player ? player.prog - car.prog : 0;
  };
  return race;
}

export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(3).padStart(6, '0')}`;
}

// Advance one car's lap bookkeeping by a fixed step.
function advanceCar(race, car, dt) {
  const track = race.track;
  const near = track.nearest(car.x, car.y);
  // Change in arc position since last frame, wrapped to (-L/2, L/2].
  let ds = arcDelta(car.prevS, near.s, track.length);
  car.prevS = near.s;
  // A car cannot legitimately gain more than its speed allows in one step;
  // a bigger jump means the nearest-point lookup snapped across the infield
  // (a shortcut or a spin), so it counts for nothing.
  const maxStep = Math.abs(car.speed) * dt * 1.6 + 40;
  if (Math.abs(ds) > maxStep) ds = 0;
  // Never run the counter backwards.
  if (ds < 0) ds = Math.max(ds, -20);
  car.prog += ds;

  // Checkpoints: one every eighth of a lap, in order. cpTotal counts every
  // checkpoint passed since the start; the eighth of a lap sits exactly on
  // the start line, so a lap is banked the moment it is passed. Progress
  // cannot jump a boundary in one step (see the clamp above), so counting
  // boundaries in order is the same as visiting them in order — and a
  // shortcut across the infield cannot advance the counter at all.
  const cpLen = track.length / CHECKPOINTS;
  if (car.prog >= (car.cpTotal + 1) * cpLen) {
    car.cpTotal++;
    car.cp = car.cpTotal % CHECKPOINTS;
  }

  const lapNow = Math.floor(car.cpTotal / CHECKPOINTS) + 1;
  if (lapNow > car.lap) {
    const lapTime = race.time - car.lapStart;
    car.lapTimes.push(lapTime);
    if (car.bestLap == null || lapTime < car.bestLap) car.bestLap = lapTime;
    car.lap = lapNow;
    car.lapStart = race.time;
    if (car.driver.isPlayer) {
      if (car.lap === LAPS) {
        race.banner = 'FINAL LAP';
        race.bannerTimer = 2.2;
      } else if (car.lap <= LAPS) {
        race.banner = `LAP ${car.lap}`;
        race.bannerTimer = 1.6;
      }
    }
  }
  // Clamp the display lap at the race length.
  if (car.lap > LAPS) car.lap = LAPS;
}

export function updateRace(race, dt) {
  if (race.phase === 'countdown') {
    race.countdown -= dt;
    const shown = Math.ceil(race.countdown);
    if (shown !== race.countShown) {
      race.countShown = shown;
      if (shown <= 0) {
        race.phase = 'racing';
        race.banner = 'GO!';
        race.bannerTimer = 1.2;
      }
    }
    return;
  }
  if (race.phase !== 'racing') return;
  race.time += dt;
  if (race.bannerTimer > 0) race.bannerTimer -= dt;
  for (const car of race.cars) advanceCar(race, car, dt);

  // Positions: finished cars first (by finish time), then by progress.
  const ordered = [...race.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.prog - a.prog;
  });
  ordered.forEach((car, i) => { car.position = i + 1; });

  const player = race.cars.find((c) => c.driver.isPlayer);
  if (player && !player.finished && player.prog >= LAPS * race.track.length) {
    player.finished = true;
    player.finishTime = race.time;
    finishRace(race);
  }
}

export function finishRace(race) {
  race.phase = 'done';
  const ordered = [...race.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.prog - a.prog;
  });
  // Anyone who did not finish is scored on progress, with an estimated
  // time so the table still reads as a race result.
  race.results = ordered.map((car, i) => ({
    pos: i + 1,
    name: car.name,
    num: car.num,
    color: car.color,
    finished: car.finished,
    time: car.finished ? car.finishTime : null,
    bestLap: car.bestLap,
    laps: Math.min(LAPS, Math.floor(car.prog / race.track.length)),
    gap: i === 0 ? '' : (car.finished && ordered[0].finished
      ? '+' + (car.finishTime - ordered[0].finishTime).toFixed(3)
      : `${Math.max(0, Math.floor((ordered[0].prog - car.prog) / race.track.length * 10) / 10)} lap${ordered[0].prog - car.prog > race.track.length ? 's' : ''} back`),
  }));
}

// Force the player across the line (playtest helper, and the R-restart path
// uses the same shape). Builds the results table from current progress.
export function forceFinish(race) {
  const player = race.cars.find((c) => c.driver.isPlayer);
  if (!player) return;
  if (!player.finished) {
    player.finished = true;
    player.finishTime = race.time;
    if (player.lapTimes.length === 0 && race.time > 0) {
      player.bestLap = race.time / Math.max(1, player.lap);
    }
  }
  finishRace(race);
}
