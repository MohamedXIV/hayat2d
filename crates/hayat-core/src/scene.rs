use crate::command::{
    CommandActor, CommandApplyResult, CommandEnvelope, CommandErrorCode, CommandHistoryEntry,
    CommandPayload, CommandRejection, HistoryStateSnapshot, VertexSculptEdit,
    COMMAND_SCHEMA_VERSION, DEFAULT_MAX_UNDO_DEPTH, MAX_IDEMPOTENCY_CACHE_ENTRIES,
};
use crate::draw_list::{
    BlendMode, CoordinateConventions, DrawItem, DrawList, MaskMode, DEFAULT_MASK_THRESHOLD,
    MAX_MASK_THRESHOLD, MIN_MASK_THRESHOLD,
};
use crate::error::CoreError;
use crate::expression::{
    Expression, ExpressionBlendMode, ExpressionNodeOpacityEntry, ExpressionParam1DEntry,
    ExpressionParam2DEntry, ExpressionRuntimeState, ExpressionSnapshot, EXPRESSION_WEIGHT_EPSILON,
};
use crate::ids::{
    ClipId, ExpressionId, MeshId, NodeId, Param2DId, ParamId, PhysicsRigId, TextureId,
    TrackingBindingId, WarpDeformerId,
};
use crate::math::{
    compose_world_matrix, signed_triangle_area_2d, transform_point_2d, Transform2D,
};
use crate::mesh::MeshRestData;
use crate::param::{Parameter1D, ParameterSnapshot};
use crate::param2d::{
    remap_parameter2d_mesh_bindings, Parameter2D, Parameter2DSnapshot, TransformDelta2D,
};
use crate::physics::{
    PhysicsDriverSource, PhysicsRigSnapshot, SpringPhysicsRig, SpringRuntimeState,
};
use crate::timeline::{
    AnimationClip, AnimationClipSummary, TimelineEasing, TimelineKeyframe, TimelineSnapshot,
    TimelineTarget, TimelineTrack, TimelineTrackSnapshot, MAX_CLIP_CROSSFADE_SEC,
};
use crate::tracking::{
    LiveTrackingFrame, TrackingBinding, TrackingBindingRuntimeState, TrackingBindingSnapshot,
    TrackingChannel, TrackingTarget, TRACKING_SETTLE_EPSILON,
};
use crate::warp::{
    max_offset_norm, mirror_lattice_offsets, nearest_knot_index, soft_brush_weight,
    WarpBindingTarget, WarpDeformer, WarpDeformerSnapshot, WarpHandleEdit, WarpKeyform1D,
    WarpMirrorAxis, WarpParam1DBinding, WarpParam1DBindingSummary, WarpParam2DBinding,
    WarpParam2DBindingSummary,
};
use glam::Mat4;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet, VecDeque};
use std::sync::Arc;

pub const DEFAULT_PROJECT_ID: &str = "hayat-local-demo";
pub const MAX_TEXTURE_DIMENSION: u32 = 4096;

fn default_true() -> bool {
    true
}

fn default_mask_threshold() -> f32 {
    DEFAULT_MASK_THRESHOLD
}

/// Source texture asset preserved in straight (unassociated) 8-bit sRGB RGBA.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TextureAsset {
    pub id: TextureId,
    pub width: u32,
    pub height: u32,
    pub straight_srgb_rgba: Vec<u8>,
}

impl TextureAsset {
    pub fn new(
        id: TextureId,
        width: u32,
        height: u32,
        straight_srgb_rgba: Vec<u8>,
    ) -> Result<Self, CoreError> {
        if width == 0 || height == 0 {
            return Err(CoreError::InvalidTextureDimensions {
                texture_id: id,
                width,
                height,
            });
        }
        if width > MAX_TEXTURE_DIMENSION || height > MAX_TEXTURE_DIMENSION {
            return Err(CoreError::TextureTooLarge {
                texture_id: id,
                width,
                height,
                max_dimension: MAX_TEXTURE_DIMENSION,
            });
        }
        let expected = (width as usize)
            .checked_mul(height as usize)
            .and_then(|px| px.checked_mul(4))
            .ok_or(CoreError::InvalidTextureDimensions {
                texture_id: id,
                width,
                height,
            })?;
        if straight_srgb_rgba.len() != expected {
            return Err(CoreError::InvalidTextureByteLength {
                texture_id: id,
                expected,
                actual: straight_srgb_rgba.len(),
            });
        }
        Ok(Self {
            id,
            width,
            height,
            straight_srgb_rgba,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SceneNode {
    pub id: NodeId,
    pub name: String,
    pub parent_id: Option<NodeId>,
    pub mesh_id: MeshId,
    pub texture_id: TextureId,
    pub transform: Transform2D,
    pub draw_order: i32,
    pub linear_tint: [f32; 3],
    pub opacity: f32,
    #[serde(default = "default_true")]
    pub visible: bool,
    #[serde(default)]
    pub blend_mode: BlendMode,
    #[serde(default)]
    pub mask_mode: MaskMode,
    #[serde(default = "default_mask_threshold")]
    pub mask_threshold: f32,
    #[serde(default)]
    pub mask_source_ids: Vec<NodeId>,
}

impl SceneNode {
    pub fn validate(&self) -> Result<(), CoreError> {
        let trimmed = self.name.trim();
        if trimmed.is_empty() || trimmed.len() > 64 {
            return Err(CoreError::EmptyNodeName { node_id: self.id });
        }
        self.transform.validate()?;
        if !self.opacity.is_finite() || self.opacity < 0.0 || self.opacity > 1.0 {
            return Err(CoreError::InvalidOpacity {
                node_id: self.id,
                opacity: self.opacity,
            });
        }
        for c in self.linear_tint {
            if !c.is_finite() || c < 0.0 {
                return Err(CoreError::InvalidTint { node_id: self.id });
            }
        }
        if !self.mask_threshold.is_finite()
            || self.mask_threshold < MIN_MASK_THRESHOLD
            || self.mask_threshold > MAX_MASK_THRESHOLD
        {
            return Err(CoreError::InvalidMaskThreshold {
                node_id: self.id,
                threshold: self.mask_threshold,
            });
        }
        if self.mask_source_ids.contains(&self.id) {
            return Err(CoreError::SelfMasking { node_id: self.id });
        }
        Ok(())
    }
}

/// Read-only metadata snapshot for a scene node used by Studio Parts Hierarchy and MCP inspection.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SceneNodeSummary {
    pub node_id: u64,
    pub name: String,
    pub parent_id: Option<u64>,
    pub mesh_id: u64,
    pub texture_id: u64,
    pub texture_width: u32,
    pub texture_height: u32,
    pub draw_order: i32,
    pub transform: Transform2D,
    pub world_translation: [f32; 2],
    pub opacity: f32,
    pub visible: bool,
    pub effective_visible: bool,
    pub vertex_count: usize,
    pub triangle_count: usize,
    pub blend_mode: BlendMode,
    pub mask_mode: MaskMode,
    pub mask_threshold: f32,
    pub mask_source_ids: Vec<u64>,
}

#[derive(Debug, Clone)]
struct PersistedSnapshot {
    textures: BTreeMap<TextureId, Arc<TextureAsset>>,
    meshes: BTreeMap<MeshId, MeshRestData>,
    nodes: BTreeMap<NodeId, SceneNode>,
    parameters: BTreeMap<ParamId, Parameter1D>,
    parameters_2d: BTreeMap<Param2DId, Parameter2D>,
    physics_rigs: BTreeMap<PhysicsRigId, SpringPhysicsRig>,
    animation_clips: BTreeMap<ClipId, AnimationClip>,
    warp_deformers: BTreeMap<WarpDeformerId, WarpDeformer>,
    expressions: BTreeMap<ExpressionId, Expression>,
    tracking_bindings: BTreeMap<TrackingBindingId, TrackingBinding>,
}

#[derive(Debug, Clone)]
struct UndoRecord {
    entry: CommandHistoryEntry,
    before: PersistedSnapshot,
    after: PersistedSnapshot,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct PhysicsRigPreview {
    enabled: bool,
    stiffness: f32,
    damping: f32,
    input_gain: f32,
    velocity_gain: f32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct ClipBlendState {
    from_clip_id: ClipId,
    from_time: f32,
    elapsed: f32,
    duration: f32,
}

/// Canonical Hayat2D document owning stable resources, scene nodes, persisted 1D & 2D
/// parameters, spring physics rigs, keyframe animation clips (`document_revision`), separated
/// transient runtime simulation/preview state, and canonical shared command/undo history.
#[derive(Debug, Clone)]
pub struct CoreDocument {
    project_id: String,
    textures: BTreeMap<TextureId, Arc<TextureAsset>>,
    meshes: BTreeMap<MeshId, MeshRestData>,
    nodes: BTreeMap<NodeId, SceneNode>,
    parameters: BTreeMap<ParamId, Parameter1D>,
    parameters_2d: BTreeMap<Param2DId, Parameter2D>,
    physics_rigs: BTreeMap<PhysicsRigId, SpringPhysicsRig>,
    physics_states: BTreeMap<PhysicsRigId, SpringRuntimeState>,
    physics_enabled: bool,
    animation_clips: BTreeMap<ClipId, AnimationClip>,
    warp_deformers: BTreeMap<WarpDeformerId, WarpDeformer>,
    expressions: BTreeMap<ExpressionId, Expression>,
    expression_states: BTreeMap<ExpressionId, ExpressionRuntimeState>,
    tracking_bindings: BTreeMap<TrackingBindingId, TrackingBinding>,
    tracking_states: BTreeMap<TrackingBindingId, TrackingBindingRuntimeState>,
    live_tracking_enabled: bool,
    live_tracking_frame: LiveTrackingFrame,
    active_clip_id: Option<ClipId>,
    timeline_time: f32,
    timeline_active: bool,
    clip_blend: Option<ClipBlendState>,
    preview_parameters: BTreeMap<ParamId, f32>,
    preview_parameters_2d: BTreeMap<Param2DId, [f32; 2]>,
    preview_node_opacities: BTreeMap<NodeId, f32>,
    preview_physics_configs: BTreeMap<PhysicsRigId, PhysicsRigPreview>,
    sculpt_preview: Option<(NodeId, usize, [f32; 2], f32)>,
    warp_preview: Option<(WarpDeformerId, usize, [f32; 2], f32)>,
    document_revision: u32,
    max_undo_depth: usize,
    undo_stack: VecDeque<UndoRecord>,
    redo_stack: Vec<UndoRecord>,
    idempotency_cache: BTreeMap<String, CommandApplyResult>,
    idempotency_order: VecDeque<String>,
    next_entry_id: u64,
}

impl Default for CoreDocument {
    fn default() -> Self {
        Self {
            project_id: DEFAULT_PROJECT_ID.to_string(),
            textures: BTreeMap::new(),
            meshes: BTreeMap::new(),
            nodes: BTreeMap::new(),
            parameters: BTreeMap::new(),
            parameters_2d: BTreeMap::new(),
            physics_rigs: BTreeMap::new(),
            physics_states: BTreeMap::new(),
            physics_enabled: true,
            animation_clips: BTreeMap::new(),
            warp_deformers: BTreeMap::new(),
            expressions: BTreeMap::new(),
            expression_states: BTreeMap::new(),
            tracking_bindings: BTreeMap::new(),
            tracking_states: BTreeMap::new(),
            live_tracking_enabled: false,
            live_tracking_frame: LiveTrackingFrame::default(),
            active_clip_id: None,
            timeline_time: 0.0,
            timeline_active: false,
            clip_blend: None,
            preview_parameters: BTreeMap::new(),
            preview_parameters_2d: BTreeMap::new(),
            preview_node_opacities: BTreeMap::new(),
            preview_physics_configs: BTreeMap::new(),
            sculpt_preview: None,
            warp_preview: None,
            document_revision: 1,
            max_undo_depth: DEFAULT_MAX_UNDO_DEPTH,
            undo_stack: VecDeque::new(),
            redo_stack: Vec::new(),
            idempotency_cache: BTreeMap::new(),
            idempotency_order: VecDeque::new(),
            next_entry_id: 1,
        }
    }
}

impl CoreDocument {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn project_id(&self) -> &str {
        &self.project_id
    }

    pub fn set_project_id(&mut self, project_id: impl Into<String>) {
        let next = project_id.into();
        if !next.trim().is_empty() {
            self.project_id = next;
        }
    }

    pub fn max_undo_depth(&self) -> usize {
        self.max_undo_depth
    }

    pub fn set_max_undo_depth(&mut self, max_depth: usize) {
        self.max_undo_depth = max_depth.max(1);
        while self.undo_stack.len() > self.max_undo_depth {
            self.undo_stack.pop_front();
        }
    }

    pub fn document_revision(&self) -> u32 {
        self.document_revision
    }

    pub(crate) fn set_document_revision_internal(&mut self, rev: u32) {
        self.document_revision = rev.max(1);
    }

    pub fn textures_iter(&self) -> impl Iterator<Item = &TextureAsset> {
        self.textures.values().map(|arc| arc.as_ref())
    }

    /// Imports a binary Adobe Photoshop PSD v1 (`8BPS`) document into a canonical Hayat2D
    /// CoreDocument with alpha-contour auto-meshed parts and an explicit loss report.
    pub fn from_psd_bytes(
        bytes: &[u8],
        project_name: &str,
        auto_mesh_density: u32,
    ) -> Result<(Self, crate::psd::PsdImportReport), CoreError> {
        crate::psd::import_psd_document(bytes, project_name, auto_mesh_density)
    }

    fn next_texture_id(&self) -> TextureId {
        TextureId(
            self.textures
                .keys()
                .map(|id| id.0)
                .max()
                .unwrap_or(0)
                .saturating_add(1),
        )
    }

    fn next_mesh_id(&self) -> MeshId {
        MeshId(
            self.meshes
                .keys()
                .map(|id| id.0)
                .max()
                .unwrap_or(0)
                .saturating_add(1),
        )
    }

    fn next_node_id(&self) -> NodeId {
        NodeId(
            self.nodes
                .keys()
                .map(|id| id.0)
                .max()
                .unwrap_or(0)
                .saturating_add(1),
        )
    }

    /// Runs the Rust alpha-contour auto-mesher on an existing node's texture while preserving
    /// its full UV world bounds and smoothly remapping any bound 1D parameter keyforms.
    pub fn auto_mesh_node(
        &mut self,
        node_id: NodeId,
        options: crate::automesher::AutoMeshOptions,
    ) -> Result<crate::automesher::AutoMeshStats, CoreError> {
        let node = self
            .nodes
            .get(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        let mesh_id = node.mesh_id;
        let texture_id = node.texture_id;

        let old_mesh = self
            .meshes
            .get(&mesh_id)
            .ok_or(CoreError::UnknownMesh { mesh_id })?
            .clone();
        let texture = self
            .textures
            .get(&texture_id)
            .ok_or(CoreError::UnknownTexture { texture_id })?
            .clone();

        let full_rect = crate::automesher::MeshWorldRect::from_existing_mesh(&old_mesh);
        let output = crate::automesher::generate_alpha_mesh(mesh_id, &texture, full_rect, options)?;

        // Remap any 1D and 2D mesh bindings on this node so animations keep working cleanly!
        for param in self.parameters.values_mut() {
            if param.node_id == node_id {
                crate::automesher::remap_parameter_to_new_mesh(param, &old_mesh, &output.mesh);
            }
        }
        for param2d in self.parameters_2d.values_mut() {
            remap_parameter2d_mesh_bindings(param2d, node_id, &old_mesh, &output.mesh);
        }

        self.meshes.insert(mesh_id, output.mesh);
        Ok(output.stats)
    }

    /// Creates a new textured, auto-meshed SceneNode layer atomically inside this document.
    #[allow(clippy::too_many_arguments)]
    pub fn import_part_layer(
        &mut self,
        name: String,
        parent_id: Option<NodeId>,
        draw_order: i32,
        width: u32,
        height: u32,
        position: [f32; 2],
        target_width: f32,
        opacity: f32,
        visible: bool,
        auto_mesh_density: u32,
        straight_srgb_rgba: Vec<u8>,
    ) -> Result<(NodeId, crate::automesher::AutoMeshStats), CoreError> {
        let trimmed = name.trim();
        let next_nid = self.next_node_id();
        if trimmed.is_empty() || trimmed.len() > 64 {
            return Err(CoreError::EmptyNodeName { node_id: next_nid });
        }
        if !target_width.is_finite() || target_width <= 0.01 || target_width > 20.0 {
            return Err(CoreError::NonFiniteValue {
                field: "import.target_width",
            });
        }
        if !position[0].is_finite() || !position[1].is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "import.position",
            });
        }
        if !opacity.is_finite() || !(0.0..=1.0).contains(&opacity) {
            return Err(CoreError::InvalidOpacity {
                node_id: next_nid,
                opacity,
            });
        }

        let tex_id = self.next_texture_id();
        let mesh_id = self.next_mesh_id();
        let texture = TextureAsset::new(tex_id, width, height, straight_srgb_rgba)?;
        let aspect = (height as f32) / (width as f32);
        let world_rect = crate::automesher::MeshWorldRect::centered(
            target_width,
            target_width * aspect,
        );
        let auto = crate::automesher::generate_alpha_mesh(
            mesh_id,
            &texture,
            world_rect,
            crate::automesher::AutoMeshOptions {
                density: auto_mesh_density,
                ..crate::automesher::AutoMeshOptions::default()
            },
        )?;

        self.add_texture(texture)?;
        self.add_mesh(auto.mesh)?;
        self.add_node(SceneNode {
            id: next_nid,
            name: trimmed.to_string(),
            parent_id,
            mesh_id,
            texture_id: tex_id,
            transform: Transform2D::new(position, 0.0, [1.0, 1.0]),
            draw_order,
            linear_tint: [1.0, 1.0, 1.0],
            opacity,
            visible,
            blend_mode: BlendMode::Normal,
            mask_mode: MaskMode::None,
            mask_threshold: DEFAULT_MASK_THRESHOLD,
            mask_source_ids: Vec::new(),
        })?;
        Ok((next_nid, auto.stats))
    }

    pub fn meshes_iter(&self) -> impl Iterator<Item = &MeshRestData> {
        self.meshes.values()
    }

    pub fn nodes_iter(&self) -> impl Iterator<Item = &SceneNode> {
        self.nodes.values()
    }

    pub fn parameters_iter(&self) -> impl Iterator<Item = &Parameter1D> {
        self.parameters.values()
    }

    pub fn parameters_2d_iter(&self) -> impl Iterator<Item = &Parameter2D> {
        self.parameters_2d.values()
    }

    pub fn physics_rigs_iter(&self) -> impl Iterator<Item = &SpringPhysicsRig> {
        self.physics_rigs.values()
    }

    pub fn animation_clips_iter(&self) -> impl Iterator<Item = &AnimationClip> {
        self.animation_clips.values()
    }

    pub fn warp_deformers_iter(&self) -> impl Iterator<Item = &WarpDeformer> {
        self.warp_deformers.values()
    }

    pub fn warp_deformer(&self, id: WarpDeformerId) -> Option<&WarpDeformer> {
        self.warp_deformers.get(&id)
    }

    pub fn expressions_iter(&self) -> impl Iterator<Item = &Expression> {
        self.expressions.values()
    }

    pub fn expression(&self, id: ExpressionId) -> Option<&Expression> {
        self.expressions.get(&id)
    }

    fn next_expression_id(&self) -> ExpressionId {
        ExpressionId(
            self.expressions
                .keys()
                .map(|id| id.0)
                .max()
                .unwrap_or(0)
                .saturating_add(1),
        )
    }

    fn validate_expression_refs(&self, expr: &Expression) -> Result<(), CoreError> {
        expr.validate()?;
        for e in &expr.param_1d_entries {
            if !self.parameters.contains_key(&e.param_id) {
                return Err(CoreError::UnknownParameter {
                    param_id: e.param_id,
                });
            }
        }
        for e in &expr.param_2d_entries {
            if !self.parameters_2d.contains_key(&e.param_id) {
                return Err(CoreError::UnknownParameter2D {
                    param_id: e.param_id,
                });
            }
        }
        for e in &expr.node_opacity_entries {
            if !self.nodes.contains_key(&e.node_id) {
                return Err(CoreError::UnknownNode { node_id: e.node_id });
            }
        }
        Ok(())
    }

    pub fn add_expression(&mut self, mut expr: Expression) -> Result<(), CoreError> {
        expr.name = expr.name.trim().to_string();
        self.validate_expression_refs(&expr)?;
        if self.expressions.contains_key(&expr.id) {
            return Err(CoreError::DuplicateId {
                kind: "expression",
                id: expr.id.0,
            });
        }
        let id = expr.id;
        self.expressions.insert(id, expr);
        self.expression_states.entry(id).or_default();
        Ok(())
    }

    pub fn create_expression(
        &mut self,
        name: String,
        fade_in_sec: f32,
        fade_out_sec: f32,
        param_1d_entries: Vec<ExpressionParam1DEntry>,
        param_2d_entries: Vec<ExpressionParam2DEntry>,
        node_opacity_entries: Vec<ExpressionNodeOpacityEntry>,
    ) -> Result<ExpressionSnapshot, CoreError> {
        let id = self.next_expression_id();
        let expr = Expression {
            id,
            name: name.trim().to_string(),
            fade_in_sec,
            fade_out_sec,
            param_1d_entries,
            param_2d_entries,
            node_opacity_entries,
        };
        self.add_expression(expr)?;
        self.expression_snapshot(id)
    }

    pub fn update_expression(
        &mut self,
        expression_id: ExpressionId,
        name: String,
        fade_in_sec: f32,
        fade_out_sec: f32,
        param_1d_entries: Vec<ExpressionParam1DEntry>,
        param_2d_entries: Vec<ExpressionParam2DEntry>,
        node_opacity_entries: Vec<ExpressionNodeOpacityEntry>,
    ) -> Result<ExpressionSnapshot, CoreError> {
        if !self.expressions.contains_key(&expression_id) {
            return Err(CoreError::UnknownExpression { expression_id });
        }
        let updated = Expression {
            id: expression_id,
            name: name.trim().to_string(),
            fade_in_sec,
            fade_out_sec,
            param_1d_entries,
            param_2d_entries,
            node_opacity_entries,
        };
        self.validate_expression_refs(&updated)?;
        self.expressions.insert(expression_id, updated);
        self.expression_snapshot(expression_id)
    }

    pub fn delete_expression(&mut self, expression_id: ExpressionId) -> Result<String, CoreError> {
        let removed = self
            .expressions
            .remove(&expression_id)
            .ok_or(CoreError::UnknownExpression { expression_id })?;
        self.expression_states.remove(&expression_id);
        Ok(removed.name)
    }

    /// Sets the transient target weight `[0.0, 1.0]` for an expression without bumping `document_revision`.
    /// When `instant` is false, `step_simulation(dt, ...)` smoothly fades using `fade_in_sec` / `fade_out_sec`.
    pub fn set_expression_weight(
        &mut self,
        expression_id: ExpressionId,
        weight: f32,
        instant: bool,
    ) -> Result<ExpressionSnapshot, CoreError> {
        if !weight.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "expression.weight",
            });
        }
        let expr = self
            .expressions
            .get(&expression_id)
            .ok_or(CoreError::UnknownExpression { expression_id })?;
        let fade_in = expr.fade_in_sec;
        let fade_out = expr.fade_out_sec;
        let state = self.expression_states.entry(expression_id).or_default();
        state.set_target(weight, fade_in, fade_out, instant);
        self.expression_snapshot(expression_id)
    }

