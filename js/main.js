// Spielablauf: Menü, Modi, Einstellungen, Countdown, Spielen, Pause, Ergebnis, Duell, Replays.
(function () {
  'use strict';
  const NF = window.NF;
  const $ = (id) => document.getElementById(id);
  const S = NF.Settings;
  S.load();

  const canvas = $('game');
  const renderer = new NF.Renderer(canvas);
  const renderer2 = new NF.Renderer(canvas, { primary: false }); // zweites Feld im Duell
  const audio = new NF.Audio();
  const input = new NF.Input();
  const input2 = new NF.Input();  // Spieler 2 im lokalen Duell
  input2.enabled = false;
  input2.padIndex = 1;
  const music = new NF.Music(audio);
  input.bindTouch($('touch'));
  new NF.Gestures($('game'), {
    input,
    cell: () => renderer.cell,
    active: () => gesturesOn() && !settingsOpen && (state === 'playing' || state === 'countdown'),
    sens: () => S.get('swipeSens') / 100,
  });
  // Kurze Anleitung für die Wisch-Steuerung (die ersten 3 Spiele)
  let helpTimer = null;
  function showGestureHelp() {
    const n = store.get('neonfall.gestHelp', 0);
    if (!gesturesOn() || n >= 3) return;
    store.set('neonfall.gestHelp', n + 1);
    $('gestHelp').classList.remove('hidden');
    clearTimeout(helpTimer);
    helpTimer = setTimeout(hideGestureHelp, 7000);
  }
  function hideGestureHelp() { $('gestHelp').classList.add('hidden'); }

  // Feste Tasten im lokalen 2-Spieler-Modus
  const P1_KEYS = {
    KeyA: 'left', KeyD: 'right', KeyS: 'soft', KeyW: 'hard',
    KeyQ: 'ccw', KeyE: 'cw', KeyX: 'r180', ShiftLeft: 'hold', KeyC: 'hold',
  };
  const P2_KEYS = {
    ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'soft', ArrowUp: 'hard',
    Comma: 'ccw', Period: 'cw', Slash: 'hold', ShiftRight: 'hold',
    Numpad1: 'ccw', Numpad2: 'cw', Numpad3: 'r180', Numpad0: 'hold',
  };

  const COUNT_STEP = 600;
  const MAX_REPLAY_FRAMES = 45000; // ca. 12 Minuten

  let game = null, game2 = null, ai = null;
  let recorder = null, lastReplay = null;
  let player = null, replayReturn = null, replayEndT = 0;
  let raceSamples = null;
  let wins = [0, 0];
  let state = 'menu'; // menu | countdown | playing | paused | over | replay
  let settingsOpen = false, settingsFrom = null;
  let achOpen = false;
  const ach = new NF.Achievements();
  let countT = 0, countStep = -1;
  let overT = 0, overShown = false, loser = -1;
  let resuming = false;
  let lastTick = -1;
  let mode = 'marathon';
  try { if (NF.MODES[localStorage.getItem('neonfall.mode')]) mode = localStorage.getItem('neonfall.mode'); } catch (e) { /* egal */ }
  const ui = { hideBoard: false, greyFrom: null, countdown: null, danger: 0, beat: 0, race: null };
  const ui2 = { hideBoard: false, greyFrom: null, countdown: null, danger: 0, beat: 0, race: null };

  const fmt = (n) => Math.floor(n).toLocaleString('de-DE');
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  };
  const isVersus = () => !!(game && game.mode.versus);
  const isLocal2P = () => isVersus() && !NF.MODES[game.mode.id].ai;

  // ---------- Einstellungen anwenden ----------

  function touchActive() {
    const t = S.get('touch');
    if (t === 'off') return false;
    if (t !== 'auto') return true;
    return matchMedia('(pointer: coarse)').matches;
  }
  // Wischen (wie in Handy-Spielen) oder Bildschirm-Knöpfe
  const touchStyle = () => (S.get('touch') === 'buttons' ? 'buttons' : 'gesture');
  const gesturesOn = () => touchActive() && touchStyle() === 'gesture' && !isLocal2P();

  function applyBindings() {
    input.applySettings(S);
    if (isLocal2P()) {
      input.bindings = Object.assign({}, P1_KEYS);
      input2.applySettings(S);
      input2.bindings = Object.assign({}, P2_KEYS);
    }
  }

  function applySettings() {
    applyBindings();
    const opts = { ghost: S.get('ghost'), grid: S.get('grid'), effects: S.get('effects'), touch: touchActive() && !isLocal2P() && touchStyle() === 'buttons' };
    renderer.setOptions(opts);
    renderer2.setOptions(Object.assign({}, opts, { touch: false }));
    audio.setSfxEnabled(S.get('sfxOn'));
    audio.setSfxVolume(S.get('sfxVol') / 100);
    music.setEnabled(S.get('musicOn'));
    music.setVolume(S.get('musicVol') / 100);
    renderKeysTable();
    updateMuteHint();
    updateTouchVisibility();
  }

  function updateTouchVisibility() {
    const show = touchActive() && !isLocal2P() && !settingsOpen && (state === 'countdown' || state === 'playing');
    $('touch').classList.toggle('hidden', !show);
    $('touch').classList.toggle('gest', touchStyle() === 'gesture');
  }

  // ---------- Bestenliste, Replays, Ghost je Modus ----------

  const dayKey = (m, base) => (NF.MODES[m].daily ? `${base}.daily.${NF.todayKey()}` : `${base}.${m}`);
  const scoreKey = (m) => dayKey(m, 'neonfall.scores');
  const replayKey = (m) => dayKey(m, 'neonfall.replay');
  const ghostKey = (m) => dayKey(m, 'neonfall.ghost');

  function loadScores(m) { return store.get(scoreKey(m), []); }
  function better(m, a, b) { return NF.MODES[m].rank === 'time' ? a.time < b.time : a.score > b.score; }
  function saveScore(m, entry) {
    const list = loadScores(m);
    list.push(entry);
    list.sort((a, b) => (better(m, a, b) ? -1 : better(m, b, a) ? 1 : 0));
    const top = list.slice(0, 10);
    store.set(scoreKey(m), top);
    return top.indexOf(entry);
  }
  function bestText(m) {
    const def = NF.MODES[m];
    if (!def.rank) return def.versus && m === mode && (wins[0] || wins[1]) ? `Stand ${wins[0]} : ${wins[1]}` : '';
    const best = loadScores(m)[0];
    if (!best) return '';
    return '★ ' + (def.rank === 'time' ? NF.formatTime(best.time) : fmt(best.score));
  }

  function renderScores() {
    const def = NF.MODES[mode];
    $('scoresTitle').textContent = def.daily ? `Heute (${new Date().toLocaleDateString('de-DE')})` : `Bestenliste · ${def.name}`;
    const ol = $('scores');
    ol.innerHTML = '';
    const list = def.rank ? loadScores(mode) : [];
    if (!list.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = def.versus ? 'Im Duell zählt nur der Sieg.' : def.rank ? 'Noch keine Einträge' : 'Im Zen-Modus gibt es keine Rekorde – nur Ruhe.';
      ol.appendChild(li);
    }
    for (const s of list) {
      const li = document.createElement('li');
      const d = new Date(s.date).toLocaleDateString('de-DE');
      let info, main;
      if (def.rank === 'time') { info = `${s.pieces || '?'} Steine · ${d}`; main = NF.formatTime(s.time); }
      else if (def.timeLimit) { info = `${s.lines} Reihen · ${d}`; main = fmt(s.score); }
      else { info = `Lv ${s.level} · ${s.lines} R · ${d}`; main = fmt(s.score); }
      li.innerHTML = `<small>${info}</small><b>${main}</b>`;
      ol.appendChild(li);
    }
    $('btnBestReplay').classList.toggle('hidden', !store.get(replayKey(mode), null));
  }

  // ---------- Menü ----------

  const levelSelect = $('startLevel');
  for (let i = 1; i <= 15; i++) {
    const o = document.createElement('option');
    o.value = i;
    o.textContent = i;
    levelSelect.appendChild(o);
  }
  levelSelect.value = String(store.get('neonfall.startLevel', 1));
  levelSelect.addEventListener('change', () => {
    store.set('neonfall.startLevel', parseInt(levelSelect.value, 10));
    levelSelect.blur();
  });
  const aiSelect = $('aiLevel');
  aiSelect.value = store.get('neonfall.aiLevel', 'mittel');
  aiSelect.addEventListener('change', () => {
    store.set('neonfall.aiLevel', aiSelect.value);
    wins = [0, 0];
    aiSelect.blur();
    renderModes();
  });

  function renderModes() {
    const box = $('modes');
    box.innerHTML = '';
    for (const id of NF.MODE_ORDER) {
      const m = NF.MODES[id];
      const b = document.createElement('button');
      b.className = 'mode-card' + (id === mode ? ' active' : '');
      b.innerHTML = `<b>${m.name}</b><span>${m.short}</span><em>${bestText(id)}</em>`;
      b.addEventListener('click', () => { if (mode !== id) { selectMode(id); audio.play('ui'); } });
      box.appendChild(b);
    }
    const def = NF.MODES[mode];
    let desc = def.desc;
    if (def.daily) {
      const tries = store.get(`neonfall.daily.${NF.todayKey()}.tries`, 0);
      desc += tries ? ` Heute schon ${tries}× gespielt.` : '';
    }
    if (def.goalLines || def.timeLimit) {
      if (store.get(ghostKey(mode), null)) desc += ' Du spielst gegen deinen Rekord-Ghost.';
    }
    $('modeDesc').textContent = desc;
    $('levelRow').classList.toggle('hidden', !def.startLevel);
    $('aiRow').classList.toggle('hidden', !def.ai);
  }

  function selectMode(id) {
    if (mode !== id) wins = [0, 0];
    mode = id;
    try { localStorage.setItem('neonfall.mode', id); } catch (e) { /* egal */ }
    renderModes();
    renderScores();
    renderKeysTable();
  }

  function renderKeysTable() {
    const kb = (codes) => codes.filter(Boolean).map((c) => `<kbd>${NF.keyName(c)}</kbd>`).join(' ') || '<kbd>—</kbd>';
    let rows;
    if (mode === 'versus') {
      const list = (map, a) => Object.keys(map).filter((c) => map[c] === a);
      rows = [
        ['<b>Spieler 1</b>', ''],
        [kb([...list(P1_KEYS, 'left'), ...list(P1_KEYS, 'right'), ...list(P1_KEYS, 'soft')]), 'Bewegen'],
        [kb(list(P1_KEYS, 'hard')), 'Hard Drop'],
        [kb([...list(P1_KEYS, 'ccw'), ...list(P1_KEYS, 'cw')]), 'Drehen'],
        [kb(list(P1_KEYS, 'hold')), 'Hold'],
        ['<b>Spieler 2</b>', ''],
        [kb(['ArrowLeft', 'ArrowRight', 'ArrowDown']), 'Bewegen'],
        [kb(['ArrowUp']), 'Hard Drop'],
        [kb(['Comma', 'Period']), 'Drehen'],
        [kb(['Slash', 'ShiftRight']), 'Hold'],
        ['🎮 🎮', 'Zwei Gamepads gehen auch'],
      ];
    } else {
      const k = S.get('keys');
      rows = [
        [kb([...k.left, ...k.right]), 'Bewegen'],
        [kb(k.soft), 'Soft Drop'],
        [kb(k.hard), 'Hard Drop'],
        [kb(k.cw), 'Drehen rechts'],
        [kb(k.ccw), 'Drehen links'],
        [kb(k.r180), 'Drehen 180°'],
        [kb(k.hold), 'Hold'],
        ['<kbd>Esc</kbd> <kbd>P</kbd>', 'Pause'],
        ['<kbd>R</kbd>', 'Neustart'],
        ['<kbd>N</kbd>', 'Musik an / aus'],
        ['<kbd>M</kbd>', 'Soundeffekte an / aus'],
      ];
    }
    $('keysTable').innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
  }
  S.onLayout = () => { renderKeysTable(); renderBindTable(); };

  function show(id) {
    ['menu', 'pause', 'gameover', 'settings', 'achievements'].forEach((o) => $(o).classList.toggle('hidden', o !== id));
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (id) hideGestureHelp();
    updateTouchVisibility();
  }

  function updateMuteHint() {
    const parts = [];
    if (!music.enabled) parts.push('Musik aus <kbd>N</kbd>');
    if (!audio.sfxOn) parts.push('Effekte aus <kbd>M</kbd>');
    $('muteHint').innerHTML = parts.join(' · ');
    $('muteHint').classList.toggle('hidden', !parts.length || settingsOpen || touchActive());
  }

  // Browser erlauben Ton erst nach der ersten Nutzeraktion
  function firstGesture() {
    audio.init();
    audio.setSfxVolume(S.get('sfxVol') / 100);
    if (state === 'menu' && !music.playing) music.start('menu');
  }
  addEventListener('pointerdown', firstGesture);
  addEventListener('keydown', firstGesture);

  // ---------- Einstellungen-Bildschirm ----------

  const sliders = [
    ['sDas', 'vDas', 'das', (v) => `${v} ms`],
    ['sArr', 'vArr', 'arr', (v) => (v == 0 ? 'sofort' : `${v} ms`)],
    ['sSdf', 'vSdf', 'sdf', (v) => (v >= 41 ? 'sofort' : `${v}×`)],
    ['sMusic', 'vMusic', 'musicVol', (v) => `${v} %`],
    ['sSfx', 'vSfx', 'sfxVol', (v) => `${v} %`],
    ['sSwipe', 'vSwipe', 'swipeSens', (v) => `${v} %`],
  ];

  function fillSettings() {
    for (const [id, vid, key, f] of sliders) {
      $(id).value = S.get(key);
      $(vid).textContent = f(S.get(key));
    }
    $('cMusic').checked = S.get('musicOn');
    $('cSfx').checked = S.get('sfxOn');
    $('cGhost').checked = S.get('ghost');
    $('cGrid').checked = S.get('grid');
    $('sEffects').value = S.get('effects');
    $('sTouch').value = S.get('touch') === 'on' ? 'gesture' : S.get('touch');
    renderBindTable();
  }

  for (const [id, vid, key, f] of sliders) {
    $(id).addEventListener('input', () => {
      const v = parseInt($(id).value, 10);
      S.set(key, v);
      $(vid).textContent = f(v);
      applySettings();
    });
  }
  $('sSfx').addEventListener('change', () => audio.play('rotate'));
  $('cMusic').addEventListener('change', () => { audio.init(); S.set('musicOn', $('cMusic').checked); applySettings(); });
  $('cSfx').addEventListener('change', () => {
    audio.init(); S.set('sfxOn', $('cSfx').checked); applySettings();
    if (S.get('sfxOn')) audio.play('rotate');
  });
  $('cGhost').addEventListener('change', () => { S.set('ghost', $('cGhost').checked); applySettings(); });
  $('cGrid').addEventListener('change', () => { S.set('grid', $('cGrid').checked); applySettings(); });
  $('sEffects').addEventListener('change', () => { S.set('effects', $('sEffects').value); applySettings(); });
  $('sTouch').addEventListener('change', () => { S.set('touch', $('sTouch').value); applySettings(); });

  let capturing = null;
  function renderBindTable() {
    const t = $('bindTable');
    if (!t) return;
    const keys = S.get('keys');
    t.innerHTML = '';
    for (const [action, label] of NF.ACTIONS) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${label}</td>`;
      for (let slot = 0; slot < 2; slot++) {
        const td = document.createElement('td');
        const b = document.createElement('button');
        const code = keys[action][slot];
        const isCap = capturing && capturing.action === action && capturing.slot === slot;
        b.className = 'keybtn' + (code ? '' : ' empty') + (isCap ? ' capturing' : '');
        b.textContent = isCap ? 'Taste…' : NF.keyName(code);
        b.addEventListener('click', () => startCapture(action, slot));
        td.appendChild(b);
        tr.appendChild(td);
      }
      t.appendChild(tr);
    }
  }

  function startCapture(action, slot) {
    capturing = { action, slot };
    renderBindTable();
    input.capture = (code) => {
      if (code === 'Escape') { /* abbrechen */ }
      else if (code === 'Delete' || code === 'Backspace') { const k = S.get('keys'); k[action][slot] = null; S.set('keys', k); }
      else if (NF.RESERVED_KEYS.includes(code)) return; // ignorieren, weiter warten
      else S.bindKey(action, slot, code);
      capturing = null;
      input.capture = null;
      audio.play('ui');
      applySettings();
      renderBindTable();
    };
  }

  function openSettings() {
    settingsFrom = state === 'paused' ? 'pause' : 'menu';
    settingsOpen = true;
    fillSettings();
    show('settings');
    updateMuteHint();
  }

  function closeSettings() {
    if (capturing) { capturing = null; input.capture = null; }
    settingsOpen = false;
    renderModes();
    show(settingsFrom);
    updateMuteHint();
  }

  // ---------- Erfolge ----------

  function renderAchCount() {
    $('achCount').textContent = `${ach.count()}/${NF.ACHIEVEMENTS.length}`;
  }

  function openAch() {
    achOpen = true;
    $('achSummary').textContent = `${ach.count()} von ${NF.ACHIEVEMENTS.length} freigeschaltet`;
    $('achList').innerHTML = NF.ACHIEVEMENTS.map((a) => {
      const got = ach.has(a.id);
      const date = got ? new Date(ach.got[a.id]).toLocaleDateString('de-DE') : '';
      return `<div class="ach${got ? ' got' : ''}"><span class="ach-icon">${got ? a.icon : '?'}</span>` +
        `<div><b>${a.name}</b><small>${a.desc}</small>${got ? `<em>${date}</em>` : ''}</div></div>`;
    }).join('');
    show('achievements');
    audio.play('ui');
  }

  function closeAch() {
    achOpen = false;
    show('menu');
    renderAchCount();
  }

  let toastQueue = [], toastBusy = false;
  function nextToast() {
    if (toastBusy || !toastQueue.length) return;
    const a = toastQueue.shift();
    toastBusy = true;
    const el = $('achToast');
    el.querySelector('.ach-icon').textContent = a.icon;
    el.querySelector('b').textContent = a.name;
    el.classList.remove('hidden', 'out');
    audio.play('levelup');
    setTimeout(() => el.classList.add('out'), 2600);
    setTimeout(() => { el.classList.add('hidden'); toastBusy = false; nextToast(); }, 3000);
  }
  ach.onUnlock = (a) => { toastQueue.push(a); nextToast(); renderAchCount(); };

  $('btnAch').addEventListener('click', openAch);
  $('btnAchDone').addEventListener('click', closeAch);
  renderAchCount();

  $('btnSettings').addEventListener('click', openSettings);
  $('btnSettings2').addEventListener('click', openSettings);
  $('btnSettingsDone').addEventListener('click', closeSettings);
  $('btnResetKeys').addEventListener('click', () => { S.resetKeys(); applySettings(); renderBindTable(); });
  $('btnSettingsReset').addEventListener('click', () => { S.reset(); applySettings(); fillSettings(); });

  // ---------- Ereignisse eines Spiels mit Ton und Grafik verbinden ----------

  function wire(g, r, opts = {}) {
    const loud = !opts.quiet;
    g.on('move', (d) => { if (loud) audio.play('move'); r.onMove(d.dx); });
    g.on('rotate', () => { if (loud) audio.play('rotate'); });
    g.on('rotatefail', () => { if (loud) audio.play('rotatefail'); });
    g.on('hold', () => { if (loud) audio.play('hold'); });
    g.on('lock', (d) => { if (!d.hard && loud) audio.play('lock'); r.onLock(d); });
    g.on('harddrop', (d) => { if (loud) audio.play('harddrop'); r.onHardDrop(d); });
    g.on('clear', (d) => { audio.play(d.chain ? 'chain' : 'clear', d.chain || d); r.onClear(d); });
    g.on('bomb', (d) => { audio.play('bomb'); r.onBomb(d); });
    g.on('garbage', () => { audio.play('garbage'); r.onGarbage(); });
    g.on('zenreset', () => { audio.play('zenreset'); r.onZenReset(); });
    g.on('levelup', (d) => {
      if (loud) audio.play('levelup');
      r.popup(`LEVEL ${d.level}`, '#22e4ff', { big: true, dur: 1600 });
      r.onLevelUp(d.level);
    });
  }

  // ---------- Spielsteuerung ----------

  function setupLayout() {
    if (game && game.mode.versus) {
      const ai = NF.MODES[game.mode.id].ai;
      renderer.setRegion((W, H) => ({ x: 0, y: 0, w: W / 2, h: H }), ai ? 'DU' : 'SPIELER 1');
      renderer2.setRegion((W, H) => ({ x: W / 2, y: 0, w: W / 2, h: H }),
        ai ? `KI · ${NF.AI_LEVELS[aiSelect.value].name.toUpperCase()}` : 'SPIELER 2');
    } else {
      renderer.setRegion(null, '');
    }
  }

  function newGame() {
    if (settingsOpen) return;
    audio.init();
    exitReplayView();
    const def = NF.MODES[mode];
    if (def.daily) {
      const k = `neonfall.daily.${NF.todayKey()}.tries`;
      store.set(k, store.get(k, 0) + 1);
    }
    const seed = (Math.random() * 2 ** 32) >>> 0;
    const opts = { mode, startLevel: parseInt(levelSelect.value, 10) || 1, sdf: S.sdfValue() };
    if (def.versus) opts.seed = seed; // beide Spieler bekommen dieselbe Steinfolge
    game = new NF.Game(opts);
    game2 = null;
    ai = null;
    recorder = null;
    raceSamples = null;
    wire(game, renderer);

    if (def.versus) {
      game2 = new NF.Game(Object.assign({}, opts, { seed }));
      wire(game2, renderer2, { quiet: !!def.ai });
      game.on('attack', (d) => { game2.receive(d.lines); audio.play('attack'); });
      game2.on('attack', (d) => { game.receive(d.lines); audio.play('attack'); });
      game.on('overtime', (d) => {
        const sub = d.level === 1 ? 'Mehr Müll · Boden steigt' : `Müll +${d.level}`;
        renderer.popup('VERLÄNGERUNG', 'b2b', { big: true, dur: 1800, sub });
        renderer2.popup('VERLÄNGERUNG', 'b2b', { big: true, dur: 1800, sub });
        audio.play('levelup');
      });
      game.on('gameover', () => endMatch(0));
      game2.on('gameover', () => endMatch(1));
      if (def.ai) {
        ai = new NF.AI(game2, aiSelect.value);
        ach.watch(game, { ai: aiSelect.value });
      }
      input2.enabled = !def.ai;
      input2.reset();
    } else {
      input2.enabled = false;
      game.on('gameover', () => endGame(false));
      game.on('finish', (d) => {
        endGame(true);
        renderer.popup(d.reason === 'goal' ? 'GESCHAFFT!' : 'ZEIT!', d.reason === 'goal' ? '#3dff8b' : '#ffe13a', { big: true, dur: 2000 });
        renderer.flashScreen('#ffffff', 0.25, 600);
        renderer.ring(renderer.bx + renderer.bw / 2, renderer.by + renderer.bh / 2, Math.max(renderer.W, renderer.H), '#ffe13a', 1100, 6);
      });
      recorder = new NF.Recorder(game, { date: Date.now() });
      ach.watch(game, {});
      if (def.goalLines || def.timeLimit) raceSamples = store.get(ghostKey(mode), null);
    }

    setupLayout();
    applySettings();
    renderer.clearEffects();
    renderer2.clearEffects();
    for (const u of [ui, ui2]) { u.greyFrom = null; u.danger = 0; u.race = null; }
    lastTick = -1;
    loser = -1;
    input.reset();
    state = 'countdown';
    show(null);
    music.stop(0.5);
    resuming = false;
    startCountdown();
    showGestureHelp();
  }

  function endGame(finished) {
    state = 'over';
    overT = 0;
    overShown = false;
    ui.danger = 0;
    ui.race = null;
    if (recorder) lastReplay = recorder.finish();
    ach.test({ type: 'end' }, game);
    music.stop(finished ? 0.6 : 0.25);
    audio.play(finished ? 'finish' : 'gameover');
    updateTouchVisibility();
  }

  function endMatch(who) {
    if (state === 'over') return;
    loser = who;
    wins[1 - who]++;
    state = 'over';
    overT = 0;
    overShown = false;
    ui.danger = ui2.danger = 0;
    music.stop(0.4);
    const humanWon = NF.MODES[game.mode.id].ai ? who === 1 : true;
    if (NF.MODES[game.mode.id].ai && humanWon) ach.test({ type: 'win' }, game, { ai: aiSelect.value });
    audio.play(humanWon ? 'finish' : 'gameover');
    const winR = who === 0 ? renderer2 : renderer;
    winR.popup('SIEG!', '#3dff8b', { big: true, dur: 2500 });
    winR.flashScreen('#3dff8b', 0.15, 600);
    updateTouchVisibility();
  }

  function startCountdown() {
    state = 'countdown';
    ui.hideBoard = false;
    countT = 0;
    countStep = -1;
    updateTouchVisibility();
  }

  function pause() {
    if (state !== 'playing' && state !== 'countdown') return;
    state = 'paused';
    ui.hideBoard = true; // Feld verstecken, damit man in der Pause nicht plant
    ui.countdown = null;
    audio.play('pause');
    music.setMuffled(true);
    show('pause');
  }

  function resume() {
    if (state !== 'paused' || settingsOpen) return;
    show(null);
    audio.init();
    game.sdf = S.sdfValue();
    if (game2) game2.sdf = S.sdfValue();
    resuming = true;
    startCountdown();
  }

  function toMenu() {
    exitReplayView();
    state = 'menu';
    game = null;
    game2 = null;
    ai = null;
    input2.enabled = false;
    ui.hideBoard = false;
    ui.countdown = null;
    ui.danger = 0;
    setupLayout();
    applySettings();
    renderer.clearEffects();
    renderModes();
    renderScores();
    music.start('menu');
    show('menu');
  }

  function showResults() {
    overShown = true;
    const g = game;
    const def = g.mode;
    let title = 'Game Over', mainLabel = 'Punkte', main = fmt(g.score), sub = '';
    let rank = -1;

    if (def.versus) {
      const vsAI = !!NF.MODES[def.id].ai;
      title = vsAI ? (loser === 1 ? 'Du gewinnst!' : 'Die KI gewinnt') : `Spieler ${2 - loser} gewinnt!`;
      mainLabel = 'Stand';
      main = `${wins[0]} : ${wins[1]}`;
      sub = `Geschickte Reihen: ${g.stats.sent} : ${game2.stats.sent}`;
    } else {
      const entry = {
        score: g.score, lines: g.lines, level: g.level, time: Math.round(g.time),
        pieces: g.stats.pieces, date: Date.now(),
      };
      const prevBest = def.rank ? loadScores(def.id)[0] : null;
      // Sprint zählt nur, wenn die 40 Reihen geschafft wurden
      if (def.rank && (def.rank !== 'time' || g.finished) && (def.rank === 'time' || g.score > 0)) rank = saveScore(def.id, entry);

      // Rekord: Replay und Ghost-Verlauf speichern
      if (rank === 0 && lastReplay && lastReplay.dts.length < MAX_REPLAY_FRAMES) {
        store.set(replayKey(def.id), lastReplay);
        if (recorder) store.set(ghostKey(def.id), recorder.samples);
      }

      if (def.goalLines) {
        if (g.finished) { title = 'Geschafft!'; mainLabel = 'Zeit'; main = NF.formatTime(g.time); sub = `${def.goalLines} Reihen mit ${g.stats.pieces} Steinen`; }
        else { title = 'Nicht geschafft'; mainLabel = 'Reihen'; main = `${g.lines} / ${def.goalLines}`; sub = 'Versuch es gleich nochmal!'; }
      } else if (def.timeLimit) {
        title = g.finished ? 'Zeit um!' : 'Game Over';
        if (def.daily) sub = `Tages-Challenge vom ${new Date().toLocaleDateString('de-DE')}`;
      } else {
        sub = `Level ${g.level} · ${g.lines} Reihen`;
        if (def.bombs) sub += ` · ${g.stats.bombs} Bomben`;
        if (def.cascade && g.stats.chains) sub += ` · Kette ×${g.stats.chains + 1}`;
      }
      if (rank !== 0 && prevBest) {
        const pb = def.rank === 'time' ? NF.formatTime(prevBest.time) : fmt(prevBest.score);
        sub += (sub ? ' · ' : '') + `Rekord: ${pb}`;
      }
    }

    $('goTitle').textContent = title;
    $('goMainLabel').textContent = mainLabel;
    $('goMain').textContent = main;
    $('goSub').textContent = sub;
    $('goScore').textContent = fmt(g.score);
    $('goLines').textContent = g.lines;
    $('goLevel').textContent = g.level;
    $('goTime').textContent = NF.formatTime(g.time);
    $('goPps').textContent = g.time > 0 ? (g.stats.pieces / (g.time / 1000)).toFixed(2) : '0.00';
    $('goTspins').textContent = g.stats.tspins;
    $('goQuads').textContent = g.stats.quads;
    $('goCombo').textContent = Math.max(0, g.stats.maxCombo);
    $('newBest').classList.toggle('hidden', rank !== 0);
    $('btnReplay').classList.toggle('hidden', !(lastReplay && !def.versus));
    show('gameover');
  }

  // ---------- Replays ----------

  function startReplay(data, from) {
    if (!data) return;
    audio.init();
    replayReturn = from;
    player = new NF.ReplayPlayer(data);
    game = player.game;
    game2 = null;
    wire(game, renderer);
    setupLayout();
    renderer.clearEffects();
    ui.greyFrom = null;
    ui.hideBoard = false;
    ui.countdown = null;
    ui.race = null;
    replayEndT = 0;
    input.reset();
    state = 'replay';
    show(null);
    $('replayBar').classList.remove('hidden');
    music.level = game.level;
    music.start('game');
    updateReplayBar();
  }

  function updateReplayBar() {
    if (!player) return;
    const m = NF.MODES[player.data.mode];
    const sp = player.speed;
    $('replayInfo').textContent = `${m.name} · ${player.paused ? 'Pause' : (sp < 1 ? '½' : sp) + '×'}`;
    $('replayProg').style.width = (player.progress() * 100).toFixed(1) + '%';
  }

  function exitReplayView() {
    if (!player) return;
    player = null;
    $('replayBar').classList.add('hidden');
    input.reset();
  }

  function stopReplay() {
    if (!player) return;
    exitReplayView();
    music.stop(0.3);
    if (replayReturn === 'gameover') {
      state = 'over';
      overShown = true;
      show('gameover');
    } else {
      toMenu();
    }
  }

  // ---------- Buttons & Tasten ----------

  $('btnStart').addEventListener('click', newGame);
  $('btnResume').addEventListener('click', resume);
  $('btnRestart').addEventListener('click', newGame);
  $('btnAgain').addEventListener('click', newGame);
  $('btnMenu1').addEventListener('click', toMenu);
  $('btnMenu2').addEventListener('click', toMenu);
  $('btnReplay').addEventListener('click', () => startReplay(lastReplay, 'gameover'));
  $('btnBestReplay').addEventListener('click', () => startReplay(store.get(replayKey(mode), null), 'menu'));
  $('touchPause').addEventListener('pointerdown', (e) => { e.preventDefault(); pause(); });

  const SPEEDS = [0.5, 1, 2, 4, 8];

  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (settingsOpen) {
      if (e.code === 'Escape') closeSettings();
      return;
    }
    if (achOpen) {
      if (e.code === 'Escape' || e.code === 'Enter') closeAch();
      return;
    }
    if (state === 'replay' && player) {
      e.preventDefault();
      if (e.code === 'Escape' || e.code === 'Enter') stopReplay();
      else if (e.code === 'Space' || e.code === 'KeyP') player.paused = !player.paused;
      else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
        const i = SPEEDS.indexOf(player.speed) + (e.code === 'ArrowRight' ? 1 : -1);
        player.speed = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i))];
      }
      updateReplayBar();
      return;
    }
    // Menü: Modus mit den Pfeiltasten wählen
    if (state === 'menu' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) {
      const i = NF.MODE_ORDER.indexOf(mode);
      const cols = innerWidth >= 720 ? 5 : innerWidth > 560 ? 3 : 2;
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.code];
      const n = NF.MODE_ORDER.length;
      selectMode(NF.MODE_ORDER[(i + step + n * 2) % n]);
      audio.play('ui');
      e.preventDefault();
      return;
    }
    // Eine belegte Spieltaste hat Vorrang vor den Menü-Tasten
    if (state !== 'menu' && (input.isBound(e.code) || (input2.enabled && input2.isBound(e.code)))) return;
    switch (e.code) {
      case 'Escape':
      case 'KeyP':
        if (state === 'playing' || state === 'countdown') pause();
        else if (state === 'paused') resume();
        break;
      case 'KeyR':
        if (state !== 'menu') newGame();
        break;
      case 'KeyM':
        audio.init();
        S.set('sfxOn', !S.get('sfxOn'));
        applySettings();
        if (settingsOpen) fillSettings();
        break;
      case 'KeyN':
        audio.init();
        S.set('musicOn', !S.get('musicOn'));
        applySettings();
        if (settingsOpen) fillSettings();
        break;
      case 'Enter':
      case 'NumpadEnter':
        e.preventDefault();
        if (state === 'menu') newGame();
        else if (state === 'over' && overShown) newGame();
        else if (state === 'paused') resume();
        break;
    }
  });

  // Gamepad: Start / Back / A
  const onMeta = (m) => {
    firstGesture();
    if (settingsOpen) { if (m === 'start') closeSettings(); return; }
    if (achOpen) { if (m === 'start' || m === 'back' || m === 'confirm') closeAch(); return; }
    if (state === 'replay') { if (m === 'start' || m === 'back') stopReplay(); return; }
    if (m === 'start') {
      if (state === 'menu') newGame();
      else if (state === 'playing' || state === 'countdown') pause();
      else if (state === 'paused') resume();
      else if (state === 'over' && overShown) newGame();
    } else if (m === 'back') {
      if (state === 'playing' || state === 'countdown' || (state === 'over' && overShown)) newGame();
      else if (state === 'paused') toMenu();
    } else if (m === 'confirm') {
      if (state === 'menu') newGame();
      else if (state === 'over' && overShown) newGame();
      else if (state === 'paused') resume();
    }
  };
  input.onMeta = onMeta;
  input2.onMeta = onMeta;

  // Fenster verlässt den Fokus → automatisch pausieren
  addEventListener('blur', () => pause());
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  matchMedia('(pointer: coarse)').addEventListener('change', applySettings);

  // ---------- Ghost-Rennen ----------

  function updateRace() {
    if (!raceSamples || !game) { ui.race = null; return; }
    const gv = NF.ghostValue(raceSamples, game.time);
    if (gv == null) { ui.race = null; return; }
    if (game.mode.goalLines) {
      const d = game.lines - gv;
      ui.race = {
        text: d > 0 ? `+${d} Reihen` : d < 0 ? `${d} Reihen` : 'gleichauf',
        color: d > 0 ? '#3dff8b' : d < 0 ? '#ff6b8a' : '#ffffff',
        frac: gv / game.mode.goalLines,
      };
    } else {
      const d = game.score - gv;
      ui.race = {
        text: (d > 0 ? '+' : d < 0 ? '−' : '±') + fmt(Math.abs(d)),
        color: d > 0 ? '#3dff8b' : d < 0 ? '#ff6b8a' : '#ffffff',
        frac: null,
      };
    }
  }

  // ---------- Hauptschleife ----------

  let last = performance.now();
  let padShown = false;
  function frame(now) {
    const dt = Math.min(now - last, 100);
    last = now;
    const dtq = Math.round(dt * 10) / 10; // gerundet, damit Replays exakt gleich ablaufen

    input.pollPad();
    input2.pollPad();
    if (input.padConnected !== padShown) {
      padShown = input.padConnected;
      $('padHint').classList.toggle('hidden', !padShown);
    }

    if (state === 'countdown') {
      countT += dt;
      input.charge(dt);
      input2.charge(dt);
      const step = Math.floor(countT / COUNT_STEP);
      if (step !== countStep && step < 3) { countStep = step; audio.play('count'); }
      if (step >= 3) {
        state = 'playing';
        ui.countdown = null;
        audio.play('go');
        if (resuming && music.playing && music.mode === 'game') music.setMuffled(false);
        else { music.level = game.level; music.start('game'); }
        resuming = false;
        renderer.popup('GO!', '#3dff8b', { big: true, dur: 700 });
        if (game2) renderer2.popup('GO!', '#3dff8b', { big: true, dur: 700 });
      } else {
        ui.countdown = { text: String(3 - step), progress: (countT % COUNT_STEP) / COUNT_STEP };
      }
    } else if (state === 'playing') {
      input.update(dtq, game);
      if (recorder) recorder.frame(dtq);
      game.update(dtq);
      if (game2 && state === 'playing') {
        if (ai) ai.update(dtq);
        else input2.update(dtq, game2);
        game2.update(dtq);
      }
      if (state === 'playing') {
        ui.danger = Math.max(0, Math.min(1, (game.stackHeight() - 12) / 6));
        ui2.danger = game2 ? Math.max(0, Math.min(1, (game2.stackHeight() - 12) / 6)) : 0;
        music.level = game.level;
        music.danger = ai ? ui.danger : Math.max(ui.danger, ui2.danger);
        updateRace();
        // Letzte 10 Sekunden ticken
        const r = game.remainingTime();
        if (r != null && r <= 10000) {
          const sec = Math.ceil(r / 1000);
          if (sec !== lastTick && sec > 0) { lastTick = sec; audio.play(sec <= 3 ? 'tickLast' : 'tick'); }
        }
      }
    } else if (state === 'over') {
      overT += dt;
      const grey = NF.ROWS - Math.floor(overT / 35);
      if (game2) {
        ui.greyFrom = loser === 0 ? grey : null;
        ui2.greyFrom = loser === 1 ? grey : null;
      } else if (!game.finished) {
        ui.greyFrom = grey;
      }
      const wait = game2 ? 1800 : game.finished ? 1600 : 1100;
      if (overT > wait && !overShown) showResults();
    } else if (state === 'replay' && player) {
      player.advance(dt);
      music.level = game.level;
      if (player.done) {
        replayEndT += dt;
        if (replayEndT > 1800) stopReplay();
      }
      updateReplayBar();
    }

    ui.beat = music.beatPulse();
    renderer.draw(game, dt, ui);
    if (game2) {
      ui2.beat = ui.beat;
      ui2.hideBoard = ui.hideBoard;
      ui2.countdown = ui.countdown;
      ui2.titleColor = '#e8e6ff';
      renderer2.draw(game2, dt, ui2);
    }
    requestAnimationFrame(frame);
  }

  applySettings();
  renderModes();
  renderScores();
  updateMuteHint();
  show('menu');
  requestAnimationFrame(frame);

  NF.debug = {
    get game() { return game; }, get game2() { return game2; }, get state() { return state; },
    get lastReplay() { return lastReplay; }, get player() { return player; },
    newGame, selectMode, startReplay, music, renderer, renderer2, input, openSettings, closeSettings,
  };
})();
