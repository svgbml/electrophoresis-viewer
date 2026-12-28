'use strict';
// The screen. kit.js supplies $, el, t, num, download, onFiles, seal, recall and remember.
let runs = [], current = 0, skipped = [], message = null, tooMany = false;
let view = null; // per run: { chosen: Map(lane index -> colour slot), region: [from, to] in sizes, zoom: [a, b] in positions }
let geometry = null;
const HEAD = 132, HEIGHT = 440;
const run = () => runs[current];
const isDark = () => matchMedia('(prefers-color-scheme: dark)').matches ? document.documentElement.dataset.theme !== 'light' : document.documentElement.dataset.theme === 'dark';
const theme = () => (isDark() ? 'dark' : 'light');
const contrast = () => 1.6 - 1.3 * $('contrast').value / 100; // exponent: lower shows fainter bands
const label = (l) => [l.well, l.name].filter((v, i, a) => v && a.indexOf(v) === i).join(' ');
const names = (list) => list.slice(0, 6).map(label).join(', ') + (list.length > 6 ? ` +${list.length - 6}` : '');
const sig = (v) => (v === null || v === undefined ? '' : num(v, Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : Math.abs(v) >= 1 ? 2 : 4));
const rinName = (r) => ({ Bioanalyzer: 'RIN', TapeStation: 'RINe' })[r.instrument] ?? 'RQN';
const dinName = (r) => (r.instrument === 'TapeStation' ? 'DIN' : 'GQN');

function pickRun(i) {
  current = i;
  const r = run();
  view = r.view ??= { chosen: new Map(), region: null, zoom: null };
  if (!r.view.begun) { r.view.begun = true; const first = r.lanes.findIndex((l) => !l.ladder && l.y); if (first >= 0) view.chosen.set(first, 0); }
  $('from').value = view.region ? Math.round(view.region[0]) : ''; $('to').value = view.region ? Math.round(view.region[1]) : '';
  tooMany = false;
}
function toggle(i) {
  tooMany = false;
  if (view.chosen.has(i)) view.chosen.delete(i);
  else {
    const slot = [0, 1, 2, 3, 4, 5].find((s) => ![...view.chosen.values()].includes(s));
    if (slot === undefined) tooMany = true; else view.chosen.set(i, slot);
  }
  render();
}

// ---------- the numbers per lane, for the table and the CSV ----------
function sampleColumns(r) {
  const some = (f) => r.lanes.some((l) => { const v = f(l); return v !== null && v !== undefined && v !== ''; });
  const top = (l) => l.peaks.filter((p) => !p.marker && (p.size || p.sizeText)).sort((a, b) => (b.height ?? 0) - (a.height ?? 0)).map((p) => p.size ?? p.sizeText)[0] ?? null;
  const cols = [[t('conc') + (r.concUnit ? ` (${r.concUnit})` : ''), (l) => l.conc], [rinName(r), (l) => l.rin], [dinName(r), (l) => l.din], [/prok/i.test(r.assay) || r.lanes.some((l) => l.peaks.some((p) => /23S/.test(p.note))) ? t('ratioPro') : t('ratio'), (l) => l.ratio], [`${t('main')} (${r.unit})`, top, 0]].filter((c) => some(c[1]));
  if (r.unit === 'nt') for (const l of r.lanes) l.dv200 ??= Calc.dv200(r, l);
  if (r.unit === 'nt' && some((l) => l.dv200)) cols.push([`${t('dv200')} (%) •`, (l) => l.dv200, 1]);
  if (view.region) {
    const [a, b] = view.region, find = new Map(r.lanes.map((l) => [l, Calc.region(r, l, a, b)]));
    // On these instruments the result was far from ProSize as soon as signal lay above the ladder, so it is left out.
    if (r.instrument === 'Fragment Analyzer') { cols.above = r.lanes.filter((l) => find.get(l)?.above > 2); for (const l of cols.above) find.delete(l); }
    if (r.lanes.some((l) => find.get(l))) cols.push([`${t('share')} (%) •`, (l) => find.get(l)?.pct ?? null, 1], [`${t('mean')} (${r.unit}) •`, (l) => find.get(l)?.mean ?? null, 0], [`${t('cv')} (%) •`, (l) => find.get(l)?.cv ?? null, 1]);
  }
  return cols;
}
const peakColumns = (r) => [[`${t('size')} (${r.unit})`, (p) => p.size ?? p.sizeText ?? null, 0], [`${t('conc')}${r.concUnit ? ` (${r.concUnit})` : ''}`, (p) => p.conc], [`${t('molarity')}${r.molUnit ? ` (${r.molUnit})` : ''}`, (p) => p.mol], [t('pct'), (p) => p.pct], [t('height'), (p) => p.height]].filter((c, i) => !i || r.lanes.some((l) => l.peaks.some((p) => c[1](p))));
const peakNote = (p) => [p.marker && t(p.marker), p.note.replace(/^(Lower|Upper) Marker(; )?/, '')].filter(Boolean).join('; ');
const cell = (v, digits) => el('td', { className: 'n' }, typeof v === 'string' ? v : digits === undefined ? sig(v) : v === null || v === undefined ? '' : num(v, digits));
const headRow = (list) => el('thead', {}, el('tr', {}, ...list.map(([text, right]) => el('th', { scope: 'col', className: right ? 'n' : '' }, text))));
const key = (slot) => { const e = el('span', { className: 'key' }); e.style.background = Figure.colors[theme()][slot]; return e; };

