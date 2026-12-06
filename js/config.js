// Grundeinstellungen, Steinformen, Dreh-Tabellen und Farben.
(function () {
  'use strict';
  const NF = (window.NF = window.NF || {});

  // Spielfeld: 10 breit, 40 hoch. Sichtbar sind die unteren 20 Reihen,
  // darüber liegt ein unsichtbarer Puffer, in dem die Steine erscheinen.
  NF.COLS = 10;
  NF.ROWS = 40;
  NF.VISIBLE = 20;
  NF.HIDDEN = NF.ROWS - NF.VISIBLE;

  NF.LOCK_DELAY = 500;       // ms, bis ein liegender Stein festsitzt
  NF.MAX_RESETS = 15;        // so oft darf man den Lock-Timer durch Bewegen zurücksetzen
  NF.SOFT_DROP_FACTOR = 20;  // Soft Drop = 20-fache Fallgeschwindigkeit
  NF.LINES_PER_LEVEL = 10;
  NF.NEXT_COUNT = 5;
  NF.OVERTIME_START = 60000; // Duell: ab hier Verlängerung (mehr Müll)
  NF.OVERTIME_STEP = 30000;

  NF.PIECES = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'];

  // Startausrichtung jedes Steins (1 = Block).
  const SHAPES = {
    I: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
    J: [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
    L: [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
    O: [[1, 1], [1, 1]],
    S: [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
    T: [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
    Z: [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
  };

  function rotateCW(m) {
    const n = m.length;
    return m.map((row, r) => row.map((_, c) => m[n - 1 - c][r]));
  }
  function toCells(m) {
    const cells = [];
    m.forEach((row, y) => row.forEach((v, x) => { if (v) cells.push([x, y]); }));
    return cells;
  }

  // NF.STATES[typ][drehung] = Liste der Block-Koordinaten [x, y].
  // Drehung: 0 = Start, 1 = rechts, 2 = umgedreht, 3 = links.
  NF.STATES = {};
  for (const t of NF.PIECES) {
    let m = SHAPES[t];
    NF.STATES[t] = [];
    for (let i = 0; i < 4; i++) {
      NF.STATES[t].push(toCells(m));
      m = rotateCW(m);
    }
  }

  NF.SPAWN_X = { I: 3, J: 3, L: 3, O: 4, S: 3, T: 3, Z: 3 };
  NF.SPAWN_Y = NF.HIDDEN - 2;

  // Wall-Kick-Tabellen: [dx, dy] mit dy nach OBEN positiv.
  // Wenn eine Drehung blockiert ist, werden diese Verschiebungen der Reihe nach probiert.
  NF.KICKS_JLSTZ = {
    '01': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '10': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '12': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '21': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '23': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '32': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '30': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '03': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  };
  NF.KICKS_I = {
    '01': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '10': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '12': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
    '21': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '23': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '32': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '30': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '03': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  };
  NF.KICKS_180 = {
    '02': [[0, 0], [0, 1], [1, 1], [-1, 1], [1, 0], [-1, 0]],
    '20': [[0, 0], [0, -1], [-1, -1], [1, -1], [-1, 0], [1, 0]],
    '13': [[0, 0], [1, 0], [1, 2], [1, 1], [0, 2], [0, 1]],
    '31': [[0, 0], [-1, 0], [-1, 2], [-1, 1], [0, 2], [0, 1]],
  };

  NF.COLORS = {
    I: '#22e4ff',
    J: '#3b6dff',
    L: '#ff9b2f',
    O: '#ffe13a',
    S: '#3dff8b',
    T: '#c64bff',
    Z: '#ff3b6e',
    G: '#4a4f6a', // grau (Game Over)
    X: '#5d6380', // Müll-Reihen (Survival)
  };

  // Spielmodi. rank = wonach die Bestenliste sortiert wird.
  NF.MODES = {
    marathon: {
      id: 'marathon', name: 'Marathon', short: 'Endlos',
      desc: 'Endlos spielen. Alle 10 Reihen steigt das Level und alles wird schneller.',
      levelUp: true, startLevel: true, rank: 'score',
    },
    sprint: {
      id: 'sprint', name: 'Sprint', short: '40 Reihen',
      desc: 'Räume 40 Reihen so schnell du kannst. Nur die Zeit zählt.',
      goalLines: 40, rank: 'time',
    },
    ultra: {
      id: 'ultra', name: 'Ultra', short: '2 Minuten',
      desc: 'Zwei Minuten Zeit. Hol so viele Punkte wie möglich – T-Spins und Combos lohnen sich!',
      timeLimit: 120000, rank: 'score',
    },
    daily: {
      id: 'daily', name: 'Tages-Challenge', short: 'Jeden Tag neu',
      desc: 'Wie Ultra, aber jeden Tag mit derselben festen Steinfolge. Schaffst du heute mehr als gestern?',
      timeLimit: 120000, daily: true, rank: 'score',
    },
    survival: {
      id: 'survival', name: 'Survival', short: 'Müll von unten',
      desc: 'Von unten schieben sich Müll-Reihen ins Feld – immer schneller. Halte so lange durch wie möglich.',
      levelUp: true, startLevel: true, garbage: true, rank: 'score',
    },
    zen: {
      id: 'zen', name: 'Zen', short: 'Ohne Druck',
      desc: 'Kein Game Over, kein Zeitdruck. Wenn das Feld voll ist, wird es einfach geleert.',
      noGameOver: true, rank: null,
    },
  };
  Object.assign(NF.MODES, {
    bombs: {
      id: 'bombs', name: 'Bomben', short: 'Sprengsteine',
      desc: 'Manche Steine tragen eine Bombe. Räumst du ihre Reihe ab, sprengt sie ein 3×3-Loch in den Stapel.',
      levelUp: true, startLevel: true, bombs: true, rank: 'score',
    },
    cascade: {
      id: 'cascade', name: 'Kaskade', short: 'Blöcke fallen nach',
      desc: 'Nach dem Abräumen fallen lose Blockgruppen nach unten – das kann ganze Kettenreaktionen auslösen!',
      levelUp: true, startLevel: true, cascade: true, rank: 'score',
    },
    vsai: {
      id: 'vsai', name: 'Gegen KI', short: 'Duell',
      desc: 'Duell gegen den Computer. Abgeräumte Reihen schicken Müll zum Gegner – wer oben anstößt, verliert.',
      versus: true, ai: true, rank: null,
    },
    versus: {
      id: 'versus', name: '2 Spieler', short: 'Eine Tastatur',
      desc: 'Zu zweit an einer Tastatur oder mit zwei Gamepads. Abgeräumte Reihen schicken Müll zum Gegner.',
      versus: true, rank: null,
    },
  });
  NF.MODE_ORDER = ['marathon', 'sprint', 'ultra', 'daily', 'survival', 'zen', 'bombs', 'cascade', 'vsai', 'versus'];

  // Seed aus dem heutigen Datum (gleich für alle Spieler an einem Tag)
  NF.todayKey = function () {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  NF.seedFromString = function (str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  };
})();
