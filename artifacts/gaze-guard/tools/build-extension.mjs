import { build } from 'esbuild';
import { zipSync, strToU8, zlibSync } from 'fflate';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, cp, readdir, access, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'extension-build');
const models = path.resolve(root, '../../generated-artifacts/gaze-guard/models');
const wasmDir = path.resolve(root, '../../generated-artifacts/gaze-guard/wasm');
const human = path.join(root, 'node_modules/@vladmandic/human');
const revision = 'bc66dc53bac03c96d35a7e6daaf717e72f3985f5';
const base = `https://raw.githubusercontent.com/vladmandic/human-models/${revision}`;
const wasmBase = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-backend-wasm@4.22.0/dist';
await mkdir(models, { recursive: true });
// The 64px grayscale classifier is retired (faceres replaced it); drop it from the cache so no build ships it.
await Promise.all(['gender.json', 'gender.bin'].map(file => rm(path.join(models, file), { force: true })));
await mkdir(wasmDir, { recursive: true });
await mkdir(output, { recursive: true });

async function download(url, destination) {
  try { await access(destination); return; } catch { /* Rebuild the generated asset. */ }
  const response = await fetch(url, { signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw new Error(`Asset download failed: ${url} (${response.status})`);
  await writeFile(destination, Buffer.from(await response.arrayBuffer()));
}
await Promise.all(['blazeface.json', 'blazeface.bin', 'faceres.json', 'faceres.bin'].map(file => cp(path.join(human, 'models', file), path.join(models, file))));
await Promise.all(['movenet-multipose.json', 'movenet-multipose.bin']
  .map(file => download(`${base}/models/${file}`, path.join(models, file))));
// YuNet: 230 KB face detector with far better small-face recall than the blazeface bundled with Human.
await download('https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx',
  path.join(models, 'yunet.onnx'));
await Promise.all(['tfjs-backend-wasm.wasm', 'tfjs-backend-wasm-simd.wasm', 'tfjs-backend-wasm-threaded-simd.wasm']
  .map(file => download(`${wasmBase}/${file}`, path.join(wasmDir, file))));
// Validate local graph files and every referenced shard before packaging.
for (const name of ['blazeface', 'faceres', 'movenet-multipose']) {
  const graph = JSON.parse(await readFile(path.join(models, `${name}.json`), 'utf8'));
  if (graph.format !== 'graph-model') throw new Error(`Invalid model: ${name}`);
  for (const group of graph.weightsManifest) for (const file of group.paths) await access(path.join(models, file));
}
await mkdir(path.join(output, 'licenses'), { recursive: true });
await cp(path.join(human, 'LICENSE'), path.join(output, 'licenses/Human-MIT.txt'));
await download(`${base}/LICENSE`, path.join(output, 'licenses/Human-Models-MIT.txt'));
await download('https://raw.githubusercontent.com/oarriaga/face_classification/master/LICENSE',
  path.join(output, 'licenses/Appearance-Model-MIT.txt'));
await download('https://raw.githubusercontent.com/tensorflow/tfjs-models/master/LICENSE',
  path.join(output, 'licenses/TensorFlow-Models-Apache-2.0.txt'));

await download('https://raw.githubusercontent.com/opencv/opencv_zoo/main/LICENSE',
  path.join(output, 'licenses/OpenCV-Zoo-MIT.txt'));
await download('https://raw.githubusercontent.com/microsoft/onnxruntime/main/LICENSE',
  path.join(output, 'licenses/ONNXRuntime-MIT.txt'));

await build({
  entryPoints: {
    content: path.join(root, 'extension/content.ts'),
    background: path.join(root, 'extension/background.ts'),
    offscreen: path.join(root, 'extension/offscreen.ts'),
    popup: path.join(root, 'extension/popup.ts'),
  },
  outdir: output, bundle: true, format: 'iife', platform: 'browser', target: 'chrome116',
  minify: true, sourcemap: false, legalComments: 'eof',
  define: { 'process.env.NODE_ENV': '"production"' },
});
for (const file of ['manifest.json', 'content.css', 'offscreen.html', 'popup.html', 'popup.css'])
  await cp(path.join(root, 'extension', file), path.join(output, file));
await cp(path.join(root, 'EXTENSION-README.md'), path.join(output, 'README.md'));
await cp(path.join(root, 'PRIVACY.md'), path.join(output, 'PRIVACY.md'));
await cp(models, path.join(output, 'models'), { recursive: true });
// onnxruntime-web ships its own wasm and glue, so it is copied as a plain script instead of being bundled.
const ortDist = path.join(root, 'node_modules/onnxruntime-web/dist');
await mkdir(path.join(output, 'ort'), { recursive: true });
await cp(path.join(ortDist, 'ort.min.js'), path.join(output, 'ort/ort.min.js'));
for (const file of ['ort-wasm-simd.wasm', 'ort-wasm.wasm'])
  await cp(path.join(ortDist, file), path.join(output, 'ort', file));
await cp(wasmDir, path.join(output, 'wasm'), { recursive: true });

// Reproducible PNG icons without a system imaging dependency.
function crc32(bytes) {
  let c = -1;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ -1) >>> 0;
}
function chunk(type, bytes) {
  const name = Buffer.from(type), length = Buffer.alloc(4), crc = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length); crc.writeUInt32BE(crc32(Buffer.concat([name, bytes])));
  return Buffer.concat([length, name, bytes, crc]);
}
await mkdir(path.join(output, 'icons'), { recursive: true });
for (const size of [16, 48, 128]) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const px = x / size, py = y / size;
    const shield = py > .15 && py < .82 && Math.abs(px - .5) < (py < .58 ? .28 : .28 * (.86 - py) / .28);
    const line = shield && py > .43 && py < .49 && px > .33 && px < .67;
    const color = line ? [34, 49, 57] : shield ? [227, 183, 94] : [29, 43, 54];
    const i = y * (1 + size * 4) + 1 + x * 4;
    raw.set([...color, 255], i);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  await writeFile(path.join(output, `icons/${size}.png`), Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', ihdr),
    chunk('IDAT', Buffer.from(zlibSync(raw))), chunk('IEND', Buffer.alloc(0)),
  ]));
}
const entries = {};
async function collect(folder, prefix = '') {
  for (const item of await readdir(folder, { withFileTypes: true })) {
    const key = `${prefix}${item.name}`;
    if (item.isDirectory()) await collect(path.join(folder, item.name), `${key}/`);
    else entries[key] = new Uint8Array(await readFile(path.join(folder, item.name)));
  }
}
await collect(output);
const hashes = Object.fromEntries(Object.entries(entries).map(([key, data]) => [key, createHash('sha256').update(data).digest('hex')]));
entries['checksums.json'] = strToU8(JSON.stringify(hashes, null, 2));
const zip = zipSync(entries, { level: 6 });
const downloads = path.join(root, 'public/downloads');
await mkdir(downloads, { recursive: true });
// The versioned name is the build of record; the stable name is what the companion site links to.
const { version } = JSON.parse(await readFile(path.join(root, 'extension/manifest.json'), 'utf8'));
await writeFile(path.join(downloads, `gaze-guard-${version}.zip`), zip);
await writeFile(path.join(downloads, 'gaze-guard-extension.zip'), zip);
await cp(models, path.join(root, 'public/models'), { recursive: true });
console.log(`Built Gaze Guard ${version}: ${(zip.byteLength / 1048576).toFixed(1)} MB, ${Object.keys(entries).length} packaged files.`);
console.log(`Zip sha256: ${createHash('sha256').update(zip).digest('hex')}`);
console.log(`Wrote public/downloads/gaze-guard-${version}.zip and gaze-guard-extension.zip`);
