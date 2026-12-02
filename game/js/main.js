// main.js — the game itself: boot, the menu / race / results state machine,
// the HUD, and the frame loop. Everything else is a module this file wires
// together. The race is 3 laps against four AI rivals on one of two circuits.

import { TRACK_DEFS } from './tracks.js';
import { makeRace, stepRace, formatTime, ordinal, TOTAL_LAPS, CHECKPOINTS } from './race.js';
import { drawWorld, drawMinimap } from './render.js';
import { makeAudio } from './audio.js';
import { makeInput } from './input.js';
import { steerToward } from './ai.js';
import { pointAt } from './tracks.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const mapCanvas = document.getElementById('minimap');
const mapCtx = mapCanvas.getContext('2d');

const audio = makeAudio();
const input = makeInput();
input.attach();

const hud = {
  lap: document.getElementById('hud-lap'),
  pos: document.getElementById('hud-pos'),
  speed: document.getElementById('hud-speed'),
  time: document.getElementById('hud-time'),
  best: document.getElementById('hud-best'),
  banner: document.getElementById('banner'),
  sub: document.getElementById('banner-sub'),
  menu: document.getElementById('menu'),
  results: document.getElementById('results'),
  trackName: document.getElementById('track-name'),
  trackBlurb: document.getElementById('track-blurb'),
  resultsBody: document.getElementById('results-body'),
  mute: document.getElementById('mute-btn'),
};

let trackIndex = 0;
let race = null;
let screen = 'menu'; // menu | racing | paused | results
let lastTime = 0;
let playerCar = null;

// Build the menu's two track cards from the definitions.
function buildMenu() {
  const list = document.getElementById('track-list');
  list.innerHTML = '';
  TRACK_DEFS.forEach((def, i) => {
    const card = document.createElement('button');
    card.className = 'track-card' + (i === trackIndex ? ' selected' : '');
    card.innerHTML = `<strong>${def.name}</strong><span>${def.blurb}</span>`;
    card.addEventListener('click', () => {
      trackIndex = i;
      audio.click();
      hud.trackName.textContent = def.name;
      hud.trackBlurb.textContent = def.blurb;
      buildMenu();
    });
    list.appendChild(card);
  });
}

function startRace() {
  race = makeRace(TRACK_DEFS[trackIndex], audio);
  playerCar = race.cars.find((c) => c.driver.isPlayer);
  screen = 'racing';
  hud.menu.classList.add('hidden');
  hud.results.classList.add('hidden');
  hud.trackName.textContent = TRACK_DEFS[trackIndex].name;
  audio.unlock();
}

function showResults() {
  screen = 'results';
  // The FINISH! banner would sit on top of the table: clear it.
  hud.banner.className = '';
  hud.sub.textContent = '';
  race.messageTimer = 0;
  const rows = race.standings
    .map((car, i) => {
      const laps = race.lapTimes.get(car) || [];
      const best = race.bestLap.get(car);
      const me = car.driver.isPlayer ? ' class="me"' : '';
      const time = car.finished ? formatTime(car.finishTime) : '—';
      const lapsDone = car.finished ? TOTAL_LAPS : Math.max(0, car.lap - 1);
      return `<tr${me}><td>${i + 1}</td><td><span class="dot" style="background:${car.driver.color}"></span>${car.driver.name} <b>#${car.driver.number}</b></td><td>${time}</td><td>${formatTime(best)}</td><td>${lapsDone}</td></tr>`;
    })
    .join('');
  hud.resultsBody.innerHTML = rows;
  hud.results.classList.remove('hidden');
}

function updateHud() {
  if (!race || !playerCar) return;
  const lapShown = Math.min(playerCar.lap, TOTAL_LAPS);
  hud.lap.textContent = `LAP ${lapShown}/${TOTAL_LAPS}`;
  hud.pos.textContent = ordinal(playerCar.position || 5);
  const kmh = Math.round(Math.abs(playerCar.speed) * 0.32);
  hud.speed.textContent = `${kmh}`;
  hud.time.textContent = formatTime(race.raceTime);
  const best = race.bestLap.get(playerCar);
  hud.best.textContent = best ? `BEST ${formatTime(best)}` : 'BEST --:--.---';
  if (race.phase === 'countdown') {
    const count = Math.ceil(race.countdown);
    hud.banner.textContent = count > 0 ? String(count) : 'GO!';
    hud.banner.className = 'show lights';
    hud.sub.textContent = 'Hold ↑ to launch';
  } else if (race.messageTimer > 0) {
    hud.banner.textContent = race.message;
    hud.banner.className = 'show';
    hud.sub.textContent = '';
  } else {
    hud.banner.className = '';
    hud.sub.textContent = '';
  }
  // Speed bar under the number.
  document.getElementById('speed-fill').style.width = `${Math.min(100, Math.abs(playerCar.speed) / 640 * 100)}%`;
}

