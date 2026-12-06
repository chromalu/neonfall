// Alles, was gezeichnet wird: Spielfeld, Steine, Seitenleisten und Effekte.
(function () {
  'use strict';
  const NF = window.NF;
  const FONT = '"Avenir Next", "Segoe UI", system-ui, -apple-system, sans-serif';

  function hexToRgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(h, a) {
    const [r, g, b] = hexToRgb(h);
    return `rgba(${r},${g},${b},${a})`;
  }
  function shade(h, amt) {
    const [r, g, b] = hexToRgb(h);
    const f = (v) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt));
    return `rgb(${f(r)},${f(g)},${f(b)})`;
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
  function hueDiff(a, b) { return ((b - a + 540) % 360) - 180; }
  function formatTime(ms) {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    const cs = Math.floor((ms % 1000) / 10);
    return `${m}:${String(s % 60).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }
  NF.formatTime = formatTime;
  const fmt = (n) => Math.floor(n).toLocaleString('de-DE');

  const POPUP_COLORS = {
    tspin: '#d77bff',
    quad: '#22e4ff',
    pc: '#ffd23a',
    combo: '#ff9b2f',
    b2b: '#ffe13a',
    plain: '#ffffff',
  };
  const CONFETTI = ['#22e4ff', '#ffe13a', '#ff3b6e', '#3dff8b', '#c64bff', '#ff9b2f', '#ffffff'];

  NF.Renderer = class Renderer {
    // opts.primary = false: zeichnet keinen Hintergrund (zweites Spielfeld im Duell)
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.primary = opts.primary !== false;
      this.region = null;   // Funktion (W, H) => {x, y, w, h} oder null = ganzer Bildschirm
      this.title = '';
      this.ctx = canvas.getContext('2d');
      this.time = 0;
      this.curHue = 275;
      this.danger = 0;
      this.dispScore = 0;
      this.scorePop = 0;
      this.baseMotion = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.3 : 1;
      this.touch = false;
      this.setOptions({});
      this.stars = Array.from({ length: 90 }, () => ({
        x: Math.random(), y: Math.random(), r: Math.random() * 1.4 + 0.3, p: Math.random() * Math.PI * 2,
      }));
      this.clearEffects();
      this.resize();
      addEventListener('resize', () => this.resize());
    }

    setOptions(o) {
      if (o.ghost != null) this.showGhost = o.ghost; else if (this.showGhost == null) this.showGhost = true;
      if (o.grid != null) this.showGrid = o.grid; else if (this.showGrid == null) this.showGrid = true;
      if (o.effects) this.fx = o.effects; else if (!this.fx) this.fx = 'full';
      this.motion = this.baseMotion * (this.fx === 'full' ? 1 : this.fx === 'reduced' ? 0.35 : 0);
      this.pmul = this.fx === 'full' ? 1 : this.fx === 'reduced' ? 0.4 : 0;
      if (o.touch != null && o.touch !== this.touch) { this.touch = o.touch; if (this.canvas) this.resize(); }
    }

    clearEffects() {
      this.particles = [];
      this.popups = [];
      this.flashes = [];
      this.trails = [];
      this.lockFlashes = [];
      this.rings = [];
      this.screenFlash = null;
      this.shake = 0;
      this.bump = 0;
      this.tilt = 0;
      this.slowmo = 0;
      this.dispScore = 0;
      this.scorePop = 0;
    }

    setRegion(fn, title = '') {
      this.region = fn;
      this.title = title;
      this.resize();
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = innerWidth, H = innerHeight;
      this.dpr = dpr; this.W = W; this.H = H;
      if (this.primary) {
        this.canvas.width = Math.round(W * dpr);
        this.canvas.height = Math.round(H * dpr);
        this.canvas.style.width = W + 'px';
        this.canvas.style.height = H + 'px';
      }
      const R = this.region ? this.region(W, H) : { x: 0, y: 0, w: W, h: H };
      this.R = R;

      // Handy im Hochformat: Feld so breit wie möglich, Hold + Werte oben, Next schmal rechts
      this.phone = !this.region && R.w / R.h < 0.62 && !this.touch;
      if (this.phone) {
        this.compact = true;
        this.pwC = 2.8;
        this.gapC = 0.3;
        const topPad = 58; // Platz für Statusleiste und Pause-Knopf
        const bottomPad = 16;
        const cellW = (R.w - 12) / (10 + this.gapC + this.pwC);
        const cellH = (R.h - topPad - bottomPad) / (20 + 3.4);
        const cell = Math.max(8, Math.floor(Math.min(cellW, cellH)));
        this.cell = cell;
        this.bw = cell * NF.COLS;
        this.bh = cell * NF.VISIBLE;
        const groupW = cell * (10 + this.gapC + this.pwC);
        this.bx = R.x + Math.round((R.w - groupW) / 2);
        this.hudY = topPad;
        const free = R.h - topPad - bottomPad - cell * 3.4 - this.bh;
        this.by = topPad + cell * 3.4 + Math.max(0, Math.round(free / 3));
        this.buildSprites();
        return;
      }

      // Platz unten für Touch-Knöpfe freihalten; im Hochformat schmalere Seitenleisten
      const reserve = this.touch ? Math.round(Math.min(H * 0.3, 240)) : 0;
      const Ha = R.h - reserve;
      this.compact = R.w / Ha < 1.0;
      this.pwC = this.compact ? 3.6 : 4.8;
      this.gapC = this.compact ? 0.45 : 0.9;
      const widthCells = 10 + 2 * (this.pwC + this.gapC) + 0.6;
      const top = this.title ? 30 : 0;
      const cell = Math.max(8, Math.floor(Math.min((Ha - top - (this.compact ? 40 : 70)) / 21, (R.w - 16) / widthCells)));
      this.cell = cell;
      this.bw = cell * NF.COLS;
      this.bh = cell * NF.VISIBLE;
      this.bx = R.x + Math.round((R.w - this.bw) / 2);
      this.by = R.y + top + Math.round((Ha - top - this.bh) / 2 + cell * 0.4);
      this.buildSprites();
    }

    // Jeder Block wird einmal vorgezeichnet (mit Leuchten) und danach nur noch kopiert.
    buildSprites() {
      this.sprites = {};
      for (const [k, c] of Object.entries(NF.COLORS)) {
        this.sprites[k] = { glow: this.makeBlock(c, true), flat: this.makeBlock(c, false) };
      }
    }

    makeBlock(color, glow) {
      const size = this.cell, dpr = this.dpr;
      const pad = Math.ceil(size * 0.6);
      const full = size + pad * 2;
      const cv = document.createElement('canvas');
      cv.width = cv.height = Math.ceil(full * dpr);
      const x = cv.getContext('2d');
      x.scale(dpr, dpr);
      const o = pad + 1, s = size - 2, r = size * 0.16;

      x.shadowColor = glow ? color : rgba(color, 0.55);
      x.shadowBlur = glow ? size * 0.6 : size * 0.22;
      const g = x.createLinearGradient(o, o, o + s, o + s);
      g.addColorStop(0, shade(color, 0.4));
      g.addColorStop(0.5, color);
      g.addColorStop(1, shade(color, -0.4));
      x.fillStyle = g;
      roundRect(x, o, o, s, s, r);
      x.fill();
      x.shadowBlur = 0;

      x.strokeStyle = 'rgba(255,255,255,0.32)';
      x.lineWidth = Math.max(1, size * 0.05);
      const i = size * 0.1;
      roundRect(x, o + i, o + i, s - i * 2, s - i * 2, r * 0.6);
      x.stroke();

      const gl = x.createLinearGradient(0, o, 0, o + s * 0.5);
      gl.addColorStop(0, 'rgba(255,255,255,0.38)');
      gl.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gl;
      roundRect(x, o + 2, o + 2, s - 4, s * 0.46, r * 0.8);
      x.fill();
      return { canvas: cv, pad };
    }

    drawBlock(type, px, py, size, glow) {
      const sp = this.sprites[type][glow ? 'glow' : 'flat'];
      const k = size / this.cell;
      const p = sp.pad * k;
      this.ctx.drawImage(sp.canvas, px - p, py - p, size + p * 2, size + p * 2);
    }

    hue(level) { return (275 + (level - 1) * 29) % 360; }

    // Rahmenfarbe: folgt dem Level, wird bei Gefahr rot
    frameHue() { return (this.curHue + hueDiff(this.curHue, 352) * this.danger + 360) % 360; }

    cellCenter(x, y) {
      return [this.bx + (x + 0.5) * this.cell, this.by + (y - NF.HIDDEN + 0.5) * this.cell];
    }

    // ---------- Effekte auslösen ----------

    popup(text, kind = 'plain', opts = {}) {
      this.popups.push({ text, color: POPUP_COLORS[kind] || kind, t: 0, dur: opts.dur || 1400, big: !!opts.big, sub: opts.sub || '' });
      if (this.popups.length > 4) this.popups.shift();
    }

    ring(x, y, r1, color, dur = 500, width = 3) {
      if (this.fx === 'off') return;
      this.rings.push({ x, y, r1, color, t: 0, dur, width });
    }

    flashScreen(color, a, dur = 300) {
      if (this.fx === 'off') return;
      this.screenFlash = { color, a, t: 0, dur };
    }

    onMove(dx) {
      const c = this.cell;
      this.tilt = Math.max(-c * 0.16, Math.min(c * 0.16, this.tilt + dx * c * 0.055 * this.motion));
    }

    onLock(d) {
      this.lockFlashes.push({ cells: d.cells, t: 0, dur: 180 });
    }

    onHardDrop(d) {
      const { cell } = this;
      this.bump = Math.min(cell * 0.35, cell * (0.06 + d.dist * 0.018)) * this.motion;

      // Lichtspuren
      const cols = {};
      d.from.forEach(([x, y]) => { cols[x] = Math.min(cols[x] ?? 99, y); });
      const bottom = {};
      d.to.forEach(([x, y]) => {
        bottom[x] = Math.max(bottom[x] ?? -1, y);
        if (cols[x] != null && cols[x] !== 99) {
          this.trails.push({ x, y0: cols[x], y1: y, color: NF.COLORS[d.type], t: 0, dur: 260 });
          cols[x] = 99;
        }
      });

      // Funken an der Aufprallkante
      if (d.dist > 0) {
        const color = NF.COLORS[d.type];
        const k = cell / 30;
        const n = Math.round(Math.min(8, 2 + Math.floor(d.dist / 3)) * this.pmul);
        for (const [xs, ys] of Object.entries(bottom)) {
          const x = +xs;
          const px = this.bx + x * cell, py = this.by + (ys - NF.HIDDEN + 1) * cell;
          for (let i = 0; i < n; i++) {
            this.particles.push({
              x: px + Math.random() * cell, y: py,
              vx: (Math.random() * 2 - 1) * 0.22 * k,
              vy: -(Math.random() * 0.22 + 0.04) * k,
              life: 0, max: 220 + Math.random() * 260,
              color: Math.random() < 0.4 ? '#ffffff' : color,
              size: cell * (0.04 + Math.random() * 0.06),
            });
          }
        }
      }
    }

    onClear(d) {
      const { bx, by, bw, cell } = this;
      let sumY = 0;
      for (const row of d.rows) {
        const sy = row.y - NF.HIDDEN;
        sumY += sy;
        this.flashes.push({ sy, t: 0, dur: 420 });
        row.cells.forEach((t, x) => {
          if (!t) return;
          const n = Math.round((3 + d.n * 2) * this.pmul);
          for (let i = 0; i < n; i++) {
            this.particles.push({
              x: bx + (x + Math.random()) * cell,
              y: by + (sy + Math.random()) * cell,
              vx: (Math.random() * 2 - 1) * 0.3 * (cell / 30) * (1 + d.n * 0.25),
              vy: -(Math.random() * 0.45 + 0.05) * (cell / 30) * (1 + d.n * 0.15),
              life: 0,
              max: 450 + Math.random() * 600,
              color: NF.COLORS[t[0]],
              size: cell * (0.06 + Math.random() * 0.12),
            });
          }
        });
      }

      // Schockwellen
      if (d.n >= 4) {
        const cy = by + (sumY / d.n + 0.5) * cell;
        this.ring(bx + bw / 2, cy, bw * 1.1, POPUP_COLORS.quad, 600, 4);
        this.ring(bx + bw / 2, cy, bw * 0.7, '#ffffff', 450, 2);
        this.flashScreen(POPUP_COLORS.quad, 0.13, 350);
      }
      if (d.tspin && d.piece) {
        const [cx, cy] = d.piece.cells.reduce((a, [x, y]) => [a[0] + x / 4, a[1] + y / 4], [0, 0]);
        const [px, py] = this.cellCenter(cx, cy);
        this.ring(px, py, cell * (d.n > 0 ? 5 : 3), POPUP_COLORS.tspin, 550, 3);
        if (d.n > 0) this.flashScreen(POPUP_COLORS.tspin, 0.1, 300);
      }

      // Perfect Clear: Zeitlupe + Konfetti
      if (d.pc) {
        this.slowmo = 900;
        this.flashScreen('#ffffff', 0.35, 600);
        this.ring(bx + bw / 2, by + this.bh / 2, Math.max(this.W, this.H), POPUP_COLORS.pc, 1100, 6);
        for (let i = 0; i < 220 * this.pmul; i++) {
          this.particles.push({
            kind: 'confetti',
            x: bx - cell * 3 + Math.random() * (bw + cell * 6),
            y: by - Math.random() * cell * 8,
            vx: (Math.random() * 2 - 1) * 0.06,
            vy: Math.random() * 0.08 + 0.03,
            life: 0, max: 2600 + Math.random() * 1600,
            color: CONFETTI[i % CONFETTI.length],
            size: cell * (0.18 + Math.random() * 0.14),
            rot: Math.random() * Math.PI, vr: (Math.random() * 2 - 1) * 0.012,
            ph: Math.random() * Math.PI * 2,
          });
        }
      }
      if (this.particles.length > 2400) this.particles.splice(0, this.particles.length - 2400);

      const sub = d.points > 0 ? '+' + fmt(d.points) : '';
      if (d.pc) this.popup('PERFECT CLEAR', 'pc', { big: true, dur: 2200 });
      if (d.label) this.popup(d.label, d.chain ? 'combo' : d.tspin ? 'tspin' : d.n === 4 ? 'quad' : 'plain', { big: d.n === 4 || !!d.chain || (d.tspin === 'full' && d.n > 0), sub });
      if (d.b2b) this.popup('BACK-TO-BACK', 'b2b');
      if (d.combo > 0) this.popup(`COMBO ×${d.combo}`, 'combo', { big: d.combo >= 5 });
      if (d.n >= 4 || d.pc) this.shake = Math.max(this.shake, cell * 0.25 * this.motion);
      else if (d.tspin && d.n > 0) this.shake = Math.max(this.shake, cell * 0.15 * this.motion);
      else if (d.combo >= 3) this.shake = Math.max(this.shake, cell * 0.06 * Math.min(d.combo, 8) * 0.3 * this.motion);
    }

    // Bombe: dunkle Kugel mit pulsierendem roten Kern
    drawBombMark(px, py) {
      const ctx = this.ctx, c = this.cell;
      const cx = px + c / 2, cy = py + c / 2;
      const pulse = 0.5 + 0.5 * Math.sin(this.time / 110);
      ctx.save();
      ctx.fillStyle = 'rgba(10,8,20,0.85)';
      ctx.beginPath();
      ctx.arc(cx, cy, c * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowColor = '#ff3b3b';
      ctx.shadowBlur = c * (0.3 + pulse * 0.5);
      ctx.fillStyle = `rgb(255,${Math.round(60 + pulse * 120)},60)`;
      ctx.beginPath();
      ctx.arc(cx, cy, c * (0.1 + pulse * 0.06), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    onBomb(d) {
      const { bx, by, cell } = this;
      const [px, py] = this.cellCenter(d.x, d.y);
      this.ring(px, py, cell * 4, '#ff5a3b', 450, 5);
      this.ring(px, py, cell * 2.5, '#ffe13a', 300, 3);
      this.flashScreen('#ff7a3b', 0.18, 300);
      this.shake = Math.max(this.shake, cell * 0.3 * this.motion);
      const k = cell / 30;
      for (const [x, y, t] of d.cells) {
        for (let i = 0; i < Math.round(10 * this.pmul); i++) {
          this.particles.push({
            x: bx + (x + Math.random()) * cell, y: by + (y - NF.HIDDEN + Math.random()) * cell,
            vx: (Math.random() * 2 - 1) * 0.5 * k, vy: -(Math.random() * 0.6) * k,
            life: 0, max: 400 + Math.random() * 500,
            color: Math.random() < 0.5 ? '#ffb03b' : (NF.COLORS[t] || '#ff5a3b'),
            size: cell * (0.06 + Math.random() * 0.14),
          });
        }
      }
      this.popup('BOOM!', '#ff7a3b', { big: true, sub: '+' + fmt(d.points) });
    }

    onGarbage() {
      this.bump = -this.cell * 0.14 * this.motion;
      this.shake = Math.max(this.shake, this.cell * 0.05 * this.motion);
    }

    onZenReset() {
      this.particles = [];
      this.lockFlashes = [];
      this.flashScreen('#ffffff', 0.3, 700);
      this.ring(this.bx + this.bw / 2, this.by + this.bh / 2, this.bh, '#3dff8b', 900, 5);
      this.popup('ZEN RESET', '#3dff8b', { big: true, dur: 1600 });
    }

    onLevelUp(level) {
      const h = this.hue(level);
      const color = `hsl(${h},90%,62%)`;
      this.ring(this.bx + this.bw / 2, this.by + this.bh / 2, Math.max(this.W, this.H) * 0.9, color, 1000, 8);
      this.flashScreen(color, 0.12, 500);
    }

    // ---------- Zeichnen ----------

    draw(game, dt, ui) {
      const ctx = this.ctx;
      this.time += dt;

      // Zeitlupe nur für Effekte, das Spiel selbst läuft normal weiter
      let edt = dt;
      if (this.slowmo > 0) { this.slowmo -= dt; edt = dt * 0.3; }

      const level = game ? game.level : 1;
      this.curHue = (this.curHue + hueDiff(this.curHue, this.hue(level)) * Math.min(1, dt / 700) + 360) % 360;
      const targetDanger = ui.danger || 0;
      this.danger += (targetDanger - this.danger) * Math.min(1, dt / 300);
      this.beat = ui.beat || 0;

      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (this.primary) this.drawBackground(level);
      if (this.title) {
        this.label(this.title, this.bx + this.bw / 2, this.by - this.cell * 1.1, ui.titleColor || '#e8e6ff', Math.max(12, this.cell * 0.55), 'center');
      }

      let ox = 0, oy = 0;
      if (this.shake > 0.1) {
        ox = (Math.random() * 2 - 1) * this.shake;
        oy = (Math.random() * 2 - 1) * this.shake;
        this.shake *= Math.exp(-dt / 90);
      } else this.shake = 0;
      oy += this.bump;
      this.bump *= Math.exp(-dt / 55);
      ox += this.tilt;
      this.tilt *= Math.exp(-dt / 75);

      ctx.save();
      // leichtes Neigen in Bewegungsrichtung, um die Unterkante des Felds
      const pivotX = this.bx + this.bw / 2, pivotY = this.by + this.bh;
      ctx.translate(pivotX + ox, pivotY + oy);
      ctx.rotate((this.tilt / this.cell) * 0.012);
      ctx.translate(-pivotX, -pivotY);
      if (game) {
        this.drawBoard(game, ui);
        this.drawPanels(game, ui, dt);
      }
      this.drawEffects(edt);
      ctx.restore();

      this.drawScreenEffects(dt);
      if (ui.countdown) this.drawCountdown(ui.countdown);
    }

    drawBackground(level) {
      const { ctx, W, H } = this;
      const t = this.time / 1000;
      const hue = this.curHue;
      const beat = this.beat;
      ctx.fillStyle = '#05040b';
      ctx.fillRect(0, 0, W, H);

      const blob = (x, y, r, h, a) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `hsla(${h},85%,50%,${a})`);
        g.addColorStop(1, `hsla(${h},85%,50%,0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      };
      const R = Math.max(W, H);
      blob(W * (0.2 + Math.sin(t * 0.13) * 0.06), H * (0.28 + Math.cos(t * 0.11) * 0.05), R * 0.6, hue, 0.15 + beat * 0.05);
      blob(W * (0.82 + Math.cos(t * 0.09) * 0.05), H * (0.78 + Math.sin(t * 0.12) * 0.05), R * 0.55, (hue + 70) % 360, 0.11 + beat * 0.04);
      if (this.danger > 0.01) blob(W / 2, H, R * 0.7, 352, 0.18 * this.danger);

      for (const s of this.stars) {
        const a = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(t * 1.3 + s.p));
        ctx.fillStyle = `rgba(220,215,255,${a})`;
        ctx.fillRect(s.x * W, s.y * H, s.r, s.r);
      }

      // Synthwave-Boden: Gitter, das mit dem Level schneller auf dich zu läuft
      const horizon = H * 0.66;
      const speed = 0.25 + Math.min(level, 20) * 0.06;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizon, W, H - horizon);
      ctx.clip();
      const fade = ctx.createLinearGradient(0, horizon, 0, H);
      fade.addColorStop(0, `hsla(${hue},90%,60%,0)`);
      fade.addColorStop(1, `hsla(${hue},90%,60%,${0.22 + beat * 0.1})`);
      ctx.strokeStyle = fade;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const cx = W / 2;
      for (let i = -14; i <= 14; i++) {
        ctx.moveTo(cx + i * W * 0.02, horizon);
        ctx.lineTo(cx + i * W * 0.16, H);
      }
      const phase = (t * speed) % 1;
      for (let i = 0; i < 12; i++) {
        const z = (i + phase) / 12;
        const y = horizon + (H - horizon) * z * z;
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    drawBoard(game, ui) {
      const { ctx, bx, by, bw, bh, cell } = this;
      const fh = this.frameHue();
      const frame = `hsl(${fh},90%,${64 + this.beat * 10}%)`;

      // Schacht
      ctx.fillStyle = 'rgba(8,7,22,0.9)';
      ctx.fillRect(bx, by, bw, bh);
      if (this.danger > 0.01) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time / 160);
        const g = ctx.createLinearGradient(0, by, 0, by + bh * 0.5);
        g.addColorStop(0, `rgba(255,40,70,${0.16 * this.danger * (0.6 + 0.4 * pulse)})`);
        g.addColorStop(1, 'rgba(255,40,70,0)');
        ctx.fillStyle = g;
        ctx.fillRect(bx, by, bw, bh * 0.5);
      }

      // Gitter
      if (this.showGrid) {
        ctx.strokeStyle = 'rgba(255,255,255,0.045)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = 1; x < NF.COLS; x++) { ctx.moveTo(bx + x * cell + 0.5, by); ctx.lineTo(bx + x * cell + 0.5, by + bh); }
        for (let y = 1; y < NF.VISIBLE; y++) { ctx.moveTo(bx, by + y * cell + 0.5); ctx.lineTo(bx + bw, by + y * cell + 0.5); }
        ctx.stroke();
      }

      const hide = ui.hideBoard;

      // Zeit-Modi: letzte 10 Sekunden groß im Hintergrund
      if (game.mode.timeLimit && !hide && !game.over) {
        const r = game.remainingTime();
        if (r > 0 && r <= 10000) {
          const frac = (r % 1000) / 1000;
          ctx.save();
          ctx.font = `800 ${bh * 0.32}px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = `rgba(255,80,110,${0.08 + frac * 0.12})`;
          ctx.fillText(String(Math.ceil(r / 1000)), bx + bw / 2, by + bh * 0.42);
          ctx.restore();
        }
      }

      // Liegende Blöcke
      if (!hide) {
        for (let y = NF.HIDDEN - 2; y < NF.ROWS; y++) {
          const row = game.board[y];
          for (let x = 0; x < NF.COLS; x++) {
            const t = row[x];
            if (!t) continue;
            const type = ui.greyFrom != null && y >= ui.greyFrom ? 'G' : t[0];
            this.drawBlock(type, bx + x * cell, by + (y - NF.HIDDEN) * cell, cell, false);
            if (t.length > 1 && type !== 'G') this.drawBombMark(bx + x * cell, by + (y - NF.HIDDEN) * cell);
          }
        }
      }

      const p = game.piece;
      const active = p && !game.over && !hide && !ui.countdown;

      // Gefahr: zeigt, wo der nächste Stein erscheinen wird
      if (active && this.danger > 0.35) {
        const next = game.nextPieces()[0];
        const blink = 0.35 + 0.35 * Math.sin(this.time / 120);
        ctx.strokeStyle = `rgba(255,60,90,${blink * this.danger})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        for (const [cx, cy] of NF.STATES[next][0]) {
          const y = NF.SPAWN_Y + 1 + cy;
          if (y < NF.HIDDEN) continue;
          roundRect(ctx, bx + (NF.SPAWN_X[next] + cx) * cell + 3, by + (y - NF.HIDDEN) * cell + 3, cell - 6, cell - 6, cell * 0.14);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      if (active) {
        const color = NF.COLORS[p.type];
        // Ghost
        const gy = game.ghostY();
        ctx.lineWidth = Math.max(1.5, cell * 0.07);
        for (const [x, y] of this.showGhost ? game.cellsOf(p, gy) : []) {
          if (y < NF.HIDDEN) continue;
          const px = bx + x * cell, py = by + (y - NF.HIDDEN) * cell;
          ctx.fillStyle = rgba(color, 0.1);
          ctx.strokeStyle = rgba(color, 0.55);
          roundRect(ctx, px + 3, py + 3, cell - 6, cell - 6, cell * 0.14);
          ctx.fill();
          ctx.stroke();
        }
        // Aktiver Stein – wird blasser, je näher er am Festsetzen ist
        const lp = game.lockProgress();
        for (const [x, y] of game.cellsOf(p)) {
          ctx.globalAlpha = (y < NF.HIDDEN ? 0.55 : 1) * (1 - lp * 0.45);
          this.drawBlock(p.type, bx + x * cell, by + (y - NF.HIDDEN) * cell, cell, true);
        }
        if (p.bomb >= 0) {
          const [x, y] = game.cellsOf(p)[p.bomb];
          this.drawBombMark(bx + x * cell, by + (y - NF.HIDDEN) * cell);
        }
        ctx.globalAlpha = 1;
      }

      // Rahmen (pulsiert mit dem Bass)
      ctx.save();
      ctx.shadowColor = frame;
      ctx.shadowBlur = cell * (0.6 + this.beat * 0.9 + this.danger * 0.4);
      ctx.strokeStyle = frame;
      ctx.lineWidth = 2 + this.beat * 1.5;
      ctx.strokeRect(bx - 2, by - 2, bw + 4, bh + 4);
      ctx.restore();
    }

    label(text, x, y, color = '#8f89bd', size = this.cell * 0.4, align = 'left') {
      const ctx = this.ctx;
      size = Math.max(size, 9);
      ctx.font = `600 ${size}px ${FONT}`;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = 'alphabetic';
      if ('letterSpacing' in ctx) ctx.letterSpacing = `${size * 0.18}px`;
      ctx.fillText(text, x, y);
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    }

    value(text, x, y, size = this.cell * 0.85, align = 'left', color = '#ffffff') {
      const ctx = this.ctx;
      size = Math.max(size, 12);
      ctx.font = `700 ${size}px ${FONT}`;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.fillText(text, x, y);
    }

    box(x, y, w, h) {
      const ctx = this.ctx;
      ctx.fillStyle = 'rgba(14,11,34,0.78)';
      ctx.strokeStyle = 'rgba(190,140,255,0.25)';
      ctx.lineWidth = 1;
      roundRect(ctx, x, y, w, h, this.cell * 0.25);
      ctx.fill();
      ctx.stroke();
    }

    drawMini(type, cx, cy, size, alpha = 1) {
      const cells = NF.STATES[type][0];
      const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
      const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
      const ox = cx - ((maxx - minx + 1) * size) / 2 - minx * size;
      const oy = cy - ((maxy - miny + 1) * size) / 2 - miny * size;
      this.ctx.globalAlpha = alpha;
      for (const [x, y] of cells) this.drawBlock(type, ox + x * size, oy + y * size, size, false);
      this.ctx.globalAlpha = 1;
    }

    statRows(game) {
      const m = game.mode;
      const pps = game.time > 0 ? (game.stats.pieces / (game.time / 1000)).toFixed(2) : '0.00';
      const score = fmt(this.dispScore);
      if (m.goalLines) {
        return [['ZEIT', formatTime(game.time), 'big'], ['REIHEN', `${Math.min(game.lines, m.goalLines)} / ${m.goalLines}`],
          ['STEINE/S', pps], ['PUNKTE', score, 'score']];
      }
      if (m.timeLimit) {
        const r = game.remainingTime();
        return [['RESTZEIT', formatTime(r), r <= 10000 ? 'warn' : 'big'], ['PUNKTE', score, 'score'],
          ['REIHEN', String(game.lines)], ['STEINE/S', pps]];
      }
      if (m.versus) {
        return [['GESENDET', String(game.stats.sent), 'big'], ['EMPFANGEN', String(game.stats.received)],
          ['REIHEN', String(game.lines)], ['STEINE/S', pps]];
      }
      if (m.noGameOver) {
        return [['REIHEN', String(game.lines), 'big'], ['PUNKTE', score, 'score'], ['ZEIT', formatTime(game.time)], ['STEINE/S', pps]];
      }
      return [['PUNKTE', score, 'score'], ['LEVEL', String(game.level)], ['REIHEN', String(game.lines)],
        ['ZEIT', formatTime(game.time)], ['STEINE/S', pps]];
    }

    progress(game) {
      const m = game.mode;
      if (m.goalLines) return Math.min(1, game.lines / m.goalLines);
      if (m.timeLimit) return game.remainingTime() / m.timeLimit;
      if (m.levelUp) return (game.lines % NF.LINES_PER_LEVEL) / NF.LINES_PER_LEVEL;
      return null;
    }

    drawPanels(game, ui, dt) {
      if (this.phone) { this.drawPanelsPhone(game, ui, dt); return; }
      const { ctx, bx, by, bw, cell } = this;
      const pw = cell * this.pwC;
      const gap = cell * this.gapC;
      const sk = this.compact ? 0.8 : 1;
      const mini = Math.min(cell * 0.85, pw / 4.4);
      const hide = ui.hideBoard;

      // Punkte zählen sichtbar hoch
      if (game.score < this.dispScore) this.dispScore = game.score;
      const diff = game.score - this.dispScore;
      if (diff > 0) {
        if (diff >= 100 && this.scorePop < 0.5) this.scorePop = 1;
        this.dispScore += Math.max(1, diff * Math.min(1, dt / 140));
        if (this.dispScore > game.score) this.dispScore = game.score;
      }
      this.scorePop *= Math.exp(-dt / 220);

      // HOLD (links oben)
      const lx = bx - gap - pw;
      this.label('HOLD', lx + cell * 0.3, by + cell * 0.45, '#8f89bd', cell * 0.4 * sk);
      this.box(lx, by + cell * 0.75, pw, cell * 3.2);
      if (game.hold && !hide) {
        this.drawMini(game.hold, lx + pw / 2, by + cell * 2.35, mini, game.holdUsed ? 0.3 : 1);
      }
      // Modus-Name
      this.label(game.mode.name.toUpperCase(), lx + cell * 0.3, by + cell * 4.55, `hsl(${this.curHue},90%,70%)`, cell * 0.34 * sk);

      // Statistik (links unten)
      const rows = this.statRows(game);
      const rx0 = bx - gap;
      const sy0 = by + this.bh - rows.length * cell * 1.55 + cell * 0.6;
      let sy = sy0;
      rows.forEach(([k, v, style], i) => {
        this.label(k, rx0, sy, style === 'warn' ? '#ff6b8a' : '#8f89bd', cell * 0.36 * sk, 'right');
        const vy = sy + cell * 0.82 * sk + cell * 0.1;
        if (style === 'score') {
          const sc = 1 + this.scorePop * 0.22;
          ctx.save();
          ctx.translate(rx0, vy);
          ctx.scale(sc, sc);
          const col = this.scorePop > 0.05 ? `rgb(255,${Math.round(255 - this.scorePop * 45)},${Math.round(255 - this.scorePop * 200)})` : '#ffffff';
          this.value(v, 0, 0, cell * 0.78 * sk, 'right', col);
          ctx.restore();
        } else if (style === 'warn') {
          const pulse = 0.5 + 0.5 * Math.sin(this.time / 90);
          this.value(v, rx0, vy, cell * 0.82 * sk * (1 + pulse * 0.06), 'right', `rgb(255,${Math.round(80 + pulse * 60)},${Math.round(110 + pulse * 40)})`);
        } else {
          this.value(v, rx0, vy, cell * (style === 'big' ? 0.78 : 0.66) * sk, 'right');
        }
        // Fortschrittsbalken unter der ersten (bzw. Level-)Zeile
        if (i === (game.mode.levelUp ? 1 : 0)) {
          const prog = this.progress(game);
          if (prog != null) {
            const bwid = cell * 2.6 * sk;
            const barY = sy + cell * 1.08;
            ctx.fillStyle = 'rgba(255,255,255,0.08)';
            ctx.fillRect(rx0 - bwid, barY, bwid, 3);
            ctx.fillStyle = style === 'warn' ? '#ff4d6d' : `hsl(${this.curHue},90%,64%)`;
            ctx.fillRect(rx0 - bwid * prog, barY, bwid * prog, 3);
            if (ui.race && ui.race.frac != null) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(rx0 - bwid * Math.min(1, ui.race.frac) - 1, barY - 3, 2, 9);
            }
          }
        }
        sy += cell * 1.55;
      });
      if (game.combo > 0 && !hide) {
        this.label(`COMBO ×${game.combo}`, rx0, by + cell * 5.5, POPUP_COLORS.combo, cell * 0.42 * sk, 'right');
      }
      if (game.b2b && !hide) {
        this.label('B2B', rx0, by + cell * 6.2, POPUP_COLORS.b2b, cell * 0.42 * sk, 'right');
      }

      // Survival: Anzeige, wann die nächste Müll-Reihe kommt
      if (game.mode.garbage && !hide) {
        const prog = game.garbageProgress();
        const x = bx - 10;
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x, by, 5, this.bh);
        const warn = prog > 0.85 && Math.sin(this.time / 70) > 0;
        ctx.fillStyle = warn ? '#ff4d6d' : `rgba(${Math.round(93 + prog * 162)},${Math.round(99 - prog * 40)},${Math.round(128 - prog * 30)},0.95)`;
        ctx.fillRect(x, by + this.bh * (1 - prog), 5, this.bh * prog);
      }

      // Duell: eingehender Müll als roter Balken
      if (game.mode.versus && !hide) {
        const pend = game.pendingLines();
        const x = bx - 10;
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x, by, 5, this.bh);
        if (pend > 0) {
          const h = Math.min(this.bh, pend * cell);
          const blink = pend >= 6 && Math.sin(this.time / 80) > 0;
          ctx.fillStyle = blink ? '#ffffff' : '#ff3b5c';
          ctx.shadowColor = '#ff3b5c';
          ctx.shadowBlur = 10;
          ctx.fillRect(x, by + this.bh - h, 5, h);
          ctx.shadowBlur = 0;
        }
      }

      // Ghost-Rennen gegen den eigenen Rekord
      if (ui.race && !hide) {
        this.label('VS. REKORD', rx0, sy0 - cell * 1.25, '#8f89bd', cell * 0.34 * sk, 'right');
        this.value(ui.race.text, rx0, sy0 - cell * 0.45, cell * 0.6 * sk, 'right', ui.race.color);
      }

      // NEXT (rechts)
      const rx = bx + bw + gap;
      this.label('NEXT', rx + cell * 0.3, by + cell * 0.45, '#8f89bd', cell * 0.4 * sk);
      this.box(rx, by + cell * 0.75, pw, cell * 14.2);
      if (!hide) {
        const next = game.nextPieces();
        let ny = by + cell * 2.35;
        next.forEach((t, i) => {
          const s = i === 0 ? mini : mini * 0.8;
          this.drawMini(t, rx + pw / 2, ny, s, i === 0 ? 1 : 0.85);
          ny += i === 0 ? cell * 3.0 : cell * 2.6;
        });
      }
    }

    // Handy-Layout: oben Hold + Werte, rechts schmale Next-Spalte
    drawPanelsPhone(game, ui, dt) {
      const { ctx, bx, by, bw, cell } = this;
      const hide = ui.hideBoard;
      if (game.score < this.dispScore) this.dispScore = game.score;
      if (game.score > this.dispScore) {
        this.dispScore += Math.max(1, (game.score - this.dispScore) * Math.min(1, dt / 140));
        if (this.dispScore > game.score) this.dispScore = game.score;
      }
      const pw = cell * this.pwC, gap = cell * this.gapC;
      const rightEdge = bx + bw + gap + pw;
      const hudTop = by - cell * 3.3;

      // HOLD oben links
      const hw = cell * 3.1, hh = cell * 2.7;
      this.box(bx, hudTop, hw, hh);
      this.label('HOLD', bx + cell * 0.25, hudTop + cell * 0.6, '#8f89bd', cell * 0.32);
      if (game.hold && !hide) this.drawMini(game.hold, bx + hw / 2, hudTop + hh * 0.62, cell * 0.55, game.holdUsed ? 0.3 : 1);

      // Werte in zwei Reihen daneben
      const rows = this.statRows(game).slice(0, 4);
      const sx = bx + hw + cell * 0.4;
      const colW = (rightEdge - sx) / 2;
      rows.forEach(([k, v, style], i) => {
        const x = sx + (i % 2) * colW;
        const y = hudTop + Math.floor(i / 2) * cell * 1.45;
        this.label(k, x, y + cell * 0.45, style === 'warn' ? '#ff6b8a' : '#8f89bd', cell * 0.3);
        const col = style === 'warn' ? '#ff6b8a' : '#ffffff';
        this.value(v, x, y + cell * 1.15, cell * (style === 'score' || style === 'big' ? 0.62 : 0.52), 'left', col);
      });

      // Fortschritt als dünne Linie direkt über dem Feld
      const prog = this.progress(game);
      if (prog != null) {
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(bx, by - 6, bw, 3);
        ctx.fillStyle = `hsl(${this.curHue},90%,64%)`;
        ctx.fillRect(bx, by - 6, bw * prog, 3);
        if (ui.race && ui.race.frac != null) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(bx + bw * Math.min(1, ui.race.frac) - 1, by - 9, 2, 9);
        }
      }

      // NEXT rechts
      const rx = bx + bw + gap;
      this.box(rx, by, pw, cell * 11.6);
      this.label('NEXT', rx + pw / 2, by + cell * 0.6, '#8f89bd', cell * 0.3, 'center');
      if (!hide) {
        let ny = by + cell * 2.1;
        game.nextPieces().forEach((t, i) => {
          this.drawMini(t, rx + pw / 2, ny, cell * (i === 0 ? 0.6 : 0.48), i === 0 ? 1 : 0.85);
          ny += cell * (i === 0 ? 2.5 : 2.1);
        });
      }

      // Combo / B2B / Rennen unter Next
      let ty = by + cell * 12.6;
      if (game.combo > 0 && !hide) { this.label(`COMBO ×${game.combo}`, rx + pw / 2, ty, POPUP_COLORS.combo, cell * 0.32, 'center'); ty += cell * 0.8; }
      if (game.b2b && !hide) { this.label('B2B', rx + pw / 2, ty, POPUP_COLORS.b2b, cell * 0.36, 'center'); ty += cell * 0.8; }
      if (ui.race && !hide) {
        this.label('REKORD', rx + pw / 2, ty, '#8f89bd', cell * 0.28, 'center');
        this.value(ui.race.text, rx + pw / 2, ty + cell * 0.7, cell * 0.42, 'center', ui.race.color);
      }

      // Survival: nächste Müll-Reihe
      if (game.mode.garbage && !hide) {
        const g = game.garbageProgress();
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(rx, by + this.bh - cell * 6, 5, cell * 6);
        ctx.fillStyle = g > 0.85 && Math.sin(this.time / 70) > 0 ? '#ff4d6d' : '#c26bff';
        ctx.fillRect(rx, by + this.bh - cell * 6 * g, 5, cell * 6 * g);
      }
    }

    drawEffects(dt) {
      const { ctx, bx, by, bw, cell } = this;

      // Lichtspur beim Hard Drop
      for (const tr of this.trails) tr.t += dt;
      this.trails = this.trails.filter((tr) => tr.t < tr.dur);
      for (const tr of this.trails) {
        const a = 1 - tr.t / tr.dur;
        const top = by + (tr.y0 - NF.HIDDEN) * cell;
        const bot = by + (tr.y1 - NF.HIDDEN) * cell;
        if (bot <= top) continue;
        const g = ctx.createLinearGradient(0, top, 0, bot);
        g.addColorStop(0, rgba(tr.color, 0));
        g.addColorStop(1, rgba(tr.color, 0.45 * a));
        ctx.fillStyle = g;
        const w = cell * (0.8 - 0.4 * (tr.t / tr.dur));
        ctx.fillRect(bx + tr.x * cell + (cell - w) / 2, Math.max(top, by), w, bot - Math.max(top, by));
      }

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Aufleuchten beim Festsetzen
      for (const f of this.lockFlashes) f.t += dt;
      this.lockFlashes = this.lockFlashes.filter((f) => f.t < f.dur);
      for (const f of this.lockFlashes) {
        ctx.fillStyle = `rgba(255,255,255,${0.45 * (1 - f.t / f.dur)})`;
        for (const [x, y] of f.cells) {
          if (y < NF.HIDDEN) continue;
          roundRect(ctx, bx + x * cell + 1, by + (y - NF.HIDDEN) * cell + 1, cell - 2, cell - 2, cell * 0.16);
          ctx.fill();
        }
      }

      // Aufblitzen gelöschter Reihen
      for (const f of this.flashes) f.t += dt;
      this.flashes = this.flashes.filter((f) => f.t < f.dur);
      for (const f of this.flashes) {
        const k = f.t / f.dur;
        const a = (1 - k) * 0.9;
        const grow = cell * 0.35 * k;
        const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
        g.addColorStop(0, `rgba(255,255,255,${a * 0.2})`);
        g.addColorStop(0.5, `rgba(255,255,255,${a})`);
        g.addColorStop(1, `rgba(255,255,255,${a * 0.2})`);
        ctx.fillStyle = g;
        ctx.fillRect(bx - grow, by + f.sy * cell + cell * 0.5 * k, bw + grow * 2, cell * (1 - k));
      }

      // Schockwellen
      for (const r of this.rings) r.t += dt;
      this.rings = this.rings.filter((r) => r.t < r.dur);
      for (const r of this.rings) {
        const k = r.t / r.dur;
        const e = 1 - Math.pow(1 - k, 3);
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = r.width * (1 - k * 0.6);
        ctx.beginPath();
        ctx.arc(r.x, r.y, Math.max(1, r.r1 * e), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Partikel
      const grav = 0.0011 * (cell / 30);
      for (const p of this.particles) {
        p.life += dt;
        if (p.kind === 'confetti') {
          p.vy = Math.min(p.vy + grav * 0.12 * dt, 0.16 * (cell / 30));
          p.vx += Math.sin(p.life * 0.004 + p.ph) * 0.0006 * dt;
          p.vx *= 0.985;
          p.rot += p.vr * dt;
        } else {
          p.vy += grav * dt;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      this.particles = this.particles.filter((p) => p.life < p.max);
      for (const p of this.particles) {
        const a = p.kind === 'confetti' ? Math.min(1, (p.max - p.life) / 600) : 1 - p.life / p.max;
        if (p.kind === 'confetti') {
          ctx.save();
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = a;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.scale(1, Math.cos(p.life * 0.008 + p.ph)); // flattern
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
          ctx.restore();
        } else {
          ctx.fillStyle = rgba(p.color, a);
          ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        }
      }
      ctx.restore();

      // Text-Popups
      for (const p of this.popups) p.t += dt;
      this.popups = this.popups.filter((p) => p.t < p.dur);
      let y = by + this.bh * 0.3;
      for (const p of this.popups) {
        const intro = Math.min(1, p.t / 140);
        const scale = 1 + (1 - intro) * 0.5;
        const a = Math.min(1, (p.dur - p.t) / 350) * intro;
        const size = cell * (p.big ? 0.95 : 0.7);
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(bx + bw / 2, y - (p.t / p.dur) * cell * 0.6);
        ctx.scale(scale, scale);
        ctx.font = `800 ${size}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if ('letterSpacing' in ctx) ctx.letterSpacing = `${size * 0.08}px`;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = cell * 0.6;
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, 0, 0);
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fff';
        ctx.globalAlpha = a * 0.85;
        ctx.fillText(p.text, 0, 0);
        if (p.sub) {
          ctx.font = `700 ${size * 0.55}px ${FONT}`;
          ctx.fillStyle = p.color;
          ctx.fillText(p.sub, 0, size * 0.85);
        }
        ctx.restore();
        y += cell * (p.big ? 1.6 : 1.25);
      }
    }

    // Effekte über den ganzen Bildschirm (ohne Wackeln)
    drawScreenEffects(dt) {
      const { ctx } = this;
      const { x: RX, y: RY, w: W, h: H } = this.R;
      ctx.save();
      ctx.beginPath();
      ctx.rect(RX, RY, W, H);
      ctx.clip();
      ctx.translate(RX, RY);
      this.drawScreenEffectsInner(dt, W, H);
      ctx.restore();
    }

    drawScreenEffectsInner(dt, W, H) {
      const { ctx } = this;

      if (this.screenFlash) {
        const f = this.screenFlash;
        f.t += dt;
        if (f.t >= f.dur) this.screenFlash = null;
        else {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = f.a * (1 - f.t / f.dur);
          ctx.fillStyle = f.color;
          ctx.fillRect(0, 0, W, H);
          ctx.restore();
        }
      }

      // Gefahr: roter, pulsierender Rand
      if (this.danger > 0.01) {
        const pulse = 0.55 + 0.45 * this.beat;
        const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
        g.addColorStop(0, 'rgba(255,20,60,0)');
        g.addColorStop(1, `rgba(255,20,60,${0.42 * this.danger * pulse})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
    }

    drawCountdown(cd) {
      const { ctx, bx, by, bw, bh, cell } = this;
      const k = cd.progress; // 0..1 innerhalb der Zahl
      const size = cell * 3 * (1.25 - 0.25 * Math.min(1, k * 4));
      ctx.save();
      ctx.globalAlpha = 1 - k * 0.7;
      ctx.font = `800 ${size}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = '#c64bff';
      ctx.shadowBlur = cell;
      ctx.fillStyle = '#fff';
      ctx.fillText(cd.text, bx + bw / 2, by + bh / 2);
      ctx.restore();
    }
  };
})();