    /// Triggers a single expression exclusively (fading out all others) or toggles it off if already active.
    pub fn trigger_expression(
        &mut self,
        expression_id: ExpressionId,
        exclusive: bool,
        instant: bool,
    ) -> Result<Vec<ExpressionSnapshot>, CoreError> {
        if !self.expressions.contains_key(&expression_id) {
            return Err(CoreError::UnknownExpression { expression_id });
        }
        let currently_active = self
            .expression_states
            .get(&expression_id)
            .map(|s| s.target_weight > 0.5)
            .unwrap_or(false);
        let next_target = if currently_active { 0.0 } else { 1.0 };

        let ids_fades: Vec<(ExpressionId, f32, f32)> = self
            .expressions
            .values()
            .map(|e| (e.id, e.fade_in_sec, e.fade_out_sec))
            .collect();

        for (id, fade_in, fade_out) in ids_fades {
            if id == expression_id {
                let st = self.expression_states.entry(id).or_default();
                st.set_target(next_target, fade_in, fade_out, instant);
            } else if exclusive && next_target > 0.5 {
                let st = self.expression_states.entry(id).or_default();
                st.set_target(0.0, fade_in, fade_out, instant);
            }
        }
        Ok(self.expression_snapshots())
    }

    /// Clears all active expression weights smoothly (or immediately when `instant` is true).
    pub fn clear_expressions(&mut self, instant: bool) {
        let ids_fades: Vec<(ExpressionId, f32, f32)> = self
            .expressions
            .values()
            .map(|e| (e.id, e.fade_in_sec, e.fade_out_sec))
            .collect();
        for (id, fade_in, fade_out) in ids_fades {
            let st = self.expression_states.entry(id).or_default();
            st.set_target(0.0, fade_in, fade_out, instant);
        }
    }

    pub fn expression_snapshot(
        &self,
        expression_id: ExpressionId,
    ) -> Result<ExpressionSnapshot, CoreError> {
        let expr = self
            .expressions
            .get(&expression_id)
            .ok_or(CoreError::UnknownExpression { expression_id })?;
        let state = self
            .expression_states
            .get(&expression_id)
            .copied()
            .unwrap_or_default();
        Ok(ExpressionSnapshot {
            expression_id: expr.id.0,
            name: expr.name.clone(),
            fade_in_sec: expr.fade_in_sec,
            fade_out_sec: expr.fade_out_sec,
            current_weight: state.current_weight,
            target_weight: state.target_weight,
            is_active: state.target_weight > EXPRESSION_WEIGHT_EPSILON
                || state.current_weight > EXPRESSION_WEIGHT_EPSILON,
            param_1d_entries: expr.param_1d_entries.clone(),
            param_2d_entries: expr.param_2d_entries.clone(),
            node_opacity_entries: expr.node_opacity_entries.clone(),
        })
    }

    pub fn expression_snapshots(&self) -> Vec<ExpressionSnapshot> {
        self.expressions
            .keys()
            .filter_map(|&id| self.expression_snapshot(id).ok())
            .collect()
    }

    pub fn are_expressions_settled(&self) -> bool {
        self.expression_states.values().all(|st| st.is_settled())
    }

    pub fn tracking_bindings_iter(&self) -> impl Iterator<Item = &TrackingBinding> {
        self.tracking_bindings.values()
    }

    fn next_tracking_binding_id(&self) -> TrackingBindingId {
        TrackingBindingId(
            self.tracking_bindings
                .keys()
                .map(|id| id.0)
                .max()
                .unwrap_or(0)
                .saturating_add(1),
        )
    }

    fn validate_tracking_target(&self, target: TrackingTarget) -> Result<(), CoreError> {
        match target {
            TrackingTarget::Param1D { param_id } => {
                if !self.parameters.contains_key(&param_id) {
                    return Err(CoreError::UnknownParameter { param_id });
                }
            }
            TrackingTarget::Param2DX { param_id } | TrackingTarget::Param2DY { param_id } => {
                if !self.parameters_2d.contains_key(&param_id) {
                    return Err(CoreError::UnknownParameter2D { param_id });
                }
            }
        }
        Ok(())
    }

    pub fn add_tracking_binding(&mut self, mut binding: TrackingBinding) -> Result<(), CoreError> {
        binding.name = binding.name.trim().to_string();
        binding.validate()?;
        if self.tracking_bindings.contains_key(&binding.id) {
            return Err(CoreError::DuplicateId {
                kind: "tracking_binding",
                id: binding.id.0,
            });
        }
        self.validate_tracking_target(binding.target)?;
        let id = binding.id;
        self.tracking_bindings.insert(id, binding);
        self.tracking_states.entry(id).or_default();
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn upsert_tracking_binding(
        &mut self,
        binding_id: Option<TrackingBindingId>,
        name: String,
        enabled: bool,
        channel: TrackingChannel,
        target: TrackingTarget,
        input_min: f32,
        input_max: f32,
        output_min: f32,
        output_max: f32,
        attack_sec: f32,
        release_sec: f32,
        curve: f32,
        blend_mode: ExpressionBlendMode,
    ) -> Result<TrackingBindingSnapshot, CoreError> {
        let id = match binding_id {
            Some(existing) => {
                if !self.tracking_bindings.contains_key(&existing) {
                    return Err(CoreError::UnknownTrackingBinding {
                        binding_id: existing,
                    });
                }
                existing
            }
            None => self.next_tracking_binding_id(),
        };
        let mut binding = TrackingBinding {
            id,
            name: name.trim().to_string(),
            enabled,
            channel,
            target,
            input_min,
            input_max,
            output_min,
            output_max,
            attack_sec,
            release_sec,
            curve,
            blend_mode,
        };
        binding.name = binding.name.trim().to_string();
        binding.validate()?;
        self.validate_tracking_target(binding.target)?;
        self.tracking_bindings.insert(id, binding);
        self.tracking_states.entry(id).or_default();
        self.tracking_binding_snapshot(id)
    }

    pub fn delete_tracking_binding(
        &mut self,
        binding_id: TrackingBindingId,
    ) -> Result<String, CoreError> {
        let removed = self
            .tracking_bindings
            .remove(&binding_id)
            .ok_or(CoreError::UnknownTrackingBinding { binding_id })?;
        self.tracking_states.remove(&binding_id);
        Ok(removed.name)
    }

    pub fn is_live_tracking_enabled(&self) -> bool {
        self.live_tracking_enabled
    }

    /// Enables or disables transient live tracking input. Disabling lets active outputs
    /// smoothly release back to 0.0 during `step_simulation` without snapping.
    pub fn set_live_tracking_enabled(&mut self, enabled: bool) {
        self.live_tracking_enabled = enabled;
        if !enabled {
            self.live_tracking_frame = LiveTrackingFrame::default();
            for st in self.tracking_states.values_mut() {
                st.raw_input = 0.0;
                st.target_output = 0.0;
            }
        }
    }

    /// Pushes a raw normalized live tracking / audio lip-sync frame into the Rust core.
    /// Does not mutate persisted defaults or `document_revision`.
    pub fn push_live_tracking_frame(&mut self, frame: LiveTrackingFrame) -> Result<(), CoreError> {
        frame.validate()?;
        self.live_tracking_enabled = true;
        self.live_tracking_frame = frame;
        for (id, binding) in &self.tracking_bindings {
            let st = self.tracking_states.entry(*id).or_default();
            if binding.enabled {
                let raw = frame.sample_channel(binding.channel);
                st.raw_input = raw;
                st.target_output = binding.map_raw_value(raw);
            } else {
                st.raw_input = 0.0;
                st.target_output = 0.0;
            }
        }
        Ok(())
    }

    /// Immediately clears all live tracking inputs and smoothed outputs to zero.
    pub fn clear_live_tracking(&mut self) {
        self.live_tracking_enabled = false;
        self.live_tracking_frame = LiveTrackingFrame::default();
        for st in self.tracking_states.values_mut() {
            *st = TrackingBindingRuntimeState::default();
        }
    }

    pub fn is_tracking_settled(&self) -> bool {
        for (id, binding) in &self.tracking_bindings {
            let Some(st) = self.tracking_states.get(id) else {
                continue;
            };
            if self.live_tracking_enabled && binding.enabled {
                if !st.is_settled() {
                    return false;
                }
            } else if st.smoothed_output.abs() > TRACKING_SETTLE_EPSILON {
                return false;
            }
        }
        true
    }

    pub fn tracking_binding_snapshot(
        &self,
        binding_id: TrackingBindingId,
    ) -> Result<TrackingBindingSnapshot, CoreError> {
        let binding = self
            .tracking_bindings
            .get(&binding_id)
            .ok_or(CoreError::UnknownTrackingBinding { binding_id })?;
        let st = self
            .tracking_states
            .get(&binding_id)
            .copied()
            .unwrap_or_default();
        Ok(TrackingBindingSnapshot {
            binding_id: binding.id.0,
            name: binding.name.clone(),
            enabled: binding.enabled,
            channel: binding.channel,
            target: binding.target,
            input_min: binding.input_min,
            input_max: binding.input_max,
            output_min: binding.output_min,
            output_max: binding.output_max,
            attack_sec: binding.attack_sec,
            release_sec: binding.release_sec,
            curve: binding.curve,
            blend_mode: binding.blend_mode,
            raw_input: st.raw_input,
            target_output: st.target_output,
            smoothed_output: st.smoothed_output,
        })
    }

    pub fn tracking_binding_snapshots(&self) -> Vec<TrackingBindingSnapshot> {
        self.tracking_bindings
            .keys()
            .filter_map(|&id| self.tracking_binding_snapshot(id).ok())
            .collect()
    }

    fn apply_tracking_to_param_1d(&self, param_id: ParamId, base: f32) -> f32 {
        let mut val = base;
        for (id, binding) in &self.tracking_bindings {
            if !binding.enabled {
                continue;
            }
            if binding.target != (TrackingTarget::Param1D { param_id }) {
                continue;
            }
            let Some(st) = self.tracking_states.get(id) else {
                continue;
            };
            if !self.live_tracking_enabled && st.smoothed_output.abs() <= TRACKING_SETTLE_EPSILON {
                continue;
            }
            match binding.blend_mode {
                ExpressionBlendMode::Add => {
                    val += st.smoothed_output;
                }
                ExpressionBlendMode::Multiply => {
                    val *= st.smoothed_output;
                }
                ExpressionBlendMode::Override => {
                    val = st.smoothed_output;
                }
            }
        }
        val
    }

    fn apply_tracking_to_param_2d(&self, param_id: Param2DId, base: [f32; 2]) -> [f32; 2] {
        let mut out = base;
        for (id, binding) in &self.tracking_bindings {
            if !binding.enabled {
                continue;
            }
            let axis = match binding.target {
                TrackingTarget::Param2DX { param_id: pid } if pid == param_id => 0usize,
                TrackingTarget::Param2DY { param_id: pid } if pid == param_id => 1usize,
                _ => continue,
            };
            let Some(st) = self.tracking_states.get(id) else {
                continue;
            };
            if !self.live_tracking_enabled && st.smoothed_output.abs() <= TRACKING_SETTLE_EPSILON {
                continue;
            }
            match binding.blend_mode {
                ExpressionBlendMode::Add => {
                    out[axis] += st.smoothed_output;
                }
                ExpressionBlendMode::Multiply => {
                    out[axis] *= st.smoothed_output;
                }
                ExpressionBlendMode::Override => {
                    out[axis] = st.smoothed_output;
                }
            }
        }
        out
    }

    fn next_warp_deformer_id(&self) -> WarpDeformerId {
        WarpDeformerId(
            self.warp_deformers
                .keys()
                .map(|id| id.0)
                .max()
                .unwrap_or(0)
                .saturating_add(1),
        )
    }

    pub fn add_warp_deformer(&mut self, mut deformer: WarpDeformer) -> Result<(), CoreError> {
        deformer.name = deformer.name.trim().to_string();
        deformer.validate()?;
        if self.warp_deformers.contains_key(&deformer.id) {
            return Err(CoreError::DuplicateId {
                kind: "warp_deformer",
                id: deformer.id.0,
            });
        }
        if let Some(pid) = deformer.parent_node_id {
            if !self.nodes.contains_key(&pid) {
                return Err(CoreError::UnknownNode { node_id: pid });
            }
        }
        let mut deduped = Vec::with_capacity(deformer.target_node_ids.len());
        for tid in deformer.target_node_ids {
            if !self.nodes.contains_key(&tid) {
                return Err(CoreError::UnknownNode { node_id: tid });
            }
            if !deduped.contains(&tid) {
                deduped.push(tid);
            }
        }
        deformer.target_node_ids = deduped;
        for b1 in &deformer.param_1d_bindings {
            if !self.parameters.contains_key(&b1.param_id) {
                return Err(CoreError::UnknownParameter {
                    param_id: b1.param_id,
                });
            }
        }
        for b2 in &deformer.param_2d_bindings {
            let p2 = self
                .parameters_2d
                .get(&b2.param_id)
                .ok_or(CoreError::UnknownParameter2D {
                    param_id: b2.param_id,
                })?;
            let expected_cells = p2.x_knots.len() * p2.y_knots.len();
            if b2.grid.len() != expected_cells {
                return Err(CoreError::InvalidWarpDeformer {
                    deformer_id: deformer.id,
                    message: format!(
                        "param_2d binding {} grid len {} does not match {}x{} ({expected_cells})",
                        b2.param_id.0,
                        b2.grid.len(),
                        p2.x_knots.len(),
                        p2.y_knots.len()
                    ),
                });
            }
        }
        self.warp_deformers.insert(deformer.id, deformer);
        Ok(())
    }

    pub fn warp_deformer_mut(&mut self, id: WarpDeformerId) -> Option<&mut WarpDeformer> {
        self.warp_deformers.get_mut(&id)
    }

    fn compute_warp_parent_world_matrix(
        &self,
        parent_node_id: Option<NodeId>,
    ) -> Result<Mat4, CoreError> {
        match parent_node_id {
            Some(pid) => self.compute_world_matrix(pid),
            None => Ok(Mat4::IDENTITY),
        }
    }

    fn evaluated_warp_control_points_components(
        &self,
        deformer: &WarpDeformer,
        parent_world: Mat4,
        parent_world_inv: Mat4,
        include_base: bool,
        exclude_binding: Option<WarpBindingTarget>,
        include_preview: bool,
    ) -> Vec<[f32; 2]> {
        let handle_count = deformer.handle_count();
        let mut ctrl = deformer.rest_control_points();
        if include_base {
            for (pt, off) in ctrl.iter_mut().zip(deformer.base_offsets.iter()) {
                pt[0] += off[0];
                pt[1] += off[1];
            }
        }
        for b1 in &deformer.param_1d_bindings {
            if matches!(
                exclude_binding,
                Some(WarpBindingTarget::Param1D { param_id }) if param_id == b1.param_id
            ) {
                continue;
            }
            if let Ok(val) = self.effective_parameter_value(b1.param_id) {
                let offsets = b1.evaluate_offsets(val, handle_count);
                for (pt, off) in ctrl.iter_mut().zip(offsets.iter()) {
                    pt[0] += off[0];
                    pt[1] += off[1];
                }
            }
        }
        for b2 in &deformer.param_2d_bindings {
            if matches!(
                exclude_binding,
                Some(WarpBindingTarget::Param2D { param_id }) if param_id == b2.param_id
            ) {
                continue;
            }
            if let Some(p2) = self.parameters_2d.get(&b2.param_id) {
                if let Ok([ex, ey]) = self.effective_parameter_2d_value(b2.param_id) {
                    let offsets =
                        b2.evaluate_offsets(&p2.x_knots, &p2.y_knots, ex, ey, handle_count);
                    for (pt, off) in ctrl.iter_mut().zip(offsets.iter()) {
                        pt[0] += off[0];
                        pt[1] += off[1];
                    }
                }
            }
        }
        if include_preview {
            if let Some((preview_id, preview_idx, world_override, brush_radius)) = self.warp_preview
            {
                if preview_id == deformer.id && preview_idx < ctrl.len() {
                    let local_target = transform_point_2d(parent_world_inv, world_override);
                    if brush_radius <= 1e-6 {
                        ctrl[preview_idx] = local_target;
                    } else {
                        let before_world: Vec<[f32; 2]> = ctrl
                            .iter()
                            .map(|&p| transform_point_2d(parent_world, p))
                            .collect();
                        let anchor_world = before_world[preview_idx];
                        let delta_local = [
                            local_target[0] - ctrl[preview_idx][0],
                            local_target[1] - ctrl[preview_idx][1],
                        ];
                        for (i, pt) in ctrl.iter_mut().enumerate() {
                            let d = (before_world[i][0] - anchor_world[0])
                                .hypot(before_world[i][1] - anchor_world[1]);
                            let w = soft_brush_weight(d, brush_radius);
                            if w > 0.0 {
                                pt[0] += delta_local[0] * w;
                                pt[1] += delta_local[1] * w;
                            }
                        }
                    }
                }
            }
        }
        ctrl
    }

    fn evaluated_warp_control_points_local(
        &self,
        deformer: &WarpDeformer,
        parent_world: Mat4,
        parent_world_inv: Mat4,
    ) -> Vec<[f32; 2]> {
        self.evaluated_warp_control_points_components(
            deformer,
            parent_world,
            parent_world_inv,
            true,
            None,
            true,
        )
    }

    pub fn warp_deformer_snapshot(
        &self,
        deformer_id: WarpDeformerId,
    ) -> Result<WarpDeformerSnapshot, CoreError> {
        let deformer = self
            .warp_deformers
            .get(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
        let parent_world = self.compute_warp_parent_world_matrix(deformer.parent_node_id)?;
        let parent_inv = if parent_world.determinant().abs() > 1e-8 {
            parent_world.inverse()
        } else {
            Mat4::IDENTITY
        };
        let handle_count = deformer.handle_count();
        let rest_local = deformer.rest_control_points();
        let eval_local = self.evaluated_warp_control_points_local(deformer, parent_world, parent_inv);
        let rest_points_world = rest_local
            .iter()
            .map(|&p| transform_point_2d(parent_world, p))
            .collect();
        let evaluated_points_world = eval_local
            .iter()
            .map(|&p| transform_point_2d(parent_world, p))
            .collect();

        let param_1d_bindings = deformer
            .param_1d_bindings
            .iter()
            .filter_map(|b1| {
                let param = self.parameters.get(&b1.param_id)?;
                let eff = self
                    .effective_parameter_value(b1.param_id)
                    .unwrap_or(param.default_value);
                let offsets = b1.evaluate_offsets(eff, handle_count);
                Some(WarpParam1DBindingSummary {
                    param_id: b1.param_id.0,
                    param_name: param.name.clone(),
                    key_values: b1.keyforms.iter().map(|k| k.key_value).collect(),
                    effective_value: eff,
                    matched_keyform_index: b1.matched_keyform_index(eff),
                    active_delta_norm: max_offset_norm(&offsets),
                })
            })
            .collect();

        let param_2d_bindings = deformer
            .param_2d_bindings
            .iter()
            .filter_map(|b2| {
                let p2 = self.parameters_2d.get(&b2.param_id)?;
                let [ex, ey] = self
                    .effective_parameter_2d_value(b2.param_id)
                    .unwrap_or([p2.default_x, p2.default_y]);
                let ix = nearest_knot_index(&p2.x_knots, ex);
                let iy = nearest_knot_index(&p2.y_knots, ey);
                let kx = p2.x_knots[ix];
                let ky = p2.y_knots[iy];
                let on_exact_knot =
                    (ex - kx).abs() <= crate::param::KEYFORM_MATCH_EPSILON
                        && (ey - ky).abs() <= crate::param::KEYFORM_MATCH_EPSILON;
                let offsets = b2.evaluate_offsets(&p2.x_knots, &p2.y_knots, ex, ey, handle_count);
                Some(WarpParam2DBindingSummary {
                    param_id: b2.param_id.0,
                    param_name: p2.name.clone(),
                    x_knots: p2.x_knots.clone(),
                    y_knots: p2.y_knots.clone(),
                    effective_x: ex,
                    effective_y: ey,
                    nearest_knot_x: kx,
                    nearest_knot_y: ky,
                    on_exact_knot,
                    active_delta_norm: max_offset_norm(&offsets),
                })
            })
            .collect();

        Ok(WarpDeformerSnapshot {
            deformer_id: deformer.id.0,
            name: deformer.name.clone(),
            parent_node_id: deformer.parent_node_id.map(|id| id.0),
            target_node_ids: deformer.target_node_ids.iter().map(|id| id.0).collect(),
            cols: deformer.cols,
            rows: deformer.rows,
            bounds: deformer.bounds,
            enabled: deformer.enabled,
            rest_points_world,
            evaluated_points_world,
            base_offsets: deformer.base_offsets.clone(),
            param_1d_bindings,
            param_2d_bindings,
        })
    }

    pub fn warp_deformer_snapshots(&self) -> Vec<WarpDeformerSnapshot> {
        self.warp_deformers
            .keys()
            .filter_map(|&id| self.warp_deformer_snapshot(id).ok())
            .collect()
    }

    pub fn set_warp_handle_preview(
        &mut self,
        deformer_id: WarpDeformerId,
        handle_index: usize,
        world_position: [f32; 2],
        brush_radius: f32,
    ) -> Result<(), CoreError> {
        if !world_position[0].is_finite() || !world_position[1].is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "warp_preview.world_position",
            });
        }
        if !brush_radius.is_finite() || brush_radius < 0.0 {
            return Err(CoreError::NonFiniteValue {
                field: "warp_preview.brush_radius",
            });
        }
        let deformer = self
            .warp_deformers
            .get(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
        let count = deformer.handle_count();
        if handle_index >= count {
            return Err(CoreError::WarpHandleIndexOutOfBounds {
                deformer_id,
                handle_index,
                handle_count: count,
            });
        }
        self.warp_preview = Some((deformer_id, handle_index, world_position, brush_radius));
        Ok(())
    }

