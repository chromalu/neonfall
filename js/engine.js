// Die eigentliche Spiellogik – unabhängig von Grafik, Sound und Tastatur.
(function () {
  'use strict';
  const NF = window.NF;
  const { COLS, ROWS, HIDDEN } = NF;

  const LINE_LABELS = ['', 'SINGLE', 'DOUBLE', 'TRIPLE', 'QUAD'];
  const NUM_LABELS = ['', ' SINGLE', ' DOUBLE', ' TRIPLE'];

  NF.Game = class Game {
    constructor(opts = {}) {
      this.mode = NF.MODES[opts.mode] || NF.MODES.marathon;
      this.startLevel = this.mode.startLevel ? opts.startLevel || 1 : 1;
      this.sdf = opts.sdf || NF.SOFT_DROP_FACTOR; // Infinity = sofort nach unten
      if (opts.seed != null) this.seed = opts.seed >>> 0;
      else if (this.mode.daily) this.seed = NF.seedFromString('neonfall-' + NF.todayKey());
      else this.seed = (Math.random() * 2 ** 32) >>> 0;
      this.listeners = {};
      this.reset();
    }

    on(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
    emit(ev, data) { (this.listeners[ev] || []).forEach((fn) => fn(data)); }

    reset() {
      this.board = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
      this.bag = new NF.Bag(this.seed);
      this.hold = null;
      this.holdUsed = false;
      this.score = 0;
      this.lines = 0;
      this.level = this.startLevel;
      this.combo = -1;
      this.b2b = false;
      this.time = 0;
      this.over = false;
      this.finished = false;
      this.endReason = null;
      this.softDrop = false;
      this.garbageTimer = 0;
      this.garbageRand = NF.mulberry32(this.seed ^ 0x9e3779b9);
      this.garbageHole = Math.floor(this.garbageRand() * COLS);
      this.zenResets = 0;
      this.bombRand = NF.mulberry32(this.seed ^ 0x51ed27);
      this.pending = [];   // eingehender Müll im Duell: [{ n }]
      this.gravityAcc = 0;
      this.stats = { pieces: 0, singles: 0, doubles: 0, triples: 0, quads: 0, tspins: 0, perfect: 0, maxCombo: 0, sent: 0, received: 0, bombs: 0, chains: 0 };
      this.piece = null;
      this.spawn(this.bag.next());
    }

    // ---------- Hilfsfunktionen ----------

    collides(type, rot, x, y) {
      for (const [cx, cy] of NF.STATES[type][rot]) {
        const bx = x + cx, by = y + cy;
        if (bx < 0 || bx >= COLS || by >= ROWS) return true;
        if (by >= 0 && this.board[by][bx]) return true;
      }
      return false;
    }

    cellsOf(p, y = p.y) {
      return NF.STATES[p.type][p.rot].map(([cx, cy]) => [p.x + cx, y + cy]);
    }

    onGround() {
      const p = this.piece;
      return !!p && this.collides(p.type, p.rot, p.x, p.y + 1);
    }

    ghostY() {
      const p = this.piece;
      let y = p.y;
      while (!this.collides(p.type, p.rot, p.x, y + 1)) y++;
      return y;
    }

    gravityMs() {
      const l = Math.min(this.level, 20);
      return Math.pow(0.8 - (l - 1) * 0.007, l - 1) * 1000;
    }

    nextPieces() { return this.bag.peek(NF.NEXT_COUNT); }

    // Höhe des Stapels in Reihen (0 = leer, 20 = bis oben voll)
    stackHeight() {
      for (let y = 0; y < ROWS; y++) {
        if (this.board[y].some(Boolean)) return ROWS - y;
      }
      return 0;
    }

    // Restzeit bei Zeit-Modi (ms), sonst null
    remainingTime() {
      return this.mode.timeLimit ? Math.max(0, this.mode.timeLimit - this.time) : null;
    }

    garbageInterval() {
      return Math.max(1600, 8000 - (this.level - 1) * 550);
    }

    garbageProgress() {
      return this.mode.garbage ? Math.min(1, this.garbageTimer / this.garbageInterval()) : 0;
    }

    lockProgress() { return this.onGround() ? Math.min(1, this.lockTimer / NF.LOCK_DELAY) : 0; }

    // ---------- Neuer Stein ----------

    spawn(type) {
      const p = { type, rot: 0, x: NF.SPAWN_X[type], y: NF.SPAWN_Y, bomb: -1 };
      if (this.mode.bombs && this.bombRand() < 0.2) p.bomb = Math.floor(this.bombRand() * 4);
      this.piece = p;
      this.lockTimer = 0;
      this.moveResets = 0;
      this.lowestY = p.y;
      this.gravityAcc = 0;
      this.lastRotate = false;
      this.lastKickTST = false;

      if (this.collides(p.type, p.rot, p.x, p.y)) {
        if (this.topOut('blockout')) return;
      }
      // Sofort eine Reihe nach unten, damit der Stein sichtbar wird.
      if (!this.collides(p.type, p.rot, p.x, p.y + 1)) { p.y++; this.lowestY = p.y; }
      this.emit('spawn', { type });
    }

    // Nach jeder erfolgreichen Bewegung oder Drehung: Lock-Timer verwalten.
    afterMove(wasGround) {
      const p = this.piece;
      if (p.y > this.lowestY) {
        this.lowestY = p.y;
        this.moveResets = 0;
        this.lockTimer = 0;
        return;
      }
      if (wasGround || this.onGround()) {
        if (this.moveResets < NF.MAX_RESETS) {
          this.moveResets++;
          this.lockTimer = 0;
        }
      }
    }

    // ---------- Aktionen ----------

    move(dx) {
      const p = this.piece;
      if (this.over || !p) return false;
      if (this.collides(p.type, p.rot, p.x + dx, p.y)) return false;
      const wasGround = this.onGround();
      p.x += dx;
      this.lastRotate = false;
      this.afterMove(wasGround);
      this.emit('move', { dx });
      return true;
    }

    rotate(dir) {
      const p = this.piece;
      if (this.over || !p) return false;
      if (p.type === 'O') { this.emit('rotate', { kick: 0 }); return true; }
      const from = p.rot;
      const to = (from + dir + 4) % 4;
      const table = dir === 2 ? NF.KICKS_180 : p.type === 'I' ? NF.KICKS_I : NF.KICKS_JLSTZ;
      const kicks = table['' + from + to];
      for (let i = 0; i < kicks.length; i++) {
        const nx = p.x + kicks[i][0];
        const ny = p.y - kicks[i][1];
        if (!this.collides(p.type, to, nx, ny)) {
          const wasGround = this.onGround();
          p.x = nx; p.y = ny; p.rot = to;
          this.lastRotate = true;
          this.lastKickTST = dir !== 2 && i === 4;
          this.afterMove(wasGround);
          this.emit('rotate', { kick: i });
          return true;
        }
      }
      this.emit('rotatefail');
      return false;
    }

    stepDown() {
      const p = this.piece;
      if (this.collides(p.type, p.rot, p.x, p.y + 1)) return false;
      p.y++;
      this.lastRotate = false;
      if (p.y > this.lowestY) {
        this.lowestY = p.y;
        this.moveResets = 0;
        this.lockTimer = 0;
      }
      return true;
    }

    hardDrop() {
      const p = this.piece;
      if (this.over || !p) return;
      const from = this.cellsOf(p);
      const gy = this.ghostY();
      const dist = gy - p.y;
      if (dist > 0) { p.y = gy; this.lastRotate = false; }
      this.score += dist * 2;
      this.emit('harddrop', { type: p.type, from, to: this.cellsOf(p), dist });
      this.lock(true);
    }

    holdPiece() {
      if (this.over || !this.piece || this.holdUsed) return;
      const current = this.piece.type;
      const next = this.hold;
      this.hold = current;
      this.holdUsed = true;
      this.emit('hold', { type: current });
      this.spawn(next || this.bag.next());
    }

    // ---------- Zeit ----------

    update(dt) {
      if (this.over || !this.piece) return;
      this.time += dt;

      if (this.mode.timeLimit && this.time >= this.mode.timeLimit) {
        this.time = this.mode.timeLimit;
        this.finish('time');
        return;
      }

      if (this.mode.versus) {
        const lv = Math.min(12, 1 + Math.floor(this.time / 40000));
        if (lv > this.level) { this.level = lv; this.emit('levelup', { level: lv }); }
        const ot = this.overtime();
        if (ot > (this.otShown || 0)) { this.otShown = ot; this.emit('overtime', { level: ot }); }
        // In der Verlängerung steigt bei beiden regelmäßig eine Müllreihe hoch
        if (ot > 0) {
          this.otTimer = (this.otTimer || 0) + dt;
          if (this.otTimer >= 12000 - 2000 * ot) {
            this.otTimer = 0;
            this.addGarbage(1);
            if (this.over) return;
          }
        }
      }

      if (this.mode.garbage) {
        this.garbageTimer += dt;
        if (this.garbageTimer >= this.garbageInterval()) {
          this.garbageTimer = 0;
          this.addGarbage(1);
          if (this.over) return;
        }
      }

      if (this.onGround()) {
        this.gravityAcc = 0;
        this.lockTimer += dt;
        if (this.lockTimer >= NF.LOCK_DELAY || this.moveResets >= NF.MAX_RESETS) this.lock(false);
        return;
      }

      if (this.softDrop && this.sdf === Infinity) {
        while (this.stepDown()) { this.score += 1; }
        this.emit('softdrop');
        return;
      }

      let g = this.gravityMs();
      if (this.softDrop) g = Math.min(g, g / this.sdf);
      this.gravityAcc += dt;
      while (this.gravityAcc >= g) {
        this.gravityAcc -= g;
        if (!this.stepDown()) { this.gravityAcc = 0; break; }
        if (this.softDrop) { this.score += 1; this.emit('softdrop'); }
      }
    }

    // ---------- Festsetzen, Reihen, Punkte ----------

    detectTSpin() {
      const p = this.piece;
      if (p.type !== 'T' || !this.lastRotate) return null;
      const cx = p.x + 1, cy = p.y + 1;
      const occ = (x, y) => x < 0 || x >= COLS || y >= ROWS || (y >= 0 && !!this.board[y][x]);
      // Ecken: oben-links, oben-rechts, unten-rechts, unten-links
      const c = [occ(cx - 1, cy - 1), occ(cx + 1, cy - 1), occ(cx + 1, cy + 1), occ(cx - 1, cy + 1)];
      const count = c.filter(Boolean).length;
      if (count < 3) return null;
      const front = [[0, 1], [1, 2], [2, 3], [3, 0]][p.rot];
      if ((c[front[0]] && c[front[1]]) || this.lastKickTST) return 'full';
      return 'mini';
    }

    lock(hard) {
      const p = this.piece;
      const cells = this.cellsOf(p);
      const tspin = this.detectTSpin();

      cells.forEach(([x, y], i) => { this.board[y][x] = i === p.bomb ? p.type + '*' : p.type; });
      this.stats.pieces++;
      this.emit('lock', { type: p.type, cells, hard });

      // Volle Reihen finden und entfernen
      const full = [];
      for (let y = 0; y < ROWS; y++) if (this.board[y].every(Boolean)) full.push(y);
      const rows = full.map((y) => ({ y, cells: this.board[y].slice() }));
      const bombs = [];
      for (const y of full) this.board[y].forEach((c, x) => { if (c && c.length > 1) bombs.push([x, y]); });
      if (full.length) {
        this.board = this.board.filter((row) => !row.every(Boolean));
        while (this.board.length < ROWS) this.board.unshift(Array(COLS).fill(null));
      }
      const n = full.length;
      const pc = n > 0 && this.board.every((row) => row.every((c) => !c));

      // Punkte
      const lvl = this.level;
      let base = 0, label = '', difficult = false;
      if (tspin === 'full') {
        base = [400, 800, 1200, 1600][n];
        label = 'T-SPIN' + NUM_LABELS[n];
        difficult = n > 0;
      } else if (tspin === 'mini') {
        base = [100, 200, 400][Math.min(n, 2)];
        label = 'MINI T-SPIN' + NUM_LABELS[n];
        difficult = n > 0;
      } else {
        base = [0, 100, 300, 500, 800][n];
        label = LINE_LABELS[n];
        difficult = n === 4;
      }

      let b2bBonus = false;
      if (n > 0) {
        if (difficult) {
          if (this.b2b) { base *= 1.5; b2bBonus = true; }
          this.b2b = true;
        } else {
          this.b2b = false;
        }
      }
      let points = base * lvl;

      if (n > 0) {
        this.combo++;
        if (this.combo > 0) points += 50 * this.combo * lvl;
        this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
      } else {
        this.combo = -1;
      }

      if (pc) {
        points += (n === 4 && b2bBonus ? 3200 : [0, 800, 1200, 1800, 2000][n]) * lvl;
        this.stats.perfect++;
      }

      this.score += points;
      if (n === 1) this.stats.singles++;
      if (n === 2) this.stats.doubles++;
      if (n === 3) this.stats.triples++;
      if (n === 4) this.stats.quads++;
      if (tspin) this.stats.tspins++;

      if (n > 0 || tspin) {
        this.emit('clear', {
          rows, n, tspin, pc, b2b: b2bBonus,
          combo: n > 0 ? this.combo : -1,
          points, label,
          piece: { type: p.type, cells },
        });
      }

      // Bomben explodieren
      for (const [bx, by] of bombs) this.explode(bx, by + full.filter((r) => r > by).length - 0, full);

      // Kaskade: lose Blöcke fallen nach, evtl. Kettenreaktion
      let extra = 0;
      if (n > 0 && this.mode.cascade) extra = this.cascade();

      // Duell: Angriff berechnen, eigenen Müll damit zuerst abbauen
      if (this.mode.versus && n > 0) {
        let att = this.attackFor(n, tspin, b2bBonus, this.combo, pc) + this.overtime();
        while (att > 0 && this.pending.length) {
          const c = Math.min(att, this.pending[0].n);
          this.pending[0].n -= c;
          att -= c;
          if (this.pending[0].n <= 0) this.pending.shift();
        }
        if (att > 0) {
          this.stats.sent += att;
          this.emit('attack', { lines: att });
        }
      }

      // Level
      if (n + extra > 0) {
        this.lines += n + extra;
        if (this.mode.goalLines && this.lines >= this.mode.goalLines) {
          this.finish('goal');
          return;
        }
      }
      if (n + extra > 0 && this.mode.levelUp) {
        const newLevel = Math.max(this.startLevel, Math.floor(this.lines / NF.LINES_PER_LEVEL) + 1);
        if (newLevel > this.level) {
          this.level = newLevel;
          this.emit('levelup', { level: newLevel });
        }
      }

      // Stein komplett über dem sichtbaren Feld festgesetzt = verloren
      if (n === 0 && cells.every(([, y]) => y < HIDDEN)) {
        if (this.topOut('lockout')) return;
      }

      // Duell: eingehenden Müll einschieben, wenn keine Reihe abgeräumt wurde
      if (this.mode.versus && n === 0 && this.pending.length) {
        this.piece = null;
        let budget = 8;
        while (budget > 0 && this.pending.length && !this.over) {
          const c = Math.min(budget, this.pending[0].n);
          this.addGarbage(c, Math.floor(this.garbageRand() * COLS));
          this.stats.received += c;
          budget -= c;
          this.pending[0].n -= c;
          if (this.pending[0].n <= 0) this.pending.shift();
        }
        if (this.over) return;
      }

      this.holdUsed = false;
      this.spawn(this.bag.next());
    }

    // ---------- Duell ----------

    attackFor(n, tspin, b2b, combo, pc) {
      let a;
      if (tspin === 'full') a = [0, 2, 4, 6][n];
      else if (tspin === 'mini') a = [0, 0, 1][Math.min(n, 2)];
      else a = [0, 0, 1, 2, 4][n];
      if (b2b) a += 1;
      if (combo > 0) a += [0, 1, 1, 2, 2, 3, 3, 4, 4, 4, 5][Math.min(combo, 10)];
      if (pc) a += 6;
      return a;
    }

    // Verlängerung: Nach 60 s schickt jede abgeräumte Reihe mehr Müll, alle 30 s noch mehr (max. +4)
    overtime() {
      if (!this.mode.versus || this.time < NF.OVERTIME_START) return 0;
      return Math.min(4, 1 + Math.floor((this.time - NF.OVERTIME_START) / NF.OVERTIME_STEP));
    }

    receive(lines) {
      if (lines > 0 && !this.over) this.pending.push({ n: lines });
    }

    pendingLines() { return this.pending.reduce((s, c) => s + c.n, 0); }

    // ---------- Bomben ----------

    explode(x, y) {
      const destroyed = [];
      for (let yy = y - 1; yy <= y + 1; yy++) {
        for (let xx = x - 1; xx <= x + 1; xx++) {
          if (xx < 0 || xx >= COLS || yy < 0 || yy >= ROWS) continue;
          const c = this.board[yy][xx];
          if (c) { destroyed.push([xx, yy, c[0]]); this.board[yy][xx] = null; }
        }
      }
      const pts = (100 + destroyed.length * 25) * this.level;
      this.score += pts;
      this.stats.bombs++;
      this.emit('bomb', { x, y, cells: destroyed, points: pts });
    }

    // ---------- Kaskade ----------

    // Zusammenhängende Blockgruppen fallen, bis sie aufliegen. Gibt true zurück, wenn sich etwas bewegt hat.
    settle() {
      let any = false, moved = true, guard = 0;
      while (moved && guard++ < 50) {
        moved = false;
        const seen = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
        const groups = [];
        for (let y = 0; y < ROWS; y++) {
          for (let x = 0; x < COLS; x++) {
            if (!this.board[y][x] || seen[y][x]) continue;
            const g = [], st = [[x, y]];
            seen[y][x] = true;
            while (st.length) {
              const [cx, cy] = st.pop();
              g.push([cx, cy, this.board[cy][cx]]);
              for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nx = cx + dx, ny = cy + dy;
                if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS || seen[ny][nx] || !this.board[ny][nx]) continue;
                seen[ny][nx] = true;
                st.push([nx, ny]);
              }
            }
            groups.push(g);
          }
        }
        // untere Gruppen zuerst fallen lassen
        groups.sort((a, b) => Math.max(...b.map((c) => c[1])) - Math.max(...a.map((c) => c[1])));
        for (const g of groups) {
          for (const [cx, cy] of g) this.board[cy][cx] = null;
          let d = 0;
          while (g.every(([cx, cy]) => cy + d + 1 < ROWS && !this.board[cy + d + 1][cx])) d++;
          for (const [cx, cy, t] of g) this.board[cy + d][cx] = t;
          if (d > 0) { moved = true; any = true; }
        }
      }
      return any;
    }

    cascade() {
      let chain = 0, total = 0;
      while (this.settle()) {
        const full = [];
        for (let y = 0; y < ROWS; y++) if (this.board[y].every(Boolean)) full.push(y);
        if (!full.length) break;
        chain++;
        const rows = full.map((y) => ({ y, cells: this.board[y].slice() }));
        this.board = this.board.filter((row) => !row.every(Boolean));
        while (this.board.length < ROWS) this.board.unshift(Array(COLS).fill(null));
        const n = full.length;
        const points = [0, 100, 300, 500, 800][Math.min(n, 4)] * this.level * (chain + 1);
        this.score += points;
        total += n;
        this.stats.chains = Math.max(this.stats.chains, chain);
        this.emit('clear', { rows, n, tspin: null, pc: false, b2b: false, combo: -1, points, label: `KASKADE ×${chain + 1}`, chain });
      }
      if (chain === 0) this.emit('settle', {});
      return total;
    }

    // Müll-Reihen von unten einschieben (Survival / Duell)
    addGarbage(n, hole) {
      for (let i = 0; i < n; i++) {
        if (hole != null) this.garbageHole = hole;
        else if (this.garbageRand() > 0.7) this.garbageHole = Math.floor(this.garbageRand() * COLS);
        const row = Array(COLS).fill('X');
        row[this.garbageHole] = null;
        const top = this.board.shift();
        this.board.push(row);
        if (top.some(Boolean)) { this.topOut('garbage'); return; }
      }
      // Aktiven Stein nach oben schieben, falls er jetzt im Müll steckt
      const p = this.piece;
      if (p) {
        let tries = 0;
        while (this.collides(p.type, p.rot, p.x, p.y) && tries++ < 4) p.y--;
        if (this.collides(p.type, p.rot, p.x, p.y)) { this.topOut('garbage'); return; }
        this.lowestY = Math.min(this.lowestY, p.y);
      }
      this.emit('garbage', { n });
    }

    // Feld läuft über. Gibt true zurück, wenn das Spiel wirklich zu Ende ist.
    topOut(reason) {
      if (this.mode.noGameOver) {
        this.board = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
        this.combo = -1;
        this.zenResets++;
        this.emit('zenreset', { reason });
        return false;
      }
      this.gameOver(reason);
      return true;
    }

    // Ziel erreicht (Sprint) oder Zeit abgelaufen (Ultra)
    finish(reason) {
      if (this.over) return;
      this.over = true;
      this.finished = true;
      this.endReason = reason;
      this.emit('finish', { reason });
    }

    gameOver(reason) {
      if (this.over) return;
      this.over = true;
      this.endReason = reason;
      this.emit('gameover', { reason });
    }
  };
})();
