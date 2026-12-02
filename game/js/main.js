// main.js — boot, state machine and HUD for Sunset Ridge Grand Prix.
// Screens: menu (an AI race runs behind it as an attract mode), countdown,
// racing, paused, results. The fixed-step loop runs the physics at 60 Hz;
// rendering follows the player with a soft camera.

import { TRACK_DEFS, buildTrack } from './tracks.js';
import { DRIVERS, makeCar, stepCar, collide } from './physics.js';
import { aiControl, steerHint } from './ai.js';
import { createRace, updateRace, forceFinish, fmtTime, LAPS } from './race.js';
import { makeRenderer } from './render.js';
import { makeAudio } from './audio.js';
import { makeInput } from './input.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const renderer = makeRenderer(canvas);
const audio = makeAudio();
const input = makeInput();
input.attach();

function fitCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
fitCanvas();
window.addEventListener('resize', fitCanvas);

const game = {
  screen: 'menu', // menu | countdown | racing | paused | results
  trackDef: TRACK_DEFS[0],
  track: buildTrack(TRACK_DEFS[0]),
  race: null,
  cars: [],
  player: null,
  now: 0,
  cam: { x: 1300, y: 900 },
  pausedFrom: null,
  lastCount: 4,
  boostWas: false,
  skidTimer: 0,
  sparkTimer: 0,
  attractLeader: null,
};

function buildCars() {
  // Rivals on the front rows, the player at the back of the grid.
  const order = [DRIVERS[1], DRIVERS[2], DRIVERS[3], DRIVERS[4], DRIVERS[0]];
  game.cars = order.map((d, i) => makeCar(d, game.track, i, order.length));
  game.player = game.cars.find((c) => c.driver.isPlayer);
  game.race = createRace(game.track, game.cars);
}

function selectTrack(index) {
  game.trackDef = TRACK_DEFS[index];
  game.track = buildTrack(game.trackDef);
  buildCars();
  game.race.phase = 'attract';
  $('track-name').textContent = game.trackDef.name;
  document.querySelectorAll('.track-card').forEach((el, i) => {
    el.classList.toggle('selected', i === index);
  });
  game.cam.x = game.track.samples[0].x;
  game.cam.y = game.track.samples[0].y;
}

function startRace() {
  audio.ensure();
  buildCars();
  game.race.phase = 'countdown';
  game.race.countdown = 3.6;
  game.race.countShown = 4;
  game.lastCount = 4;
  game.screen = 'countdown';
  showOnly('hud');
  $('countdown').textContent = '3';
  $('countdown').classList.remove('hidden');
}

function showOnly(name) {
  // Overlays are mutually exclusive; the HUD rides along with race screens
  // and the countdown light is managed separately by the race itself.
  for (const id of ['menu', 'results', 'pause', 'hud', 'countdown']) {
    const el = $(id);
    if (el) el.classList.add('hidden');
  }
  if (name === 'menu') $('menu').classList.remove('hidden');
  if (name === 'hud') $('hud').classList.remove('hidden');
  if (name === 'pause') { $('pause').classList.remove('hidden'); $('hud').classList.remove('hidden'); }
  if (name === 'results') { $('results').classList.remove('hidden'); $('hud').classList.remove('hidden'); }
}

function showResults() {
  game.screen = 'results';
  showOnly('results');
  const body = $('results-body');
  body.innerHTML = '';
  for (const r of game.race.results) {
    const tr = document.createElement('tr');
    if (r.name === 'Comet') tr.className = 'you';
    const timeCell = r.finished ? fmtTime(r.time) : `${r.laps}/${LAPS} laps`;
    tr.innerHTML = `<td>${r.pos}</td><td><span class="dot" style="background:${r.color}"></span> #${r.num} ${r.name}</td><td>${timeCell}</td><td>${r.bestLap ? fmtTime(r.bestLap) : '—'}</td><td>${r.gap}</td>`;
    body.appendChild(tr);
  }
  $('results-title').textContent = game.race.results[0].name === 'Comet'
    ? '🏆 You win the Grand Prix!'
    : `${game.race.results[0].name} takes the win`;
  audio.fanfare();
}

// --- per-frame simulation --------------------------------------------------
function stepAttract(dt) {
  // Menu backdrop: every car, player included, drives itself.
  for (const car of game.cars) {
    const ctl = aiControl(car, game.track, game.race);
    stepCar(car, ctl, dt, game.track);
    trackProgress(car, dt);
  }
  for (let i = 0; i < game.cars.length; i++) {
    for (let j = i + 1; j < game.cars.length; j++) collide(game.cars[i], game.cars[j]);
  }
  game.attractLeader = [...game.cars].sort((a, b) => b.prog - a.prog)[0];
}

