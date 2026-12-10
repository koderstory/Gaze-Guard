# Gaze Guard — Feature Gaps

Tracking list of what is missing against the approved scenario in
[`.agents/memory/protection-scope.md`](.agents/memory/protection-scope.md):
*stop seeing semi-naked or naked female-appearing bodies in images and thumbnails, female
appearance only, uncertain people left visible, heads kept sharp, fully on-device.*

Audit source: source tree at `f689833`, re-checked against `main` @ `595b847` (body masks and solid
fill are on `main`; the pending `fix/gaze-guard-mask-safety` commit only adds the unmaskable
fallback). No runtime measurements. Tick a box only when its **Done when** check passes.

Scope: `P0` breaks the scenario, `P1` ordinary browsing cases, `P2` control/trust UX,
`P3` verification.

| ID | P | Gap | Files |
| --- | --- | --- | --- |
| GG-01 | P0 | No body detection when no face is found | `extension/fast-detector.ts`, `tools/build-extension.mjs` |
| GG-02 | P0 | Autoplay/hover video and animation are uncovered | `extension/content.ts`, `extension/content.css` |
| GG-03 | P0 | Companion lab runs a different detector than the extension | `src/shared/detector.ts` |
| GG-04 | P0 | Stylesheet-driven CSS background images are never scanned | `extension/content.ts` |
| GG-05 | P1 | CSS backgrounds and video posters cannot be head-visible masked | `extension/content.ts` |
| GG-06 | P1 | Small thumbnails skipped below 72 px / 48 px | `extension/content.ts` |
| GG-07 | P1 | Shadow-root media unscanned | `extension/content.ts` |
| GG-08 | P1 | `::before`/`::after` and multi-layer backgrounds unsupported | `extension/content.ts` |
| GG-09 | P1 | Profile and occluded faces missed by detector settings | `extension/fast-detector.ts` |
| GG-10 | P1 | Unreadable images stay dark with no explanation | `extension/content.ts`, `extension/background.ts` |
| GG-11 | P2 | Popup shows no current site, no one-click exclude | `extension/popup.ts`, `extension/popup.html` |
| GG-12 | P2 | No panic control or keyboard shortcut | `extension/manifest.json`, `extension/background.ts` |
| GG-13 | P2 | On-page badges cannot be turned off | `extension/content.ts`, `extension/popup.ts` |
| GG-14 | P2 | No detector health surface | `extension/popup.ts`, `extension/background.ts` |
| GG-15 | P2 | No coverage counters | `extension/content.ts`, `extension/popup.ts` |
| GG-16 | P2 | Exclusion list only; no allow-list or per-site settings | `src/shared/settings.ts` |
| GG-17 | P2 | Companion and extension settings never sync | `src/hooks/use-settings.tsx`, `extension/popup.ts` |
| GG-18 | P2 | No "cover this image" escape hatch | `extension/manifest.json`, `extension/content.ts` |
| GG-19 | P2 | Unpacked-only, no auto-update or other browsers | `tools/build-extension.mjs` |
| GG-20 | P3 | Tests cover only geometry and settings transfer | `tests/` |
| GG-21 | P3 | Eval harness is manual, no saved fixtures | `tools/eval-fast.mjs` |
| GG-22 | P3 | No in-product false positive/negative feedback | `extension/content.ts` |
| GG-23 | P3 | Lab has no URL input and ignores exceptions | `src/pages/lab.tsx` |

---

## P0 — breaks the stated scenario

### [ ] GG-01 Body detection without a face
- **Now:** the extension runs BlazeFace + `faceres` only; body rectangles are derived from the
  face box (`fast-detector.ts` `bodyRegions`). MoveNet is bundled only for the companion lab and
  is absent from `extension-build/models/`.
- **Cost:** torso-only crops, back views, headless or cropped-at-neck images, and heads turned
  away get **no coverage at all** — the content this tool exists for.
