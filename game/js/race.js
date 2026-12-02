// race.js — the race itself: grid, countdown, laps, positions, timing and
// the finish. A car's total progress is (laps completed * track length +
// distance along the current lap); positions are just that number, sorted.
// A lap only counts after the car has passed every checkpoint, so cutting
// the start line early buys nothing.

import { buildTrack } from './tracks.js';
import { DRIVERS, driveAI } from './ai.js';
import { collideCars, gridSpot, makeCar, stepCar, updateCarTrack } from './physics.js';

export const TOTAL_LAPS = 3;
export const CHECKPOINTS = 8;

export function formatTime(ms) {
  if (!Number.isFinite(ms)) return '--:--.---';
  const total = Math.max(0, ms);
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const milli = Math.floor(total % 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(milli).padStart(3, '0')}`;
}

export function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

export function makeRace(trackDef, audio) {
  const track = buildTrack(trackDef);
  // Grid order: the four rivals ahead, the player at the back, so every
  // race starts with cars to chase.
  const gridOrder = [4, 0, 1, 2, 3];
  const cars = DRIVERS.map((driver, i) => {
    const spot = gridSpot(track, gridOrder[i], DRIVERS.length);
    const car = makeCar(driver, spot.x, spot.y, spot.angle);
    car.trackDist = 0;
    updateCarTrack(car, track);
    return car;
  });
  // Grid order: slowest at the front is no fun — shuffle the AI, player last
  // so every race starts with cars to chase.
  const race = {
    track,
    cars,
    audio,
    phase: 'countdown', // countdown | racing | finished
    countdown: 3.999,
    lastCount: 4,
    raceTime: 0,
    positions: [],
    lapTimes: new Map(),
    bestLap: new Map(),
    lastLapAt: new Map(),
    standings: [],
    message: '',
    messageTimer: 0,
    skids: [],
    smoke: [],
    sparks: [],
    boostFlashes: [],
  };
  // Per-car checkpoint state, private to the race.
  for (const car of cars) {
    car._nextCheckpoint = 1;
    car._lastDist = car.trackDist;
    car._lapStart = 0;
    // Grid progress: the front row is ahead before the lights go out.
    car.progress = car.trackDist;
    race.lastLapAt.set(car, 0);
  }
  updatePositions(race);
  return race;
}

export function updatePositions(race) {
  const sorted = [...race.cars].sort((a, b) => b.progress - a.progress);
  race.positions = sorted;
  race.cars.forEach((car, i) => {
    car.position = sorted.indexOf(car) + 1;
  });
}

function showMessage(race, text, seconds) {
  race.message = text;
  race.messageTimer = seconds;
}

// Advance one lap checkpoint when the car crosses it, and count the lap
// when it crosses the line with all checkpoints behind it.
function updateLap(car, race, dt) {
  const lapLen = race.track.length;
  const step = lapLen / CHECKPOINTS;
  const checkpointDist = car._nextCheckpoint * step;
  // The car crossed its next checkpoint if its track distance passed it
  // (allowing for the wrap at the line).
  const prev = car._lastDist;
  const now = car.trackDist;
  const crossed = (target) => {
    if (prev <= target && now >= target) return true;
    // Wrapped past the line since last step.
    if (prev > now && (target <= now || target >= prev)) return true;
    return false;
  };
  if (car._nextCheckpoint < CHECKPOINTS && crossed(checkpointDist)) {
    car._nextCheckpoint++;
  }
  // Start/finish line: distance wrapped from near the end to near the start.
  if (prev > lapLen * 0.85 && now < lapLen * 0.15) {
    if (car._nextCheckpoint >= CHECKPOINTS && !car.finished) {
      const lapMs = race.raceTime - (race.lastLapAt.get(car) || 0);
      race.lastLapAt.set(car, race.raceTime);
      const list = race.lapTimes.get(car) || [];
      list.push(lapMs);
      race.lapTimes.set(car, list);
      const best = race.bestLap.get(car);
      if (!best || lapMs < best) race.bestLap.set(car, lapMs);
      car.lap++;
      car._nextCheckpoint = 1;
      if (car.driver.isPlayer) {
        if (car.lap > TOTAL_LAPS) {
          finishCar(car, race);
        } else if (car.lap === TOTAL_LAPS) {
          showMessage(race, 'FINAL LAP', 2.5);
          race.audio.lap();
        } else {
          showMessage(race, `LAP ${car.lap} — ${formatTime(lapMs)}`, 2.2);
          race.audio.lap();
        }
      } else if (car.lap > TOTAL_LAPS) {
        finishCar(car, race);
      }
    } else {
      // Crossed the line without the checkpoints: no lap, but do not trap
      // the checkpoint counter — it keeps counting from where it is.
      car._nextCheckpoint = 1;
    }
  }
  car._lastDist = now;
  car.progress = (car.lap - 1) * lapLen + now;
}

function finishCar(car, race) {
  car.finished = true;
  car.finishTime = race.raceTime;
  car.lap = TOTAL_LAPS + 1;
  if (car.driver.isPlayer) {
    race.audio.finish();
    showMessage(race, 'FINISH!', 4);
    // The player's race is over: settle the standings now. Cars that
    // already finished keep their times; the rest are placed by progress.
    race.phase = 'finished';
    race.standings = [...race.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    return;
  }
  if (race.cars.every((c) => c.finished)) {
    race.phase = 'finished';
    race.standings = [...race.cars].sort((a, b) => a.finishTime - b.finishTime);
  }
}

// Boost pads: a glowing strip across the road at a fixed distance. Driving
// over one arms a 1.2 s burst of extra top speed.
function checkBoosts(car, race) {
  for (const pad of race.track.boosts) {
    if (Math.abs(car.trackDist - pad.at) < 26 && Math.abs(car.lateral) < race.track.halfWidth) {
      if (race.raceTime - pad.taken > 2) {
        pad.taken = race.raceTime;
        if (car.boostTimer <= 0) {
          car.boostTimer = 1.2;
          race.boostFlashes.push({ at: pad.at, t: 0.5 });
          if (car.driver.isPlayer) race.audio.boost();
        }
      }
    }
  }
}

export function stepRace(race, input, dt) {
  if (race.messageTimer > 0) race.messageTimer -= dt;

  if (race.phase === 'countdown') {
    race.countdown -= dt;
    const count = Math.ceil(race.countdown);
    if (count !== race.lastCount && count > 0) {
      race.lastCount = count;
      race.audio.count(false);
    }
    if (race.countdown <= 0) {
      race.phase = 'racing';
      race.audio.count(true);
      showMessage(race, 'GO!', 1.2);
    }
    return;
  }
  if (race.phase !== 'racing') return;

  race.raceTime += dt * 1000;
  const leader = race.positions[0];
  const leaderProgress = leader ? leader.progress : 0;

  for (const car of race.cars) {
    if (car.finished) {
      // A finished car coasts to a stop off the racing line.
      stepCar(car, { throttle: 0, brake: 0.4, steer: 0, handbrake: false }, race.track, dt);
      continue;
    }
    let ctrl;
    if (car.driver.isPlayer && !race.playerDone && !race.attract) {
      ctrl = input.drive();
    } else {
      ctrl = driveAI(car, race.track, car.position, leaderProgress, dt);
    }
    const prevSpeed = car.speed;
    stepCar(car, ctrl, race.track, dt);
    if (car.scrape && Math.abs(car.speed) > 120 && race.raceTime % 1 < dt * 2) {
      race.sparks.push({ x: car.x, y: car.y, t: 0.3 });
    }
    if (car.drifting) {
      race.skids.push({ x: car.x, y: car.y, angle: car.angle, t: 1.6 });
      if (Math.random() < 0.5) {
        race.smoke.push({ x: car.x, y: car.y, vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 30, r: 6 + Math.random() * 8, t: 0.9 });
      }
    }
    if (car.offTrack && Math.abs(car.speed) > 150 && Math.random() < 0.4) {
      race.smoke.push({ x: car.x, y: car.y, vx: (Math.random() - 0.5) * 20, vy: (Math.random() - 0.5) * 20, r: 8 + Math.random() * 10, t: 0.7 });
    }
    if (Math.abs(prevSpeed - car.speed) > 240) race.audio.bump();
    updateLap(car, race, dt);
    checkBoosts(car, race);
  }

  // Car-to-car contact.
  for (let i = 0; i < race.cars.length; i++) {
    for (let j = i + 1; j < race.cars.length; j++) {
      collideCars(race.cars[i], race.cars[j]);
    }
  }

  updatePositions(race);

  // Fade particles and skid marks.
  for (const list of [race.skids, race.smoke, race.sparks, race.boostFlashes]) {
    for (let i = list.length - 1; i >= 0; i--) {
      list[i].t -= dt;
      if (list[i].t <= 0) list.splice(i, 1);
    }
  }
  for (const s of race.smoke) {
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.r += 14 * dt;
  }
  if (race.skids.length > 400) race.skids.splice(0, race.skids.length - 400);
}
