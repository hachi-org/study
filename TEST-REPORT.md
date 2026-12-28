# Test report: study app at phone size (QUZ1 M3.2)

Checked on 2026-12-29 against `main` after PR #2, at 390×844 (iPhone size, 2× pixels, touch).

## How

- `npm test`: 34 unit tests, 34 pass.
- `node tools/phone-check.mjs` (new): opens the real `index.html` from a local server with a fake hachi-core
  (verify and `/api/quiz/progress` answered in the script; nothing reaches the network), walks every screen and
  screenshots it, plus a second picture scrolled to the end when the page is taller than the screen.
  On each screen it checks: no console errors, no sideways scroll of the page, nothing wider than the screen
  (tables excepted: they scroll on their own), and when the fixed bottom bar is shown, the last item on the page
  ends above it. Sample progress: 2 learned cards (1 due), 2 quiz scores, 1 hidden topic.
- Then each picture was looked at by eye: text readable, nothing cut off, bar hides nothing.

The bar check was tested by removing the padding under the page (`main.withbar`): the bar then covered the
"skip to quiz" link and the run failed, so the check catches that case.

## Result: 18 / 18 screens pass

| # | Screen | Result |
|---|---|---|
| 01 | Sign-in | pass |
| 02 | Quiz: topics (one hidden) | pass |
| 03 | Quiz: topics with the hidden one shown | pass |
| 04 | Slide with a table | pass |
| 05 | Slide with the VaR calculator | pass (1000 × 1.5% × √10 × 2.326 = 110.3, as shown) |
| 06 | Question | pass |
| 07 | Question answered (wrong + right marked, explanation) | pass |
| 08 | Quiz result | pass |
| 09 | Slide with a wide table and compare bars | pass, after the fix below |
| 10 | Same table scrolled to its end | pass |
| 11 | Flashcards: decks | pass |
| 12 | Card front | pass |
| 13 | Card back with the four grades | pass |
| 14 | Card front, meaning → term | pass |
| 15 | Dictionary | pass |
| 16 | Dictionary search ("risk") | pass |
| 17 | Word test answered | pass |
| 18 | Data sheet | pass |

## Found and fixed in this PR

- **Wide tables gave no hint that they scroll.** 22 slides have tables with 3 or more columns. At 390 px the
  last column was cut mid-word ("Determinis…") with nothing showing that the table scrolls sideways.
  Now a soft shadow sits on the edge that has more (right at first, left once scrolled, none at either end).
  CSS only (`.tablewrap`); `study.css?v=2` so phones load the new file.

## Seen, not changed (small)

- Calculator: when one label wraps to two lines ("日次ボラティリティ（%）"), its input sits lower than the one
  next to it. Readable, just uneven.

## Run it again

```
npm i --no-save playwright-core
node tools/phone-check.mjs        # pictures and report.md in tools/out/ (not committed)
```
