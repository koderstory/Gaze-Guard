# Gaze Guard privacy notice

The extension runs image analysis on the user's own device. There is no cloud AI endpoint, analytics service, account, advertising tracker, face-recognition database or browsing-history collection.

**Network requests:** To analyze a website's image, Gaze Guard may fetch its original image URL from that website or image CDN using Chrome host permissions. Fetches omit credentials and the referrer and reject redirects. Such requests still disclose the network information inherent in any image request, such as an IP address, to that original server. Packaged models and runtime code are loaded locally, without a runtime CDN.

**Local storage:** Configuration and website exceptions are persisted through Chrome extension storage. Chrome sync storage is used when the profile has it, so the same settings follow the user to another signed-in profile; local storage is the fallback when sync is unavailable. Website exceptions necessarily contain the hostnames the user enters. The companion website stores its independent settings in that website's localStorage. Neither keeps image bytes, appearance results, face crops or browsing logs in persistent storage.

**Temporary memory:** Decoded images, model tensors, derived protection images, and a bounded cache of analysis results exist temporarily in memory to protect current page media. Temporary face crops are disposed after classification. There is no identity matching and no age inference. In-memory caches are released as pages close or settings change; model parameters remain in memory while the analysis document is open.

**Scope:** Female appearance estimates are fallible and do not establish anyone's gender identity. Uncertain people are left visible under this release's selected policy. See the README and settings for coverage limits.

**Permissions:** `storage` saves settings; `offscreen` runs local image decoding/inference; HTTP/HTTPS host access enables media discovery and cross-origin image reads. No camera, microphone, browsing-history API, screen capture or clipboard access is requested.

Exporting settings creates a JSON file on the user's device. Importing it is a user-initiated action. Uninstall the extension to remove its local settings, or restore defaults in the companion and import them.