function renderTables(r) {
  const cols = sampleColumns(r), notes = r.lanes.some((l) => l.note);
  const focus = document.activeElement?.dataset?.lane;
  $('samples').replaceChildren(headRow([[t('well')], [t('name')], ...cols.map((c) => [c[0], true]), ...(notes ? [[t('note')]] : [])]), el('tbody', {}, ...r.lanes.map((l, i) => {
    const on = view.chosen.has(i), box = el('input', { type: 'checkbox', checked: on, disabled: !l.y, onchange: () => toggle(i) });
    box.dataset.lane = i;
    box.setAttribute('aria-label', t('show', { name: label(l) }));
    const mark = key(view.chosen.get(i) ?? 0);
    if (!on) mark.style.visibility = 'hidden';
    return el('tr', {}, el('td', {}, el('label', { className: 'lane' }, box, mark, l.well)), el('td', { className: 'name' }, l.name), ...cols.map((c) => cell(c[1](l), c[2])), ...(notes ? [el('td', { className: 'long' }, l.note)] : []));
  })));
  if (focus !== undefined) document.querySelector(`#samples [data-lane="${focus}"]`)?.focus();
  $('ownNote').hidden = !cols.some((c) => c[0].includes('•'));
  $('above').hidden = !cols.above?.length;
  $('above').textContent = cols.above?.length ? t('above', { names: names(cols.above) }) : '';

  const pc = peakColumns(r), rows = [...view.chosen].flatMap(([i, slot]) => r.lanes[i].peaks.map((p) => el('tr', {}, el('td', { className: 'name' }, key(slot), label(r.lanes[i])), ...pc.map((c) => cell(c[1](p), c[2])), el('td', {}, peakNote(p)))));
  $('peaksBox').hidden = !rows.length;
  $('peaksNone').hidden = !!rows.length;
  $('peaksNone').textContent = view.chosen.size ? t('peaksEmpty') : t('peaksNone');
  $('peaks').replaceChildren(headRow([[t('name')], ...pc.map((c) => [c[0], true]), [t('note')]]), el('tbody', {}, ...rows));

  const found = [...view.chosen].flatMap(([i, slot]) => r.lanes[i].regions.map((g) => el('tr', {}, el('td', { className: 'name' }, key(slot), label(r.lanes[i])), el('td', {}, g.name), cell(g.from === null || g.to === null ? null : `${num(g.from, 0)} – ${num(g.to, 0)}`), cell(g.pct), cell(g.mean, 0), cell(g.conc), cell(g.mol))));
  $('reportBox').hidden = !found.length;
  $('report').replaceChildren(headRow([[t('name')], [t('region')], [`${t('size')} (${r.unit})`, true], [t('pct'), true], [`${t('mean')} (${r.unit})`, true], [`${t('conc')} (${r.concUnit})`, true], [`${t('molarity')} (${r.molUnit})`, true]]), el('tbody', {}, ...found));
}

