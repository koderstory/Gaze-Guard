# Gaze Guard

A Chrome extension and companion image lab for private, on-device body blurring.

## Run & Operate

- In Replit, start the managed `artifacts/gaze-guard: web` workflow to run the companion website. It builds the extension package before starting Vite; the API server and database are not required.
- `pnpm dev` — default root-level launch command for the Gaze Guard companion website; uses `PORT` and `BASE_PATH` when supplied, otherwise port `5173` and `/`.
- `pnpm --filter @workspace/gaze-guard run dev` — companion website (use its managed workflow)
- `pnpm --filter @workspace/gaze-guard run extension:build` — build Chrome-loadable folder and ZIP
- `pnpm --filter @workspace/gaze-guard test` — geometry and settings tests
- `pnpm --filter @workspace/gaze-guard test:models` — CPU model smoke test, with companion workflow running
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- The extension/companion does not use a backend, database or external AI API.

## Stack

- pnpm workspaces, Node.js 20, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/gaze-guard/extension/`: MV3 extension, content scanning, popup, offscreen inference.
- `artifacts/gaze-guard/src/shared/`: settings, model configuration, detector and masking geometry.
- `artifacts/gaze-guard/src/pages/`: companion interface and actual local image lab.
- `artifacts/gaze-guard/tools/`: reproducible extension packaging and model smoke test.
- `artifacts/gaze-guard/EXTENSION-README.md` and `PRIVACY.md`: installation, limits and privacy.

## Architecture decisions

- The website is not an installed extension and must never claim to protect other tabs. Settings are transferred explicitly by JSON export/import.
- TensorFlow.js through Human was chosen instead of the proposed ONNX stack to combine compatible face/body models with a standalone appearance classifier, without age or identity models.
- Temporary pre-scan covering and error blocking are distinct from uncertainty: uncertainty follows the user's narrower filtering rule.
- Rectangular masks are an early-release compromise, not precise body segmentation. Never claim perfect coverage or publish accuracy figures without evaluation.

## Product

Installable unpacked Chrome extension, settings and exceptions, a local upload-based detector lab, and download/install help. Not published on the Chrome Web Store.

## User preferences

See `.agents/memory/protection-scope.md` for the user's approved filtering and release scope.

## Gotchas

- Runtime, model shards and license files must remain bundled in the extension; no runtime CDN.
- Generated downloads, model copies and build output are ignored by Git. `predev` and `build` reconstruct them.
- The model smoke test uses a non-explicit generated illustration; it is not an accuracy benchmark or an installed-Chrome test.
- Vite app configs default `PORT` to `5173` and `BASE_PATH` to `/` when unset; override them in environments that supply their own values.

## Pointers

- [GAPS.md](GAPS.md) tracks missing features against the approved protection scenario; tick an item only when its "Done when" check passes.
- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