// Progress counter for the attract race (laps do not matter there, the cars
// just need to keep circulating and stay ordered).
function trackProgress(car, dt) {
  const near = game.track.nearest(car.x, car.y);
  let ds = near.s - car.prevS;
  const L = game.track.length;
  if (ds > L / 2) ds -= L;
  if (ds < -L / 2) ds += L;
  const maxStep = Math.abs(car.speed) * dt * 1.6 + 40;
  if (Math.abs(ds) > maxStep) ds = 0;
  car.prog += Math.max(ds, -20);
  car.prevS = near.s;
}

function stepRace(dt) {
  const race = game.race;
  const wasCountdown = race.phase === 'countdown';
  updateRace(race, dt);
  // Once the results are in, the scene freezes behind the table: the AI
  // steers by each car's (now frozen) progress, so stepping on would send
  // every car chasing a point it already passed and into the walls.
  if (race.phase === 'done') return;
  if (race.phase === 'countdown') return;
  if (wasCountdown && race.phase === 'racing') {
    audio.countBeep(true);
    $('countdown').classList.add('hidden');
  }

  // Player input, or nothing until the lights go out.
  const drive = race.phase === 'racing' ? input.drive() : { throttle: 0, steer: 0, drift: false };
  stepCar(game.player, drive, dt, game.track);
  for (const car of game.cars) {
    if (car === game.player) continue;
    const ctl = aiControl(car, game.track, race);
    // Rubber-banding lives in aiControl via gapToPlayer; apply its top cap.
    const savedTop = car.top;
    car.top = ctl.top;
    stepCar(car, ctl, dt, game.track);
    car.top = savedTop;
  }
  for (let i = 0; i < game.cars.length; i++) {
    for (let j = i + 1; j < game.cars.length; j++) collide(game.cars[i], game.cars[j]);
  }

  // Effects: skids, smoke, sparks, sounds.
  const p = game.player;
  if (p.drift) {
    game.skidTimer -= dt;
    if (game.skidTimer <= 0) {
      game.skidTimer = 0.035;
      const bx = p.x - Math.cos(p.angle) * 12, by = p.y - Math.sin(p.angle) * 12;
      renderer.addSkid(bx, by, p.angle);
      renderer.addSmoke(bx + (Math.random() - 0.5) * 10, by + (Math.random() - 0.5) * 10);
    }
  }
  audio.skid(p.drift && race.phase === 'racing');
  audio.engine(Math.min(1, Math.abs(p.speed) / p.top), race.phase === 'racing');
  if (p.boosting && !game.boostWas) audio.boost();
  game.boostWas = p.boosting;
  if (p.scraping) {
    game.sparkTimer -= dt;
    if (game.sparkTimer <= 0) {
      game.sparkTimer = 0.05;
      renderer.addSparks(p.x, p.y, p.angle + Math.PI / 2);
      renderer.state.shake = Math.max(renderer.state.shake, 4);
    }
  }
  if (race.phase === 'done' && game.screen !== 'results') showResults();
}

// --- HUD -------------------------------------------------------------------
function updateHud() {
  const race = game.race;
  const p = game.player;
  $('hud-lap').textContent = `LAP ${Math.min(p.lap, LAPS)}/${LAPS}`;
  $('hud-pos').textContent = `${ordinal(p.position)} / 5`;
  const kmh = Math.round(Math.abs(p.speed) * 0.32);
  $('hud-speed').textContent = `${kmh}`;
  $('hud-speedbar').style.width = `${Math.min(100, Math.abs(p.speed) / p.top * 100)}%`;
  $('hud-time').textContent = fmtTime(race.time);
  $('hud-best').textContent = p.bestLap ? fmtTime(p.bestLap) : '--:--.---';
  const banner = race.bannerTimer > 0 ? race.banner : '';
  $('banner').textContent = banner;
  $('banner').classList.toggle('hidden', !banner);
  if (race.phase === 'countdown') {
    const n = Math.ceil(race.countdown);
    $('countdown').textContent = n > 0 ? String(n) : 'GO!';
    if (n !== game.lastCount) {
      game.lastCount = n;
      if (n > 0) audio.countBeep(false);
    }
  }
  renderer.drawMinimap(game);
}

function ordinal(n) {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}

