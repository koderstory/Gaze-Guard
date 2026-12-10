import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampRegion, subtractHead, protectionRegions, drawnImageBox, objectPosition, shouldScanImage, backgroundFit, firstBackgroundUrl } from '../src/shared/geometry.ts';
import { shouldDiscoverBackground } from '../src/shared/backgrounds.ts';
import { DEFAULT_SETTINGS, marginForConfidence, normalizeSettings, normalizeHostname, isExcluded } from '../src/shared/settings.ts';

const includes = (r: { x:number;y:number;width:number;height:number }, x:number,y:number) =>
  x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height;

test('preserves only the selected person’s head and covers the body and raised arm region', () => {
  const regions = subtractHead({ x:0,y:0,width:100,height:200 }, { x:35,y:0,width:30,height:40 });
  assert.ok(!regions.some(r => includes(r, 50, 20)));
  assert.ok(regions.some(r => includes(r, 50, 90)));
  assert.ok(regions.some(r => includes(r, 10, 20)));
});
test('a head opening cannot erase another selected body', () => {
  const regions = protectionRegions([
    { body:{x:0,y:0,width:100,height:200},head:{x:40,y:0,width:30,height:40},femaleScore:.9 },
    { body:{x:40,y:20,width:100,height:200},head:{x:80,y:0,width:30,height:30},femaleScore:.8 },
  ], .65, 300, 300);
  assert.ok(regions.some(r => includes(r, 50, 25)));
});
test('uncertain people and confidently male appearance remain visible', () => {
  for (const femaleScore of [null, .55, .1]) {
    assert.deepEqual(protectionRegions([{body:{x:0,y:0,width:50,height:100},head:null,femaleScore}], .65, 100,100), []);
  }
});
test('covers a selected person fully if no head is available', () => {
  assert.equal(protectionRegions([{body:{x:0,y:0,width:50,height:100},head:null,femaleScore:.9}], .65, 100,100).length, 1);
});
test('clamps masks to source bounds without negative dimensions', () => {
  assert.deepEqual(clampRegion({x:-10,y:-10,width:30,height:40},100,100), {x:0,y:0,width:20,height:30});
  assert.equal(clampRegion({x:120,y:0,width:5,height:50},100,100).width, 0);
});
test('settings import validates types and bounds', () => {
  const result = normalizeSettings({confidence:10,blurStrength:NaN,enabled:'false',style:'script',excludedSites:['https://EXAMPLE.com/path','example.com','bad host']});
  assert.equal(result.confidence,.95); assert.equal(result.blurStrength,32);
  assert.equal(result.enabled,true); assert.equal(result.style,'blur');
  assert.deepEqual(result.excludedSites,['example.com']);
});
test('exceptions include subdomains but not lookalike domains', () => {
  const settings = normalizeSettings({excludedSites:['example.com']});
  assert.ok(isExcluded('www.example.com',settings));
  assert.ok(!isExcluded('notexample.com',settings));
  assert.ok(!isExcluded('example.com.attacker.test',settings));
  assert.equal(normalizeHostname('https://user:password@example.com'),null);
});
test('the confidence setting scales onto the tuned detector margin', () => {
  // Default confidence must reproduce the calibrated floor, or re-tuning the slider silently resets recall.
  assert.equal(marginForConfidence(DEFAULT_SETTINGS.confidence, .15), .15);
  assert.ok(marginForConfidence(.9, .15) > .15);
  assert.ok(marginForConfidence(.5, .15) < .15);
});
test('a clipped cover image is placed against the element box, not the natural size', () => {
  // 16:9 source in a 4:3 box: covering it overflows horizontally and centres the overflow.
  const box = drawnImageBox({ width: 300, height: 225 }, { width: 1600, height: 900 }, 'cover', '50% 50%');
  assert.equal(box.width, 225 * (1600 / 900));
  assert.equal(box.height, 225);
  assert.ok(box.left < 0);
  assert.equal(box.top, 0);
});
test('contain letterboxes instead of overflowing', () => {
  const box = drawnImageBox({ width: 300, height: 300 }, { width: 1600, height: 900 }, 'contain', 'center');
  assert.equal(box.width, 300);
  assert.equal(box.height, 300 / (1600 / 900));
  assert.equal(box.left, 0);
  assert.ok(box.top > 0);
});
test('object-position moves along the free space and falls back to centre', () => {
  assert.deepEqual(objectPosition('0% 100%'), [0, 1]);
  assert.deepEqual(objectPosition('left top'), [0, 0]);
  assert.deepEqual(objectPosition('100%'), [1, .5]);
  assert.deepEqual(objectPosition('25% 75%'), [.25, .75]);
  assert.deepEqual(objectPosition(''), [.5, .5]);
  assert.deepEqual(objectPosition('garbage'), [.5, .5]);
});
// A mask that lands off the body would leave it visible, so the mapping must match where the image is drawn.
test('a body region maps inside the drawn image area', () => {
  const box = drawnImageBox({ width: 300, height: 169 }, { width: 1280, height: 720 }, 'cover', '50% 50%');
  const region = { x: .25, y: .5, width: .5, height: .5 };
  const left = box.left + region.x * box.width;
  const top = box.top + region.y * box.height;
  assert.ok(left + region.width * box.width > 0 && left < 300);
  assert.ok(top + region.height * box.height > 0 && top < 169);
});

