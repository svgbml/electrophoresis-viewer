'use strict';
// Draws the gel and the traces as SVG text, for the screen and for saving. Only gelImage needs a canvas.
const Figure = {
  // Fixed order, so a colour keeps its lane. Checked for colour blindness between neighbours, on both surfaces.
  colors: { light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'], dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'] },
  inks: { light: { ink: '#15191d', dim: '#545d66', rule: '#d5dade', paper: '#ffffff' }, dark: { ink: '#eceff1', dim: '#a5aeb6', rule: '#3a4148', paper: '#14171a' } },
  esc: (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
  cut: (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s),
  font: "'Segoe UI','Helvetica Neue',Arial,sans-serif",

  // Positions to show: a bit before the first ladder size until a bit past the last one, or the end of the lanes.
  range(run) {
    const c = run.ladder, ends = run.lanes.filter((l) => l.pos?.length);
    if (!ends.length) return [0, 1];
    const min = Math.min(...ends.map((l) => l.pos[0])), max = Math.max(...ends.map((l) => l.pos.at(-1)));
    if (c.length < 2) return [min, max];
    const span = c.at(-1).pos - c[0].pos, upper = run.lanes.some((l) => l.peaks.some((p) => p.marker === 'upper'));
    return [Math.max(min, c[0].pos - span * 0.05), Math.min(max, c.at(-1).pos + span * (upper ? 0.05 : 0.3))];
  },
  // What counts as full scale in a lane: its highest point between the markers. Markers may go over it.
  // An empty lane gets at least a tenth of its marker, so that noise does not turn into bands.
  tops(run, mode) {
    const own = run.lanes.map((l) => {
      if (!l.y) return 1;
      const [a, b] = l.aligned ? Calc.inside(run, l) : [-Infinity, Infinity];
      let top = 0, high = 0;
      for (let i = 0; i < l.y.length; i++) { const v = l.y[i]; if (v > high) high = v; if (v > top && l.pos[i] >= a && l.pos[i] <= b) top = v; }
      return Math.max(top, high / 10, 1e-9);
    });
    const most = Math.max(...own);
    return mode === 'run' ? own.map(() => most) : own;
  },
  // Highest signal between two positions, so that a narrow band never falls between two pixels.
  peakIn(lane, a, b) {
    let i = Calc.index(lane, a), top = lane.y[i];
    if (lane.pos[lane.pos.length - 1] < a || lane.pos[0] > b) return 0;
    while (++i < lane.pos.length && lane.pos[i] < b) if (lane.y[i] > top) top = lane.y[i];
    return top;
  },
  valueAt(lane, p) { // straight line between two samples
    const i = Calc.index(lane, p), j = lane.pos[i] < p ? i + 1 : i - 1;
    return j < 0 || j >= lane.pos.length || lane.pos[j] === lane.pos[i] ? lane.y[i] : lane.y[i] + (lane.y[j] - lane.y[i]) * (p - lane.pos[i]) / (lane.pos[j] - lane.pos[i]);
  },
  ticks(run, [a, b], px, gap = 15) { // ladder sizes that fit, the outer ones first
    const all = run.axis === 'size' ? [10, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].map((size) => ({ size, pos: size })) : run.ladder;
    const fit = [], y = (p) => (p.pos - a) / (b - a) * px;
    for (const p of [all[0], all.at(-1), ...all]) if (p && p.pos >= a && p.pos <= b && fit.every((q) => q !== p && Math.abs(y(q) - y(p)) >= gap)) fit.push(p);
    return fit.sort((p, q) => p.pos - q.pos);
  },
  laneWidth: (count, room) => Math.max(18, Math.min(64, room / Math.max(1, count))),

  gelImage(run, { range: [a, b], tops, height, contrast, theme }) {
    const canvas = document.createElement('canvas'), n = run.lanes.length;
    canvas.width = n; canvas.height = height;
    const c = canvas.getContext('2d'), img = c.createImageData(n, height), paper = theme === 'dark' ? 14 : 255, ink = theme === 'dark' ? 245 : 12;
    run.lanes.forEach((l, k) => {
      for (let r = 0; r < height; r++) {
        const p0 = b - (r + 1) * (b - a) / height, p1 = b - r * (b - a) / height;
        const v = l.y ? Math.min(1, Math.max(0, Figure.peakIn(l, p0, p1) / tops[k])) ** contrast : 0, i = 4 * (r * n + k), g = paper + (ink - paper) * v;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = g; img.data[i + 3] = 255;
      }
    });
    c.putImageData(img, 0, 0);
    return canvas.toDataURL();
  },
  // The gel, with lane names above it. head = room for the names, w = width of one lane.
  gel(run, o) {
    const { w, height, head, image, chosen, theme } = o, k = Figure.inks[theme], n = run.lanes.length, gap = Math.min(6, w * 0.18);
    const parts = run.lanes.map((l, i) => {
      const slot = chosen.get(i), x = i * w;
      return `<clipPath id="lane${i}"><rect x="${x + gap / 2}" y="${head}" width="${w - gap}" height="${height}"/></clipPath><image href="${image}" x="0" y="${head}" width="${n * w}" height="${height}" preserveAspectRatio="none" style="image-rendering:pixelated" clip-path="url(#lane${i})"/>`
        + `<rect x="${x + gap / 2 - 0.5}" y="${head - 0.5}" width="${w - gap + 1}" height="${height + 1}" fill="none" stroke="${k.rule}"/>`
        + (slot === undefined ? '' : `<rect x="${x + gap / 2}" y="${head - 6}" width="${w - gap}" height="5" fill="${Figure.colors[theme][slot]}"/>`)
        + `<text transform="translate(${x + w / 2 + 4} ${head - 12}) rotate(-58)" font-size="11.5" fill="${slot === undefined ? k.dim : k.ink}" font-weight="${slot === undefined ? 400 : 600}">${Figure.esc(Figure.cut(l.well && l.name !== l.well && !/^Electronic/.test(l.name) ? `${l.well} ${l.name}` : l.name, o.chars ?? 21))}</text>`;
    });
    return parts.join('');
  },
  axis(run, { range: [a, b], height, head, x, theme, unit }) {
    const k = Figure.inks[theme], y = (p) => head + height - (p - a) / (b - a) * height;
    return `<text x="${x}" y="${head - 14}" font-size="12" text-anchor="middle" fill="${k.dim}">${run.ladder.length ? unit : ''}</text>`
      + Figure.ticks(run, [a, b], height).map((p) => `<text x="${x}" y="${(y(p.pos) + 4).toFixed(1)}" font-size="12" text-anchor="middle" fill="${k.ink}">${p.size}</text>`).join('');
  },
  // Points along the trace, thinned to the pixels available.
  points(lane, [a, b], px, top) {
    const out = [], dense = Calc.index(lane, b) - Calc.index(lane, a) > 3 * px;
    for (let r = 0; r <= px; r++) { const p = a + (b - a) * r / px, half = (b - a) / px / 2; if (p < lane.pos[0] || p > lane.pos.at(-1)) continue; out.push([r, Math.min(1.06, Math.max(0, (dense ? Figure.peakIn(lane, p - half, p + half) : Figure.valueAt(lane, p)) / top))]); }
    return out;
  },
  // Traces standing upright: the same height as the gel, signal to the right.
  traces(run, { range, height, head, x, width, chosen, tops, theme, region }) {
    const k = Figure.inks[theme], [a, b] = range, y = (p) => head + height - (p - a) / (b - a) * height, scale = (width - 14) / 1.06;
    let s = '';
    if (region) { const [r0, r1] = region.map((p) => Math.min(b, Math.max(a, p))); if (r1 > r0) s += `<rect x="${x}" y="${y(r1).toFixed(1)}" width="${width}" height="${(y(r0) - y(r1)).toFixed(1)}" fill="${k.dim}" opacity=".14"/>`; }
    for (const p of Figure.ticks(run, range, height)) s += `<line x1="${x}" x2="${x + width}" y1="${y(p.pos).toFixed(1)}" y2="${y(p.pos).toFixed(1)}" stroke="${k.rule}"/>`;
    s += `<line x1="${x + 0.5}" x2="${x + 0.5}" y1="${head}" y2="${head + height}" stroke="${k.dim}"/>`;
    for (const [i, slot] of chosen) {
      const l = run.lanes[i];
      if (!l.y) continue;
      s += `<path d="${Figure.points(l, range, height, tops[i]).map(([r, v], j) => `${j ? 'L' : 'M'}${(x + v * scale).toFixed(1)} ${head + height - r}`).join('')}" fill="none" stroke="${Figure.colors[theme][slot]}" stroke-width="2" stroke-linejoin="round"/>`;
    }
    return s;
  },
  legend(run, chosen, { x, y, theme, step = 17, chars = 34 }) {
    const k = Figure.inks[theme];
    return [...chosen].map(([i, slot], j) => `<rect x="${x}" y="${y + j * step - 4}" width="14" height="4" fill="${Figure.colors[theme][slot]}"/><text x="${x + 20}" y="${y + j * step + 2}" font-size="12" fill="${k.ink}">${Figure.esc(Figure.cut([run.lanes[i].well, run.lanes[i].name].filter((v, q, all) => v && all.indexOf(v) === q).join(' '), chars))}</text>`).join('');
  },
  wrap: (w, h, body, paper) => `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w)}" height="${Math.round(h)}" viewBox="0 0 ${Math.round(w)} ${Math.round(h)}" font-family="${Figure.font}">${paper ? `<rect width="100%" height="100%" fill="${paper}"/>` : ''}${body}</svg>`,

  // Gel and upright traces next to each other, for a report.
  both(run, o) {
    const w = Figure.laneWidth(run.lanes.length, 420), height = 420, head = 128, gelW = w * run.lanes.length, ax = gelW + 46, tx = gelW + 80, tail = 70, base = { ...o, height, head, theme: 'light' };
    const withTraces = o.chosen.size > 0, total = withTraces ? tx + 330 : gelW + 90;
    const body = `<g transform="translate(12 0)">${Figure.gel(run, { ...base, w, image: o.image, chosen: withTraces ? o.chosen : new Map() })}${Figure.axis(run, { ...base, x: ax })}${withTraces ? Figure.traces(run, { ...base, x: tx, width: 300, region: null }) + Figure.legend(run, o.chosen, { x: tx, y: head - 14 - 17 * (o.chosen.size - 1), theme: 'light' }) : ''}</g>`;
    return Figure.wrap(Math.max(total, gelW + tail) + 24, head + height + 16, body, '#ffffff');
  },
  // The usual electropherogram: size from left to right.
  lying(run, o) {
    const W = 860, H = 340, left = 52, top = 26 + 17 * o.chosen.size, theme = 'light', k = Figure.inks.light, [a, b] = o.range, x = (p) => left + (p - a) / (b - a) * W;
    let s = Figure.legend(run, o.chosen, { x: left, y: 20, theme, chars: 80 }), last = -99;
    for (const p of Figure.ticks(run, o.range, W, 34)) s += `<line x1="${x(p.pos)}" x2="${x(p.pos)}" y1="${top}" y2="${top + H}" stroke="${k.rule}"/><text x="${x(p.pos)}" y="${top + H + 18}" font-size="12" text-anchor="middle" fill="${k.ink}">${p.size}</text>`;
    for (const [i, slot] of o.chosen) {
      const l = run.lanes[i];
      if (l.y) s += `<path d="${Figure.points(l, o.range, W, o.tops[i]).map(([r, v], j) => `${j ? 'L' : 'M'}${left + r} ${(top + H - v * H / 1.06).toFixed(1)}`).join('')}" fill="none" stroke="${Figure.colors.light[slot]}" stroke-width="2" stroke-linejoin="round"/>`;
    }
    // Sizes of the reported peaks, where they do not collide.
    if (o.chosen.size === 1) {
      const [i] = o.chosen.keys(), l = run.lanes[i];
      for (const p of l.peaks.filter((q) => q.size && !q.marker && q.pos >= a && q.pos <= b).sort((p, q) => p.pos - q.pos)) {
        if (!l.y || x(p.pos) - last < 34) continue;
        const v = Math.min(1.06, Figure.peakIn(l, p.pos - (b - a) / 400, p.pos + (b - a) / 400) / o.tops[i]);
        s += `<text x="${x(p.pos)}" y="${Math.max(top + 11, top + H - v * H / 1.06 - 6)}" font-size="12" font-weight="600" text-anchor="middle" fill="${k.ink}">${Math.round(p.size)}</text>`;
        last = x(p.pos);
      }
    }
    s += `<path d="M${left} ${top}V${top + H}H${left + W}" fill="none" stroke="${k.dim}"/><text x="${left + W / 2}" y="${top + H + 40}" font-size="13" text-anchor="middle" fill="${k.ink}">${Figure.esc(run.ladder.length ? o.sizeText : o.posText)}</text><text transform="translate(${left - 14} ${top + H / 2}) rotate(-90)" font-size="13" text-anchor="middle" fill="${k.ink}">${Figure.esc(o.signalText)}</text>`;
    return Figure.wrap(left + W + 20, top + H + 54, s, '#ffffff');
  },
};
globalThis.Figure = Figure;
