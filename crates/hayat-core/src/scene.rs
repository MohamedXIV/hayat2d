use crate::command::{
    CommandActor, CommandApplyResult, CommandEnvelope, CommandErrorCode, CommandHistoryEntry,
    CommandPayload, CommandRejection, HistoryStateSnapshot, VertexSculptEdit,
    COMMAND_SCHEMA_VERSION, DEFAULT_MAX_UNDO_DEPTH, MAX_IDEMPOTENCY_CACHE_ENTRIES,
};
use crate::draw_list::{CoordinateConventions, DrawItem, DrawList};
use crate::error::CoreError;
use crate::ids::{MeshId, NodeId, Param2DId, ParamId, TextureId};
use crate::math::{
    compose_world_matrix, signed_triangle_area_2d, transform_point_2d, Transform2D,
};
use crate::mesh::MeshRestData;
use crate::param::{Parameter1D, ParameterSnapshot};
use crate::param2d::{
    remap_parameter2d_mesh_bindings, Parameter2D, Parameter2DSnapshot, TransformDelta2D,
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
}

#[derive(Debug, Clone)]
struct PersistedSnapshot {
    textures: BTreeMap<TextureId, Arc<TextureAsset>>,
    meshes: BTreeMap<MeshId, MeshRestData>,
    nodes: BTreeMap<NodeId, SceneNode>,
    parameters: BTreeMap<ParamId, Parameter1D>,
    parameters_2d: BTreeMap<Param2DId, Parameter2D>,
}

#[derive(Debug, Clone)]
struct UndoRecord {
    entry: CommandHistoryEntry,
    before: PersistedSnapshot,
    after: PersistedSnapshot,
}

