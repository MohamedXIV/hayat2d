import initWasmModule, { HayatWasmEngine, sample_psd_bytes } from '../wasm/hayat_wasm.js';
import artifactMeta from '../wasm/artifact-meta.json';
import {
  COMMAND_SCHEMA_VERSION,
  HayatCommandError,
  HayatSdkError,
  type BlendMode,
  type CommandActor,
  type CommandApplyResult,
  type CommandEnvelope,
  type CommandErrorCode,
  type CommandHistoryEntry,
  type CommandRejection,
  type CoordinateConventions,
  type DrawItemSnapshot,
  type DrawListSnapshot,
  type ExpressionBlendMode,
  type ExpressionNodeOpacityEntry,
  type ExpressionParam1DEntry,
  type ExpressionParam2DEntry,
  type ExpressionSnapshot,
  type FixtureName,
  type HistoryStateSnapshot,
  type LiveTrackingFrame,
  type MaskMode,
  type Parameter2DSnapshot,
  type ParameterSnapshot,
  type PhysicsDriverSource,
  type PhysicsRigSnapshot,
  type PsdImportReport,
  type RuntimeExportStats,
  type SceneInspectionSnapshot,
  type SceneNodeSummary,
  type TextureSnapshot,
  type TimelineKeyframe,
  type TimelineSnapshot,
  type TimelineTarget,
  type TimelineTrackSnapshot,
  type TrackingBindingSnapshot,
  type TrackingChannel,
  type TrackingTarget,
  type Transform2DInput,
  type WarpDeformerSnapshot,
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
  blend_mode: BlendMode;
  mask_mode: MaskMode;
  mask_threshold: number;
  mask_source_ids: number[];
}

interface RawTextureMeta {
  texture_id: number;
  width: number;
  height: number;
  byte_length: number;
}

interface RawParameterSnapshot {
  param_id: number;
  name: string;
  node_id: number;
  min: number;
  max: number;
  default_value: number;
  effective_value: number;
  is_preview_active: boolean;
  document_revision: number;
  keyform_values: number[];
  matched_keyform_index: number | null;
}

interface RawParameter2DSnapshot {
  param_id: number;
  name: string;
  x_name: string;
  y_name: string;
  min_x: number;
  max_x: number;
  min_y: number;
  max_y: number;
  default_x: number;
  default_y: number;
  effective_x: number;
  effective_y: number;
  is_preview_active: boolean;
  document_revision: number;
  x_knots: number[];
  y_knots: number[];
  bound_node_ids: number[];
}

interface RawPhysicsRigSnapshot {
  rig_id: number;
  name: string;
  driver: PhysicsDriverSource;
  target_param_id: number;
  target_param_name: string;
  stiffness: number;
  damping: number;
  input_gain: number;
  velocity_gain: number;
  max_output: number;
  enabled: boolean;
  current_output: number;
  current_velocity: number;
  driver_value: number;
  is_settled: boolean;
}

interface RawAnimationClipSummary {
  clip_id: number;
  name: string;
  duration: number;
  fps: number;
  looping: boolean;
  track_count: number;
  is_active: boolean;
}

interface RawTimelineTrackSnapshot {
  id: string;
  label: string;
  target: TimelineTarget;
  min: number;
  max: number;
  current_value: number;
  keyframes: TimelineKeyframe[];
  curve_samples?: [number, number][];
}

interface RawTimelineSnapshot {
  clip_id: number;
  name: string;
  duration: number;
  fps: number;
  looping: boolean;
  current_time: number;
  timeline_active: boolean;
  physics_enabled: boolean;
  is_physics_settled: boolean;
  tracks: RawTimelineTrackSnapshot[];
  clips?: RawAnimationClipSummary[];
  blend_progress?: number;
  blending_from_clip_id?: number | null;
}

interface RawWarpParam1DBindingSummary {
  param_id: number;
  param_name: string;
  key_values: number[];
  effective_value: number;
  matched_keyform_index: number | null;
  active_delta_norm: number;
}

interface RawWarpParam2DBindingSummary {
  param_id: number;
  param_name: string;
  x_knots: number[];
  y_knots: number[];
  effective_x: number;
  effective_y: number;
  nearest_knot_x: number;
  nearest_knot_y: number;
  on_exact_knot: boolean;
  active_delta_norm: number;
}

interface RawWarpDeformerSnapshot {
  deformer_id: number;
  name: string;
  parent_node_id: number | null;
  target_node_ids: number[];
  cols: number;
  rows: number;
  bounds: [number, number, number, number];
  enabled: boolean;
  rest_points_world: [number, number][];
  evaluated_points_world: [number, number][];
  base_offsets: [number, number][];
  param_1d_bindings?: RawWarpParam1DBindingSummary[];
  param_2d_bindings?: RawWarpParam2DBindingSummary[];
}

interface RawExpressionSnapshot {
  expression_id: number;
  name: string;
  fade_in_sec: number;
  fade_out_sec: number;
  current_weight: number;
  target_weight: number;
  is_active: boolean;
  param_1d_entries?: ExpressionParam1DEntry[];
  param_2d_entries?: ExpressionParam2DEntry[];
  node_opacity_entries?: ExpressionNodeOpacityEntry[];
}

