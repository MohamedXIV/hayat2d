import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blendLinearPremul,
  convertLinearPremulBufferToTopLeftStraightSrgb,
  convertStraightSrgbToLinearPremulFloat32,
  float32ToHalfBits,
  getLinearPremulBlendFactors,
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

test('bottom-up linear premultiplied buffer flips vertically and unpremultiplies cleanly for PNG export', () => {
  // 2x2 image: bottom row (GL y=0) has opaque green + transparent; top row (GL y=1) has 50% red + opaque blue
  const glBuf = new Float32Array([
    // GL row 0 (bottom of image)
    0.0, 1.0, 0.0, 1.0,
    0.0, 0.0, 0.0, 0.0,
    // GL row 1 (top of image)
    0.5, 0.0, 0.0, 0.5,
    0.0, 0.0, 1.0, 1.0,
  ]);
  const topLeft = convertLinearPremulBufferToTopLeftStraightSrgb(glBuf, 2, 2, true);
  // Top row (y=0) must be 50% straight red (255, 0, 0, 128) and opaque blue (0, 0, 255, 255)
  assert.deepEqual(Array.from(topLeft.slice(0, 4)), [255, 0, 0, 128]);
  assert.deepEqual(Array.from(topLeft.slice(4, 8)), [0, 0, 255, 255]);
  // Bottom row (y=1) must be opaque green (0, 255, 0, 255) and clean transparent (0, 0, 0, 0)
  assert.deepEqual(Array.from(topLeft.slice(8, 12)), [0, 255, 0, 255]);
  assert.deepEqual(Array.from(topLeft.slice(12, 16)), [0, 0, 0, 0]);
});

test('Slice 09 linear premultiplied blend modes match exact optical math and leave transparent borders untouched', () => {
  const dst: [number, number, number, number] = [0.5, 0.5, 0.5, 1.0];

  // Multiply red (1, 0, 0, 1) over linear 0.5 gray -> linear (0.5, 0, 0) -> sRGB (188, 0, 0)
  const mult = blendLinearPremul('multiply', [1.0, 0.0, 0.0, 1.0], dst);
  assert.deepEqual(unpremultiplyLinearToStraightSrgbU8(mult), [188, 0, 0, 255]);

  // Screen (0, 0.5, 0.5, 1) over linear 0.5 gray -> linear (0.5, 0.75, 0.75) -> sRGB (188, 225, 225)
  const scr = blendLinearPremul('screen', [0.0, 0.5, 0.5, 1.0], dst);
  assert.deepEqual(unpremultiplyLinearToStraightSrgbU8(scr), [188, 225, 225, 255]);

  // Additive (0.5, 0.5, 0, 1) over linear 0.5 gray -> linear (1.0, 1.0, 0.5) -> sRGB (255, 255, 188)
  const add = blendLinearPremul('additive', [0.5, 0.5, 0.0, 1.0], dst);
  assert.deepEqual(unpremultiplyLinearToStraightSrgbU8(add), [255, 255, 188, 255]);

  // Transparent source pixel [0, 0, 0, 0] MUST leave destination untouched under ALL modes!
  for (const mode of ['normal', 'multiply', 'screen', 'additive'] as const) {
    const untouched = blendLinearPremul(mode, [0, 0, 0, 0], dst);
    assert.deepEqual(untouched, dst, `transparent pixel under ${mode} must not alter destination`);
    const factors = getLinearPremulBlendFactors(mode);
    assert.equal(factors.dstAlpha, 0x0303); // GL_ONE_MINUS_SRC_ALPHA
  }
});
