export const COMMAND_SCHEMA_VERSION = 1 as const;
export const HAYAT_FORMAT_MAGIC = 'HAYAT2D_PROJECT' as const;
export const HAYAT_FORMAT_VERSION = 1 as const;

export type FixtureName =
  | 'coral-puppet'
  | 'clipping-mask-blend'
  | 'deformable-3x3-bend'
  | 'asymmetric-quad'
  | 'mirrored-quad'
  | 'alpha-red-over-blue'
  | 'linear-white-over-black'
  | 'half-alpha-red-transparent'
  | 'transparent-edge'
  | 'loaded-project';

export type BlendMode = 'normal' | 'multiply' | 'screen' | 'additive';

export type MaskMode = 'none' | 'mask' | 'dodge_mask';

export interface ParameterSnapshot {
  paramId: number;
  name: string;
  nodeId: number;
  min: number;
  max: number;
  defaultValue: number;
  effectiveValue: number;
  isPreviewActive: boolean;
  documentRevision: number;
  keyformValues: number[];
  matchedKeyformIndex: number | null;
}

export interface Parameter2DSnapshot {
  paramId: number;
  name: string;
  xName: string;
  yName: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  defaultX: number;
  defaultY: number;
  effectiveX: number;
  effectiveY: number;
  isPreviewActive: boolean;
  documentRevision: number;
  xKnots: number[];
  yKnots: number[];
  boundNodeIds: number[];
}

export interface VertexSculptEdit {
  vertex_index: number;
  world_position: [number, number];
}

export interface WarpHandleEdit {
  handle_index: number;
  world_position: [number, number];
}

export type WarpBindingTarget =
  | { kind: 'param_1d'; param_id: number }
  | { kind: 'param_2d'; param_id: number };

export type WarpMirrorAxis = 'horizontal' | 'vertical';

export interface WarpParam1DBindingSummary {
  paramId: number;
  paramName: string;
  keyValues: number[];
  effectiveValue: number;
  matchedKeyformIndex: number | null;
  activeDeltaNorm: number;
}

export interface WarpParam2DBindingSummary {
  paramId: number;
  paramName: string;
  xKnots: number[];
  yKnots: number[];
  effectiveX: number;
  effectiveY: number;
  nearestKnotX: number;
  nearestKnotY: number;
  onExactKnot: boolean;
  activeDeltaNorm: number;
}

export interface WarpDeformerSnapshot {
  deformerId: number;
  name: string;
  parentNodeId: number | null;
  targetNodeIds: number[];
  cols: number;
  rows: number;
  bounds: [number, number, number, number];
  enabled: boolean;
  restPointsWorld: [number, number][];
  evaluatedPointsWorld: [number, number][];
  baseOffsets: [number, number][];
  param1DBindings: WarpParam1DBindingSummary[];
  param2DBindings: WarpParam2DBindingSummary[];
}

export type PhysicsDriverSource =
  | { kind: 'param_2d_x'; param_id: number }
  | { kind: 'param_2d_y'; param_id: number }
  | { kind: 'param_1d'; param_id: number };

export interface PhysicsRigSnapshot {
  rigId: number;
  name: string;
  driver: PhysicsDriverSource;
  targetParamId: number;
  targetParamName: string;
  stiffness: number;
  damping: number;
  inputGain: number;
  velocityGain: number;
  maxOutput: number;
  enabled: boolean;
  currentOutput: number;
  currentVelocity: number;
  driverValue: number;
  isSettled: boolean;
}

export type TimelineEasing = 'linear' | 'ease_in_out' | 'step' | 'cubic_bezier';

export type TimelineTarget =
  | { kind: 'param_1d'; param_id: number }
  | { kind: 'param_2d_x'; param_id: number }
  | { kind: 'param_2d_y'; param_id: number };

export interface TimelineKeyframe {
  time: number;
  value: number;
  easing: TimelineEasing;
  out_handle: [number, number];
  in_handle: [number, number];
}

export interface AnimationClipSummary {
  clipId: number;
  name: string;
  duration: number;
  fps: number;
  looping: boolean;
  trackCount: number;
  isActive: boolean;
}

