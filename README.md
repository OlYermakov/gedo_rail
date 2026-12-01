# GEDO Rail — XML → Leica GSI-16

A web app that computes coordinates of the inner edges of both rails and of the geometric track axis from a GEDO Rec project.

**App:** [olyermakov.github.io/gedo_rail](https://olyermakov.github.io/gedo_rail/) — published by GitHub Pages from `main`, so every change on `main` goes live automatically.

XML and CSV files are processed in browser memory: they are not sent to a server, are not kept after a reload and need no external services. The demo example contains synthetic data only.

## Features

- Load a GEDO XML file; detected project settings, track plan and coordinate table.
- Export L / R / LR / LCR / C as Leica GSI-16 and as CSV tables.
- Fixed point code **50** for all points: WI71 in every GSI block, `code` column in the CSV.
- Optional comparison with a GEDO Office export, per-component differences and a QC CSV.
- Interface in **German** (default), **English** and **Ukrainian**.
- **Method page** (`dist/method.html`) that explains every step of the calculation with formulas, diagrams and a worked example computed live by the same code; in the converter every selected section can be opened as a step-by-step calculation with its own numbers.
- Clean engineering design with automatic dark mode; the same colours mark the left rail, axis and right rail everywhere. Works on phones.

## Install as an app

- **Windows / macOS (Edge or Chrome):** open the app and click the install icon in the address bar (Edge: *Apps → Install this site as an app*). GEDO Rail then has its own window, a Start-menu / taskbar entry and the GEDO Rail icon.
- **Android (Chrome):** menu → *Install app* / *Add to home screen*.
- **iPhone / iPad (Safari):** *Share → Add to Home Screen*. The icon opens the app in Safari, where saving GSI/CSV files works reliably.

A small service worker (`dist/sw.js`) keeps the last loaded version available offline. It is network first: when online the newest files are always used.

## Languages

The interface opens in German. Use the **УКР / EN / DE** switch in the top bar; the choice is remembered in the browser. A language can also be set by link: `?lang=de`, `?lang=en` or `?lang=uk`.

All texts live in `dist/i18n.js`. The calculation engine throws errors with a stable `code` and `params`; the interface translates them, and `error.message` is English for Node.js callers.

## Running locally

Any HTTP server will do, for example:

```sh
git clone https://github.com/OlYermakov/gedo_rail.git
cd gedo_rail
python -m http.server 3000 --directory dist
```

Open http://localhost:3000. Node.js is not needed to run the app. The files must be served over HTTP because they are ES modules.

## Source code

- `dist/index.html`, `dist/app.js` — interface.
- `dist/i18n.js` — German, English and Ukrainian texts.
- `dist/engine.js` — calculation, GSI-16 and CSV, comparison with GEDO Office.
- `dist/method.html`, `dist/method.js`, `dist/docs.js` — method page and its texts.
- `dist/explain.js` — step-by-step breakdown of one section (checked against the engine by `tests/explain.test.mjs`).
- `dist/demo.js` — synthetic demo project.
- `dist/style.css`, `dist/favicon.svg` — design: one set of colour tokens, automatic dark mode, no external fonts or services.
- `tests/engine.test.mjs` — self-contained checks on synthetic data.
- `tests/reference.test.mjs` — additional check against an external control data set.
- `scripts/stamp.mjs` — puts a content hash into asset URLs (`npm run stamp`) so browsers never mix cached old and new files.

The repository contains no source survey projects, working coordinates, hosting access settings or credentials.

## Tests

```sh
npm ci
npm test
```

The main tests run on a clean checkout and use synthetic data only. For the additional check on the original control data set, unpack the GEDO XML → GSI-16 package outside the repository:

```sh
GEDO_FIXTURE_DIR=/absolute/path/to/gedo_transfer npm run test:reference
```

Real GEDO Rec / GEDO Office pairs in any trolley set-up can be checked too (each CSV is paired with the XML that contains its sections; across the track, height and cant must agree within 0.1 mm):

```sh
GEDO_ORIENTATION_DIR=/absolute/path/to/folder npm run test:orientation
```

The external set contains real survey measurements and is not part of the public repository. It covers 831 points on two track sections: the browser coordinates agree with the Python reference within 1×10⁻⁵ m, and adding code 50 leaves every other word of the ten GSI files byte-identical.

## Scope

The calculation engine is the reconstructed model **RECONSTRUCTED 1.0**, not an official implementation by the manufacturer. Supported: GedoCE_2.0 version 2.0, metres/gons, the trolley set up left or right with the prism on its fixed side (FixSide = PrismSide = Left or Right), the height reference on either rail (HeightRefSide Left or Right) and both chainage directions. A turned trolley (FixSide Right) reads the inclination with the opposite sign; the prism is reduced to the right rail and the left rail follows from the gauge. The height reference changes only the sign of the reported cant (other rail above the reference rail), not the coordinates. A segment needs at least five direction nodes; a step of more than 3 m creates a gap. Unsupported settings stop the calculation.

Real survey files are handled robustly: a section whose chainage did not update is valid (the position decides); sections less than 25 cm apart (re-measurements) count as one node for the track direction, the later one wins; a prism more than 10 cm off the line of its neighbours is left out and named in the message. Normal data are not affected by these rules.

Heights and the coordinate system are kept without transformation. The axis is the midpoint of the rail plan coordinates and heights. Limits: 20 MB XML, 20,000 sections, 9,999 points per GSI file; point IDs up to 16 ASCII characters without a leading zero. Point code `50` is written as the word `71....+0000000000000050`.

Checked against seven GEDO Office exports (574 sections) in all four trolley set-ups and both chainage directions: across the track and in height the differences are at most 0.06 mm, the cant at most 0.05 mm (GEDO Office rounds to 0.1 mm). Along the track the far rail differs by up to 2.3 mm, and up to 5.4 mm next to gaps at segment ends, because GEDO Office estimates the track direction slightly differently. This is agreement with a control export, not a guarantee of absolute survey accuracy. Import into CAPLAN and Leica Captivate has not been verified yet.

## Publishing

`dist/` can be hosted on any static host without a build step. For GitHub Pages choose the `main` branch and the `/ (root)` folder: the root `index.html` redirects to `dist/`, and `.nojekyll` disables Jekyll processing.

Format reference: [Leica GSI Online](https://uksurveyingequipment.com/pdf/leica-flexline-gsi-manual.pdf).
