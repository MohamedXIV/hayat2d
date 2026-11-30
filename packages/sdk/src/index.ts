import initWasmModule, { HayatWasmEngine } from '../wasm/hayat_wasm.js';
import artifactMeta from '../wasm/artifact-meta.json';
import {
  HayatSdkError,
  type CoordinateConventions,
  type DrawItemSnapshot,
  type DrawListSnapshot,
  type FixtureName,
  type TextureSnapshot,
  type Transform2DInput,
  type WasmArtifactMeta,
} from './types';

export * from './types';

export const WASM_ARTIFACT_META: WasmArtifactMeta = artifactMeta;

export const GEOMETRY_TOLERANCE = 1e-5;

interface RawDrawItemMeta {
  node_id: number;
  node_name: string;
  mesh_id: number;
  texture_id: number;
  draw_order: number;
  vertex_count: number;
  index_count: number;
  linear_tint: [number, number, number];
  opacity: number;
  rest_signed_area: number;
  evaluated_signed_area: number;
}

interface RawTextureMeta {
  texture_id: number;
  width: number;
  height: number;
  byte_length: number;
}

let wasmInitPromise: Promise<void> | null = null;

/**
 * Initializes the compiled `hayat_wasm_bg.wasm` binary once per runtime.
 * - In browsers, pass a URL string (defaults to `/wasm/hayat_wasm_bg.wasm`) or `BufferSource`.
 * - In Node.js, pass a `Uint8Array`/`Buffer` (or omit to auto-load `packages/sdk/wasm/hayat_wasm_bg.wasm`).
 */
export async function initHayatWasm(
  wasmSource?: BufferSource | URL | string
): Promise<void> {
  if (!wasmInitPromise) {
    wasmInitPromise = (async () => {
      try {
        if (wasmSource !== undefined) {
          await initWasmModule({ module_or_path: wasmSource });
          return;
        }
        // Browser default: fetch served public WASM artifact
        if (typeof window !== 'undefined' && typeof fetch === 'function') {
          await initWasmModule({ module_or_path: '/wasm/hayat_wasm_bg.wasm' });
          return;
        }
        // Node.js default: read compiled WASM bytes directly from disk
        const fsModuleName = 'node:' + 'fs/promises';
        const { readFile } = (await import(/* webpackIgnore: true */ fsModuleName)) as {
          readFile: (path: URL) => Promise<Uint8Array>;
        };
        const wasmUrl = new URL('../wasm/hayat_wasm_bg.wasm', import.meta.url);
        const bytes = await readFile(wasmUrl);
        await initWasmModule({ module_or_path: bytes });
      } catch (err) {
        wasmInitPromise = null;
        throw new HayatSdkError(
          'WASM_INIT_FAILED',
          `Failed to initialize Hayat2D WASM module: ${String(err)}`,
          { cause: err }
        );
      }
    })();
  }
  return wasmInitPromise;
}

function normalizeCoreError(err: unknown): HayatSdkError {
  if (err instanceof HayatSdkError) return err;
  const message = err instanceof Error ? err.message : String(err);
  return new HayatSdkError('CORE_VALIDATION_ERROR', message, { cause: err });
}

/**
 * TypeScript host wrapper around a live Rust/WASM `HayatWasmEngine` instance.
 * Performs zero mathematical evaluation in JS: all geometry, transforms, winding,
 * and draw-list ordering come directly from `crates/hayat-core` compiled to WASM.
 */
export class HayatEngine {
  private handle: HayatWasmEngine | null;
  private disposed = false;

  private constructor(handle: HayatWasmEngine) {
    this.handle = handle;
  }

  static async createFixture(
    fixture: FixtureName,
    wasmSource?: BufferSource | URL | string
  ): Promise<HayatEngine> {
    await initHayatWasm(wasmSource);
    try {
      const handle = new HayatWasmEngine(fixture);
      return new HayatEngine(handle);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.handle) {
      this.handle.free();
      this.handle = null;
    }
  }

  private requireHandle(): HayatWasmEngine {
    if (this.disposed || !this.handle) {
      throw new HayatSdkError(
        'DISPOSED',
        'HayatEngine instance has been disposed and cannot be used.'
      );
    }
    return this.handle;
  }

  setNodeTransform(nodeId: number, transform: Transform2DInput): void {
    const handle = this.requireHandle();
    try {
      handle.set_node_transform(
        nodeId,
        transform.translation[0],
        transform.translation[1],
        transform.rotation,
        transform.scale[0],
        transform.scale[1]
      );
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  setNodeOpacity(nodeId: number, opacity: number): void {
    const handle = this.requireHandle();
    try {
      handle.set_node_opacity(nodeId, opacity);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  validateMesh(
    meshId: number,
    positions: Float32Array,
    uvs: Float32Array,
    indices: Uint32Array
  ): number {
    const handle = this.requireHandle();
    try {
      return handle.validate_mesh(meshId, positions, uvs, indices);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /**
   * Returns an immutable DrawList snapshot with freshly copied typed arrays.
   * Safe to retain across future WASM allocations or engine disposal.
   */
  getDrawList(): DrawListSnapshot {
    const handle = this.requireHandle();
    try {
      const conventions = JSON.parse(handle.conventions_json()) as CoordinateConventions;
      const count = handle.draw_item_count();
      const items: DrawItemSnapshot[] = [];

      for (let i = 0; i < count; i++) {
        const meta = JSON.parse(handle.draw_item_meta_json(i)) as RawDrawItemMeta;
        items.push({
          nodeId: meta.node_id,
          nodeName: meta.node_name,
          meshId: meta.mesh_id,
          textureId: meta.texture_id,
          drawOrder: meta.draw_order,
          vertexCount: meta.vertex_count,
          indexCount: meta.index_count,
          positions: handle.copy_draw_item_positions(i),
          uvs: handle.copy_draw_item_uvs(i),
          indices: handle.copy_draw_item_indices(i),
          worldMatrix: handle.copy_draw_item_world_matrix(i),
          linearTint: meta.linear_tint,
          opacity: meta.opacity,
          restSignedArea: meta.rest_signed_area,
          evaluatedSignedArea: meta.evaluated_signed_area,
        });
      }

      return { conventions, items };
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /**
   * Copies a texture's straight-alpha 8-bit sRGB RGBA source pixels across the WASM boundary.
   */
  getTexture(textureId: number): TextureSnapshot {
    const handle = this.requireHandle();
    try {
      const meta = JSON.parse(handle.texture_meta_json(textureId)) as RawTextureMeta;
      const straightSrgbRgba = handle.copy_texture_rgba(textureId);
      return {
        textureId: meta.texture_id,
        width: meta.width,
        height: meta.height,
        straightSrgbRgba,
      };
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }
}
