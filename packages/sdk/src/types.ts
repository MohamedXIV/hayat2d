export type FixtureName =
  | 'asymmetric-quad'
  | 'mirrored-quad'
  | 'alpha-red-over-blue'
  | 'linear-white-over-black'
  | 'half-alpha-red-transparent'
  | 'transparent-edge';

export interface CoordinateConventions {
  version: string;
  coordinate_space: string;
  handedness: string;
  rest_winding: string;
  uv_origin: string;
  matrix_layout: string;
  working_color_space: string;
}

export interface Transform2DInput {
  translation: [number, number];
  /** Positive counterclockwise rotation in radians. */
  rotation: number;
  scale: [number, number];
}

/**
 * Renderer-neutral draw item snapshot copied across the WASM boundary.
 * All typed arrays (`positions`, `uvs`, `indices`, `worldMatrix`) are freshly owned
 * JS copies rather than live linear-memory views, so WASM memory growth cannot invalidate them.
 */
export interface DrawItemSnapshot {
  nodeId: number;
  nodeName: string;
  meshId: number;
  textureId: number;
  drawOrder: number;
  vertexCount: number;
  indexCount: number;
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  worldMatrix: Float32Array;
  linearTint: [number, number, number];
  opacity: number;
  restSignedArea: number;
  evaluatedSignedArea: number;
}

export interface DrawListSnapshot {
  conventions: CoordinateConventions;
  items: DrawItemSnapshot[];
}

export interface TextureSnapshot {
  textureId: number;
  width: number;
  height: number;
  /** Straight (unassociated) 8-bit sRGB RGBA source pixels copied from WASM. */
  straightSrgbRgba: Uint8Array;
}

export interface WasmArtifactMeta {
  crate: string;
  target: string;
  profile: string;
  rustc: string;
  wasmBindgen: string;
  wasmFile: string;
  sizeBytes: number;
  sha256: string;
}

export type HayatSdkErrorCode =
  | 'WASM_INIT_FAILED'
  | 'DISPOSED'
  | 'CORE_VALIDATION_ERROR'
  | 'INVALID_ARGUMENT';

export class HayatSdkError extends Error {
  readonly code: HayatSdkErrorCode;

  constructor(code: HayatSdkErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'HayatSdkError';
    this.code = code;
  }
}
