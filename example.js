'use strict';
// Invented runs, written as the files the instruments export, so that the example passes through the same readers.
const Example = {
  noise(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5; },
  // DNA on a TapeStation: an XML with the results and a CSV with the signal.
  tapestation() {
    const n = 993, sizes = [25, 50, 100, 200, 300, 400, 500, 700, 1000, 1500];
    const dist = (size, k = 0) => 0.845 + k - 0.7 * Math.log(size / 25) / Math.log(60); // k: this lane ran a little further
    const lanes = [ // [size, width in run distance, amount in ng/µl]
      ['A1', 'Ladder', 'Ladder', 0, sizes.slice(1, -1).map((s) => [s, 0.007, 2])],
      ['B1', 'Library 1', '', 0.006, [[340, 0.034, 21]]],
      ['C1', 'Library 2', '', -0.004, [[355, 0.036, 17]]],
      ['D1', 'Library 3, adapter dimer', '', 0.003, [[128, 0.008, 5.2], [330, 0.034, 9]]],
      ['E1', 'Sheared DNA', '', 0.009, [[210, 0.075, 26]]],
      ['F1', 'PCR product 480 bp', '', -0.007, [[480, 0.007, 12]]],
      ['G1', 'PCR, two products', '', 0.002, [[260, 0.007, 3.1], [612, 0.007, 7.4]]],
      ['H1', 'No template control', '', 0.001, [[46, 0.009, 0.6]]],
    ];
    const signal = lanes.map(([, , , k, bands], j) => {
      const rnd = Example.noise(100 + j), all = [[25, 0.008, 7.5], ...bands, [1500, 0.007, 6.5]];
      return Array.from({ length: n }, (_, i) => { const d = (n - i) / n; return Math.max(0, 0.8 + rnd() * 1.4 + all.reduce((a, [s, w, q]) => a + q * 0.9 / w * Math.exp(-((d - dist(s, k)) ** 2) / (2 * w * w)) / 2, 0)).toFixed(4); });
    });
    const csv = [lanes.map(([w, name]) => (name.includes(',') ? `"${w}: ${name}"` : `${w}: ${name}`)).join(','), ...Array.from({ length: n }, (_, i) => signal.map((y) => y[i]).join(','))].join('\r\n');
    const size = (d, k) => 25 * Math.exp((0.845 + k - d) / 0.7 * Math.log(60));
    const peak = ([s, w, q], k, note, pct) => {
      const d = dist(s, k);
      return `<Peak><CalibratedQuantity>${q}</CalibratedQuantity><Comment></Comment><FromMW>${Math.round(size(d + 3 * w, k))}</FromMW><FromPercent>${(100 * (d - 3 * w)).toFixed(1)}</FromPercent><Height>${(0.45 * q / w).toFixed(3)}</Height><Molarity>${(q * 1e6 / (s * 660)).toPrecision(3)}</Molarity><Size>${s}</Size><Observations>${note}</Observations><PercentIntegratedArea>${pct}</PercentIntegratedArea><RunDistance>${(100 * d).toFixed(1)}</RunDistance><ToMW>${Math.round(size(d - 3 * w, k))}</ToMW><ToPercent>${(100 * (d + 3 * w)).toFixed(1)}</ToPercent></Peak>`;
    };
    const xml = `<?xml version="1.0" encoding="utf-8"?><File><FileInformation><FileName>Example D1000</FileName><Assay>D1000</Assay><RunEndDate>03-Mar-2026 10:12 AM</RunEndDate></FileInformation><Assay><Units><ConcentrationUnit>ng/µl</ConcentrationUnit><MolarityUnit>nmol/l</MolarityUnit><MolecularWeightUnit>bp</MolecularWeightUnit></Units></Assay><Samples>${lanes.map(([well, name, obs, k, bands]) => {
      const total = bands.reduce((a, b) => a + b[2], 0);
      return `<Sample><WellNumber>${well}</WellNumber><Comment>${name}</Comment><Concentration>${total.toPrecision(3)}</Concentration><Observations>${obs}</Observations><RNA /><ScreenTapeID>EXAMPLE</ScreenTapeID><Peaks>${peak([25, 0.008, 7.5], k, 'Lower Marker', '-')}${bands.map((b) => peak(b, k, '', (100 * b[2] / total).toFixed(2))).join('')}${peak([1500, 0.007, 6.5], k, 'Upper Marker', '-')}</Peaks><Regions /></Sample>`;
    }).join('')}</Samples></File>`;
    return [['Example D1000.xml', xml], ['Example D1000_Electropherogram.csv', csv]];
  },
  // RNA on a Bioanalyzer that breaks down step by step: one XML.
  bioanalyzer() {
    const n = 1061, x0 = 17, dx = 0.05, ladder = [[25, 22.5], [200, 28.7], [500, 32.8], [1000, 37.7], [2000, 43.2], [4000, 50.8]];
    const curve = ladder.map(([size, pos]) => ({ size, pos }));
    const base64 = (y) => { const b = new Uint8Array(Float32Array.from(y).buffer); let s = ''; for (const v of b) s += String.fromCharCode(v); return btoa(s); };
    const lanes = [['RNA 0 min', 9.6, 2.0, 0], ['RNA 10 min', 8.1, 1.6, 0.25], ['RNA 30 min', 6.2, 1.0, 0.5], ['RNA 60 min', 4.1, 0.5, 0.75], ['RNA 120 min', 2.3, 0, 1], ['Ladder', null, null, 0]].map(([name, rin, ratio, broken], j) => {
      const rnd = Example.noise(900 + j), isLadder = name === 'Ladder', stretch = 1 + (j - 2) * 0.004; // aligned time = time x stretch
      const bands = isLadder ? ladder.slice(1).map(([s, t]) => [s, t, 0.35, 14]) : [[1900, 42.6, 0.35, 62 * (1 - broken) ** 1.2], [3700, 49.6, 0.55, 78 * (1 - broken) ** 2]].filter((b) => b[3] > 1);
      const all = [[25, 22.5, 0.25, 20], ...bands];
      const y = Array.from({ length: n }, (_, i) => { const t = (x0 + i * dx) * stretch; return all.reduce((a, [, c, w, h]) => a + h * Math.exp(-((t - c) ** 2) / (2 * w * w)), 0.1 + rnd() * 0.3) + (isLadder ? 0 : 17 * broken ** 0.7 * Math.exp(-((t - (41 - 11 * broken)) ** 2) / (2 * 4.2 ** 2))); });
      const total = all.reduce((a, [, , w, h]) => a + w * h, 0);
      const peaks = all.map(([, t, w, h], i) => `<PeakMolecular><MigrationTime>${t / stretch}</MigrationTime><AlignedMigrationTime>${t}</AlignedMigrationTime><FragmentSize>${i ? Math.round(Read.between(curve, t)) : 25}</FragmentSize><Height>${h.toFixed(2)}</Height><Concentration>${i ? (h * w * 4).toFixed(1) : 0}</Concentration><Molarity>0</Molarity><PercentTotal>${(100 * w * h / total).toFixed(1)}</PercentTotal><Observations>${i ? '' : 'Lower Marker'}</Observations><AlignedStartTime>${t - 3 * w}</AlignedStartTime><AlignedEndTime>${t + 3 * w}</AlignedEndTime></PeakMolecular>`).join('');
      const channel = (tag, inner) => `<${tag}><Channel key="1">${inner}</Channel></${tag}>`;
      return `<Sample><HasData>true</HasData><Category>${isLadder ? 'Ladder' : 'Sample'}</Category><Name>${name}</Name><WellNumber>${isLadder ? 13 : j + 1}</WellNumber><DAResultStructures>${channel('DARIntegrator', `<PeaksMolecular>${peaks}</PeaksMolecular>`)}${channel('DARStandardCurve', `<LadderPeaks>${ladder.map(([s, t]) => `<LadderPeak><MigrationTime>${t}</MigrationTime><FragmentSize>${s}</FragmentSize></LadderPeak>`).join('')}</LadderPeaks>`)}${rin === null ? '' : channel('DARRIN', `<RIN>${rin}</RIN>`) + channel('DARFragment', `<rRNARatio>${ratio}</rRNARatio>`)}${channel('DARConcentration', `<TotalConcentration>${isLadder ? 150 : 180 - j * 7}</TotalConcentration>`)}</DAResultStructures><DASignals><DetectorChannels><Channel><SignalData><ChannelID>RedFluorescence</ChannelID><XStartAligned>${x0 * stretch}</XStartAligned><XStepAligned>${dx * stretch}</XStepAligned><NumberOfSamples>${n}</NumberOfSamples><ProcessedSignal>${base64(y)}</ProcessedSignal></SignalData></Channel></DetectorChannels></DASignals></Sample>`;
    });
    return [['Example RNA.xml', `<Chipset><Chips><Chip><AssayHeader><Title>Eukaryote Total RNA Nano</Title></AssayHeader><ChipInformation><CreationDate>2026-03-04T14:20:00.000</CreationDate></ChipInformation><AssayBody><DAAssaySetpoints><DAMAssayInfoMolecular><SizeUnit>nt</SizeUnit><ConcentrationUnit>ng/µl</ConcentrationUnit></DAMAssayInfoMolecular></DAAssaySetpoints></AssayBody><Files><File><Samples>${lanes.join('')}</Samples></File></Files></Chip></Chips></Chipset>`]];
  },
  files: () => [...Example.tapestation(), ...Example.bioanalyzer()].map(([name, text]) => ({ name, bytes: new TextEncoder().encode(text) })),
};
globalThis.Example = Example;
