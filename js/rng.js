// Zufall mit Startwert (Seed) und 7er-Beutel.
(function () {
  'use strict';
  const NF = window.NF;

  // Kleiner, schneller Zufallsgenerator. Gleicher Seed = gleiche Folge
  // (wichtig für Tagesherausforderung und Replays später).
  NF.mulberry32 = function (seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  // Jeder der 7 Steine kommt genau einmal pro Beutel, in zufälliger Reihenfolge.
  NF.Bag = class Bag {
    constructor(seed) {
      this.rand = NF.mulberry32(seed);
      this.queue = [];
    }
    refill() {
      const bag = NF.PIECES.slice();
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.rand() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      this.queue.push(...bag);
    }
    next() {
      while (this.queue.length < NF.NEXT_COUNT + 1) this.refill();
      return this.queue.shift();
    }
    peek(n) {
      while (this.queue.length < n) this.refill();
      return this.queue.slice(0, n);
    }
  };
})();
