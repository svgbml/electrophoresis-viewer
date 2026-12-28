// node --test    (only invented data)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const TOOL = require('./tool.js');
for (const f of ['kit-text', 'kit', 'read', 'calc', 'figure', 'example', 'text']) require(`./${f}.js`);
const read = (f) => fs.readFileSync(`${__dirname}/${f}`, 'utf8');

const bytes = (text) => new TextEncoder().encode(text);
const near = (a, b, tolerance, what) => assert.ok(Math.abs(a - b) <= tolerance, `${what ?? ''} ${a} is not ${b}`);
const load = async (...files) => Read.files(files.map(([name, text]) => ({ name, bytes: typeof text === 'string' ? bytes(text) : text })));

test('TapeStation: names, ladder and sizes', async () => {
  const { runs: [r], skipped } = await load(...Example.tapestation());
  assert.equal(skipped.length, 0);
  assert.deepEqual([r.instrument, r.unit, r.concUnit, r.lanes.length, r.ladder.length, r.warnings.length], ['TapeStation', 'bp', 'ng/µl', 8, 10, 0]);
  assert.equal(r.lanes[3].name, 'Library 3, adapter dimer');
  assert.ok(r.lanes[0].ladder && !r.lanes[1].ladder);
  // The highest point of the signal must lie at the size of the invented band, in lanes that ran further than the ladder too.
  for (const [i, size] of [[5, 480], [6, 612]]) { const l = r.lanes[i], [a, b] = Calc.inside(r, l); let top = -1; l.y.forEach((v, k) => { if (l.pos[k] > a && l.pos[k] < b && (top < 0 || v > l.y[top])) top = k; }); near(Read.sizeAt(r, l, l.pos[top]), size, size * 0.02, l.name); }
  assert.equal(r.lanes[1].peaks[0].marker, 'lower');
  near(r.lanes[1].peaks[0].pos, 0, 1e-9);
  near(r.lanes[1].peaks.at(-1).pos, 1, 1e-9);
});

test('TapeStation: only half of the files, other order, and lanes padded next to an electronic ladder', async () => {
  const [xml, csv] = Example.tapestation();
  assert.deepEqual((await load(csv)).runs[0].warnings, ['noXml']);
  assert.deepEqual((await load(xml)).runs[0].warnings, ['noSignal']);
  assert.equal((await load(['renamed.xml', xml[1]], csv)).runs.length, 1);
  const [head, ...body] = csv[1].split('\r\n'), pad = Array(29).fill([1, ...Array(7).fill(0)].join(','));
  const swap = (s) => s.replace('A1: Ladder', 'EL1: Electronic Ladder');
  const { runs: [r] } = await load(['x.xml', xml[1].replace('<WellNumber>A1</WellNumber><Comment>Ladder', '<WellNumber>EL1</WellNumber><Comment>Electronic Ladder')], ['x_Electropherogram.csv', [swap(head), ...pad, ...body].join('\r\n')]);
  assert.equal(r.lanes[0].y.length, 993 + 29);
  assert.equal(r.lanes[1].y.length, 993);
});

test('Bioanalyzer XML: signal, RIN and sizes', async () => {
  const { runs: [r] } = await load(...Example.bioanalyzer());
  assert.deepEqual([r.instrument, r.unit, r.lanes.length, r.lanes[0].rin, r.lanes[0].ratio, r.lanes[5].ladder], ['Bioanalyzer', 'nt', 6, 9.6, 2, true]);
  const l = r.lanes[0], p = l.peaks.at(-1);
  near(Read.sizeAt(r, l, p.pos), p.size, 1);
  near(Figure.peakIn(l, p.pos - 0.1, p.pos + 0.1), 78, 1);
  assert.equal(Read.sizeAt(r, l, 60), null);
});