/// Canonical Hayat2D document owning stable resources, scene nodes, persisted 1D & 2D
/// parameters (`document_revision`), separated transient runtime parameter/sculpt previews,
/// and canonical shared command/undo history.
#[derive(Debug, Clone)]
pub struct CoreDocument {
    project_id: String,
    textures: BTreeMap<TextureId, Arc<TextureAsset>>,
    meshes: BTreeMap<MeshId, MeshRestData>,
    nodes: BTreeMap<NodeId, SceneNode>,
    parameters: BTreeMap<ParamId, Parameter1D>,
    parameters_2d: BTreeMap<Param2DId, Parameter2D>,
    preview_parameters: BTreeMap<ParamId, f32>,
    preview_parameters_2d: BTreeMap<Param2DId, [f32; 2]>,
    sculpt_preview: Option<(NodeId, usize, [f32; 2])>,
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
            preview_parameters: BTreeMap::new(),
            preview_parameters_2d: BTreeMap::new(),
            sculpt_preview: None,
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
        Ok(())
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
        Ok(self
            .preview_parameters
            .get(&param_id)
            .copied()
            .unwrap_or(param.default_value))
    }

    pub fn parameter_snapshot(&self, param_id: ParamId) -> Result<ParameterSnapshot, CoreError> {
        let param = self
            .parameters
            .get(&param_id)
            .ok_or(CoreError::UnknownParameter { param_id })?;
        let preview = self.preview_parameters.get(&param_id).copied();
        let effective = preview.unwrap_or(param.default_value);
        let is_preview_active = preview.is_some();
        Ok(param.snapshot(effective, is_preview_active, self.document_revision))
    }

    pub fn parameter_snapshots(&self) -> Vec<ParameterSnapshot> {
        self.parameters
            .values()
            .map(|param| {
                let preview = self.preview_parameters.get(&param.id).copied();
                let effective = preview.unwrap_or(param.default_value);
                param.snapshot(effective, preview.is_some(), self.document_revision)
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
        Ok(self
            .preview_parameters_2d
            .get(&param_id)
            .copied()
            .unwrap_or([param.default_x, param.default_y]))
    }

    pub fn parameter_2d_snapshot(
        &self,
        param_id: Param2DId,
    ) -> Result<Parameter2DSnapshot, CoreError> {
        let param = self
            .parameters_2d
            .get(&param_id)
            .ok_or(CoreError::UnknownParameter2D { param_id })?;
        let preview = self.preview_parameters_2d.get(&param_id).copied();
        let [ex, ey] = preview.unwrap_or([param.default_x, param.default_y]);
        Ok(param.snapshot(ex, ey, preview.is_some(), self.document_revision))
    }

    pub fn parameter_2d_snapshots(&self) -> Vec<Parameter2DSnapshot> {
        self.parameters_2d
            .values()
            .map(|param| {
                let preview = self.preview_parameters_2d.get(&param.id).copied();
                let [ex, ey] = preview.unwrap_or([param.default_x, param.default_y]);
                param.snapshot(ex, ey, preview.is_some(), self.document_revision)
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
            let [ex, ey] = self
                .preview_parameters_2d
                .get(&param2d.id)
                .copied()
                .unwrap_or([param2d.default_x, param2d.default_y]);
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
                let eff = self
                    .preview_parameters
                    .get(&param.id)
                    .copied()
                    .unwrap_or(param.default_value);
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
                let eff = self
                    .preview_parameters
                    .get(&param.id)
                    .copied()
                    .unwrap_or(param.default_value);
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
            let [ex, ey] = self
                .preview_parameters_2d
                .get(&param2d.id)
                .copied()
                .unwrap_or([param2d.default_x, param2d.default_y]);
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
            opacity *= node.opacity;
            current = node.parent_id;
        }
        Ok(opacity.clamp(0.0, 1.0))
    }

    /// Evaluates the document (including additive 1D parameter deformation in local rest space
    /// followed by canonical `T × R × S` world transforms and hierarchical visibility/opacity)
    /// into a deterministic back-to-front DrawList.
    pub fn evaluate_draw_list(&self) -> Result<DrawList, CoreError> {
        let mut ordered_nodes: Vec<&SceneNode> = self.nodes.values().collect();
        ordered_nodes.sort_by_key(|n| (n.draw_order, n.id));

        let mut items = Vec::with_capacity(ordered_nodes.len());

        for node in ordered_nodes {
            if !self.compute_effective_visibility(node.id)? {
                continue;
            }
            let effective_opacity = self.compute_effective_opacity(node.id)?;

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

            // Compose additive local-space vertex deltas from all bound 1D and 2D parameters.
            let mut local_positions = mesh.positions.clone();
            for param in self.parameters.values().filter(|p| p.node_id == node.id) {
                let effective = self
                    .preview_parameters
                    .get(&param.id)
                    .copied()
                    .unwrap_or(param.default_value);
                let (_, deltas) = param.evaluate_deltas(effective)?;
                for (pos, delta) in local_positions.iter_mut().zip(deltas.iter()) {
                    pos[0] += delta[0];
                    pos[1] += delta[1];
                }
            }
            if !self.parameters_2d.is_empty() {
                let mut deltas_2d = vec![[0.0f32, 0.0f32]; local_positions.len()];
                for param2d in self.parameters_2d.values() {
                    let [ex, ey] = self
                        .preview_parameters_2d
                        .get(&param2d.id)
                        .copied()
                        .unwrap_or([param2d.default_x, param2d.default_y]);
                    param2d.accumulate_mesh_deltas_for_node(node.id, ex, ey, &mut deltas_2d)?;
                }
                for (pos, delta) in local_positions.iter_mut().zip(deltas_2d.iter()) {
                    pos[0] += delta[0];
                    pos[1] += delta[1];
                }
            }

            let world = self.compute_world_matrix(node.id)?;

            let mut evaluated_points: Vec<[f32; 2]> = Vec::with_capacity(local_positions.len());
            let mut flat_positions: Vec<f32> = Vec::with_capacity(local_positions.len() * 2);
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
                flat_positions.push(p[0]);
                flat_positions.push(p[1]);
                flat_uvs.push(uv[0]);
                flat_uvs.push(uv[1]);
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

            items.push(DrawItem {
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
            });
        }

        Ok(DrawList {
            conventions: CoordinateConventions::default(),
            items,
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
        }
    }

    fn restore_persisted_snapshot(&mut self, snapshot: &PersistedSnapshot) {
        self.textures = snapshot.textures.clone();
        self.meshes = snapshot.meshes.clone();
        self.nodes = snapshot.nodes.clone();
        self.parameters = snapshot.parameters.clone();
        self.parameters_2d = snapshot.parameters_2d.clone();
        self.preview_parameters.clear();
        self.preview_parameters_2d.clear();
        self.sculpt_preview = None;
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
            | CoreError::UnknownParameter2D { .. } => CommandErrorCode::UnknownTarget,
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
                        self.preview_parameters = before_previews;
                        self.preview_parameters_2d = before_previews_2d;
                        self.sculpt_preview = before_sculpt;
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
