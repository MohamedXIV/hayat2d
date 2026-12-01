export interface DecodedRgbaImage {
  width: number;
  height: number;
  straightSrgbRgba: Uint8Array;
}

const MAX_UPLOAD_DIMENSION = 2048;

/**
 * Decodes an uploaded browser image File (PNG/WebP) into straight-alpha 8-bit sRGB RGBA bytes
 * suitable for `HayatEngine.replaceTextureCommand`. Caps huge images cleanly to stay responsive.
 */
export async function decodeImageFileToStraightRgba(file: File): Promise<DecodedRgbaImage> {
  const bitmap = await createImageBitmap(file);
  try {
    let targetWidth = bitmap.width;
    let targetHeight = bitmap.height;
    if (targetWidth <= 0 || targetHeight <= 0) {
      throw new Error('Image has zero dimensions.');
    }
    if (targetWidth > MAX_UPLOAD_DIMENSION || targetHeight > MAX_UPLOAD_DIMENSION) {
      const scale = MAX_UPLOAD_DIMENSION / Math.max(targetWidth, targetHeight);
      targetWidth = Math.max(1, Math.round(targetWidth * scale));
      targetHeight = Math.max(1, Math.round(targetHeight * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('2D canvas context unavailable for image decoding.');
    }
    ctx.clearRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
    return {
      width: targetWidth,
      height: targetHeight,
      straightSrgbRgba: new Uint8Array(imgData.data.buffer.slice(0)),
    };
  } finally {
    bitmap.close();
  }
}
