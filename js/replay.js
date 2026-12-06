// Replays: Das Spiel ist deterministisch (gleicher Seed + gleiche Eingaben = gleiches Spiel).
// Darum reicht es, pro Bild die Zeit und die ausgeführten Aktionen zu speichern.
(function () {
  'use strict';
  const NF = window.NF;

  const OPS = { l: (g) => g.move(-1), r: (g) => g.move(1), c: (g) => g.rotate(1), w: (g) => g.rotate(-1),
    f: (g) => g.rotate(2), h: (g) => g.hardDrop(), o: (g) => g.holdPiece() };

  NF.Recorder = class Recorder {
    constructor(game, meta) {
      this.data = { v: 1, mode: game.mode.id, seed: game.seed, startLevel: game.startLevel, sdf: game.sdf === Infinity ? 0 : game.sdf, dts: [], ops: {}, meta };
      this.cur = '';
      this.soft = false;
      this.samples = [];   // Verlauf für das Ghost-Rennen: [Zeit, Wert]
      this.nextSample = 0;
      const wrap = (name, code) => {
        const orig = game[name].bind(game);
        game[name] = (...a) => { this.cur += typeof code === 'function' ? code(...a) : code; return orig(...a); };
      };
      wrap('move', (dx) => (dx < 0 ? 'l' : 'r'));
      wrap('rotate', (d) => (d === 1 ? 'c' : d === -1 ? 'w' : 'f'));
      wrap('hardDrop', 'h');
      wrap('holdPiece', 'o');
      this.game = game;
    }

    // Nach der Eingabe, vor game.update(dt)
    frame(dt) {
      const g = this.game;
      if (g.softDrop !== this.soft) { this.soft = g.softDrop; this.cur += this.soft ? 'S' : 's'; }
      const i = this.data.dts.length;
      if (this.cur) this.data.ops[i] = this.cur;
      this.data.dts.push(Math.round(dt * 10));
      this.cur = '';
      if (g.time >= this.nextSample) {
        this.samples.push([Math.round(g.time), this.metric()]);
        this.nextSample += 250;
      }
    }

    metric() {
      const g = this.game;
      return g.mode.goalLines ? g.lines : g.score;
    }

    finish() {
      this.samples.push([Math.round(this.game.time), this.metric()]);
      this.data.time = Math.round(this.game.time);
      this.data.score = this.game.score;
      this.data.lines = this.game.lines;
      return this.data;
    }
  };

  // Spielt ein Replay ab, Bild für Bild
  NF.ReplayPlayer = class ReplayPlayer {
    constructor(data) {
      this.data = data;
      this.game = new NF.Game({
        mode: data.mode, seed: data.seed, startLevel: data.startLevel, sdf: data.sdf || Infinity,
      });
      this.i = 0;
      this.acc = 0;
      this.speed = 1;
      this.paused = false;
    }

    get done() { return this.i >= this.data.dts.length || this.game.over; }

    progress() { return this.data.dts.length ? this.i / this.data.dts.length : 1; }

    // Echtzeit vorspulen
    advance(realDt) {
      if (this.paused || this.done) return;
      this.acc += realDt * this.speed;
      let guard = 0;
      while (!this.done && guard++ < 400) {
        const dt = this.data.dts[this.i] / 10;
        if (this.acc < dt) break;
        this.acc -= dt;
        this.step(dt);
      }
    }

    step(dt) {
      const g = this.game;
      const ops = this.data.ops[this.i];
      if (ops) {
        for (const ch of ops) {
          if (ch === 'S') g.softDrop = true;
          else if (ch === 's') g.softDrop = false;
          else if (OPS[ch]) OPS[ch](g);
        }
      }
      g.update(dt);
      this.i++;
    }
  };

  // Ghost-Rennen: Wert des Rekordlaufs zu einem Zeitpunkt
  NF.ghostValue = function (samples, t) {
    if (!samples || !samples.length) return null;
    let v = samples[0][1];
    for (const [st, sv] of samples) { if (st > t) break; v = sv; }
    return v;
  };
})();
