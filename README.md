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

Screens come in a later change. Tests: `npm test` (Node 20+, `node --test`).