test('Bioanalyzer CSV: sample files and results, with a name that occurs twice', async () => {
  const top = 'Data File Name,chip 1.xad\r\nDate Created,04 August 2026\r\n \r\nAssay Title,High Sensitivity DNA Assay\r\n \r\n';
  const signal = (name, at) => `${top}Sample Name,${name}\r\nNumber of Events,3\r\n \r\nTime,Value\r\n${Array.from({ length: 1800 }, (_, i) => { const x = 32 + i * 0.05; return `${x.toFixed(2)},${[43, at, 113].reduce((a, c) => a + 100 * Math.exp(-((x - c) ** 2)), 0)}`; }).join('\r\n')}\r\n \r\nAlignment,On\r\n`;
  const table = (name, rows) => `Sample Name,${name}\r\n \r\nPeak Table\r\nSize [bp],Conc. [pg/µl],Molarity [pmol/l],Observations,Area,Aligned Migration Time [s],Peak Height,Peak Width,% of Total,Time corrected area\r\n${rows.join('\r\n')}\r\n \r\n`;
  const lad = [[35, 43], [100, 50], [500, 80], [1000, 95], [10380, 113]].map(([s, x]) => `${s > 999 ? `"${s.toLocaleString('en-GB')}"` : s},75,10,,10,${x},100,2,0,1`);
  const res = (size, x) => ['35,125.00,"5,411.3",Lower Marker,81.1,43.00,121.8,2.9,0.0,185.8', `${size},"2,303.95",11,,1,${x},100,1,63.3,2`, '"10,380",75.00,10.9,Upper Marker,136.5,113.00,132.2,3.1,0.0,112.2'];
  const region = 'Region Table\r\nName,From [s],To [s],Corr. Area,% of Total,Average Size [bp],Size distribution in CV [%],Conc. [pg/µl],Molarity [pmol/l],Color\r\nRegion 1,50,80,"3,413.1",98,359,24.0,"3,456.17","15,721.8",1\r\n';
  const latin = Uint8Array.from(top + table('same', res(500, 80)) + region + table('same', res(1000, 95)) + table('Ladder', lad), (c) => c.charCodeAt(0));
  const { runs: [r], skipped } = await load(['chip 1_Sample2.csv', signal('same', 95)], ['chip 1_Sample1.csv', signal('same', 80)], ['chip 1_Ladder.csv', signal('Ladder', 60)], ['chip 1_Results.csv', latin]);
  assert.deepEqual([skipped.length, r.warnings.length, r.concUnit, r.lanes.length], [0, 0, 'pg/µl', 3]);
  assert.deepEqual(r.lanes.map((l) => [l.well, l.ladder, l.peaks[1].size]), [['1', false, 500], ['2', false, 1000], ['', true, 100]]);
  assert.equal(r.lanes[0].peaks[1].conc, 2303.95);
  assert.deepEqual([r.lanes[0].regions[0].from, r.lanes[0].regions[0].to], [100, 500]);
});

test('Fragment Analyzer: ProSize files find each other', async () => {
  const x = Array.from({ length: 200 }, (_, i) => i + 1), bump = (i, at) => (100 * Math.exp(-((i - at) ** 2) / 8)).toFixed(2);
  const { runs: [r], skipped } = await load(
    ['run 7 Electropherogram.csv', `Time (sec),A1: Lib,A2: Ladder\r\n${x.map((i) => `${i}.00,${(+bump(i, 20) + +bump(i, 80) + +bump(i, 180)).toFixed(2)},${bump(i, 100)}`).join('\r\n')}`],
    ['run 7 Size Calibration.csv', 'Ladder Size (bp),Time (sec)\r\n1,20\r\n100,60\r\n300,100\r\n6000,180'],
    ['run 7 Peak Table.csv', 'Well,Sample ID,Peak ID,Size (bp),% (Conc.) (ng/uL),nmole/L,ng/ul,RFU,From (bp),To (bp),TIC (ng/ul),TIM (nmole/L),Total Conc. (ng/ul)\r\nA1,Lib,1,1,,8.7,0.0121,3410,0,26,1,8,1.89\r\nA1,Lib,2,200,100.0,8.5,1.8704,1938,167,260,1,8,1.89\r\nA1,Lib,3,6000,,0.0017,0.0061,3296,5525,7267,1,8,1.89\r\nA1,Lib,,,,,,,,,1,8,1.89'],
    ['run 7 Smear Analysis Result.csv', 'Well,Sample ID,Range,ng/uL,% Total,nmole/L,Avg. Size,%CV\r\nA1,Lib,100 bp to 300 bp,1.8,99.8,8,200,6'],
  );
  assert.equal(skipped.length, 0);
  const l = r.lanes[0];
  assert.deepEqual([l.conc, l.peaks.length, l.peaks[0].marker, l.peaks[2].marker, l.regions[0].to, r.lanes[1].ladder], [1.89, 3, 'lower', 'upper', 300, true]);
  assert.equal(l.peaks[1].pos, 80);
  const g = Calc.region(r, l, 100, 300);
  near(g.pct, 100, 1); near(g.mean, 200, 3); near(g.cv, 5, 1);
});

