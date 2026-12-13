import type { Config } from '@vladmandic/human';

export function fastModelConfig(modelBase: string, wasmBase: string, backend: 'wasm' | 'webgl' | 'cpu'): Partial<Config> {
  return {
    backend,
    modelBasePath: modelBase,
    wasmPath: wasmBase,
    wasmPlatformFetch: false,
    cacheModels: false,
    cacheSensitivity: 0,
    debug: false,
    async: false,
    warmup: 'none',
    filter: { enabled: false, return: false },
    face: {
      enabled: true,
      detector: {
        modelPath: 'blazeface.json',
        maxDetected: 12,
        minConfidence: 0.6,
        minSize: 16,
        rotation: false,
        return: false,
        skipFrames: 0,
        skipTime: 0,
      },
      mesh: { enabled: false },
      iris: { enabled: false },
      attention: { enabled: false },
      // faceres (MIT, bundled with Human) gives far better in-the-wild gender estimates than the old 64px grayscale model.
      description: { enabled: true, modelPath: 'faceres.json', minConfidence: 0, skipFrames: 0, skipTime: 0 },
      emotion: { enabled: false },
      antispoof: { enabled: false },
      liveness: { enabled: false },
      gear: { enabled: false },
    },
    // Off by default, but the path is kept so the second stage's { body: { enabled: true } } override does not
    // fall back to the unbundled movenet-lightning model.
    body: { enabled: false, modelPath: 'movenet-multipose.json', maxDetected: 6, minConfidence: 0.3 },
    hand: { enabled: false },
    object: { enabled: false },
    gesture: { enabled: false },
    segmentation: { enabled: false },
  };
}
