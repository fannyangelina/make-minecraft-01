(function (TTI) {
'use strict';

const { isSolid, WATER, getBlock } = TTI;

// The player: an axis-aligned body, a first-person camera, and the movement that works
// the same whether the world pulls down or up. Jumping always pushes away from the
// surface underfoot, so on the underside it throws you down into the flip band.



const THREE = window.THREE;

const HALF_W = 0.3;
const HALF_H = 0.85;
const EYE = 0.55;
const GRAVITY = 24;
const JUMP = 8.6;
const WALK = 4.8;
const SPRINT = 7.8;
const EPS = 0.001;

function solidAt(x, y, z) {
  return isSolid(getBlock(Math.floor(x), Math.floor(y), Math.floor(z)));
}

function boxHits(minX, minY, minZ, maxX, maxY, maxZ) {
  const x0 = Math.floor(minX + EPS);
  const x1 = Math.floor(maxX - EPS);
  const y0 = Math.floor(minY + EPS);
  const y1 = Math.floor(maxY - EPS);
  const z0 = Math.floor(minZ + EPS);
  const z1 = Math.floor(maxZ - EPS);
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        if (isSolid(getBlock(x, y, z))) return true;
      }
    }
  }
  return false;
}

class Player {
  constructor() {
    this.pos = new THREE.Vector3(0, 2, 0);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.inWater = false;
    this.up = 1;
    this.jumpLatch = false;
  }

  reset(spawn, yaw = 0) {
    this.pos.set(spawn.x, spawn.y + HALF_H + 0.02, spawn.z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = -0.08;
    this.onGround = false;
    this.up = 1;
    this.jumpLatch = false;
  }

  teleport(x, y, z) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.jumpLatch = true;
  }

  /** The body's box, used to keep blocks from being placed inside the player. */
  box() {
    return {
      minX: this.pos.x - HALF_W,
      maxX: this.pos.x + HALF_W,
      minY: this.pos.y - HALF_H,
      maxY: this.pos.y + HALF_H,
      minZ: this.pos.z - HALF_W,
      maxZ: this.pos.z + HALF_W,
    };
  }

