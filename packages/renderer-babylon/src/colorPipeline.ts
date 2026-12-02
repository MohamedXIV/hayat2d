/**
 * Canonical color and alpha conversion helpers for the Babylon.js WebGL2 adapter.
 * Implements docs/ENGINE_CONTRACT.md v0.1:
 * - Source RGBA: straight (unassociated) 8-bit sRGB
 * - Working/texture space: linear sRGB premultiplied by linear coverage alpha
 * - Display/export: single sRGB encode at presentation; linear unpremultiply for straight PNG export
 */

export function srgbChannelToLinear(c: number): number {
  const clamped = Math.min(1, Math.max(0, c));
  return clamped <= 0.04045
    ? clamped / 12.92
    : Math.pow((clamped + 0.055) / 1.055, 2.4);
}

export function linearChannelToSrgb(c: number): number {
  const clamped = Math.min(1, Math.max(0, c));
  return clamped <= 0.0031308
    ? clamped * 12.92
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

export function linearToSrgbU8(c: number): number {
  return Math.min(255, Math.max(0, Math.round(linearChannelToSrgb(c) * 255)));
}

/**
 * Converts straight 8-bit sRGB RGBA source pixels to linear premultiplied Float32 RGBA.
 * Alpha is treated strictly as linear coverage (never gamma-encoded).
 */
export function convertStraightSrgbToLinearPremulFloat32(
  straightSrgbRgba: Uint8Array
): Float32Array {
  const out = new Float32Array(straightSrgbRgba.length);
  for (let i = 0; i < straightSrgbRgba.length; i += 4) {
    const a = straightSrgbRgba[i + 3] / 255;
    out[i] = srgbChannelToLinear(straightSrgbRgba[i] / 255) * a;
    out[i + 1] = srgbChannelToLinear(straightSrgbRgba[i + 1] / 255) * a;
    out[i + 2] = srgbChannelToLinear(straightSrgbRgba[i + 2] / 255) * a;
    out[i + 3] = a;
  }
  return out;
}

/**
 * Converts an IEEE-754 float32 scalar to IEEE-754 binary16 (half float) bits for RGBA16F uploads.
 */
export function float32ToHalfBits(val: number): number {
  const floatView = new Float32Array(1);
  const intView = new Uint32Array(floatView.buffer);
  floatView[0] = val;
  const x = intView[0];

  const sign = (x >> 16) & 0x8000;
  let mantissa = x & 0x007fffff;
  let exp = (x >> 23) & 0xff;

  if (exp === 0xff) {
    return sign | 0x7c00 | (mantissa ? 0x0200 : 0);
  }
  exp = exp - 127 + 15;
  if (exp >= 0x1f) {
    return sign | 0x7c00;
  }
  if (exp <= 0) {
    if (exp < -10) return sign;
    mantissa = (mantissa | 0x00800000) >> (1 - exp);
    return sign | ((mantissa + 0x00001000) >> 13);
  }
  return sign | (exp << 10) | ((mantissa + 0x00001000) >> 13);
}

export function convertStraightSrgbToLinearPremulHalfFloat(
  straightSrgbRgba: Uint8Array
): Uint16Array {
  const floats = convertStraightSrgbToLinearPremulFloat32(straightSrgbRgba);
  const half = new Uint16Array(floats.length);
  for (let i = 0; i < floats.length; i++) {
    half[i] = float32ToHalfBits(floats[i]);
  }
  return half;
}

/**
 * Unpremultiplies linear premultiplied RGBA into straight 8-bit sRGB RGBA for PNG export.
 * Zero-alpha pixels output [0, 0, 0, 0] per ENGINE_CONTRACT.md v0.1.
 */
export function unpremultiplyLinearToStraightSrgbU8(
  premul: [number, number, number, number]
): [number, number, number, number] {
  const a = Math.min(1, Math.max(0, premul[3]));
  if (a <= 1e-6) {
    return [0, 0, 0, 0];
  }
  return [
    linearToSrgbU8(premul[0] / a),
    linearToSrgbU8(premul[1] / a),
    linearToSrgbU8(premul[2] / a),
    Math.min(255, Math.max(0, Math.round(a * 255))),
  ];
}

/**
 * Converts a WebGL bottom-up linear premultiplied framebuffer buffer (Float32 or Uint8)
 * into a canonical top-left straight-alpha 8-bit sRGB `Uint8ClampedArray` suitable for
 * Canvas2D `ImageData` and halo-free transparent PNG / sprite sheet export.
 */
export function convertLinearPremulBufferToTopLeftStraightSrgb(
  bottomUpSrc: Float32Array | Uint8Array,
  width: number,
  height: number,
  isFloat: boolean
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const inv255 = 1 / 255;
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 4;
    const dstRow = y * width * 4;
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * 4;
      const d = dstRow + x * 4;
      const r = isFloat ? bottomUpSrc[s] : bottomUpSrc[s] * inv255;
      const g = isFloat ? bottomUpSrc[s + 1] : bottomUpSrc[s + 1] * inv255;
      const b = isFloat ? bottomUpSrc[s + 2] : bottomUpSrc[s + 2] * inv255;
      const a = isFloat ? bottomUpSrc[s + 3] : bottomUpSrc[s + 3] * inv255;
      const [sr, sg, sb, sa] = unpremultiplyLinearToStraightSrgbU8([r, g, b, a]);
      out[d] = sr;
      out[d + 1] = sg;
      out[d + 2] = sb;
      out[d + 3] = sa;
    }
  }
  return out;
}

