use hayat_core::{
    build_sample_psd_bytes, fixtures, BlendMode, ClipId, CommandApplyResult, CommandEnvelope,
    CommandRejection, CoreDocument, DrawList, ExpressionId, LiveTrackingFrame, MaskMode, MeshId,
    MeshRestData, NodeId, Param2DId, ParamId, PhysicsRigId, PsdImportReport, TextureId,
    Transform2D, WarpDeformerId,
};
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct DrawItemMeta {
    node_id: u64,
    node_name: String,
    mesh_id: u64,
    texture_id: u64,
    draw_order: i32,
    vertex_count: usize,
    index_count: usize,
    linear_tint: [f32; 3],
    opacity: f32,
    rest_signed_area: f32,
    evaluated_signed_area: f32,
    blend_mode: BlendMode,
    mask_mode: MaskMode,
    mask_threshold: f32,
    mask_source_ids: Vec<u64>,
}

#[derive(Serialize)]
struct TextureMeta {
    texture_id: u64,
    width: u32,
    height: u32,
    byte_length: usize,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
enum WasmCommandResponse {
    Ok { result: CommandApplyResult },
    Rejected { rejection: CommandRejection },
}

/// Thin WASM host handle owning a single CoreDocument and its latest evaluated DrawList.
///
/// Buffer ownership contract:
/// - All geometry, matrix, and texture getters return freshly copied JS TypedArrays (`Vec<T>` ->
///   `Float32Array` / `Uint32Array` / `Uint8Array`) so WASM linear memory growth can never
///   invalidate views held by TypeScript callers or renderer adapters.
/// - Callers must call `free()` (wrapped by SDK `dispose()`) when done.
#[wasm_bindgen]
pub fn sample_psd_bytes() -> Vec<u8> {
    build_sample_psd_bytes()
}

#[wasm_bindgen]
pub struct HayatWasmEngine {
    document: CoreDocument,
    last_draw_list: Option<DrawList>,
    last_import_report: Option<PsdImportReport>,
}

#[wasm_bindgen]
impl HayatWasmEngine {
    /// Constructs an engine handle preloaded with one of the canonical Slice 01–04 fixtures.
    #[wasm_bindgen(constructor)]
    pub fn new(fixture_name: &str) -> Result<HayatWasmEngine, JsValue> {
        let document = fixtures::build_named_fixture(fixture_name)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        let mut engine = HayatWasmEngine {
            document,
            last_draw_list: None,
            last_import_report: None,
        };
        engine.evaluate()?;
        Ok(engine)
    }

    /// Constructs a validated engine handle directly from a native `.hayat` JSON project file.
    pub fn from_document_json(project_json: &str) -> Result<HayatWasmEngine, JsValue> {
        let document = CoreDocument::from_hayat_json(project_json)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        let mut engine = HayatWasmEngine {
            document,
            last_draw_list: None,
            last_import_report: None,
        };
        engine.evaluate()?;
        Ok(engine)
    }

    /// Imports a binary Adobe Photoshop PSD v1 (`8BPS`) file into a Hayat2D document,
    /// auto-meshing every layer and preserving an explicit compatibility loss report.
    pub fn from_psd_bytes(
        psd_bytes: &[u8],
        project_name: &str,
        auto_mesh_density: u32,
    ) -> Result<HayatWasmEngine, JsValue> {
        let (document, report) =
            CoreDocument::from_psd_bytes(psd_bytes, project_name, auto_mesh_density)
                .map_err(|err| JsValue::from_str(&err.to_string()))?;
        let mut engine = HayatWasmEngine {
            document,
            last_draw_list: None,
            last_import_report: Some(report),
        };
        engine.evaluate()?;
        Ok(engine)
    }

    /// Returns JSON PsdImportReport if this engine was imported from a PSD file, else null.
    pub fn last_import_report_json(&self) -> Result<Option<String>, JsValue> {
        match &self.last_import_report {
            Some(report) => serde_json::to_string(report)
                .map(Some)
                .map_err(|err| JsValue::from_str(&err.to_string())),
            None => Ok(None),
        }
    }

