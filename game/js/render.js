// render.js — everything the eye sees. One canvas for the world, one small
// canvas for the minimap. The camera follows the player's car with a
// look-ahead in the direction of travel, and the world is drawn in layers:
// ground, track, kerbs, start line, boost pads, skid marks, smoke, sparks,
// then the cars. The HUD itself is DOM (index.html), not canvas.

import { pointAt } from './tracks.js';

// Camera: follow the player, look a little way down the road.
export function cameraFor(race, viewW, viewH) {
  const player = race.cars.find((c) => c.driver.isPlayer);
  const zoom = 0.85;
  const look = 130;
  const cx = player.x + Math.cos(player.angle) * look;
  const cy = player.y + Math.sin(player.angle) * look;
  return { x: cx - viewW / 2 / zoom, y: cy - viewH / 2 / zoom, zoom };
}

function drawTrackShape(ctx, track, expand) {
  const pts = track.points;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

export function drawWorld(ctx, race, viewW, viewH) {
  const track = race.track;
  const cam = cameraFor(race, viewW, viewH);
  ctx.save();
  ctx.clearRect(0, 0, viewW, viewH);

  // Sky-tinted backdrop behind the world bounds.
  const grad = ctx.createLinearGradient(0, 0, 0, viewH);
  grad.addColorStop(0, track.sky[0]);
  grad.addColorStop(1, track.sky[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, viewW, viewH);

  ctx.translate(-cam.x * cam.zoom, -cam.y * cam.zoom);
  ctx.scale(cam.zoom, cam.zoom);

  // Ground: two-tone grass with a soft checker of mown patches. Fill the
  // whole visible world first so the camera never sees past the grass.
  ctx.fillStyle = track.ground;
  ctx.fillRect(cam.x - 200, cam.y - 200, viewW / cam.zoom + 400, viewH / cam.zoom + 400);
  ctx.fillRect(track.bounds.x, track.bounds.y, track.bounds.w, track.bounds.h);
  ctx.fillStyle = track.groundAlt;
  const patch = 260;
  for (let gx = Math.floor(track.bounds.x / patch); gx * patch < track.bounds.x + track.bounds.w; gx++) {
    for (let gy = Math.floor(track.bounds.y / patch); gy * patch < track.bounds.y + track.bounds.h; gy++) {
      if ((gx + gy) % 2 === 0) ctx.fillRect(gx * patch, gy * patch, patch, patch);
    }
  }

  // Rocks and trees, scattered clear of the road.
  for (const rock of track.rocks) {
    ctx.fillStyle = rock.shade > 0.5 ? '#8a8a86' : '#6f6f6b';
    ctx.beginPath();
    ctx.arc(rock.x, rock.y, rock.r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const tree of track.trees) {
    ctx.fillStyle = tree.shade > 0.5 ? '#2c5a26' : '#356b2d';
    ctx.beginPath();
    ctx.arc(tree.x, tree.y, tree.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.arc(tree.x - tree.r * 0.3, tree.y - tree.r * 0.3, tree.r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  // Asphalt: a wide stroke of the centreline, then a thinner inner stroke
  // for the worn racing line, then edge lines.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  drawTrackShape(ctx, track);
  ctx.strokeStyle = track.asphalt;
  ctx.lineWidth = track.width;
  ctx.stroke();
  drawTrackShape(ctx, track);
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = track.width * 0.55;
  ctx.stroke();

  // Kerbs: red/white dashes along both edges, drawn as short strokes
  // perpendicular to the centreline at sampled points.
  const pts = track.points;
  const step = 14;
  for (let i = 0; i < pts.length; i += step) {
    const p = pts[i];
    const nx = Math.cos(p.angle + Math.PI / 2);
    const ny = Math.sin(p.angle + Math.PI / 2);
    const on = Math.floor(i / step) % 2 === 0;
    ctx.strokeStyle = on ? track.kerbA : track.kerbB;
    ctx.lineWidth = 7;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(p.x + nx * side * (track.halfWidth - 4), p.y + ny * side * (track.halfWidth - 4));
      ctx.lineTo(p.x + nx * side * (track.halfWidth + 4), p.y + ny * side * (track.halfWidth + 4));
      ctx.stroke();
    }
  }

  // Centre dashed line.
  ctx.setLineDash([26, 34]);
  drawTrackShape(ctx, track);
  ctx.strokeStyle = 'rgba(245,240,230,0.55)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.setLineDash([]);

  // Start/finish line: a checkered band across the road at distance 0.
  drawStartLine(ctx, track);

  // Boost pads: glowing chevrons across the road.
  for (const pad of track.boosts) {
    drawBoostPad(ctx, track, pad);
  }

  // Skid marks, smoke and sparks.
  ctx.fillStyle = 'rgba(20,20,24,0.5)';
  for (const skid of race.skids) {
    ctx.save();
    ctx.translate(skid.x, skid.y);
    ctx.rotate(skid.angle);
    ctx.globalAlpha = Math.min(1, skid.t);
    ctx.fillRect(-14, -9, 28, 4);
    ctx.fillRect(-14, 5, 28, 4);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  for (const s of race.smoke) {
    ctx.fillStyle = `rgba(230,230,230,${0.35 * Math.min(1, s.t)})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const sp of race.sparks) {
    ctx.fillStyle = `rgba(255,200,80,${Math.min(1, sp.t * 3)})`;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cars, slowest first so the leader draws on top.
  const ordered = [...race.cars].sort((a, b) => a.progress - b.progress);
  for (const car of ordered) drawCar(ctx, car);

  ctx.restore();
}

function drawStartLine(ctx, track) {
  const p = pointAt(track, 0);
  const nx = Math.cos(p.angle + Math.PI / 2);
  const ny = Math.sin(p.angle + Math.PI / 2);
  const half = track.halfWidth;
  const rows = 2;
  const cols = 8;
  const cellW = (half * 2) / cols;
  const cellH = 12;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const along = -cellH + r * cellH;
      const across = -half + c * cellW;
      const x = p.x + Math.cos(p.angle) * along + nx * across;
      const y = p.y + Math.sin(p.angle) * along + ny * across;
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f5f0e6' : '#1a1a1e';
      ctx.save();
      ctx.translate(x + cellW / 2, y + cellH / 2);
      ctx.rotate(p.angle);
      ctx.fillRect(-cellW / 2, -cellH / 2, cellW, cellH);
      ctx.restore();
    }
  }
}

function drawBoostPad(ctx, track, pad) {
  const p = pointAt(track, pad.at);
  const flash = pad.taken > 0 && performance.now() / 1000 - pad.taken < 0.4;
  const nx = Math.cos(p.angle + Math.PI / 2);
  const ny = Math.sin(p.angle + Math.PI / 2);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.angle);
  ctx.fillStyle = flash ? 'rgba(120,255,200,0.95)' : 'rgba(64,224,168,0.55)';
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(-14 + i * 0, -34);
    ctx.lineTo(2, -22);
    ctx.lineTo(-14, -10);
    ctx.lineTo(-14, -18);
    ctx.lineTo(-26, -22);
    ctx.closePath();
    ctx.fill();
    ctx.save();
    ctx.translate(0, 34);
    ctx.scale(1, -1);
    ctx.beginPath();
    ctx.moveTo(-14, -34);
    ctx.lineTo(2, -22);
    ctx.lineTo(-14, -10);
    ctx.lineTo(-14, -18);
    ctx.lineTo(-26, -22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// One car: a rounded body with a nose, cockpit, spoiler, number roundel and
// a name tag. The player's car gets a bright outline so it is findable.
export function drawCar(ctx, car) {
  const d = car.driver;
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(2, 3, 20, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  // Body.
  ctx.fillStyle = d.color;
  roundRect(ctx, -18, -10, 36, 20, 6);
  ctx.fill();
  // Nose stripe.
  ctx.fillStyle = d.dark;
  ctx.fillRect(10, -10, 8, 20);
  // Cockpit.
  ctx.fillStyle = '#20242e';
  roundRect(ctx, -6, -7, 12, 14, 5);
  ctx.fill();
  ctx.fillStyle = 'rgba(180,220,255,0.7)';
  roundRect(ctx, -4, -5, 6, 10, 3);
  ctx.fill();
  // Spoiler.
  ctx.fillStyle = d.dark;
  ctx.fillRect(-20, -13, 4, 26);
  // Headlights.
  ctx.fillStyle = '#fff8c0';
  ctx.fillRect(17, -8, 2, 4);
  ctx.fillRect(17, 4, 2, 4);
  // Number roundel on the roof.
  ctx.fillStyle = '#f5f0e6';
  ctx.beginPath();
  ctx.arc(-1, 0, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1a1a1e';
  ctx.font = 'bold 8px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(d.number), -1, 0.5);
  ctx.restore();

  // Name tag above the car, upright in world space.
  ctx.save();
  ctx.translate(car.x, car.y - 26);
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = d.isPlayer ? 'YOU' : d.short;
  const w = ctx.measureText(label).width + 12;
  ctx.fillStyle = d.isPlayer ? 'rgba(245,166,35,0.95)' : 'rgba(20,20,26,0.75)';
  roundRect(ctx, -w / 2, -9, w, 18, 9);
  ctx.fill();
  ctx.fillStyle = d.isPlayer ? '#1a1a1e' : '#f5f0e6';
  ctx.fillText(label, 0, 0.5);
  ctx.restore();

  // Boost glow while the pad is active.
  if (car.boostTimer > 0) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    ctx.strokeStyle = 'rgba(120,255,200,0.8)';
    ctx.lineWidth = 3;
    roundRect(ctx, -20, -13, 40, 26, 8);
    ctx.stroke();
    ctx.restore();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Minimap: the whole circuit, dots for the cars, player ringed.
export function drawMinimap(ctx, race, w, h) {
  const track = race.track;
  const b = track.bounds;
  const scale = Math.min(w / b.w, h / b.h) * 0.94;
  const ox = (w - b.w * scale) / 2;
  const oy = (h - b.h * scale) / 2;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  ctx.translate(-b.x, -b.y);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  track.points.forEach((p, i) => {
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.strokeStyle = 'rgba(245,240,230,0.85)';
  ctx.lineWidth = track.width * 0.9;
  ctx.stroke();
  ctx.beginPath();
  track.points.forEach((p, i) => {
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.strokeStyle = '#3a3a42';
  ctx.lineWidth = track.width * 0.7;
  ctx.stroke();
  for (const car of race.cars) {
    ctx.fillStyle = car.driver.color;
    ctx.beginPath();
    ctx.arc(car.x, car.y, car.driver.isPlayer ? 26 : 18, 0, Math.PI * 2);
    ctx.fill();
    if (car.driver.isPlayer) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 8;
      ctx.stroke();
    }
  }
  ctx.restore();
}
