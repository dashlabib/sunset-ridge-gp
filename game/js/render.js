// render.js — everything the player sees, drawn on one canvas.
// The ground (grass, asphalt, kerbs, start line, trees, tyre stacks) is
// painted once per track onto an offscreen canvas; each frame we blit the
// visible slice, then draw skid marks, boost pads, cars, particles and the
// minimap on top. No images, no fonts from the network — all art is code.

export function makeRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const state = {
    canvas, ctx,
    bg: null, bgTrack: null,
    skids: [], // {x, y, angle, life}
    smoke: [], // {x, y, r, life}
    sparks: [], // {x, y, vx, vy, life}
    shake: 0,
  };

  function buildBackground(track) {
    const { w, h } = track.world;
    const bg = document.createElement('canvas');
    bg.width = w; bg.height = h;
    const g = bg.getContext('2d');

    // Meadow base with a warm sunset wash towards the top of the world.
    const wash = g.createLinearGradient(0, 0, 0, h);
    wash.addColorStop(0, '#4a6b2f');
    wash.addColorStop(0.55, '#3d5c2a');
    wash.addColorStop(1, '#33512a');
    g.fillStyle = wash;
    g.fillRect(0, 0, w, h);
    // Grass speckle.
    for (let i = 0; i < 2600; i++) {
      const x = (i * 7919) % w, y = (i * 104729) % h;
      g.fillStyle = (i % 3 === 0) ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
      g.fillRect(x, y, 3, 3);
    }
    // Sunset glow patches in the infield, low and warm.
    for (const [cx, cy, r, col] of [
      [w * 0.5, h * 0.45, 520, 'rgba(245,166,35,0.10)'],
      [w * 0.28, h * 0.62, 380, 'rgba(229,72,77,0.07)'],
      [w * 0.72, h * 0.3, 420, 'rgba(199,125,255,0.06)'],
    ]) {
      const rg = g.createRadialGradient(cx, cy, 10, cx, cy, r);
      rg.addColorStop(0, col);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);
    }

    // Asphalt: one wide stroke along the spline.
    const path = new Path2D();
    const s0 = track.samples[0];
    path.moveTo(s0.x, s0.y);
    for (let i = 1; i < track.samples.length; i++) path.lineTo(track.samples[i].x, track.samples[i].y);
    path.closePath();
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.strokeStyle = '#33333a';
    g.lineWidth = track.halfWidth * 2;
    g.stroke(path);
    // Centre dashes.
    g.strokeStyle = 'rgba(240,240,220,0.5)';
    g.lineWidth = 4;
    g.setLineDash([26, 34]);
    g.stroke(path);
    g.setLineDash([]);
    // Edge lines.
    g.strokeStyle = 'rgba(245,245,245,0.75)';
    g.lineWidth = 3;
    for (const side of [-1, 1]) {
      const edge = new Path2D();
      track.samples.forEach((p, i) => {
        const nx = -Math.sin(p.angle), ny = Math.cos(p.angle);
        const x = p.x + nx * track.halfWidth * side * 0.96;
        const y = p.y + ny * track.halfWidth * side * 0.96;
        if (i === 0) edge.moveTo(x, y); else edge.lineTo(x, y);
      });
      edge.closePath();
      g.stroke(edge);
    }
    // Kerbs: red/white blocks hugging both edges, every ~90 px.
    for (let i = 0; i < track.samples.length; i += 15) {
      const p = track.samples[i];
      const nx = -Math.sin(p.angle), ny = Math.cos(p.angle);
      for (const side of [-1, 1]) {
        const ox = p.x + nx * track.halfWidth * side;
        const oy = p.y + ny * track.halfWidth * side;
        g.save();
        g.translate(ox, oy);
        g.rotate(p.angle);
        g.fillStyle = (Math.floor(i / 15) % 2 === 0) ? '#d23c3c' : '#f2f2f2';
        g.fillRect(-14, -8, 28, 16);
        g.restore();
      }
    }
    // Checkered start line across the asphalt at s = 0.
    const st = track.pointAt(0);
    g.save();
    g.translate(st.x, st.y);
    g.rotate(st.angle);
    const cw = 9, rows = Math.ceil(track.halfWidth * 2 / cw);
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < rows; c++) {
        g.fillStyle = (r + c) % 2 === 0 ? '#f5f5f5' : '#151515';
        g.fillRect(-9 + r * 9, -track.halfWidth + c * cw, 9, cw);
      }
    }
    g.restore();

    // Tyre stacks.
    for (const t of track.tyres) {
      g.fillStyle = '#1d1d22';
      g.beginPath(); g.arc(t.x, t.y, t.r, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#2e2e35';
      g.beginPath(); g.arc(t.x, t.y, t.r * 0.62, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#454550';
      g.beginPath(); g.arc(t.x, t.y, t.r * 0.3, 0, Math.PI * 2); g.fill();
    }
    // Trees: dark canopy, lighter rim, little trunk shadow.
    for (const t of track.trees) {
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.beginPath(); g.arc(t.x + 4, t.y + 5, t.r, 0, Math.PI * 2); g.fill();
      g.fillStyle = t.hue > 0.5 ? '#2c5a24' : '#356b2a';
      g.beginPath(); g.arc(t.x, t.y, t.r, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.10)';
      g.beginPath(); g.arc(t.x - t.r * 0.3, t.y - t.r * 0.3, t.r * 0.55, 0, Math.PI * 2); g.fill();
    }
    state.bg = bg;
    state.bgTrack = track;
  }

  function drawCar(car) {
    const g = ctx;
    g.save();
    g.translate(car.x, car.y);
    g.rotate(car.angle);
    // Soft shadow.
    g.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(g, -15, -7, 34, 18, 7);
    g.fill();
    // Body.
    g.fillStyle = car.color;
    roundRect(g, -17, -9, 34, 18, 7);
    g.fill();
    g.fillStyle = car.dark;
    roundRect(g, -17, -9, 34, 6, 7);
    g.fill();
    // Nose stripe + cockpit.
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillRect(8, -2, 7, 4);
    g.fillStyle = '#20242e';
    roundRect(g, -4, -6, 11, 12, 4);
    g.fill();
    g.fillStyle = 'rgba(160,200,255,0.7)';
    roundRect(g, -2, -5, 7, 10, 3);
    g.fill();
    // Number roundel on the roof.
    g.fillStyle = '#f5f5f5';
    g.beginPath(); g.arc(-10, 0, 5.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#151515';
    g.font = 'bold 8px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(car.num), -10, 0.5);
    // Headlights.
    g.fillStyle = '#fff6c9';
    g.fillRect(16, -7, 2, 3);
    g.fillRect(16, 4, 2, 3);
    g.restore();
    // Player marker: a small amber chevron above the car.
    if (car.driver.isPlayer) {
      g.save();
      g.translate(car.x, car.y - 26);
      g.fillStyle = '#f5a623';
      g.beginPath();
      g.moveTo(0, 7); g.lineTo(-6, -3); g.lineTo(6, -3);
      g.closePath(); g.fill();
      g.restore();
    }
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  // ---- per-frame ----------------------------------------------------------
  function draw(game, cam) {
    const track = game.race.track;
    if (state.bgTrack !== track) buildBackground(track);
    const W = canvas.width, H = canvas.height;
    ctx.fillStyle = '#22261f';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    if (state.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
      state.shake *= 0.86;
    }
    ctx.translate(W / 2 - cam.x, H / 2 - cam.y);
    ctx.drawImage(state.bg, 0, 0);

    // Boost pads: glowing cyan chevrons on the asphalt.
    const pulse = 0.55 + 0.35 * Math.sin(game.now * 5);
    for (const pad of track.boosts) {
      const p = track.pointAt(pad.s);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillStyle = `rgba(64,224,255,${pulse})`;
      for (const off of [-22, 0, 22]) {
        ctx.beginPath();
        ctx.moveTo(off + 16, -26); ctx.lineTo(off + 30, 0); ctx.lineTo(off + 16, 26);
        ctx.lineTo(off + 4, 0);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }

    // Skid marks fade over a few seconds.
    for (const s of state.skids) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, s.life / 4) * 0.55;
      ctx.strokeStyle = '#141414';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(s.x - Math.cos(s.angle) * 9, s.y - Math.sin(s.angle) * 9);
      ctx.lineTo(s.x + Math.cos(s.angle) * 9, s.y + Math.sin(s.angle) * 9);
      ctx.stroke();
      ctx.restore();
    }

    // Cars, slowest first so the leader paints on top.
    const ordered = [...game.race.cars].sort((a, b) => a.prog - b.prog);
    for (const car of ordered) drawCar(car);

    // Smoke puffs and sparks.
    for (const p of state.smoke) {
      ctx.globalAlpha = Math.max(0, p.life / 1.1) * 0.4;
      ctx.fillStyle = '#d8d8d8';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const p of state.sparks) {
      ctx.globalAlpha = Math.max(0, p.life / 0.4);
      ctx.strokeStyle = '#ffb347';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // Vignette to hold the frame together.
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  function drawMinimap(game) {
    const mm = document.getElementById('minimap');
    if (!mm) return;
    const g = mm.getContext('2d');
    const track = game.race.track;
    const mw = mm.width, mh = mm.height;
    const scale = Math.min(mw / track.world.w, mh / track.world.h) * 0.94;
    const ox = (mw - track.world.w * scale) / 2;
    const oy = (mh - track.world.h * scale) / 2;
    g.clearRect(0, 0, mw, mh);
    g.fillStyle = 'rgba(10,12,10,0.72)';
    g.fillRect(0, 0, mw, mh);
    g.save();
    g.translate(ox, oy);
    g.scale(scale, scale);
    g.lineJoin = 'round';
    g.strokeStyle = '#55555e';
    g.lineWidth = track.halfWidth * 2;
    g.beginPath();
    track.samples.forEach((p, i) => { if (i === 0) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y); });
    g.closePath();
    g.stroke();
    g.strokeStyle = '#c8c8c8';
    g.lineWidth = 6;
    g.stroke();
    for (const car of game.race.cars) {
      g.fillStyle = car.color;
      g.beginPath(); g.arc(car.x, car.y, car.driver.isPlayer ? 26 : 17, 0, Math.PI * 2); g.fill();
      if (car.driver.isPlayer) {
        g.strokeStyle = '#fff';
        g.lineWidth = 6;
        g.stroke();
      }
    }
    g.restore();
  }

  function addSkid(x, y, angle) {
    state.skids.push({ x, y, angle, life: 4 });
    if (state.skids.length > 420) state.skids.splice(0, state.skids.length - 420);
  }
  function addSmoke(x, y) {
    state.smoke.push({ x, y, r: 5 + Math.random() * 7, life: 1.1 });
    if (state.smoke.length > 160) state.smoke.shift();
  }
  function addSparks(x, y, angle) {
    for (let i = 0; i < 3; i++) {
      const a = angle + (Math.random() - 0.5) * 1.6;
      const sp = 120 + Math.random() * 160;
      state.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.4 });
    }
  }
  function tick(dt) {
    for (const s of state.skids) s.life -= dt;
    state.skids = state.skids.filter((s) => s.life > 0);
    for (const p of state.smoke) { p.life -= dt; p.r += 14 * dt; }
    state.smoke = state.smoke.filter((p) => p.life > 0);
    for (const p of state.sparks) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    state.sparks = state.sparks.filter((p) => p.life > 0);
  }

  return { draw, drawMinimap, addSkid, addSmoke, addSparks, tick, state };
}
