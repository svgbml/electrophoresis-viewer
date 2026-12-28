# Fragmentlezer

Laat exports van een Bioanalyzer, TapeStation of Fragment Analyzer zien als gel en grafiek naast elkaar. Beide hebben dezelfde maatas, dus elke band staat precies naast zijn piek.

*English: a viewer for Bioanalyzer, TapeStation and Fragment Analyzer exports, offline in your browser. Use the English button at the top right.*

<!-- screenshots:start -->
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png"><img src="docs/screenshots/overview.png" alt="Het voorbeeld in Fragmentlezer" width="1200"></picture>
<!-- screenshots:end -->

## Gebruiken

1. Download `Electrophoresis-Viewer.html` bij [Releases](../../releases/latest).
2. Dubbelklik op het bestand. Het opent in je browser.
3. Sleep de export in het venster.

Installeren is niet nodig. Op het startscherm staat een verzonnen voorbeeld.

| Apparaat | Welke bestanden |
|---|---|
| Bioanalyzer 2100 | Het XML-bestand uit 2100 Expert, of alle CSV-bestanden van de chip samen |
| TapeStation | Het XML-bestand én het bestand dat eindigt op `_Electropherogram.csv` |
| Fragment Analyzer, Femto Pulse, ZAG | De CSV-bestanden uit ProSize: Electropherogram, Size Calibration, Peak Table en als je die hebt Smear Analysis en Quality Table |

Een `.zip` of `.gz` met deze bestanden werkt ook.

## Wat het kan

- Klik op banen in de gel om tot zes grafieken over elkaar te leggen. Een rode lijn loopt door gel en grafiek en toont de maat.
- Toont per monster de concentratie, RIN, RINe, RQN, DIN of GQN en 28S/18S, en per baan de piekentabel. Die getallen komen uit het bestand.
- Berekent van een gebied dat je kiest het aandeel, de gemiddelde maat en de spreiding, en bij RNA de [DV200](https://agilent.com/en/promotions/dv200-determination): het deel boven 200 nucleotiden.
- Bewaart de gel met grafiek, of een gewone liggende grafiek, als PNG of SVG. Tabellen en het signaal bewaar je als CSV.

## Internet en updates

Je bestanden blijven op je eigen computer. Zodra je een bestand opent, blokkeert de browser elke verbinding. Het kijkt hoogstens één keer per dag bij GitHub of er een nieuwe versie is; uitzetten kan bij *Uitleg*. Met *Bijwerken* vervangt het zichzelf in Chrome en Edge. In andere browsers download je zo het nieuwe bestand.

## Waar je op moet letten

- Het programma zoekt zelf geen pieken en berekent geen RIN of DIN.
- Het leest geen `.xad` van de Bioanalyzer en geen eigen bestanden van de TapeStation. Exporteer die eerst uit de software.
- Kolommen met een punt (•) zijn zelf berekend. Ze lijken op de getallen van de software, maar zijn niet gelijk. Gebruik in een verslag de gebieden uit het bestand, als die er zijn.
- Op de schaal *Per baan* kun je de sterkte van banden in verschillende banen niet vergelijken. Kies dan *Hele run gelijk*.
- Boven de grootste ladderband is geen maat bekend. Ligt daar bij een Fragment Analyzer meer dan 2% van het signaal, dan blijft de berekening van een gebied leeg.

### Waarop het is getest

Alle 88 openbare runs uit de bronnen hieronder gaan open: 12 Bioanalyzer-runs in XML en 5 in CSV, 39 TapeStation-runs en 32 runs uit ProSize.

De maat die je op de as afleest, vergeleken met de maat die de software bij dezelfde piek geeft (mediaan van het verschil per run, zonder markers en ladder):

| Kit | Verschil |
|---|---:|
| Bioanalyzer, XML | 0,0% |
| TapeStation D1000 en High Sensitivity D1000 | 0,1 tot 0,3% |
| TapeStation D5000 en High Sensitivity D5000 | 0,2 tot 0,4% |
| TapeStation cfDNA | 0,3% |
| TapeStation Genomic DNA | 0,4 tot 0,5%, met uitschieters boven 25% |
| TapeStation RNA | 0,3 tot 0,7% |
| TapeStation High Sensitivity RNA | meestal 1 tot 7%, hoogste 17% |

Bij de Fragment Analyzer zegt deze vergelijking niets, omdat de plaats van de piek daar uit de maat volgt. Daar is de piekhoogte vergeleken: per run hoogstens 0,6% verschil (mediaan).

Het aandeel van een gebied, vergeleken met de software, in procentpunt verschil:

| Apparaat | Gebieden | Mediaan | 90% zit onder | Hoogste |
|---|---:|---:|---:|---:|
| Bioanalyzer | 12 | 0,9 | 1,4 | 18,6 |
| TapeStation | 303 | 1,1 | 5,4 | 14,1 |
| Fragment Analyzer, tot 1% boven de ladder | 93 | 0,1 | 1,5 | 17,3 |
| Fragment Analyzer, meer dan 5% boven de ladder | 15 | 21,7 | 60,7 | 68,2 |

Vanwege de laatste rij blijft de berekening daar leeg. DV200 is niet met de software vergeleken, want geen van de openbare bestanden bevat die waarde. De interface is getest in Chromium. Niet getest: Firefox, Safari en een export van een Nederlandse opleiding of stageplek.

De testbestanden komen uit [bioanalyzeR](https://github.com/jwfoley/bioanalyzeR), [MultiQC](https://github.com/MultiQC/test-data), [RNA_multimer_2024](https://github.com/DasLab/RNA_multimer_2024), [plate_scATAC-seq](https://github.com/dbrg77/plate_scATAC-seq) en [Old_Collections_Figures](https://github.com/LKeene/Old_Collections_Figures). Ze staan niet in deze repository.

### Andere programma's

- [bioanalyzeR](https://github.com/jwfoley/bioanalyzeR) leest dezelfde apparaten in R en kan meer berekenen.
- [TapeScope](https://github.com/Avans-ATLS/TapeScope) van Avans is een dashboard in Python voor de TapeStation.
- [OpenReadout](https://github.com/openreadout/openreadout) leest exports van veel verschillende labapparaten.

Fragmentlezer is bedoeld voor wie zonder installatie, in het Nederlands, een run wil bekijken of er een figuur van wil maken.

## Voor ontwikkelaars

Gemaakt in gewone JavaScript, omdat het zo één bestand is dat op elke computer met een dubbelklik opent, ook op een schoolcomputer waar je niets mag installeren. Er zijn geen dependencies. `read.js` leest de exports, `calc.js` berekent gebieden, `figure.js` tekent de gel en grafieken, `app.js` maakt de interface, `text.js` bevat de teksten en `example.js` verzint het voorbeeld. `style.css` bepaalt het uiterlijk. De bestanden die met `kit` beginnen zijn in elke tool uit [tool-starter](https://github.com/svgbml/tool-starter) hetzelfde.

```
node --test       # tests
node build.js     # maakt dist/Electrophoresis-Viewer.html
node look.js      # opent het programma in een browser en maakt schermafbeeldingen (heeft Playwright nodig)
```

Nieuwe versie uitbrengen: verhoog `version` in `tool.js`, pas `release-notes.md` aan en start bij *Actions* de workflow *Release*. Die maakt de release en zet het programma op de branch `program`, waar de updater kijkt. De updater werkt alleen als de repository openbaar is.
