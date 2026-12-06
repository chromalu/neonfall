// Ladebildschirm beim Start: Drei Steine fallen, füllen eine Reihe, die Reihe zerspringt
// in Funken – dann flackert das Logo auf wie eine Neonreklame. Tippen/Taste überspringt.
(function () {
  'use strict';
  const NF = window.NF;
  const el = document.getElementById('splash');
  if (!el) return;

  const cv = el.querySelector('canvas');
  const ctx = cv.getContext('2d');
  const C = NF.COLORS;
  const params = new URLSearchParams(location.search);
  const freezeT = params.has('splashT') ? parseFloat(params.get('splashT')) : null; // nur zum Testen
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const COLS = 10, ROWS = 4;
  // Steine: Startspalte, Zellen (relativ), Farbe, Startzeit, Fallzeit
  const PIECES = [
    { x: 0, cells: [[0, 0], [1, 0], [2, 0], [3, 0]], color: C.I, t0: 0, dur: 380 },
    { x: 6, cells: [[0, 0], [1, 0], [2, 0], [3, 0]], color: C.T, t0: 260, dur: 380 },
    { x: 4, cells: [[0, -1], [1, -1], [0, 0], [1, 0]], color: C.O, t0: 560, dur: 360 },
  ];
  const T_CLEAR = 960;     // Reihe voll → Blitz
  const T_BURST = 1120;    // Reihe zerspringt
  const T_LOGO = 1150;     // Logo beginnt zu flackern
  const T_END = reduced ? 900 : 2700;
  const FADE = 450;

  let cell = 24, W = 0, H = 0, bx = 0, by = 0, dpr = 1;
  const sparks = [];
  let burstDone = false, logoShown = false, ended = false, start = null;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cell = Math.max(14, Math.min(30, Math.floor(W * 0.062)));
    bx = Math.round((W - COLS * cell) / 2);
    by = Math.round(H * 0.5 - ROWS * cell - cell * 0.6);
  }

  function block(x, y, color, alpha = 1, glow = 1) {
    const s = cell - 3, r = cell * 0.18;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = color;
    ctx.shadowBlur = cell * 0.7 * glow;
    const g = ctx.createLinearGradient(x, y, x + s, y + s);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.18, color);
    g.addColorStop(1, color);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x + 1.5, y + 1.5, s, s, r) : ctx.rect(x + 1.5, y + 1.5, s, s);
    ctx.fill();
    ctx.restore();
  }

  // Fallen mit kleinem Aufprall-Federn am Ende
  function fallY(p, t) {
    const k = Math.min(1, Math.max(0, (t - p.t0) / p.dur));
    const target = ROWS - 1;
    const startRow = -3;
    let row = startRow + (target - startRow) * (k * k);
    if (k >= 1) {
      const b = (t - p.t0 - p.dur) / 160;
      if (b < 1) row = target - Math.sin(b * Math.PI) * 0.12 * (1 - b);
    }
    return row;
  }

  function burst() {
    burstDone = true;
    const y = by + (ROWS - 1) * cell + cell / 2;
    const colors = [C.I, C.T, C.O, C.S, C.Z, '#ffffff'];
    for (let i = 0; i < (reduced ? 0 : 140); i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 7;
      sparks.push({
        x: bx + Math.random() * COLS * cell, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6 - 2,
        life: 1, color: colors[i % colors.length], size: 1.5 + Math.random() * 2.5,
      });
    }
  }

  function draw(t, dt) {
    ctx.clearRect(0, 0, W, H);

    // dezentes Gitter des kleinen Feldes
    const gridAlpha = t < T_BURST ? 0.25 : Math.max(0, 0.25 - (t - T_BURST) / 1200);
    if (gridAlpha > 0) {
      ctx.strokeStyle = `rgba(190,140,255,${gridAlpha})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx - 0.5, by - 0.5, COLS * cell + 1, ROWS * cell + 1);
      ctx.strokeStyle = `rgba(190,140,255,${gridAlpha * 0.35})`;
      for (let c = 1; c < COLS; c++) {
        ctx.beginPath(); ctx.moveTo(bx + c * cell, by); ctx.lineTo(bx + c * cell, by + ROWS * cell); ctx.stroke();
      }
    }

    // Steine
    if (t < T_BURST) {
      for (const p of PIECES) {
        if (t < p.t0) continue;
        const row = fallY(p, t);
        for (const [cx, cy] of p.cells) {
          const y = by + (row + cy) * cell;
          if (y < by - cell * 0.5) continue;
          const inLine = cy === 0;
          // Reihe voll: alles in der Reihe wird weiß und pulsiert
          let color = p.color, glow = 1;
          if (t >= T_CLEAR && inLine) {
            const f = (t - T_CLEAR) / (T_BURST - T_CLEAR);
            color = f < 0.5 ? '#ffffff' : p.color;
            glow = 2.4;
          }
          block(bx + (p.x + cx) * cell, y, color, 1, glow);
        }
      }
      if (t >= T_CLEAR) {
        const f = (t - T_CLEAR) / (T_BURST - T_CLEAR);
        ctx.fillStyle = `rgba(255,255,255,${0.55 * (1 - f)})`;
        ctx.fillRect(bx - cell, by + (ROWS - 1) * cell, (COLS + 2) * cell, cell);
      }
    } else {
      if (!burstDone) burst();
      // Die zwei übrigen O-Blöcke sacken ab und verblassen
      const k = Math.min(1, (t - T_BURST) / 500);
      const o = PIECES[2];
      for (const cx of [0, 1]) block(bx + (o.x + cx) * cell, by + (ROWS - 2 + k) * cell, o.color, 1 - k);
      // Schockwelle
      const sk = (t - T_BURST) / 650;
      if (sk < 1) {
        ctx.save();
        ctx.strokeStyle = `rgba(34,228,255,${0.8 * (1 - sk)})`;
        ctx.lineWidth = 3 * (1 - sk) + 0.5;
        ctx.shadowColor = '#22e4ff';
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.ellipse(W / 2, by + (ROWS - 0.5) * cell, sk * W * 0.6, sk * W * 0.2, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Funken
    const steps = dt / 16.7;
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.x += s.vx * steps; s.y += s.vy * steps;
      s.vy += 0.12 * steps; s.vx *= Math.pow(0.985, steps);
      s.life -= 0.012 * steps;
      if (s.life <= 0) { sparks.splice(i, 1); continue; }
      ctx.globalAlpha = s.life;
      ctx.fillStyle = s.color;
      ctx.shadowColor = s.color;
      ctx.shadowBlur = 8;
      ctx.fillRect(s.x, s.y, s.size, s.size);
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;

    if (t >= T_LOGO && !logoShown) { logoShown = true; el.classList.add('logo-on'); }
  }

  function end() {
    if (ended) return;
    ended = true;
    el.classList.add('out');
    removeEventListener('keydown', skip, true);
    setTimeout(() => {
      el.remove();
      // Menü bekommt danach seinen normalen Einblend-Effekt
      const panel = document.querySelector('#menu .panel');
      if (panel) { panel.style.animation = 'none'; void panel.offsetWidth; panel.style.animation = ''; }
    }, FADE);
  }

  function skip(e) {
    // Die erste Taste/Berührung beendet nur den Ladebildschirm, sie startet nicht gleich das Spiel
    e.preventDefault();
    e.stopImmediatePropagation();
    end();
  }

  resize();
  addEventListener('resize', resize);

  if (freezeT != null) {
    // Testmodus: Zeitpunkt simulieren und stehen bleiben
    const renderFrozen = () => {
      sparks.length = 0; burstDone = false;
      for (let t = 0; t <= freezeT; t += 16.7) draw(t, 16.7);
    };
    renderFrozen();
    if (freezeT >= 2000) el.classList.add('logo-on', 'static'); // Endzustand des Logos zeigen
    addEventListener('resize', () => requestAnimationFrame(renderFrozen));
    setTimeout(renderFrozen, 50);
    return;
  }

  addEventListener('keydown', skip, true);
  el.addEventListener('pointerdown', skip);
  // Sicherung: Falls die Animation angehalten wird (z. B. Tab im Hintergrund), trotzdem weiter
  setTimeout(end, T_END + 1500);

  if (reduced) {
    el.classList.add('logo-on', 'static');
    setTimeout(end, T_END);
    return;
  }

  let last = null;
  function frame(now) {
    if (ended) return;
    if (start == null) { start = now; last = now; }
    const t = now - start;
    draw(t, Math.min(50, now - last));
    last = now;
    if (t >= T_END) { end(); return; }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
