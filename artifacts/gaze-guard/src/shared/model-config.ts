import type { Config } from '@vladmandic/human';

/** Only localization is enabled in Human. Appearance runs separately: no age or identity model. */
export function modelConfig(base: string, backend: 'webgl' | 'cpu' = 'webgl'): Partial<Config> {
  return {
    backend, modelBasePath: base,
    cacheModels: false, cacheSensitivity: 0, debug: false, async: false, warmup: 'none',
    filter: { enabled: false, return: false },
    face: {
      enabled: true,
      detector: { modelPath: 'blazeface.json', maxDetected: 20, minConfidence: .45, minSize: 16, rotation: false, return: false, skipFrames: 0, skipTime: 0 },
      mesh: { enabled: false }, iris: { enabled: false }, attention: { enabled: false },
      description: { enabled: false }, emotion: { enabled: false },
      antispoof: { enabled: false }, liveness: { enabled: false }, gear: { enabled: false },
    },
    body: { enabled: true, modelPath: 'movenet-multipose.json', maxDetected: 6, minConfidence: .25, skipFrames: 0, skipTime: 0 },
    hand: { enabled: false }, object: { enabled: false },
    gesture: { enabled: false }, segmentation: { enabled: false },
  };
}
