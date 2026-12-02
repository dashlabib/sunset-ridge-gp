// ai.js — the four rival drivers of Sunset Ridge Grand Prix.
// Each one chases a point ahead on the racing line, brakes for corners it
// cannot take flat, and runs its own lane offset so the field spreads out.
// The same steering is used for the player's autopilot in playtests.

import { arcDelta } from './physics.js';
import { angleDiff } from './tracks.js';

// How far ahead (px) the driver aims, and how fast a corner of a given
// curvature can be taken: v = sqrt(lateral grip / |curvature|).
export function aiControl(car, track, race) {
  const d = car.driver;
  const near = track.nearest(car.x, car.y);
  const prog = race ? race.progressOf(car) : near.s;

  // Look ahead, further when fast — but in a tight corner aim close, or the
  // target swings around the bend faster than the car can turn to meet it.
  const worstAhead = (() => {
    let worst = 0;
    for (let k = 0; k <= 8; k++) worst = Math.max(worst, Math.abs(track.curvatureAt(prog + 60 + k * 70)));
    return worst;
  })();
  const look = worstAhead > 0.004
    ? Math.min(170, d.look + Math.abs(car.speed) * 0.2)
    : d.look + Math.abs(car.speed) * 0.35;
  const target = track.pointAt(prog + look);
  // Racing line: hug the inside of the corner ahead, drift wide elsewhere.
  // A car pinned against the outside wall aims back at the centreline first.
  const aheadCurv = track.curvatureAt(prog + look * 0.9);
  let lane = d.lane - Math.sign(aheadCurv) * Math.min(42, Math.abs(aheadCurv) * 26000);
  if (Math.abs(near.d) > 50) lane = -near.d * 0.6;
  const tx = target.x + -Math.sin(target.angle) * lane;
  const ty = target.y + Math.cos(target.angle) * lane;
  const want = Math.atan2(ty - car.y, tx - car.x);
  const err = angleDiff(want, car.angle);
  const steer = Math.max(-1, Math.min(1, err * 2.4));

  // Corner speed: scan the curvature a little way ahead and take the worst.
  // A car can hold v where v^2 * |curvature| stays inside its lateral grip
  // budget (~560 px/s^2) — and where its steering rate can trace the arc:
  // v <= steerRate / |curvature|. The tighter of the two binds.
  let worst = worstAhead;
  let cornerSpeed = 620;
  if (worst > 0.0004) {
    cornerSpeed = Math.min(Math.sqrt(560 / worst), (d.steer * 0.9) / worst);
  }
  cornerSpeed = Math.max(170, Math.min(d.top, cornerSpeed));
  // A sloppy braker (Vex) arrives too hot and scrubs speed in the corner.
  cornerSpeed *= 0.72 + d.braking * 0.28;

  // Rubber-banding: the pack stays a race, never a procession. A car well
  // behind the player gets a little extra top speed, one well ahead loses a
  // little. Capped small so it never feels like cheating.
  let top = d.top;
  if (race) {
    const gap = race.gapToPlayer(car); // px behind the player: + = behind
    top = d.top * (1 + Math.max(-0.06, Math.min(0.09, gap * 0.00012)));
  }

  const speed = Math.abs(car.speed);
  let throttle = 1;
  if (speed > cornerSpeed * 1.04) throttle = -0.9; // brake
  else if (speed > top) throttle = 0.15; // lift at the cap
  // If badly off-line (spun into the infield), creep back to the track.
  if (Math.abs(near.d) > track.halfWidth + 40 && speed < 90) throttle = 0.6;

  return { throttle, steer, drift: false, top };
}

// Steering-only helper for the playtest autopilot: which way should the
// human player's wheel turn right now?
export function steerHint(car, track, race) {
  const ctl = aiControl(car, track, race);
  if (ctl.steer > 0.18) return 'right';
  if (ctl.steer < -0.18) return 'left';
  return 'none';
}

// Exposed for race.js: distance along the lap a car has covered, used for
// ordering the field. Kept here so ai.js and race.js agree on the number.
export { arcDelta };
