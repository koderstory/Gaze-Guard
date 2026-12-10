---
name: Detection threshold lessons
description: Evidence for BlazeFace face-score floor and female confidence default in the fast extension detector
---

Keep BlazeFace face score ≥ 0.6 and the female confidence default at 0.65. Never trade these down for recall without re-running the offline eval harness on false-positive samples.

**Why:** Lowering BlazeFace to 0.30 and female confidence to 0.58 (Dec 2026) made marbles in a race thumbnail count as faces (scores 0.31–0.45) and the gender model then called them "Female 96%". Real faces in user samples scored 0.87–0.94. A male goalkeeper Shorts thumbnail was also flagged female at 62%.

**How to apply:** Before changing detector thresholds, run `node tools/eval-fast.mjs http://localhost:80/models/ label=file.jpg ...` (in artifacts/gaze-guard; convert PNG to JPG first) on both female positives and male/no-human negatives the user has reported.

## Gender model choice
Use Human's bundled `faceres` (description) model for gender, not the 64px grayscale `gender.json`. On 8 user-reported YouTube samples, faceres got all 8 right; the old model labeled 3 male thumbnails female. **Why:** user repeatedly reported males blurred as female. **How to apply:** female if faceres margin ≥ 0.15; re-run tools/eval-fast.mjs before retuning.

## Recall knobs are evaluable, not enabled
`tools/eval-fast.mjs` now takes `ROTATION=1`, `MAX_FACES=<n>` and `MIN_SCORE=<n>` and prints the settings it used, so a recall change can be measured before it ships. **Why:** GG-09 asks for profile/occluded faces, but `.agents/memory` (above) forbids moving thresholds without the reported false-positive/false-negative samples, and those files are not in the repo — only `public/images/illustrative-subject.jpg` is. **How to apply:** with rotation off and on, that one sample is identical (`faceres female:0.92`, `boxScore 0.94`, `female tight 0.87`) at 2.7 s and 2.1 s, which proves nothing about marbles or goalkeeper shorts. Leave `rotation: false` and `maxDetected: 12` in `fast-detector.ts`; run the harness on the user's samples before changing either.
