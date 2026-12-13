# Gaze Guard

Gaze Guard is a Chrome extension and companion image lab for private, on-device body blurring. The repository is a pnpm workspace with a web app, API server, shared libraries, and a component preview sandbox.

## Run on Replit

The default Replit run command starts the companion website:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

The managed Gaze Guard workflow is preferred in Replit because it supplies the artifact's port and base path automatically. To build the Chrome extension package, run:

```sh
pnpm --filter @workspace/gaze-guard run extension:build
```

## Workspace commands

- `pnpm run typecheck` — typecheck shared libraries and workspace apps
- `pnpm run build` — typecheck and build workspace packages
- `pnpm --filter @workspace/gaze-guard test` — run the Gaze Guard tests

See [replit.md](replit.md) for architecture notes and additional run commands. See [artifacts/gaze-guard/EXTENSION-README.md](artifacts/gaze-guard/EXTENSION-README.md) for extension installation instructions.
