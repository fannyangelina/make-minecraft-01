(function (TTI) {
'use strict';

const { BLOCKS, HOTBAR } = TTI;

// The heads-up display and the screens over it: hearts, crystal count, score, which
// island you are on, the hotbar, hints, and the title, pause, win and lose cards.


const $ = (id) => document.getElementById(id);

class UI {
  constructor() {
    this.hud = $('hud');
    this.hearts = [...$('hearts').children];
    this.crystalEl = $('crystals');
    this.scoreEl = $('score');
    this.islandEl = $('island');
    this.gateEl = $('gate-state');
    this.hintEl = $('hint');
    this.flashEl = $('flash');
    this.heldEl = $('held');
    this.slots = [];
    this.buildHotbar();
    this.selected = -1;
    this.setSelected(0);
  }

  buildHotbar() {
    const bar = $('hotbar');
    bar.innerHTML = '';
    HOTBAR.forEach((id, index) => {
      const block = BLOCKS[id];
      const slot = document.createElement('div');
      slot.className = 'slot';
      const hex = `#${block.side.toString(16).padStart(6, '0')}`;
      const top = `#${block.top.toString(16).padStart(6, '0')}`;
      slot.innerHTML = `<div class="block" style="background:${top};border-bottom:6px solid ${hex}"></div><div class="key">${index + 1}</div>`;
      bar.appendChild(slot);
      this.slots.push(slot);
    });
  }

  setSelected(index) {
    if (index === this.selected) return;
    this.selected = index;
    this.slots.forEach((slot, i) => slot.classList.toggle('sel', i === index));
    const block = BLOCKS[HOTBAR[index]];
    this.heldEl.textContent = block.name.toUpperCase();
  }

  setHearts(hearts) {
    this.hearts.forEach((heart, i) => heart.classList.toggle('empty', i >= hearts));
  }

  setCrystals(count, needed) {
    this.crystalEl.textContent = String(count);
    this.crystalEl.parentElement.lastElementChild.textContent = `/ ${needed} CRYSTALS`;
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

  hint(text, ms = 4200) {
    this.hintEl.textContent = text;
    this.hintEl.classList.add('show');
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => this.hintEl.classList.remove('show'), ms);
  }

  flash(kind) {
    this.flashEl.className = '';
    // restart the CSS animation
    void this.flashEl.offsetWidth;
    this.flashEl.className = kind;
  }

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
    $('win-score').textContent = String(score);
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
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
