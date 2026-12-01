# Engine tests

From the repository root:

```sh
npm ci
npm test
```

The main suite uses only synthetic XML and CSV created inside the tests. It checks known geometry of a straight track, cross and longitudinal inclination, irregular spacing, point code 50, GSI-16 and CSV, reference differences, and rejection of invalid input. No real survey projects are needed.

The additional suite checks 831 coordinates and ten GSI variants against an external control archive:

```sh
GEDO_FIXTURE_DIR=/absolute/path/to/gedo_transfer npm run test:reference
```

The directory must contain `data/` and `results/`. These measurements are not part of the public repository. Without `GEDO_FIXTURE_DIR` the additional suite explains how to set it up.

`tests/orientation.test.mjs` checks real GEDO Rec XML files against GEDO Office CSV exports in every trolley set-up (left/right, height reference left/right). Put the files in one folder (subfolders are searched) and run:

```sh
GEDO_ORIENTATION_DIR=/absolute/path/to/folder npm run test:orientation
```

Without the variable the test is skipped. Survey data are never committed.

`@xmldom/xmldom` is only a DOMParser adapter for the Node.js tests. The app uses the browser API and has no runtime dependencies.

The tests verify the implementation; they do not establish the independent accuracy of geodetic measurements.
