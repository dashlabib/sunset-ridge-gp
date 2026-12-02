// audio.js — every sound is synthesized with the Web Audio API; the game
// ships no audio files. Engine hum follows speed, skids are filtered noise,
// and the countdown, boost and finish get short melodic cues. Audio starts
// on the first user gesture (browsers demand it) and M toggles mute.

export function makeAudio() {
  const audio = {
    ctx: null,
    master: null,
    engineOsc: null,
    engineGain: null,
    noiseBuf: null,
    muted: false,
    skidSrc: null,
    skidGain: null,
  };

  function ensure() {
    if (audio.ctx) {
      if (audio.ctx.state === 'suspended') audio.ctx.resume();
      return true;
    }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audio.ctx = new Ctx();
    } catch {
      return false;
    }
    audio.master = audio.ctx.createGain();
    audio.master.gain.value = audio.muted ? 0 : 0.5;
    audio.master.connect(audio.ctx.destination);

    // Engine: two detuned saws through a low-pass, pitch follows speed.
    audio.engineOsc = audio.ctx.createOscillator();
    audio.engineOsc.type = 'sawtooth';
    audio.engineOsc.frequency.value = 60;
    const engineOsc2 = audio.ctx.createOscillator();
    engineOsc2.type = 'sawtooth';
    engineOsc2.frequency.value = 90;
    audio.engineGain = audio.ctx.createGain();
    audio.engineGain.gain.value = 0;
    const filter = audio.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    audio.engineOsc.connect(filter);
    engineOsc2.connect(filter);
    filter.connect(audio.engineGain);
    audio.engineGain.connect(audio.master);
    audio.engineOsc.start();
    engineOsc2.start();
    audio.engineOsc2 = engineOsc2;

    // One shared noise buffer for skids and gravel.
    const len = audio.ctx.sampleRate;
    audio.noiseBuf = audio.ctx.createBuffer(1, len, audio.ctx.sampleRate);
    const data = audio.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return true;
  }

  function beep(freq, dur, type, vol, when = 0) {
    if (!audio.ctx) return;
    const t = audio.ctx.currentTime + when;
    const osc = audio.ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    const g = audio.ctx.createGain();
    g.gain.setValueAtTime(vol || 0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(audio.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  return {
    unlock() {
      ensure();
    },
    setMuted(m) {
      audio.muted = m;
      if (audio.master) audio.master.gain.value = m ? 0 : 0.5;
    },
    isMuted() {
      return audio.muted;
    },
    // Called every frame while racing: engine pitch + skid noise.
    update(speed, topSpeed, drifting, offTrack) {
      if (!audio.ctx || audio.muted) {
        if (audio.engineGain) audio.engineGain.gain.value = 0;
        return;
      }
      const ratio = Math.min(1, Math.abs(speed) / topSpeed);
      audio.engineOsc.frequency.value = 55 + ratio * 165;
      audio.engineOsc2.frequency.value = 82 + ratio * 248;
      audio.engineGain.gain.value = 0.05 + ratio * 0.075;
      const skidding = drifting || offTrack;
      if (skidding && !audio.skidSrc) {
        audio.skidSrc = audio.ctx.createBufferSource();
        audio.skidSrc.buffer = audio.noiseBuf;
        audio.skidSrc.loop = true;
        const filt = audio.ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.value = offTrack ? 300 : 900;
        filt.Q.value = 0.8;
        audio.skidGain = audio.ctx.createGain();
        audio.skidGain.gain.value = offTrack ? 0.12 : 0.09;
        audio.skidSrc.connect(filt);
        filt.connect(audio.skidGain);
        audio.skidGain.connect(audio.master);
        audio.skidSrc.start();
      } else if (!skidding && audio.skidSrc) {
        try {
          audio.skidSrc.stop();
        } catch {
          /* already stopped */
        }
        audio.skidSrc = null;
        audio.skidGain = null;
      }
    },
    count(final) {
      if (!ensure()) return;
      beep(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.22);
    },
    boost() {
      if (!ensure()) return;
      beep(220, 0.35, 'sawtooth', 0.14);
      beep(440, 0.3, 'sawtooth', 0.1, 0.08);
    },
    bump() {
      if (!ensure()) return;
      beep(120, 0.12, 'triangle', 0.3);
    },
    lap() {
      if (!ensure()) return;
      beep(660, 0.16, 'sine', 0.22);
      beep(880, 0.22, 'sine', 0.22, 0.14);
    },
    finish() {
      if (!ensure()) return;
      const notes = [523, 659, 784, 1047];
      notes.forEach((f, i) => beep(f, 0.35, 'triangle', 0.22, i * 0.16));
    },
    click() {
      if (!ensure()) return;
      beep(700, 0.06, 'sine', 0.15);
    },
  };
}
