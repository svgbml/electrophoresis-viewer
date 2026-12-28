'use strict';
// Calculations on a lane from read.js. No screen needed.
const Calc = {
  // Position range in which the sample lies: past the lower marker and before the upper one, without the marker peaks.
  inside(run, lane) {
    const c = lane.curve ?? run.ladder, m = (k) => lane.peaks.find((p) => p.marker === k), low = m('lower'), up = m('upper');
    const from = low ? low.to ?? Calc.foot(lane, low.pos, 1) : c[0]?.pos ?? -Infinity;
    return [from, up ? up.from ?? Calc.foot(lane, up.pos, -1) : lane.pos.at(-1)];
  },
  // Walks down from a peak until the signal stops falling; for exports that give no peak borders.
  foot(lane, pos, dir) {
    let i = Calc.index(lane, pos);
    while (lane.y[i + dir] !== undefined && lane.y[i + dir] <= lane.y[i] && lane.y[i] > 0) i += dir;
    return lane.pos[i];
  },
  index(lane, pos) { // nearest point; pos only rises
    let lo = 0, hi = lane.pos.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (lane.pos[mid] <= pos) lo = mid; else hi = mid; }
    return pos - lane.pos[lo] < lane.pos[hi] - pos ? lo : hi;
  },
  // A slow fragment stays in front of the detector for longer, so instruments that measure over time divide by it.
  weight(run, lane, i) { const y = lane.y[i]; return y > 0 ? (run.axis === 'time' ? y / lane.pos[i] : y) : 0; },
  // The part of the sample between two sizes: share of the signal, mean size and spread. null when it cannot be known.
  region(run, lane, from, to) {
    if (!lane.y || !lane.aligned || !(to > from) || run.axis === 'size') return null;
    const c = lane.curve ?? run.ladder;
    if (c.length < 2) return null;
    const [a, b] = Calc.inside(run, lane);
    let total = 0, sum = 0, above = 0, first = 0, second = 0, n = 0;
    for (let i = 0; i < lane.pos.length; i++) {
      const x = lane.pos[i];
      if (x < a || x > b) continue;
      const w = Calc.weight(run, lane, i);
      total += w;
      if (x > c.at(-1).pos) above += w;
      const beyond = x > c.at(-1).pos, size = beyond ? null : Read.sizeAt(run, lane, x);
      if (beyond ? to === Infinity : size !== null && size >= from && size <= to) { sum += w; if (size) { first += w * size; second += w * size * size; n += w; } }
    }
    if (!(total > 0)) return null;
    const mean = n > 0 ? first / n : null;
    // above: the share past the largest ladder size, where no size is known
    return { pct: 100 * sum / total, above: 100 * above / total, mean, cv: mean ? 100 * Math.sqrt(Math.max(0, second / n - mean * mean)) / mean : null };
  },
  dv200: (run, lane) => (run.unit === 'nt' && !lane.ladder ? Calc.region(run, lane, 200, Infinity)?.pct ?? null : null),
};
globalThis.Calc = Calc;