    /// Serializes the persisted document state into the canonical versioned native `.hayat` format.
    pub fn serialize_document_json(&self) -> Result<String, JsValue> {
        self.document
            .to_hayat_json()
            .map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Constructs a playable engine handle from a validated `HAYAT2D_RUNTIME` v1 JSON bundle.
    pub fn from_runtime_bundle_json(bundle_json: &str) -> Result<HayatWasmEngine, JsValue> {
        let document = CoreDocument::from_runtime_bundle_json(bundle_json)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        let mut engine = HayatWasmEngine {
            document,
            last_draw_list: None,
            last_import_report: None,
        };
        engine.evaluate()?;
        Ok(engine)
    }

    /// Packages the active rig into a minimal, pruned `HAYAT2D_RUNTIME` v1 JSON bundle for web players.
    pub fn export_runtime_bundle_json(&self) -> Result<String, JsValue> {
        self.document
            .to_runtime_bundle_json()
            .map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Returns JSON RuntimeExportStats for the active rig.
    pub fn runtime_export_stats_json(&self) -> Result<String, JsValue> {
        let stats = self.document.runtime_export_stats();
        serde_json::to_string(&stats).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Returns the stable project identifier owned by this document.
    pub fn project_id(&self) -> String {
        self.document.project_id().to_string()
    }

    /// Returns the persisted document revision counter (unchanged by transient parameter previews).
    pub fn document_revision(&self) -> u32 {
        self.document.document_revision()
    }

    /// Returns JSON array of ParameterSnapshot entries for all 1D parameters in the document.
    pub fn parameters_json(&self) -> Result<String, JsValue> {
        let snapshots = self.document.parameter_snapshots();
        serde_json::to_string(&snapshots).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Returns JSON array of Parameter2DSnapshot entries for all 2D parameters in the document.
    pub fn parameters_2d_json(&self) -> Result<String, JsValue> {
        let snapshots = self.document.parameter_2d_snapshots();
        serde_json::to_string(&snapshots).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Returns JSON array of PhysicsRigSnapshot entries for all spring physics rigs in the document.
    pub fn physics_rigs_json(&self) -> Result<String, JsValue> {
        let snapshots = self.document.physics_rig_snapshots();
        serde_json::to_string(&snapshots).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Returns JSON TimelineSnapshot for the active animation clip, or null if none exists.
    pub fn timeline_json(&self) -> Result<Option<String>, JsValue> {
        match self.document.timeline_snapshot() {
            Some(snap) => serde_json::to_string(&snap)
                .map(Some)
                .map_err(|err| JsValue::from_str(&err.to_string())),
            None => Ok(None),
        }
    }

    /// Returns JSON array of WarpDeformerSnapshot entries for all hierarchical warp cages.
    pub fn warp_deformers_json(&self) -> Result<String, JsValue> {
        let snapshots = self.document.warp_deformer_snapshots();
        serde_json::to_string(&snapshots).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Returns JSON array of ExpressionSnapshot entries for all authored expressions/blend shapes.
    pub fn expressions_json(&self) -> Result<String, JsValue> {
        let snapshots = self.document.expression_snapshots();
        serde_json::to_string(&snapshots).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Sets the transient target weight [0, 1] for an expression (instant or smoothstep fade).
    pub fn set_expression_weight(
        &mut self,
        expression_id: u32,
        weight: f32,
        instant: bool,
    ) -> Result<String, JsValue> {
        let snap = self
            .document
            .set_expression_weight(ExpressionId(expression_id as u64), weight, instant)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()?;
        serde_json::to_string(&snap).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Triggers an expression on/off (optionally exclusively) with smooth fade or instant apply.
    pub fn trigger_expression(
        &mut self,
        expression_id: u32,
        exclusive: bool,
        instant: bool,
    ) -> Result<String, JsValue> {
        let snaps = self
            .document
            .trigger_expression(ExpressionId(expression_id as u64), exclusive, instant)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()?;
        serde_json::to_string(&snaps).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Clears all active expressions back to 0 weight (smooth fade or instant).
    pub fn clear_expressions(&mut self, instant: bool) -> Result<(), JsValue> {
        self.document.clear_expressions(instant);
        self.evaluate()
    }

    /// Returns true when all runtime expression fade transitions have reached their targets.
    pub fn are_expressions_settled(&self) -> bool {
        self.document.are_expressions_settled()
    }

    /// Returns JSON array of TrackingBindingSnapshot entries for all live tracking / lip-sync bindings.
    pub fn tracking_bindings_json(&self) -> Result<String, JsValue> {
        let snapshots = self.document.tracking_binding_snapshots();
        serde_json::to_string(&snapshots).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Returns true when live tracking / audio lip-sync input is currently active.
    pub fn is_live_tracking_enabled(&self) -> bool {
        self.document.is_live_tracking_enabled()
    }

    /// Enables or disables transient live tracking / audio lip-sync input without bumping document_revision.
    pub fn set_live_tracking_enabled(&mut self, enabled: bool) -> Result<(), JsValue> {
        self.document.set_live_tracking_enabled(enabled);
        self.evaluate()
    }

    /// Pushes a normalized LiveTrackingFrame JSON payload into Rust core (enabling live tracking if off)
    /// and re-evaluates the DrawList without mutating persisted document_revision.
    pub fn push_live_tracking_frame_json(&mut self, frame_json: &str) -> Result<(), JsValue> {
        let frame: LiveTrackingFrame =
            serde_json::from_str(frame_json).map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.document
            .push_live_tracking_frame(frame)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()
    }

    /// Immediately clears all live tracking inputs and smoothed envelope outputs back to 0.
    pub fn clear_live_tracking(&mut self) -> Result<(), JsValue> {
        self.document.clear_live_tracking();
        self.evaluate()
    }

    /// Returns true when all live tracking attack/release envelopes have settled.
    pub fn is_tracking_settled(&self) -> bool {
        self.document.is_tracking_settled()
    }

    /// Returns true when all enabled spring physics rigs and expression fades are settled so callers can auto-sleep.
    pub fn is_physics_settled(&self) -> bool {
        self.document.is_physics_settled()
    }

    /// Toggles runtime spring physics evaluation globally without mutating persisted document_revision.
    pub fn set_physics_enabled(&mut self, enabled: bool) -> Result<(), JsValue> {
        self.document.set_physics_enabled(enabled);
        self.evaluate()
    }

    /// Deterministically steps transient timeline playback (optional) and spring physics integration,
    /// then re-evaluates the canonical DrawList. Never bumps document_revision.
    pub fn step_simulation(
        &mut self,
        dt_seconds: f32,
        advance_timeline: bool,
    ) -> Result<(), JsValue> {
        self.document
            .step_simulation(dt_seconds, advance_timeline)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()
    }

    /// Scrubs the active animation clip transiently to `time_seconds` and re-evaluates the DrawList.
    pub fn scrub_timeline(&mut self, time_seconds: f32) -> Result<String, JsValue> {
        let snap = self
            .document
            .scrub_timeline(time_seconds)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()?;
        serde_json::to_string(&snap).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Switches the active runtime animation clip with optional smoothstep crossfade (seconds)
    /// and re-evaluates the DrawList without mutating persisted document_revision.
    pub fn set_active_clip(&mut self, clip_id: u32, crossfade_sec: f32) -> Result<String, JsValue> {
        let snap = self
            .document
            .set_active_clip(ClipId(clip_id as u64), crossfade_sec)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()?;
        serde_json::to_string(&snap).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Stops transient timeline override, resets spring states, and re-evaluates the DrawList.
    pub fn clear_timeline_playback(&mut self) -> Result<(), JsValue> {
        self.document.clear_timeline_playback();
        self.evaluate()
    }

    /// Resets transient spring physics state to equilibrium and re-evaluates the DrawList.
    pub fn reset_physics(&mut self) -> Result<(), JsValue> {
        self.document.reset_physics();
        self.evaluate()
    }

    /// Sets a transient spring physics rig config preview (for live slider dragging) without
    /// mutating persisted document_revision.
    pub fn set_physics_rig_preview(
        &mut self,
        rig_id: u32,
        enabled: bool,
        stiffness: f32,
        damping: f32,
        input_gain: f32,
        velocity_gain: f32,
    ) -> Result<String, JsValue> {
        let snap = self
            .document
            .set_physics_rig_preview(
                PhysicsRigId(rig_id as u64),
                enabled,
                stiffness,
                damping,
                input_gain,
                velocity_gain,
            )
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()?;
        serde_json::to_string(&snap).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Clears a transient spring physics rig config preview and re-evaluates the DrawList.
    pub fn clear_physics_rig_preview(&mut self, rig_id: u32) -> Result<(), JsValue> {
        self.document
            .clear_physics_rig_preview(PhysicsRigId(rig_id as u64));
        self.evaluate()
    }

    /// Returns JSON array of SceneNodeSummary entries for Parts Hierarchy and MCP inspection.
    pub fn scene_nodes_json(&self) -> Result<String, JsValue> {
        let summaries = self.document.scene_nodes_summary();
        serde_json::to_string(&summaries).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Returns JSON HistoryStateSnapshot describing the bounded Undo/Redo stack.
    pub fn history_json(&self) -> Result<String, JsValue> {
        let history = self.document.history_snapshot();
        serde_json::to_string(&history).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Executes a canonical versioned CommandEnvelope through hayat-core's single shared path.
    /// Always returns structured JSON `{ status: "ok", result }` or `{ status: "rejected", rejection }`.
    pub fn apply_command_json(&mut self, envelope_json: &str) -> Result<String, JsValue> {
        let envelope: CommandEnvelope = match serde_json::from_str(envelope_json) {
            Ok(env) => env,
            Err(err) => {
                let response = WasmCommandResponse::Rejected {
                    rejection: CommandRejection::new(
                        hayat_core::CommandErrorCode::ValidationError,
                        format!("invalid command JSON: {err}"),
                    ),
                };
                return serde_json::to_string(&response)
                    .map_err(|ser_err| JsValue::from_str(&ser_err.to_string()));
            }
        };

        let response = match self.document.apply_command(envelope) {
            Ok(result) => {
                self.evaluate()?;
                WasmCommandResponse::Ok { result }
            }
            Err(rejection) => WasmCommandResponse::Rejected { rejection },
        };

        serde_json::to_string(&response).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Applies an atomic, undoable `ReplaceTexture` command passing RGBA pixels as a Uint8Array
    /// rather than serializing large binary pixel arrays through JSON.
    #[allow(clippy::too_many_arguments)]
    pub fn replace_texture_command_json(
        &mut self,
        command_id: &str,
        base_revision: u32,
        actor_label: &str,
        texture_id: u32,
        width: u32,
        height: u32,
        straight_srgb_rgba: &[u8],
    ) -> Result<String, JsValue> {
        let envelope = CommandEnvelope {
            version: hayat_core::COMMAND_SCHEMA_VERSION,
            command_id: command_id.to_string(),
            project_id: self.document.project_id().to_string(),
            base_revision,
            actor: hayat_core::CommandActor::human(actor_label),
            payload: hayat_core::CommandPayload::ReplaceTexture {
                texture_id: TextureId(texture_id as u64),
                width,
                height,
                straight_srgb_rgba: straight_srgb_rgba.to_vec(),
            },
        };

        let response = match self.document.apply_command(envelope) {
            Ok(result) => {
                self.evaluate()?;
                WasmCommandResponse::Ok { result }
            }
            Err(rejection) => WasmCommandResponse::Rejected { rejection },
        };

        serde_json::to_string(&response).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Applies an atomic, undoable `ImportPartLayer` command with binary RGBA bytes and Rust
    /// alpha-contour auto-meshing so Studio can add PNG/WebP artwork layers without JSON bloat.
    #[allow(clippy::too_many_arguments)]
    pub fn import_part_layer_command_json(
        &mut self,
        command_id: &str,
        base_revision: u32,
        actor_label: &str,
        name: &str,
        parent_id: Option<u32>,
        draw_order: i32,
        width: u32,
        height: u32,
        pos_x: f32,
        pos_y: f32,
        target_width: f32,
        opacity: f32,
        visible: bool,
        auto_mesh_density: u32,
        straight_srgb_rgba: &[u8],
    ) -> Result<String, JsValue> {
        let envelope = CommandEnvelope {
            version: hayat_core::COMMAND_SCHEMA_VERSION,
            command_id: command_id.to_string(),
            project_id: self.document.project_id().to_string(),
            base_revision,
            actor: hayat_core::CommandActor::human(actor_label),
            payload: hayat_core::CommandPayload::ImportPartLayer {
                name: name.to_string(),
                parent_id: parent_id.map(|id| NodeId(id as u64)),
                draw_order,
                width,
                height,
                position: [pos_x, pos_y],
                target_width,
                opacity,
                visible,
                auto_mesh_density,
                straight_srgb_rgba: straight_srgb_rgba.to_vec(),
            },
        };

        let response = match self.document.apply_command(envelope) {
            Ok(result) => {
                self.evaluate()?;
                WasmCommandResponse::Ok { result }
            }
            Err(rejection) => WasmCommandResponse::Rejected { rejection },
        };

        serde_json::to_string(&response).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Sets a transient runtime preview value for a 1D parameter and re-evaluates the DrawList.
    /// Does NOT mutate persisted defaults, keyforms, or document revision.
    pub fn set_parameter_preview(&mut self, param_id: u32, value: f32) -> Result<String, JsValue> {
        let snap = self
            .document
            .set_parameter_preview(ParamId(param_id as u64), value)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()?;
        serde_json::to_string(&snap).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Discards the transient preview for a 1D parameter, reverting to its persisted default.
    pub fn discard_parameter_preview(&mut self, param_id: u32) -> Result<String, JsValue> {
        let snap = self
            .document
            .discard_parameter_preview(ParamId(param_id as u64))
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()?;
        serde_json::to_string(&snap).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Commits the current effective parameter value as the persisted default in the document.
    pub fn commit_parameter_default(&mut self, param_id: u32) -> Result<String, JsValue> {
        let snap = self
            .document
            .commit_parameter_default(ParamId(param_id as u64))
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()?;
        serde_json::to_string(&snap).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Persists the current evaluated deformation at the effective value as an authored keyform.
    pub fn commit_parameter_keyform(&mut self, param_id: u32) -> Result<String, JsValue> {
        let snap = self
            .document
            .commit_parameter_keyform(ParamId(param_id as u64))
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()?;
        serde_json::to_string(&snap).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Sets a transient runtime preview (x, y) for a 2D parameter and re-evaluates the DrawList.
    pub fn set_parameter_2d_preview(
        &mut self,
        param_id: u32,
        x: f32,
        y: f32,
    ) -> Result<String, JsValue> {
        let snap = self
            .document
            .set_parameter_2d_preview(Param2DId(param_id as u64), x, y)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()?;
        serde_json::to_string(&snap).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Discards the transient runtime preview for a 2D parameter, restoring persisted defaults.
    pub fn discard_parameter_2d_preview(&mut self, param_id: u32) -> Result<String, JsValue> {
        let snap = self
            .document
            .discard_parameter_2d_preview(Param2DId(param_id as u64))
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()?;
        serde_json::to_string(&snap).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Picks the closest evaluated mesh vertex on `node_id` within `max_world_dist` of `(world_x, world_y)`.
    pub fn pick_vertex_at_world(
        &self,
        node_id: u32,
        world_x: f32,
        world_y: f32,
        max_world_dist: f32,
    ) -> Result<Option<u32>, JsValue> {
        let picked = self
            .document
            .pick_vertex_at_world(NodeId(node_id as u64), [world_x, world_y], max_world_dist)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        Ok(picked.map(|idx| idx as u32))
    }

    /// Sets a live world-space drag preview for sculpting a mesh vertex (with optional soft-brush radius).
    pub fn set_sculpt_preview_vertex(
        &mut self,
        node_id: u32,
        vertex_index: u32,
        world_x: f32,
        world_y: f32,
        brush_radius: Option<f32>,
    ) -> Result<(), JsValue> {
        self.document
            .set_sculpt_preview_vertex(
                NodeId(node_id as u64),
                vertex_index as usize,
                [world_x, world_y],
                brush_radius.unwrap_or(0.0),
            )
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()
    }

    /// Clears any active transient vertex drag preview and re-evaluates the DrawList.
    pub fn clear_sculpt_preview(&mut self) -> Result<(), JsValue> {
        self.document.clear_sculpt_preview();
        self.evaluate()
    }

    /// Picks the closest evaluated Warp Deformer handle within `max_world_dist` of `(world_x, world_y)`.
    pub fn pick_warp_handle_at_world(
        &self,
        deformer_id: u32,
        world_x: f32,
        world_y: f32,
        max_world_dist: f32,
    ) -> Result<Option<u32>, JsValue> {
        let picked = self
            .document
            .pick_warp_handle_at_world(
                WarpDeformerId(deformer_id as u64),
                [world_x, world_y],
                max_world_dist,
            )
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        Ok(picked.map(|idx| idx as u32))
    }

    /// Sets a live world-space drag preview for a Warp Deformer handle (with optional soft-brush radius).
    pub fn set_warp_handle_preview(
        &mut self,
        deformer_id: u32,
        handle_index: u32,
        world_x: f32,
        world_y: f32,
        brush_radius: Option<f32>,
    ) -> Result<(), JsValue> {
        self.document
            .set_warp_handle_preview(
                WarpDeformerId(deformer_id as u64),
                handle_index as usize,
                [world_x, world_y],
                brush_radius.unwrap_or(0.0),
            )
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()
    }

    /// Clears any active transient Warp Deformer handle preview and re-evaluates the DrawList.
    pub fn clear_warp_preview(&mut self) -> Result<(), JsValue> {
        self.document.clear_warp_preview();
        self.evaluate()
    }

    /// Validates a candidate custom mesh through hayat-core without JS math duplication.
    pub fn validate_mesh(
        &self,
        mesh_id: u32,
        positions: &[f32],
        uvs: &[f32],
        indices: &[u32],
    ) -> Result<f32, JsValue> {
        if positions.len() % 2 != 0 || uvs.len() % 2 != 0 {
            return Err(JsValue::from_str(
                "positions and uvs must contain an even number of f32 coordinates",
            ));
        }
        let pos_pairs: Vec<[f32; 2]> = positions.chunks_exact(2).map(|c| [c[0], c[1]]).collect();
        let uv_pairs: Vec<[f32; 2]> = uvs.chunks_exact(2).map(|c| [c[0], c[1]]).collect();
        let mesh = MeshRestData::new(MeshId(mesh_id as u64), pos_pairs, uv_pairs, indices.to_vec())
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        Ok(mesh.signed_rest_area())
    }

    /// Updates a node's canonical 2D transform (radians CCW, column-vector T*R*S).
    pub fn set_node_transform(
        &mut self,
        node_id: u32,
        tx: f32,
        ty: f32,
        rotation_rad: f32,
        sx: f32,
        sy: f32,
    ) -> Result<(), JsValue> {
        self.document
            .set_node_transform(
                NodeId(node_id as u64),
                Transform2D::new([tx, ty], rotation_rad, [sx, sy]),
            )
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()
    }

    /// Updates a node's linear coverage opacity in [0.0, 1.0].
    pub fn set_node_opacity(&mut self, node_id: u32, opacity: f32) -> Result<(), JsValue> {
        self.document
            .set_node_opacity(NodeId(node_id as u64), opacity)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()
    }

    /// Sets a transient runtime opacity preview in [0.0, 1.0] without bumping document_revision.
    pub fn set_node_opacity_preview(&mut self, node_id: u32, opacity: f32) -> Result<(), JsValue> {
        self.document
            .set_node_opacity_preview(NodeId(node_id as u64), opacity)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()
    }

    /// Clears a transient opacity preview for `node_id` and re-evaluates the DrawList.
    pub fn clear_node_opacity_preview(&mut self, node_id: u32) -> Result<(), JsValue> {
        self.document
            .clear_node_opacity_preview(NodeId(node_id as u64));
        self.evaluate()
    }

    /// Evaluates the document into an immutable DrawList snapshot owned inside WASM.
    pub fn evaluate(&mut self) -> Result<(), JsValue> {
        let draw_list = self
            .document
            .evaluate_draw_list()
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.last_draw_list = Some(draw_list);
        Ok(())
    }

    /// Returns JSON metadata for the canonical CoordinateConventions of the evaluated DrawList.
    pub fn conventions_json(&self) -> Result<String, JsValue> {
        let dl = self
            .last_draw_list
            .as_ref()
            .ok_or_else(|| JsValue::from_str("draw list not evaluated"))?;
        serde_json::to_string(&dl.conventions)
            .map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Number of draw items in the evaluated DrawList.
    pub fn draw_item_count(&self) -> usize {
        self.last_draw_list
            .as_ref()
            .map(|dl| dl.items.len())
            .unwrap_or(0)
    }

    /// JSON metadata for draw item at `index`. Geometry buffers are retrieved via typed-array copies.
    pub fn draw_item_meta_json(&self, index: usize) -> Result<String, JsValue> {
        let item = self.get_item(index)?;
        Self::serialize_draw_item_meta(item)
    }

    /// Copied Float32Array of evaluated canonical XY positions [x0, y0, x1, y1, ...].
    pub fn copy_draw_item_positions(&self, index: usize) -> Result<Vec<f32>, JsValue> {
        Ok(self.get_item(index)?.positions.clone())
    }

    /// Copied Float32Array of canonical top-left UVs [u0, v0, u1, v1, ...].
    pub fn copy_draw_item_uvs(&self, index: usize) -> Result<Vec<f32>, JsValue> {
        Ok(self.get_item(index)?.uvs.clone())
    }

    /// Copied Uint32Array of authored triangle indices.
    pub fn copy_draw_item_indices(&self, index: usize) -> Result<Vec<u32>, JsValue> {
        Ok(self.get_item(index)?.indices.clone())
    }

    /// Copied Float32Array of column-major 4x4 world matrix.
    pub fn copy_draw_item_world_matrix(&self, index: usize) -> Result<Vec<f32>, JsValue> {
        Ok(self.get_item(index)?.world_matrix.to_vec())
    }

    /// Number of hidden mask-only source items referenced by active clipping masks.
    pub fn mask_only_item_count(&self) -> usize {
        self.last_draw_list
            .as_ref()
            .map(|dl| dl.mask_only_items.len())
            .unwrap_or(0)
    }

    /// JSON metadata for hidden mask-only source item at `index`.
    pub fn mask_only_item_meta_json(&self, index: usize) -> Result<String, JsValue> {
        let item = self.get_mask_only_item(index)?;
        Self::serialize_draw_item_meta(item)
    }

    /// Copied Float32Array of evaluated canonical XY positions for hidden mask-only source item.
    pub fn copy_mask_only_item_positions(&self, index: usize) -> Result<Vec<f32>, JsValue> {
        Ok(self.get_mask_only_item(index)?.positions.clone())
    }

    /// Copied Float32Array of canonical top-left UVs for hidden mask-only source item.
    pub fn copy_mask_only_item_uvs(&self, index: usize) -> Result<Vec<f32>, JsValue> {
        Ok(self.get_mask_only_item(index)?.uvs.clone())
    }

    /// Copied Uint32Array of authored triangle indices for hidden mask-only source item.
    pub fn copy_mask_only_item_indices(&self, index: usize) -> Result<Vec<u32>, JsValue> {
        Ok(self.get_mask_only_item(index)?.indices.clone())
    }

    /// Copied Float32Array of column-major 4x4 world matrix for hidden mask-only source item.
    pub fn copy_mask_only_item_world_matrix(&self, index: usize) -> Result<Vec<f32>, JsValue> {
        Ok(self.get_mask_only_item(index)?.world_matrix.to_vec())
    }

    /// Returns JSON texture dimensions and byte length for a TextureId.
    pub fn texture_meta_json(&self, texture_id: u32) -> Result<String, JsValue> {
        let tex = self
            .document
            .texture(TextureId(texture_id as u64))
            .ok_or_else(|| JsValue::from_str(&format!("unknown texture id {texture_id}")))?;
        let meta = TextureMeta {
            texture_id: tex.id.0,
            width: tex.width,
            height: tex.height,
            byte_length: tex.straight_srgb_rgba.len(),
        };
        serde_json::to_string(&meta).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Copied Uint8Array of straight-alpha 8-bit sRGB RGBA source pixels.
    pub fn copy_texture_rgba(&self, texture_id: u32) -> Result<Vec<u8>, JsValue> {
        let tex = self
            .document
            .texture(TextureId(texture_id as u64))
            .ok_or_else(|| JsValue::from_str(&format!("unknown texture id {texture_id}")))?;
        Ok(tex.straight_srgb_rgba.clone())
    }

    fn serialize_draw_item_meta(item: &hayat_core::DrawItem) -> Result<String, JsValue> {
        let meta = DrawItemMeta {
            node_id: item.node_id.0,
            node_name: item.node_name.clone(),
            mesh_id: item.mesh_id.0,
            texture_id: item.texture_id.0,
            draw_order: item.draw_order,
            vertex_count: item.positions.len() / 2,
            index_count: item.indices.len(),
            linear_tint: item.linear_tint,
            opacity: item.opacity,
            rest_signed_area: item.rest_signed_area,
            evaluated_signed_area: item.evaluated_signed_area,
            blend_mode: item.blend_mode,
            mask_mode: item.mask_mode,
            mask_threshold: item.mask_threshold,
            mask_source_ids: item.mask_source_ids.iter().map(|id| id.0).collect(),
        };
        serde_json::to_string(&meta).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    fn get_item(&self, index: usize) -> Result<&hayat_core::DrawItem, JsValue> {
        let dl = self
            .last_draw_list
            .as_ref()
            .ok_or_else(|| JsValue::from_str("draw list not evaluated"))?;
        dl.items
            .get(index)
            .ok_or_else(|| JsValue::from_str(&format!("draw item index {index} out of bounds")))
    }

    fn get_mask_only_item(&self, index: usize) -> Result<&hayat_core::DrawItem, JsValue> {
        let dl = self
            .last_draw_list
            .as_ref()
            .ok_or_else(|| JsValue::from_str("draw list not evaluated"))?;
        dl.mask_only_items.get(index).ok_or_else(|| {
            JsValue::from_str(&format!("mask-only item index {index} out of bounds"))
        })
    }
}
