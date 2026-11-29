(function (TTI) {
'use strict';

const { BLOCKS, HOTBAR } = TTI;

// The heads-up display and the cards above it: hearts, crystals, score, which island
// the player is on, the gate's state, the hotbar, hints, flashes, and the title, pause,
// win and lose screens.

const $ = (id) => document.getElementById(id);

const hex = (value) => `#${value.toString(16).padStart(6, '0')}`;

class UI {
  constructor() {
    this.hud = $('hud');
    this.hearts = [...$('hearts').children];
    this.crystalEl = $('crystals');
    this.crystalNeedEl = $('crystal-need');
    this.scoreEl = $('score');
    this.islandEl = $('island');
    this.gateEl = $('gate-state');
    this.hintEl = $('hint');
    this.flashEl = $('flash');
    this.heldEl = $('held');
    this.slots = [];
    this.selected = -1;
    this.buildHotbar();
    this.setSelected(0);
  }

  buildHotbar() {
    const bar = $('hotbar');
    bar.innerHTML = '';
    HOTBAR.forEach((id, index) => {
      const block = BLOCKS[id];
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.innerHTML =
        `<div class="block" style="background:${hex(block.top)};` +
        `border-bottom:6px solid ${hex(block.side)}"></div>` +
        `<div class="key">${index + 1}</div>`;
      bar.appendChild(slot);
      this.slots.push(slot);
    });
  }

  setSelected(index) {
    if (index === this.selected) return;
    this.selected = index;
    this.slots.forEach((slot, i) => slot.classList.toggle('sel', i === index));
    this.heldEl.textContent = BLOCKS[HOTBAR[index]].name.toUpperCase();
  }

  setHearts(hearts) {
    this.hearts.forEach((heart, i) => heart.classList.toggle('empty', i >= hearts));
  }

  setCrystals(count, needed) {
    this.crystalEl.textContent = String(count);
    this.crystalNeedEl.textContent = `/ ${needed} CRYSTALS`;
  }

  setScore(score) {
    this.scoreEl.textContent = String(score);
  }

  setIsland(underside) {
    this.islandEl.innerHTML = underside ? 'UNDER<b>SIDE</b>' : 'APEX <b>ISLAND</b>';
    this.islandEl.classList.toggle('under', underside);
  }

  setGate(lit) {
    this.gateEl.textContent = lit ? 'SKY GATE LIT' : 'SKY GATE DORMANT';
    this.gateEl.classList.toggle('lit', lit);
  }

  setHudVisible(visible) {
    this.hud.classList.toggle('on', visible);
  }

  /** A one-line message above the crosshair, which fades itself out. */
  hint(text, ms = 4200) {
    this.hintEl.textContent = text;
    this.hintEl.classList.add('show');
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => this.hintEl.classList.remove('show'), ms);
  }

  /** Play the flip or hurt screen flash. Pass null to clear it. */
  flash(kind) {
    this.flashEl.className = '';
    void this.flashEl.offsetWidth; // restart the CSS animation
    this.flashEl.className = kind || '';
  }

  /** Show one screen ('title' | 'pause' | 'win' | 'lose') or none (null). */
  showScreen(name) {
    for (const id of ['title', 'pause', 'win', 'lose']) {
      $(`screen-${id}`).classList.toggle('on', id === name);
    }
  }

  setPauseStats(crystals, score) {
    $('pause-crystals').textContent = String(crystals);
    $('pause-score').textContent = String(score);
  }

  setWinStats(score, seconds, flips) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    $('win-score').textContent = String(score);
    $('win-time').textContent = `${m}:${String(s).padStart(2, '0')}`;
    $('win-flips').textContent = String(flips);
  }

  setLoseStats(score, crystals, flips) {
    $('lose-score').textContent = String(score);
    $('lose-crystals').textContent = String(crystals);
    $('lose-flips').textContent = String(flips);
  }
}

Object.assign(TTI, {
  UI,
});
})(window.TTI = window.TTI || {});