export type LinearBlendMode = 'normal' | 'multiply' | 'screen' | 'additive';

export interface GlBlendFactors {
  srcRgb: number;
  dstRgb: number;
  srcAlpha: number;
  dstAlpha: number;
}

// Standard WebGL2 enum constants (matching WebGL2RenderingContext)
const GL_ONE = 0x0001;
const GL_ONE_MINUS_SRC_ALPHA = 0x0303;
const GL_DST_COLOR = 0x0306;
const GL_ONE_MINUS_DST_COLOR = 0x0307;

/**
 * Returns exact WebGL2 `blendFuncSeparate` factors for linear premultiplied compositing.
 * Transparent source texels (`src = [0, 0, 0, 0]`) leave the destination buffer completely
 * untouched under every blend mode (avoiding dark bounding-box artifacts under Multiply).
 */
export function getLinearPremulBlendFactors(mode: LinearBlendMode): GlBlendFactors {
  switch (mode) {
    case 'multiply':
      return {
        srcRgb: GL_DST_COLOR,
        dstRgb: GL_ONE_MINUS_SRC_ALPHA,
        srcAlpha: GL_ONE,
        dstAlpha: GL_ONE_MINUS_SRC_ALPHA,
      };
    case 'screen':
      return {
        srcRgb: GL_ONE_MINUS_DST_COLOR,
        dstRgb: GL_ONE,
        srcAlpha: GL_ONE,
        dstAlpha: GL_ONE_MINUS_SRC_ALPHA,
      };
    case 'additive':
      return {
        srcRgb: GL_ONE,
        dstRgb: GL_ONE,
        srcAlpha: GL_ONE,
        dstAlpha: GL_ONE_MINUS_SRC_ALPHA,
      };
    case 'normal':
    default:
      return {
        srcRgb: GL_ONE,
        dstRgb: GL_ONE_MINUS_SRC_ALPHA,
        srcAlpha: GL_ONE,
        dstAlpha: GL_ONE_MINUS_SRC_ALPHA,
      };
  }
}

/**
 * Pure reference evaluator matching `getLinearPremulBlendFactors` in linear premultiplied space.
 */
export function blendLinearPremul(
  mode: LinearBlendMode,
  srcPremul: [number, number, number, number],
  dstPremul: [number, number, number, number]
): [number, number, number, number] {
  const [sr, sg, sb, sa] = srcPremul;
  const [dr, dg, db, da] = dstPremul;
  const invSa = 1 - sa;
  const outA = Math.min(1, Math.max(0, sa + da * invSa));

  switch (mode) {
    case 'multiply':
      return [
        sr * dr + dr * invSa,
        sg * dg + dg * invSa,
        sb * db + db * invSa,
        outA,
      ];
    case 'screen':
      return [
        sr * (1 - dr) + dr,
        sg * (1 - dg) + dg,
        sb * (1 - db) + db,
        outA,
      ];
    case 'additive':
      return [sr + dr, sg + dg, sb + db, outA];
    case 'normal':
    default:
      return [
        sr + dr * invSa,
        sg + dg * invSa,
        sb + db * invSa,
        outA,
      ];
  }
}

