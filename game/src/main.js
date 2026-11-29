(function (TTI) {
'use strict';

const {
  generate, SPAWN, GATE, raycast, getBlock,
  world: store, BLOCKS, HOTBAR, breakBlock, placeBlock,
  Gravity, BAND_Y0, BAND_Y1, Player, GameRenderer, audio, UI,
} = TTI;

// The game itself: input, the frame loop, the state machine (title, playing, paused,
// won, lost), mining and placing, hearts, the Sky Gate and the day cycle.

const NEEDED = 8;
const MAX_HEARTS = 3;
const DAY_LENGTH = 260;
const REACH = 6.2;
const VOID_LOW = -26;
const VOID_HIGH = 38;

const canvas = document.getElementById('game');
const ui = new UI();
const renderer = new GameRenderer(canvas);
const player = new Player();
const gravity = new Gravity();

const state = {
  mode: 'title',   // title | playing | paused | won | lost
  hearts: MAX_HEARTS,
  crystals: 0,
  score: 0,
  gateLit: false,
  dayT: 0.31,
  elapsed: 0,
  titleTime: 0,
  seed: 12,
  selected: 0,
};

const input = { forward: false, back: false, left: false, right: false, jump: false, sprint: false };
const mouse = { left: false, right: false };

let target = null;
let mining = null;
let placeTimer = 0;
let hadLock = false;
let lastIsland = null;

// ---------------------------------------------------------------- first world

generate(state.seed);
renderer.buildAll();
renderer.ensureCrystalGlows();
player.reset(SPAWN, 0);
ui.setHudVisible(false);
ui.showScreen('title');

/** The slow orbit behind the title card, level with the flip band. */
const titleCam = { radius: 44, height: 5.4, target: 7.2, speed: 0.045, angle: 0.9 };

// ---------------------------------------------------------------- state changes

function lockPointer() {
  if (document.pointerLockElement === canvas) return;
  try {
    const request = canvas.requestPointerLock();
    if (request && typeof request.catch === 'function') request.catch(() => {});
  } catch {
    // pointer lock is a nicety; the game runs without it
  }
}

function startGame(fresh) {
  if (fresh) {
    state.seed = 12 + Math.floor(Math.random() * 9000);
    generate(state.seed);
    renderer.buildAll();
    renderer.ensureCrystalGlows();
  }

  state.mode = 'playing';
  state.hearts = MAX_HEARTS;
  state.crystals = 0;
  state.score = 0;
  state.gateLit = false;
  state.elapsed = 0;
  state.dayT = 0.31;
  state.selected = 0;
  state.titleTime = 0;

  gravity.reset();
  player.up = 1;
  player.reset(SPAWN, 0);

  mining = null;
  target = null;
  input.jump = false;
  mouse.left = false;
  mouse.right = false;
  lastIsland = null;

  ui.setHearts(state.hearts);
  ui.setCrystals(state.crystals, NEEDED);
  ui.setScore(state.score);
  ui.setGate(false);
  ui.setSelected(0);
  ui.setIsland(false);
  ui.showScreen(null);
  ui.setHudVisible(true);
  ui.hint('Mine the sky-crystals to light the gate. Leap into the shimmer to fall upward.', 7000);

  audio.start();
  lockPointer();
}

function pauseGame() {
  if (state.mode !== 'playing') return;
  state.mode = 'paused';
  ui.setPauseStats(state.crystals, state.score);
  ui.showScreen('pause');
  mouse.left = false;
  mouse.right = false;
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

function resumeGame() {
  if (state.mode !== 'paused') return;
  state.mode = 'playing';
  ui.showScreen(null);
  audio.start();
  lockPointer();
}

function winGame() {
  state.mode = 'won';
  ui.showScreen('win');
  ui.setWinStats(state.score, state.elapsed, gravity.flips);
  ui.setHudVisible(false);
  audio.win();
  mouse.left = false;
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

function loseGame() {
  state.mode = 'lost';
  ui.showScreen('lose');
  ui.setLoseStats(state.score, state.crystals, gravity.flips);
  ui.setHudVisible(false);
  mouse.left = false;
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

// ---------------------------------------------------------------- actions

function lightGate() {
  state.gateLit = true;
  state.score += 250;
  ui.setGate(true);
  ui.setScore(state.score);
  ui.hint('The Sky Gate is lit — step through the arch on the apex island.', 9000);
  audio.gate();
}

function breakBlockAt(t) {
  const bloom = breakBlock(store, t.x, t.y, t.z);
  if (!bloom.id) return;

  renderer.markDirty(t.x, t.z);
  renderer.spawnBreakSparks(t.x, t.y, t.z, bloom.id);

  if (bloom.crystal) {
    state.crystals += 1;
    state.score += 100;
    audio.crystal();
    ui.setCrystals(state.crystals, NEEDED);
    if (state.crystals >= NEEDED && !state.gateLit) lightGate();
    else ui.hint(`Sky-crystal gathered — ${Math.max(0, NEEDED - state.crystals)} to go.`);
  } else {
    state.score += 4;
    audio.mine(1.25);
  }
  ui.setScore(state.score);
}

function placeHeld() {
  if (!target) return;
  const id = HOTBAR[state.selected];
  const x = target.x + target.nx;
  const y = target.y + target.ny;
  const z = target.z + target.nz;
  if (placeBlock(store, x, y, z, id, player.box())) {
    renderer.markDirty(x, z);
    state.score += 15;
    ui.setScore(state.score);
    audio.place();
  }
}

function selectSlot(index) {
  state.selected = ((index % HOTBAR.length) + HOTBAR.length) % HOTBAR.length;
  ui.setSelected(state.selected);
}

function fellIntoVoid() {
  state.hearts -= 1;
  ui.setHearts(state.hearts);
  ui.flash('hurt');
  audio.hurt();

  if (state.hearts <= 0) {
    loseGame();
    return;
  }

  gravity.reset();
  player.up = 1;
  player.reset(SPAWN, 0);
  lastIsland = null;
  ui.setIsland(false);
  ui.hint(`The sky took a heart — ${state.hearts} left.`, 5200);
}

/** Win by stepping through the lit arch on the apex island. */
function checkGate() {
  if (!state.gateLit) return;
  const dx = player.pos.x - GATE.x;
  const dz = player.pos.z - GATE.z;
  if (Math.abs(dx) < 2.4 && Math.abs(dz) < 2.6 && player.pos.y > 0 && player.pos.y < 7) winGame();
}

// ---------------------------------------------------------------- input

const moveKeys = {
  KeyW: 'forward',
  KeyS: 'back',
  KeyA: 'left',
  KeyD: 'right',
  ArrowUp: 'forward',
  ArrowDown: 'back',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

window.addEventListener('keydown', (event) => {
  if (event.repeat && event.code !== 'Space') return;
  const code = event.code;

  if (moveKeys[code]) {
    input[moveKeys[code]] = true;
    event.preventDefault();
    return;
  }
  if (code === 'ShiftLeft' || code === 'ShiftRight') {
    input.sprint = true;
    return;
  }
  if (code === 'Space') {
    input.jump = true;
    if (state.mode === 'playing') event.preventDefault();
    return;
  }
  if (code.startsWith('Digit')) {
    const n = Number(code.slice(5));
    if (n >= 1 && n <= 7) selectSlot(n - 1);
    return;
  }
  if (code === 'KeyP') {
    if (state.mode === 'playing') pauseGame();
    else if (state.mode === 'paused') resumeGame();
    return;
  }
  if (code === 'Escape') {
    // Esc also releases the pointer, which pauses on its own; never resume here.
    if (state.mode === 'playing') pauseGame();
    return;
  }
  if (code === 'KeyM') {
    audio.setMuted(!audio.muted);
    ui.hint(audio.muted ? 'Sound muted.' : 'Sound on.', 1800);
  }
});

window.addEventListener('keyup', (event) => {
  const code = event.code;
  if (moveKeys[code]) input[moveKeys[code]] = false;
  if (code === 'ShiftLeft' || code === 'ShiftRight') input.sprint = false;
  if (code === 'Space') input.jump = false;
});

window.addEventListener('blur', () => {
  input.forward = input.back = input.left = input.right = input.jump = input.sprint = false;
  mouse.left = mouse.right = false;
});

canvas.addEventListener('mousedown', (event) => {
  if (state.mode !== 'playing') return;
  if (event.button === 0) {
    mouse.left = true;
    mining = null;
  } else if (event.button === 2) {
    mouse.right = true;
    placeTimer = 0;
  }
});

window.addEventListener('mouseup', (event) => {
  if (event.button === 0) {
    mouse.left = false;
    mining = null;
  }
  if (event.button === 2) mouse.right = false;
});

window.addEventListener('contextmenu', (event) => event.preventDefault());

window.addEventListener('mousemove', (event) => {
  if (state.mode !== 'playing' || document.pointerLockElement !== canvas) return;
  player.turn(event.movementX || 0, event.movementY || 0);
});

window.addEventListener('wheel', (event) => {
  if (state.mode !== 'playing') return;
  selectSlot(state.selected + (event.deltaY > 0 ? 1 : -1));
}, { passive: true });

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) {
    hadLock = true;
    return;
  }
  if (hadLock) {
    hadLock = false;
    if (state.mode === 'playing') pauseGame();
  }
});

document.getElementById('btn-play').addEventListener('click', () => startGame(false));
document.getElementById('btn-resume').addEventListener('click', resumeGame);
document.getElementById('btn-restart-pause').addEventListener('click', () => startGame(true));
document.getElementById('btn-again-win').addEventListener('click', () => startGame(true));
document.getElementById('btn-again-lose').addEventListener('click', () => startGame(true));

// ---------------------------------------------------------------- one simulation step

function simulate(dt) {
  state.elapsed += dt;
  state.dayT = (state.dayT + dt / DAY_LENGTH) % 1;

  player.up = gravity.up;
  player.update(dt, input);

  if (gravity.update(dt, player.pos.y)) {
    audio.flip();
    ui.flash('flip');
    ui.setIsland(gravity.up === -1);
    lastIsland = gravity.up;
    ui.hint(
      gravity.up === -1
        ? 'You fell upward. The underside is overhead.'
        : 'You fell back down. The apex is overhead.',
      4200
    );
  }

  const underside = gravity.up === -1;
  if (underside !== lastIsland) {
    lastIsland = underside;
    ui.setIsland(underside);
  }

  // Aim from the eye along the look direction.
  const eye = player.eye();
  const dir = player.look();
  target = raycast(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, REACH);

  if (mouse.left && target) {
    const id = getBlock(target.x, target.y, target.z);
    if (!mining || mining.x !== target.x || mining.y !== target.y || mining.z !== target.z) {
      mining = { x: target.x, y: target.y, z: target.z, progress: 0, thunk: 0 };
    }
    const hardness = Math.max(0.2, BLOCKS[id].hardness);
    mining.progress += dt / hardness;
    mining.thunk -= dt;
    if (mining.thunk <= 0) {
      audio.mine(0.85 + Math.random() * 0.5);
      mining.thunk = 0.26;
    }
    if (mining.progress >= 1) {
      breakBlockAt(mining);
      mining = null;
    }
  } else if (!mouse.left) {
    mining = null;
  }

  // Placing repeats while the button is held.
  placeTimer -= dt;
  if (mouse.right && placeTimer <= 0) {
    placeHeld();
    placeTimer = 0.19;
  }

  if (player.pos.y < VOID_LOW || player.pos.y > VOID_HIGH) fellIntoVoid();
  checkGate();
}

function update(dt) {
  if (state.mode === 'playing') {
    simulate(dt);
  } else if (state.mode === 'title') {
    state.titleTime += dt;
    state.dayT = 0.31;
    const angle = state.titleTime * titleCam.speed + titleCam.angle;
    renderer.camera.up.set(0, 1, 0);
    renderer.camera.position.set(
      Math.cos(angle) * titleCam.radius,
      titleCam.height + Math.sin(state.titleTime * 0.22) * 1.1,
      Math.sin(angle) * titleCam.radius
    );
    renderer.camera.lookAt(0, titleCam.target, 0);
  }

  // Place the camera before the renderer decides what is in view.
  if (state.mode === 'playing') player.applyCamera(renderer.camera, gravity.roll);

  renderer.update(dt, {
    dayT: state.dayT,
    target: state.mode === 'playing' ? target : null,
    crack: mining ? Math.min(1, mining.progress) : 0,
    gateLit: state.gateLit,
  });
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  update(dt);
  renderer.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------------------------------------------------------------- debug hooks

// A small console handle, used while building and testing: place the camera, light the
// gate, or inspect a run without touching the world by hand.
window.isles = {
  get mode() {
    return state.mode;
  },
  state,
  player,
  gravity,
  input,
  mouse,
  get target() {
    return target;
  },
  start: () => startGame(false),
  restart: () => startGame(true),
  pause: pauseGame,
  resume: resumeGame,
  teleport(x, y, z) {
    player.teleport(x, y, z);
  },
  look(yaw, pitch) {
    player.yaw = yaw;
    player.pitch = pitch;
  },
  setGravity(up) {
    gravity.up = up;
    gravity.locked = true;
    gravity.roll = up === 1 ? 0 : Math.PI;
    player.up = up;
  },
  setTime(t) {
    state.dayT = t;
  },
  giveCrystals(n) {
    state.crystals = n;
    ui.setCrystals(n, NEEDED);
    if (n >= NEEDED && !state.gateLit) lightGate();
  },
  place: placeHeld,
  select: selectSlot,
  /** Advance the simulation by `count` fixed steps, independent of the frame rate. */
  step(dt = 1 / 60, count = 1) {
    for (let i = 0; i < count; i++) if (state.mode === 'playing') simulate(dt);
  },
  band: [BAND_Y0, BAND_Y1],
  titleCam,
  camera: renderer.camera,
  renderer,
};
})(window.TTI = window.TTI || {});
