# Demo recorder

Records the real built extension on a local demo chat (no claude.ai account, nothing of yours)
and saves a GIF + animated WebP per scene. Used for pranavsoni.dev/supertools.

```
npm run build
python scripts/demo-recorder/record.py dist <out_dir> pin todos collapse panel
```

- Needs Python with `playwright` and `Pillow`, and a Playwright Chromium build. Branded Chrome
  no longer loads unpacked extensions from the command line. The path is set in `record.py`
  (`executable_path`); point it at your `ms-playwright/chromium-*/chrome-win64/chrome.exe`.
- `demo.py` holds the demo chat, laid out like claude.ai (Dec 2026): only rows near the screen
  are drawn (blank spacers for the rest), and older answers get only a stand-in for their
  action row until the pointer comes over it. `demo.VIRTUAL = False` draws every row; the
  check scripts that pick answers by count use it. `panel.py` seeds the side panel's pins and todos.
- Scenes find answers by message id: `record.answer(i)` and `record.action(page, i, "pin")`.
- Check scripts (each prints what it measured): `unpintest`, `codetest`, `blinktest`,
  `failjump`, `backuptest`, `v11test` (health check, Alt+T, usage warning, checklist copy, backup dot), `perftest <dist|none>`.
- To add a scene: write an `async def scene_x(ctx, ext)` in `record.py` and add it to `scenes`.
- Copy the outputs (and a `-still.webp` frame for reduced motion) into
  `portfolio/supertools/media/`.