  /** The horizontal direction the player is facing. */
  forward(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** The full look direction, in world space. */
  look(out = new THREE.Vector3()) {
    const up = this.up;
    return out
      .set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch) * up, -Math.cos(this.yaw) * Math.cos(this.pitch))
      .normalize();
  }

  eye(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + EYE * this.up, this.pos.z);
  }

  turn(dx, dy, sensitivity = 0.0023) {
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    const limit = 1.52;
    if (this.pitch > limit) this.pitch = limit;
    if (this.pitch < -limit) this.pitch = -limit;
  }

  update(dt, input) {
    const up = this.up;
    const upV = new THREE.Vector3(0, up, 0);
    const fwd = this.forward();
    const right = new THREE.Vector3().crossVectors(fwd, upV).normalize();

    this.inWater = getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y), Math.floor(this.pos.z)) === WATER;

    const wish = new THREE.Vector3();
    wish.addScaledVector(fwd, input.forward ? 1 : 0);
    wish.addScaledVector(fwd, input.back ? -1 : 0);
    wish.addScaledVector(right, input.right ? 1 : 0);
    wish.addScaledVector(right, input.left ? -1 : 0);
    if (wish.lengthSq() > 0) wish.normalize();

    const speed = (input.sprint ? SPRINT : WALK) * (this.inWater ? 0.55 : 1);
    const accel = this.onGround ? 16 : 7;
    const control = 1 - Math.exp(-accel * dt);

    let vy = this.vel.dot(upV);
    this.vel.addScaledVector(upV, -vy); // keep the horizontal part only
    const target = wish.multiplyScalar(speed);
    this.vel.x += (target.x - this.vel.x) * control;
    this.vel.y += (target.y - this.vel.y) * control;
    this.vel.z += (target.z - this.vel.z) * control;

    // A jump is one press: holding the key must not fling the player back and forth
    // between the islands the moment they land.
    const jumpPressed = input.jump && !this.jumpLatch;
    this.jumpLatch = input.jump;

    if (this.inWater) {
      vy += 14 * dt; // buoyant
      vy = Math.max(-3.2, Math.min(3.6, vy));
      if (input.jump) vy = 4.2;
    } else {
      vy -= GRAVITY * dt;
      if (jumpPressed && this.onGround) vy = JUMP;
      if (vy < -34) vy = -34;
      if (vy > 34) vy = 34;
    }
    this.vel.addScaledVector(upV, vy);

    this.move(this.vel.x * dt, this.vel.y * dt, this.vel.z * dt);

    // Standing on something: a probe just past the feet.
    const probe = 0.035;
    this.onGround = this.collides(this.pos.x, this.pos.y - up * probe, this.pos.z);
    if (this.onGround) {
      const closing = this.vel.dot(upV);
      if (closing < 0) this.vel.addScaledVector(upV, -closing);
    }
  }

  collides(x, y, z) {
    return boxHits(x - HALF_W, y - HALF_H, z - HALF_W, x + HALF_W, y + HALF_H, z + HALF_W);
  }

  move(dx, dy, dz) {
    const longest = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
    const steps = Math.max(1, Math.ceil(longest / 0.18));
    for (let i = 0; i < steps; i++) {
      this.stepAxis('x', dx / steps);
      this.stepAxis('y', dy / steps);
      this.stepAxis('z', dz / steps);
    }
  }

  stepAxis(axis, delta) {
    if (delta === 0) return;
    const p = this.pos;
    p[axis] += delta;
    const box = this.box();
    if (!boxHits(box.minX, box.minY, box.minZ, box.maxX, box.maxY, box.maxZ)) return;

    // Find the nearest blocking cell along the axis and stop against it.
    let limit = delta > 0 ? Infinity : -Infinity;
    const x0 = Math.floor(box.minX + EPS);
    const x1 = Math.floor(box.maxX - EPS);
    const y0 = Math.floor(box.minY + EPS);
    const y1 = Math.floor(box.maxY - EPS);
    const z0 = Math.floor(box.minZ + EPS);
    const z1 = Math.floor(box.maxZ - EPS);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          if (!isSolid(getBlock(x, y, z))) continue;
          const cell = axis === 'x' ? x : axis === 'y' ? y : z;
          if (delta > 0) limit = Math.min(limit, cell);
          else limit = Math.max(limit, cell + 1);
        }
      }
    }
    if (!Number.isFinite(limit)) return;
    if (axis === 'x') p.x = delta > 0 ? limit - HALF_W - EPS : limit + HALF_W + EPS;
    else if (axis === 'y') p.y = delta > 0 ? limit - HALF_H - EPS : limit + HALF_H + EPS;
    else p.z = delta > 0 ? limit - HALF_W - EPS : limit + HALF_W + EPS;
    if (axis === 'x') this.vel.x = 0;
    else if (axis === 'y') this.vel.y = 0;
    else this.vel.z = 0;
  }

  /**
   * Point the camera. The view is built from the gravity's up, so on the underside the
   * whole world hangs above the player's head and the camera is turned over.
   * `rollExtra` unwinds the half turn smoothly after a flip.
   */
  applyCamera(camera, rollExtra = 0) {
    const up = this.up;
    const upV = new THREE.Vector3(0, up, 0);
    const fwd0 = this.forward();
    const right = new THREE.Vector3().crossVectors(fwd0, upV).normalize();
    const look = new THREE.Vector3()
      .addScaledVector(fwd0, Math.cos(this.pitch))
      .addScaledVector(upV, Math.sin(this.pitch))
      .normalize();
    const back = look.clone().negate();
    const upCam = new THREE.Vector3().crossVectors(back, right).normalize();

    if (rollExtra !== 0) {
      const q = new THREE.Quaternion().setFromAxisAngle(back, rollExtra);
      right.applyQuaternion(q);
      upCam.applyQuaternion(q);
    }

    const m = new THREE.Matrix4().makeBasis(right, upCam, back);
    camera.position.set(this.pos.x, this.pos.y + EYE * up, this.pos.z);
    camera.quaternion.setFromRotationMatrix(m);
  }
}

Object.assign(TTI, {
  HALF_W,
  HALF_H,
  EYE,
  GRAVITY,
  JUMP,
  WALK,
  SPRINT,
  Player,
});
})(window.TTI = window.TTI || {});
