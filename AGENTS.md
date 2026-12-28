# Agent notes

- Read [docs/design.md](docs/design.md) before changing what is on screen.
  The rule is that the game must stay readable at a glance while you play.
- Keep `src/session.ts`, `src/song.ts`, `src/pitch.ts` and `src/violin.ts`
  free of DOM and audio APIs so `npm test` covers them. Drawing goes in
  `src/draw.ts`, wiring in `src/main.ts`.
- Bundled songs in `songs/` must be public domain: traditional tunes, or
  compositions whose composer died long enough ago. Do not add or commit
  transcriptions of music under copyright. `songs/local/` is git-ignored for
  the owner's private use.
- Run `npm test` and `npm run build` before committing.
- Put things that need the owner's judgement in `todo.md` rather than
  deciding them yourself.