interface RawTrackingBindingSnapshot {
  binding_id: number;
  name: string;
  enabled: boolean;
  channel: TrackingChannel;
  target: TrackingTarget;
  input_min: number;
  input_max: number;
  output_min: number;
  output_max: number;
  attack_sec: number;
  release_sec: number;
  curve: number;
  blend_mode: ExpressionBlendMode;
  raw_input: number;
  target_output: number;
  smoothed_output: number;
}

interface RawSceneNodeSummary {
  node_id: number;
  name: string;
  parent_id: number | null;
  mesh_id: number;
  texture_id: number;
  texture_width: number;
  texture_height: number;
  draw_order: number;
  transform: Transform2DInput;
  world_translation: [number, number];
  opacity: number;
  visible: boolean;
  effective_visible: boolean;
  vertex_count: number;
  triangle_count: number;
  blend_mode: BlendMode;
  mask_mode: MaskMode;
  mask_threshold: number;
  mask_source_ids: number[];
}

interface RawCommandHistoryEntry {
  entry_id: number;
  command_id: string;
  actor: CommandActor;
  kind: string;
  summary: string;
  revision_before: number;
  revision_after: number;
}

interface RawHistoryStateSnapshot {
  project_id: string;
  document_revision: number;
  max_undo_depth: number;
  undo_count: number;
  redo_count: number;
  can_undo: boolean;
  can_redo: boolean;
  undo_stack: RawCommandHistoryEntry[];
  redo_stack: RawCommandHistoryEntry[];
}

interface RawCommandApplyResult {
  command_id: string;
  project_id: string;
  revision_before: number;
  revision_after: number;
  deduplicated: boolean;
  kind: string;
  summary: string;
  actor: CommandActor;
  history: RawHistoryStateSnapshot;
  parameters: RawParameterSnapshot[];
}

interface RawCommandRejection {
  code: CommandErrorCode;
  message: string;
  expected_revision: number | null;
  actual_revision: number | null;
}

type RawWasmCommandResponse =
  | { status: 'ok'; result: RawCommandApplyResult }
  | { status: 'rejected'; rejection: RawCommandRejection };

function mapParameterSnapshot(raw: RawParameterSnapshot): ParameterSnapshot {
  return {
    paramId: raw.param_id,
    name: raw.name,
    nodeId: raw.node_id,
    min: raw.min,
    max: raw.max,
    defaultValue: raw.default_value,
    effectiveValue: raw.effective_value,
    isPreviewActive: raw.is_preview_active,
    documentRevision: raw.document_revision,
    keyformValues: raw.keyform_values,
    matchedKeyformIndex: raw.matched_keyform_index,
  };
}

function mapParameter2DSnapshot(raw: RawParameter2DSnapshot): Parameter2DSnapshot {
  return {
    paramId: raw.param_id,
    name: raw.name,
    xName: raw.x_name,
    yName: raw.y_name,
    minX: raw.min_x,
    maxX: raw.max_x,
    minY: raw.min_y,
    maxY: raw.max_y,
    defaultX: raw.default_x,
    defaultY: raw.default_y,
    effectiveX: raw.effective_x,
    effectiveY: raw.effective_y,
    isPreviewActive: raw.is_preview_active,
    documentRevision: raw.document_revision,
    xKnots: raw.x_knots,
    yKnots: raw.y_knots,
    boundNodeIds: raw.bound_node_ids,
  };
}

function mapPhysicsRigSnapshot(raw: RawPhysicsRigSnapshot): PhysicsRigSnapshot {
  return {
    rigId: raw.rig_id,
    name: raw.name,
    driver: raw.driver,
    targetParamId: raw.target_param_id,
    targetParamName: raw.target_param_name,
    stiffness: raw.stiffness,
    damping: raw.damping,
    inputGain: raw.input_gain,
    velocityGain: raw.velocity_gain,
    maxOutput: raw.max_output,
    enabled: raw.enabled,
    currentOutput: raw.current_output,
    currentVelocity: raw.current_velocity,
    driverValue: raw.driver_value,
    isSettled: raw.is_settled,
  };
}

function mapTimelineTrackSnapshot(raw: RawTimelineTrackSnapshot): TimelineTrackSnapshot {
  return {
    id: raw.id,
    label: raw.label,
    target: raw.target,
    min: raw.min,
    max: raw.max,
    currentValue: raw.current_value,
    keyframes: raw.keyframes,
    curveSamples: raw.curve_samples ?? [],
  };
}

