import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertStraightSrgbToLinearPremulFloat32,
  float32ToHalfBits,
  linearToSrgbU8,
  srgbChannelToLinear,
  unpremultiplyLinearToStraightSrgbU8,
} from './colorPipeline';

test('sRGB <-> linear conversion matches IEC 61966-2-1 midpoint (~188 for 0.5 linear)', () => {
  assert.equal(linearToSrgbU8(0.5), 188);
  assert.ok(Math.abs(srgbChannelToLinear(188 / 255) - 0.5) < 0.005);
});

test('straight sRGB to linear premultiplied float32 eliminates hidden RGB on zero-alpha texels', () => {
  // Opaque red next to fully transparent blue (0, 0, 255, 0)
  const src = new Uint8Array([255, 0, 0, 255, 0, 0, 255, 0]);
  const premul = convertStraightSrgbToLinearPremulFloat32(src);

  assert.deepEqual(Array.from(premul.slice(0, 4)), [1, 0, 0, 1]);
  assert.deepEqual(Array.from(premul.slice(4, 8)), [0, 0, 0, 0]);
});

test('transparent target unpremultiply yields straight sRGB (255, 0, 0, 128) for (0.5, 0, 0, 0.5)', () => {
  assert.deepEqual(unpremultiplyLinearToStraightSrgbU8([0.5, 0, 0, 0.5]), [255, 0, 0, 128]);
  assert.deepEqual(unpremultiplyLinearToStraightSrgbU8([0, 0, 0, 0]), [0, 0, 0, 0]);
});

test('IEEE-754 binary16 helper encodes 0.0, 0.5, and 1.0 accurately', () => {
  assert.equal(float32ToHalfBits(0.0), 0x0000);
  assert.equal(float32ToHalfBits(0.5), 0x3800);
  assert.equal(float32ToHalfBits(1.0), 0x3c00);
});
