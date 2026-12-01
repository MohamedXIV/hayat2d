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
   * Deterministically steps transient timeline playback (optional) and spring physics integration,
   * then re-evaluates the canonical DrawList. Never bumps document_revision.
   */
  step_simulation(dt_seconds: number, advance_timeline: boolean): void;
  /**
   * Returns JSON metadata for the canonical CoordinateConventions of the evaluated DrawList.
   */
  conventions_json(): string;
  /**
   * Returns JSON array of SceneNodeSummary entries for Parts Hierarchy and MCP inspection.
   */
  scene_nodes_json(): string;
  /**
   * Updates a node's linear coverage opacity in [0.0, 1.0].
   */
  set_node_opacity(node_id: number, opacity: number): void;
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
   * Copied Float32Array of canonical top-left UVs [u0, v0, u1, v1, ...].
   */
  copy_draw_item_uvs(index: number): Float32Array;
  /**
   * Constructs a validated engine handle directly from a native `.hayat` JSON project file.
   */
  static from_document_json(project_json: string): HayatWasmEngine;
  /**
   * Returns true when all enabled spring physics rigs are settled at equilibrium so callers can auto-sleep.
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
   * JSON metadata for draw item at `index`. Geometry buffers are retrieved via typed-array copies.
   */
  draw_item_meta_json(index: number): string;
  /**
   * Toggles runtime spring physics evaluation globally without mutating persisted document_revision.
   */
  set_physics_enabled(enabled: boolean): void;
  /**
   * Clears any active transient vertex drag preview and re-evaluates the DrawList.
   */
  clear_sculpt_preview(): void;
  /**
   * Picks the closest evaluated mesh vertex on `node_id` within `max_world_dist` of `(world_x, world_y)`.
   */
  pick_vertex_at_world(node_id: number, world_x: number, world_y: number, max_world_dist: number): number | undefined;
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
   * Stops transient timeline override, resets spring states, and re-evaluates the DrawList.
   */
  clear_timeline_playback(): void;
  /**
   * Returns JSON PsdImportReport if this engine was imported from a PSD file, else null.
   */
  last_import_report_json(): string | undefined;
  /**
   * Serializes the persisted document state into the canonical versioned native `.hayat` format.
   */
  serialize_document_json(): string;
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
   * Sets a transient runtime preview (x, y) for a 2D parameter and re-evaluates the DrawList.
   */
  set_parameter_2d_preview(param_id: number, x: number, y: number): string;
  /**
   * Discards the transient preview for a 1D parameter, reverting to its persisted default.
   */
  discard_parameter_preview(param_id: number): string;
  /**
   * Sets a live world-space drag preview for a single mesh vertex without bumping revision.
   */
  set_sculpt_preview_vertex(node_id: number, vertex_index: number, world_x: number, world_y: number): void;
  /**
   * Copied Float32Array of column-major 4x4 world matrix.
   */
  copy_draw_item_world_matrix(index: number): Float32Array;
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
   * Applies an atomic, undoable `ImportPartLayer` command with binary RGBA bytes and Rust
   * alpha-contour auto-meshing so Studio can add PNG/WebP artwork layers without JSON bloat.
   */
  import_part_layer_command_json(command_id: string, base_revision: number, actor_label: string, name: string, parent_id: number | null | undefined, draw_order: number, width: number, height: number, pos_x: number, pos_y: number, target_width: number, opacity: number, visible: boolean, auto_mesh_density: number, straight_srgb_rgba: Uint8Array): string;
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
  readonly hayatwasmengine_clear_sculpt_preview: (a: number) => [number, number];
  readonly hayatwasmengine_clear_timeline_playback: (a: number) => [number, number];
  readonly hayatwasmengine_commit_parameter_default: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_commit_parameter_keyform: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_conventions_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_draw_item_indices: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_draw_item_positions: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_draw_item_uvs: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_draw_item_world_matrix: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_copy_texture_rgba: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_discard_parameter_2d_preview: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_discard_parameter_preview: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_document_revision: (a: number) => number;
  readonly hayatwasmengine_draw_item_count: (a: number) => number;
  readonly hayatwasmengine_draw_item_meta_json: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_evaluate: (a: number) => [number, number];
  readonly hayatwasmengine_from_document_json: (a: number, b: number) => [number, number, number];
  readonly hayatwasmengine_from_psd_bytes: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
  readonly hayatwasmengine_history_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_import_part_layer_command_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number, q: number, r: number, s: number, t: number) => [number, number, number, number];
  readonly hayatwasmengine_is_physics_settled: (a: number) => number;
  readonly hayatwasmengine_last_import_report_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_new: (a: number, b: number) => [number, number, number];
  readonly hayatwasmengine_parameters_2d_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_parameters_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_physics_rigs_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_pick_vertex_at_world: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
  readonly hayatwasmengine_project_id: (a: number) => [number, number];
  readonly hayatwasmengine_replace_texture_command_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number) => [number, number, number, number];
  readonly hayatwasmengine_reset_physics: (a: number) => [number, number];
  readonly hayatwasmengine_scene_nodes_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_scrub_timeline: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_serialize_document_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_set_node_opacity: (a: number, b: number, c: number) => [number, number];
  readonly hayatwasmengine_set_node_transform: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
  readonly hayatwasmengine_set_parameter_2d_preview: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly hayatwasmengine_set_parameter_preview: (a: number, b: number, c: number) => [number, number, number, number];
  readonly hayatwasmengine_set_physics_enabled: (a: number, b: number) => [number, number];
  readonly hayatwasmengine_set_sculpt_preview_vertex: (a: number, b: number, c: number, d: number, e: number) => [number, number];
  readonly hayatwasmengine_step_simulation: (a: number, b: number, c: number) => [number, number];
  readonly hayatwasmengine_texture_meta_json: (a: number, b: number) => [number, number, number, number];
  readonly hayatwasmengine_timeline_json: (a: number) => [number, number, number, number];
  readonly hayatwasmengine_validate_mesh: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number];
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