export interface TimelineTrackSnapshot {
  id: string;
  label: string;
  target: TimelineTarget;
  min: number;
  max: number;
  currentValue: number;
  keyframes: TimelineKeyframe[];
  curveSamples: [number, number][];
}

export interface TimelineSnapshot {
  clipId: number;
  name: string;
  duration: number;
  fps: number;
  looping: boolean;
  currentTime: number;
  timelineActive: boolean;
  physicsEnabled: boolean;
  isPhysicsSettled: boolean;
  tracks: TimelineTrackSnapshot[];
  clips: AnimationClipSummary[];
  blendProgress: number;
  blendingFromClipId: number | null;
}

export type ExpressionBlendMode = 'add' | 'multiply' | 'override';

export interface ExpressionParam1DEntry {
  param_id: number;
  value: number;
  blend_mode: ExpressionBlendMode;
}

export interface ExpressionParam2DEntry {
  param_id: number;
  x: number;
  y: number;
  blend_mode: ExpressionBlendMode;
}

export interface ExpressionNodeOpacityEntry {
  node_id: number;
  opacity: number;
  blend_mode: ExpressionBlendMode;
}

export interface ExpressionSnapshot {
  expressionId: number;
  name: string;
  fadeInSec: number;
  fadeOutSec: number;
  currentWeight: number;
  targetWeight: number;
  isActive: boolean;
  param1DEntries: ExpressionParam1DEntry[];
  param2DEntries: ExpressionParam2DEntry[];
  nodeOpacityEntries: ExpressionNodeOpacityEntry[];
}

export type TrackingChannel =
  | 'audio_volume'
  | 'audio_vowel_open'
  | 'head_yaw'
  | 'head_pitch'
  | 'eye_blink_left'
  | 'eye_blink_right'
  | 'eye_blink_average'
  | 'smile';

export type TrackingTarget =
  | { kind: 'param_1d'; param_id: number }
  | { kind: 'param_2d_x'; param_id: number }
  | { kind: 'param_2d_y'; param_id: number };

export interface LiveTrackingFrame {
  audio_volume?: number;
  audio_vowel_open?: number;
  head_yaw?: number;
  head_pitch?: number;
  eye_blink_left?: number;
  eye_blink_right?: number;
  smile?: number;
}

export interface TrackingBindingSnapshot {
  bindingId: number;
  name: string;
  enabled: boolean;
  channel: TrackingChannel;
  target: TrackingTarget;
  inputMin: number;
  inputMax: number;
  outputMin: number;
  outputMax: number;
  attackSec: number;
  releaseSec: number;
  curve: number;
  blendMode: ExpressionBlendMode;
  rawInput: number;
  targetOutput: number;
  smoothedOutput: number;
}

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
  /** Optional local pivot point in project units (defaults to [0, 0]). */
  pivot?: [number, number];
}

export interface SceneNodeSummary {
  nodeId: number;
  name: string;
  parentId: number | null;
  meshId: number;
  textureId: number;
  textureWidth: number;
  textureHeight: number;
  drawOrder: number;
  transform: Transform2DInput;
  worldTranslation: [number, number];
  opacity: number;
  visible: boolean;
  effectiveVisible: boolean;
  vertexCount: number;
  triangleCount: number;
  blendMode: BlendMode;
  maskMode: MaskMode;
  maskThreshold: number;
  maskSourceIds: number[];
}

export type CommandActorKind = 'human' | 'mcp_agent';

export interface CommandActor {
  kind: CommandActorKind;
  label: string;
}

