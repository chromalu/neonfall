// Einstellungen: werden im Browser gespeichert (localStorage).
(function () {
  'use strict';
  const NF = window.NF;
  const KEY = 'neonfall.settings';

  NF.ACTIONS = [
    ['left', 'Links'],
    ['right', 'Rechts'],
    ['soft', 'Soft Drop'],
    ['hard', 'Hard Drop'],
    ['cw', 'Drehen rechts'],
    ['ccw', 'Drehen links'],
    ['r180', 'Drehen 180°'],
    ['hold', 'Hold'],
  ];

  // Je Aktion zwei Tasten (Haupt- und Zweittaste). e.code = physische Taste.
  NF.DEFAULT_KEYS = {
    left: ['ArrowLeft', null],
    right: ['ArrowRight', null],
    soft: ['ArrowDown', null],
    hard: ['Space', null],
    cw: ['ArrowUp', 'KeyX'],
    ccw: ['KeyZ', 'ControlLeft'],
    r180: ['KeyA', null],
    hold: ['KeyC', 'ShiftLeft'],
  };

  // Diese Tasten sind fürs Menü reserviert und können nicht belegt werden.
  NF.RESERVED_KEYS = ['Escape', 'Enter', 'NumpadEnter', 'Tab'];

  const DEFAULTS = {
    das: 167,
    arr: 33,
    sdf: 20,          // 41 = sofort
    musicOn: false,
    sfxOn: false,
    swipeSens: 100,
    musicVol: 70,
    sfxVol: 80,
    ghost: true,
    grid: true,
    effects: 'full', // full | reduced | off
    touch: 'auto',    // auto | on | off
    keys: NF.DEFAULT_KEYS,
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  NF.Settings = {
    data: clone(DEFAULTS),

    load() {
      try {
        const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
        this.data = Object.assign(clone(DEFAULTS), raw);
        this.data.keys = Object.assign(clone(NF.DEFAULT_KEYS), raw.keys || {});
      } catch (e) {
        this.data = clone(DEFAULTS);
      }
      return this.data;
    },

    save() {
      try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) { /* egal */ }
    },

    reset() {
      this.data = clone(DEFAULTS);
      this.save();
    },

    resetKeys() {
      this.data.keys = clone(NF.DEFAULT_KEYS);
      this.save();
    },

    get(k) { return this.data[k]; },
    set(k, v) { this.data[k] = v; this.save(); },

    // Taste einer Aktion zuweisen; die Taste wird bei allen anderen Aktionen entfernt.
    bindKey(action, slot, code) {
      for (const a of Object.keys(this.data.keys)) {
        this.data.keys[a] = this.data.keys[a].map((c) => (c === code ? null : c));
      }
      this.data.keys[action][slot] = code;
      this.save();
    },

    // { code: action } für die Eingabe-Logik
    bindingMap() {
      const map = {};
      for (const [a, codes] of Object.entries(this.data.keys)) {
        for (const c of codes) if (c) map[c] = a;
      }
      return map;
    },

    sdfValue() { return this.data.sdf >= 41 ? Infinity : this.data.sdf; },
  };

  // ---------- Tastennamen fürs Anzeigen ----------

  const NAMES = {
    ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
    Space: 'Leertaste', ShiftLeft: 'Shift', ShiftRight: 'Shift R',
    ControlLeft: 'Strg', ControlRight: 'Strg R', AltLeft: 'Alt', AltRight: 'Alt Gr',
    MetaLeft: 'Cmd', MetaRight: 'Cmd R', Backspace: '⌫', CapsLock: 'Caps',
  };
  // Satzzeichen-Tasten (Annahme: deutsches Layout, falls der Browser es nicht verrät)
  const PUNCT = {
    Backquote: '^', Minus: 'ß', Equal: '´', BracketLeft: 'Ü', BracketRight: '+',
    Semicolon: 'Ö', Quote: 'Ä', Backslash: '#', Comma: ',', Period: '.', Slash: '-',
    IntlBackslash: '<',
  };
  let layoutMap = null;
  // Chrome/Edge kennen das echte Tastaturlayout (z. B. QWERTZ: KeyZ = "Y")
  if (navigator.keyboard && navigator.keyboard.getLayoutMap) {
    navigator.keyboard.getLayoutMap().then((m) => { layoutMap = m; NF.Settings.onLayout && NF.Settings.onLayout(); }).catch(() => {});
  }
  const isGerman = (navigator.language || '').toLowerCase().startsWith('de');

  NF.keyName = function (code) {
    if (!code) return '—';
    if (NAMES[code]) return NAMES[code];
    if (layoutMap && layoutMap.get(code)) return layoutMap.get(code).toUpperCase();
    if (PUNCT[code]) return PUNCT[code];
    if (code.startsWith('Key')) {
      const ch = code.slice(3);
      if (isGerman && ch === 'Z') return 'Y';
      if (isGerman && ch === 'Y') return 'Z';
      return ch;
    }
    if (code.startsWith('Digit')) return code.slice(5);
    if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
    return code;
  };
})();
