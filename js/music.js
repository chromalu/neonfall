// Dynamische Musik – komplett im Browser erzeugt.
// Je höher das Level, desto schneller wird sie und desto mehr Instrumente kommen dazu.
(function () {
  'use strict';
  const NF = window.NF;
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  // Akkorde: [Basston, Akkordtöne] als MIDI-Nummern (a-Moll)
  const CH = {
    Am: [45, [57, 60, 64]],
    F: [41, [57, 60, 65]],
    C: [48, [55, 60, 64]],
    G: [43, [55, 59, 62]],
    Dm: [38, [57, 62, 65]],
    E: [40, [56, 59, 64]],
  };
  const PROG = ['Am', 'F', 'C', 'G', 'Am', 'F', 'Dm', 'E', 'F', 'G', 'Am', 'Am', 'F', 'G', 'E', 'E'];
  const MENU_PROG = ['Am', 'F', 'C', 'G'];

  // Melodie einmal mit festem Seed erzeugen, damit sie sich wiedererkennbar wiederholt.
  function buildMelody() {
    const rand = NF.mulberry32(20261206);
    const rhythms = [[0, 3, 6, 10, 12], [0, 2, 4, 7, 8, 11, 14], [0, 4, 6, 8, 12, 14], [0, 3, 6, 8, 10, 13]];
    const mel = [];
    let prev = 76;
    PROG.forEach((name, b) => {
      // Takte 0-3 und 8-11 werden wiederholt (4-6, 12-14 variieren) → Wiedererkennung
      if (b % 8 >= 4 && b % 8 < 7 && mel[b - 4] && b % 16 < 8) {
        mel.push(mel[b - 4].map((n) => fitToChord(n, name)));
        return;
      }
      const tones = CH[name][1].map((n) => n % 12);
      const cands = [];
      for (let m = 67; m <= 86; m++) if (tones.includes(m % 12)) cands.push(m);
      const r = rhythms[b % 4 === 3 ? 2 : Math.floor(rand() * rhythms.length)];
      const notes = [];
      r.forEach((s, i) => {
        const target = prev + Math.round((rand() * 2 - 1) * 5);
        let best = cands[0];
        for (const c of cands) if (Math.abs(c - target) < Math.abs(best - target)) best = c;
        prev = best;
        const len = i < r.length - 1 ? r[i + 1] - s : 16 - s;
        notes.push({ s, m: best, len: Math.min(len, 4) });
      });
      mel.push(notes);
    });
    return mel;

    function fitToChord(n, name) {
      const tones = CH[name][1].map((x) => x % 12);
      let best = n.m, d = 99;
      for (let m = n.m - 3; m <= n.m + 3; m++) {
        if (tones.includes(m % 12) && Math.abs(m - n.m) < d) { d = Math.abs(m - n.m); best = m; }
      }
      return { s: n.s, m: best, len: n.len };
    }
  }

  NF.Music = class Music {
    constructor(audio) {
      this.audio = audio;
      this.mode = null;
      this.playing = false;
      this.level = 1;
      this.danger = 0;
      this.muffled = false;
      this.enabled = false;  // Musik an/aus (kommt aus den Einstellungen)
      this.melody = buildMelody();
      this.kicks = [];
      this.timer = null;
      this.stopToken = 0;
      this.userVol = 0.7;
      this.step = 0;
      this.bar = 0;
    }

    get ctx() { return this.audio.ctx; }

    setup() {
      if (this.bus) return true;
      const c = this.ctx;
      if (!c) return false;
      this.bus = c.createGain();
      this.bus.gain.value = 0;
      this.filter = c.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 20000;
      this.bus.connect(this.filter);
      this.filter.connect(this.audio.master);
      return true;
    }

    volume() {
      if (!this.enabled) return 0;
      const v = (this.mode === 'menu' ? 0.45 : 0.55) * this.userVol * 1.4;
      return this.muffled ? v * 0.6 : v;
    }

    start(mode) {
      if (!this.setup()) return;
      const c = this.ctx;
      this.mode = mode;
      this.stopToken++;
      this.step = 0;
      this.bar = 0;
      this.kicks = [];
      this.nextTime = c.currentTime + 0.05;
      this.playing = true;
      if (!this.timer) this.timer = setInterval(() => this.schedule(), 25);
      this.muffled = false;
      this.filter.frequency.cancelScheduledValues(c.currentTime);
      this.filter.frequency.setTargetAtTime(20000, c.currentTime, 0.05);
      this.bus.gain.cancelScheduledValues(c.currentTime);
      this.bus.gain.setTargetAtTime(this.volume(), c.currentTime, 0.05);
    }

    stop(fade = 0.4) {
      if (!this.playing || !this.ctx) return;
      const token = ++this.stopToken;
      const c = this.ctx;
      this.bus.gain.cancelScheduledValues(c.currentTime);
      this.bus.gain.setTargetAtTime(0, c.currentTime, fade / 4);
      setTimeout(() => {
        if (token !== this.stopToken) return;
        clearInterval(this.timer);
        this.timer = null;
        this.playing = false;
      }, fade * 1000 + 100);
    }

    // Pause: Musik klingt gedämpft "wie durch eine Wand"
    setMuffled(m) {
      if (!this.bus) return;
      this.muffled = m;
      const now = this.ctx.currentTime;
      this.filter.frequency.setTargetAtTime(m ? 650 : 20000, now, 0.12);
      this.bus.gain.setTargetAtTime(this.volume(), now, 0.12);
    }

    setVolume(v) {
      this.userVol = v;
      if (this.bus && this.playing) this.bus.gain.setTargetAtTime(this.volume(), this.ctx.currentTime, 0.05);
    }

    setEnabled(on) {
      this.enabled = !!on;
      if (this.bus && this.playing) this.bus.gain.setTargetAtTime(this.volume(), this.ctx.currentTime, 0.05);
    }

    tempo() {
      if (this.mode === 'menu') return 92;
      return Math.min(172, 116 + (this.level - 1) * 3.5) + this.danger * 6;
    }

    intensity() {
      if (this.level >= 10) return 4;
      if (this.level >= 6) return 3;
      if (this.level >= 3) return 2;
      return 1;
    }

    // Wie stark gerade ein Bass-Schlag nachwirkt (0..1) – für pulsierende Grafik.
    beatPulse() {
      if (!this.playing || !this.ctx) return 0;
      const now = this.ctx.currentTime;
      while (this.kicks.length > 1 && this.kicks[1] <= now) this.kicks.shift();
      if (!this.kicks.length || this.kicks[0] > now) return 0;
      return Math.exp(-(now - this.kicks[0]) * 7);
    }

    schedule() {
      if (!this.playing) return;
      const c = this.ctx;
      if (this.nextTime < c.currentTime - 0.1) this.nextTime = c.currentTime + 0.05; // nach Tab-Pause aufholen
      while (this.nextTime < c.currentTime + 0.12) {
        const spb = 60 / this.tempo() / 4;
        this.playStep(this.nextTime, spb);
        this.nextTime += spb;
        if (++this.step === 16) { this.step = 0; this.bar++; }
      }
    }

    playStep(t, spb) {
      const s = this.step, b = this.bar;

      if (this.mode === 'menu') {
        const [root, ch] = CH[MENU_PROG[b % 4]];
        if (s === 0) this.pad(t, ch, spb * 16, 0.03);
        if (s % 4 === 0) this.bass(t, root + 12, spb * 3, 0.14);
        if (s % 2 === 0) {
          const arp = [0, 1, 2, 1, 2, 1, 0, 2];
          this.pluck(t, ch[arp[(s / 2) % 8]] + 12, spb * 2.5, 0.05);
        }
        return;
      }

      const name = PROG[b % 16];
      const [root, ch] = CH[name];
      const I = this.intensity();

      // Schlagzeug
      const kick = I >= 3 ? s % 4 === 0 || (I >= 4 && s === 14) : s === 0 || s === 8 || (I >= 2 && s === 10);
      if (kick) this.kick(t);
      if ((s === 4 || s === 12) && I >= 2) this.snare(t, 1);
      if (I >= 4 && b % 4 === 3 && s >= 13) this.snare(t, 0.45 + (s - 13) * 0.15);
      if (I >= 3) { this.hat(t, s % 2 ? 0.6 : 1); }
      else if (s % 2 === 0) this.hat(t, s % 4 === 2 ? 1 : 0.55);

      // Bass
      const bassPat = [0, 0, 12, 0, 0, 12, 0, 7];
      if (s % 2 === 0) this.bass(t, root + bassPat[s / 2], spb * 1.8, 0.2);

      // Flächen-Akkord
      if (s === 0) this.pad(t, ch, spb * 16, I >= 3 ? 0.022 : 0.03);

      // Arpeggio
      if (I >= 2) {
        const arp = [0, 1, 2, 3, 2, 1, 0, 2];
        const notes = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[0] + 24];
        this.pluck(t, notes[arp[s % 8]], spb * 0.9, I >= 3 ? 0.045 : 0.03);
      }

      // Melodie
      for (const n of this.melody[b % 16]) {
        if (n.s === s) {
          this.lead(t, n.m, spb * n.len * 0.95, I >= 4 ? 0.06 : 0.07, false);
          if (I >= 4) this.lead(t, n.m - 12, spb * n.len * 0.95, 0.035, true);
        }
      }

      // Gefahr: Herzschlag (läuft über die Effekt-Lautstärke, nicht die Musik)
      if (this.danger > 0.25 && (s === 0 || s === 8)) {
        this.heart(t, 0.6 + this.danger * 0.4);
        this.heart(t + spb * 1.3, (0.6 + this.danger * 0.4) * 0.6);
      }
      if (this.danger > 0.6 && s % 2 === 1) this.pluck(t, 93, spb * 0.5, 0.025 * this.danger);
    }

    // ---------- Instrumente ----------

    env(g, t, a, peak, d) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    }

    kick(t) {
      const c = this.ctx, o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      this.env(g, t, 0.002, 0.8, 0.28);
      o.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + 0.35);
      this.kicks.push(t);
    }

    noiseHit(t, type, freq, q, vol, dur, out) {
      const c = this.ctx, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      src.buffer = this.audio.noiseBuf;
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      this.env(g, t, 0.001, vol, dur);
      src.connect(f); f.connect(g); g.connect(out || this.bus);
      src.start(t, Math.random() * 0.5);
      src.stop(t + dur + 0.05);
    }

    snare(t, v) {
      this.noiseHit(t, 'bandpass', 1900, 0.8, 0.3 * v, 0.16);
      const c = this.ctx, o = c.createOscillator(), g = c.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(200, t);
      o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
      this.env(g, t, 0.001, 0.18 * v, 0.09);
      o.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + 0.15);
    }

    hat(t, v) { this.noiseHit(t, 'highpass', 7500, 0.7, 0.07 * v, 0.035); }

    bass(t, m, dur, vol) {
      const c = this.ctx, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
      o.type = 'sawtooth';
      o.frequency.value = mtof(m);
      f.type = 'lowpass'; f.Q.value = 5;
      f.frequency.setValueAtTime(1500, t);
      f.frequency.exponentialRampToValueAtTime(260, t + dur);
      this.env(g, t, 0.005, vol, dur);
      o.connect(f); f.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + dur + 0.05);
    }

    pad(t, notes, dur, vol) {
      const c = this.ctx;
      const f = c.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 1100;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.3);
      g.gain.setValueAtTime(vol, t + Math.max(0.3, dur - 0.15));
      g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.3);
      f.connect(g); g.connect(this.bus);
      for (const n of notes) {
        for (const det of [-8, 8]) {
          const o = c.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = mtof(n);
          o.detune.value = det;
          o.connect(f);
          o.start(t); o.stop(t + dur + 0.35);
        }
      }
    }

    pluck(t, m, dur, vol) {
      const c = this.ctx, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
      o.type = 'square';
      o.frequency.value = mtof(m);
      f.type = 'lowpass';
      f.frequency.setValueAtTime(3500, t);
      f.frequency.exponentialRampToValueAtTime(700, t + dur);
      this.env(g, t, 0.003, vol, dur);
      o.connect(f); f.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + dur + 0.05);
    }

    lead(t, m, dur, vol, saw) {
      const c = this.ctx, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
      o.type = saw ? 'sawtooth' : 'triangle';
      o.frequency.value = mtof(m);
      const lfo = c.createOscillator(), lg = c.createGain();
      lfo.frequency.value = 5.5; lg.gain.value = 6; // leichtes Vibrato
      lfo.connect(lg); lg.connect(o.detune);
      f.type = 'lowpass'; f.frequency.value = saw ? 2200 : 5000;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.01);
      g.gain.setValueAtTime(vol, t + dur * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
      o.connect(f); f.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + dur + 0.1);
      lfo.start(t); lfo.stop(t + dur + 0.1);
    }

    heart(t, v) {
      const c = this.ctx, o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(70, t);
      o.frequency.exponentialRampToValueAtTime(38, t + 0.16);
      this.env(g, t, 0.004, 0.55 * v, 0.2);
      o.connect(g); g.connect(this.audio.sfx || this.audio.master);
      o.start(t); o.stop(t + 0.3);
    }
  };
})();
