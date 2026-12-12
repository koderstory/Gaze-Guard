---
name: Detection threshold lessons
description: Evidence for BlazeFace face-score floor and female confidence default in the fast extension detector
---

Keep BlazeFace face score ≥ 0.6 and the female confidence default at 0.65. Never trade these down for recall without re-running the offline eval harness on false-positive samples.

**Why:** Lowering BlazeFace to 0.30 and female confidence to 0.58 (Dec 2026) made marbles in a race thumbnail count as faces (scores 0.31–0.45) and the gender model then called them "Female 96%". Real faces in user samples scored 0.87–0.94. A male goalkeeper Shorts thumbnail was also flagged female at 62%.

**How to apply:** Before changing detector thresholds, run `node tools/eval-fast.mjs http://localhost:80/models/ label=file.jpg ...` (in artifacts/gaze-guard; convert PNG to JPG first) on both female positives and male/no-human negatives the user has reported.

## Gender model choice
Use Human's bundled `faceres` (description) model for gender, not the 64px grayscale `gender.json`. On 8 user-reported YouTube samples, faceres got all 8 right; the old model labeled 3 male thumbnails female. **Why:** user repeatedly reported males blurred as female. **How to apply:** female if faceres margin ≥ 0.15; re-run tools/eval-fast.mjs before retuning.

## Recall knobs: evaluate with the harness, then gate the retry
`tools/eval-fast.mjs` takes `ROTATION=1`, `MAX_FACES=<n>`, `MIN_SCORE=<n>`, `MAX_DIM=<n>` and `TWOPASS=1` and prints the settings it used. **Why:** GG-09 needs a second chance for profile/rotated faces without reopening the marble false positives that the thresholds above exist to prevent. **How to apply:** `fast-detector.ts` runs the upright pass first and only when it finds no face at all retries once with `face.detector.rotation`, so ordinary images keep their latency and the score floor (`MIN_FACE_SCORE` 0.6) and `maxDetected` 12 stay untouched. Measured on five public Commons samples (marble race, two goalkeeper shots, a profile athlete, a 1940s portrait) with `TWOPASS=1`: marbles still 0 faces, goalkeeper and portrait detection identical, no classification change, zero-face images pay roughly 1.4x on that one image. Re-run before enabling an unconditional rotation pass or a higher `maxDetected`.

## Why the second stage runs only when the first found nothing

**Why:** profile faces, back views and distant heads are missed by the upright BlazeFace pass. Running
MoveNet plus a head-crop pass on every image costs seconds, so it is gated: only when the upright and
rotated passes return zero faces, and only while the elapsed time is under `SECOND_STAGE_BUDGET_MS`
(4 s), because the content script abandons a detection after 10 s and a late cover is worse than none.

**How to apply:** `node --import tsx tools/eval-pose.mjs <modelBase> label=file.jpg` mirrors the stage
(bodies → pose head box → crop → classify) and prints `faces/bodies/heads/female/male` plus per-stage
timings. Measured on the CPU backend it is 5–11 s per image, so on a slow device the budget skips it by
design. Never lower `MIN_FACE_SCORE` to compensate: measure first, and record the sample that motivated
the change.

## The eval harness must score with the shipped classifier

**Why:** `tools/eval-fast.mjs` kept its own `gender.json` pass after the extension moved to `faceres`, so a
threshold decision measured there judged a model the extension no longer runs — the same trap GG-03 closed
for the lab.

**How to apply:** the harness now prints `face.gender` / `face.genderScore` from `faceres` and applies
`src/shared/detection-thresholds.ts` (shared with `fast-detector.ts`, so the numbers cannot drift). The
retired `gender.json`/`gender.bin` are deleted from the build cache, so no build ships them.
