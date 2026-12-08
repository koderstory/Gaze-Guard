---
name: Extension ZIP delivery in chat
description: Deliver rebuilt extension ZIP builds via direct download link in chat
---

Whenever the Chrome extension is rebuilt, share the direct download link to `downloads/gaze-guard-extension.zip` on the dev preview URL right in chat (rather than attaching the `.zip` with `presentAsset`, which does not support `.zip` downloads in Replit's asset card UI).

**Why:** The user asked to get updated extension builds directly in chat, and testing confirmed that `.zip` files presented as chat asset cards cannot be downloaded by the user.

**How to apply:** After rebuilding the extension, include the direct download URL (`https://${REPLIT_DEV_DOMAIN}/downloads/gaze-guard-extension.zip`) in the chat reply.
