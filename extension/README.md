# Gaze Guard — Chrome extension, early version

## Install
1. Download `release/haya-lens-extension.zip` (or use the unpacked `dist/` folder).
2. Unzip it into a folder you will keep. The folder must directly contain `manifest.json`.
3. Open `chrome://extensions` in desktop Google Chrome.
4. Enable **Developer mode**, choose **Load unpacked**, and select that folder.
5. Pin Gaze Guard from Chrome's extensions menu. Its settings open on first install.
6. Optionally export settings from the companion website and import that JSON file in the extension.
7. Reload pages that were open before installation.

The companion website is a local detector demonstration and settings editor. It cannot protect other websites. Only the installed extension does that. This is an unpacked development release, not a Chrome Web Store listing. Chrome may show developer-extension warnings.

## Updating an existing build
Every build is versioned from `manifest.json`, so the release folder holds both a
version-specific file and a stable name:

- `release/haya-lens-<version>.zip` — the build of record for that manifest version.
- `release/haya-lens-extension.zip` — the same bytes, kept for the download link.

The build prints the version, the file count and the ZIP's SHA-256. `checksums.json` inside the ZIP lists a
SHA-256 per packaged file, so a copy can be verified after it is moved.

To update an install:
1. Rebuild with `pnpm build` from this folder, or download the newer ZIP.
2. Unzip it over the folder you loaded, replacing the old files.
3. Open `chrome://extensions` and press **Reload** on the extension.
4. Confirm the version shown there matches `manifest.json`.
5. Reload open tabs.

Settings survive the update because they live in Chrome's synced extension storage, not in the unpacked
folder. Every build also carries `README.md`, `PRIVACY.md` and the model licences, so an updated folder can be
audited against the source it came from.

## What this version does
- Finds images, still video posters and many single CSS background images.
- Covers pending images by default, then runs bundled YuNet (face detection), the Oarriaga appearance classifier (gender) and MoveNet MultiPose (body fallback) locally.
- Uses a visible face's appearance estimate to select a body. It does not establish gender identity or infer age.
- Covers clothing and the body, not just skin. Padded rectangular body regions leave each detected face/head rectangle visible.
- Retains the union of all body masks so one head opening cannot erase another person's mask.
- If a selected face has no matching body position, protects a wide region below it. This can cover background or other people.
- Leaves unclassified/uncertain people visible, as the chosen female-appearance-only behavior requires.
- Offers strong blur, solid cover, confidence, pending cover, error blocking, per-site exceptions and an optional keep-playing-video-covered mode. Subdomains inherit exceptions.
- Updates open pages when extension settings change. Extension and companion settings are independent until explicitly imported.

## Important limits
This is an assistive filter, not guaranteed prevention. No accuracy, recall or latency claims have been established. Headless, occluded, tiny, side-view and illustrated people can be missed. Recognition is biased by training data. Up to 6 bodies and 20 faces are analyzed per image. The box association is a heuristic; crowded/overlapping people can be mismatched. These are not silhouette segmentation masks.

Playing videos, GIFs and other animations are covered only when **Keep playing videos and animations covered** is on (default off), DRM, canvas/WebGL images, SVG images, closed shadow roots and browser-internal pages are not supported. Open shadow roots are scanned, but an image that sits directly in a shadow root has no parent element to place region masks in, so it gets a full blur with the head blurred too. CSS backgrounds are best effort: the topmost image layer of a multiple background is used, and `::before`/`::after` backgrounds are not scanned. Embedded frames require Chrome site access permission. Site scripts or CSS may override protection. Pages with media already visible before installation/reload may flash. Changing sources, lazy loading, and responsive pictures are re-analyzed, but there is no universal zero-flash guarantee.

Images which cannot be read (including hotlink/cookie protected sources, redirects, local network URLs, unsupported formats or oversized media) stay covered by default. You can disable that in settings, but those images will be visible. Disabled protection and website exceptions leave media visible. Disabling the extension or removing it also reveals originals.

Blur can preserve outlines. Choose **solid cover** for stronger concealment. Heads are left visible only where models locate a face. Arms, body and background immediately beside a head may be over-covered or missed at mask boundaries.

First analysis loads local models and may be slow on CPU. Two page requests are allowed concurrently and inference is serialized across tabs; image queues have limits. Large feeds can take time. Images over 12 MB or 32 million pixels are rejected. Detector input is scaled to at most 1024 pixels; output to at most 2048 pixels.

## Privacy and permissions
See PRIVACY.md. Broad HTTP/HTTPS host permissions are needed to discover media and fetch cross-origin images. No account, analytics, telemetry, identity database or external AI API is used.

## Build from source
```sh
cd extension
pnpm install   # first time only
pnpm build     # or: node build.mjs
```
The script caches pinned model assets in `.cache/` (downloading them once if absent), bundles the four
entry points with esbuild, validates the model shards, and writes:
- `dist/` — unpacked extension you can load directly (`chrome://extensions` → Load unpacked).
- `release/haya-lens-<version>.zip` and `release/haya-lens-extension.zip` — packaged builds.

No model downloads are required at extension runtime.

Face detection is YuNet, a 230 KB ONNX model run by onnxruntime-web inside the extension package. Gender is the appearance classifier run directly on each detected face through TensorFlow.js, so it no longer depends on a detector in front of it. The body fallback uses MoveNet through Human. Runtime uses WASM with WebGL and CPU fallback. The model loading / inference document is outside the visited page; expensive inference does not run in the website's main thread.

## Credits
- Human 3.3.6: Vladimir Mandic, MIT; https://github.com/vladmandic/human
- Human model conversions: MIT repository license and original model licenses; https://github.com/vladmandic/human-models
- BlazeFace and MoveNet: Google / TensorFlow / MediaPipe, Apache-2.0
- YuNet: Shiqi Yu, MIT; https://github.com/opencv/opencv_zoo
- onnxruntime-web: Microsoft, MIT; https://github.com/microsoft/onnxruntime
- Appearance classifier: Octavio Arriaga, MIT; https://github.com/oarriaga/face_classification
- TensorFlow.js: Google, Apache-2.0

License texts are included in the `licenses` folder. Model scores are not calibrated guarantees.
