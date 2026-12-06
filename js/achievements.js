// Erfolge: kleine Ziele, die man nebenbei freischaltet. Gespeichert im Browser.
(function () {
  'use strict';
  const NF = window.NF;
  const KEY = 'neonfall.achievements';

  // check(e, g, ctx): e = Ereignis, g = Spiel, ctx = Zusatzinfos (z. B. KI-Stärke)
  NF.ACHIEVEMENTS = [
    { id: 'quad', icon: '▮', name: 'Vierfach', desc: 'Räume 4 Reihen auf einmal ab.',
      check: (e) => e.type === 'clear' && e.n === 4 },
    { id: 'tspin', icon: '⟳', name: 'Dreh-Künstler', desc: 'Schaffe einen T-Spin, der Reihen abräumt.',
      check: (e) => e.type === 'clear' && e.tspin === 'full' && e.n > 0 },
    { id: 'tst', icon: '✦', name: 'T-Spin Triple', desc: 'Räume mit einem T-Spin 3 Reihen ab.',
      check: (e) => e.type === 'clear' && e.tspin === 'full' && e.n === 3 },
    { id: 'b2b', icon: '»', name: 'Doppelschlag', desc: 'Schaffe ein Back-to-Back.',
      check: (e) => e.type === 'clear' && e.b2b },
    { id: 'combo5', icon: '⛓', name: 'Kettenreaktion', desc: 'Erreiche eine Combo ×5.',
      check: (e) => e.type === 'clear' && e.combo >= 5 },
    { id: 'pc', icon: '✧', name: 'Blitzblank', desc: 'Räume das ganze Feld leer (Perfect Clear).',
      check: (e) => e.type === 'clear' && e.pc },
    { id: 'lvl10', icon: '⑩', name: 'Zweistellig', desc: 'Erreiche Level 10.',
      check: (e, g) => e.type === 'levelup' && !g.mode.versus && g.level >= 10 },
    { id: 'lvl15', icon: '⚡', name: 'Überschall', desc: 'Erreiche Level 15.',
      check: (e, g) => e.type === 'levelup' && !g.mode.versus && g.level >= 15 },
    { id: 'lines100', icon: '☰', name: 'Hundert Reihen', desc: 'Räume 100 Reihen in einer Runde ab.',
      check: (e, g) => e.type === 'clear' && g.lines >= 100 },
    { id: 'score100k', icon: '★', name: 'Sechsstellig', desc: 'Hol 100.000 Punkte in einer Runde.',
      check: (e, g) => e.type === 'clear' && g.score >= 100000 },
    { id: 'sprint', icon: '⚑', name: 'Sprinter', desc: 'Schaff den Sprint (40 Reihen).',
      check: (e, g) => e.type === 'finish' && g.mode.id === 'sprint' && e.reason === 'goal' },
    { id: 'sprint60', icon: '⏱', name: 'Unter einer Minute', desc: 'Schaff den Sprint in unter 60 Sekunden.',
      check: (e, g) => e.type === 'finish' && g.mode.id === 'sprint' && e.reason === 'goal' && g.time < 60000 },
    { id: 'ultra', icon: '⌛', name: 'Zeitjäger', desc: 'Hol im Ultra-Modus 30.000 Punkte.',
      check: (e, g) => e.type === 'finish' && g.mode.id === 'ultra' && g.score >= 30000 },
    { id: 'daily', icon: '☀', name: 'Tagesaufgabe', desc: 'Spiel eine Tages-Challenge.',
      check: (e, g) => e.type === 'end' && g.mode.daily && g.stats.pieces >= 20 },
    { id: 'survive', icon: '⛨', name: 'Zäh', desc: 'Überlebe 3 Minuten im Survival.',
      check: (e, g) => g.mode.id === 'survival' && g.time >= 180000 },
    { id: 'bomb', icon: '✹', name: 'Sprengmeister', desc: 'Lass eine Bombe hochgehen.',
      check: (e) => e.type === 'bomb' },
    { id: 'cascade', icon: '⇊', name: 'Domino', desc: 'Löse eine Kaskaden-Kette aus.',
      check: (e) => e.type === 'clear' && e.chain >= 1 },
    { id: 'aiwin', icon: '♟', name: 'Maschinenbrecher', desc: 'Besiege die KI.',
      check: (e, g, c) => e.type === 'win' && c.ai },
    { id: 'aiextrem', icon: '♛', name: 'Unaufhaltsam', desc: 'Besiege die KI auf „Extrem“.',
      check: (e, g, c) => e.type === 'win' && c.ai === 'extrem' },
    { id: 'overtime', icon: '⏲', name: 'Nachspielzeit', desc: 'Gewinne ein Duell in der Verlängerung.',
      check: (e, g, c) => e.type === 'win' && g.overtime() > 0 },
    { id: 'pps', icon: '✋', name: 'Flinke Finger', desc: 'Spiel 100 Steine mit mehr als 2 Steinen pro Sekunde.',
      check: (e, g) => e.type === 'end' && !g.mode.versus && g.stats.pieces >= 100 && g.stats.pieces / (g.time / 1000) > 2 },
  ];

  NF.Achievements = class Achievements {
    constructor() {
      try { this.got = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { this.got = {}; }
      this.onUnlock = null;
    }

    has(id) { return !!this.got[id]; }
    count() { return NF.ACHIEVEMENTS.filter((a) => this.got[a.id]).length; }

    // Prüft alle noch fehlenden Erfolge für ein Ereignis
    test(e, game, ctx = {}) {
      for (const a of NF.ACHIEVEMENTS) {
        if (this.got[a.id]) continue;
        let ok = false;
        try { ok = a.check(e, game, ctx); } catch (err) { ok = false; }
        if (!ok) continue;
        this.got[a.id] = Date.now();
        try { localStorage.setItem(KEY, JSON.stringify(this.got)); } catch (err) { /* egal */ }
        if (this.onUnlock) this.onUnlock(a);
      }
    }

    // Spiel beobachten (nur das eigene, nicht Replays)
    watch(game, ctx) {
      const t = (type) => (d) => this.test(Object.assign({ type }, d), game, ctx);
      for (const type of ['clear', 'levelup', 'bomb', 'finish', 'garbage']) game.on(type, t(type));
    }

    reset() {
      this.got = {};
      try { localStorage.removeItem(KEY); } catch (e) { /* egal */ }
    }
  };
})();