test('zip and gzip open like loose files; unknown and broken files are named', async () => {
  const { gzipSync, deflateRawSync } = require('node:zlib');
  const files = Example.tapestation().map(([n, s]) => [n, Buffer.from(s)]), local = [], central = [];
  let at = 0;
  for (const [name, data] of files) {
    const z = deflateRawSync(data), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(at, 42);
    local.push(h, Buffer.from(name), z); central.push(c, Buffer.from(name)); at += 30 + name.length + z.length;
  }
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(at, 16);
  assert.equal((await load(['a.zip', new Uint8Array(Buffer.concat([...local, ...central, end]))])).runs[0].lanes.length, 8);
  assert.equal((await load(...files.map(([n, d]) => [`${n}.gz`, new Uint8Array(gzipSync(d))]))).runs[0].warnings.length, 0);
  const { runs, skipped } = await load(['a.xad', 'x'], ['b.csv', 'a,b\n1,2'], ['c.xml', '<File><a></File>'], ['d.zip', 'nope'], ['e.D1000', 'x']);
  assert.equal(runs.length, 0);
  assert.deepEqual(Object.fromEntries(skipped.map((s) => [s.name, s.why])), { 'a.xad': 'whyXad', 'b.csv': 'whyOther', 'c.xml': 'whyBroken', 'd.zip': 'whyBroken', 'e.D1000': 'whyTape' });
});

test('region: a broken-down RNA has a lower DV200; markers do not count', async () => {
  const { runs: [r] } = await load(...Example.bioanalyzer());
  const dv = r.lanes.slice(0, 5).map((l) => Calc.dv200(r, l));
  assert.ok(dv[0] > 97 && dv[4] < 75, dv.join());
  assert.equal(Calc.dv200(r, r.lanes[5]), null);
  assert.ok(Calc.region(r, r.lanes[4], 200, 1000).pct > Calc.region(r, r.lanes[0], 200, 1000).pct);
});

test('figures contain every lane name, safely written', async () => {
  const { runs: [r] } = await load(...Example.tapestation());
  r.lanes[1].name = 'a<b>&"';
  const range = Figure.range(r), o = { range, tops: Figure.tops(r, 'lane'), chosen: new Map([[1, 0], [6, 1]]), image: 'data:,', unit: 'bp', sizeText: 's', posText: 'p', signalText: 'y' };
  for (const svg of [Figure.both(r, o), Figure.lying(r, o)]) { Read.xml(svg); assert.ok(svg.includes('a&lt;b&gt;&amp;&quot;') && !svg.includes('NaN')); }
});

// ---------- the same in every tool: keep these ----------

test('tables: separators, quotes and numbers', () => {
  assert.deepEqual(Kit.parseCsv('\uFEFFa;b\r\n"x;1";"say ""hi"""\r\n\r\n'), [['a', 'b'], ['x;1', 'say "hi"']]);
  assert.deepEqual(Kit.parseCsv('a,b\n1,\n'), [['a', 'b'], ['1', '']]);
  assert.deepEqual(['12,4', '1.234,5', '1,234.5', '1.234.567', '-0.5', '1e-3', 'A1', '', '1,2,3'].map(Kit.number), [12.4, 1234.5, 1234.5, 1234567, -0.5, 0.001, null, null, null]);
  assert.equal(Kit.toCsv([['a;b', 1.5, '=1+1', '-3', null]], 'nl'), `\uFEFF"a;b";1,5;'=1+1;-3;\r\n`);
  assert.ok(Kit.isNewer('1.10.0', '1.9.3') && !Kit.isNewer('1.0.0', '1.0.0') && !Kit.isNewer('0.9.9', '1.0.0'));
});

test('Dutch and English have the same texts, and every text that is used exists', () => {
  const gaps = (s) => [...JSON.stringify(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const T of [TEXT, KIT_TEXT]) {
    assert.deepEqual(Object.keys(T.nl).sort(), Object.keys(T.en).sort());
    for (const k of Object.keys(T.nl)) {
      assert.deepEqual(gaps(T.nl[k]), gaps(T.en[k]), k);
      assert.equal(Array.isArray(T.nl[k]) && T.nl[k].length, Array.isArray(T.en[k]) && T.en[k].length, k);
    }
  }
  const source = read('index.html') + read('app.js') + read('kit.js');
  for (const code of [...read('read.js').matchAll(/warnings\.push\('(\w+)'\)/g)].map((m) => `w_${m[1]}`).concat([...read('read.js').matchAll(/why: '(\w+)'/g)].map((m) => m[1]))) assert.ok(code in TEXT.nl, code);
  for (const [, k] of source.matchAll(/(?:data-t="|\bt\(')(\w+)["']/g)) if (!k.endsWith('_')) assert.ok(k in TEXT.nl || k in KIT_TEXT.nl, k);
});

test('every element that the code asks for is on the page', () => {
  const html = read('index.html');
  for (const [, id] of (read('app.js') + read('kit.js')).matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), id);
});

test('the build is one file that loads nothing from elsewhere', () => {
  execFileSync(process.execPath, [`${__dirname}/build.js`]);
  const html = read(`dist/${TOOL.file}`);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href="(?!data:)|@import/);
});
