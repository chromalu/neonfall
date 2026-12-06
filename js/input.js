// Eingabe: Tastatur, Gamepad und Touch-Knöpfe.
// DAS = Verzögerung beim Gedrückthalten, ARR = Wiederholrate danach.
(function () {
  'use strict';
  const NF = window.NF;

  // Gamepad (Standard-Belegung, z. B. Xbox / PlayStation / Switch Pro)
  const PAD_MAP = {
    0: 'ccw',   // A / Kreuz
    1: 'cw',    // B / Kreis
    2: 'r180',  // X / Quadrat
    3: 'hold',  // Y / Dreieck
    4: 'hold',  // LB
    5: 'hold',  // RB
    6: 'ccw',   // LT
    7: 'cw',    // RT
    12: 'hard', // Steuerkreuz oben
    13: 'soft', // unten
    14: 'left', // links
    15: 'right', // rechts
    axL: 'left', axR: 'right', axD: 'soft',
  };
  const PAD_META = { 9: 'start', 8: 'back' };

  NF.Input = class Input {
    constructor() {
      this.bindings = {};
      this.das = 167;
      this.arr = 33;
      this.keys = new Set();
      this.queue = [];
      this.dir = 0;
      this.dasTimer = 0;
      this.arrDone = 0;
      this.padPrev = new Set();
      this.padIndex = 0;     // welches Gamepad (0 = erstes, 1 = zweites)
      this.enabled = true;
      this.padConnected = false;
      this.onMeta = null;   // Callback für Start/Back am Gamepad
      this.capture = null;  // Callback, wenn gerade eine Taste neu belegt wird
      addEventListener('keydown', (e) => this.keyDown(e));
      addEventListener('keyup', (e) => this.keyUp(e));
      addEventListener('blur', () => this.reset());
      addEventListener('gamepadconnected', () => { this.padConnected = true; });
      addEventListener('gamepaddisconnected', () => { this.padConnected = false; });
    }

    applySettings(s) {
      this.bindings = s.bindingMap();
      this.das = s.get('das');
      this.arr = s.get('arr');
    }

    actionOf(code) {
      if (code.startsWith('Pad:')) return PAD_MAP[code.slice(4)];
      if (code.startsWith('Touch:')) return code.slice(6);
      return this.bindings[code];
    }

    isHeld(action) {
      for (const code of this.keys) if (this.actionOf(code) === action) return true;
      return false;
    }

    // Wird eine Taste gerade für eine Aktion benutzt? (dann keine Menü-Funktion)
    isBound(code) { return !!this.bindings[code]; }

    setDir(d) {
      this.dir = d;
      this.dasTimer = 0;
      this.arrDone = 0;
    }

    // ---------- gemeinsame Logik für alle Eingabegeräte ----------

    press(code) {
      const a = this.actionOf(code);
      if (!a || this.keys.has(code)) return;
      this.keys.add(code);
      if (a === 'left' || a === 'right') {
        this.setDir(a === 'left' ? -1 : 1);
        this.queue.push(a);
      } else if (a !== 'soft') {
        this.queue.push(a);
      }
    }

    release(code) {
      const a = this.actionOf(code);
      if (!a || !this.keys.has(code)) return;
      this.keys.delete(code);
      if (this.isHeld(a)) return;
      if ((a === 'left' && this.dir === -1) || (a === 'right' && this.dir === 1)) {
        const other = a === 'left' ? 'right' : 'left';
        this.setDir(this.isHeld(other) ? (other === 'left' ? -1 : 1) : 0);
      }
    }

    keyDown(e) {
      if (this.capture) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) this.capture(e.code);
        return;
      }
      if (!this.enabled || !this.bindings[e.code]) return;
      e.preventDefault();
      if (e.repeat) return;
      this.press(e.code);
    }

    keyUp(e) {
      if (!this.enabled || !this.bindings[e.code]) return;
      this.release(e.code);
    }

    // ---------- Gamepad ----------

    pollPad() {
      if (!navigator.getGamepads) return;
      if (!this.enabled) return;
      const pads = Array.from(navigator.getGamepads()).filter((p) => p && p.connected);
      const pad = pads[this.padIndex] || null;
      this.padCount = pads.length;
      const now = new Set();
      if (pad) {
        this.padConnected = true;
      } else if (this.padIndex === 0) {
        this.padConnected = false;
      }
      if (pad) {
        pad.buttons.forEach((b, i) => { if (b && (b.pressed || b.value > 0.5)) now.add(String(i)); });
        const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
        if (ax < -0.55) now.add('axL');
        if (ax > 0.55) now.add('axR');
        if (ay > 0.6) now.add('axD');
      }
      for (const b of now) {
        if (this.padPrev.has(b)) continue;
        if (PAD_META[b]) { if (this.onMeta) this.onMeta(PAD_META[b]); continue; }
        if (this.onMeta && (b === '0')) this.onMeta('confirm');
        if (PAD_MAP[b]) this.press('Pad:' + b);
      }
      for (const b of this.padPrev) {
        if (!now.has(b) && PAD_MAP[b]) this.release('Pad:' + b);
      }
      this.padPrev = now;
    }

    // ---------- Touch-Knöpfe ----------

    bindTouch(root) {
      root.querySelectorAll('[data-action]').forEach((el) => {
        const code = 'Touch:' + el.dataset.action;
        const down = (e) => {
          e.preventDefault();
          el.classList.add('down');
          if (navigator.vibrate) navigator.vibrate(8);
          this.press(code);
        };
        const up = (e) => {
          e.preventDefault();
          el.classList.remove('down');
          this.release(code);
        };
        el.addEventListener('pointerdown', down);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
        el.addEventListener('pointerleave', up);
        el.addEventListener('contextmenu', (e) => e.preventDefault());
      });
    }

    // Alles loslassen und Warteschlange leeren (z. B. beim Spielstart).
    reset() {
      this.keys.clear();
      this.queue.length = 0;
      this.setDir(0);
    }

    // Während des Countdowns: DAS schon aufladen, aber noch nichts bewegen.
    charge(dt) {
      this.queue.length = 0;
      if (this.dir) this.dasTimer = Math.min(this.das, this.dasTimer + dt);
    }

    update(dt, game) {
      for (const a of this.queue) {
        if (game.over) break;
        switch (a) {
          case 'left': game.move(-1); break;
          case 'right': game.move(1); break;
          case 'cw': game.rotate(1); break;
          case 'ccw': game.rotate(-1); break;
          case 'r180': game.rotate(2); break;
          case 'hard': game.hardDrop(); break;
          case 'hold': game.holdPiece(); break;
        }
      }
      this.queue.length = 0;
      if (game.over) return;

      game.softDrop = this.isHeld('soft');

      if (this.dir) {
        this.dasTimer += dt;
        if (this.dasTimer >= this.das) {
          if (this.arr === 0) {
            while (game.move(this.dir)) { /* bis zur Wand */ }
          } else {
            const due = Math.floor((this.dasTimer - this.das) / this.arr) + 1;
            while (this.arrDone < due) {
              this.arrDone++;
              game.move(this.dir);
            }
          }
        }
      }
    }
  };
})();