export type CommandPayload =
  | {
      type: 'set_parameter_default';
      param_id: number;
      default_value: number;
    }
  | {
      type: 'commit_parameter_default';
      param_id: number;
    }
  | {
      type: 'commit_parameter_keyform';
      param_id: number;
    }
  | {
      type: 'upsert_parameter_keyform';
      param_id: number;
      key_value: number;
      vertex_deltas: [number, number][];
    }
  | {
      type: 'set_node_transform';
      node_id: number;
      transform: Transform2DInput;
    }
  | {
      type: 'set_node_opacity';
      node_id: number;
      opacity: number;
    }
  | {
      type: 'set_node_visibility';
      node_id: number;
      visible: boolean;
    }
  | {
      type: 'set_node_draw_order';
      node_id: number;
      draw_order: number;
    }
  | {
      type: 'reparent_node';
      node_id: number;
      parent_id: number | null;
    }
  | {
      type: 'rename_node';
      node_id: number;
      name: string;
    }
  | {
      type: 'replace_texture';
      texture_id: number;
      width: number;
      height: number;
      straight_srgb_rgba: number[];
    }
  | {
      type: 'auto_mesh_node';
      node_id: number;
      density: number;
      alpha_threshold?: number;
      padding_px?: number;
    }
  | {
      type: 'set_parameter_2d_default';
      param_id: number;
      default_x: number;
      default_y: number;
    }
  | {
      type: 'commit_parameter_2d_default';
      param_id: number;
    }
  | {
      type: 'sculpt_mesh_vertices';
      node_id: number;
      param_id: number | null;
      edits: VertexSculptEdit[];
      brush_radius?: number;
    }
  | {
      type: 'set_physics_rig_config';
      rig_id: number;
      enabled: boolean;
      stiffness: number;
      damping: number;
      input_gain: number;
      velocity_gain: number;
    }
  | {
      type: 'upsert_timeline_keyframe';
      clip_id: number;
      track_id: string;
      time: number;
      value: number;
      easing: TimelineEasing;
      out_handle?: [number, number] | null;
      in_handle?: [number, number] | null;
    }
  | {
      type: 'delete_timeline_keyframe';
      clip_id: number;
      track_id: string;
      time: number;
    }
  | {
      type: 'create_animation_clip';
      name: string;
      duration: number;
      fps: number;
      looping: boolean;
    }
  | {
      type: 'update_animation_clip';
      clip_id: number;
      name: string;
      duration: number;
      fps: number;
      looping: boolean;
    }
  | {
      type: 'delete_animation_clip';
      clip_id: number;
    }
  | {
      type: 'set_node_blend_mode';
      node_id: number;
      blend_mode: BlendMode;
    }
  | {
      type: 'set_node_masking';
      node_id: number;
      mask_mode: MaskMode;
      mask_threshold: number;
      mask_source_ids: number[];
    }
  | {
      type: 'create_warp_deformer';
      name: string;
      parent_node_id?: number | null;
      target_node_ids: number[];
      cols: number;
      rows: number;
      bounds?: [number, number, number, number] | null;
    }
  | {
      type: 'set_warp_deformer_handles';
      deformer_id: number;
      edits: WarpHandleEdit[];
      binding_target?: WarpBindingTarget | null;
      brush_radius?: number;
    }
  | {
      type: 'set_warp_deformer_config';
      deformer_id: number;
      enabled: boolean;
      target_node_ids: number[];
    }
  | {
      type: 'reset_warp_deformer';
      deformer_id: number;
      binding_target?: WarpBindingTarget | null;
    }
  | {
      type: 'bind_warp_deformer_parameter';
      deformer_id: number;
      target: WarpBindingTarget;
    }
  | {
      type: 'unbind_warp_deformer_parameter';
      deformer_id: number;
      target: WarpBindingTarget;
    }
  | {
      type: 'synthesize_warp_2d_corners';
      deformer_id: number;
      param_id: number;
    }
  | {
      type: 'mirror_warp_keyform';
      deformer_id: number;
      binding_target?: WarpBindingTarget | null;
      axis?: WarpMirrorAxis;
    }
  | {
      type: 'delete_warp_deformer';
      deformer_id: number;
    }
  | {
      type: 'create_expression';
      name: string;
      fade_in_sec?: number;
      fade_out_sec?: number;
      param_1d_entries?: ExpressionParam1DEntry[];
      param_2d_entries?: ExpressionParam2DEntry[];
      node_opacity_entries?: ExpressionNodeOpacityEntry[];
    }
  | {
      type: 'update_expression';
      expression_id: number;
      name: string;
      fade_in_sec?: number;
      fade_out_sec?: number;
      param_1d_entries?: ExpressionParam1DEntry[];
      param_2d_entries?: ExpressionParam2DEntry[];
      node_opacity_entries?: ExpressionNodeOpacityEntry[];
    }
  | {
      type: 'delete_expression';
      expression_id: number;
    }
  | {
      type: 'upsert_tracking_binding';
      binding_id?: number | null;
      name: string;
      enabled?: boolean;
      channel: TrackingChannel;
      target: TrackingTarget;
      input_min: number;
      input_max: number;
      output_min: number;
      output_max: number;
      attack_sec?: number;
      release_sec?: number;
      curve?: number;
      blend_mode?: ExpressionBlendMode;
    }
  | {
      type: 'delete_tracking_binding';
      binding_id: number;
    }
  | {
      type: 'undo';
    }
  | {
      type: 'redo';
    };