function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - lastTime) / 1000 || 0.016);
  lastTime = t;

  if (input.wasPressed('KeyM')) {
    audio.setMuted(!audio.isMuted());
    hud.mute.textContent = audio.isMuted() ? '🔇 Sound off' : '🔊 Sound on';
  }
  if (input.wasPressed('Enter') && screen === 'menu') startRace();
  if (input.wasPressed('KeyR') && (screen === 'racing' || screen === 'results' || screen === 'paused')) startRace();
  if (input.wasPressed('Escape') || input.wasPressed('KeyP')) {
    if (screen === 'racing') {
      screen = 'paused';
      hud.banner.textContent = 'PAUSED';
      hud.banner.className = 'show';
      hud.sub.textContent = 'Esc to resume · R to restart';
    } else if (screen === 'paused') {
      screen = 'racing';
      hud.banner.className = '';
      hud.sub.textContent = '';
    }
  }
  if (input.wasPressed('ArrowLeft') && screen === 'menu') {
    trackIndex = (trackIndex + TRACK_DEFS.length - 1) % TRACK_DEFS.length;
    buildMenu();
  }
  if (input.wasPressed('ArrowRight') && screen === 'menu') {
    trackIndex = (trackIndex + 1) % TRACK_DEFS.length;
    buildMenu();
  }

  if (screen === 'racing' && race) {
    stepRace(race, input, dt);
    if (race.phase === 'finished' && screen === 'racing') showResults();
    const player = playerCar;
    audio.update(player.speed, player.driver.topSpeed, player.drifting, player.offTrack);
  } else if (screen === 'menu') {
    // Behind the menu, run an attract race: the AI drives all five cars.
    if (!race) {
      race = makeRace(TRACK_DEFS[trackIndex], audio);
      race.phase = 'racing';
      race.countdown = 0;
      race.attract = true;
    }
    stepRace(race, input, dt);
    if (race.phase === 'finished') race = null;
  } else {
    audio.update(0, 640, false, false);
  }

  if (race) {
    drawWorld(ctx, race, canvas.width, canvas.height);
    drawMinimap(mapCtx, race, mapCanvas.width, mapCanvas.height);
    updateHud();
  }
  input.endFrame();
}

// Menu buttons.
document.getElementById('start-btn').addEventListener('click', () => {
  audio.unlock();
  audio.click();
  startRace();
});
document.getElementById('again-btn').addEventListener('click', () => {
  audio.click();
  startRace();
});
document.getElementById('menu-btn').addEventListener('click', () => {
  audio.click();
  race = null;
  screen = 'menu';
  hud.results.classList.add('hidden');
  hud.menu.classList.remove('hidden');
  buildMenu();
});
hud.mute.addEventListener('click', () => {
  audio.unlock();
  audio.setMuted(!audio.isMuted());
  hud.mute.textContent = audio.isMuted() ? '🔇 Sound off' : '🔊 Sound on';
});

buildMenu();
hud.trackName.textContent = TRACK_DEFS[0].name;
hud.trackBlurb.textContent = TRACK_DEFS[0].blurb;

// Size the canvas to the window (CSS pixels, capped at device pixel ratio 1.5
// for speed) and keep it sized on resize.
function fitCanvas() {
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

// Playtest handle: the screenshot script reads race state through this and
// steers the player's car with the same logic the AI uses. It is also how a
// curious player can watch the autopilot drive.
window.__ridge = {
  state() {
    if (!race) return { screen, race: null };
    return {
      screen,
      phase: race.phase,
      raceTime: race.raceTime,
      countdown: race.countdown,
      banner: race.messageTimer > 0,
      player: {
        lap: playerCar ? playerCar.lap : 0,
        position: playerCar ? playerCar.position : 0,
        speed: playerCar ? playerCar.speed : 0,
        x: playerCar ? playerCar.x : 0,
        y: playerCar ? playerCar.y : 0,
        angle: playerCar ? playerCar.angle : 0,
        trackDist: playerCar ? playerCar.trackDist : 0,
        finished: playerCar ? playerCar.finished : false,
      },
      cars: race.cars.map((c) => ({ name: c.driver.name, lap: c.lap, progress: Math.round(c.progress), finished: c.finished, x: Math.round(c.x), y: Math.round(c.y) })),
    };
  },
  // Which way the AI would steer the player's car right now: 'left' |
  // 'right' | 'none'. The screenshot driver uses this to keep the car on
  // the road while it holds the throttle.
  autosteer() {
    if (!race || !playerCar) return 'none';
    const look = 90 + Math.abs(playerCar.speed) * 0.55;
    const ahead = pointAt(race.track, playerCar.trackDist + look);
    const s = steerToward(playerCar, ahead.x, ahead.y);
    if (s < -0.12) return 'left';
    if (s > 0.12) return 'right';
    return 'none';
  },
  start() {
    startRace();
  },
  finishNow() {
    // Teleport the player's car just before the line on its final lap, with
    // every checkpoint already passed, so it crosses and finishes within a
    // second. Used by the screenshot driver for the results screen.
    if (!race || !playerCar) return;
    const spot = pointAt(race.track, race.track.length * 0.985);
    playerCar.x = spot.x;
    playerCar.y = spot.y;
    playerCar.angle = spot.angle;
    playerCar.speed = 420;
    playerCar.lap = TOTAL_LAPS;
    playerCar._nextCheckpoint = CHECKPOINTS;
    playerCar._lastDist = race.track.length * 0.9;
    // Give the final lap a plausible time so the results table reads true.
    race.lastLapAt.set(playerCar, race.raceTime - 11000);
  },
};

requestAnimationFrame(frame);