- **Fix:** ship `movenet-multipose` in the extension build and run it as a second stage when the
  face stage finds nothing (mirror the lab's two-stage flow), reusing `protectionRegions`.
- **Done when:** `node tools/eval-fast.mjs` (or a successor harness) reports coverage for a
  headless torso sample and a back-view sample, and total per-image inference stays inside the
  existing 10 s content-script timeout.
- **Decision (user):** cover only when a head is classifiable. No body-appearance model is
  bundled, so a headless torso cannot be classified at all; such content stays visible and is
  documented as a limit rather than covered blind.
- **Status:** partly shipped. `movenet-multipose` is in the extension build and the second stage
  runs only when the face pass finds nothing and the first pass stayed inside
  `SECOND_STAGE_BUDGET_MS` (4 s): MoveNet locates bodies, `poseHeadBox` (`geometry.ts`) turns the
  pose head keypoints into a crop, and the crop is classified — only a classifiable female head
  produces coverage, and it reuses `bodyRegions`, so the head stays sharp. `tools/eval-pose.mjs`
  measures the stage. **Still open:** on every sample available here (back view, headless torso,
  distant crowd) the second stage found bodies but no classifiable head, so the coverage gain in
  the done-when is unproven; the shipped part is the plumbing, not proof.

### [x] GG-02 Playing video and animation are uncovered
- **Now:** the `play` listener clears masks and sets `data-gg-video-ready`; `content.css` then
  stops blurring. Non-poster media is never fetched.
- **Cost:** YouTube hover previews, muted autoplay and animated GIF/WebP reveal the body while
  the tab is open — protection ends exactly when the user looks.
- **Fix:** keep the poster mask until playback stops, or add a "keep video covered" setting that
  overlays a cover on `<video>` instead of releasing it. Treat animated formats like playing
  video rather than "no poster".
- **Done when:** a hover-preview and a muted autoplay page stay covered for the whole playback,
  and the existing release-on-play behaviour is an explicit, defaulted-off setting.

### [ ] GG-03 Lab and extension disagree on detection
- **Now:** `src/shared/detector.ts` uses the 64 px grayscale `gender.json` plus MoveNet; the
  extension uses `faceres` and no body model. `.agents/memory/detection-thresholds.md` records
  the two classifiers disagreeing on 3 of 8 male samples.
- **Cost:** the lab claims "Run the real detector on your own photo"; any threshold tuning done
  there is measured on the wrong model.
- **Fix:** have the lab call `extension/fast-detector.ts` (or one shared module both import), so
  confidence, thresholds and posture match exactly.
- **Done when:** the same file yields the same classification and regions in the lab and on a
  live page; only the renderer differs.

### [x] GG-04 Stylesheet backgrounds are never scanned
- **Now:** `scan()` only enqueues `img`, `video[poster]` and `[style*="background"]`.
  `getComputedStyle(...).backgroundImage` is read only for elements already enqueued.
- **Cost:** card, hero and news thumbnails drawn from a CSS class stay fully visible, so the
  README's "many single CSS background images" overstates what ships.
- **Fix:** add a bounded discovery pass for elements whose computed `background-image` is a single
  `url()` and whose box is large enough to matter.
- **Done when:** a test page with a class-only background thumbnail gets masked, and the pass
  stays under the current per-page scan budget on a large feed.

## P1 — ordinary browsing cases

### [x] GG-05 Head-visible masking for non-`<img>` media
- **Now:** `cells` is set only when `element instanceof HTMLImageElement`; backgrounds and video
  posters always fall back to whole-element cover.
- **Fix:** map normalized regions onto the drawn box for backgrounds (using the pending
  `background-size`/`background-position`) and for video posters.
- **Done when:** a CSS-background thumbnail keeps its head sharp like an `<img>` does.

### [x] GG-06 Small thumbnails skipped
- **Now:** `MIN_SCAN_EDGE = 72` (rendered) and `MIN_NATURAL_EDGE = 48` skip silently.
- **Cost:** chat previews, search results and sidebar recommendations stay visible.
- **Fix:** lower the rendered floor with an aspect-ratio guard instead of a plain size cut, or
  expose the floor as a setting.
- **Done when:** a 64 px thumbnail is covered while icon-size UI images still pass instantly.

### [x] GG-07 Shadow-root media
- **Now:** `querySelectorAll` and the `MutationObserver` stop at shadow boundaries.
- **Fix:** walk open shadow roots on mutation, at the same lazy on-screen gate.
- **Done when:** an image inside an open shadow root is masked; closed roots stay documented as
  unsupported.

### [x] GG-08 Pseudo-element and layered backgrounds
- **Now:** one anchored `^url\(…\)$` regex, page elements only.
- **Fix:** handle `::before`/`::after` backgrounds and take the first layer of a multi-layer value,
  or document them as out of scope in `EXTENSION-README.md` and drop them from the claim set.
- **Done when:** either behaviour is covered by a test, or the README limit list names them.

### [x] GG-09 Profile, rotated and occluded faces
- **Now:** `rotation: false`, `boxScore ≥ 0.6`, `maxDetected: 12`; profile faces and faces smaller
  than the scaled 384 px input are dropped before classification.
- **Fix:** evaluate `rotation: true` and a higher face cap with `tools/eval-fast.mjs` on the
  reported false-positive and false-negative samples before changing anything (per
  `.agents/memory/detection-thresholds.md`).
- **Done when:** the eval harness shows no new false positives on the marble/goalkeeper sample set.

### [x] GG-10 Unreadable images look broken
- **Now:** fetch failure, oversized media and blocked hosts leave `data-gg-blocked` dark cover with
  only a per-image "Error" badge.
- **Fix:** name the reason on the page (or in the popup) and offer "show anyway" per image.
- **Done when:** a hotlink-protected image explains itself instead of looking like a rendering bug.

## P2 — control and trust

### [x] GG-11 Popup knows nothing about the current tab
- **Now:** the popup shows global settings and a typed-hostname exception form; it never reads the
  active tab's host.
- **Fix:** show the current host and its state, with "pause on this site" / "resume" using
  `chrome.tabs.query` and the existing `excludedSites`.
- **Done when:** a user can exclude the open site without typing or leaving the popup.

### [x] GG-12 No panic control
- **Fix:** a `commands` keyboard shortcut and a toolbar action that cover the current page
  immediately, independent of detection.
- **Done when:** the shortcut covers a page within one paint and the state is obvious in the popup.

### [x] GG-13 Badges cannot be disabled
- **Now:** `data-gg-flag` labels such as `Female inside 94%` are always drawn on the page.
- **Cost:** visual noise, and classification text on screenshots or shared screens.
- **Fix:** add a `showBadges` setting (default on) to `ProtectionSettings` and `content.css`.
- **Done when:** toggling the setting removes every badge without a reload.

### [x] GG-14 No detector health surface
- **Now:** model load failure, `Queue full` and timeouts surface only as per-image text.
- **Fix:** forward offscreen/backend state to the popup (`wasm`, `webgl`, `cpu`, unavailable) and
  show a plain-language status.
- **Done when:** breaking the model deliberately shows "detector unavailable" in the popup.

### [x] GG-15 No coverage counters
- **Fix:** count scanned/covered/failed per tab and show it in the popup, page-local only, never
  stored.
- **Done when:** the popup count matches the masks on a known test page.

### [x] GG-16 Only an exclusion list
- **Now:** `excludedSites` is the only per-site lever; settings are global.
- **Fix:** an `only` mode (protect listed sites) and optional per-site style/strength, kept within
  the existing `normalizeSettings`/export format.
- **Done when:** settings export round-trips the new shape and old exports still import.

### [x] GG-17 Settings never sync
- **Now:** the companion site uses `localStorage`; the extension uses `chrome.storage.local`;
  moving settings requires a manual JSON file.
- **Fix:** `chrome.storage.sync` for the extension, and either an import on the site or a shared
  file the user downloads once. Keep it explicit — no silent connection between the two.
- **Done when:** the same settings apply after reinstall or on a second profile without hand-editing.

### [x] GG-18 No per-image escape hatch
- **Fix:** a context-menu "cover this image" / "always cover this element" that stores a selector
  or source hash page-locally.
- **Done when:** right-clicking a missed image covers it until reload.

### [x] GG-19 Distribution
- **Now:** unpacked folder + ZIP, developer mode, no updates, Chromium only.
- **Fix:** at minimum a versioned build artifact and a documented update path; a store listing is a
  separate decision (unpacked scope is deliberate today).
- **Done when:** updating a build is a documented, repeatable step.

## P3 — verification

### [ ] GG-20 Tests stop at geometry and settings
- **Now:** `tests/geometry.test.ts` and `tests/settings-transfer.test.ts` only. The four P0 items
  are all in untested paths.
- **Fix:** unit-test `fastDetector` classification/regions with a stubbed Human, and test content
  behaviour (background discovery, on-screen gating, play release) against a jsdom fixture.
- **Done when:** each P0 item has a failing-first test.

### [ ] GG-21 Eval harness is manual
- **Now:** `tools/eval-fast.mjs` needs a running preview server, JPG inputs and hand-labelled
  files.
- **Fix:** keep a small committed fixture set (JPEG, no explicit content) with expected labels and
  a single `pnpm test:models`-style command asserting thresholds did not regress.
- **Done when:** a threshold change fails locally without a human eyeballing output.

### [ ] GG-22 No feedback loop
- **Fix:** a per-image "missed this one" / "this is not a woman" affordance that stores only a
  local flag (never pixels, never uploads) so the user can collect samples for `eval-fast`.
- **Done when:** the user can export the flagged sources list without any image data leaving the device.

### [ ] GG-23 Lab gaps
- **Now:** upload only, ignores `excludedSites`, no result export.
- **Fix:** accept an image URL (fetched locally, same host rules as the offscreen broker) and offer
  the protected result as a download.
- **Done when:** a URL input and a download button behave the same as a dropped file.

---

## Deliberately out of scope (do not "fix" without a scope change)

Recording in `.agents/memory/protection-scope.md` and `EXTENSION-README.md`:

- Playing video (beyond GG-02's cover behaviour), GIF/other animations.
- Canvas/WebGL, SVG, DRM media.
- Closed shadow roots and browser-internal pages.
- Uncertain people stay visible; no age, identity or emotion inference.
- No accuracy, recall or latency claims without the eval evidence.