export interface PsdImportLoss {
  layerName: string;
  kind: string;
  detail: string;
}

export interface PsdImportReport {
  sourceWidth: number;
  sourceHeight: number;
  totalLayersSeen: number;
  importedParts: number;
  skippedLayers: number;
  losses: PsdImportLoss[];
}

export interface CommandEnvelope {
  version: number;
  command_id: string;
  project_id: string;
  base_revision: number;
  actor: CommandActor;
  payload: CommandPayload;
}

export interface CommandHistoryEntry {
  entryId: number;
  commandId: string;
  actor: CommandActor;
  kind: string;
  summary: string;
  revisionBefore: number;
  revisionAfter: number;
}

export interface HistoryStateSnapshot {
  projectId: string;
  documentRevision: number;
  maxUndoDepth: number;
  undoCount: number;
  redoCount: number;
  canUndo: boolean;
  canRedo: boolean;
  undoStack: CommandHistoryEntry[];
  redoStack: CommandHistoryEntry[];
}

export interface CommandApplyResult {
  commandId: string;
  projectId: string;
  revisionBefore: number;
  revisionAfter: number;
  deduplicated: boolean;
  kind: string;
  summary: string;
  actor: CommandActor;
  history: HistoryStateSnapshot;
  parameters: ParameterSnapshot[];
}

export type CommandErrorCode =
  | 'unsupported_version'
  | 'invalid_command_id'
  | 'invalid_actor'
  | 'project_mismatch'
  | 'revision_conflict'
  | 'validation_error'
  | 'unknown_target'
  | 'nothing_to_undo'
  | 'nothing_to_redo';

export interface CommandRejection {
  code: CommandErrorCode;
  message: string;
  expectedRevision: number | null;
  actualRevision: number | null;
}

export interface SceneInspectionSnapshot {
  projectId: string;
  fixtureName: FixtureName;
  documentRevision: number;
  nodes: SceneNodeSummary[];
  parameters: ParameterSnapshot[];
  parameters2D: Parameter2DSnapshot[];
  physicsRigs: PhysicsRigSnapshot[];
  timeline: TimelineSnapshot | null;
  warpDeformers: WarpDeformerSnapshot[];
  expressions: ExpressionSnapshot[];
  trackingBindings: TrackingBindingSnapshot[];
  history: HistoryStateSnapshot;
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
  blendMode: BlendMode;
  maskMode: MaskMode;
  maskThreshold: number;
  maskSourceIds: number[];
}

export interface DrawListSnapshot {
  conventions: CoordinateConventions;
  items: DrawItemSnapshot[];
  maskOnlyItems: DrawItemSnapshot[];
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

export interface RuntimeExportStats {
  partCount: number;
  textureCount: number;
  meshCount: number;
  vertexCount: number;
  triangleCount: number;
  parameter1DCount: number;
  parameter2DCount: number;
  physicsRigCount: number;
  clipCount: number;
  warpDeformerCount: number;
  expressionCount: number;
  trackingBindingCount: number;
  prunedTextures: number;
  prunedMeshes: number;
}

export type HayatSdkErrorCode =
  | 'WASM_INIT_FAILED'
  | 'DISPOSED'
  | 'CORE_VALIDATION_ERROR'
  | 'INVALID_ARGUMENT'
  | 'COMMAND_REJECTED';

export class HayatSdkError extends Error {
  readonly code: HayatSdkErrorCode;

  constructor(code: HayatSdkErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'HayatSdkError';
    this.code = code;
  }
}

export class HayatCommandError extends HayatSdkError {
  readonly rejection: CommandRejection;

  constructor(rejection: CommandRejection) {
    super('COMMAND_REJECTED', rejection.message);
    this.name = 'HayatCommandError';
    this.rejection = rejection;
  }
}