// ---------- gel and traces ----------
const regionPos = (r) => {
  if (!view.region) return null;
  const at = (s) => Read.posAt(r, {}, s);
  const p = view.region.map(at);
  return p.includes(null) ? null : p;
};
function options(r, th = theme()) {
  const range = view.zoom ?? Figure.range(r), tops = Figure.tops(r, $('scale').value);
  return { range, tops, height: HEIGHT, head: HEAD, chosen: view.chosen, theme: th, unit: r.unit, region: regionPos(r), image: Figure.gelImage(r, { range, tops, height: HEIGHT * 2, contrast: contrast(), theme: th }) };
}
function renderGel(r) {
  const has = r.lanes.some((l) => l.y);
  $('bench').hidden = $('controls').hidden = $('readout').hidden = !has;
  for (const id of ['savePng', 'saveSvg', 'figKind', 'signalCsv']) $(id).disabled = !has;
  if (!has) return;
  const o = options(r), small = innerWidth <= 640, room = $('bench').clientWidth;
  const w = Figure.laneWidth(r.lanes.length, small ? room * 0.46 - 60 : (room - 70) * 0.58), gelW = w * r.lanes.length + 46; // 46: the last slanted name
  $('gel').innerHTML = Figure.wrap(gelW, HEAD + HEIGHT + 2, Figure.gel(r, { ...o, w }));
  $('axis').innerHTML = Figure.wrap(small ? 50 : 58, HEAD + HEIGHT + 2, Figure.axis(r, { ...o, x: small ? 25 : 29 }));
  const width = Math.max(100, $('trace').clientWidth);
  $('trace').innerHTML = Figure.wrap(width, HEAD + HEIGHT + 2, Figure.traces(r, { ...o, x: 0, width }) + (view.chosen.size ? Figure.legend(r, view.chosen, { x: 4, y: HEAD - 16 - 17 * (view.chosen.size - 1), theme: o.theme, chars: Math.floor((width - 30) / 6.6) }) : ''));
  for (const [id, text] of [['gel', t('gelLabel', { name: r.name, n: r.lanes.length })], ['trace', t('traceLabel')]]) { const s = $(id).firstChild; s.setAttribute('role', 'img'); s.setAttribute('aria-label', text); }
  geometry = { w, range: o.range };
}
const posAtY = (clientY) => { const box = $('trace').getBoundingClientRect(), [a, b] = geometry.range; return Math.min(b, Math.max(a, a + (HEAD + HEIGHT - (clientY - box.top)) / HEIGHT * (b - a))); };
const laneAtX = (clientX) => { const i = Math.floor((clientX - $('gel').getBoundingClientRect().left) / geometry.w); return run().lanes[i] ? i : -1; };
const sizeText = (r, l, p) => { const s = Read.sizeAt(r, l, p); return s === null ? t('noSize') : `${num(s, 0)} ${r.unit}`; };
function hover(e) {
  if (!geometry || drag) return;
  const r = run(), box = $('bench').getBoundingClientRect(), y = e.clientY, top = $('trace').getBoundingClientRect().top + HEAD;
  const inside = y >= top && y <= top + HEIGHT;
  $('laser').hidden = !inside;
  if (!inside) return void renderReadout();
  $('laser').style.top = `${y - box.top}px`;
  const p = posAtY(y), i = $('gel').contains(e.target) ? laneAtX(e.clientX) : -1, list = i >= 0 ? [i] : [...view.chosen.keys()];
  $('readout').textContent = list.map((k) => t('read', { lane: label(r.lanes[k]), size: r.lanes[k].aligned ? sizeText(r, r.lanes[k], p) : t('noSize'), v: sig(r.lanes[k].y ? r.lanes[k].y[Calc.index(r.lanes[k], p)] : null) })).join(' · ');
}
function renderReadout() { $('readout').textContent = tooMany ? t('pickMax') : t('pick'); }

