// Wisch-Steuerung fürs Handy, so wie man es aus Handy-Spielen kennt:
//   Finger nach links/rechts ziehen  → Stein wandert mit (Spalte für Spalte)
//   Kurz tippen                      → drehen (rechte Hälfte: rechtsrum, linke Hälfte: linksrum)
//   Langsam nach unten ziehen        → Soft Drop
//   Schnell nach unten wischen       → Hard Drop
//   Nach oben wischen                → Hold
//   Mit zwei Fingern tippen          → 180° drehen
(function () {
  'use strict';
  const NF = window.NF;

  NF.Gestures = class Gestures {
    // opts: input, cell() → Blockgröße in px, active() → ob Gesten gerade gelten, sens() → Empfindlichkeit (1 = normal)
    constructor(el, opts) {
      this.el = el;
      this.o = opts;
      this.p = null; // aktueller Finger
      el.addEventListener('pointerdown', (e) => this.down(e));
      el.addEventListener('pointermove', (e) => this.move(e));
      el.addEventListener('pointerup', (e) => this.up(e, false));
      el.addEventListener('pointercancel', (e) => this.up(e, true));
      el.addEventListener('contextmenu', (e) => { if (this.o.active()) e.preventDefault(); });
    }

    act(a) {
      this.o.input.queue.push(a);
      if (navigator.vibrate) navigator.vibrate(a === 'hard' ? 14 : 5);
    }

    soft(on) {
      if (!this.p || this.p.soft === on) return;
      this.p.soft = on;
      if (on) this.o.input.press('Touch:soft');
      else this.o.input.release('Touch:soft');
    }

    down(e) {
      if (!this.o.active()) return;
      if (this.p) {
        // zweiter Finger: 180°-Drehung, der erste Finger zählt dann nicht mehr als Tippen
        if (e.pointerId !== this.p.id && !this.p.multi) { this.p.multi = true; e.preventDefault(); this.act('r180'); }
        return;
      }
      e.preventDefault();
      try { this.el.setPointerCapture(e.pointerId); } catch (err) { /* egal */ }
      const t = performance.now();
      this.p = { id: e.pointerId, x0: e.clientX, y0: e.clientY, ax: e.clientX, t0: t, axis: null, soft: false, moved: 0,
        hist: [[t, e.clientX, e.clientY]] };
    }

    move(e) {
      const p = this.p;
      if (!p || e.pointerId !== p.id) return;
      e.preventDefault();
      const t = performance.now();
      p.hist.push([t, e.clientX, e.clientY]);
      while (p.hist.length > 2 && t - p.hist[0][0] > 90) p.hist.shift();

      const cell = this.o.cell();
      const dx = e.clientX - p.x0, dy = e.clientY - p.y0;
      // Richtung festlegen, sobald der Finger deutlich wandert
      if (!p.axis) {
        if (Math.abs(dx) > cell * 0.55 && Math.abs(dx) > Math.abs(dy)) p.axis = 'h';
        else if (Math.abs(dy) > cell * 0.8 && Math.abs(dy) > Math.abs(dx) * 1.3) p.axis = 'v';
      }

      if (p.axis === 'h') {
        // Finger und Stein bewegen sich gleich weit (eine Spalte pro Blockbreite)
        const step = (cell * 0.95) / this.o.sens();
        while (e.clientX - p.ax >= step) { p.ax += step; p.moved++; this.act('right'); }
        while (p.ax - e.clientX >= step) { p.ax -= step; p.moved++; this.act('left'); }
        // Wer beim Schieben nach unten zieht, bekommt trotzdem Soft Drop
        this.soft(dy > cell * 2.2 && dy > Math.abs(e.clientX - p.ax) * 2);
      } else if (p.axis === 'v') {
        this.soft(dy > cell * 0.8);
      }
    }

    up(e, cancel) {
      const p = this.p;
      if (!p || e.pointerId !== p.id) return;
      e.preventDefault();
      this.soft(false);
      this.p = null;
      if (cancel) return;

      const t = performance.now();
      const cell = this.o.cell();
      const dx = e.clientX - p.x0, dy = e.clientY - p.y0;
      const dur = t - p.t0;
      // Geschwindigkeit der letzten ~90 ms (px pro ms)
      const h0 = p.hist[0];
      const span = Math.max(1, t - h0[0]);
      const vy = (e.clientY - h0[2]) / span;

      if (p.multi) return;
      if (!p.axis && dur < 350 && Math.hypot(dx, dy) < Math.max(12, cell * 0.5)) {
        this.act(e.clientX >= innerWidth / 2 ? 'cw' : 'ccw');
        return;
      }
      if (p.axis === 'v') {
        if (dy > cell * 1.5 && vy > 0.7) this.act('hard');
        else if (dy < -cell * 1.5 && vy < -0.5) this.act('hold');
      }
    }
  };
})();
