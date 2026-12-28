'use strict';
// Reads exports of capillary electrophoresis instruments into runs. No screen needed.
// A lane keeps its signal (y) against a position (pos) that grows with fragment size and is aligned to the markers.
// Layouts were worked out from public example files, with the R package bioanalyzeR (MIT) as documentation.
const Read = {
  // ---------- small helpers ----------
  // A plain XML tree: { tag, text, kids }. Enough for the two instruments, and it also works without a browser.
  xml(text) {
    const root = { tag: '', text: '', kids: [] }, stack = [root];
    const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
    const plain = (s) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e) => (e[0] === '#' ? String.fromCodePoint(/x/i.test(e[1]) ? parseInt(e.slice(2), 16) : +e.slice(1)) : { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[e] ?? all));
    for (let m; (m = re.exec(text));) {
      const top = stack[stack.length - 1];
      if (m[3]) {
        if (m[2]) { if (stack.length < 2 || top.tag !== m[3]) throw new Error('xml'); stack.pop(); } else {
          const node = { tag: m[3], text: '', kids: [] };
          top.kids.push(node);
          if (!m[5]) stack.push(node);
        }
      } else if (m[6] || m[1]) top.text += m[1] ?? (m[6].includes('&') ? plain(m[6]) : m[6]);
    }
    if (stack.length !== 1 || root.kids.length !== 1) throw new Error('xml');
    return root.kids[0];
  },
  at(node, path) { for (const tag of path.split('/')) node = node?.kids.find((k) => k.tag === tag); return node; },
  all(node, path) { const p = path.split('/'), last = p.pop(), up = p.length ? Read.at(node, p.join('/')) : node; return up ? up.kids.filter((k) => k.tag === last) : []; },
  str(node, path) { return (Read.at(node, path)?.text ?? '').trim(); },
  num(s) { // these exports always use a decimal point; '1,234.5' has a thousands comma
    s = String(s ?? '').trim().replace(/^"|"$/g, '');
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replaceAll(',', '');
    return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s) ? Number(s) : null;
  },
  micro: (u) => u.replace(/[uµμ\uFFFD]l\b/i, 'µl').replace(/^(n|p)mole?\/l$/i, (_, p) => `${p}mol/l`), // one spelling for every unit
  // Size at a position and back, for one lane; null outside the ladder. Point to point, like the software of the
  // Bioanalyzer. For the TapeStation, point to point over the logarithm of the size came closest to the reported
  // sizes in every kit except D1000, where a straight line did (see the README).
  sizeAt(run, lane, pos) {
    const c = lane.curve ?? run.ladder;
    if (!run.log) return Read.between(c, pos);
    const v = Read.between(c.logs ??= c.map((p) => ({ pos: p.pos, size: Math.log(p.size) })), pos);
    return v === null ? null : Math.exp(v);
  },
  posAt(run, lane, size) {
    const c = lane.curve ?? run.ladder;
    return run.log ? Read.between(c.logs ??= c.map((p) => ({ pos: p.pos, size: Math.log(p.size) })), Math.log(size), 'size', 'pos') : Read.between(c, size, 'size', 'pos');
  },
  // Point to point between known (x, y); null outside them.
  between(points, x, kx = 'pos', ky = 'size') {
    const n = points.length;
    if (n < 2 || !(x >= points[0][kx] && x <= points[n - 1][kx])) return null;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (points[mid][kx] <= x) lo = mid; else hi = mid; }
    const a = points[lo], b = points[hi];
    return a[ky] + (b[ky] - a[ky]) * (x - a[kx]) / (b[kx] - a[kx]);
  },
  // Only points that rise in both directions can be a size curve.
  curve(points) {
    const out = [];
    for (const p of [...points].sort((a, b) => a.size - b.size)) if (p.size > 0 && p.pos !== null && (!out.length || (p.size > out.at(-1).size && p.pos > out.at(-1).pos))) out.push(p);
    return out;
  },
  marker: (s) => (/lower marker/i.test(s) ? 'lower' : /upper marker/i.test(s) ? 'upper' : null),
  kind: (unit) => (unit === 'nt' ? 'RNA' : 'DNA'),
  floats(base64) {
    const bin = atob(base64.replace(/\s+/g, '')), bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0)), view = new DataView(bytes.buffer);
    return Float32Array.from({ length: bytes.length >> 2 }, (_, i) => view.getFloat32(i * 4, true));
  },
  steps: (n, start, step) => Float64Array.from({ length: n }, (_, i) => start + i * step),

  // ---------- Bioanalyzer, XML from 2100 Expert ----------
  bioanalyzerXml(root, name) {
    const { at, all, str, num } = Read, runs = [];
    for (const chip of all(root, 'Chips/Chip')) {
      const info = at(chip, 'AssayBody/DAAssaySetpoints/DAMAssayInfoMolecular'), unit = str(info, 'SizeUnit') || 'bp', concUnit = Read.micro(str(info, 'ConcentrationUnit'));
      const run = { name, instrument: 'Bioanalyzer', assay: str(chip, 'AssayHeader/Title'), date: str(chip, 'ChipInformation/CreationDate').slice(0, 16).replace('T', ' '), unit, kind: Read.kind(unit), concUnit, molUnit: concUnit.startsWith('p') ? 'pmol/l' : 'nmol/l', axis: 'time', ladder: [], lanes: [], warnings: [] };
      for (const s of all(chip, 'Files/File').flatMap((f) => all(f, 'Samples/Sample'))) {
        if (str(s, 'HasData') !== 'true') continue;
        const signal = all(s, 'DASignals/DetectorChannels/Channel').map((c) => at(c, 'SignalData')).find((d) => str(d, 'ChannelID') === 'RedFluorescence') ?? at(s, 'DASignals/DetectorChannels/Channel/SignalData');
        if (!signal) continue;
        const y = Read.floats(str(signal, 'ProcessedSignal')).slice(0, num(str(signal, 'NumberOfSamples')) ?? undefined);
        const res = at(s, 'DAResultStructures'), get = (n, k) => num(str(n, k));
        const peaks = all(res, 'DARIntegrator/Channel/PeaksMolecular/PeakMolecular').map((p) => ({ size: get(p, 'FragmentSize'), pos: get(p, 'AlignedMigrationTime'), from: get(p, 'AlignedStartTime'), to: get(p, 'AlignedEndTime'), height: get(p, 'Height'), conc: get(p, 'Concentration'), mol: get(p, 'Molarity'), pct: get(p, 'PercentTotal'), note: str(p, 'Observations'), marker: Read.marker(str(p, 'Observations')) }));
        if (!run.ladder.length) run.ladder = Read.curve(all(res, 'DARStandardCurve/Channel/LadderPeaks/LadderPeak').map((p) => ({ size: get(p, 'FragmentSize'), pos: get(p, 'MigrationTime') })));
        const start = get(signal, 'XStartAligned'), step = get(signal, 'XStepAligned');
        const fragments = at(res, 'DARFragment/Channel');
        run.lanes.push({
          well: str(s, 'WellNumber'), name: str(s, 'Name') || str(s, 'WellNumber'), ladder: str(s, 'Category') === 'Ladder', note: '',
          y, pos: Read.steps(y.length, start, step), aligned: peaks.some((p) => p.marker === 'lower'), peaks,
          regions: all(res, 'DARSmearAnalysis/Channel/RegionsMolecularResults/Region').map((r) => ({ name: str(r, 'RegionName'), from: get(r, 'StartBasePair'), to: get(r, 'EndBasePair'), pct: get(r, 'PercentTotal'), mean: get(r, 'AverageSize'), cv: get(r, 'AverageSizeCV'), conc: get(r, 'RegionConcentration'), mol: get(r, 'RegionMolarity') })),
          rin: get(at(res, 'DARRIN/Channel'), 'RIN'), ratio: get(fragments, 'rRNARatio') || null, conc: get(at(res, 'DARConcentration/Channel'), 'TotalConcentration'),
        });
      }
      runs.push(run);
    }
    return runs;
  },

  // ---------- Bioanalyzer, CSV files from 2100 Expert: one per sample and one with the results ----------
  bioanalyzerCsv(files, name) {
    const run = { name, instrument: 'Bioanalyzer', assay: '', date: '', unit: 'bp', kind: 'DNA', concUnit: '', molUnit: '', axis: 'time', ladder: [], lanes: [], warnings: [] };
    const field = (rows, k) => (rows.find((r) => r[0].trim() === k)?.[1] ?? '').trim();
    const blocks = [];
    for (const f of files) {
      const rows = f.rows, title = field(rows, 'Assay Title') || field(rows, 'Assay Name');
      if (title) { run.assay = title; run.date = field(rows, 'Date Created'); }
      let i = rows.findIndex((r) => r[0].trim() === 'Time' && /^value$/i.test((r[1] ?? '').trim()));
      if (i >= 0) {
        const pos = [], y = [];
        for (i++; i < rows.length; i++) { const x = Read.num(rows[i][0]), v = Read.num(rows[i][1]); if (x === null || v === null) break; pos.push(x); y.push(v); }
        const m = /_(?:Sample(\d+)|(Ladder))\.csv$/i.exec(f.name), sample = field(rows, 'Sample Name');
        run.lanes.push({ well: m?.[1] ?? '', name: sample || f.name.replace(/\.csv$/i, ''), ladder: !!m?.[2] || /^ladder$/i.test(sample), note: '', y: Float32Array.from(y), pos: Float64Array.from(pos), aligned: /^on$/i.test(field(rows, 'Alignment')), peaks: [], regions: [], rin: null, ratio: null, conc: null });
      } else {
        let block = null, table = null;
        for (const r of rows) {
          const key = r[0].trim();
          if (key === 'Sample Name') { block = { name: (r[1] ?? '').trim(), peaks: [], regions: [], rin: null, ratio: null, conc: null }; blocks.push(block); table = null; continue; }
          if (/^Size \[/.test(key) || (key === 'Name' && /^From \[/.test(r[1] ?? '')) || (key === 'Name' && /^Start Size/.test(r[1] ?? ''))) {
            block ??= (blocks.push({ name: 'Ladder', peaks: [], regions: [], rin: null, ratio: null, conc: null }), blocks.at(-1)); // a peak table without a heading: the ladder
            const col = (re) => r.findIndex((c) => re.test(c.trim())), unit = (re) => /\[(.+)\]/.exec(r[col(re)] ?? '')?.[1] ?? '';
            if (key === 'Name') table = { into: 'regions', name: 0, from: col(/^(From|Start Size)/), to: col(/^(To|End Size)/), time: /\[s\]/.test(r[1]), pct: col(/^% of/i), mean: col(/^Average Size/), cv: col(/^Size distribution/), conc: col(/^Conc/), mol: col(/^Molarity/) };
            else {
              run.unit = unit(/^Size/); run.kind = Read.kind(run.unit); run.concUnit = Read.micro(unit(/^Conc/)); run.molUnit = Read.micro(unit(/^Molarity/));
              table = { into: 'peaks', size: 0, conc: col(/^Conc/), mol: col(/^Molarity/), note: col(/^Observations/), pos: col(/^Aligned Migration/), height: col(/^Peak Height/), pct: col(/^% of/) };
            }
            continue;
          }
          const n = (k) => (table[k] >= 0 ? Read.num(r[table[k]]) : null);
          if (/^(RNA )?Integrity Number|^RIN/i.test(key) && block) { block.rin = Read.num(/[\d.]+/.exec(r.slice(1).join(' '))?.[0]); continue; }
          if (/^rRNA Ratio/i.test(key) && block) { block.ratio = Read.num(r[1]); continue; }
          if (/^(RNA|DNA|Total)? ?Concentration/i.test(key) && block) { block.conc = Read.num(r[1]); continue; }
          if (!table || r.length < 4) { if (!key || r.length < 2) table = null; continue; }
          if (table.into === 'peaks') {
            const note = (r[table.note] ?? '').trim();
            if (n('pos') !== null) block.peaks.push({ size: n('size'), pos: n('pos'), from: null, to: null, height: n('height'), conc: n('conc'), mol: n('mol'), pct: n('pct'), note, marker: Read.marker(note) });
          } else if (n('from') !== null) block.regions.push({ name: r[0].trim(), time: table.time, from: n('from'), to: n('to'), pct: n('pct'), mean: n('mean'), cv: n('cv'), conc: n('conc'), mol: n('mol') });
        }
      }
    }
    run.lanes.sort((a, b) => (a.ladder - b.ladder) || (Number(a.well) - Number(b.well)));
    // Results list the samples in well order. A name that occurs more than once is matched by that order.
    const used = new Set();
    for (const lane of run.lanes) {
      const fits = blocks.filter((b) => !used.has(b) && (lane.ladder ? /^ladder$/i.test(b.name) : b.name === lane.name));
      const byWell = !lane.ladder && blocks[Number(lane.well) - 1], block = fits.includes(byWell) ? byWell : fits[0];
      if (block) { used.add(block); Object.assign(lane, { peaks: block.peaks, regions: block.regions, rin: block.rin, ratio: block.ratio, conc: block.conc }); }
    }
    const sized = (b) => Read.curve(b.filter((p) => p.size !== null));
    const ladder = blocks.find((b) => /^ladder$/i.test(b.name) && b.peaks.filter((p) => p.size > 0).length > 2);
    run.ladder = ladder ? sized(ladder.peaks) : sized(blocks.flatMap((b) => b.peaks));
    if (!ladder && run.ladder.length) run.warnings.push('ladderFromPeaks');
    if (!run.ladder.length) run.warnings.push('noResults');
    for (const l of run.lanes) for (const r of l.regions) if (r.time) { r.from = Read.between(run.ladder, r.from); r.to = Read.between(run.ladder, r.to); delete r.time; }
    if (run.lanes.some((l) => !l.aligned)) run.warnings.push('notAligned');
    return [run];
  },

  // ---------- TapeStation: XML with the results and a CSV with the signal ----------
  tapestation(root, rows, name) {
    const { at, all, str, num } = Read, info = at(root, 'FileInformation'), units = at(root, 'Assay/Units');
    const unit = str(units, 'MolecularWeightUnit') || (/RNA/i.test(name) ? 'nt' : 'bp');
    const run = { name, instrument: 'TapeStation', assay: str(info, 'Assay').replace(/\s+/g, ' '), date: str(info, 'RunEndDate'), unit, kind: Read.kind(unit), concUnit: Read.micro(str(units, 'ConcentrationUnit')), molUnit: Read.micro(str(units, 'MolarityUnit')), axis: 'distance', log: !/D1000/i.test(str(info, 'Assay')), ladder: [], lanes: [], warnings: [] };
    const head = rows?.[0].map((h) => /^\s*([A-Z]+\d+)\s*:?\s*(.*?)\s*$/.exec(h)) ?? [];
    const n = rows ? rows.length - 1 : 0;
    if (n === 760) run.warnings.push('alignedCsv'); // the software writes 760 rows per lane when "aligned" is ticked
    const column = (i) => Float32Array.from({ length: n }, (_, k) => num(rows[k + 1][i]) ?? 0);
    const free = new Set(head.map((_, i) => i));
    const samples = root ? all(root, 'Samples/Sample') : [];
    const lanes = samples.map((s, i) => {
      const get = (node, k) => num(str(node, k)), well = str(s, 'WellNumber'), note = str(s, 'Observations');
      const col = head.length === samples.length && head[i]?.[1] === well ? i : head.findIndex((h, k) => free.has(k) && h?.[1] === well);
      if (rows && col < 0) return null;
      free.delete(col);
      const percent = (node, k) => { const v = get(node, k); return v === null ? null : v / 100; };
      return {
        well, name: str(s, 'Comment') || well, tape: str(s, 'ScreenTapeID'), ladder: /Ladder(?! run as sample)(?! sizing changed)/.test(note), note: /^Ladder$/.test(note) ? '' : note,
        y: rows ? column(col) : null,
        peaks: all(s, 'Peaks/Peak').map((p) => ({ size: get(p, 'Size'), dist: percent(p, 'RunDistance'), dFrom: percent(p, 'ToPercent'), dTo: percent(p, 'FromPercent'), height: get(p, 'Height'), conc: get(p, 'CalibratedQuantity'), mol: get(p, 'Molarity'), pct: get(p, 'PercentIntegratedArea'), note: [str(p, 'Observations'), str(p, 'Comment')].filter(Boolean).join('; '), marker: Read.marker(str(p, 'Observations')) })).filter((p) => p.note !== 'Sample Well'),
        regions: all(s, 'Regions/Region').map((r) => ({ name: str(r, 'Comment'), from: get(r, 'From'), to: get(r, 'To'), pct: get(r, 'PercentOfTotal'), mean: get(r, 'AverageSize'), cv: null, conc: get(r, 'Concentration'), mol: get(r, 'Molarity') })),
        rin: get(at(s, 'RNA'), 'RINe'), din: get(s, 'DIN'), ratio: get(at(s, 'RNA'), 'RibosomalRatio') ?? null, conc: get(s, 'Concentration'),
      };
    }).filter(Boolean);
    if (!root) { // only the signal: a gel without sizes
      run.warnings.push('noXml');
      head.forEach((h, i) => lanes.push({ well: h?.[1] ?? '', name: h?.[2] || h?.[1] || rows[0][i], tape: '', ladder: /ladder/i.test(h?.[2] ?? ''), note: '', y: column(i), peaks: [], regions: [], rin: null, din: null, ratio: null, conc: null }));
    } else if (!rows) run.warnings.push('noSignal');
    // Distances are stored from the top of the lane. Position = 0 at the lower marker and 1 at the upper marker,
    // or 1 at the top of the lane for kits without an upper marker.
    for (const l of lanes) l.electronic = /^(Electronic Ladder)$/i.test(l.name) || /^EL\d*$/.test(l.well);
    // Next to an electronic ladder, which is longer, the software fills the other lanes up with zeros at the start.
    let pad = 0;
    if (rows && lanes.some((l) => l.electronic)) {
      pad = Math.min(...lanes.filter((l) => !l.electronic).map((l) => { const k = l.y.findIndex((v) => v !== 0); return k < 0 ? Infinity : k; }));
      if (!Number.isFinite(pad) || pad < 5) pad = 0;
    }
    const hasUpper = lanes.some((l) => l.peaks.some((p) => p.marker === 'upper'));
    for (const l of lanes) {
      const low = l.peaks.find((p) => p.marker === 'lower')?.dist, high = hasUpper ? l.peaks.find((p) => p.marker === 'upper')?.dist : 0;
      l.aligned = low != null && high != null && n !== 760;
      const place = l.aligned ? (d) => (d === null ? null : (low - d) / (low - high)) : (d) => (d === null ? null : 1 - d);
      const cut = l.electronic ? 0 : pad;
      if (l.y) { l.y = l.y.slice(cut); l.pos = Float64Array.from(l.y, (_, i) => place((n - cut - i) / (n - cut))); } else l.pos = null;
      for (const p of l.peaks) { p.pos = place(p.dist); p.from = place(p.dFrom); p.to = place(p.dTo); delete p.dist; delete p.dFrom; delete p.dTo; }
    }
    // One ladder for the run, or one for every tape.
    const ladders = lanes.filter((l) => l.ladder && l.aligned);
    for (const l of lanes) {
      const own = ladders.find((x) => x.tape === l.tape) ?? ladders[0];
      if (own) l.curve = own.curve ??= Read.curve(own.peaks.filter((p) => p.size !== null));
    }
    run.ladder = ladders[0]?.curve ?? [];
    if (root && !run.ladder.length) run.warnings.push('noLadder');
    if (root && lanes.some((l) => !l.aligned) && n !== 760) run.warnings.push('noMarker');
    const seen = new Set(); // an electronic ladder can be listed for every tape
    run.lanes = lanes.filter((l) => { if (!l.electronic) return true; if (seen.has('e')) return false; return seen.add('e'); });
    return [run];
  },

  // ---------- Fragment Analyzer, Femto Pulse and ZAG: CSV files from ProSize ----------
  prosize(parts, name) {
    const { num } = Read, [head, ...body] = parts.signal, bySize = /^Size/i.test(head[0]);
    const unitOf = (rows, re) => /\((\w+)\)/.exec(rows?.[0].find((c) => re.test(c)) ?? '')?.[1];
    const unit = unitOf(parts.peaks, /^Size \(/) ?? unitOf(parts.ladder, /Size \(/) ?? unitOf([head], /^Size/) ?? 'bp';
    const col = (rows, re) => rows[0].findIndex((c) => re.test(c.trim()));
    const concAt = parts.peaks ? col(parts.peaks, /^[np]g\/ul$/i) : -1, molAt = parts.peaks ? col(parts.peaks, /^[np]mole\/L$/i) : -1;
    const run = { name, instrument: 'Fragment Analyzer', assay: '', date: /^(\d{4}) (\d\d) (\d\d) (\d\d)H (\d\d)M/.exec(name)?.slice(1).join('-').replace(/-(\d\d)-(\d\d)$/, ' $1:$2') ?? '', unit, kind: Read.kind(unit), concUnit: concAt >= 0 ? Read.micro(parts.peaks[0][concAt]) : '', molUnit: molAt >= 0 ? Read.micro(parts.peaks[0][molAt]) : '', axis: bySize ? 'size' : 'time', ladder: [], lanes: [], warnings: [] };
    const x = body.map((r) => num(r[0]));
    if (bySize) {
      run.ladder = Read.curve(x.filter((v) => v > 0).map((v) => ({ size: v, pos: v })));
    } else if (parts.ladder) run.ladder = Read.curve(parts.ladder.slice(1).map((r) => ({ size: num(r[0]), pos: num(r[1]) })));
    if (!run.ladder.length) run.warnings.push('noCalibration');
    const pos = Float64Array.from(x, (v) => v ?? 0), key = (w) => (w ?? '').replace(':', '').trim();
    head.slice(1).forEach((h, i) => {
      const m = /^\s*([A-Z]+\d+)\s*:\s*(.*?)\s*$/.exec(h) ?? [null, '', h.trim()];
      if (!h.trim()) return;
      run.lanes.push({ well: m[1], name: m[2] || m[1], ladder: false, note: '', y: Float32Array.from(body, (r) => num(r[i + 1]) ?? 0), pos, aligned: true, peaks: [], regions: [], rin: null, din: null, ratio: null, conc: null });
    });
    const lane = (w) => run.lanes.find((l) => l.well === key(w));
    if (parts.peaks) {
      const p = parts.peaks, c = { size: col(p, /^Size \(/), pct: col(p, /^% \(Conc/), rfu: col(p, /^RFU$/), from: col(p, /^From \(/), to: col(p, /^To \(/), total: col(p, /^Total Conc/) };
      if (c.size < 0 || concAt < 0) run.warnings.push('peakLayout');
      else for (const r of p.slice(1)) {
        const l = lane(r[0]);
        if (!l) continue;
        if (c.total >= 0) l.conc = num(r[c.total]) ?? l.conc;
        const size = num(r[c.size]), conc = num(r[concAt]);
        if (conc === null) continue; // a line with only totals
        const pct = num(r[c.pct]), at = (s) => Read.between(run.ladder, s, 'size', 'pos');
        l.peaks.push({ size, sizeText: size === null ? r[c.size].trim() : '', pos: at(size), from: at(num(r[c.from])), to: at(num(r[c.to])), height: num(r[c.rfu]), conc, mol: num(r[molAt]), pct, note: '', marker: null });
      }
      // ProSize does not name its markers; they are the first and last size of the calibration, without a percentage.
      const lo = run.ladder[0]?.size, hi = run.ladder.at(-1)?.size;
      for (const l of run.lanes) for (const k of l.peaks) if (k.pct === null) k.marker = k.size === lo ? 'lower' : k.size === hi ? 'upper' : null;
      for (const l of run.lanes) l.ladder = /\bladder\b/i.test(l.name) || (!bySize && run.ladder.length > 2 && l.peaks.length === run.ladder.length && l.peaks.every((k, i) => k.size === run.ladder[i].size));
    }
    if (parts.smear) {
      const s = parts.smear, c = { range: col(s, /^Range$/), conc: col(s, /^[np]g\/ul$/i), pct: col(s, /^% Total/), mol: col(s, /mole\/L$/i), mean: col(s, /^Avg/), cv: col(s, /^%CV/) };
      for (const r of s.slice(1)) {
        const m = /^\s*(\d+) \w+ to (\d+) \w+/.exec(r[c.range] ?? ''), l = lane(r[0]);
        if (m && l) l.regions.push({ name: '', from: +m[1], to: +m[2], pct: num(r[c.pct]), mean: num(r[c.mean]), cv: num(r[c.cv]), conc: num(r[c.conc]), mol: num(r[c.mol]) });
      }
    }
    if (parts.quality) {
      const q = parts.quality, rqn = col(q, /^RQN$/), gqn = col(q, /^GQN$/), ratio = col(q, /^\d\dS\/\d\dS$/);
      for (const r of q.slice(1)) { const l = lane(r[0]); if (l) { if (rqn >= 0) l.rin = num(r[rqn]); if (gqn >= 0) l.din = num(r[gqn]); if (ratio >= 0) l.ratio = num(r[ratio]); } }
    }
    return [run];
  },

  // ---------- containers ----------
  async inflate(bytes, format) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format))).arrayBuffer());
  },
  async unzip(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = [];
    let end = bytes.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('zip');
    let p = v.getUint32(end + 16, true);
    for (let i = v.getUint16(end + 10, true); i > 0; i--) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('zip');
      const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      if (name.endsWith('/') || !/\.(csv|xml|gz)$/i.test(name)) continue;
      const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), data = bytes.subarray(from, from + size);
      if (method === 0 || method === 8) out.push({ name: name.split('/').pop(), bytes: method ? await Read.inflate(data, 'deflate-raw') : data });
    }
    return out;
  },
  text(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
  },

  // files: [{ name, bytes }] -> { runs, skipped: [{ name, why }] }. Files of one run are found by their names.
  async files(list) {
    const flat = [], skipped = [], runs = [];
    for (const f of list) {
      try {
        if (/\.zip$/i.test(f.name)) for (const x of await Read.unzip(f.bytes)) flat.push({ ...x, group: f.name });
        else flat.push(f);
      } catch { skipped.push({ name: f.name, why: 'whyBroken' }); }
    }
    const tapes = new Map(), chips = new Map(), pros = new Map();
    const into = (map, key, part) => map.set(key, { ...(map.get(key) ?? {}), ...part });
    const tapeRoot = (s) => s.replace(/_Electropherogram$/i, '').toLowerCase();
    for (const f of flat) {
      try {
        let name = f.name, bytes = f.bytes;
        if (/\.gz$/i.test(name)) { bytes = await Read.inflate(bytes, 'gzip'); name = name.slice(0, -3); }
        const base = name.replace(/\.(xml|csv)$/i, '');
        if (/\.xad$/i.test(name)) { skipped.push({ name, why: 'whyXad' }); continue; }
        if (/\.(H?SD?\d+|H?S?RNA|gDNA|cfDNA|[DR]\d+\w*)$/i.test(name)) { skipped.push({ name, why: 'whyTape' }); continue; }
        if (/\.xml$/i.test(name)) {
          const root = Read.xml(Read.text(bytes).replace(/^\uFEFF/, ''));
          if (Read.at(root, 'Chips/Chip')) runs.push(...Read.bioanalyzerXml(root, base));
          else if (Read.at(root, 'Samples/Sample') && Read.at(root, 'FileInformation')) into(tapes, tapeRoot(base), { root, name: base });
          else skipped.push({ name, why: 'whyOther' });
          continue;
        }
        if (!/\.(csv|txt)$/i.test(name)) { skipped.push({ name, why: 'whyOther' }); continue; }
        const text = Read.text(bytes).replace(/^\uFEFF/, ''), rows = Read.csv(text);
        const pro = /^(.*?)[ _.]*(Electropherogram|Peak Table|Size Calibration|Smear Analysis Result|Quality Table)$/i.exec(base);
        const first = rows[0]?.[0]?.trim() ?? '';
        if (first === 'Data File Name') {
          const v = (k) => (rows.find((r) => r[0] === k)?.[1] ?? '').trim();
          const chip = v('Data File Name').replace(/\.xad$/i, ''), old = chips.get(chip) ?? { files: [], name: chip };
          old.files.push({ name, rows });
          chips.set(chip, old);
        } else if (/^Size \[/.test(first) && rows[0].some((c) => /^Aligned Migration/.test(c))) (chips.loose ??= []).push({ name, rows });
        else if (pro && (/^(Time|Size) ?\(/i.test(first) || /^(Well|Ladder Size)/i.test(first))) {
          const part = { electropherogram: 'signal', 'peak table': 'peaks', 'size calibration': 'ladder', 'smear analysis result': 'smear', 'quality table': 'quality' }[pro[2].toLowerCase()];
          into(pros, `${f.group ?? ''}|${pro[1]}`, { [part]: rows, name: pro[1] || (f.group ?? base).replace(/\.zip$/i, '') });
        } else if (rows.length > 100 && /^[A-Z]+\d+\s*:/.test(first)) into(tapes, tapeRoot(base), { rows, csvName: base.replace(/_Electropherogram$/i, '') });
        else if (!/_(compact|sample|peak|region)\w*Table$/i.test(base)) skipped.push({ name, why: 'whyOther' }); // tables that repeat the XML are left out silently
      } catch { skipped.push({ name: f.name, why: 'whyBroken' }); }
    }
    const add = (name, make) => { try { runs.push(...make()); } catch { skipped.push({ name, why: 'whyBroken' }); } };
    // A lone XML and a lone CSV belong together, also when one of them was renamed.
    const halves = [...tapes.values()].filter((x) => !x.root !== !x.rows);
    if (halves.length === 2 && tapes.size === 2 && !halves[0].root !== !halves[1].root) { tapes.clear(); tapes.set('', { ...halves[0], ...halves[1] }); }
    for (const x of tapes.values()) add(x.name ?? x.csvName, () => Read.tapestation(x.root, x.rows, x.name ?? x.csvName));
    for (const x of chips.values()) {
      const loose = (chips.loose ?? []).filter((l) => chips.size === 1 || l.name.startsWith(x.files[0].name.replace(/_(Sample\d+|Ladder|Results)\.csv$/i, '')));
      add(x.name, () => Read.bioanalyzerCsv([...x.files, ...loose], x.name));
    }
    for (const x of pros.values()) { if (x.signal) add(x.name, () => Read.prosize(x, x.name)); else skipped.push({ name: x.name, why: 'whyNoSignal' }); }
    return { runs: runs.filter((r) => r.lanes.length), skipped };
  },
  // Comma separated with optional quotes. These exports always use a comma, so nothing is guessed.
  csv(text) {
    if (!text.includes('"')) return text.split(/\r?\n/).filter((l) => l.trim() !== '' || l === ' ').map((l) => l.split(','));
    return text.split(/\r?\n/).filter((l) => l !== '').map((l) => {
      if (!l.includes('"')) return l.split(',');
      const out = [];
      for (const m of l.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)) out.push(m[1] !== undefined ? m[1].replaceAll('""', '"') : m[2]);
      return out;
    });
  },
};
globalThis.Read = Read;
