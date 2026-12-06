// Computer-Gegner. Probiert für jeden Stein alle Drehungen und Positionen aus
// (auch mit Hold), bewertet das entstehende Feld und spielt den besten Zug.
(function () {
  'use strict';
  const NF = window.NF;
  const { COLS, ROWS } = NF;

  NF.AI_LEVELS = {
    leicht: { name: 'Leicht', think: 550, step: 150, noise: 0.35, mistake: 0.25 },
    mittel: { name: 'Mittel', think: 260, step: 75, noise: 0.08, mistake: 0.05 },
    schwer: { name: 'Schwer', think: 110, step: 38, noise: 0, mistake: 0, quads: true },
    extrem: { name: 'Extrem', think: 30, step: 14, noise: 0, mistake: 0, quads: true },
  };

  // Gewichte nach Pierre Dellacherie (bewährte Bewertung für Fallende-Blöcke-Spiele)
  const W = { landing: -4.5, eroded: 3.42, rowT: -3.22, colT: -9.35, holes: -7.9, wells: -3.39 };

  NF.AI = class AI {
    constructor(game, level = 'mittel') {
      this.game = game;
      this.cfg = NF.AI_LEVELS[level] || NF.AI_LEVELS.mittel;
      this.plan = null;
      this.pieceRef = null;
      this.timer = 0;
    }

    update(dt) {
      const g = this.game;
      if (g.over || !g.piece) return;
      if (g.piece !== this.pieceRef) {
        this.pieceRef = g.piece;
        this.plan = null;
        this.timer = -this.cfg.think;
      }
      if (!this.plan) this.plan = this.makePlan();
      this.timer += dt;
      while (this.timer >= 0 && this.plan.length && !g.over) {
        const a = this.plan.shift();
        this.exec(a);
        this.timer -= this.cfg.step;
        if (a === 'hard') break;
      }
    }

    exec(a) {
      const g = this.game;
      switch (a) {
        case 'hold': g.holdPiece(); this.pieceRef = g.piece; break;
        case 'cw': g.rotate(1); break;
        case 'ccw': g.rotate(-1); break;
        case 'r180': g.rotate(2); break;
        case 'left': g.move(-1); break;
        case 'right': g.move(1); break;
        case 'hard': g.hardDrop(); break;
      }
    }

    // Drehung wie im Spiel simulieren (mit Wall Kicks), ohne etwas zu verändern
    simRotate(p, dir) {
      if (p.type === 'O') return { ...p };
      const g = this.game;
      const to = (p.rot + dir + 4) % 4;
      const table = dir === 2 ? NF.KICKS_180 : p.type === 'I' ? NF.KICKS_I : NF.KICKS_JLSTZ;
      for (const [dx, dy] of table['' + p.rot + to]) {
        if (!g.collides(p.type, to, p.x + dx, p.y - dy)) return { ...p, rot: to, x: p.x + dx, y: p.y - dy };
      }
      return null;
    }

    makePlan() {
      const g = this.game;
      const options = [{ piece: { ...g.piece }, pre: [] }];
      if (!g.holdUsed) {
        const ht = g.hold || g.nextPieces()[0];
        if (ht !== g.piece.type) {
          const p = { type: ht, rot: 0, x: NF.SPAWN_X[ht], y: NF.SPAWN_Y };
          if (!g.collides(p.type, 0, p.x, p.y + 1)) p.y++;
          if (!g.collides(p.type, 0, p.x, p.y)) options.push({ piece: p, pre: ['hold'] });
        }
      }

      const cands = [];
      for (const opt of options) {
        const rots = [[0, []], [1, ['cw']], [3, ['ccw']], [2, ['r180']]];
        for (const [r, acts] of rots) {
          let p = opt.piece;
          if (r !== 0) {
            p = this.simRotate(p, r === 1 ? 1 : r === 3 ? -1 : 2);
            if (!p) continue;
          }
          // nach links und rechts schieben, so weit es geht
          for (const dir of [0, -1, 1]) {
            let q = { ...p }, moves = [];
            if (dir !== 0) {
              while (!g.collides(q.type, q.rot, q.x + dir, q.y)) {
                q = { ...q, x: q.x + dir };
                moves = moves.concat(dir < 0 ? 'left' : 'right');
                this.consider(q, opt.pre.concat(acts, moves), cands);
              }
            } else {
              this.consider(q, opt.pre.concat(acts), cands);
            }
          }
        }
      }
      if (!cands.length) return ['hard'];

      for (const c of cands) c.score += (Math.random() * 2 - 1) * this.cfg.noise * 10;
      cands.sort((a, b) => b.score - a.score);
      let pick = cands[0];
      if (this.cfg.mistake && Math.random() < this.cfg.mistake) {
        pick = cands[Math.floor(Math.random() * Math.min(6, cands.length))];
      }
      return pick.actions.concat('hard');
    }

    consider(p, actions, cands) {
      const g = this.game;
      let y = p.y;
      while (!g.collides(p.type, p.rot, p.x, y + 1)) y++;
      cands.push({ actions, score: this.evaluate(p, y) });
    }

    evaluate(p, landY) {
      const g = this.game;
      const b = g.board.map((row) => row.map(Boolean));
      const cells = NF.STATES[p.type][p.rot].map(([cx, cy]) => [p.x + cx, landY + cy]);
      for (const [x, y] of cells) b[y][x] = true;

      // Reihen abräumen
      let lines = 0, pieceCellsRemoved = 0;
      for (let y = ROWS - 1; y >= 0; y--) {
        if (b[y].every(Boolean)) {
          lines++;
          pieceCellsRemoved += cells.filter((c) => c[1] === y).length;
        }
      }
      const board = lines ? b.filter((row) => !row.every(Boolean)) : b;
      while (board.length < ROWS) board.unshift(Array(COLS).fill(false));

      // Quad-Strategie: rechte Spalte als Brunnen frei halten und auf 4 Reihen auf einmal warten.
      // Wird der Stapel zu hoch, spielt die KI wieder sicher.
      const well = COLS - 1;
      let top = ROWS;
      for (let y = 0; y < ROWS && top === ROWS; y++) if (board[y].some(Boolean)) top = y;
      const height = ROWS - top;
      const quadMode = this.cfg.quads && height < 11;
      let bonus = 0;
      if (quadMode) {
        if (lines === 4) bonus += 80;
        else if (lines > 0) bonus -= 30 * (4 - lines);
        if (lines < 4 && cells.some(([x]) => x === well)) bonus -= 60;
      }

      const landing = ROWS - (landY + (Math.min(...cells.map((c) => c[1] - landY)) + Math.max(...cells.map((c) => c[1] - landY))) / 2);
      let rowT = 0, colT = 0, holes = 0, wells = 0;

      for (let y = 0; y < ROWS; y++) {
        let prev = true;
        let any = false;
        for (let x = 0; x < COLS; x++) {
          if (board[y][x] !== prev) rowT++;
          prev = board[y][x];
          if (board[y][x]) any = true;
        }
        if (!prev) rowT++;
        if (!any) rowT -= 2; // leere Reihen nicht bestrafen
      }
      for (let x = 0; x < COLS; x++) {
        const skipWell = quadMode && x === well;
        let prev = false, covered = false;
        for (let y = 0; y < ROWS; y++) {
          const v = board[y][x];
          if (v !== prev && (covered || v)) colT++;
          if (v) covered = true;
          else if (covered) holes++;
          prev = v;
        }
        if (!prev) colT++;
        // Brunnen: leere Zellen mit vollen Nachbarn
        let depth = 0;
        for (let y = 0; y < ROWS && !skipWell; y++) {
          const l = x === 0 || board[y][x - 1];
          const r = x === COLS - 1 || board[y][x + 1];
          if (!board[y][x] && l && r) { depth++; wells += depth; }
          else depth = 0;
        }
      }

      return bonus + W.landing * landing + W.eroded * lines * pieceCellsRemoved + W.rowT * rowT +
        W.colT * colT + W.holes * holes + W.wells * wells;
    }
  };
})();
