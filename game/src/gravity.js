(function (TTI) {
'use strict';

// The flip band and the gravity that turns over inside it.
//
// The band is a slab of shimmering air between the two isles. When a body's centre
// crosses into it, gravity swaps direction and the camera rolls a half turn. The flip
// locks until the body has left the band again, so crossing can never flip the player
// twice in one pass or leave them chattering at the edge.

const BAND_Y0 = 4.0;
const BAND_Y1 = 10.2;

/** Seconds the camera takes to unwind its half turn after a flip. */
const ROLL_TIME = 0.55;

/** True for a world height strictly inside the band. */
function inBand(y) {
  return y > BAND_Y0 && y < BAND_Y1;
}

class Gravity {
  constructor() {
    this.up = 1;         // +1: pull down, feet on the apex island. -1: pull up onto the underside.
    this.locked = false; // true while the body is inside the band after a flip
    this.roll = 0;       // radians of camera roll still to unwind
    this.flips = 0;      // how many times this run has turned over
    this.flash = 0;      // seconds of flip flash left
  }

  reset() {
    this.up = 1;
    this.locked = false;
    this.roll = 0;
    this.flips = 0;
    this.flash = 0;
  }

  /** A world height in the middle of the band, for effects that need one. */
  get centre() {
    return (BAND_Y0 + BAND_Y1) / 2;
  }

  /**
   * Turn the world over when the body's centre enters the band. Returns true on the
   * frame of a flip; `roll` then animates the camera through its half turn.
   */
  update(dt, centreY) {
    if (this.roll > 0) {
      this.roll = Math.max(0, this.roll - (dt * Math.PI) / ROLL_TIME);
    }
    this.flash = Math.max(0, this.flash - dt);

    const inside = inBand(centreY);

    if (!this.locked && inside) {
      this.up = -this.up;
      this.locked = true;
      this.flips += 1;
      this.roll = Math.PI;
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