// ---------- region ----------
let drag = null;
const canSize = (r) => r.ladder.length > 1;
function setRegion(a, b, write = true) {
  view.region = [a, b];
  if (write) { $('from').value = Math.round(a); $('to').value = Math.round(b); }
}
function typedRegion() {
  const r = run(), a = Kit.number($('from').value), b = Kit.number($('to').value), min = r.ladder[0]?.size, max = r.ladder.at(-1)?.size;
  const empty = !$('from').value.trim() && !$('to').value.trim(), good = a !== null && b !== null && a < b && a >= min && b <= max;
  view.region = good ? [a, b] : null;
  view.bad = !good && !empty && $('from').value.trim() !== '' && $('to').value.trim() !== '';
  render();
}
$('trace').addEventListener('pointerdown', (e) => {
  if (e.button || e.pointerType === 'touch' || !canSize(run())) return; // on a touch screen dragging scrolls; type the sizes there
  drag = { from: posAtY(e.clientY) };
  $('trace').setPointerCapture(e.pointerId);
});
$('trace').addEventListener('pointermove', (e) => {
  if (!drag) return;
  const r = run(), c = r.ladder, keep = (p) => Math.min(c.at(-1).pos, Math.max(c[0].pos, p)), [a, b] = [drag.from, posAtY(e.clientY)].map(keep).sort((x, y) => x - y);
  if (Math.abs(b - a) < (geometry.range[1] - geometry.range[0]) / 100) return;
  setRegion(Read.sizeAt(r, {}, a), Read.sizeAt(r, {}, b));
  view.bad = false;
  $('laser').hidden = true;
  renderGel(r);
});
addEventListener('pointerup', () => { if (drag) { drag = null; render(); } });

// ---------- everything ----------
function render() {
  const r = run();
  $('start').hidden = !!r || skipped.length > 0;
  $('work').hidden = !r;
  $('clear').disabled = !r && !skipped.length;
  $('which').replaceChildren(...TEXT[lang].which.map((x) => el('li', {}, x)));
  $('status').textContent = message ? t(...message) : '';
  const lines = [...skipped.map((s) => t(s.why, { name: s.name })), ...(r ? r.warnings.map((w) => t('w_' + w, { names: names(r.lanes.filter((l) => !l.aligned)) })) : [])];
  $('notes').hidden = !lines.length;
  $('notes').replaceChildren(...lines.map((x) => el('li', {}, x)));
  $('runBox').hidden = runs.length < 2;
  $('run').replaceChildren(...runs.map((x, i) => el('option', { value: i, selected: i === current }, x.name)));
  if (!r) return;
  $('meta').textContent = [r.instrument, r.assay, r.date, `${num(r.lanes.length)} ${t('lanes').toLowerCase()}`].filter(Boolean).join(' · ');
  const keep = (id, list) => { const v = $(id).value || list[0][0]; $(id).replaceChildren(...list.map(([value, text]) => el('option', { value, selected: value === v }, text))); };
  keep('scale', [['lane', t('scale_lane')], ['run', t('scale_run')]]);
  keep('figKind', [['both', t('figBoth')], ['lying', t('figLying')]]);
  const sized = canSize(r);
  for (const id of ['from', 'to']) { $(id).disabled = !sized; $(id).setAttribute('aria-invalid', !!view.bad); }
  $('zoom').disabled = !view.region;
  $('regionClear').disabled = !view.region && !view.bad;
  $('whole').hidden = !view.zoom;
  $('regionHelp').textContent = view.bad ? t('regionBad', { a: num(r.ladder[0].size, 0), b: num(r.ladder.at(-1).size, 0), unit: r.unit }) : t('regionHelp');
  $('regionHelp').className = view.bad ? 'warn' : 'dim';
  $('none').disabled = !view.chosen.size;
  renderGel(r);
  if (!view.chosen.size) $('signalCsv').disabled = true;
  renderTables(r);
  renderReadout();
}
async function open(list) {
  const got = await Read.files(list), before = runs.length;
  for (const r of got.runs) { const old = runs.findIndex((x) => x.name === r.name && x.instrument === r.instrument); if (old >= 0) runs[old] = r; else runs.push(r); }
  skipped = got.skipped;
  if (got.runs.length) { pickRun(runs.indexOf(got.runs[0])); message = got.runs.length === 1 ? ['opened1', { name: got.runs[0].name }] : ['opened', { n: got.runs.length }]; } else { message = ['nothing']; if (before) pickRun(current); }
  render();
}
// Files that belong together may be opened one after the other: earlier halves are kept and read again.
let kept = [];
async function openFiles(files) {
  const list = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
  const incomplete = runs.some((r) => r.warnings.some((w) => /^(noXml|noSignal|noResults|ladderFromPeaks|noCalibration)$/.test(w))) || skipped.some((s) => s.why === 'whyNoSignal');
  const fresh = new Set(list.map((f) => f.name));
  kept = incomplete ? [...kept.filter((f) => !fresh.has(f.name)), ...list] : list;
  if (incomplete) runs = runs.filter((r) => !r.warnings.some((w) => /^(noXml|noSignal|noResults|ladderFromPeaks|noCalibration)$/.test(w)));
  await open(kept);
}
$('example').onclick = () => open(Example.files());
$('run').onchange = () => { pickRun(+$('run').value); render(); };
$('scale').onchange = render;
$('contrast').oninput = () => renderGel(run());
$('from').onchange = $('to').onchange = typedRegion;
$('zoom').onclick = () => { const p = regionPos(run()); if (p) view.zoom = p; render(); };
$('whole').onclick = () => { view.zoom = null; render(); };
$('regionClear').onclick = () => { view.region = null; view.bad = false; $('from').value = $('to').value = ''; render(); };
$('none').onclick = () => { view.chosen.clear(); render(); };
$('gel').onclick = (e) => { const i = laneAtX(e.clientX); if (i >= 0) toggle(i); };
$('bench').addEventListener('pointermove', hover);
$('bench').addEventListener('pointerleave', () => { $('laser').hidden = true; if (run()) renderReadout(); });
addEventListener('resize', () => { if (run()) renderGel(run()); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (run()) render(); });
$('theme').addEventListener('change', () => { if (run()) render(); });

