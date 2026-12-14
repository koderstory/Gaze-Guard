/**
 * Every 2D canvas in the offscreen document exists to feed the detectors, and Human / TensorFlow.js read
 * them back with getImageData on each frame from canvases they create themselves. Chrome flags those
 * readbacks unless the context was created with willReadFrequently, which cannot be changed afterwards.
 *
 * This document never shows a canvas on screen, so CPU-backed readback is the correct default here.
 * Callers that pass explicit options keep them.
 */
const nativeGetContext = HTMLCanvasElement.prototype.getContext;

HTMLCanvasElement.prototype.getContext = function (
  this: HTMLCanvasElement, contextId: string, options?: unknown,
) {
  if (contextId === '2d') {
    return (nativeGetContext as (this: HTMLCanvasElement, id: string, settings?: unknown) => unknown)
      .call(this, contextId, { willReadFrequently: true, ...(options as object | undefined) });
  }
  return (nativeGetContext as (this: HTMLCanvasElement, id: string, settings?: unknown) => unknown)
    .call(this, contextId, options);
} as typeof HTMLCanvasElement.prototype.getContext;
