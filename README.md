# study

Hachi's study app (slides, quiz, flashcards), served by GitHub Pages at https://hachi-org.github.io/study/.

No build step and no dependencies: plain ES modules.

| Path | What |
|---|---|
| `data/topics.js`, `data/vocab.js` | Content, copied from hachi-public `quiz/topics.js` and `vocab/vocab.js` |
| `src/srs.js` | SM-2 scheduling, queue and counts (same formulas as the old flashcards) |
| `src/store.js` | Local copy, unsent outbox, sync with `/api/quiz/progress`, export and import |
| `src/auth.js` | Sign-in through hachi-core (fixed server address), verify, sign-out |
| `src/calc.js` | The seven slide calculators, numbers only |
| `index.html`, `study.css`, `src/ui.js` | The screens: sign-in, Quiz / Flashcards / Dictionary tabs, data sheet (frosted glass look) |
| `src/view.js` | Screen helpers without the DOM: safe rich text, calculator fields, word test |

Try it locally: `python3 -m http.server` in this folder (sign-in only works from https://hachi-org.github.io/study/). Tests: `npm test` (Node 20+, `node --test`). Phone check at 390×844 with screenshots: `npm i --no-save playwright-core && node tools/phone-check.mjs` (see TEST-REPORT.md).
