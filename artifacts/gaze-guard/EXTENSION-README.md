# Gaze Guard — Chrome extension, early version

## Install
1. Download `gaze-guard-extension.zip` from the companion website.
2. Unzip it into a folder you will keep. The folder must directly contain `manifest.json`.
3. Open `chrome://extensions` in desktop Google Chrome.
4. Enable **Developer mode**, choose **Load unpacked**, and select that folder.
5. Pin Gaze Guard from Chrome's extensions menu. Its settings open on first install.
6. Optionally export settings from the companion website and import that JSON file in the extension.
7. Reload pages that were open before installation.

The companion website is a local detector demonstration and settings editor. It cannot protect other websites. Only the installed extension does that. This is an unpacked development release, not a Chrome Web Store listing. Chrome may show developer-extension warnings.

## What this version does
- Finds images, still video posters and many single CSS background images.
- Covers pending images by default, then runs the bundled BlazeFace face detector and Human's `faceres` appearance model locally. No body-pose model runs in the extension; body rectangles are derived from each face.
- Uses a visible face's appearance estimate to select a body. It does not establish gender identity or infer age.
- Covers clothing and the body, not just skin. Padded rectangular body regions leave each detected face/head rectangle visible.
- Retains the union of all body masks so one head opening cannot erase another person's mask.
- Every selected face gets a wide region below it (1.35x the face width to each side, down to the image edge) instead of a fitted body box, so a body is over-covered rather than missed. This can cover background or other people.
- Leaves unclassified/uncertain people visible, as the chosen female-appearance-only behavior requires.
- Offers strong blur, solid cover, confidence, pending cover, error blocking, and per-site exceptions. Subdomains inherit exceptions.
- Updates open pages when extension settings change. Extension and companion settings are independent until explicitly imported.

## Important limits
This is an assistive filter, not guaranteed prevention. No accuracy, recall or latency claims have been established. Headless, occluded, tiny, side-view and illustrated people can be missed. Recognition is biased by training data. Up to 12 faces are analyzed per image, and each face's region can extend over neighbours; crowded or overlapping people can be over-covered. These are not silhouette segmentation masks.

Playing videos, GIFs and other animations, DRM, canvas/WebGL images, SVG images, shadow-root content and browser-internal pages are not supported. CSS backgrounds are best effort; complex multiple backgrounds and pseudo-elements are not supported. Embedded frames require Chrome site access permission. Site scripts or CSS may override protection. Pages with media already visible before installation/reload may flash. Changing sources, lazy loading, and responsive pictures are re-analyzed, but there is no universal zero-flash guarantee.

Images which cannot be read (including hotlink/cookie protected sources, redirects, local network URLs, unsupported formats or oversized media) stay covered by default. You can disable that in settings, but those images will be visible. Disabled protection and website exceptions leave media visible. Disabling the extension or removing it also reveals originals.

Blur can preserve outlines. Choose **solid cover** for stronger concealment. Heads are left visible only where models locate a face. Arms, body and background immediately beside a head may be over-covered or missed at mask boundaries.

First analysis loads local models and may be slow on CPU. Up to six analyses run per page and inference is serialized inside one offscreen document; image queues have limits, so large feeds take time. Images over 12 MB are rejected. Detector input is scaled to at most 384 pixels. Protection is drawn as page overlays; no image is re-encoded.

## Privacy and permissions
See PRIVACY.md. Broad HTTP/HTTPS host permissions are needed to discover media and fetch cross-origin images. No account, analytics, telemetry, identity database or external AI API is used.

## Build from source
In the project: `pnpm --filter @workspace/gaze-guard run extension:build`.
The script downloads pinned model assets for the package, bundles JavaScript locally, validates model shards, and generates the ZIP in the companion site's download folder. No model downloads are required at extension runtime.

Models use TensorFlow.js through Human rather than ONNX: this allows a small standalone appearance classifier without running age, emotion or identity models. Runtime uses WebGL with CPU fallback. The model loading / inference document is outside the visited page; expensive inference does not run in the website's main thread.

## Credits
- Human 3.3.6: Vladimir Mandic, MIT; https://github.com/vladmandic/human
- Human model conversions: MIT repository license and original model licenses; https://github.com/vladmandic/human-models
- BlazeFace and MoveNet: Google / TensorFlow / MediaPipe, Apache-2.0
- Appearance classifier: Octavio Arriaga, MIT; https://github.com/oarriaga/face_classification
- TensorFlow.js: Google, Apache-2.0

License texts are included in the `licenses` folder. Model scores are not calibrated guarantees.
