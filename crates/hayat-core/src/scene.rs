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
use crate::ids::{
    ClipId, MeshId, NodeId, Param2DId, ParamId, PhysicsRigId, TextureId, WarpDeformerId,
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
    AnimationClip, TimelineEasing, TimelineSnapshot, TimelineTarget, TimelineTrackSnapshot,
};
use crate::warp::{WarpDeformer, WarpDeformerSnapshot, WarpHandleEdit};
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
    active_clip_id: Option<ClipId>,
    timeline_time: f32,
    timeline_active: bool,
    preview_parameters: BTreeMap<ParamId, f32>,
    preview_parameters_2d: BTreeMap<Param2DId, [f32; 2]>,
    preview_node_opacities: BTreeMap<NodeId, f32>,
    preview_physics_configs: BTreeMap<PhysicsRigId, PhysicsRigPreview>,
    sculpt_preview: Option<(NodeId, usize, [f32; 2])>,
    warp_preview: Option<(WarpDeformerId, usize, [f32; 2])>,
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
            active_clip_id: None,
            timeline_time: 0.0,
            timeline_active: false,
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
        self.warp_deformers.insert(deformer.id, deformer);
        Ok(())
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

    fn evaluated_warp_control_points_local(
        &self,
        deformer: &WarpDeformer,
        parent_world_inv: Mat4,
    ) -> Vec<[f32; 2]> {
        let mut ctrl = deformer.evaluated_control_points_local();
        if let Some((preview_id, preview_idx, world_override)) = self.warp_preview {
            if preview_id == deformer.id && preview_idx < ctrl.len() {
                ctrl[preview_idx] = transform_point_2d(parent_world_inv, world_override);
            }
        }
        ctrl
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
        let rest_local = deformer.rest_control_points();
        let eval_local = self.evaluated_warp_control_points_local(deformer, parent_inv);
        let rest_points_world = rest_local
            .iter()
            .map(|&p| transform_point_2d(parent_world, p))
            .collect();
        let evaluated_points_world = eval_local
            .iter()
            .map(|&p| transform_point_2d(parent_world, p))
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
    ) -> Result<(), CoreError> {
        if !world_position[0].is_finite() || !world_position[1].is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "warp_preview.world_position",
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
        self.warp_preview = Some((deformer_id, handle_index, world_position));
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

    pub fn set_warp_deformer_handles(
        &mut self,
        deformer_id: WarpDeformerId,
        edits: &[WarpHandleEdit],
    ) -> Result<WarpDeformerSnapshot, CoreError> {
        if edits.is_empty() {
            return Err(CoreError::InvalidWarpDeformer {
                deformer_id,
                message: "set_warp_deformer_handles requires at least one handle edit".to_string(),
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
        let rest_local = deformer.rest_control_points();

        let deformer_mut = self
            .warp_deformers
            .get_mut(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
        for edit in edits {
            let local_target = transform_point_2d(parent_inv, edit.world_position);
            let rest = rest_local[edit.handle_index];
            deformer_mut.base_offsets[edit.handle_index] =
                [local_target[0] - rest[0], local_target[1] - rest[1]];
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
    ) -> Result<WarpDeformerSnapshot, CoreError> {
        let deformer_mut = self
            .warp_deformers
            .get_mut(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
        for off in &mut deformer_mut.base_offsets {
            *off = [0.0, 0.0];
        }
        if matches!(self.warp_preview, Some((id, _, _)) if id == deformer_id) {
            self.warp_preview = None;
        }
        self.warp_deformer_snapshot(deformer_id)
    }

    pub fn delete_warp_deformer(
        &mut self,
        deformer_id: WarpDeformerId,
    ) -> Result<String, CoreError> {
        let removed = self
            .warp_deformers
            .remove(&deformer_id)
            .ok_or(CoreError::UnknownWarpDeformer { deformer_id })?;
        if matches!(self.warp_preview, Some((id, _, _)) if id == deformer_id) {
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

    fn evaluate_timeline_target(&self, target: &TimelineTarget) -> Option<f32> {
        if !self.timeline_active {
            return None;
        }
        let clip_id = self.active_clip_id?;
        let clip = self.animation_clips.get(&clip_id)?;
        for track in &clip.tracks {
            if &track.target == target {
                if let Some(val) = track.evaluate(self.timeline_time) {
                    return Some(val);
                }
            }
        }
        None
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

    fn sample_driver_value(&self, driver: &PhysicsDriverSource) -> f32 {
        match *driver {
            PhysicsDriverSource::Param2DX { param_id } => self
                .base_parameter_2d_value(param_id)
                .map(|xy| xy[0])
                .unwrap_or(0.0),
            PhysicsDriverSource::Param2DY { param_id } => self
                .base_parameter_2d_value(param_id)
                .map(|xy| xy[1])
                .unwrap_or(0.0),
            PhysicsDriverSource::Param1D { param_id } => {
                self.base_parameter_1d_value(param_id).unwrap_or(0.0)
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

    /// Deterministically advances transient runtime timeline playback (optional) and
    /// spring/pendulum physics integration by `dt_seconds`. Never bumps `document_revision`.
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
        self.timeline_active = true;
        self.timeline_time = time_seconds.clamp(0.0, duration);
        self.timeline_snapshot()
            .ok_or(CoreError::UnknownClip { clip_id })
    }

    /// Deactivates transient timeline override so evaluation returns to persisted defaults/previews.
    pub fn clear_timeline_playback(&mut self) {
        self.timeline_active = false;
        self.timeline_time = 0.0;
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

    pub fn upsert_timeline_keyframe(
        &mut self,
        clip_id: ClipId,
        track_id: &str,
        time: f32,
        value: f32,
        easing: TimelineEasing,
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
                message: format!("keyframe value ({value}) outside track target range [{min}, {max}]"),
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
        track.upsert_keyframe(clip_id, duration, time, value, easing)?;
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
                TimelineTrackSnapshot {
                    id: track.id.clone(),
                    label: track.label.clone(),
                    target: track.target.clone(),
                    min,
                    max,
                    current_value,
                    keyframes: track.keyframes.clone(),
                }
            })
            .collect();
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
        let physics = self.physics_offset_for_param(param_id);
        Ok((base + physics).clamp(param.min, param.max))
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
        self.base_parameter_2d_value(param_id)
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

    /// Sets a transient live-drag world-space preview for a single sculpted mesh vertex.
    pub fn set_sculpt_preview_vertex(
        &mut self,
        node_id: NodeId,
        vertex_index: usize,
        world_position: [f32; 2],
    ) -> Result<(), CoreError> {
        if !world_position[0].is_finite() || !world_position[1].is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "sculpt_preview.world_position",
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
        self.sculpt_preview = Some((node_id, vertex_index, world_position));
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
    ) -> Result<usize, CoreError> {
        if edits.is_empty() {
            return Err(CoreError::InvalidFormat {
                message: "sculpt_mesh_vertices requires at least one vertex edit".to_string(),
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

            for edit in edits {
                let local_target = transform_point_2d(world_inv, edit.world_position);
                let rest = mesh.positions[edit.vertex_index];
                let other = other_deltas[edit.vertex_index];
                next_deltas[edit.vertex_index] = [
                    local_target[0] - rest[0] - other[0],
                    local_target[1] - rest[1] - other[1],
                ];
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
            let mut total_deltas = deltas_2d;
            for param in self.parameters.values().filter(|p| p.node_id == node_id) {
                let eff = self.effective_parameter_value(param.id)?;
                let (_, d) = param.evaluate_deltas(eff)?;
                for (acc, dv) in total_deltas.iter_mut().zip(d.iter()) {
                    acc[0] += dv[0];
                    acc[1] += dv[1];
                }
            }

            let mut next_positions = mesh.positions.clone();
            for edit in edits {
                let local_target = transform_point_2d(world_inv, edit.world_position);
                let d = total_deltas[edit.vertex_index];
                next_positions[edit.vertex_index] = [local_target[0] - d[0], local_target[1] - d[1]];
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
        Ok(edits.len())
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
            let node_opacity = self
                .preview_node_opacities
                .get(&id)
                .copied()
                .unwrap_or(node.opacity);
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

        for (v_idx, (pos, uv)) in local_positions.iter().zip(mesh.uvs.iter()).enumerate() {
            let p = match self.sculpt_preview {
                Some((preview_nid, preview_idx, world_override))
                    if preview_nid == node.id && preview_idx == v_idx =>
                {
                    world_override
                }
                _ => transform_point_2d(world, *pos),
            };
            evaluated_points.push(p);
            flat_uvs.push(uv[0]);
            flat_uvs.push(uv[1]);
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
            let ctrl_pts = self.evaluated_warp_control_points_local(deformer, parent_inv);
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
        if let Some(cid) = self.active_clip_id {
            if !self.animation_clips.contains_key(&cid) {
                self.active_clip_id = self.animation_clips.keys().next().copied();
            }
        } else {
            self.active_clip_id = self.animation_clips.keys().next().copied();
        }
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
            | CoreError::UnknownWarpDeformer { .. } => CommandErrorCode::UnknownTarget,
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
                        self.sculpt_mesh_vertices(node_id, param_id, &edits)
                            .map(|count| {
                                self.document_revision = self.document_revision.saturating_add(1);
                                format!("Sculpt {count}v on {node_name} {target_desc}")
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
                    } => self
                        .upsert_timeline_keyframe(clip_id, &track_id, time, value, easing)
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
                    CommandPayload::SetWarpDeformerHandles { deformer_id, edits } => {
                        let name = self
                            .warp_deformers
                            .get(&deformer_id)
                            .map(|w| w.name.clone())
                            .unwrap_or_else(|| format!("Warp#{}", deformer_id.0));
                        let edit_count = edits.len();
                        self.set_warp_deformer_handles(deformer_id, &edits).map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Warp {edit_count} handle(s) on {name}")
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
                    CommandPayload::ResetWarpDeformer { deformer_id } => {
                        let name = self
                            .warp_deformers
                            .get(&deformer_id)
                            .map(|w| w.name.clone())
                            .unwrap_or_else(|| format!("Warp#{}", deformer_id.0));
                        self.reset_warp_deformer(deformer_id).map(|_| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Reset warp cage {name}")
                        })
                    }
                    CommandPayload::DeleteWarpDeformer { deformer_id } => {
                        self.delete_warp_deformer(deformer_id).map(|name| {
                            self.document_revision = self.document_revision.saturating_add(1);
                            format!("Delete warp cage {name}")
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