function mapTimelineSnapshot(raw: RawTimelineSnapshot): TimelineSnapshot {
  return {
    clipId: raw.clip_id,
    name: raw.name,
    duration: raw.duration,
    fps: raw.fps,
    looping: raw.looping,
    currentTime: raw.current_time,
    timelineActive: raw.timeline_active,
    physicsEnabled: raw.physics_enabled,
    isPhysicsSettled: raw.is_physics_settled,
    tracks: raw.tracks.map(mapTimelineTrackSnapshot),
    clips: (raw.clips ?? []).map((c) => ({
      clipId: c.clip_id,
      name: c.name,
      duration: c.duration,
      fps: c.fps,
      looping: c.looping,
      trackCount: c.track_count,
      isActive: c.is_active,
    })),
    blendProgress: raw.blend_progress ?? 1,
    blendingFromClipId: raw.blending_from_clip_id ?? null,
  };
}

function mapWarpDeformerSnapshot(raw: RawWarpDeformerSnapshot): WarpDeformerSnapshot {
  return {
    deformerId: raw.deformer_id,
    name: raw.name,
    parentNodeId: raw.parent_node_id,
    targetNodeIds: raw.target_node_ids,
    cols: raw.cols,
    rows: raw.rows,
    bounds: raw.bounds,
    enabled: raw.enabled,
    restPointsWorld: raw.rest_points_world,
    evaluatedPointsWorld: raw.evaluated_points_world,
    baseOffsets: raw.base_offsets,
    param1DBindings: (raw.param_1d_bindings ?? []).map((b) => ({
      paramId: b.param_id,
      paramName: b.param_name,
      keyValues: b.key_values,
      effectiveValue: b.effective_value,
      matchedKeyformIndex: b.matched_keyform_index,
      activeDeltaNorm: b.active_delta_norm,
    })),
    param2DBindings: (raw.param_2d_bindings ?? []).map((b) => ({
      paramId: b.param_id,
      paramName: b.param_name,
      xKnots: b.x_knots,
      yKnots: b.y_knots,
      effectiveX: b.effective_x,
      effectiveY: b.effective_y,
      nearestKnotX: b.nearest_knot_x,
      nearestKnotY: b.nearest_knot_y,
      onExactKnot: b.on_exact_knot,
      activeDeltaNorm: b.active_delta_norm,
    })),
  };
}

function mapExpressionSnapshot(raw: RawExpressionSnapshot): ExpressionSnapshot {
  return {
    expressionId: raw.expression_id,
    name: raw.name,
    fadeInSec: raw.fade_in_sec,
    fadeOutSec: raw.fade_out_sec,
    currentWeight: raw.current_weight,
    targetWeight: raw.target_weight,
    isActive: raw.is_active,
    param1DEntries: raw.param_1d_entries ?? [],
    param2DEntries: raw.param_2d_entries ?? [],
    nodeOpacityEntries: raw.node_opacity_entries ?? [],
  };
}

function mapTrackingBindingSnapshot(raw: RawTrackingBindingSnapshot): TrackingBindingSnapshot {
  return {
    bindingId: raw.binding_id,
    name: raw.name,
    enabled: raw.enabled,
    channel: raw.channel,
    target: raw.target,
    inputMin: raw.input_min,
    inputMax: raw.input_max,
    outputMin: raw.output_min,
    outputMax: raw.output_max,
    attackSec: raw.attack_sec,
    releaseSec: raw.release_sec,
    curve: raw.curve,
    blendMode: raw.blend_mode ?? 'add',
    rawInput: raw.raw_input,
    targetOutput: raw.target_output,
    smoothedOutput: raw.smoothed_output,
  };
}

function mapSceneNodeSummary(raw: RawSceneNodeSummary): SceneNodeSummary {
  return {
    nodeId: raw.node_id,
    name: raw.name,
    parentId: raw.parent_id,
    meshId: raw.mesh_id,
    textureId: raw.texture_id,
    textureWidth: raw.texture_width,
    textureHeight: raw.texture_height,
    drawOrder: raw.draw_order,
    transform: raw.transform,
    worldTranslation: raw.world_translation,
    opacity: raw.opacity,
    visible: raw.visible,
    effectiveVisible: raw.effective_visible,
    vertexCount: raw.vertex_count,
    triangleCount: raw.triangle_count,
    blendMode: raw.blend_mode ?? 'normal',
    maskMode: raw.mask_mode ?? 'none',
    maskThreshold: raw.mask_threshold ?? 0.5,
    maskSourceIds: raw.mask_source_ids ?? [],
  };
}

function mapHistoryEntry(raw: RawCommandHistoryEntry): CommandHistoryEntry {
  return {
    entryId: raw.entry_id,
    commandId: raw.command_id,
    actor: raw.actor,
    kind: raw.kind,
    summary: raw.summary,
    revisionBefore: raw.revision_before,
    revisionAfter: raw.revision_after,
  };
}

function mapHistorySnapshot(raw: RawHistoryStateSnapshot): HistoryStateSnapshot {
  return {
    projectId: raw.project_id,
    documentRevision: raw.document_revision,
    maxUndoDepth: raw.max_undo_depth,
    undoCount: raw.undo_count,
    redoCount: raw.redo_count,
    canUndo: raw.can_undo,
    canRedo: raw.can_redo,
    undoStack: raw.undo_stack.map(mapHistoryEntry),
    redoStack: raw.redo_stack.map(mapHistoryEntry),
  };
}