// ---------- saving ----------
const fileName = (ending) => `${run().name.replace(/[\\/:*?"<>|]+/g, '-')}${ending}`;
function figure() {
  const r = run(), o = { ...options(r, 'light'), sizeText: t('axisSize', { unit: r.unit }), posText: t('axisPos'), signalText: t('axisSignal') };
  return $('figKind').value === 'lying' ? Figure.lying(r, o) : Figure.both(r, o);
}
$('saveSvg').onclick = () => download(fileName('.svg'), figure(), 'image/svg+xml');
$('savePng').onclick = async () => {
  const svg = figure(), img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = el('canvas', { width: img.width * 3, height: img.height * 3 });
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  canvas.toBlob((b) => download(fileName('.png'), b, 'image/png'));
};
$('samplesCsv').onclick = () => { const r = run(), cols = sampleColumns(r); download(fileName(' samples.csv'), Kit.toCsv([[t('well'), t('name'), ...cols.map((c) => c[0]), t('note')], ...r.lanes.map((l) => [l.well, l.name, ...cols.map((c) => c[1](l)), l.note])], lang)); };
$('peaksCsv').onclick = () => { const r = run(), cols = peakColumns(r); download(fileName(' peaks.csv'), Kit.toCsv([[t('well'), t('name'), ...cols.map((c) => c[0]), t('note')], ...r.lanes.flatMap((l) => l.peaks.map((p) => [l.well, l.name, ...cols.map((c) => c[1](p)), peakNote(p)]))], lang)); };
$('signalCsv').onclick = () => {
  const r = run(), rows = [[t('well'), t('name'), t('position'), `${t('size')} (${r.unit})`, t('signal')]];
  for (const i of view.chosen.keys()) { const l = r.lanes[i]; l.pos.forEach((p, k) => rows.push([l.well, l.name, +p.toFixed(5), l.aligned && canSize(r) ? ((s) => (s === null ? null : +s.toFixed(1)))(Read.sizeAt(r, l, p)) : null, +l.y[k].toPrecision(7)])); }
  download(fileName(' signal.csv'), Kit.toCsv(rows, lang));
};
onFiles(openFiles);
start();
