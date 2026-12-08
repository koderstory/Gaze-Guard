import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampRegion, subtractHead, protectionRegions } from '../src/shared/geometry.ts';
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
