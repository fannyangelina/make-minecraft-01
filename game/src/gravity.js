(function (TTI) {
'use strict';

// The flip band and the gravity that turns over inside it.
//
// The band is a slab of shimmering air between the two islands. Whoever crosses into
// it turns over: gravity starts pulling the other way, and the camera rolls with it.
// The band is wide (six blocks) so that entering it is unambiguous, and a flip locks
// until the player has left it again, so no one can flip twice on the way through.

const BAND_Y0 = 4.0;
const BAND_Y1 = 10.2;

/** Seconds the camera takes to roll the world over after a flip. */
const ROLL_TIME = 0.55;

/** True for a world height inside the band. */
function inBand(y) {
  return y > BAND_Y0 && y < BAND_Y1;
}

class Gravity {
  constructor() {
    this.up = 1; // +1: pull down, feet on the top island. -1: pull up, feet on the underside.
    this.locked = false;
    this.roll = 0; // radians of extra camera roll, unwinding after a flip
    this.flips = 0;
    this.flash = 0; // seconds of post-flip flash left
  }

  reset() {
    this.up = 1;
    this.locked = false;
    this.roll = 0;
    this.flips = 0;
    this.flash = 0;
  }

  /** The world height of a band edge nearest to `y`, for the HUD and effects. */
  get centre() {
    return (BAND_Y0 + BAND_Y1) / 2;
  }

  /**
   * Turn the world over if the body's centre has entered the band. Returns true on the
   * frame of a flip. `roll` animates the camera through the half turn afterwards.
   */
  update(dt, centreY) {
    // The camera rolls a clean half turn over ROLL_TIME seconds after a flip.
    if (this.roll > 0) {
      this.roll = Math.max(0, this.roll - (dt * Math.PI) / ROLL_TIME);
    }
    this.flash = Math.max(0, this.flash - dt);

    const inside = inBand(centreY);
    if (!this.locked && inside) {
      this.up = -this.up;
      this.locked = true;
      this.flips += 1;
      this.roll = Math.PI; // the whole half turn still to unwind
      this.flash = 0.9;
      return true;
    }
    if (this.locked && !inside) this.locked = false;
    return false;
  }
}

Object.assign(TTI, {
  BAND_Y0,
  BAND_Y1,
  ROLL_TIME,
  inBand,
  Gravity,
});
})(window.TTI = window.TTI || {});
