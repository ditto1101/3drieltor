// Keeps walking smooth on slow phones. When pictures take too long the room is drawn a little coarser while you move, and
// sharp again as soon as you stand still. Works out by itself how coarse is needed; a fast device never notices.
const SLOW = 24, COUNT = 8, LEAST = 0.5; // ms per picture, pictures looked at, smallest share of the full sharpness

export class Pace {
  constructor() { this.scale = 1; this.gaps = []; this.before = 0; this.sure = false; }
  /** Called with the time of every picture; `going`: it followed the one before without a pause. Returns true when `scale` has changed. */
  seen(now, going) {
    const gap = now - (this.at ?? -Infinity); this.at = now; if (!going && gap > 150) { this.gaps.length = 0; return false; } // it stood still in between
    if (this.sure || gap > 3000 || this.gaps.push(gap) < COUNT) return false;
    const mid = this.gaps.sort((a, b) => a - b)[COUNT >> 1]; this.gaps.length = 0;
    // Coarser did not help: then it is not the drawing that takes the time (a phone saving power shows 30 pictures a second whatever it draws).
    if (this.before && mid > this.before * 0.9) { this.scale = this.last; this.sure = true; return true; }
    if (mid < SLOW) { this.before = 0; return false; } if (this.scale <= LEAST) { this.sure = true; return false; }
    this.before = mid; this.last = this.scale; this.scale = Math.max(LEAST, this.scale * Math.min(0.85, Math.max(0.6, Math.sqrt(17 / mid)))); return true;
  }
}
