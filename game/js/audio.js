// audio.js — every sound in the game is synthesised with WebAudio.
// No audio files, no network: two detuned oscillators for the engine, a
// filtered noise loop for tyre skid, and short beeps and sweeps for the
// countdown, boost and finish. The context only starts after a user gesture.

export function makeAudio() {
  const audio = {
    ctx: null, master: null, engineOsc: null, engineOsc2: null,
    engineGain: null, skidSrc: null, skidGain: null, muted: false,
  };

  audio.ensure = () => {
    if (audio.ctx) {
      if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
      return true;
    }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      audio.ctx = new Ctx();
      audio.master = audio.ctx.createGain();
      audio.master.gain.value = audio.muted ? 0 : 0.5;
      audio.master.connect(audio.ctx.destination);

      // Engine: sawtooth + square an octave up, both following speed.
      audio.engineOsc = audio.ctx.createOscillator();
      audio.engineOsc.type = 'sawtooth';
      audio.engineOsc.frequency.value = 55;
      audio.engineOsc2 = audio.ctx.createOscillator();
      audio.engineOsc2.type = 'square';
      audio.engineOsc2.frequency.value = 110;
      const engineFilter = audio.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 900;
      audio.engineGain = audio.ctx.createGain();
      audio.engineGain.gain.value = 0;
      audio.engineOsc.connect(engineFilter);
      audio.engineOsc2.connect(engineFilter);
      engineFilter.connect(audio.engineGain);
      audio.engineGain.connect(audio.master);
      audio.engineOsc.start();
      audio.engineOsc2.start();

      // Skid: looped white noise through a band-pass.
      const len = audio.ctx.sampleRate * 1;
      const buf = audio.ctx.createBuffer(1, len, audio.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      audio.skidSrc = audio.ctx.createBufferSource();
      audio.skidSrc.buffer = buf;
      audio.skidSrc.loop = true;
      const skidFilter = audio.ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.value = 950;
      skidFilter.Q.value = 0.8;
      audio.skidGain = audio.ctx.createGain();
      audio.skidGain.gain.value = 0;
      audio.skidSrc.connect(skidFilter);
      skidFilter.connect(audio.skidGain);
      audio.skidGain.connect(audio.master);
      audio.skidSrc.start();
      return true;
    } catch {
      audio.ctx = null;
      return false;
    }
  };

  audio.engine = (speed01, racing) => {
    if (!audio.ctx || !audio.engineOsc) return;
    const t = audio.ctx.currentTime;
    const f = 52 + speed01 * 165;
    audio.engineOsc.frequency.setTargetAtTime(f, t, 0.06);
    audio.engineOsc2.frequency.setTargetAtTime(f * 2.02, t, 0.06);
    audio.engineGain.gain.setTargetAtTime(racing ? 0.05 + speed01 * 0.075 : 0, t, 0.09);
  };

  audio.skid = (on) => {
    if (!audio.ctx || !audio.skidGain) return;
    audio.skidGain.gain.setTargetAtTime(on ? 0.11 : 0, audio.ctx.currentTime, 0.05);
  };

  function blip(freq, dur, vol, type = 'sine', when = 0) {
    if (!audio.ctx) return;
    const t0 = audio.ctx.currentTime + when;
    const o = audio.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = audio.ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(audio.master);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  audio.countBeep = (final) => { audio.ensure(); blip(final ? 880 : 440, final ? 0.5 : 0.22, 0.3, 'sine'); };
  audio.boost = () => {
    audio.ensure();
    if (!audio.ctx) return;
    const t0 = audio.ctx.currentTime;
    const o = audio.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(240, t0);
    o.frequency.exponentialRampToValueAtTime(920, t0 + 0.35);
    const g = audio.ctx.createGain();
    g.gain.setValueAtTime(0.16, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
    o.connect(g); g.connect(audio.master);
    o.start(t0); o.stop(t0 + 0.45);
  };
  audio.scrape = () => { /* scrape is folded into the skid loop; kept for the call site */ };
  audio.fanfare = () => {
    audio.ensure();
    [523, 659, 784, 1047].forEach((f, i) => blip(f, 0.34, 0.22, 'triangle', i * 0.13));
  };

  audio.toggleMute = () => {
    audio.muted = !audio.muted;
    if (audio.master) audio.master.gain.value = audio.muted ? 0 : 0.5;
    return audio.muted;
  };

  return audio;
}