function mapCommandResult(raw: RawCommandApplyResult): CommandApplyResult {
  return {
    commandId: raw.command_id,
    projectId: raw.project_id,
    revisionBefore: raw.revision_before,
    revisionAfter: raw.revision_after,
    deduplicated: raw.deduplicated,
    kind: raw.kind,
    summary: raw.summary,
    actor: raw.actor,
    history: mapHistorySnapshot(raw.history),
    parameters: raw.parameters.map(mapParameterSnapshot),
  };
}

function mapCommandRejection(raw: RawCommandRejection): CommandRejection {
  return {
    code: raw.code,
    message: raw.message,
    expectedRevision: raw.expected_revision,
    actualRevision: raw.actual_revision,
  };
}

let commandSequence = 0;

export function createCommandId(prefix = 'cmd'): string {
  commandSequence += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${commandSequence}`;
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
 * draw-list ordering, and canonical command/undo semantics come directly from `crates/hayat-core`.
 */
export class HayatEngine {
  private handle: HayatWasmEngine | null;
  private readonly fixtureName: FixtureName;
  private disposed = false;

  private constructor(handle: HayatWasmEngine, fixtureName: FixtureName) {
    this.handle = handle;
    this.fixtureName = fixtureName;
  }

  static async createFixture(
    fixture: FixtureName,
    wasmSource?: BufferSource | URL | string
  ): Promise<HayatEngine> {
    await initHayatWasm(wasmSource);
    try {
      const handle = new HayatWasmEngine(fixture);
      return new HayatEngine(handle, fixture);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /**
   * Loads and validates a native versioned `.hayat` JSON project document into Rust/WASM.
   * Rejects malformed JSON, unsupported versions, cycles, and invalid geometry cleanly.
   */
  static async fromDocumentJson(
    projectJson: string,
    wasmSource?: BufferSource | URL | string
  ): Promise<HayatEngine> {
    await initHayatWasm(wasmSource);
    try {
      const handle = HayatWasmEngine.from_document_json(projectJson);
      return new HayatEngine(handle, 'loaded-project');
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /**
   * Loads and validates a minimal `HAYAT2D_RUNTIME` v1 JSON bundle into a playable WASM engine.
   */
  static async fromRuntimeBundleJson(
    bundleJson: string,
    wasmSource?: BufferSource | URL | string
  ): Promise<HayatEngine> {
    await initHayatWasm(wasmSource);
    try {
      const handle = HayatWasmEngine.from_runtime_bundle_json(bundleJson);
      return new HayatEngine(handle, 'loaded-project');
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /**
   * Imports a binary Adobe Photoshop PSD v1 (`8BPS`) file into a Hayat2D document,
   * auto-meshing every opaque layer and returning an explicit compatibility loss report.
   */
  static async fromPsdBytes(
    psdBytes: Uint8Array,
    projectName = 'imported.psd',
    autoMeshDensity = 6,
    wasmSource?: BufferSource | URL | string
  ): Promise<{ engine: HayatEngine; report: PsdImportReport }> {
    await initHayatWasm(wasmSource);
    try {
      const handle = HayatWasmEngine.from_psd_bytes(psdBytes, projectName, autoMeshDensity);
      const engine = new HayatEngine(handle, 'loaded-project');
      const report = engine.getLastImportReport();
      if (!report) {
        engine.dispose();
        throw new HayatSdkError('CORE_VALIDATION_ERROR', 'PSD import did not emit an import report.');
      }
      return { engine, report };
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /**
   * Generates a real, spec-compliant PackBits RLE-compressed binary PSD v1 (`8BPS`) fixture
   * directly from Rust/WASM for demos and end-to-end compatibility testing.
   */
  static async buildSamplePsdBytes(
    wasmSource?: BufferSource | URL | string
  ): Promise<Uint8Array> {
    await initHayatWasm(wasmSource);
    return new Uint8Array(sample_psd_bytes());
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

  getProjectId(): string {
    return this.requireHandle().project_id();
  }

  getFixtureName(): FixtureName {
    return this.fixtureName;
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

  /** Applies a transient runtime opacity preview in [0, 1] without bumping documentRevision. */
  setNodeOpacityPreview(nodeId: number, opacity: number): void {
    const handle = this.requireHandle();
    try {
      handle.set_node_opacity_preview(nodeId, opacity);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Clears a transient opacity preview, reverting evaluation to persisted node opacity. */
  clearNodeOpacityPreview(nodeId: number): void {
    const handle = this.requireHandle();
    try {
      handle.clear_node_opacity_preview(nodeId);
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

  /** Returns the persisted document revision (never incremented by transient previews). */
  getDocumentRevision(): number {
    const handle = this.requireHandle();
    return handle.document_revision();
  }

  /** Returns immutable snapshots of all 1D parameters evaluated by Rust core. */
  getParameters(): ParameterSnapshot[] {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(handle.parameters_json()) as RawParameterSnapshot[];
      return raw.map(mapParameterSnapshot);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Returns immutable snapshots of all 2D bilinear parameters evaluated by Rust core. */
  getParameters2D(): Parameter2DSnapshot[] {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(handle.parameters_2d_json()) as RawParameter2DSnapshot[];
      return raw.map(mapParameter2DSnapshot);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Returns immutable snapshots of all deterministic spring physics rigs in Rust core. */
  getPhysicsRigs(): PhysicsRigSnapshot[] {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(handle.physics_rigs_json()) as RawPhysicsRigSnapshot[];
      return raw.map(mapPhysicsRigSnapshot);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Returns the active keyframe animation timeline snapshot, or null if none exists. */
  getTimeline(): TimelineSnapshot | null {
    const handle = this.requireHandle();
    try {
      const rawJson = handle.timeline_json();
      if (!rawJson) return null;
      return mapTimelineSnapshot(JSON.parse(rawJson) as RawTimelineSnapshot);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Returns immutable evaluated snapshots of all hierarchical Warp Deformer cages in Rust core. */
  getWarpDeformers(): WarpDeformerSnapshot[] {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(handle.warp_deformers_json()) as RawWarpDeformerSnapshot[];
      return raw.map(mapWarpDeformerSnapshot);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Returns immutable snapshots of all authored Expressions / Blend Shapes and their live weights. */
  getExpressions(): ExpressionSnapshot[] {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(handle.expressions_json()) as RawExpressionSnapshot[];
      return raw.map(mapExpressionSnapshot);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Sets a transient runtime target weight [0, 1] for an expression (instant or smoothstep fade). */
  setExpressionWeight(
    expressionId: number,
    weight: number,
    instant = false
  ): ExpressionSnapshot {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(
        handle.set_expression_weight(expressionId, weight, instant)
      ) as RawExpressionSnapshot;
      return mapExpressionSnapshot(raw);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Toggles an expression on/off (optionally fading out other expressions when exclusive=true). */
  triggerExpression(
    expressionId: number,
    exclusive = true,
    instant = false
  ): ExpressionSnapshot[] {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(
        handle.trigger_expression(expressionId, exclusive, instant)
      ) as RawExpressionSnapshot[];
      return raw.map(mapExpressionSnapshot);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Clears all active expressions back to weight 0 (smooth fade or instant). */
  clearExpressions(instant = false): void {
    const handle = this.requireHandle();
    try {
      handle.clear_expressions(instant);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** True when all runtime expression fades have finished transitioning to their targets. */
  areExpressionsSettled(): boolean {
    return this.requireHandle().are_expressions_settled();
  }

  /** Returns immutable snapshots of all authored live tracking / audio lip-sync bindings. */
  getTrackingBindings(): TrackingBindingSnapshot[] {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(handle.tracking_bindings_json()) as RawTrackingBindingSnapshot[];
      return raw.map(mapTrackingBindingSnapshot);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** True when live tracking / audio lip-sync input is currently active. */
  isLiveTrackingEnabled(): boolean {
    return this.requireHandle().is_live_tracking_enabled();
  }

  /** Enables or disables transient live tracking / audio lip-sync without bumping documentRevision. */
  setLiveTrackingEnabled(enabled: boolean): void {
    const handle = this.requireHandle();
    try {
      handle.set_live_tracking_enabled(enabled);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /**
   * Pushes a normalized live audio / face tracking frame into Rust core and re-evaluates geometry.
   * Rust owns 100% of noise gating, gamma curve shaping, attack/release smoothing, and parameter composition.
   */
  pushLiveTrackingFrame(frame: LiveTrackingFrame): void {
    const handle = this.requireHandle();
    try {
      handle.push_live_tracking_frame_json(JSON.stringify(frame));
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Immediately clears all live tracking inputs and smoothed envelopes back to 0. */
  clearLiveTracking(): void {
    const handle = this.requireHandle();
    try {
      handle.clear_live_tracking();
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** True when all live tracking attack/release envelopes have settled. */
  isTrackingSettled(): boolean {
    return this.requireHandle().is_tracking_settled();
  }

  /** True when all enabled spring physics rigs and expression fades are settled at equilibrium (safe to auto-sleep rAF). */
  isPhysicsSettled(): boolean {
    return this.requireHandle().is_physics_settled();
  }

  /** Enables or disables transient spring physics evaluation globally without bumping document_revision. */
  setPhysicsEnabled(enabled: boolean): void {
    const handle = this.requireHandle();
    try {
      handle.set_physics_enabled(enabled);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Advances transient timeline playback (optional) and spring physics deterministically in Rust/WASM. */
  stepSimulation(dtSeconds: number, advanceTimeline = false): void {
    const handle = this.requireHandle();
    try {
      handle.step_simulation(dtSeconds, advanceTimeline);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Scrubs the active animation clip transiently to `timeSeconds` without bumping document_revision. */
  scrubTimeline(timeSeconds: number): TimelineSnapshot {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(handle.scrub_timeline(timeSeconds)) as RawTimelineSnapshot;
      return mapTimelineSnapshot(raw);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Switches the active runtime animation clip with optional smoothstep crossfade (seconds). */
  setActiveClip(clipId: number, crossfadeSec = 0): TimelineSnapshot {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(handle.set_active_clip(clipId, crossfadeSec)) as RawTimelineSnapshot;
      return mapTimelineSnapshot(raw);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Stops transient timeline override, resets spring states, and re-evaluates the DrawList. */
  clearTimelinePlayback(): void {
    const handle = this.requireHandle();
    try {
      handle.clear_timeline_playback();
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Resets transient spring physics state to equilibrium without mutating persisted defaults. */
  resetPhysics(): void {
    const handle = this.requireHandle();
    try {
      handle.reset_physics();
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Applies a transient spring physics rig config preview without bumping documentRevision. */
  setPhysicsRigPreview(config: {
    rigId: number;
    enabled: boolean;
    stiffness: number;
    damping: number;
    inputGain: number;
    velocityGain: number;
  }): PhysicsRigSnapshot {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(
        handle.set_physics_rig_preview(
          config.rigId,
          config.enabled,
          config.stiffness,
          config.damping,
          config.inputGain,
          config.velocityGain
        )
      ) as RawPhysicsRigSnapshot;
      return mapPhysicsRigSnapshot(raw);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Clears a transient spring physics rig config preview, restoring persisted config. */
  clearPhysicsRigPreview(rigId: number): void {
    const handle = this.requireHandle();
    try {
      handle.clear_physics_rig_preview(rigId);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Returns read-only scene node metadata for Parts Hierarchy and MCP inspection. */
  getSceneNodes(): SceneNodeSummary[] {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(handle.scene_nodes_json()) as RawSceneNodeSummary[];
      return raw.map(mapSceneNodeSummary);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Returns the current bounded Undo/Redo history snapshot from Rust core. */
  getHistory(): HistoryStateSnapshot {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(handle.history_json()) as RawHistoryStateSnapshot;
      return mapHistorySnapshot(raw);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Returns a complete inspection snapshot suitable for Studio sync and MCP inspect_scene. */
  inspectScene(): SceneInspectionSnapshot {
    return {
      projectId: this.getProjectId(),
      fixtureName: this.fixtureName,
      documentRevision: this.getDocumentRevision(),
      nodes: this.getSceneNodes(),
      parameters: this.getParameters(),
      parameters2D: this.getParameters2D(),
      physicsRigs: this.getPhysicsRigs(),
      timeline: this.getTimeline(),
      warpDeformers: this.getWarpDeformers(),
      expressions: this.getExpressions(),
      trackingBindings: this.getTrackingBindings(),
      history: this.getHistory(),
    };
  }

  /**
   * Executes a canonical versioned CommandEnvelope through Rust core's single shared path.
   * Throws `HayatCommandError` with a structured `rejection` on any validation, conflict, or
   * empty-history failure while leaving document state strictly unchanged.
   */
  applyCommand(envelope: CommandEnvelope): CommandApplyResult {
    const handle = this.requireHandle();
    let response: RawWasmCommandResponse;
    try {
      const normalizedPayload =
        envelope.payload.type === 'set_node_transform'
          ? {
              ...envelope.payload,
              transform: {
                ...envelope.payload.transform,
                pivot: envelope.payload.transform.pivot ?? [0, 0],
              },
            }
          : envelope.payload;
      const rawJson = handle.apply_command_json(
        JSON.stringify({
          ...envelope,
          version: envelope.version ?? COMMAND_SCHEMA_VERSION,
          payload: normalizedPayload,
        })
      );
      response = JSON.parse(rawJson) as RawWasmCommandResponse;
    } catch (err) {
      throw normalizeCoreError(err);
    }

    if (response.status === 'rejected') {
      throw new HayatCommandError(mapCommandRejection(response.rejection));
    }
    return mapCommandResult(response.result);
  }

  /**
   * Serializes the persisted document state into the canonical versioned native `.hayat` JSON format.
   */
  serializeDocumentJson(): string {
    const handle = this.requireHandle();
    try {
      return handle.serialize_document_json();
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /**
   * Packages the active rig into a minimal, pruned `HAYAT2D_RUNTIME` v1 JSON bundle for web players.
   */
  exportRuntimeBundleJson(): string {
    const handle = this.requireHandle();
    try {
      return handle.export_runtime_bundle_json();
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Returns deterministic runtime export statistics for the active rig. */
  getRuntimeExportStats(): RuntimeExportStats {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(handle.runtime_export_stats_json()) as {
        part_count: number;
        texture_count: number;
        mesh_count: number;
        vertex_count: number;
        triangle_count: number;
        parameter_1d_count: number;
        parameter_2d_count: number;
        physics_rig_count: number;
        clip_count: number;
        warp_deformer_count?: number;
        expression_count?: number;
        tracking_binding_count?: number;
        pruned_textures: number;
        pruned_meshes: number;
      };
      return {
        partCount: raw.part_count,
        textureCount: raw.texture_count,
        meshCount: raw.mesh_count,
        vertexCount: raw.vertex_count,
        triangleCount: raw.triangle_count,
        parameter1DCount: raw.parameter_1d_count,
        parameter2DCount: raw.parameter_2d_count,
        physicsRigCount: raw.physics_rig_count,
        clipCount: raw.clip_count,
        warpDeformerCount: raw.warp_deformer_count ?? 0,
        expressionCount: raw.expression_count ?? 0,
        trackingBindingCount: raw.tracking_binding_count ?? 0,
        prunedTextures: raw.pruned_textures,
        prunedMeshes: raw.pruned_meshes,
      };
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /**
   * Executes an atomic, undoable `replace_texture` command passing straight-alpha 8-bit sRGB RGBA
   * bytes directly as a `Uint8Array` across WASM without JSON-encoding raw pixels.
   */
  replaceTextureCommand(params: {
    commandId?: string;
    baseRevision?: number;
    actorLabel?: string;
    textureId: number;
    width: number;
    height: number;
    straightSrgbRgba: Uint8Array;
  }): CommandApplyResult {
    const handle = this.requireHandle();
    let response: RawWasmCommandResponse;
    try {
      const rawJson = handle.replace_texture_command_json(
        params.commandId ?? createCommandId('human-tex'),
        params.baseRevision ?? this.getDocumentRevision(),
        params.actorLabel ?? 'Human',
        params.textureId,
        params.width,
        params.height,
        params.straightSrgbRgba
      );
      response = JSON.parse(rawJson) as RawWasmCommandResponse;
    } catch (err) {
      throw normalizeCoreError(err);
    }

    if (response.status === 'rejected') {
      throw new HayatCommandError(mapCommandRejection(response.rejection));
    }
    return mapCommandResult(response.result);
  }

  /**
   * Returns the structured PSD compatibility loss report if this engine was imported from a PSD.
   */
  getLastImportReport(): PsdImportReport | null {
    const handle = this.requireHandle();
    try {
      const rawJson = handle.last_import_report_json();
      if (!rawJson) return null;
      const raw = JSON.parse(rawJson) as {
        source_width: number;
        source_height: number;
        total_layers_seen: number;
        imported_parts: number;
        skipped_layers: number;
        losses: Array<{ layer_name: string; kind: string; detail: string }>;
      };
      return {
        sourceWidth: raw.source_width,
        sourceHeight: raw.source_height,
        totalLayersSeen: raw.total_layers_seen,
        importedParts: raw.imported_parts,
        skippedLayers: raw.skipped_layers,
        losses: raw.losses.map((l) => ({
          layerName: l.layer_name,
          kind: l.kind,
          detail: l.detail,
        })),
      };
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /**
   * Adds a new textured, Rust auto-meshed part layer atomically as a single undoable command,
   * passing raw RGBA bytes directly across WASM without JSON bloat.
   */
  importPartLayerCommand(params: {
    commandId?: string;
    baseRevision?: number;
    actorLabel?: string;
    name: string;
    parentId?: number | null;
    drawOrder: number;
    width: number;
    height: number;
    position?: [number, number];
    targetWidth?: number;
    opacity?: number;
    visible?: boolean;
    autoMeshDensity?: number;
    straightSrgbRgba: Uint8Array;
  }): CommandApplyResult {
    const handle = this.requireHandle();
    let response: RawWasmCommandResponse;
    try {
      const pos = params.position ?? [0, 0];
      const rawJson = handle.import_part_layer_command_json(
        params.commandId ?? createCommandId('human-import'),
        params.baseRevision ?? this.getDocumentRevision(),
        params.actorLabel ?? 'Human',
        params.name,
        params.parentId ?? undefined,
        params.drawOrder,
        params.width,
        params.height,
        pos[0],
        pos[1],
        params.targetWidth ?? 1.0,
        params.opacity ?? 1.0,
        params.visible ?? true,
        params.autoMeshDensity ?? 6,
        params.straightSrgbRgba
      );
      response = JSON.parse(rawJson) as RawWasmCommandResponse;
    } catch (err) {
      throw normalizeCoreError(err);
    }

    if (response.status === 'rejected') {
      throw new HayatCommandError(mapCommandRejection(response.rejection));
    }
    return mapCommandResult(response.result);
  }

  /**
   * Applies a transient runtime preview value in Rust/WASM and re-evaluates geometry.
   * Does not mutate persisted document defaults, keyforms, or document revision.
   */
  setParameterPreview(paramId: number, value: number): ParameterSnapshot {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(
        handle.set_parameter_preview(paramId, value)
      ) as RawParameterSnapshot;
      return mapParameterSnapshot(raw);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Discards a transient parameter preview, restoring evaluation to the persisted default. */
  discardParameterPreview(paramId: number): ParameterSnapshot {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(
        handle.discard_parameter_preview(paramId)
      ) as RawParameterSnapshot;
      return mapParameterSnapshot(raw);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Commits the current effective parameter value as the persisted document default. */
  commitParameterDefault(paramId: number): ParameterSnapshot {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(
        handle.commit_parameter_default(paramId)
      ) as RawParameterSnapshot;
      return mapParameterSnapshot(raw);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Persists the current evaluated deformation at the effective value as an authored keyform. */
  commitParameterKeyform(paramId: number): ParameterSnapshot {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(
        handle.commit_parameter_keyform(paramId)
      ) as RawParameterSnapshot;
      return mapParameterSnapshot(raw);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Sets a transient runtime (x, y) preview for a 2D bilinear parameter without bumping revision. */
  setParameter2DPreview(paramId: number, x: number, y: number): Parameter2DSnapshot {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(
        handle.set_parameter_2d_preview(paramId, x, y)
      ) as RawParameter2DSnapshot;
      return mapParameter2DSnapshot(raw);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Discards a transient 2D parameter preview, restoring evaluation to persisted defaults. */
  discardParameter2DPreview(paramId: number): Parameter2DSnapshot {
    const handle = this.requireHandle();
    try {
      const raw = JSON.parse(
        handle.discard_parameter_2d_preview(paramId)
      ) as RawParameter2DSnapshot;
      return mapParameter2DSnapshot(raw);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Picks the closest evaluated mesh vertex on `nodeId` within `maxWorldDist` of `(worldX, worldY)`. */
  pickVertexAtWorld(
    nodeId: number,
    worldX: number,
    worldY: number,
    maxWorldDist: number
  ): number | null {
    const handle = this.requireHandle();
    try {
      const picked = handle.pick_vertex_at_world(nodeId, worldX, worldY, maxWorldDist);
      return picked === undefined ? null : picked;
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Applies a live world-space drag preview for sculpting a vertex (with optional Soft Brush falloff). */
  setSculptPreviewVertex(
    nodeId: number,
    vertexIndex: number,
    worldX: number,
    worldY: number,
    brushRadius = 0
  ): void {
    const handle = this.requireHandle();
    try {
      handle.set_sculpt_preview_vertex(nodeId, vertexIndex, worldX, worldY, brushRadius);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Clears any active transient vertex drag preview and re-evaluates the DrawList. */
  clearSculptPreview(): void {
    const handle = this.requireHandle();
    try {
      handle.clear_sculpt_preview();
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Picks the closest evaluated Warp Deformer handle within `maxWorldDist` of `(worldX, worldY)`. */
  pickWarpHandleAtWorld(
    deformerId: number,
    worldX: number,
    worldY: number,
    maxWorldDist: number
  ): number | null {
    const handle = this.requireHandle();
    try {
      const picked = handle.pick_warp_handle_at_world(
        deformerId,
        worldX,
        worldY,
        maxWorldDist
      );
      return picked === undefined ? null : picked;
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Applies a live world-space drag preview for a Warp Deformer handle (with optional Soft Brush falloff). */
  setWarpHandlePreview(
    deformerId: number,
    handleIndex: number,
    worldX: number,
    worldY: number,
    brushRadius = 0
  ): void {
    const handle = this.requireHandle();
    try {
      handle.set_warp_handle_preview(deformerId, handleIndex, worldX, worldY, brushRadius);
    } catch (err) {
      throw normalizeCoreError(err);
    }
  }

  /** Clears any active transient Warp Deformer handle drag preview and re-evaluates the DrawList. */
  clearWarpPreview(): void {
    const handle = this.requireHandle();
    try {
      handle.clear_warp_preview();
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
          blendMode: meta.blend_mode ?? 'normal',
          maskMode: meta.mask_mode ?? 'none',
          maskThreshold: meta.mask_threshold ?? 0.5,
          maskSourceIds: meta.mask_source_ids ?? [],
        });
      }

      const maskCount = handle.mask_only_item_count();
      const maskOnlyItems: DrawItemSnapshot[] = [];
      for (let i = 0; i < maskCount; i++) {
        const meta = JSON.parse(handle.mask_only_item_meta_json(i)) as RawDrawItemMeta;
        maskOnlyItems.push({
          nodeId: meta.node_id,
          nodeName: meta.node_name,
          meshId: meta.mesh_id,
          textureId: meta.texture_id,
          drawOrder: meta.draw_order,
          vertexCount: meta.vertex_count,
          indexCount: meta.index_count,
          positions: handle.copy_mask_only_item_positions(i),
          uvs: handle.copy_mask_only_item_uvs(i),
          indices: handle.copy_mask_only_item_indices(i),
          worldMatrix: handle.copy_mask_only_item_world_matrix(i),
          linearTint: meta.linear_tint,
          opacity: meta.opacity,
          restSignedArea: meta.rest_signed_area,
          evaluatedSignedArea: meta.evaluated_signed_area,
          blendMode: meta.blend_mode ?? 'normal',
          maskMode: meta.mask_mode ?? 'none',
          maskThreshold: meta.mask_threshold ?? 0.5,
          maskSourceIds: meta.mask_source_ids ?? [],
        });
      }

      return { conventions, items, maskOnlyItems };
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