    pub fn clear_warp_preview(&mut self) {
        self.warp_preview = None;
    }

    pub fn pick_warp_handle_at_world(
        &self,
        deformer_id: WarpDeformerId,
        world_pos: [f32; 2],
        max_world_dist: f32,
    ) -> Result<Option<usize>, CoreError> {
        if !world_pos[0].is_finite() || !world_pos[1].is_finite() || !max_world_dist.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "pick_warp_handle.world_pos",
            });
        }
        let snap = self.warp_deformer_snapshot(deformer_id)?;
        let mut best_idx: Option<usize> = None;
        let mut best_dist_sq = max_world_dist.max(0.0) * max_world_dist.max(0.0);
        for (idx, pt) in snap.evaluated_points_world.iter().enumerate() {
            let dx = pt[0] - world_pos[0];
            let dy = pt[1] - world_pos[1];
            let d2 = dx * dx + dy * dy;
            if d2 <= best_dist_sq {
                best_dist_sq = d2;
                best_idx = Some(idx);
            }
        }
        Ok(best_idx)
    }

    pub fn create_warp_deformer(
        &mut self,
        name: String,
        parent_node_id: Option<NodeId>,
        target_node_ids: Vec<NodeId>,
        cols: u32,
        rows: u32,
        bounds: Option<[f32; 4]>,
    ) -> Result<WarpDeformerSnapshot, CoreError> {
        let deformer_id = self.next_warp_deformer_id();
        if let Some(pid) = parent_node_id {
            if !self.nodes.contains_key(&pid) {
                return Err(CoreError::UnknownNode { node_id: pid });
            }
        }
        let mut deduped = Vec::with_capacity(target_node_ids.len());
        for tid in target_node_ids {
            if !self.nodes.contains_key(&tid) {
                return Err(CoreError::UnknownNode { node_id: tid });
            }
            if !deduped.contains(&tid) {
                deduped.push(tid);
            }
        }

        let resolved_bounds = match bounds {
            Some(b) => b,
            None => {
                let parent_world = self.compute_warp_parent_world_matrix(parent_node_id)?;
                if parent_world.determinant().abs() <= 1e-8 {
                    return Err(CoreError::InvalidWarpDeformer {
                        deformer_id,
                        message: "parent world matrix is singular".to_string(),
                    });
                }
                let parent_inv = parent_world.inverse();
                let mut min_x = f32::INFINITY;
                let mut min_y = f32::INFINITY;
                let mut max_x = f32::NEG_INFINITY;
                let mut max_y = f32::NEG_INFINITY;
                for &tid in &deduped {
                    let node = self
                        .nodes
                        .get(&tid)
                        .ok_or(CoreError::UnknownNode { node_id: tid })?;
                    let mesh = self
                        .meshes
                        .get(&node.mesh_id)
                        .ok_or(CoreError::UnknownMesh {
                            mesh_id: node.mesh_id,
                        })?;
                    let node_world = self.compute_world_matrix(tid)?;
                    for &pos in &mesh.positions {
                        let w = transform_point_2d(node_world, pos);
                        let p = transform_point_2d(parent_inv, w);
                        min_x = min_x.min(p[0]);
                        min_y = min_y.min(p[1]);
                        max_x = max_x.max(p[0]);
                        max_y = max_y.max(p[1]);
                    }
                }
                if !min_x.is_finite() || !max_x.is_finite() {
                    [-0.6, -0.6, 0.6, 0.6]
                } else {
                    let pad_x = ((max_x - min_x) * 0.12).max(0.06);
                    let pad_y = ((max_y - min_y) * 0.12).max(0.06);
                    [min_x - pad_x, min_y - pad_y, max_x + pad_x, max_y + pad_y]
                }
            }
        };

        let deformer = WarpDeformer::new(
            deformer_id,
            name.trim(),
            parent_node_id,
            deduped,
            cols,
            rows,
            resolved_bounds,
        )?;
        self.add_warp_deformer(deformer)?;
        self.warp_deformer_snapshot(deformer_id)
    }

    pub fn bind_warp_deformer_parameter(
        &mut self,
        deformer_id: WarpDeformerId,
        target: WarpBindingTarget,
    ) -> Result<WarpDeformerSnapshot, CoreError> {
        let handle_count = self
            .warp_deformers
            .get(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?
            .handle_count();

        match target {
            WarpBindingTarget::Param1D { param_id } => {
                let param = self
                    .parameters
                    .get(&param_id)
                    .ok_or(CoreError::UnknownParameter { param_id })?
                    .clone();
                let deformer = self
                    .warp_deformers
                    .get_mut(&deformer_id)
                    .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
                if !deformer
                    .param_1d_bindings
                    .iter()
                    .any(|b| b.param_id == param_id)
                {
                    let mut key_values: Vec<f32> =
                        param.keyforms.iter().map(|k| k.key_value).collect();
                    if key_values.is_empty() {
                        key_values = vec![param.min, param.default_value, param.max];
                    }
                    key_values.sort_by(|a, b| a.total_cmp(b));
                    key_values.dedup_by(|a, b| (*a - *b).abs() <= 1e-5);
                    let keyforms = key_values
                        .into_iter()
                        .map(|kv| WarpKeyform1D {
                            key_value: kv,
                            handle_offsets: vec![[0.0, 0.0]; handle_count],
                        })
                        .collect();
                    deformer.param_1d_bindings.push(WarpParam1DBinding {
                        param_id,
                        keyforms,
                    });
                }
            }
            WarpBindingTarget::Param2D { param_id } => {
                let p2 = self
                    .parameters_2d
                    .get(&param_id)
                    .ok_or(CoreError::UnknownParameter2D { param_id })?
                    .clone();
                let cell_count = p2.x_knots.len() * p2.y_knots.len();
                let deformer = self
                    .warp_deformers
                    .get_mut(&deformer_id)
                    .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
                if !deformer
                    .param_2d_bindings
                    .iter()
                    .any(|b| b.param_id == param_id)
                {
                    deformer.param_2d_bindings.push(WarpParam2DBinding {
                        param_id,
                        grid: vec![vec![[0.0, 0.0]; handle_count]; cell_count],
                    });
                }
            }
        }
        self.warp_deformer_snapshot(deformer_id)
    }

    pub fn unbind_warp_deformer_parameter(
        &mut self,
        deformer_id: WarpDeformerId,
        target: WarpBindingTarget,
    ) -> Result<WarpDeformerSnapshot, CoreError> {
        let deformer = self
            .warp_deformers
            .get_mut(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
        match target {
            WarpBindingTarget::Param1D { param_id } => {
                deformer.param_1d_bindings.retain(|b| b.param_id != param_id);
            }
            WarpBindingTarget::Param2D { param_id } => {
                deformer.param_2d_bindings.retain(|b| b.param_id != param_id);
            }
        }
        self.warp_deformer_snapshot(deformer_id)
    }

    pub fn set_warp_deformer_handles(
        &mut self,
        deformer_id: WarpDeformerId,
        edits: &[WarpHandleEdit],
        binding_target: Option<WarpBindingTarget>,
        brush_radius: f32,
    ) -> Result<WarpDeformerSnapshot, CoreError> {
        if edits.is_empty() {
            return Err(CoreError::InvalidWarpDeformer {
                deformer_id,
                message: "set_warp_deformer_handles requires at least one handle edit".to_string(),
            });
        }
        if !brush_radius.is_finite() || brush_radius < 0.0 {
            return Err(CoreError::NonFiniteValue {
                field: "warp.brush_radius",
            });
        }
        let deformer = self
            .warp_deformers
            .get(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?
            .clone();
        let handle_count = deformer.handle_count();
        for edit in edits {
            if !edit.world_position[0].is_finite() || !edit.world_position[1].is_finite() {
                return Err(CoreError::NonFiniteValue {
                    field: "warp.world_position",
                });
            }
            if edit.handle_index >= handle_count {
                return Err(CoreError::WarpHandleIndexOutOfBounds {
                    deformer_id,
                    handle_index: edit.handle_index,
                    handle_count,
                });
            }
        }
        let parent_world = self.compute_warp_parent_world_matrix(deformer.parent_node_id)?;
        if parent_world.determinant().abs() <= 1e-8 {
            return Err(CoreError::InvalidWarpDeformer {
                deformer_id,
                message: "parent world matrix is singular".to_string(),
            });
        }
        let parent_inv = parent_world.inverse();

        // Compute pre-preview evaluated control points so soft-brush commit matches live preview 100%.
        let before_local = self.evaluated_warp_control_points_components(
            &deformer,
            parent_world,
            parent_inv,
            true,
            None,
            false,
        );
        let before_world: Vec<[f32; 2]> = before_local
            .iter()
            .map(|&p| transform_point_2d(parent_world, p))
            .collect();
        let mut target_local = before_local.clone();
        let mut touched = vec![false; handle_count];
        for edit in edits {
            let local_edit_target = transform_point_2d(parent_inv, edit.world_position);
            if brush_radius <= 1e-6 {
                target_local[edit.handle_index] = local_edit_target;
                touched[edit.handle_index] = true;
            } else {
                let anchor_world = before_world[edit.handle_index];
                let delta_local = [
                    local_edit_target[0] - before_local[edit.handle_index][0],
                    local_edit_target[1] - before_local[edit.handle_index][1],
                ];
                for i in 0..handle_count {
                    let d = (before_world[i][0] - anchor_world[0])
                        .hypot(before_world[i][1] - anchor_world[1]);
                    let w = soft_brush_weight(d, brush_radius);
                    if w > 0.0 {
                        target_local[i][0] += delta_local[0] * w;
                        target_local[i][1] += delta_local[1] * w;
                        touched[i] = true;
                    }
                }
            }
        }

        match binding_target {
            None => {
                let other_local = self.evaluated_warp_control_points_components(
                    &deformer,
                    parent_world,
                    parent_inv,
                    false,
                    None,
                    false,
                );
                let deformer_mut = self
                    .warp_deformers
                    .get_mut(&deformer_id)
                    .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
                for i in 0..handle_count {
                    if touched[i] {
                        let other = other_local[i];
                        deformer_mut.base_offsets[i] =
                            [target_local[i][0] - other[0], target_local[i][1] - other[1]];
                    }
                }
            }
            Some(WarpBindingTarget::Param1D { param_id }) => {
                if !deformer
                    .param_1d_bindings
                    .iter()
                    .any(|b| b.param_id == param_id)
                {
                    return Err(CoreError::InvalidWarpDeformer {
                        deformer_id,
                        message: format!("warp deformer is not bound to param_1d {}", param_id.0),
                    });
                }
                let eff_val = self.effective_parameter_value(param_id)?;
                let other_local = self.evaluated_warp_control_points_components(
                    &deformer,
                    parent_world,
                    parent_inv,
                    true,
                    Some(WarpBindingTarget::Param1D { param_id }),
                    false,
                );
                let deformer_mut = self
                    .warp_deformers
                    .get_mut(&deformer_id)
                    .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
                let binding = deformer_mut
                    .param_1d_bindings
                    .iter_mut()
                    .find(|b| b.param_id == param_id)
                    .unwrap();
                let kf = binding.upsert_keyform_at(eff_val, handle_count);
                for i in 0..handle_count {
                    if touched[i] {
                        let other = other_local[i];
                        kf.handle_offsets[i] =
                            [target_local[i][0] - other[0], target_local[i][1] - other[1]];
                    }
                }
            }
            Some(WarpBindingTarget::Param2D { param_id }) => {
                if !deformer
                    .param_2d_bindings
                    .iter()
                    .any(|b| b.param_id == param_id)
                {
                    return Err(CoreError::InvalidWarpDeformer {
                        deformer_id,
                        message: format!("warp deformer is not bound to param_2d {}", param_id.0),
                    });
                }
                let p2 = self
                    .parameters_2d
                    .get(&param_id)
                    .ok_or(CoreError::UnknownParameter2D { param_id })?
                    .clone();
                let [ex, ey] = self.effective_parameter_2d_value(param_id)?;
                let ix = nearest_knot_index(&p2.x_knots, ex);
                let iy = nearest_knot_index(&p2.y_knots, ey);
                let cell_idx = iy * p2.x_knots.len() + ix;
                let other_local = self.evaluated_warp_control_points_components(
                    &deformer,
                    parent_world,
                    parent_inv,
                    true,
                    Some(WarpBindingTarget::Param2D { param_id }),
                    false,
                );
                let deformer_mut = self
                    .warp_deformers
                    .get_mut(&deformer_id)
                    .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
                let binding = deformer_mut
                    .param_2d_bindings
                    .iter_mut()
                    .find(|b| b.param_id == param_id)
                    .unwrap();
                let cell = &mut binding.grid[cell_idx];
                for i in 0..handle_count {
                    if touched[i] {
                        let other = other_local[i];
                        cell[i] = [target_local[i][0] - other[0], target_local[i][1] - other[1]];
                    }
                }
            }
        }
        self.warp_preview = None;
        self.warp_deformer_snapshot(deformer_id)
    }

    pub fn set_warp_deformer_config(
        &mut self,
        deformer_id: WarpDeformerId,
        enabled: bool,
        target_node_ids: Vec<NodeId>,
    ) -> Result<WarpDeformerSnapshot, CoreError> {
        if !self.warp_deformers.contains_key(&deformer_id) {
            return Err(CoreError::UnknownWarpDeformer { deformer_id });
        }
        let mut deduped = Vec::with_capacity(target_node_ids.len());
        for tid in target_node_ids {
            if !self.nodes.contains_key(&tid) {
                return Err(CoreError::UnknownNode { node_id: tid });
            }
            if !deduped.contains(&tid) {
                deduped.push(tid);
            }
        }
        let deformer_mut = self
            .warp_deformers
            .get_mut(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
        deformer_mut.enabled = enabled;
        deformer_mut.target_node_ids = deduped;
        self.warp_deformer_snapshot(deformer_id)
    }

    pub fn reset_warp_deformer(
        &mut self,
        deformer_id: WarpDeformerId,
        binding_target: Option<WarpBindingTarget>,
    ) -> Result<WarpDeformerSnapshot, CoreError> {
        let handle_count = self
            .warp_deformers
            .get(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?
            .handle_count();

        match binding_target {
            None => {
                let deformer_mut = self
                    .warp_deformers
                    .get_mut(&deformer_id)
                    .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
                for off in &mut deformer_mut.base_offsets {
                    *off = [0.0, 0.0];
                }
            }
            Some(WarpBindingTarget::Param1D { param_id }) => {
                let eff_val = self.effective_parameter_value(param_id)?;
                let deformer_mut = self
                    .warp_deformers
                    .get_mut(&deformer_id)
                    .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
                let binding = deformer_mut
                    .param_1d_bindings
                    .iter_mut()
                    .find(|b| b.param_id == param_id)
                    .ok_or(CoreError::InvalidWarpDeformer {
                        deformer_id,
                        message: format!("warp deformer is not bound to param_1d {}", param_id.0),
                    })?;
                if let Some(idx) = binding.matched_keyform_index(eff_val) {
                    binding.keyforms[idx].handle_offsets = vec![[0.0, 0.0]; handle_count];
                } else {
                    for kf in &mut binding.keyforms {
                        kf.handle_offsets = vec![[0.0, 0.0]; handle_count];
                    }
                }
            }
            Some(WarpBindingTarget::Param2D { param_id }) => {
                let p2 = self
                    .parameters_2d
                    .get(&param_id)
                    .ok_or(CoreError::UnknownParameter2D { param_id })?
                    .clone();
                let [ex, ey] = self.effective_parameter_2d_value(param_id)?;
                let ix = nearest_knot_index(&p2.x_knots, ex);
                let iy = nearest_knot_index(&p2.y_knots, ey);
                let cell_idx = iy * p2.x_knots.len() + ix;
                let deformer_mut = self
                    .warp_deformers
                    .get_mut(&deformer_id)
                    .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
                let binding = deformer_mut
                    .param_2d_bindings
                    .iter_mut()
                    .find(|b| b.param_id == param_id)
                    .ok_or(CoreError::InvalidWarpDeformer {
                        deformer_id,
                        message: format!("warp deformer is not bound to param_2d {}", param_id.0),
                    })?;
                binding.grid[cell_idx] = vec![[0.0, 0.0]; handle_count];
            }
        }
        if matches!(self.warp_preview, Some((id, _, _, _)) if id == deformer_id) {
            self.warp_preview = None;
        }
        self.warp_deformer_snapshot(deformer_id)
    }

    pub fn synthesize_warp_2d_corners(
        &mut self,
        deformer_id: WarpDeformerId,
        param_id: Param2DId,
    ) -> Result<(WarpDeformerSnapshot, usize), CoreError> {
        let p2 = self
            .parameters_2d
            .get(&param_id)
            .ok_or(CoreError::UnknownParameter2D { param_id })?
            .clone();
        let deformer_mut = self
            .warp_deformers
            .get_mut(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
        let handle_count = deformer_mut.handle_count();
        let binding = deformer_mut
            .param_2d_bindings
            .iter_mut()
            .find(|b| b.param_id == param_id)
            .ok_or(CoreError::InvalidWarpDeformer {
                deformer_id,
                message: format!("warp deformer is not bound to param_2d {}", param_id.0),
            })?;
        let synthesized = binding.synthesize_corners(&p2.x_knots, &p2.y_knots, handle_count)?;
        if matches!(self.warp_preview, Some((id, _, _, _)) if id == deformer_id) {
            self.warp_preview = None;
        }
        let snap = self.warp_deformer_snapshot(deformer_id)?;
        Ok((snap, synthesized))
    }

    pub fn mirror_warp_keyform(
        &mut self,
        deformer_id: WarpDeformerId,
        binding_target: Option<WarpBindingTarget>,
        axis: WarpMirrorAxis,
    ) -> Result<(WarpDeformerSnapshot, String), CoreError> {
        let deformer_ro = self
            .warp_deformers
            .get(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?
            .clone();
        let cols = deformer_ro.cols;
        let rows = deformer_ro.rows;
        let handle_count = deformer_ro.handle_count();

        let detail = match binding_target {
            None => {
                let mirrored =
                    mirror_lattice_offsets(&deformer_ro.base_offsets, cols, rows, axis);
                let deformer_mut = self
                    .warp_deformers
                    .get_mut(&deformer_id)
                    .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
                deformer_mut.base_offsets = mirrored;
                "base pose".to_string()
            }
            Some(WarpBindingTarget::Param1D { param_id }) => {
                let param = self
                    .parameters
                    .get(&param_id)
                    .ok_or(CoreError::UnknownParameter { param_id })?
                    .clone();
                let eff_val = self.effective_parameter_value(param_id)?;
                let binding_ro = deformer_ro
                    .param_1d_bindings
                    .iter()
                    .find(|b| b.param_id == param_id)
                    .ok_or(CoreError::InvalidWarpDeformer {
                        deformer_id,
                        message: format!("warp deformer is not bound to param_1d {}", param_id.0),
                    })?;
                let src_offsets = binding_ro.evaluate_offsets(eff_val, handle_count);
                let mirrored = mirror_lattice_offsets(&src_offsets, cols, rows, axis);
                let opposite_val = -eff_val;
                let mirror_to_opposite = param.min < 0.0
                    && param.max > 0.0
                    && eff_val.abs() > crate::param::KEYFORM_MATCH_EPSILON
                    && opposite_val >= param.min - crate::param::KEYFORM_MATCH_EPSILON
                    && opposite_val <= param.max + crate::param::KEYFORM_MATCH_EPSILON;
                let dst_val = if mirror_to_opposite {
                    opposite_val.clamp(param.min, param.max)
                } else {
                    eff_val
                };
                let deformer_mut = self
                    .warp_deformers
                    .get_mut(&deformer_id)
                    .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
                let binding = deformer_mut
                    .param_1d_bindings
                    .iter_mut()
                    .find(|b| b.param_id == param_id)
                    .unwrap();
                let kf = binding.upsert_keyform_at(dst_val, handle_count);
                kf.handle_offsets = mirrored;
                if mirror_to_opposite {
                    format!("{} ({eff_val:+.2} -> {dst_val:+.2})", param.name)
                } else {
                    format!("{} ({dst_val:+.2} in-place)", param.name)
                }
            }
            Some(WarpBindingTarget::Param2D { param_id }) => {
                let p2 = self
                    .parameters_2d
                    .get(&param_id)
                    .ok_or(CoreError::UnknownParameter2D { param_id })?
                    .clone();
                let [ex, ey] = self.effective_parameter_2d_value(param_id)?;
                let nx = p2.x_knots.len();
                let ny = p2.y_knots.len();
                let ix = nearest_knot_index(&p2.x_knots, ex);
                let iy = nearest_knot_index(&p2.y_knots, ey);
                let (dst_ix, dst_iy) = match axis {
                    WarpMirrorAxis::Horizontal => (nx - 1 - ix, iy),
                    WarpMirrorAxis::Vertical => (ix, ny - 1 - iy),
                };
                let binding_ro = deformer_ro
                    .param_2d_bindings
                    .iter()
                    .find(|b| b.param_id == param_id)
                    .ok_or(CoreError::InvalidWarpDeformer {
                        deformer_id,
                        message: format!("warp deformer is not bound to param_2d {}", param_id.0),
                    })?;
                let src_cell = &binding_ro.grid[iy * nx + ix];
                let mirrored = mirror_lattice_offsets(src_cell, cols, rows, axis);
                let deformer_mut = self
                    .warp_deformers
                    .get_mut(&deformer_id)
                    .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
                let binding = deformer_mut
                    .param_2d_bindings
                    .iter_mut()
                    .find(|b| b.param_id == param_id)
                    .unwrap();
                binding.grid[dst_iy * nx + dst_ix] = mirrored;
                format!(
                    "{} ({:+.0},{:+.0}) -> ({:+.0},{:+.0})",
                    p2.name, p2.x_knots[ix], p2.y_knots[iy], p2.x_knots[dst_ix], p2.y_knots[dst_iy]
                )
            }
        };

        if matches!(self.warp_preview, Some((id, _, _, _)) if id == deformer_id) {
            self.warp_preview = None;
        }
        let snap = self.warp_deformer_snapshot(deformer_id)?;
        Ok((snap, detail))
    }

    pub fn delete_warp_deformer(
        &mut self,
        deformer_id: WarpDeformerId,
    ) -> Result<String, CoreError> {
        let removed = self
            .warp_deformers
            .remove(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
        if matches!(self.warp_preview, Some((id, _, _, _)) if id == deformer_id) {
            self.warp_preview = None;
        }
        Ok(removed.name)
    }

    pub fn add_texture(&mut self, texture: TextureAsset) -> Result<(), CoreError> {
        if self.textures.contains_key(&texture.id) {
            return Err(CoreError::DuplicateId {
                kind: "texture",
                id: texture.id.0,
            });
        }
        self.textures.insert(texture.id, Arc::new(texture));
        Ok(())
    }

    pub fn add_mesh(&mut self, mesh: MeshRestData) -> Result<(), CoreError> {
        mesh.validate()?;
        if self.meshes.contains_key(&mesh.id) {
            return Err(CoreError::DuplicateId {
                kind: "mesh",
                id: mesh.id.0,
            });
        }
        self.meshes.insert(mesh.id, mesh);
        Ok(())
    }

    pub fn add_node(&mut self, node: SceneNode) -> Result<(), CoreError> {
        node.validate()?;
        if self.nodes.contains_key(&node.id) {
            return Err(CoreError::DuplicateId {
                kind: "node",
                id: node.id.0,
            });
        }
        if !self.meshes.contains_key(&node.mesh_id) {
            return Err(CoreError::UnknownMesh {
                mesh_id: node.mesh_id,
            });
        }
        if !self.textures.contains_key(&node.texture_id) {
            return Err(CoreError::UnknownTexture {
                texture_id: node.texture_id,
            });
        }
        if let Some(parent_id) = node.parent_id {
            if parent_id == node.id {
                return Err(CoreError::HierarchyCycle { node_id: node.id });
            }
            if !self.nodes.contains_key(&parent_id) {
                return Err(CoreError::UnknownNode { node_id: parent_id });
            }
        }
        self.nodes.insert(node.id, node);
        Ok(())
    }

    pub fn add_parameter(&mut self, param: Parameter1D) -> Result<(), CoreError> {
        param.validate()?;
        if self.parameters.contains_key(&param.id) {
            return Err(CoreError::DuplicateId {
                kind: "parameter",
                id: param.id.0,
            });
        }
        let node = self
            .nodes
            .get(&param.node_id)
            .ok_or(CoreError::UnknownNode {
                node_id: param.node_id,
            })?;
        let mesh = self
            .meshes
            .get(&node.mesh_id)
            .ok_or(CoreError::UnknownMesh {
                mesh_id: node.mesh_id,
            })?;
        if param.vertex_count() != mesh.positions.len() {
            return Err(CoreError::MismatchedKeyformVertexCount {
                param_id: param.id,
                expected: mesh.positions.len(),
                actual: param.vertex_count(),
            });
        }
        self.parameters.insert(param.id, param);
        Ok(())
    }

    pub fn add_parameter_2d(&mut self, param: Parameter2D) -> Result<(), CoreError> {
        param.validate()?;
        if self.parameters_2d.contains_key(&param.id) {
            return Err(CoreError::DuplicateId {
                kind: "parameter_2d",
                id: param.id.0,
            });
        }
        for tb in &param.transform_bindings {
            if !self.nodes.contains_key(&tb.node_id) {
                return Err(CoreError::UnknownNode { node_id: tb.node_id });
            }
        }
        for mb in &param.mesh_bindings {
            let node = self
                .nodes
                .get(&mb.node_id)
                .ok_or(CoreError::UnknownNode { node_id: mb.node_id })?;
            let mesh = self
                .meshes
                .get(&node.mesh_id)
                .ok_or(CoreError::UnknownMesh { mesh_id: node.mesh_id })?;
            let expected_verts = mesh.positions.len();
            let actual_verts = mb.grid.first().map(|v| v.len()).unwrap_or(0);
            if actual_verts != expected_verts {
                return Err(CoreError::InvalidParameter2D {
                    param_id: param.id,
                    message: format!(
                        "mesh binding for {} expected {expected_verts} vertices, got {actual_verts}",
                        mb.node_id
                    ),
                });
            }
        }
        self.parameters_2d.insert(param.id, param);
        Ok(())
    }

    pub fn add_physics_rig(&mut self, rig: SpringPhysicsRig) -> Result<(), CoreError> {
        rig.validate()?;
        if self.physics_rigs.contains_key(&rig.id) {
            return Err(CoreError::DuplicateId {
                kind: "physics_rig",
                id: rig.id.0,
            });
        }
        if !self.parameters.contains_key(&rig.target_param_id) {
            return Err(CoreError::UnknownParameter {
                param_id: rig.target_param_id,
            });
        }
        match rig.driver {
            PhysicsDriverSource::Param2DX { param_id }
            | PhysicsDriverSource::Param2DY { param_id } => {
                if !self.parameters_2d.contains_key(&param_id) {
                    return Err(CoreError::UnknownParameter2D { param_id });
                }
            }
            PhysicsDriverSource::Param1D { param_id } => {
                if !self.parameters.contains_key(&param_id) {
                    return Err(CoreError::UnknownParameter { param_id });
                }
            }
        }
        let initial_driver = self.sample_driver_value(&rig.driver);
        let state = SpringRuntimeState {
            position: 0.0,
            velocity: 0.0,
            last_driver_value: initial_driver,
        };
        self.physics_states.insert(rig.id, state);
        self.physics_rigs.insert(rig.id, rig);
        Ok(())
    }

    pub fn add_animation_clip(&mut self, clip: AnimationClip) -> Result<(), CoreError> {
        clip.validate()?;
        if self.animation_clips.contains_key(&clip.id) {
            return Err(CoreError::DuplicateId {
                kind: "animation_clip",
                id: clip.id.0,
            });
        }
        for track in &clip.tracks {
            let (min, max) = self.timeline_target_bounds(&track.target)?;
            for kf in &track.keyframes {
                if kf.value < min || kf.value > max {
                    return Err(CoreError::InvalidClip {
                        clip_id: clip.id,
                        message: format!(
                            "track '{}' keyframe value ({}) outside target range [{min}, {max}]",
                            track.id, kf.value
                        ),
                    });
                }
            }
        }
        let clip_id = clip.id;
        self.animation_clips.insert(clip_id, clip);
        if self.active_clip_id.is_none() {
            self.active_clip_id = Some(clip_id);
        }
        Ok(())
    }

    fn timeline_target_bounds(&self, target: &TimelineTarget) -> Result<(f32, f32), CoreError> {
        match *target {
            TimelineTarget::Param1D { param_id } => {
                let p = self
                    .parameters
                    .get(&param_id)
                    .ok_or(CoreError::UnknownParameter { param_id })?;
                Ok((p.min, p.max))
            }
            TimelineTarget::Param2DX { param_id } => {
                let p = self
                    .parameters_2d
                    .get(&param_id)
                    .ok_or(CoreError::UnknownParameter2D { param_id })?;
                Ok((p.min_x, p.max_x))
            }
            TimelineTarget::Param2DY { param_id } => {
                let p = self
                    .parameters_2d
                    .get(&param_id)
                    .ok_or(CoreError::UnknownParameter2D { param_id })?;
                Ok((p.min_y, p.max_y))
            }
        }
    }

    fn evaluate_clip_target(
        &self,
        clip_id: ClipId,
        time: f32,
        target: &TimelineTarget,
    ) -> Option<f32> {
        let clip = self.animation_clips.get(&clip_id)?;
        for track in &clip.tracks {
            if &track.target == target {
                if let Some(val) = track.evaluate(time) {
                    return Some(val);
                }
            }
        }
        None
    }

    fn evaluate_timeline_target(&self, target: &TimelineTarget) -> Option<f32> {
        if !self.timeline_active {
            return None;
        }
        let clip_id = self.active_clip_id?;
        let to_val = self.evaluate_clip_target(clip_id, self.timeline_time, target);
        if let Some(blend) = self.clip_blend {
            let from_val = self.evaluate_clip_target(blend.from_clip_id, blend.from_time, target);
            let raw_t = if blend.duration <= 1e-6 {
                1.0
            } else {
                (blend.elapsed / blend.duration).clamp(0.0, 1.0)
            };
            let w = raw_t * raw_t * (3.0 - 2.0 * raw_t);
            return match (from_val, to_val) {
                (Some(a), Some(b)) => Some(a + (b - a) * w),
                (Some(a), None) => {
                    let rest = self.default_value_for_timeline_target(target);
                    Some(a + (rest - a) * w)
                }
                (None, Some(b)) => {
                    let rest = self.default_value_for_timeline_target(target);
                    Some(rest + (b - rest) * w)
                }
                (None, None) => None,
            };
        }
        to_val
    }

    fn default_value_for_timeline_target(&self, target: &TimelineTarget) -> f32 {
        match *target {
            TimelineTarget::Param1D { param_id } => self
                .parameters
                .get(&param_id)
                .map(|p| p.default_value)
                .unwrap_or(0.0),
            TimelineTarget::Param2DX { param_id } => self
                .parameters_2d
                .get(&param_id)
                .map(|p| p.default_x)
                .unwrap_or(0.0),
            TimelineTarget::Param2DY { param_id } => self
                .parameters_2d
                .get(&param_id)
                .map(|p| p.default_y)
                .unwrap_or(0.0),
        }
    }

    fn base_parameter_1d_value(&self, param_id: ParamId) -> Result<f32, CoreError> {
        let param = self
            .parameters
            .get(&param_id)
            .ok_or(CoreError::UnknownParameter { param_id })?;
        if let Some(preview) = self.preview_parameters.get(&param_id).copied() {
            return Ok(preview.clamp(param.min, param.max));
        }
        if let Some(anim) = self.evaluate_timeline_target(&TimelineTarget::Param1D { param_id }) {
            return Ok(anim.clamp(param.min, param.max));
        }
        Ok(param.default_value)
    }

    fn base_parameter_2d_value(&self, param_id: Param2DId) -> Result<[f32; 2], CoreError> {
        let param = self
            .parameters_2d
            .get(&param_id)
            .ok_or(CoreError::UnknownParameter2D { param_id })?;
        if let Some(preview) = self.preview_parameters_2d.get(&param_id).copied() {
            return Ok([
                preview[0].clamp(param.min_x, param.max_x),
                preview[1].clamp(param.min_y, param.max_y),
            ]);
        }
        let x = self
            .evaluate_timeline_target(&TimelineTarget::Param2DX { param_id })
            .unwrap_or(param.default_x)
            .clamp(param.min_x, param.max_x);
        let y = self
            .evaluate_timeline_target(&TimelineTarget::Param2DY { param_id })
            .unwrap_or(param.default_y)
            .clamp(param.min_y, param.max_y);
        Ok([x, y])
    }

    fn apply_expressions_to_param_1d(&self, param_id: ParamId, mut value: f32) -> f32 {
        for (expr_id, expr) in &self.expressions {
            let weight = self
                .expression_states
                .get(expr_id)
                .map(|s| s.current_weight)
                .unwrap_or(0.0);
            if weight <= EXPRESSION_WEIGHT_EPSILON {
                continue;
            }
            for entry in &expr.param_1d_entries {
                if entry.param_id == param_id {
                    value = entry.blend_mode.apply(value, entry.value, weight);
                }
            }
        }
        value
    }

    fn apply_expressions_to_param_2d(&self, param_id: Param2DId, mut xy: [f32; 2]) -> [f32; 2] {
        for (expr_id, expr) in &self.expressions {
            let weight = self
                .expression_states
                .get(expr_id)
                .map(|s| s.current_weight)
                .unwrap_or(0.0);
            if weight <= EXPRESSION_WEIGHT_EPSILON {
                continue;
            }
            for entry in &expr.param_2d_entries {
                if entry.param_id == param_id {
                    xy[0] = entry.blend_mode.apply(xy[0], entry.x, weight);
                    xy[1] = entry.blend_mode.apply(xy[1], entry.y, weight);
                }
            }
        }
        xy
    }

    fn apply_expressions_to_node_opacity(&self, node_id: NodeId, mut opacity: f32) -> f32 {
        for (expr_id, expr) in &self.expressions {
            let weight = self
                .expression_states
                .get(expr_id)
                .map(|s| s.current_weight)
                .unwrap_or(0.0);
            if weight <= EXPRESSION_WEIGHT_EPSILON {
                continue;
            }
            for entry in &expr.node_opacity_entries {
                if entry.node_id == node_id {
                    opacity = entry.blend_mode.apply(opacity, entry.opacity, weight);
                }
            }
        }
        opacity.clamp(0.0, 1.0)
    }

    fn sample_driver_value(&self, driver: &PhysicsDriverSource) -> f32 {
        match *driver {
            PhysicsDriverSource::Param2DX { param_id } => self
                .effective_parameter_2d_value(param_id)
                .map(|xy| xy[0])
                .unwrap_or(0.0),
            PhysicsDriverSource::Param2DY { param_id } => self
                .effective_parameter_2d_value(param_id)
                .map(|xy| xy[1])
                .unwrap_or(0.0),
            PhysicsDriverSource::Param1D { param_id } => {
                if let (Ok(base), Some(param)) = (
                    self.base_parameter_1d_value(param_id),
                    self.parameters.get(&param_id),
                ) {
                    let with_expr = self.apply_expressions_to_param_1d(param_id, base);
                    self.apply_tracking_to_param_1d(param_id, with_expr)
                        .clamp(param.min, param.max)
                } else {
                    0.0
                }
            }
        }
    }

    fn effective_physics_rig(&self, rig_id: PhysicsRigId) -> Option<SpringPhysicsRig> {
        let mut rig = self.physics_rigs.get(&rig_id)?.clone();
        if let Some(preview) = self.preview_physics_configs.get(&rig_id) {
            rig.enabled = preview.enabled;
            rig.stiffness = preview.stiffness;
            rig.damping = preview.damping;
            rig.input_gain = preview.input_gain;
            rig.velocity_gain = preview.velocity_gain;
        }
        Some(rig)
    }

    fn physics_offset_for_param(&self, param_id: ParamId) -> f32 {
        if !self.physics_enabled {
            return 0.0;
        }
        let mut offset = 0.0f32;
        for &rig_id in self.physics_rigs.keys() {
            let Some(rig) = self.effective_physics_rig(rig_id) else {
                continue;
            };
            if rig.enabled && rig.target_param_id == param_id {
                if let Some(state) = self.physics_states.get(&rig_id) {
                    offset += state.position;
                }
            }
        }
        offset
    }

    pub fn set_physics_enabled(&mut self, enabled: bool) {
        self.physics_enabled = enabled;
        if !enabled {
            self.reset_physics();
        }
    }

    pub fn reset_physics(&mut self) {
        let rigs: Vec<(PhysicsRigId, SpringPhysicsRig)> = self
            .physics_rigs
            .keys()
            .filter_map(|&id| self.effective_physics_rig(id).map(|rig| (id, rig)))
            .collect();
        for (id, rig) in rigs {
            let driver_val = self.sample_driver_value(&rig.driver);
            self.physics_states
                .insert(id, SpringRuntimeState::settled_at(&rig, driver_val));
        }
    }

    pub fn is_physics_settled(&self) -> bool {
        if !self.are_expressions_settled()
            || !self.is_tracking_settled()
            || self.clip_blend.is_some()
        {
            return false;
        }
        if !self.physics_enabled {
            return true;
        }
        for &rig_id in self.physics_rigs.keys() {
            let Some(rig) = self.effective_physics_rig(rig_id) else {
                continue;
            };
            if !rig.enabled {
                continue;
            }
            let driver_val = self.sample_driver_value(&rig.driver);
            let Some(state) = self.physics_states.get(&rig_id) else {
                return false;
            };
            if !state.is_settled(&rig, driver_val) {
                return false;
            }
        }
        true
    }

    /// Deterministically advances transient runtime expression fades, live tracking/lip-sync
    /// envelopes, clip crossfade transitions, timeline playback (optional), and spring/pendulum
    /// physics integration by `dt_seconds`. Never bumps `document_revision`.
    pub fn step_simulation(
        &mut self,
        dt_seconds: f32,
        advance_timeline: bool,
    ) -> Result<(), CoreError> {
        if !dt_seconds.is_finite() || dt_seconds < 0.0 {
            return Err(CoreError::NonFiniteValue {
                field: "simulation.dt_seconds",
            });
        }
        let clamped_dt = dt_seconds.min(crate::physics::PHYSICS_MAX_STEP_DT);
        if clamped_dt > 0.0 {
            for st in self.expression_states.values_mut() {
                st.step(clamped_dt);
            }
            let frame = self.live_tracking_frame;
            let live_on = self.live_tracking_enabled;
            for (id, binding) in &self.tracking_bindings {
                let st = self.tracking_states.entry(*id).or_default();
                if live_on && binding.enabled {
                    let raw = frame.sample_channel(binding.channel);
                    st.step(binding, raw, clamped_dt);
                } else {
                    st.decay_to_zero(binding, clamped_dt);
                }
            }
            if let Some(mut blend) = self.clip_blend {
                blend.elapsed += clamped_dt;
                if advance_timeline {
                    if let Some(from_clip) = self.animation_clips.get(&blend.from_clip_id) {
                        blend.from_time = from_clip.wrap_or_clamp_time(blend.from_time + clamped_dt);
                    }
                }
                if blend.elapsed >= blend.duration {
                    self.clip_blend = None;
                } else {
                    self.clip_blend = Some(blend);
                }
            }
        }
        if advance_timeline {
            if let Some(clip_id) = self.active_clip_id {
                if let Some(clip) = self.animation_clips.get(&clip_id) {
                    self.preview_parameters.clear();
                    self.preview_parameters_2d.clear();
                    self.timeline_active = true;
                    self.timeline_time = clip.wrap_or_clamp_time(self.timeline_time + clamped_dt);
                }
            }
        }
        if !self.physics_enabled || clamped_dt <= 0.0 {
            return Ok(());
        }
        let rig_ids: Vec<PhysicsRigId> = self.physics_rigs.keys().copied().collect();
        for rig_id in rig_ids {
            let Some(rig) = self.effective_physics_rig(rig_id) else {
                continue;
            };
            let driver_val = self.sample_driver_value(&rig.driver);
            let state = self
                .physics_states
                .entry(rig_id)
                .or_insert_with(|| SpringRuntimeState::settled_at(&rig, driver_val));
            state.step(&rig, driver_val, clamped_dt);
        }
        Ok(())
    }

    /// Scrubs the active animation clip to `time_seconds` transiently without mutating
    /// persisted defaults or `document_revision`.
    pub fn scrub_timeline(&mut self, time_seconds: f32) -> Result<TimelineSnapshot, CoreError> {
        if !time_seconds.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "timeline.time_seconds",
            });
        }
        let clip_id = self.active_clip_id.ok_or(CoreError::UnknownClip {
            clip_id: ClipId(1),
        })?;
        let duration = self
            .animation_clips
            .get(&clip_id)
            .ok_or(CoreError::UnknownClip { clip_id })?
            .duration;
        self.preview_parameters.clear();
        self.preview_parameters_2d.clear();
        self.clip_blend = None;
        self.timeline_active = true;
        self.timeline_time = time_seconds.clamp(0.0, duration);
        self.timeline_snapshot()
            .ok_or(CoreError::UnknownClip { clip_id })
    }

    /// Switches the active runtime animation clip with an optional smoothstep crossfade
    /// (`crossfade_sec` clamped to `[0.0, 2.0]`). Never bumps `document_revision`.
    pub fn set_active_clip(
        &mut self,
        clip_id: ClipId,
        crossfade_sec: f32,
    ) -> Result<TimelineSnapshot, CoreError> {
        if !crossfade_sec.is_finite() || crossfade_sec < 0.0 {
            return Err(CoreError::NonFiniteValue {
                field: "timeline.crossfade_sec",
            });
        }
        if !self.animation_clips.contains_key(&clip_id) {
            return Err(CoreError::UnknownClip { clip_id });
        }
        let clamped_fade = crossfade_sec.clamp(0.0, MAX_CLIP_CROSSFADE_SEC);
        if let Some(prev_id) = self.active_clip_id {
            if prev_id != clip_id && clamped_fade > 1e-4 && self.timeline_active {
                self.clip_blend = Some(ClipBlendState {
                    from_clip_id: prev_id,
                    from_time: self.timeline_time,
                    elapsed: 0.0,
                    duration: clamped_fade,
                });
            } else {
                self.clip_blend = None;
            }
        } else {
            self.clip_blend = None;
        }
        self.active_clip_id = Some(clip_id);
        self.timeline_time = 0.0;
        self.preview_parameters.clear();
        self.preview_parameters_2d.clear();
        self.timeline_snapshot()
            .ok_or(CoreError::UnknownClip { clip_id })
    }

    /// Deactivates transient timeline override so evaluation returns to persisted defaults/previews.
    pub fn clear_timeline_playback(&mut self) {
        self.timeline_active = false;
        self.timeline_time = 0.0;
        self.clip_blend = None;
        self.reset_physics();
    }

    pub fn set_physics_rig_config(
        &mut self,
        rig_id: PhysicsRigId,
        enabled: bool,
        stiffness: f32,
        damping: f32,
        input_gain: f32,
        velocity_gain: f32,
    ) -> Result<PhysicsRigSnapshot, CoreError> {
        let mut updated = self
            .physics_rigs
            .get(&rig_id)
            .ok_or(CoreError::UnknownPhysicsRig { rig_id })?
            .clone();
        updated.enabled = enabled;
        updated.stiffness = stiffness;
        updated.damping = damping;
        updated.input_gain = input_gain;
        updated.velocity_gain = velocity_gain;
        updated.validate()?;
        self.preview_physics_configs.remove(&rig_id);
        self.physics_rigs.insert(rig_id, updated.clone());
        if !enabled {
            let driver_val = self.sample_driver_value(&updated.driver);
            self.physics_states
                .insert(rig_id, SpringRuntimeState::settled_at(&updated, driver_val));
        }
        self.physics_rig_snapshot(rig_id)
    }

    /// Sets a transient runtime preview for a spring physics rig while dragging inspector sliders.
    /// Does not mutate persisted rig config or bump `document_revision`.
    pub fn set_physics_rig_preview(
        &mut self,
        rig_id: PhysicsRigId,
        enabled: bool,
        stiffness: f32,
        damping: f32,
        input_gain: f32,
        velocity_gain: f32,
    ) -> Result<PhysicsRigSnapshot, CoreError> {
        let mut candidate = self
            .physics_rigs
            .get(&rig_id)
            .ok_or(CoreError::UnknownPhysicsRig { rig_id })?
            .clone();
        candidate.enabled = enabled;
        candidate.stiffness = stiffness;
        candidate.damping = damping;
        candidate.input_gain = input_gain;
        candidate.velocity_gain = velocity_gain;
        candidate.validate()?;
        self.preview_physics_configs.insert(
            rig_id,
            PhysicsRigPreview {
                enabled,
                stiffness,
                damping,
                input_gain,
                velocity_gain,
            },
        );
        if !enabled {
            let driver_val = self.sample_driver_value(&candidate.driver);
            self.physics_states
                .insert(rig_id, SpringRuntimeState::settled_at(&candidate, driver_val));
        }
        self.physics_rig_snapshot(rig_id)
    }

    /// Clears a transient spring physics rig preview, reverting evaluation to persisted config.
    pub fn clear_physics_rig_preview(&mut self, rig_id: PhysicsRigId) {
        self.preview_physics_configs.remove(&rig_id);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn upsert_timeline_keyframe(
        &mut self,
        clip_id: ClipId,
        track_id: &str,
        time: f32,
        value: f32,
        easing: TimelineEasing,
        out_handle: Option<[f32; 2]>,
        in_handle: Option<[f32; 2]>,
    ) -> Result<TimelineSnapshot, CoreError> {
        let target = {
            let clip = self
                .animation_clips
                .get(&clip_id)
                .ok_or(CoreError::UnknownClip { clip_id })?;
            let track = clip
                .tracks
                .iter()
                .find(|t| t.id == track_id)
                .ok_or_else(|| CoreError::InvalidClip {
                    clip_id,
                    message: format!("unknown timeline track '{track_id}'"),
                })?;
            track.target.clone()
        };
        let (min, max) = self.timeline_target_bounds(&target)?;
        if !value.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "timeline.keyframe.value",
            });
        }
        if value < min || value > max {
            return Err(CoreError::InvalidClip {
                clip_id,
                message: format!(
                    "keyframe value ({value}) outside track target range [{min}, {max}]"
                ),
            });
        }
        let clip = self
            .animation_clips
            .get_mut(&clip_id)
            .ok_or(CoreError::UnknownClip { clip_id })?;
        let duration = clip.duration;
        let track = clip
            .tracks
            .iter_mut()
            .find(|t| t.id == track_id)
            .ok_or_else(|| CoreError::InvalidClip {
                clip_id,
                message: format!("unknown timeline track '{track_id}'"),
            })?;
        track.upsert_keyframe(clip_id, duration, time, value, easing, out_handle, in_handle)?;
        self.active_clip_id = Some(clip_id);
        self.timeline_snapshot()
            .ok_or(CoreError::UnknownClip { clip_id })
    }

    pub fn delete_timeline_keyframe(
        &mut self,
        clip_id: ClipId,
        track_id: &str,
        time: f32,
    ) -> Result<TimelineSnapshot, CoreError> {
        let clip = self
            .animation_clips
            .get_mut(&clip_id)
            .ok_or(CoreError::UnknownClip { clip_id })?;
        let track = clip
            .tracks
            .iter_mut()
            .find(|t| t.id == track_id)
            .ok_or_else(|| CoreError::InvalidClip {
                clip_id,
                message: format!("unknown timeline track '{track_id}'"),
            })?;
        track.delete_keyframe(clip_id, time)?;
        self.timeline_snapshot()
            .ok_or(CoreError::UnknownClip { clip_id })
    }

    pub fn create_animation_clip(
        &mut self,
        name: String,
        duration: f32,
        fps: f32,
        looping: bool,
    ) -> Result<TimelineSnapshot, CoreError> {
        let next_id = ClipId(
            self.animation_clips
                .keys()
                .next_back()
                .map(|id| id.0 + 1)
                .unwrap_or(1),
        );
        let physics_targets: HashSet<ParamId> = self
            .physics_rigs
            .values()
            .map(|r| r.target_param_id)
            .collect();
        let mut tracks = Vec::new();
        for p2d in self.parameters_2d.values() {
            tracks.push(TimelineTrack {
                id: format!("p2d_{}_x", p2d.id.0),
                label: p2d.x_name.clone(),
                target: TimelineTarget::Param2DX { param_id: p2d.id },
                keyframes: vec![
                    TimelineKeyframe::new(0.0, p2d.default_x, TimelineEasing::EaseInOut),
                    TimelineKeyframe::new(duration, p2d.default_x, TimelineEasing::Linear),
                ],
            });
            tracks.push(TimelineTrack {
                id: format!("p2d_{}_y", p2d.id.0),
                label: p2d.y_name.clone(),
                target: TimelineTarget::Param2DY { param_id: p2d.id },
                keyframes: vec![
                    TimelineKeyframe::new(0.0, p2d.default_y, TimelineEasing::EaseInOut),
                    TimelineKeyframe::new(duration, p2d.default_y, TimelineEasing::Linear),
                ],
            });
        }
        for param in self.parameters.values() {
            if physics_targets.contains(&param.id) {
                continue;
            }
            tracks.push(TimelineTrack {
                id: format!("p1d_{}", param.id.0),
                label: param.name.clone(),
                target: TimelineTarget::Param1D { param_id: param.id },
                keyframes: vec![
                    TimelineKeyframe::new(0.0, param.default_value, TimelineEasing::EaseInOut),
                    TimelineKeyframe::new(duration, param.default_value, TimelineEasing::Linear),
                ],
            });
        }
        let clip = AnimationClip {
            id: next_id,
            name: name.trim().to_string(),
            duration,
            fps,
            looping,
            tracks,
        };
        clip.validate()?;
        self.animation_clips.insert(next_id, clip);
        self.active_clip_id = Some(next_id);
        self.timeline_time = 0.0;
        self.clip_blend = None;
        self.timeline_snapshot()
            .ok_or(CoreError::UnknownClip { clip_id: next_id })
    }

    pub fn update_animation_clip(
        &mut self,
        clip_id: ClipId,
        name: String,
        duration: f32,
        fps: f32,
        looping: bool,
    ) -> Result<TimelineSnapshot, CoreError> {
        let mut updated = self
            .animation_clips
            .get(&clip_id)
            .ok_or(CoreError::UnknownClip { clip_id })?
            .clone();
        updated.name = name.trim().to_string();
        updated.duration = duration;
        updated.fps = fps;
        updated.looping = looping;
        updated.validate()?;
        self.animation_clips.insert(clip_id, updated);
        if self.active_clip_id == Some(clip_id) && self.timeline_time > duration {
            self.timeline_time = duration;
        }
        self.timeline_snapshot()
            .ok_or(CoreError::UnknownClip { clip_id })
    }

    pub fn delete_animation_clip(&mut self, clip_id: ClipId) -> Result<String, CoreError> {
        let removed = self
            .animation_clips
            .remove(&clip_id)
            .ok_or(CoreError::UnknownClip { clip_id })?;
        if let Some(blend) = self.clip_blend {
            if blend.from_clip_id == clip_id {
                self.clip_blend = None;
            }
        }
        if self.active_clip_id == Some(clip_id) {
            self.active_clip_id = self.animation_clips.keys().next().copied();
            self.timeline_time = 0.0;
            self.clip_blend = None;
            if self.active_clip_id.is_none() {
                self.timeline_active = false;
            }
        }
        Ok(removed.name)
    }

    pub fn physics_rig_snapshot(&self, rig_id: PhysicsRigId) -> Result<PhysicsRigSnapshot, CoreError> {
        let rig = self
            .effective_physics_rig(rig_id)
            .ok_or(CoreError::UnknownPhysicsRig { rig_id })?;
        let target_param_name = self
            .parameters
            .get(&rig.target_param_id)
            .map(|p| p.name.clone())
            .unwrap_or_else(|| format!("Param#{}", rig.target_param_id.0));
        let driver_value = self.sample_driver_value(&rig.driver);
        let state = self
            .physics_states
            .get(&rig_id)
            .copied()
            .unwrap_or_else(|| SpringRuntimeState::settled_at(&rig, driver_value));
        let effective_output = if self.physics_enabled && rig.enabled {
            state.position
        } else {
            0.0
        };
        Ok(PhysicsRigSnapshot {
            rig_id: rig.id.0,
            name: rig.name.clone(),
            driver: rig.driver.clone(),
            target_param_id: rig.target_param_id.0,
            target_param_name,
            stiffness: rig.stiffness,
            damping: rig.damping,
            input_gain: rig.input_gain,
            velocity_gain: rig.velocity_gain,
            max_output: rig.max_output,
            enabled: rig.enabled,
            current_output: effective_output,
            current_velocity: if self.physics_enabled && rig.enabled {
                state.velocity
            } else {
                0.0
            },
            driver_value,
            is_settled: !self.physics_enabled || state.is_settled(&rig, driver_value),
        })
    }

    pub fn physics_rig_snapshots(&self) -> Vec<PhysicsRigSnapshot> {
        self.physics_rigs
            .keys()
            .filter_map(|&id| self.physics_rig_snapshot(id).ok())
            .collect()
    }

    pub fn timeline_snapshot(&self) -> Option<TimelineSnapshot> {
        let clip_id = self.active_clip_id?;
        let clip = self.animation_clips.get(&clip_id)?;
        let tracks = clip
            .tracks
            .iter()
            .map(|track| {
                let (min, max) = self
                    .timeline_target_bounds(&track.target)
                    .unwrap_or((-1.0, 1.0));
                let current_value = match track.target {
                    TimelineTarget::Param1D { param_id } => {
                        self.effective_parameter_value(param_id).unwrap_or(0.0)
                    }
                    TimelineTarget::Param2DX { param_id } => self
                        .effective_parameter_2d_value(param_id)
                        .map(|xy| xy[0])
                        .unwrap_or(0.0),
                    TimelineTarget::Param2DY { param_id } => self
                        .effective_parameter_2d_value(param_id)
                        .map(|xy| xy[1])
                        .unwrap_or(0.0),
                };
                let curve_samples = track.sample_curve_points(clip.duration, min, max);
                TimelineTrackSnapshot {
                    id: track.id.clone(),
                    label: track.label.clone(),
                    target: track.target.clone(),
                    min,
                    max,
                    current_value,
                    keyframes: track.keyframes.clone(),
                    curve_samples,
                }
            })
            .collect();
        let clips = self
            .animation_clips
            .values()
            .map(|c| AnimationClipSummary {
                clip_id: c.id.0,
                name: c.name.clone(),
                duration: c.duration,
                fps: c.fps,
                looping: c.looping,
                track_count: c.tracks.len(),
                is_active: c.id == clip.id,
            })
            .collect();
        let (blend_progress, blending_from_clip_id) = match self.clip_blend {
            Some(blend) => {
                let raw = if blend.duration <= 1e-6 {
                    1.0
                } else {
                    (blend.elapsed / blend.duration).clamp(0.0, 1.0)
                };
                (raw, Some(blend.from_clip_id.0))
            }
            None => (1.0, None),
        };
        Some(TimelineSnapshot {
            clip_id: clip.id.0,
            name: clip.name.clone(),
            duration: clip.duration,
            fps: clip.fps,
            looping: clip.looping,
            current_time: self.timeline_time,
            timeline_active: self.timeline_active,
            physics_enabled: self.physics_enabled,
            is_physics_settled: self.is_physics_settled(),
            tracks,
            clips,
            blend_progress,
            blending_from_clip_id,
        })
    }

    pub fn set_node_transform(
        &mut self,
        node_id: NodeId,
        transform: Transform2D,
    ) -> Result<(), CoreError> {
        transform.validate()?;
        let node = self
            .nodes
            .get_mut(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        node.transform = transform;
        Ok(())
    }

    pub fn set_node_opacity(&mut self, node_id: NodeId, opacity: f32) -> Result<(), CoreError> {
        if !opacity.is_finite() || opacity < 0.0 || opacity > 1.0 {
            return Err(CoreError::InvalidOpacity { node_id, opacity });
        }
        let node = self
            .nodes
            .get_mut(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        node.opacity = opacity;
        self.preview_node_opacities.remove(&node_id);
        Ok(())
    }

    /// Sets a transient runtime opacity preview for `node_id` while dragging inspector sliders.
    /// Does not mutate persisted node opacity or bump `document_revision`.
    pub fn set_node_opacity_preview(
        &mut self,
        node_id: NodeId,
        opacity: f32,
    ) -> Result<(), CoreError> {
        if !opacity.is_finite() || opacity < 0.0 || opacity > 1.0 {
            return Err(CoreError::InvalidOpacity { node_id, opacity });
        }
        if !self.nodes.contains_key(&node_id) {
            return Err(CoreError::UnknownNode { node_id });
        }
        self.preview_node_opacities.insert(node_id, opacity);
        Ok(())
    }

    /// Clears a transient opacity preview for `node_id`, restoring persisted node opacity.
    pub fn clear_node_opacity_preview(&mut self, node_id: NodeId) {
        self.preview_node_opacities.remove(&node_id);
    }

    pub fn set_node_visibility(&mut self, node_id: NodeId, visible: bool) -> Result<(), CoreError> {
        let node = self
            .nodes
            .get_mut(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        node.visible = visible;
        Ok(())
    }

    pub fn set_node_draw_order(
        &mut self,
        node_id: NodeId,
        draw_order: i32,
    ) -> Result<(), CoreError> {
        let node = self
            .nodes
            .get_mut(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        node.draw_order = draw_order;
        Ok(())
    }

    pub fn rename_node(&mut self, node_id: NodeId, name: String) -> Result<(), CoreError> {
        let trimmed = name.trim();
        if trimmed.is_empty() || trimmed.len() > 64 {
            return Err(CoreError::EmptyNodeName { node_id });
        }
        let node = self
            .nodes
            .get_mut(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        node.name = trimmed.to_string();
        Ok(())
    }

    pub fn set_node_blend_mode(
        &mut self,
        node_id: NodeId,
        blend_mode: BlendMode,
    ) -> Result<(), CoreError> {
        let node = self
            .nodes
            .get_mut(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        node.blend_mode = blend_mode;
        Ok(())
    }

    pub fn set_node_masking(
        &mut self,
        node_id: NodeId,
        mask_mode: MaskMode,
        mask_threshold: f32,
        mask_source_ids: Vec<NodeId>,
    ) -> Result<(), CoreError> {
        if !self.nodes.contains_key(&node_id) {
            return Err(CoreError::UnknownNode { node_id });
        }
        if !mask_threshold.is_finite()
            || mask_threshold < MIN_MASK_THRESHOLD
            || mask_threshold > MAX_MASK_THRESHOLD
        {
            return Err(CoreError::InvalidMaskThreshold {
                node_id,
                threshold: mask_threshold,
            });
        }
        let mut deduped = Vec::with_capacity(mask_source_ids.len());
        for src_id in mask_source_ids {
            if src_id == node_id {
                return Err(CoreError::SelfMasking { node_id });
            }
            if !self.nodes.contains_key(&src_id) {
                return Err(CoreError::UnknownNode { node_id: src_id });
            }
            if !deduped.contains(&src_id) {
                deduped.push(src_id);
            }
        }
        let node = self
            .nodes
            .get_mut(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        node.mask_mode = mask_mode;
        node.mask_threshold = mask_threshold;
        node.mask_source_ids = deduped;
        Ok(())
    }

    /// Reparents `node_id` to `parent_id`, rejecting unknown parents and any direct or indirect
    /// hierarchy cycle (`node -> ... -> node`).
    pub fn reparent_node(
        &mut self,
        node_id: NodeId,
        parent_id: Option<NodeId>,
    ) -> Result<(), CoreError> {
        if !self.nodes.contains_key(&node_id) {
            return Err(CoreError::UnknownNode { node_id });
        }
        if let Some(target_parent) = parent_id {
            if !self.nodes.contains_key(&target_parent) {
                return Err(CoreError::UnknownNode {
                    node_id: target_parent,
                });
            }
            // Walk up from target_parent; if we encounter node_id, reparenting would create a cycle.
            let mut cur = Some(target_parent);
            let mut visited: HashSet<NodeId> = HashSet::new();
            while let Some(id) = cur {
                if id == node_id {
                    return Err(CoreError::HierarchyCycle { node_id });
                }
                if !visited.insert(id) {
                    return Err(CoreError::HierarchyCycle { node_id: id });
                }
                cur = self.nodes.get(&id).and_then(|n| n.parent_id);
            }
        }
        let node = self
            .nodes
            .get_mut(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        node.parent_id = parent_id;
        Ok(())
    }

    /// Replaces the straight-alpha sRGB RGBA source pixels of an existing stable `TextureId`.
    pub fn replace_texture(
        &mut self,
        texture_id: TextureId,
        width: u32,
        height: u32,
        straight_srgb_rgba: Vec<u8>,
    ) -> Result<(), CoreError> {
        if !self.textures.contains_key(&texture_id) {
            return Err(CoreError::UnknownTexture { texture_id });
        }
        let asset = TextureAsset::new(texture_id, width, height, straight_srgb_rgba)?;
        self.textures.insert(texture_id, Arc::new(asset));
        Ok(())
    }

    /// Sets a transient runtime preview value for a 1D parameter.
    /// Does NOT mutate persisted document defaults, keyforms, or `document_revision`.
    pub fn set_parameter_preview(
        &mut self,
        param_id: ParamId,
        value: f32,
    ) -> Result<ParameterSnapshot, CoreError> {
        let param = self
            .parameters
            .get(&param_id)
            .ok_or(CoreError::UnknownParameter { param_id })?;
        let clamped = param.clamp_value(value)?;
        self.preview_parameters.insert(param_id, clamped);
        self.parameter_snapshot(param_id)
    }

    /// Discards the transient preview override for a parameter, restoring evaluation to its
    /// persisted `default_value` without mutating `document_revision`.
    pub fn discard_parameter_preview(
        &mut self,
        param_id: ParamId,
    ) -> Result<ParameterSnapshot, CoreError> {
        if !self.parameters.contains_key(&param_id) {
            return Err(CoreError::UnknownParameter { param_id });
        }
        self.preview_parameters.remove(&param_id);
        self.parameter_snapshot(param_id)
    }

    /// Commits the parameter's current effective (preview) value as its persisted `default_value`
    /// in the document, clears the transient preview flag, and increments `document_revision`.
    pub fn commit_parameter_default(
        &mut self,
        param_id: ParamId,
    ) -> Result<ParameterSnapshot, CoreError> {
        let effective = self.effective_parameter_value(param_id)?;
        let param = self
            .parameters
            .get_mut(&param_id)
            .ok_or(CoreError::UnknownParameter { param_id })?;
        param.default_value = effective;
        self.preview_parameters.remove(&param_id);
        self.document_revision = self.document_revision.saturating_add(1);
        self.parameter_snapshot(param_id)
    }

    /// Explicitly sets a persisted default value (rejecting out-of-range or non-finite values),
    /// clears any transient preview for that parameter, and increments `document_revision`.
    pub fn set_parameter_default(
        &mut self,
        param_id: ParamId,
        default_value: f32,
    ) -> Result<ParameterSnapshot, CoreError> {
        let param = self
            .parameters
            .get_mut(&param_id)
            .ok_or(CoreError::UnknownParameter { param_id })?;
        if !default_value.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "parameter.default_value",
            });
        }
        if default_value < param.min || default_value > param.max {
            return Err(CoreError::DefaultOutOfRange {
                param_id,
                default_value,
                min: param.min,
                max: param.max,
            });
        }
        param.default_value = default_value;
        self.preview_parameters.remove(&param_id);
        self.document_revision = self.document_revision.saturating_add(1);
        self.parameter_snapshot(param_id)
    }

    /// Persists the currently evaluated displacement at the parameter's effective value as an
    /// authored keyform knot in the document, incrementing `document_revision`.
    pub fn commit_parameter_keyform(
        &mut self,
        param_id: ParamId,
    ) -> Result<ParameterSnapshot, CoreError> {
        let effective = self.effective_parameter_value(param_id)?;
        let (clamped, deltas) = {
            let param = self
                .parameters
                .get(&param_id)
                .ok_or(CoreError::UnknownParameter { param_id })?;
            param.evaluate_deltas(effective)?
        };
        let param = self
            .parameters
            .get_mut(&param_id)
            .ok_or(CoreError::UnknownParameter { param_id })?;
        param.upsert_keyform(clamped, deltas)?;
        self.document_revision = self.document_revision.saturating_add(1);
        self.parameter_snapshot(param_id)
    }

    /// Persists explicit vertex displacement deltas at `key_value` as an authored keyform,
    /// validating bounds and vertex count and incrementing `document_revision`.
    pub fn upsert_parameter_keyform(
        &mut self,
        param_id: ParamId,
        key_value: f32,
        vertex_deltas: Vec<[f32; 2]>,
    ) -> Result<ParameterSnapshot, CoreError> {
        let param = self
            .parameters
            .get_mut(&param_id)
            .ok_or(CoreError::UnknownParameter { param_id })?;
        param.upsert_keyform(key_value, vertex_deltas)?;
        self.document_revision = self.document_revision.saturating_add(1);
        self.parameter_snapshot(param_id)
    }

    pub fn effective_parameter_value(&self, param_id: ParamId) -> Result<f32, CoreError> {
        let param = self
            .parameters
            .get(&param_id)
            .ok_or(CoreError::UnknownParameter { param_id })?;
        let base = self.base_parameter_1d_value(param_id)?;
        let with_expr = self.apply_expressions_to_param_1d(param_id, base);
        let with_tracking = self.apply_tracking_to_param_1d(param_id, with_expr);
        let physics = self.physics_offset_for_param(param_id);
        Ok((with_tracking + physics).clamp(param.min, param.max))
    }

    pub fn parameter_snapshot(&self, param_id: ParamId) -> Result<ParameterSnapshot, CoreError> {
        let param = self
            .parameters
            .get(&param_id)
            .ok_or(CoreError::UnknownParameter { param_id })?;
        let effective = self.effective_parameter_value(param_id)?;
        let is_preview_active = self.preview_parameters.contains_key(&param_id);
        Ok(param.snapshot(effective, is_preview_active, self.document_revision))
    }

    pub fn parameter_snapshots(&self) -> Vec<ParameterSnapshot> {
        self.parameters
            .values()
            .map(|param| {
                let effective = self
                    .effective_parameter_value(param.id)
                    .unwrap_or(param.default_value);
                let is_preview_active = self.preview_parameters.contains_key(&param.id);
                param.snapshot(effective, is_preview_active, self.document_revision)
            })
            .collect()
    }

    /// Sets a transient runtime preview `(x, y)` for a 2D rigging parameter without bumping revision.
    pub fn set_parameter_2d_preview(
        &mut self,
        param_id: Param2DId,
        x: f32,
        y: f32,
    ) -> Result<Parameter2DSnapshot, CoreError> {
        let param = self
            .parameters_2d
            .get(&param_id)
            .ok_or(CoreError::UnknownParameter2D { param_id })?;
        let clamped = param.clamp_xy(x, y)?;
        self.preview_parameters_2d.insert(param_id, clamped);
        self.parameter_2d_snapshot(param_id)
    }

    /// Discards the transient preview for a 2D parameter, restoring persisted defaults.
    pub fn discard_parameter_2d_preview(
        &mut self,
        param_id: Param2DId,
    ) -> Result<Parameter2DSnapshot, CoreError> {
        if !self.parameters_2d.contains_key(&param_id) {
            return Err(CoreError::UnknownParameter2D { param_id });
        }
        self.preview_parameters_2d.remove(&param_id);
        self.parameter_2d_snapshot(param_id)
    }

    pub fn set_parameter_2d_default(
        &mut self,
        param_id: Param2DId,
        default_x: f32,
        default_y: f32,
    ) -> Result<Parameter2DSnapshot, CoreError> {
        let param = self
            .parameters_2d
            .get_mut(&param_id)
            .ok_or(CoreError::UnknownParameter2D { param_id })?;
        if !default_x.is_finite() || !default_y.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "parameter2d.default",
            });
        }
        if default_x < param.min_x
            || default_x > param.max_x
            || default_y < param.min_y
            || default_y > param.max_y
        {
            return Err(CoreError::InvalidParameter2D {
                param_id,
                message: format!(
                    "default ({default_x}, {default_y}) outside [{}, {}] x [{}, {}]",
                    param.min_x, param.max_x, param.min_y, param.max_y
                ),
            });
        }
        param.default_x = default_x;
        param.default_y = default_y;
        self.preview_parameters_2d.remove(&param_id);
        self.document_revision = self.document_revision.saturating_add(1);
        self.parameter_2d_snapshot(param_id)
    }

    pub fn commit_parameter_2d_default(
        &mut self,
        param_id: Param2DId,
    ) -> Result<Parameter2DSnapshot, CoreError> {
        let [ex, ey] = self.effective_parameter_2d_value(param_id)?;
        self.set_parameter_2d_default(param_id, ex, ey)
    }

    pub fn effective_parameter_2d_value(&self, param_id: Param2DId) -> Result<[f32; 2], CoreError> {
        let param = self
            .parameters_2d
            .get(&param_id)
            .ok_or(CoreError::UnknownParameter2D { param_id })?;
        let base = self.base_parameter_2d_value(param_id)?;
        let with_expr = self.apply_expressions_to_param_2d(param_id, base);
        let blended = self.apply_tracking_to_param_2d(param_id, with_expr);
        Ok([
            blended[0].clamp(param.min_x, param.max_x),
            blended[1].clamp(param.min_y, param.max_y),
        ])
    }

    pub fn parameter_2d_snapshot(
        &self,
        param_id: Param2DId,
    ) -> Result<Parameter2DSnapshot, CoreError> {
        let param = self
            .parameters_2d
            .get(&param_id)
            .ok_or(CoreError::UnknownParameter2D { param_id })?;
        let [ex, ey] = self.effective_parameter_2d_value(param_id)?;
        let is_preview_active = self.preview_parameters_2d.contains_key(&param_id);
        Ok(param.snapshot(ex, ey, is_preview_active, self.document_revision))
    }

    pub fn parameter_2d_snapshots(&self) -> Vec<Parameter2DSnapshot> {
        self.parameters_2d
            .values()
            .map(|param| {
                let [ex, ey] = self
                    .effective_parameter_2d_value(param.id)
                    .unwrap_or([param.default_x, param.default_y]);
                let is_preview_active = self.preview_parameters_2d.contains_key(&param.id);
                param.snapshot(ex, ey, is_preview_active, self.document_revision)
            })
            .collect()
    }

    /// Sets a transient live-drag world-space preview for sculpting a mesh vertex (with optional Soft Brush falloff).
    pub fn set_sculpt_preview_vertex(
        &mut self,
        node_id: NodeId,
        vertex_index: usize,
        world_position: [f32; 2],
        brush_radius: f32,
    ) -> Result<(), CoreError> {
        if !world_position[0].is_finite() || !world_position[1].is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "sculpt_preview.world_position",
            });
        }
        if !brush_radius.is_finite() || brush_radius < 0.0 {
            return Err(CoreError::NonFiniteValue {
                field: "sculpt_preview.brush_radius",
            });
        }
        let node = self
            .nodes
            .get(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        let mesh = self
            .meshes
            .get(&node.mesh_id)
            .ok_or(CoreError::UnknownMesh {
                mesh_id: node.mesh_id,
            })?;
        if vertex_index >= mesh.positions.len() {
            return Err(CoreError::VertexIndexOutOfBounds {
                node_id,
                vertex_index,
                vertex_count: mesh.positions.len(),
            });
        }
        self.sculpt_preview = Some((node_id, vertex_index, world_position, brush_radius));
        Ok(())
    }

    pub fn clear_sculpt_preview(&mut self) {
        self.sculpt_preview = None;
    }

    /// Picks the closest evaluated vertex index on `node_id` within `max_world_dist` of `world_pos`.
    pub fn pick_vertex_at_world(
        &self,
        node_id: NodeId,
        world_pos: [f32; 2],
        max_world_dist: f32,
    ) -> Result<Option<usize>, CoreError> {
        if !world_pos[0].is_finite() || !world_pos[1].is_finite() || !max_world_dist.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "pick_vertex.world_pos",
            });
        }
        let dl = self.evaluate_draw_list()?;
        let Some(item) = dl.items.iter().find(|i| i.node_id == node_id) else {
            return Ok(None);
        };
        let mut best_idx: Option<usize> = None;
        let mut best_dist_sq = max_world_dist.max(0.0) * max_world_dist.max(0.0);
        for (idx, chunk) in item.positions.chunks_exact(2).enumerate() {
            let dx = chunk[0] - world_pos[0];
            let dy = chunk[1] - world_pos[1];
            let d2 = dx * dx + dy * dy;
            if d2 <= best_dist_sq {
                best_dist_sq = d2;
                best_idx = Some(idx);
            }
        }
        Ok(best_idx)
    }

    /// Sculpts one or more vertices of `node_id` using canonical world-space targets.
    /// - If `param_id` is `Some(pid)`, solves exact inverse-world local deltas and upserts the
    ///   1D parameter keyform at its current effective value.
    /// - If `param_id` is `None`, solves rest-space positions and validates CCW non-inverted mesh topology.
    pub fn sculpt_mesh_vertices(
        &mut self,
        node_id: NodeId,
        param_id: Option<ParamId>,
        edits: &[VertexSculptEdit],
        brush_radius: f32,
    ) -> Result<usize, CoreError> {
        if edits.is_empty() {
            return Err(CoreError::InvalidFormat {
                message: "sculpt_mesh_vertices requires at least one vertex edit".to_string(),
            });
        }
        if !brush_radius.is_finite() || brush_radius < 0.0 {
            return Err(CoreError::NonFiniteValue {
                field: "sculpt.brush_radius",
            });
        }
        let node = self
            .nodes
            .get(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?
            .clone();
        let mesh = self
            .meshes
            .get(&node.mesh_id)
            .ok_or(CoreError::UnknownMesh {
                mesh_id: node.mesh_id,
            })?
            .clone();
        let vert_count = mesh.positions.len();

        for edit in edits {
            if !edit.world_position[0].is_finite() || !edit.world_position[1].is_finite() {
                return Err(CoreError::NonFiniteValue {
                    field: "sculpt.world_position",
                });
            }
            if edit.vertex_index >= vert_count {
                return Err(CoreError::VertexIndexOutOfBounds {
                    node_id,
                    vertex_index: edit.vertex_index,
                    vertex_count: vert_count,
                });
            }
        }

        let world = self.compute_world_matrix(node_id)?;
        if world.determinant().abs() <= 1e-8 {
            return Err(CoreError::NonFiniteValue {
                field: "sculpt.world_matrix_singular",
            });
        }
        let world_inv = world.inverse();

        // Accumulate 2D mesh-binding deltas (shared baseline for both keyform and rest sculpting)
        let mut deltas_2d = vec![[0.0f32, 0.0f32]; vert_count];
        for param2d in self.parameters_2d.values() {
            let [ex, ey] = self.effective_parameter_2d_value(param2d.id)?;
            param2d.accumulate_mesh_deltas_for_node(node_id, ex, ey, &mut deltas_2d)?;
        }

        // Pre-preview evaluated world positions so soft brush commit matches live preview 100%.
        let mut all_deltas = deltas_2d.clone();
        for param in self.parameters.values().filter(|p| p.node_id == node_id) {
            let eff = self.effective_parameter_value(param.id)?;
            let (_, d) = param.evaluate_deltas(eff)?;
            for (acc, dv) in all_deltas.iter_mut().zip(d.iter()) {
                acc[0] += dv[0];
                acc[1] += dv[1];
            }
        }
        let before_world: Vec<[f32; 2]> = mesh
            .positions
            .iter()
            .zip(all_deltas.iter())
            .map(|(p, d)| transform_point_2d(world, [p[0] + d[0], p[1] + d[1]]))
            .collect();

        let mut target_world = before_world.clone();
        let mut touched = vec![false; vert_count];
        for edit in edits {
            if brush_radius <= 1e-6 {
                target_world[edit.vertex_index] = edit.world_position;
                touched[edit.vertex_index] = true;
            } else {
                let anchor_world = before_world[edit.vertex_index];
                let delta_world = [
                    edit.world_position[0] - anchor_world[0],
                    edit.world_position[1] - anchor_world[1],
                ];
                for i in 0..vert_count {
                    let d = (before_world[i][0] - anchor_world[0])
                        .hypot(before_world[i][1] - anchor_world[1]);
                    let w = soft_brush_weight(d, brush_radius);
                    if w > 0.0 {
                        target_world[i][0] += delta_world[0] * w;
                        target_world[i][1] += delta_world[1] * w;
                        touched[i] = true;
                    }
                }
            }
        }
        let touched_count = touched.iter().filter(|&&t| t).count();

        if let Some(target_pid) = param_id {
            let target_param = self
                .parameters
                .get(&target_pid)
                .ok_or(CoreError::UnknownParameter {
                    param_id: target_pid,
                })?;
            if target_param.node_id != node_id {
                return Err(CoreError::InvalidFormat {
                    message: format!(
                        "{target_pid} is bound to {}, not {node_id}",
                        target_param.node_id
                    ),
                });
            }
            let effective_val = self.effective_parameter_value(target_pid)?;
            let (clamped_val, mut next_deltas) = target_param.evaluate_deltas(effective_val)?;

            // Subtract all OTHER 1D parameters + 2D mesh bindings so edited vertices land exactly under cursor
            let mut other_deltas = deltas_2d;
            for param in self
                .parameters
                .values()
                .filter(|p| p.node_id == node_id && p.id != target_pid)
            {
                let eff = self.effective_parameter_value(param.id)?;
                let (_, d) = param.evaluate_deltas(eff)?;
                for (acc, dv) in other_deltas.iter_mut().zip(d.iter()) {
                    acc[0] += dv[0];
                    acc[1] += dv[1];
                }
            }

            for i in 0..vert_count {
                if touched[i] {
                    let local_target = transform_point_2d(world_inv, target_world[i]);
                    let rest = mesh.positions[i];
                    let other = other_deltas[i];
                    next_deltas[i] = [
                        local_target[0] - rest[0] - other[0],
                        local_target[1] - rest[1] - other[1],
                    ];
                }
            }

            let param_mut = self
                .parameters
                .get_mut(&target_pid)
                .ok_or(CoreError::UnknownParameter {
                    param_id: target_pid,
                })?;
            param_mut.upsert_keyform(clamped_val, next_deltas)?;
        } else {
            // Sculpt rest mesh positions directly while respecting all active 1D + 2D deltas
            let mut next_positions = mesh.positions.clone();
            for i in 0..vert_count {
                if touched[i] {
                    let local_target = transform_point_2d(world_inv, target_world[i]);
                    let d = all_deltas[i];
                    next_positions[i] = [local_target[0] - d[0], local_target[1] - d[1]];
                }
            }
            let validated_mesh = MeshRestData::new(
                mesh.id,
                next_positions,
                mesh.uvs.clone(),
                mesh.indices.clone(),
            )?;
            self.meshes.insert(mesh.id, validated_mesh);
        }

        self.sculpt_preview = None;
        Ok(touched_count)
    }

    pub fn texture(&self, id: TextureId) -> Option<&TextureAsset> {
        self.textures.get(&id).map(|arc| arc.as_ref())
    }

    pub fn mesh(&self, id: MeshId) -> Option<&MeshRestData> {
        self.meshes.get(&id)
    }

    pub fn node(&self, id: NodeId) -> Option<&SceneNode> {
        self.nodes.get(&id)
    }

    pub fn parameter(&self, id: ParamId) -> Option<&Parameter1D> {
        self.parameters.get(&id)
    }

    pub fn parameter_2d(&self, id: Param2DId) -> Option<&Parameter2D> {
        self.parameters_2d.get(&id)
    }

    /// Composes a node's authored local Transform2D with additive 2D parameter rotation/transform
    /// deformers in deterministic Param2DId order.
    pub fn compute_effective_local_transform(&self, node_id: NodeId) -> Result<Transform2D, CoreError> {
        let node = self
            .nodes
            .get(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        let mut total_delta = TransformDelta2D::ZERO;
        for param2d in self.parameters_2d.values() {
            let [ex, ey] = self.effective_parameter_2d_value(param2d.id)?;
            let d = param2d.evaluate_transform_delta_for_node(node_id, ex, ey)?;
            total_delta = total_delta.add(d);
        }
        Ok(Transform2D {
            translation: [
                node.transform.translation[0] + total_delta.translation[0],
                node.transform.translation[1] + total_delta.translation[1],
            ],
            rotation: node.transform.rotation + total_delta.rotation,
            scale: [
                node.transform.scale[0] + total_delta.scale[0],
                node.transform.scale[1] + total_delta.scale[1],
            ],
            pivot: node.transform.pivot,
        })
    }

    pub fn compute_world_matrix(&self, node_id: NodeId) -> Result<Mat4, CoreError> {
        let mut chain: Vec<NodeId> = Vec::new();
        let mut visited: HashSet<NodeId> = HashSet::new();
        let mut current = Some(node_id);

        while let Some(id) = current {
            if !visited.insert(id) {
                return Err(CoreError::HierarchyCycle { node_id: id });
            }
            let node = self
                .nodes
                .get(&id)
                .ok_or(CoreError::UnknownNode { node_id: id })?;
            chain.push(id);
            current = node.parent_id;
        }

        let mut world = Mat4::IDENTITY;
        for id in chain.into_iter().rev() {
            let local = self.compute_effective_local_transform(id)?.local_matrix();
            world = compose_world_matrix(world, local);
        }
        Ok(world)
    }

    pub fn compute_effective_visibility(&self, node_id: NodeId) -> Result<bool, CoreError> {
        let mut visited: HashSet<NodeId> = HashSet::new();
        let mut current = Some(node_id);
        while let Some(id) = current {
            if !visited.insert(id) {
                return Err(CoreError::HierarchyCycle { node_id: id });
            }
            let node = self
                .nodes
                .get(&id)
                .ok_or(CoreError::UnknownNode { node_id: id })?;
            if !node.visible {
                return Ok(false);
            }
            current = node.parent_id;
        }
        Ok(true)
    }

    pub fn compute_effective_opacity(&self, node_id: NodeId) -> Result<f32, CoreError> {
        let mut visited: HashSet<NodeId> = HashSet::new();
        let mut current = Some(node_id);
        let mut opacity = 1.0f32;
        while let Some(id) = current {
            if !visited.insert(id) {
                return Err(CoreError::HierarchyCycle { node_id: id });
            }
            let node = self
                .nodes
                .get(&id)
                .ok_or(CoreError::UnknownNode { node_id: id })?;
            let base_node_opacity = self
                .preview_node_opacities
                .get(&id)
                .copied()
                .unwrap_or(node.opacity);
            let node_opacity = self.apply_expressions_to_node_opacity(id, base_node_opacity);
            opacity *= node_opacity;
            current = node.parent_id;
        }
        Ok(opacity.clamp(0.0, 1.0))
    }

    fn evaluate_node_draw_item(
        &self,
        node: &SceneNode,
        effective_opacity: f32,
    ) -> Result<DrawItem, CoreError> {
        let mesh = self
            .meshes
            .get(&node.mesh_id)
            .ok_or(CoreError::UnknownMesh {
                mesh_id: node.mesh_id,
            })?;
        if !self.textures.contains_key(&node.texture_id) {
            return Err(CoreError::UnknownTexture {
                texture_id: node.texture_id,
            });
        }

        // Compose additive local-space vertex deltas from all bound 1D (incl. physics) and 2D parameters.
        let mut local_positions = mesh.positions.clone();
        for param in self.parameters.values().filter(|p| p.node_id == node.id) {
            let effective = self.effective_parameter_value(param.id)?;
            let (_, deltas) = param.evaluate_deltas(effective)?;
            for (pos, delta) in local_positions.iter_mut().zip(deltas.iter()) {
                pos[0] += delta[0];
                pos[1] += delta[1];
            }
        }
        if !self.parameters_2d.is_empty() {
            let mut deltas_2d = vec![[0.0f32, 0.0f32]; local_positions.len()];
            for param2d in self.parameters_2d.values() {
                let [ex, ey] = self.effective_parameter_2d_value(param2d.id)?;
                param2d.accumulate_mesh_deltas_for_node(node.id, ex, ey, &mut deltas_2d)?;
            }
            for (pos, delta) in local_positions.iter_mut().zip(deltas_2d.iter()) {
                pos[0] += delta[0];
                pos[1] += delta[1];
            }
        }

        let world = self.compute_world_matrix(node.id)?;

        let mut evaluated_points: Vec<[f32; 2]> = Vec::with_capacity(local_positions.len());
        let mut flat_uvs: Vec<f32> = Vec::with_capacity(mesh.uvs.len() * 2);

        for (pos, uv) in local_positions.iter().zip(mesh.uvs.iter()) {
            evaluated_points.push(transform_point_2d(world, *pos));
            flat_uvs.push(uv[0]);
            flat_uvs.push(uv[1]);
        }

        if let Some((preview_nid, preview_idx, world_override, brush_radius)) = self.sculpt_preview {
            if preview_nid == node.id && preview_idx < evaluated_points.len() {
                if brush_radius <= 1e-6 {
                    evaluated_points[preview_idx] = world_override;
                } else {
                    let anchor_world = evaluated_points[preview_idx];
                    let delta_world = [
                        world_override[0] - anchor_world[0],
                        world_override[1] - anchor_world[1],
                    ];
                    for pt in &mut evaluated_points {
                        let d = (pt[0] - anchor_world[0]).hypot(pt[1] - anchor_world[1]);
                        let w = soft_brush_weight(d, brush_radius);
                        if w > 0.0 {
                            pt[0] += delta_world[0] * w;
                            pt[1] += delta_world[1] * w;
                        }
                    }
                }
            }
        }

        // Apply enabled hierarchical Warp Deformer cages targeting this node in deterministic ID order.
        for deformer in self.warp_deformers.values() {
            if !deformer.enabled || !deformer.target_node_ids.contains(&node.id) {
                continue;
            }
            let parent_world = self.compute_warp_parent_world_matrix(deformer.parent_node_id)?;
            if parent_world.determinant().abs() <= 1e-8 {
                continue;
            }
            let parent_inv = parent_world.inverse();
            let ctrl_pts =
                self.evaluated_warp_control_points_local(deformer, parent_world, parent_inv);
            for pt in &mut evaluated_points {
                let local_p = transform_point_2d(parent_inv, *pt);
                let warped_local = deformer.warp_point(local_p, &ctrl_pts);
                *pt = transform_point_2d(parent_world, warped_local);
            }
        }

        let mut flat_positions: Vec<f32> = Vec::with_capacity(evaluated_points.len() * 2);
        for p in &evaluated_points {
            flat_positions.push(p[0]);
            flat_positions.push(p[1]);
        }

        let evaluated_signed_area: f32 = mesh
            .indices
            .chunks_exact(3)
            .map(|tri| {
                signed_triangle_area_2d(
                    evaluated_points[tri[0] as usize],
                    evaluated_points[tri[1] as usize],
                    evaluated_points[tri[2] as usize],
                )
            })
            .sum();

        Ok(DrawItem {
            node_id: node.id,
            node_name: node.name.clone(),
            mesh_id: node.mesh_id,
            texture_id: node.texture_id,
            draw_order: node.draw_order,
            positions: flat_positions,
            uvs: flat_uvs,
            indices: mesh.indices.clone(),
            world_matrix: world.to_cols_array(),
            linear_tint: node.linear_tint,
            opacity: effective_opacity,
            rest_signed_area: mesh.signed_rest_area(),
            evaluated_signed_area,
            blend_mode: node.blend_mode,
            mask_mode: node.mask_mode,
            mask_threshold: node.mask_threshold,
            mask_source_ids: node.mask_source_ids.clone(),
        })
    }

    /// Evaluates the document (including additive 1D parameter deformation in local rest space
    /// followed by canonical `T × R × S` world transforms and hierarchical visibility/opacity)
    /// into a deterministic back-to-front DrawList, plus evaluated geometry for any hidden
    /// nodes referenced as active clipping mask sources.
    pub fn evaluate_draw_list(&self) -> Result<DrawList, CoreError> {
        let mut ordered_nodes: Vec<&SceneNode> = self.nodes.values().collect();
        ordered_nodes.sort_by_key(|n| (n.draw_order, n.id));

        let mut items = Vec::with_capacity(ordered_nodes.len());
        let mut visible_ids: HashSet<NodeId> = HashSet::with_capacity(ordered_nodes.len());

        for node in ordered_nodes {
            if !self.compute_effective_visibility(node.id)? {
                continue;
            }
            let effective_opacity = self.compute_effective_opacity(node.id)?;
            visible_ids.insert(node.id);
            items.push(self.evaluate_node_draw_item(node, effective_opacity)?);
        }

        let mut needed_hidden_masks: Vec<NodeId> = Vec::new();
        for item in &items {
            if item.mask_mode == MaskMode::None {
                continue;
            }
            for &src_id in &item.mask_source_ids {
                if !visible_ids.contains(&src_id) && !needed_hidden_masks.contains(&src_id) {
                    needed_hidden_masks.push(src_id);
                }
            }
        }
        needed_hidden_masks.sort();

        let mut mask_only_items = Vec::with_capacity(needed_hidden_masks.len());
        for src_id in needed_hidden_masks {
            if let Some(node) = self.nodes.get(&src_id) {
                mask_only_items.push(self.evaluate_node_draw_item(node, 1.0)?);
            }
        }

        Ok(DrawList {
            conventions: CoordinateConventions::default(),
            items,
            mask_only_items,
        })
    }

    pub fn scene_nodes_summary(&self) -> Vec<SceneNodeSummary> {
        let mut ordered_nodes: Vec<&SceneNode> = self.nodes.values().collect();
        ordered_nodes.sort_by_key(|n| (n.draw_order, n.id));
        ordered_nodes
            .into_iter()
            .map(|node| {
                let (vertex_count, triangle_count) = self
                    .meshes
                    .get(&node.mesh_id)
                    .map(|m| (m.positions.len(), m.indices.len() / 3))
                    .unwrap_or((0, 0));
                let (texture_width, texture_height) = self
                    .textures
                    .get(&node.texture_id)
                    .map(|t| (t.width, t.height))
                    .unwrap_or((0, 0));
                let world_translation = self
                    .compute_world_matrix(node.id)
                    .map(|m| transform_point_2d(m, [0.0, 0.0]))
                    .unwrap_or(node.transform.translation);
                let effective_visible = self
                    .compute_effective_visibility(node.id)
                    .unwrap_or(node.visible);
                SceneNodeSummary {
                    node_id: node.id.0,
                    name: node.name.clone(),
                    parent_id: node.parent_id.map(|id| id.0),
                    mesh_id: node.mesh_id.0,
                    texture_id: node.texture_id.0,
                    texture_width,
                    texture_height,
                    draw_order: node.draw_order,
                    transform: node.transform,
                    world_translation,
                    opacity: node.opacity,
                    visible: node.visible,
                    effective_visible,
                    vertex_count,
                    triangle_count,
                    blend_mode: node.blend_mode,
                    mask_mode: node.mask_mode,
                    mask_threshold: node.mask_threshold,
                    mask_source_ids: node.mask_source_ids.iter().map(|id| id.0).collect(),
                }
            })
            .collect()
    }

    pub fn history_snapshot(&self) -> HistoryStateSnapshot {
        HistoryStateSnapshot {
            project_id: self.project_id.clone(),
            document_revision: self.document_revision,
            max_undo_depth: self.max_undo_depth,
            undo_count: self.undo_stack.len(),
            redo_count: self.redo_stack.len(),
            can_undo: !self.undo_stack.is_empty(),
            can_redo: !self.redo_stack.is_empty(),
            undo_stack: self.undo_stack.iter().map(|r| r.entry.clone()).collect(),
            redo_stack: self.redo_stack.iter().map(|r| r.entry.clone()).collect(),
        }
    }

    fn persisted_snapshot(&self) -> PersistedSnapshot {
        PersistedSnapshot {
            textures: self.textures.clone(),
            meshes: self.meshes.clone(),
            nodes: self.nodes.clone(),
            parameters: self.parameters.clone(),
            parameters_2d: self.parameters_2d.clone(),
            physics_rigs: self.physics_rigs.clone(),
            animation_clips: self.animation_clips.clone(),
            warp_deformers: self.warp_deformers.clone(),
            expressions: self.expressions.clone(),
            tracking_bindings: self.tracking_bindings.clone(),
        }
    }

    fn restore_persisted_snapshot(&mut self, snapshot: &PersistedSnapshot) {
        self.textures = snapshot.textures.clone();
        self.meshes = snapshot.meshes.clone();
        self.nodes = snapshot.nodes.clone();
        self.parameters = snapshot.parameters.clone();
        self.parameters_2d = snapshot.parameters_2d.clone();
        self.physics_rigs = snapshot.physics_rigs.clone();
        self.animation_clips = snapshot.animation_clips.clone();
        self.warp_deformers = snapshot.warp_deformers.clone();
        self.expressions = snapshot.expressions.clone();
        self.expression_states
            .retain(|id, _| self.expressions.contains_key(id));
        for &id in self.expressions.keys() {
            self.expression_states.entry(id).or_default();
        }
        self.tracking_bindings = snapshot.tracking_bindings.clone();
        self.tracking_states
            .retain(|id, _| self.tracking_bindings.contains_key(id));
        for &id in self.tracking_bindings.keys() {
            self.tracking_states.entry(id).or_default();
        }
        if let Some(cid) = self.active_clip_id {
            if !self.animation_clips.contains_key(&cid) {
                self.active_clip_id = self.animation_clips.keys().next().copied();
            }
        } else {
            self.active_clip_id = self.animation_clips.keys().next().copied();
        }
        self.clip_blend = None;
        self.preview_parameters.clear();
        self.preview_parameters_2d.clear();
        self.preview_node_opacities.clear();
        self.preview_physics_configs.clear();
        self.sculpt_preview = None;
        self.warp_preview = None;
        self.reset_physics();
    }

    fn record_idempotency(&mut self, command_id: String, result: CommandApplyResult) {
        if !self.idempotency_cache.contains_key(&command_id) {
            self.idempotency_order.push_back(command_id.clone());
        }
        self.idempotency_cache.insert(command_id, result);
        while self.idempotency_order.len() > MAX_IDEMPOTENCY_CACHE_ENTRIES {
            if let Some(evicted) = self.idempotency_order.pop_front() {
                self.idempotency_cache.remove(&evicted);
            }
        }
    }

    fn map_core_error(err: CoreError) -> CommandRejection {
        let code = match err {
            CoreError::UnknownNode { .. }
            | CoreError::UnknownMesh { .. }
            | CoreError::UnknownTexture { .. }
            | CoreError::UnknownParameter { .. }
            | CoreError::UnknownParameter2D { .. }
            | CoreError::UnknownPhysicsRig { .. }
            | CoreError::UnknownClip { .. }
            | CoreError::UnknownWarpDeformer { .. }
            | CoreError::UnknownExpression { .. }
            | CoreError::UnknownTrackingBinding { .. } => CommandErrorCode::UnknownTarget,
            _ => CommandErrorCode::ValidationError,
        };
        CommandRejection::new(code, err.to_string())
    }

    /// Single canonical command execution path shared by human Studio UI and MCP agents.
    /// Guarantees:
    /// - Version & envelope validation
    /// - Idempotent retry handling (checked prior to revision guard so retries return cached result)
    /// - Optimistic concurrency (`base_revision` must match `document_revision`)
    /// - Atomic rejection: any validation or precondition error leaves all state untouched
    /// - Bounded undo/redo stack with redo truncation on new edits after undo
    pub fn apply_command(
        &mut self,
        envelope: CommandEnvelope,
    ) -> Result<CommandApplyResult, CommandRejection> {
        if envelope.version != COMMAND_SCHEMA_VERSION {
            return Err(CommandRejection::new(
                CommandErrorCode::UnsupportedVersion,
                format!(
                    "unsupported command version {} (expected {})",
                    envelope.version, COMMAND_SCHEMA_VERSION
                ),
            ));
        }

        let command_id = envelope.command_id.trim();
        if command_id.is_empty() || command_id.len() > 128 {
            return Err(CommandRejection::new(
                CommandErrorCode::InvalidCommandId,
                "command_id must be a non-empty string up to 128 characters",
            ));
        }

        if envelope.actor.label.trim().is_empty() || envelope.actor.label.len() > 64 {
            return Err(CommandRejection::new(
                CommandErrorCode::InvalidActor,
                "actor.label must be a non-empty string up to 64 characters",
            ));
        }

        if envelope.project_id != self.project_id {
            return Err(CommandRejection::new(
                CommandErrorCode::ProjectMismatch,
                format!(
                    "project_id '{}' does not match active document project '{}'",
                    envelope.project_id, self.project_id
                ),
            ));
        }

        // Idempotent retry check BEFORE revision precondition so network/client retries never apply twice
        if let Some(cached) = self.idempotency_cache.get(command_id) {
            let mut deduped = cached.clone();
            deduped.deduplicated = true;
            deduped.history = self.history_snapshot();
            deduped.parameters = self.parameter_snapshots();
            return Ok(deduped);
        }

        if envelope.base_revision != self.document_revision {
            return Err(CommandRejection::revision_conflict(
                envelope.base_revision,
                self.document_revision,
            ));
        }

        let revision_before = self.document_revision;
        let kind = envelope.payload.kind_name().to_string();
        let actor = CommandActor {
            kind: envelope.actor.kind,
            label: envelope.actor.label.trim().to_string(),
        };

        match envelope.payload {
            CommandPayload::Undo => {
                let record = self.undo_stack.pop_back().ok_or_else(|| {
                    CommandRejection::new(
                        CommandErrorCode::NothingToUndo,
                        "undo stack is empty",
                    )
                })?;
                let undone_summary = record.entry.summary.clone();
                self.restore_persisted_snapshot(&record.before);
                self.redo_stack.push(record);
                self.document_revision = self.document_revision.saturating_add(1);

                let result = CommandApplyResult {
                    command_id: command_id.to_string(),
                    project_id: self.project_id.clone(),
                    revision_before,
                    revision_after: self.document_revision,
                    deduplicated: false,
                    kind,
                    summary: format!("Undo: {undone_summary}"),
                    actor,
                    history: self.history_snapshot(),
                    parameters: self.parameter_snapshots(),
                };
                self.record_idempotency(command_id.to_string(), result.clone());
                Ok(result)
            }
            CommandPayload::Redo => {
                let record = self.redo_stack.pop().ok_or_else(|| {
                    CommandRejection::new(
                        CommandErrorCode::NothingToRedo,
                        "redo stack is empty",
                    )
                })?;
                let redone_summary = record.entry.summary.clone();
                self.restore_persisted_snapshot(&record.after);
                self.undo_stack.push_back(record);
                if self.undo_stack.len() > self.max_undo_depth {
                    self.undo_stack.pop_front();
                }
                self.document_revision = self.document_revision.saturating_add(1);

                let result = CommandApplyResult {
                    command_id: command_id.to_string(),
                    project_id: self.project_id.clone(),
                    revision_before,
                    revision_after: self.document_revision,
                    deduplicated: false,
                    kind,
                    summary: format!("Redo: {redone_summary}"),
                    actor,
                    history: self.history_snapshot(),
                    parameters: self.parameter_snapshots(),
                };
                self.record_idempotency(command_id.to_string(), result.clone());
                Ok(result)
            }
            mutating_payload => {
                // Capture atomic pre-command snapshot so any error leaves document untouched.
                let before = self.persisted_snapshot();
                let before_previews = self.preview_parameters.clone();
                let before_previews_2d = self.preview_parameters_2d.clone();
                let before_sculpt = self.sculpt_preview;
                let before_warp_preview = self.warp_preview;
                let before_rev = self.document_revision;

                let summary_res: Result<String, CoreError> = match mutating_payload {
                    CommandPayload::SetParameterDefault {
                        param_id,
                        default_value,
                    } => {
                        let name = self
                            .parameters
                            .get(&param_id)
                            .map(|p| p.name.clone())
                            .unwrap_or_else(|| format!("Param#{}", param_id.0));
                        self.set_parameter_default(param_id, default_value)
                            .map(|snap| format!("Set {name} default to {:.2}", snap.default_value))
                    }
                    CommandPayload::CommitParameterDefault { param_id } => {
                        let name = self
                            .parameters
                            .get(&param_id)
                            .map(|p| p.name.clone())
                            .unwrap_or_else(|| format!("Param#{}", param_id.0));
                        self.commit_parameter_default(param_id)
                            .map(|snap| format!("Commit {name} default to {:.2}", snap.default_value))
                    }
                    CommandPayload::CommitParameterKeyform { param_id } => {
                        let name = self
                            .parameters
                            .get(&param_id)
                            .map(|p| p.name.clone())
                            .unwrap_or_else(|| format!("Param#{}", param_id.0));
                        self.commit_parameter_keyform(param_id)
                            .map(|snap| format!("Save {name} keyform at {:.2}", snap.effective_value))
                    }
                    CommandPayload::UpsertParameterKeyform {
                        param_id,
                        key_value,
                        vertex_deltas,
                    } => {
                        let name = self
                            .parameters
                            .get(&param_id)
                            .map(|p| p.name.clone())
                            .unwrap_or_else(|| format!("Param#{}", param_id.0));
                        self.upsert_parameter_keyform(param_id, key_value, vertex_deltas)
                            .map(|_| format!("Upsert {name} keyform at {key_value:.2}"))
                    }
                    CommandPayload::SetNodeTransform { node_id, transform } => {
                        let name = self
                            .nodes
                            .get(&node_id)
                            .map(|n| n.name.clone())
                            .unwrap_or_else(|| format!("Node#{}", node_id.0));
                        self.set_node_transform(node_id, transform).map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!(
                                "Transform {name} ({:.2}, {:.2})",
                                transform.translation[0], transform.translation[1]
                            )
                        })
                    }
                    CommandPayload::SetNodeOpacity { node_id, opacity } => {
                        let name = self
                            .nodes
                            .get(&node_id)
                            .map(|n| n.name.clone())
                            .unwrap_or_else(|| format!("Node#{}", node_id.0));
                        self.set_node_opacity(node_id, opacity).map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Set {name} opacity to {:.0}%", opacity * 100.0)
                        })
                    }
                    CommandPayload::SetNodeVisibility { node_id, visible } => {
                        let name = self
                            .nodes
                            .get(&node_id)
                            .map(|n| n.name.clone())
                            .unwrap_or_else(|| format!("Node#{}", node_id.0));
                        self.set_node_visibility(node_id, visible).map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            if visible {
                                format!("Show {name}")
                            } else {
                                format!("Hide {name}")
                            }
                        })
                    }
                    CommandPayload::SetNodeDrawOrder {
                        node_id,
                        draw_order,
                    } => {
                        let name = self
                            .nodes
                            .get(&node_id)
                            .map(|n| n.name.clone())
                            .unwrap_or_else(|| format!("Node#{}", node_id.0));
                        self.set_node_draw_order(node_id, draw_order).map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Set {name} Z-order to {draw_order}")
                        })
                    }
                    CommandPayload::ReparentNode { node_id, parent_id } => {
                        let name = self
                            .nodes
                            .get(&node_id)
                            .map(|n| n.name.clone())
                            .unwrap_or_else(|| format!("Node#{}", node_id.0));
                        let target_label = parent_id
                            .and_then(|pid| self.nodes.get(&pid).map(|n| n.name.clone()))
                            .unwrap_or_else(|| "Root".to_string());
                        self.reparent_node(node_id, parent_id).map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Reparent {name} -> {target_label}")
                        })
                    }
                    CommandPayload::RenameNode { node_id, name } => {
                        let prev_name = self
                            .nodes
                            .get(&node_id)
                            .map(|n| n.name.clone())
                            .unwrap_or_else(|| format!("Node#{}", node_id.0));
                        let next_trimmed = name.trim().to_string();
                        self.rename_node(node_id, name).map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Rename {prev_name} -> {next_trimmed}")
                        })
                    }
                    CommandPayload::ReplaceTexture {
                        texture_id,
                        width,
                        height,
                        straight_srgb_rgba,
                    } => self
                        .replace_texture(texture_id, width, height, straight_srgb_rgba)
                        .map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Replace texture #{} ({width}x{height})", texture_id.0)
                        }),
                    CommandPayload::AutoMeshNode {
                        node_id,
                        density,
                        alpha_threshold,
                        padding_px,
                    } => {
                        let name = self
                            .nodes
                            .get(&node_id)
                            .map(|n| n.name.clone())
                            .unwrap_or_else(|| format!("Node#{}", node_id.0));
                        self.auto_mesh_node(
                            node_id,
                            crate::automesher::AutoMeshOptions {
                                density,
                                alpha_threshold,
                                padding_px,
                            },
                        )
                        .map(|stats| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!(
                                "Auto-Mesh {name} ({}v · {}t, pruned {} empty)",
                                stats.vertex_count, stats.triangle_count, stats.pruned_cells
                            )
                        })
                    }
                    CommandPayload::ImportPartLayer {
                        name,
                        parent_id,
                        draw_order,
                        width,
                        height,
                        position,
                        target_width,
                        opacity,
                        visible,
                        auto_mesh_density,
                        straight_srgb_rgba,
                    } => {
                        let label = name.trim().to_string();
                        self.import_part_layer(
                            name,
                            parent_id,
                            draw_order,
                            width,
                            height,
                            position,
                            target_width,
                            opacity,
                            visible,
                            auto_mesh_density,
                            straight_srgb_rgba,
                        )
                        .map(|(_, stats)| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!(
                                "Import part '{label}' ({width}x{height}, {}v · {}t)",
                                stats.vertex_count, stats.triangle_count
                            )
                        })
                    }
                    CommandPayload::SetParameter2DDefault {
                        param_id,
                        default_x,
                        default_y,
                    } => {
                        let name = self
                            .parameters_2d
                            .get(&param_id)
                            .map(|p| p.name.clone())
                            .unwrap_or_else(|| format!("Param2D#{}", param_id.0));
                        self.set_parameter_2d_default(param_id, default_x, default_y)
                            .map(|snap| {
                                format!(
                                    "Set {name} default to ({:.2}, {:.2})",
                                    snap.default_x, snap.default_y
                                )
                            })
                    }
                    CommandPayload::CommitParameter2DDefault { param_id } => {
                        let name = self
                            .parameters_2d
                            .get(&param_id)
                            .map(|p| p.name.clone())
                            .unwrap_or_else(|| format!("Param2D#{}", param_id.0));
                        self.commit_parameter_2d_default(param_id).map(|snap| {
                            format!(
                                "Commit {name} default to ({:.2}, {:.2})",
                                snap.default_x, snap.default_y
                            )
                        })
                    }
                    CommandPayload::SculptMeshVertices {
                        node_id,
                        param_id,
                        edits,
                        brush_radius,
                    } => {
                        let node_name = self
                            .nodes
                            .get(&node_id)
                            .map(|n| n.name.clone())
                            .unwrap_or_else(|| format!("Node#{}", node_id.0));
                        let target_desc = param_id
                            .and_then(|pid| self.parameters.get(&pid).map(|p| p.name.clone()))
                            .map(|pname| format!("keyform ({pname})"))
                            .unwrap_or_else(|| "rest mesh".to_string());
                        self.sculpt_mesh_vertices(node_id, param_id, &edits, brush_radius)
                            .map(|count| {
                                self.document_revision = self.document_revision.saturating_add(1);
                                if brush_radius > 1e-6 {
                                    format!(
                                        "Soft-sculpt {count}v (R={brush_radius:.2}) on {node_name} {target_desc}"
                                    )
                                } else {
                                    format!("Sculpt {count}v on {node_name} {target_desc}")
                                }
                            })
                    }
                    CommandPayload::SetPhysicsRigConfig {
                        rig_id,
                        enabled,
                        stiffness,
                        damping,
                        input_gain,
                        velocity_gain,
                    } => {
                        let rig_name = self
                            .physics_rigs
                            .get(&rig_id)
                            .map(|r| r.name.clone())
                            .unwrap_or_else(|| format!("Physics#{}", rig_id.0));
                        self.set_physics_rig_config(
                            rig_id,
                            enabled,
                            stiffness,
                            damping,
                            input_gain,
                            velocity_gain,
                        )
                        .map(|snap| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!(
                                "Tune {rig_name} (k={:.0}, d={:.1}, {})",
                                snap.stiffness,
                                snap.damping,
                                if snap.enabled { "on" } else { "off" }
                            )
                        })
                    }
                    CommandPayload::UpsertTimelineKeyframe {
                        clip_id,
                        track_id,
                        time,
                        value,
                        easing,
                        out_handle,
                        in_handle,
                    } => self
                        .upsert_timeline_keyframe(
                            clip_id,
                            &track_id,
                            time,
                            value,
                            easing,
                            out_handle,
                            in_handle,
                        )
                        .map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Keyframe {track_id} @ {time:.2}s = {value:.2}")
                        }),
                    CommandPayload::DeleteTimelineKeyframe {
                        clip_id,
                        track_id,
                        time,
                    } => self
                        .delete_timeline_keyframe(clip_id, &track_id, time)
                        .map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Delete keyframe {track_id} @ {time:.2}s")
                        }),
                    CommandPayload::CreateAnimationClip {
                        name,
                        duration,
                        fps,
                        looping,
                    } => self
                        .create_animation_clip(name, duration, fps, looping)
                        .map(|snap| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Create clip '{}' ({:.1}s)", snap.name, snap.duration)
                        }),
                    CommandPayload::UpdateAnimationClip {
                        clip_id,
                        name,
                        duration,
                        fps,
                        looping,
                    } => self
                        .update_animation_clip(clip_id, name, duration, fps, looping)
                        .map(|snap| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!(
                                "Update clip '{}' ({:.1}s, {})",
                                snap.name,
                                snap.duration,
                                if snap.looping { "loop" } else { "once" }
                            )
                        }),
                    CommandPayload::DeleteAnimationClip { clip_id } => {
                        self.delete_animation_clip(clip_id).map(|removed_name| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Delete clip '{removed_name}'")
                        })
                    }
                    CommandPayload::SetNodeBlendMode {
                        node_id,
                        blend_mode,
                    } => {
                        let name = self
                            .nodes
                            .get(&node_id)
                            .map(|n| n.name.clone())
                            .unwrap_or_else(|| format!("Node#{}", node_id.0));
                        self.set_node_blend_mode(node_id, blend_mode).map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            let label = match blend_mode {
                                BlendMode::Normal => "Normal",
                                BlendMode::Multiply => "Multiply",
                                BlendMode::Screen => "Screen",
                                BlendMode::Additive => "Additive",
                            };
                            format!("Set {name} blend mode to {label}")
                        })
                    }
                    CommandPayload::SetNodeMasking {
                        node_id,
                        mask_mode,
                        mask_threshold,
                        mask_source_ids,
                    } => {
                        let name = self
                            .nodes
                            .get(&node_id)
                            .map(|n| n.name.clone())
                            .unwrap_or_else(|| format!("Node#{}", node_id.0));
                        let source_count = mask_source_ids.len();
                        self.set_node_masking(node_id, mask_mode, mask_threshold, mask_source_ids)
                            .map(|_| {
                                self.document_revision = self.document_revision.saturating_add(1);
                                match mask_mode {
                                    MaskMode::None => format!("Clear clipping mask on {name}"),
                                    MaskMode::Mask => format!(
                                        "Clip {name} to {source_count} mask source(s)"
                                    ),
                                    MaskMode::DodgeMask => format!(
                                        "Cutout {name} with {source_count} mask source(s)"
                                    ),
                                }
                            })
                    }
                    CommandPayload::CreateWarpDeformer {
                        name,
                        parent_node_id,
                        target_node_ids,
                        cols,
                        rows,
                        bounds,
                    } => self
                        .create_warp_deformer(name, parent_node_id, target_node_ids, cols, rows, bounds)
                        .map(|snap| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!(
                                "Create warp cage '{}' ({}x{}, {} part(s))",
                                snap.name,
                                snap.cols,
                                snap.rows,
                                snap.target_node_ids.len()
                            )
                        }),
                    CommandPayload::SetWarpDeformerHandles {
                        deformer_id,
                        edits,
                        binding_target,
                        brush_radius,
                    } => {
                        let name = self
                            .warp_deformers
                            .get(&deformer_id)
                            .map(|w| w.name.clone())
                            .unwrap_or_else(|| format!("Warp#{}", deformer_id.0));
                        let edit_count = edits.len();
                        let scope_label = match binding_target {
                            None => "base pose".to_string(),
                            Some(WarpBindingTarget::Param1D { param_id }) => self
                                .parameters
                                .get(&param_id)
                                .map(|p| format!("{} keyform", p.name))
                                .unwrap_or_else(|| format!("param#{}", param_id.0)),
                            Some(WarpBindingTarget::Param2D { param_id }) => self
                                .parameters_2d
                                .get(&param_id)
                                .map(|p| format!("{} keyform", p.name))
                                .unwrap_or_else(|| format!("param2d#{}", param_id.0)),
                        };
                        self.set_warp_deformer_handles(
                            deformer_id,
                            &edits,
                            binding_target,
                            brush_radius,
                        )
                        .map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            if brush_radius > 1e-6 {
                                format!(
                                    "Soft-warp {edit_count} handle(s) (R={brush_radius:.2}) on {name} ({scope_label})"
                                )
                            } else {
                                format!("Warp {edit_count} handle(s) on {name} ({scope_label})")
                            }
                        })
                    }
                    CommandPayload::SetWarpDeformerConfig {
                        deformer_id,
                        enabled,
                        target_node_ids,
                    } => {
                        let name = self
                            .warp_deformers
                            .get(&deformer_id)
                            .map(|w| w.name.clone())
                            .unwrap_or_else(|| format!("Warp#{}", deformer_id.0));
                        self.set_warp_deformer_config(deformer_id, enabled, target_node_ids)
                            .map(|snap| {
                                self.document_revision = self.document_revision.saturating_add(1);
                                format!(
                                    "Update {name} ({}, {} part(s))",
                                    if snap.enabled { "on" } else { "off" },
                                    snap.target_node_ids.len()
                                )
                            })
                    }
                    CommandPayload::BindWarpDeformerParameter { deformer_id, target } => {
                        let name = self
                            .warp_deformers
                            .get(&deformer_id)
                            .map(|w| w.name.clone())
                            .unwrap_or_else(|| format!("Warp#{}", deformer_id.0));
                        let target_name = match target {
                            WarpBindingTarget::Param1D { param_id } => self
                                .parameters
                                .get(&param_id)
                                .map(|p| p.name.clone())
                                .unwrap_or_else(|| format!("Param#{}", param_id.0)),
                            WarpBindingTarget::Param2D { param_id } => self
                                .parameters_2d
                                .get(&param_id)
                                .map(|p| p.name.clone())
                                .unwrap_or_else(|| format!("Param2D#{}", param_id.0)),
                        };
                        self.bind_warp_deformer_parameter(deformer_id, target)
                            .map(|_| {
                                self.document_revision = self.document_revision.saturating_add(1);
                                format!("Bind {name} to {target_name}")
                            })
                    }
                    CommandPayload::UnbindWarpDeformerParameter { deformer_id, target } => {
                        let name = self
                            .warp_deformers
                            .get(&deformer_id)
                            .map(|w| w.name.clone())
                            .unwrap_or_else(|| format!("Warp#{}", deformer_id.0));
                        let target_name = match target {
                            WarpBindingTarget::Param1D { param_id } => self
                                .parameters
                                .get(&param_id)
                                .map(|p| p.name.clone())
                                .unwrap_or_else(|| format!("Param#{}", param_id.0)),
                            WarpBindingTarget::Param2D { param_id } => self
                                .parameters_2d
                                .get(&param_id)
                                .map(|p| p.name.clone())
                                .unwrap_or_else(|| format!("Param2D#{}", param_id.0)),
                        };
                        self.unbind_warp_deformer_parameter(deformer_id, target)
                            .map(|_| {
                                self.document_revision = self.document_revision.saturating_add(1);
                                format!("Unbind {name} from {target_name}")
                            })
                    }
                    CommandPayload::ResetWarpDeformer {
                        deformer_id,
                        binding_target,
                    } => {
                        let name = self
                            .warp_deformers
                            .get(&deformer_id)
                            .map(|w| w.name.clone())
                            .unwrap_or_else(|| format!("Warp#{}", deformer_id.0));
                        self.reset_warp_deformer(deformer_id, binding_target)
                            .map(|_| {
                                self.document_revision = self.document_revision.saturating_add(1);
                                format!("Reset warp cage {name}")
                            })
                    }
                    CommandPayload::SynthesizeWarp2DCorners {
                        deformer_id,
                        param_id,
                    } => {
                        let name = self
                            .warp_deformers
                            .get(&deformer_id)
                            .map(|w| w.name.clone())
                            .unwrap_or_else(|| format!("Warp#{}", deformer_id.0));
                        let param_name = self
                            .parameters_2d
                            .get(&param_id)
                            .map(|p| p.name.clone())
                            .unwrap_or_else(|| format!("Param2D#{}", param_id.0));
                        self.synthesize_warp_2d_corners(deformer_id, param_id)
                            .map(|(_, count)| {
                                self.document_revision = self.document_revision.saturating_add(1);
                                format!(
                                    "Synthesize {count} corner keyform(s) on {name} ({param_name})"
                                )
                            })
                    }
                    CommandPayload::MirrorWarpKeyform {
                        deformer_id,
                        binding_target,
                        axis,
                    } => {
                        let name = self
                            .warp_deformers
                            .get(&deformer_id)
                            .map(|w| w.name.clone())
                            .unwrap_or_else(|| format!("Warp#{}", deformer_id.0));
                        let axis_label = match axis {
                            WarpMirrorAxis::Horizontal => "H",
                            WarpMirrorAxis::Vertical => "V",
                        };
                        self.mirror_warp_keyform(deformer_id, binding_target, axis)
                            .map(|(_, detail)| {
                                self.document_revision = self.document_revision.saturating_add(1);
                                format!("Mirror ({axis_label}) {name}: {detail}")
                            })
                    }
                    CommandPayload::DeleteWarpDeformer { deformer_id } => {
                        self.delete_warp_deformer(deformer_id).map(|name| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Delete warp cage {name}")
                        })
                    }
                    CommandPayload::CreateExpression {
                        name,
                        fade_in_sec,
                        fade_out_sec,
                        param_1d_entries,
                        param_2d_entries,
                        node_opacity_entries,
                    } => self
                        .create_expression(
                            name,
                            fade_in_sec,
                            fade_out_sec,
                            param_1d_entries,
                            param_2d_entries,
                            node_opacity_entries,
                        )
                        .map(|snap| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Create expression '{}'", snap.name)
                        }),
                    CommandPayload::UpdateExpression {
                        expression_id,
                        name,
                        fade_in_sec,
                        fade_out_sec,
                        param_1d_entries,
                        param_2d_entries,
                        node_opacity_entries,
                    } => self
                        .update_expression(
                            expression_id,
                            name,
                            fade_in_sec,
                            fade_out_sec,
                            param_1d_entries,
                            param_2d_entries,
                            node_opacity_entries,
                        )
                        .map(|snap| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Update expression '{}'", snap.name)
                        }),
                    CommandPayload::DeleteExpression { expression_id } => {
                        self.delete_expression(expression_id).map(|name| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Delete expression '{name}'")
                        })
                    }
                    CommandPayload::UpsertTrackingBinding {
                        binding_id,
                        name,
                        enabled,
                        channel,
                        target,
                        input_min,
                        input_max,
                        output_min,
                        output_max,
                        attack_sec,
                        release_sec,
                        curve,
                        blend_mode,
                    } => self
                        .upsert_tracking_binding(
                            binding_id,
                            name,
                            enabled,
                            channel,
                            target,
                            input_min,
                            input_max,
                            output_min,
                            output_max,
                            attack_sec,
                            release_sec,
                            curve,
                            blend_mode,
                        )
                        .map(|snap| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            let verb = if binding_id.is_some() {
                                "Update"
                            } else {
                                "Create"
                            };
                            format!("{verb} tracking binding '{}'", snap.name)
                        }),
                    CommandPayload::DeleteTrackingBinding { binding_id } => {
                        self.delete_tracking_binding(binding_id).map(|name| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Delete tracking binding '{name}'")
                        })
                    }
                    CommandPayload::Undo | CommandPayload::Redo => unreachable!(),
                };

                let summary = match summary_res {
                    Ok(s) => s,
                    Err(core_err) => {
                        // Roll back completely on any error for strict atomicity.
                        self.textures = before.textures;
                        self.meshes = before.meshes;
                        self.nodes = before.nodes;
                        self.parameters = before.parameters;
                        self.parameters_2d = before.parameters_2d;
                        self.physics_rigs = before.physics_rigs;
                        self.animation_clips = before.animation_clips;
                        self.warp_deformers = before.warp_deformers;
                        self.expressions = before.expressions;
                        self.expression_states
                            .retain(|id, _| self.expressions.contains_key(id));
                        self.tracking_bindings = before.tracking_bindings;
                        self.tracking_states
                            .retain(|id, _| self.tracking_bindings.contains_key(id));
                        self.preview_parameters = before_previews;
                        self.preview_parameters_2d = before_previews_2d;
                        self.sculpt_preview = before_sculpt;
                        self.warp_preview = before_warp_preview;
                        self.document_revision = before_rev;
                        return Err(Self::map_core_error(core_err));
                    }
                };

                let after = self.persisted_snapshot();
                let entry_id = self.next_entry_id;
                self.next_entry_id = self.next_entry_id.saturating_add(1);

                let entry = CommandHistoryEntry {
                    entry_id,
                    command_id: command_id.to_string(),
                    actor: actor.clone(),
                    kind: kind.clone(),
                    summary: summary.clone(),
                    revision_before,
                    revision_after: self.document_revision,
                };

                self.redo_stack.clear();
                self.undo_stack.push_back(UndoRecord {
                    entry,
                    before,
                    after,
                });
                if self.undo_stack.len() > self.max_undo_depth {
                    self.undo_stack.pop_front();
                }

                let result = CommandApplyResult {
                    command_id: command_id.to_string(),
                    project_id: self.project_id.clone(),
                    revision_before,
                    revision_after: self.document_revision,
                    deduplicated: false,
                    kind,
                    summary,
                    actor,
                    history: self.history_snapshot(),
                    parameters: self.parameter_snapshots(),
                };
                self.record_idempotency(command_id.to_string(), result.clone());
                Ok(result)
            }
        }
    }
}
