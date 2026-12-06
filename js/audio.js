// Soundeffekte, live im Browser erzeugt (keine Audiodateien nötig).
(function () {
  'use strict';
  const NF = window.NF;

  // Pentatonische Tonleiter: klingt in jeder Kombination harmonisch.
  const SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];
  const TSPIN_SCALE = [493.88, 587.33, 739.99, 880.0, 987.77, 1174.66];

  NF.Audio = class Audio {
    constructor() {
      this.ctx = null;
      this.volume = 0.5;
      this.sfxOn = false;    // Soundeffekte an/aus (kommt aus den Einstellungen)
      this.lastMove = 0;
      this.sfxVol = 0.8;
    }

    // Browser erlauben Ton erst nach einer Nutzeraktion (Klick / Taste).
    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master.connect(comp);
      this.sfx = this.ctx.createGain();
      this.sfx.gain.value = this.sfxOn ? this.sfxVol : 0;
      this.sfx.connect(this.master);
      comp.connect(this.ctx.destination);

      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }

    setSfxEnabled(on) {
      this.sfxOn = !!on;
      this.setSfxVolume(this.sfxVol);
    }

    setSfxVolume(v) {
      this.sfxVol = v;
      if (this.sfx) this.sfx.gain.setTargetAtTime(this.sfxOn ? v : 0, this.ctx.currentTime, 0.03);
    }

    tone(freq, dur, o = {}) {
      const ctx = this.ctx;
      const t = ctx.currentTime + (o.delay || 0);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t + dur);
      if (o.detune) osc.detune.value = o.detune;
      const vol = o.vol != null ? o.vol : 0.2;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + (o.attack || 0.004));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let out = g;
      if (o.lowpass) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = o.lowpass;
        g.connect(f);
        out = f;
      }
      osc.connect(g);
      out.connect(this.sfx);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }

    noise(dur, o = {}) {
      const ctx = this.ctx;
      const t = ctx.currentTime + (o.delay || 0);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = o.filter || 'lowpass';
      f.frequency.setValueAtTime(o.freq || 1500, t);
      if (o.sweep) f.frequency.exponentialRampToValueAtTime(o.sweep, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(o.vol || 0.2, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(this.sfx);
      src.start(t, Math.random() * 0.5);
      src.stop(t + dur + 0.05);
    }

    play(name, d) {
      if (!this.ctx || !this.sfxOn) return;
      switch (name) {
        case 'move': {
          const now = this.ctx.currentTime;
          if (now - this.lastMove < 0.025) return;
          this.lastMove = now;
          this.tone(330, 0.035, { type: 'square', vol: 0.035, lowpass: 2200 });
          break;
        }
        case 'rotate':
          this.tone(620, 0.06, { type: 'triangle', vol: 0.13, slide: 820 });
          break;
        case 'rotatefail':
          this.tone(180, 0.05, { type: 'square', vol: 0.03, lowpass: 900 });
          break;
        case 'softdrop':
          break;
        case 'hold':
          this.tone(440, 0.07, { type: 'triangle', vol: 0.14 });
          this.tone(660, 0.09, { type: 'triangle', vol: 0.14, delay: 0.05 });
          break;
        case 'lock':
          this.tone(200, 0.07, { type: 'triangle', vol: 0.16, slide: 120 });
          this.noise(0.03, { vol: 0.08, freq: 3000 });
          break;
        case 'harddrop':
          this.tone(150, 0.18, { type: 'sine', vol: 0.5, slide: 40 });
          this.noise(0.09, { vol: 0.22, freq: 2400, sweep: 300 });
          break;
        case 'clear':
          this.playClear(d);
          break;
        case 'levelup':
          [0, 2, 4, 5, 7].forEach((n, i) => this.tone(SCALE[n] / 2, 0.16, { type: 'square', vol: 0.07, delay: i * 0.06, lowpass: 3500 }));
          [0, 2, 4, 5, 7].forEach((n, i) => this.tone(SCALE[n], 0.2, { type: 'triangle', vol: 0.1, delay: i * 0.06 }));
          break;
        case 'count':
          this.tone(660, 0.14, { type: 'square', vol: 0.08, lowpass: 3000 });
          break;
        case 'go':
          this.tone(990, 0.3, { type: 'square', vol: 0.09, lowpass: 4000 });
          this.tone(1320, 0.35, { type: 'triangle', vol: 0.1 });
          break;
        case 'pause':
          this.tone(520, 0.08, { type: 'triangle', vol: 0.1 });
          this.tone(390, 0.12, { type: 'triangle', vol: 0.1, delay: 0.07 });
          break;
        case 'garbage':
          this.tone(90, 0.16, { type: 'square', vol: 0.12, slide: 60, lowpass: 600 });
          this.noise(0.12, { vol: 0.12, freq: 900 });
          break;
        case 'tick':
          this.tone(1200, 0.05, { type: 'square', vol: 0.05, lowpass: 3000 });
          break;
        case 'tickLast':
          this.tone(1500, 0.08, { type: 'square', vol: 0.08, lowpass: 4000 });
          break;
        case 'zenreset':
          [7, 5, 4, 2, 0].forEach((n, i) => this.tone(SCALE[n], 0.35, { type: 'sine', vol: 0.09, delay: i * 0.07 }));
          this.noise(0.6, { vol: 0.08, filter: 'highpass', freq: 3000, sweep: 300 });
          break;
        case 'finish':
          [0, 2, 4, 7, 8].forEach((n, i) => this.tone(SCALE[n], 0.3, { type: 'square', vol: 0.07, delay: i * 0.08, lowpass: 4000 }));
          [0, 2, 4, 7, 8].forEach((n, i) => this.tone(SCALE[n] * 2, 0.4, { type: 'triangle', vol: 0.08, delay: i * 0.08 }));
          [261.63, 329.63, 392.0, 523.25].forEach((f) => this.tone(f, 1.4, { type: 'sawtooth', vol: 0.04, lowpass: 2000, attack: 0.05, delay: 0.4 }));
          break;
        case 'bomb':
          this.tone(110, 0.5, { type: 'sawtooth', vol: 0.22, slide: 30, lowpass: 900 });
          this.tone(60, 0.4, { type: 'sine', vol: 0.5, slide: 30 });
          this.noise(0.6, { vol: 0.35, freq: 3000, sweep: 120 });
          break;
        case 'attack':
          this.tone(330, 0.12, { type: 'sawtooth', vol: 0.06, slide: 990, lowpass: 3000 });
          this.noise(0.15, { vol: 0.06, filter: 'highpass', freq: 2000, sweep: 9000 });
          break;
        case 'chain':
          this.tone(523.25 * Math.pow(2, (d || 1) / 6), 0.25, { type: 'square', vol: 0.08, lowpass: 4000 });
          this.tone(783.99 * Math.pow(2, (d || 1) / 6), 0.3, { type: 'triangle', vol: 0.1, delay: 0.06 });
          break;
        case 'ui':
          this.tone(880, 0.04, { type: 'triangle', vol: 0.08 });
          break;
        case 'gameover':
          this.tone(440, 1.2, { type: 'sawtooth', vol: 0.12, slide: 55, lowpass: 1400 });
          this.tone(330, 1.4, { type: 'sawtooth', vol: 0.08, slide: 40, lowpass: 1000, delay: 0.1 });
          this.noise(1.0, { vol: 0.1, freq: 2000, sweep: 100 });
          break;
      }
    }

    playClear(d) {
      const n = d.n;
      if (d.tspin) {
        // T-Spin: eigener, "mystischer" Klang
        const steps = Math.max(2, n + 2);
        for (let i = 0; i < steps; i++) {
          this.tone(TSPIN_SCALE[i], 0.22, { type: 'sawtooth', vol: 0.07, delay: i * 0.055, lowpass: 2600 });
          this.tone(TSPIN_SCALE[i] * 2, 0.18, { type: 'sine', vol: 0.06, delay: i * 0.055 });
        }
      } else if (n === 4) {
        // Quad: großer Akkord + Rauschen
        [0, 2, 4, 5, 7, 8].forEach((s, i) => this.tone(SCALE[s], 0.35, { type: 'square', vol: 0.06, delay: i * 0.045, lowpass: 4200 }));
        [261.63, 329.63, 392.0].forEach((f) => this.tone(f, 0.7, { type: 'sawtooth', vol: 0.05, lowpass: 1800, attack: 0.02 }));
        this.noise(0.5, { vol: 0.12, filter: 'highpass', freq: 800, sweep: 8000 });
      } else if (n > 0) {
        for (let i = 0; i <= n; i++) {
          this.tone(SCALE[i * 2], 0.16, { type: 'square', vol: 0.07, delay: i * 0.05, lowpass: 3500 });
          this.tone(SCALE[i * 2], 0.2, { type: 'triangle', vol: 0.09, delay: i * 0.05 });
        }
        this.noise(0.18, { vol: 0.06, filter: 'highpass', freq: 2000, sweep: 6000 });
      }
      if (d.b2b) {
        this.tone(2093, 0.3, { type: 'sine', vol: 0.06, delay: 0.18 });
        this.tone(2637, 0.3, { type: 'sine', vol: 0.05, delay: 0.24 });
      }
      if (d.combo > 0) {
        const f = 392 * Math.pow(2, Math.min(d.combo, 24) / 12);
        this.tone(f, 0.12, { type: 'square', vol: 0.07, delay: 0.1, lowpass: 3000 });
        this.tone(f * 1.5, 0.12, { type: 'triangle', vol: 0.07, delay: 0.14 });
      }
      if (d.pc) {
        SCALE.forEach((f, i) => this.tone(f, 0.25, { type: 'triangle', vol: 0.1, delay: 0.25 + i * 0.05 }));
        SCALE.forEach((f, i) => this.tone(f * 2, 0.2, { type: 'sine', vol: 0.05, delay: 0.27 + i * 0.05 }));
      }
    }
  };
})();