// --- main loop ---------------------------------------------------------------
let last = performance.now();
let acc = 0;
function frame(now) {
  const dtMs = Math.min(100, now - last);
  last = now;
  game.now += dtMs / 1000;
  acc += dtMs / 1000;
  const STEP = 1 / 60;

  // Global keys.
  if (input.wasPressed('m') || input.wasPressed('M')) {
    const muted = audio.toggleMute();
    $('mute-label').textContent = muted ? '🔇 Sound off (M)' : '🔊 Sound on (M)';
  }
  if (game.screen === 'menu' && (input.wasPressed('Enter'))) startRace();
  if ((game.screen === 'racing' || game.screen === 'countdown') && (input.wasPressed('Escape') || input.wasPressed('p') || input.wasPressed('P'))) {
    game.pausedFrom = game.screen;
    game.screen = 'paused';
    showOnly('pause');
  } else if (game.screen === 'paused' && (input.wasPressed('Escape') || input.wasPressed('p') || input.wasPressed('P'))) {
    game.screen = game.pausedFrom || 'racing';
    showOnly('hud');
    if (game.screen === 'countdown') $('countdown').classList.remove('hidden');
  }
  if ((game.screen === 'racing' || game.screen === 'countdown' || game.screen === 'results') && (input.wasPressed('r') || input.wasPressed('R'))) {
    startRace();
  }
  if (game.screen === 'results' && input.wasPressed('Enter')) {
    $('menu').classList.remove('hidden');
    game.screen = 'menu';
    selectTrack(TRACK_DEFS.indexOf(game.trackDef));
    showOnly('menu');
  }

  if (game.screen !== 'paused') {
    let steps = 0;
    while (acc >= STEP && steps < 5) {
      if (game.screen === 'menu') stepAttract(STEP);
      else if (game.screen === 'countdown' || game.screen === 'racing' || game.screen === 'results') stepRace(STEP);
      renderer.tick(STEP);
      acc -= STEP;
      steps++;
    }
    if (steps === 5) acc = 0;
  }

  // Camera: tight on the player in a race, lazy on the leader in the menu.
  // Clamped to the world so the view never slides off the painted ground.
  const focus = game.screen === 'menu' ? (game.attractLeader || game.player) : game.player;
  const tx = focus.x, ty = focus.y;
  const k = game.screen === 'menu' ? 0.02 : 0.12;
  game.cam.x += (tx - game.cam.x) * k;
  game.cam.y += (ty - game.cam.y) * k;
  const vw = canvas.width, vh = canvas.height;
  const world = game.track.world;
  game.cam.x = Math.max(vw / 2, Math.min(world.w - vw / 2, game.cam.x));
  game.cam.y = Math.max(vh / 2, Math.min(world.h - vh / 2, game.cam.y));

  if (game.screen !== 'menu') updateHud();
  renderer.draw(game, game.cam);
  input.endFrame();
  requestAnimationFrame(frame);
}

// --- menu wiring ---------------------------------------------------------------
document.querySelectorAll('.track-card').forEach((el) => {
  el.addEventListener('click', () => {
    audio.ensure();
    selectTrack(Number(el.dataset.index));
  });
});
$('start-btn').addEventListener('click', () => startRace());
$('again-btn').addEventListener('click', () => startRace());
$('menu-btn').addEventListener('click', () => {
  game.screen = 'menu';
  selectTrack(TRACK_DEFS.indexOf(game.trackDef));
  showOnly('menu');
});
$('resume-btn').addEventListener('click', () => {
  game.screen = game.pausedFrom || 'racing';
  showOnly('hud');
});
$('restart-btn').addEventListener('click', () => startRace());

// --- boot ----------------------------------------------------------------------
selectTrack(0);
game.screen = 'menu';
showOnly('menu');
requestAnimationFrame(frame);

// --- playtest handle -------------------------------------------------------------
// The drivers in the work dir (shots / probe / track2) steer and inspect the
// game through this object. It is a debugging aid, not part of the game.
window.__ridge = {
  state() {
    const race = game.race;
    return {
      screen: game.screen,
      banner: race.bannerTimer > 0 ? race.banner : '',
      raceTime: race.time,
      player: {
        name: game.player.name, x: game.player.x, y: game.player.y,
        speed: game.player.speed, lap: game.player.lap,
        position: game.player.position, progress: game.player.prog,
      },
      cars: game.cars.map((c) => {
        const near = game.track.nearest(c.x, c.y);
        return {
          name: c.name, x: c.x, y: c.y, speed: c.speed,
          lap: c.lap, progress: c.prog, cp: c.cp, d: near.d, scraping: c.scraping,
          offTrack: c.offTrack,
        };
      }),
    };
  },
  start() { if (game.screen === 'menu') startRace(); },
  autosteer() { return steerHint(game.player, game.track, game.race); },
  finishNow() { forceFinish(game.race); if (game.screen !== 'results') showResults(); },
  setTrack(i) { selectTrack(i); },
};
