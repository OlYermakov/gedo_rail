# Working agreement

- **Always publish changes right away.** After a change passes the tests, commit it and bring it to `main` (fast-forward from the working branch) so GitHub Pages serves the updated app without waiting for a separate request.
- After any change in `dist/` run `npm run stamp`: it puts a content hash into every asset URL (`app.js?v=…`) so browsers never mix cached old files with new ones (GitHub Pages caches for 10 minutes). `npm test` fails if this was forgotten.
- Before publishing run `npm test`. When the external control package is available, also run `GEDO_FIXTURE_DIR=/path/to/gedo_transfer npm run test:reference`. When real GEDO Rec / GEDO Office pairs are available, run `GEDO_ORIENTATION_DIR=/path/to/folder npm run test:orientation`. Never commit survey data.
- Interface languages: German (default), English, Ukrainian. No Russian text anywhere. All texts live in `dist/i18n.js`; `tests/i18n.test.mjs` enforces this.
- Do not change the calculation method in `dist/engine.js` unless it is shown to be more accurate against known geometry, not merely closer to GEDO Office.