test('a 64 px thumbnail is scanned although it is smaller than the old 72 px floor', () => {
  assert.equal(shouldScanImage({ renderedWidth: 64, renderedHeight: 64, naturalWidth: 200, naturalHeight: 200 }), true);
  assert.equal(shouldScanImage({ renderedWidth: 160, renderedHeight: 90, naturalWidth: 1280, naturalHeight: 720 }), true);
});

test('icon-size UI images still pass instantly', () => {
  assert.equal(shouldScanImage({ renderedWidth: 32, renderedHeight: 32, naturalWidth: 64, naturalHeight: 64 }), false);
  assert.equal(shouldScanImage({ renderedWidth: 48, renderedHeight: 48, naturalWidth: 96, naturalHeight: 96 }), false);
  assert.equal(shouldScanImage({ renderedWidth: 1, renderedHeight: 1, naturalWidth: 1, naturalHeight: 1 }), false);
  assert.equal(shouldScanImage({ renderedWidth: 0, renderedHeight: 0 }), false);
});

test('a thumbnail whose natural image is tiny is skipped even when stretched', () => {
  assert.equal(shouldScanImage({ renderedWidth: 64, renderedHeight: 64, naturalWidth: 40, naturalHeight: 40 }), false);
  assert.equal(shouldScanImage({ renderedWidth: 64, renderedHeight: 64 }), true);
});

test('CSS background sizes map onto the drawn-box shapes', () => {
  assert.equal(backgroundFit('cover'), 'cover');
  assert.equal(backgroundFit('contain'), 'contain');
  assert.equal(backgroundFit('auto'), 'fill');
  assert.equal(backgroundFit('100% 100%'), 'fill');
});

test('the topmost background image layer is the one scanned', () => {
  assert.equal(firstBackgroundUrl('url("https://x.test/a.png")'), 'https://x.test/a.png');
  assert.equal(firstBackgroundUrl('url(https://x.test/a.png), url(https://x.test/b.png)'), 'https://x.test/a.png');
  assert.equal(firstBackgroundUrl('linear-gradient(#000, #111), url(https://x.test/a.png)'), 'https://x.test/a.png');
});

test('a data-url background survives layer splitting, and no image is no source', () => {
  assert.equal(firstBackgroundUrl('url("data:image/png;base64,AAAA")'), 'data:image/png;base64,AAAA');
  assert.equal(firstBackgroundUrl('linear-gradient(#000, #111)'), null);
  assert.equal(firstBackgroundUrl('none'), null);
  assert.equal(firstBackgroundUrl(''), null);
});

test('a class-painted thumbnail is discovered while decorative or container backgrounds are not', () => {
  const photo = 'url("https://x.test/card.jpg")';
  assert.equal(shouldDiscoverBackground({ width: 240, height: 160 }, photo, 0), true);
  assert.equal(shouldDiscoverBackground({ width: 240, height: 160 }, 'linear-gradient(#000, #111)', 0), false);
  assert.equal(shouldDiscoverBackground({ width: 240, height: 160 }, 'none', 0), false);
  assert.equal(shouldDiscoverBackground({ width: 24, height: 24 }, photo, 0), false);
  assert.equal(shouldDiscoverBackground({ width: 900, height: 400 }, photo, 6), false);
});
