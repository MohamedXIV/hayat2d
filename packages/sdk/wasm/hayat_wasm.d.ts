/* tslint:disable */
/* eslint-disable */
/**
 * Thin WASM host handle owning a single CoreDocument and its latest evaluated DrawList.
 *
 * Buffer ownership contract:
 * - All geometry, matrix, and texture getters return freshly copied JS TypedArrays (`Vec<T>` ->
 *   `Float32Array` / `Uint32Array` / `Uint8Array`) so WASM linear memory growth can never
 *   invalidate views held by TypeScript callers or renderer adapters.
 * - Callers must call `free()` (wrapped by SDK `dispose()`) when done.
 */
export function sample_psd_bytes(): Uint8Array;
export class HayatWasmEngine {
  free(): void;
  /**
   * Returns the stable project identifier owned by this document.
   */
  project_id(): string;
  /**
   * Returns JSON HistoryStateSnapshot describing the bounded Undo/Redo stack.
   */
  history_json(): string;
  /**
   * Resets transient spring physics state to equilibrium and re-evaluates the DrawList.
   */
  reset_physics(): void;
  /**
   * Returns JSON TimelineSnapshot for the active animation clip, or null if none exists.
   */
  timeline_json(): string | undefined;
  /**
   * Validates a candidate custom mesh through hayat-core without JS math duplication.
   */
  validate_mesh(mesh_id: number, positions: Float32Array, uvs: Float32Array, indices: Uint32Array): number;
  /**
   * Imports a binary Adobe Photoshop PSD v1 (`8BPS`) file into a Hayat2D document,
   * auto-meshing every layer and preserving an explicit compatibility loss report.
   */
  static from_psd_bytes(psd_bytes: Uint8Array, project_name: string, auto_mesh_density: number): HayatWasmEngine;
  /**
   * Scrubs the active animation clip transiently to `time_seconds` and re-evaluates the DrawList.
   */
  scrub_timeline(time_seconds: number): string;
  /**
   * Number of draw items in the evaluated DrawList.
   */
  draw_item_count(): number;
  /**
   * Returns JSON array of ParameterSnapshot entries for all 1D parameters in the document.
   */
  parameters_json(): string;
  /**
   * Switches the active runtime animation clip with optional smoothstep crossfade (seconds)
   * and re-evaluates the DrawList without mutating persisted document_revision.
   */
  set_active_clip(clip_id: number, crossfade_sec: number): string;
  /**
   * Deterministically steps transient timeline playback (optional) and spring physics integration,
   * then re-evaluates the canonical DrawList. Never bumps document_revision.
   */
  step_simulation(dt_seconds: number, advance_timeline: boolean): void;
  /**
   * Returns JSON metadata for the canonical CoordinateConventions of the evaluated DrawList.
   */
  conventions_json(): string;
  /**
   * Returns JSON array of ExpressionSnapshot entries for all authored expressions/blend shapes.
   */
  expressions_json(): string;
  /**
   * Returns JSON array of SceneNodeSummary entries for Parts Hierarchy and MCP inspection.
   */
  scene_nodes_json(): string;
  /**
   * Updates a node's linear coverage opacity in [0.0, 1.0].
   */
  set_node_opacity(node_id: number, opacity: number): void;
  /**
   * Clears all active expressions back to 0 weight (smooth fade or instant).
   */
  clear_expressions(instant: boolean): void;
  /**
   * Copied Uint8Array of straight-alpha 8-bit sRGB RGBA source pixels.
   */
  copy_texture_rgba(texture_id: number): Uint8Array;
  /**
   * Returns the persisted document revision counter (unchanged by transient parameter previews).
   */
  document_revision(): number;
  /**
   * Returns JSON array of PhysicsRigSnapshot entries for all spring physics rigs in the document.
   */
  physics_rigs_json(): string;
  /**
   * Returns JSON texture dimensions and byte length for a TextureId.
   */
  texture_meta_json(texture_id: number): string;
  /**
   * Executes a canonical versioned CommandEnvelope through hayat-core's single shared path.
   * Always returns structured JSON `{ status: "ok", result }` or `{ status: "rejected", rejection }`.
   */
  apply_command_json(envelope_json: string): string;
  /**
   * Clears any active transient Warp Deformer handle preview and re-evaluates the DrawList.
   */
  clear_warp_preview(): void;
  /**
   * Copied Float32Array of canonical top-left UVs [u0, v0, u1, v1, ...].
   */
  copy_draw_item_uvs(index: number): Float32Array;
  /**
   * Constructs a validated engine handle directly from a native `.hayat` JSON project file.
   */
  static from_document_json(project_json: string): HayatWasmEngine;
  /**
   * Returns true when all enabled spring physics rigs and expression fades are settled so callers can auto-sleep.
   */
  is_physics_settled(): boolean;
  /**
   * Returns JSON array of Parameter2DSnapshot entries for all 2D parameters in the document.
   */
  parameters_2d_json(): string;
  /**
   * Updates a node's canonical 2D transform (radians CCW, column-vector T*R*S).
   */
  set_node_transform(node_id: number, tx: number, ty: number, rotation_rad: number, sx: number, sy: number): void;
  /**
   * Triggers an expression on/off (optionally exclusively) with smooth fade or instant apply.
   */
  trigger_expression(expression_id: number, exclusive: boolean, instant: boolean): string;
  /**
   * Immediately clears all live tracking inputs and smoothed envelope outputs back to 0.
   */
  clear_live_tracking(): void;
  /**
   * JSON metadata for draw item at `index`. Geometry buffers are retrieved via typed-array copies.
   */
  draw_item_meta_json(index: number): string;
  /**
   * Returns true when all live tracking attack/release envelopes have settled.
   */
  is_tracking_settled(): boolean;
  /**
   * Toggles runtime spring physics evaluation globally without mutating persisted document_revision.
   */
  set_physics_enabled(enabled: boolean): void;
  /**
   * Returns JSON array of WarpDeformerSnapshot entries for all hierarchical warp cages.
   */
  warp_deformers_json(): string;
  /**
   * Clears any active transient vertex drag preview and re-evaluates the DrawList.
   */
  clear_sculpt_preview(): void;
  /**
   * Number of hidden mask-only source items referenced by active clipping masks.
   */
  mask_only_item_count(): number;
  /**
   * Picks the closest evaluated mesh vertex on `node_id` within `max_world_dist` of `(world_x, world_y)`.
   */
  pick_vertex_at_world(node_id: number, world_x: number, world_y: number, max_world_dist: number): number | undefined;
  /**
   * Sets the transient target weight [0, 1] for an expression (instant or smoothstep fade).
   */
  set_expression_weight(expression_id: number, weight: number, instant: boolean): string;
  /**
   * Sets a transient runtime preview value for a 1D parameter and re-evaluates the DrawList.
   * Does NOT mutate persisted defaults, keyforms, or document revision.
   */
  set_parameter_preview(param_id: number, value: number): string;
  /**
   * Copied Uint32Array of authored triangle indices.
   */
  copy_draw_item_indices(index: number): Uint32Array;
  /**
   * Returns JSON array of TrackingBindingSnapshot entries for all live tracking / lip-sync bindings.
   */
  tracking_bindings_json(): string;
  /**
   * Returns true when all runtime expression fade transitions have reached their targets.
   */
  are_expressions_settled(): boolean;
  /**
   * Stops transient timeline override, resets spring states, and re-evaluates the DrawList.
   */
  clear_timeline_playback(): void;
  /**
   * Copied Float32Array of canonical top-left UVs for hidden mask-only source item.
   */
  copy_mask_only_item_uvs(index: number): Float32Array;
  /**
   * Returns JSON PsdImportReport if this engine was imported from a PSD file, else null.
   */
  last_import_report_json(): string | undefined;
  /**
   * Serializes the persisted document state into the canonical versioned native `.hayat` format.
   */
  serialize_document_json(): string;
  /**
   * Sets a transient spring physics rig config preview (for live slider dragging) without
   * mutating persisted document_revision.
   */
  set_physics_rig_preview(rig_id: number, enabled: boolean, stiffness: number, damping: number, input_gain: number, velocity_gain: number): string;
  /**
   * Sets a live world-space drag preview for a Warp Deformer handle (with optional soft-brush radius).
   */
  set_warp_handle_preview(deformer_id: number, handle_index: number, world_x: number, world_y: number, brush_radius?: number | null): void;
  /**
   * Commits the current effective parameter value as the persisted default in the document.
   */
  commit_parameter_default(param_id: number): string;
  /**
   * Persists the current evaluated deformation at the effective value as an authored keyform.
   */
  commit_parameter_keyform(param_id: number): string;
  /**
   * Copied Float32Array of evaluated canonical XY positions [x0, y0, x1, y1, ...].
   */
  copy_draw_item_positions(index: number): Float32Array;
  /**
   * Constructs a playable engine handle from a validated `HAYAT2D_RUNTIME` v1 JSON bundle.
   */
  static from_runtime_bundle_json(bundle_json: string): HayatWasmEngine;
  /**
   * Returns true when live tracking / audio lip-sync input is currently active.
   */
  is_live_tracking_enabled(): boolean;
  /**
   * JSON metadata for hidden mask-only source item at `index`.
   */
  mask_only_item_meta_json(index: number): string;
  /**
   * Sets a transient runtime opacity preview in [0.0, 1.0] without bumping document_revision.
   */
  set_node_opacity_preview(node_id: number, opacity: number): void;
  /**
   * Sets a transient runtime preview (x, y) for a 2D parameter and re-evaluates the DrawList.
   */
  set_parameter_2d_preview(param_id: number, x: number, y: number): string;
  /**
   * Clears a transient spring physics rig config preview and re-evaluates the DrawList.
   */
  clear_physics_rig_preview(rig_id: number): void;
  /**
   * Discards the transient preview for a 1D parameter, reverting to its persisted default.
   */
  discard_parameter_preview(param_id: number): string;
  /**
   * Picks the closest evaluated Warp Deformer handle within `max_world_dist` of `(world_x, world_y)`.
   */
  pick_warp_handle_at_world(deformer_id: number, world_x: number, world_y: number, max_world_dist: number): number | undefined;
  /**
   * Returns JSON RuntimeExportStats for the active rig.
   */
  runtime_export_stats_json(): string;
  /**
   * Enables or disables transient live tracking / audio lip-sync input without bumping document_revision.
   */
  set_live_tracking_enabled(enabled: boolean): void;
  /**
   * Sets a live world-space drag preview for sculpting a mesh vertex (with optional soft-brush radius).
   */
  set_sculpt_preview_vertex(node_id: number, vertex_index: number, world_x: number, world_y: number, brush_radius?: number | null): void;
  /**
   * Clears a transient opacity preview for `node_id` and re-evaluates the DrawList.
   */
  clear_node_opacity_preview(node_id: number): void;
  /**
   * Packages the active rig into a minimal, pruned `HAYAT2D_RUNTIME` v1 JSON bundle for web players.
   */
  export_runtime_bundle_json(): string;
  /**
   * Copied Float32Array of column-major 4x4 world matrix.
   */
  copy_draw_item_world_matrix(index: number): Float32Array;
  /**
   * Copied Uint32Array of authored triangle indices for hidden mask-only source item.
   */
  copy_mask_only_item_indices(index: number): Uint32Array;
  /**
   * Discards the transient runtime preview for a 2D parameter, restoring persisted defaults.
   */
  discard_parameter_2d_preview(param_id: number): string;
  /**
   * Applies an atomic, undoable `ReplaceTexture` command passing RGBA pixels as a Uint8Array
   * rather than serializing large binary pixel arrays through JSON.
   */
  replace_texture_command_json(command_id: string, base_revision: number, actor_label: string, texture_id: number, width: number, height: number, straight_srgb_rgba: Uint8Array): string;
  /**
   * Copied Float32Array of evaluated canonical XY positions for hidden mask-only source item.
   */
  copy_mask_only_item_positions(index: number): Float32Array;
  /**
   * Pushes a normalized LiveTrackingFrame JSON payload into Rust core (enabling live tracking if off)
   * and re-evaluates the DrawList without mutating persisted document_revision.
   */
  push_live_tracking_frame_json(frame_json: string): void;
  /**
   * Applies an atomic, undoable `ImportPartLayer` command with binary RGBA bytes and Rust
   * alpha-contour auto-meshing so Studio can add PNG/WebP artwork layers without JSON bloat.
   */
  import_part_layer_command_json(command_id: string, base_revision: number, actor_label: string, name: string, parent_id: number | null | undefined, draw_order: number, width: number, height: number, pos_x: number, pos_y: number, target_width: number, opacity: number, visible: boolean, auto_mesh_density: number, straight_srgb_rgba: Uint8Array): string;
  /**
   * Copied Float32Array of column-major 4x4 world matrix for hidden mask-only source item.
   */
  copy_mask_only_item_world_matrix(index: number): Float32Array;
  /**
   * Constructs an engine handle preloaded with one of the canonical Slice 01–04 fixtures.
   */
  constructor(fixture_name: string);
  /**
   * Evaluates the document into an immutable DrawList snapshot owned inside WASM.
   */
  evaluate(): void;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly __wbg_hayatwasmengine_free: (a: number, b: number) => void;
  readonly hayatwasmengine_apply_command_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly hayatwasmengine_are_expressions_settled: (a: number) => number;
  readonly hayatwasmengine_clear_expressions: (a: number, b: number) => [number, number];
  readonly hayatwasmengine_clear_live_tracking: (a: number) => [number, number];
  readonly hayatwasmengine_clear_node_opacity_preview: (a: number, b: number) => [number, number];
  readonly hayatwasmengine_clear_physics_rig_preview: (a: number, b: number) => [number, number];
  readonly hayatwasmengine_clear_sculpt_preview: (a: number) => [number, number];
  readonly hayatwasmengine_clear_timeline_playback: (a: number) => [number, number];
  readonly hayatwasmengine_clear_warp_preview: (a: number) => [number, number];
  readonly hayatwasmengine_commit_parameter_default: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_commit_parameter_keyform: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_conventions_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_draw_item_indices: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_draw_item_positions: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_draw_item_uvs: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_draw_item_world_matrix: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_mask_only_item_indices: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_mask_only_item_positions: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_mask_only_item_uvs: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_mask_only_item_world_matrix: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_texture_rgba: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_discard_parameter_2d_preview: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_discard_parameter_preview: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_document_revision: (a: number) => number;
  readonly hayatwasmengine_draw_item_count: (a: number) => number;
  readonly hayatwasmengine_draw_item_meta_json: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_evaluate: (a: number) => [number, number];
  readonly hayatwasmengine_export_runtime_bundle_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_expressions_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_from_document_json: (a: number, b: number) => [number, number, number];
  readonly hayatwasmengine_from_psd_bytes: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
  readonly hayatwasmengine_from_runtime_bundle_json: (a: number, b: number) => [number, number, number];
  readonly hayatwasmengine_history_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_import_part_layer_command_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number, q: number, r: number, s: number, t: number) => [number, number, number, number];
  readonly hayatwasmengine_is_live_tracking_enabled: (a: number) => number;
  readonly hayatwasmengine_is_physics_settled: (a: number) => number;
  readonly hayatwasmengine_is_tracking_settled: (a: number) => number;
  readonly hayatwasmengine_last_import_report_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_mask_only_item_count: (a: number) => number;
  readonly hayatwasmengine_mask_only_item_meta_json: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_new: (a: number, b: number) => [number, number, number];
  readonly hayatwasmengine_parameters_2d_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_parameters_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_physics_rigs_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_pick_vertex_at_world: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
  readonly hayatwasmengine_pick_warp_handle_at_world: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
  readonly hayatwasmengine_project_id: (a: number) => [number, number];
  readonly hayatwasmengine_push_live_tracking_frame_json: (a: number, b: number, c: number) => [number, number];
  readonly hayatwasmengine_replace_texture_command_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number) => [number, number, number, number];
  readonly hayatwasmengine_reset_physics: (a: number) => [number, number];
  readonly hayatwasmengine_runtime_export_stats_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_scene_nodes_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_scrub_timeline: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_serialize_document_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_set_active_clip: (a: number, b: number, c: number) => [number, number, number, number];
  readonly hayatwasmengine_set_expression_weight: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly hayatwasmengine_set_live_tracking_enabled: (a: number, b: number) => [number, number];
  readonly hayatwasmengine_set_node_opacity: (a: number, b: number, c: number) => [number, number];
  readonly hayatwasmengine_set_node_opacity_preview: (a: number, b: number, c: number) => [number, number];
  readonly hayatwasmengine_set_node_transform: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
  readonly hayatwasmengine_set_parameter_2d_preview: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly hayatwasmengine_set_parameter_preview: (a: number, b: number, c: number) => [number, number, number, number];
  readonly hayatwasmengine_set_physics_enabled: (a: number, b: number) => [number, number];
  readonly hayatwasmengine_set_physics_rig_preview: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number, number];
  readonly hayatwasmengine_set_sculpt_preview_vertex: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
  readonly hayatwasmengine_set_warp_handle_preview: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
  readonly hayatwasmengine_step_simulation: (a: number, b: number, c: number) => [number, number];
  readonly hayatwasmengine_texture_meta_json: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_timeline_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_tracking_bindings_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_trigger_expression: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly hayatwasmengine_validate_mesh: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number];
  readonly hayatwasmengine_warp_deformers_json: (a: number) => [number, number, number, number];
  readonly sample_psd_bytes: () => [number, number];
  readonly __wbindgen_export_0: WebAssembly.Table;
  readonly __wbindgen_free: (a: number, b: number, c: number) => void;
  readonly __externref_table_dealloc: (a: number) => void;
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
