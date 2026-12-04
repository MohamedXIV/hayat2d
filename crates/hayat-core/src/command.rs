use crate::draw_list::{BlendMode, MaskMode, DEFAULT_MASK_THRESHOLD};
use crate::expression::{
    ExpressionBlendMode, ExpressionNodeOpacityEntry, ExpressionParam1DEntry,
    ExpressionParam2DEntry, DEFAULT_EXPRESSION_FADE_SEC,
};
use crate::ids::{
    ClipId, ExpressionId, NodeId, Param2DId, ParamId, PhysicsRigId, TextureId, TrackingBindingId,
    WarpDeformerId,
};
use crate::math::Transform2D;
use crate::param::ParameterSnapshot;
use crate::timeline::TimelineEasing;
use crate::tracking::{
    TrackingChannel, TrackingTarget, DEFAULT_TRACKING_ATTACK_SEC, DEFAULT_TRACKING_RELEASE_SEC,
};
use crate::warp::{WarpBindingTarget, WarpHandleEdit, WarpMirrorAxis};
use serde::{Deserialize, Serialize};

pub const COMMAND_SCHEMA_VERSION: u32 = 1;
pub const DEFAULT_MAX_UNDO_DEPTH: usize = 100;
pub const MAX_IDEMPOTENCY_CACHE_ENTRIES: usize = 512;

/// Canonical origin of a document command so UI and audit trails never guess authorship.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CommandActorKind {
    Human,
    McpAgent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommandActor {
    pub kind: CommandActorKind,
    pub label: String,
}

impl CommandActor {
    pub fn human(label: impl Into<String>) -> Self {
        Self {
            kind: CommandActorKind::Human,
            label: label.into(),
        }
    }

    pub fn mcp_agent(label: impl Into<String>) -> Self {
        Self {
            kind: CommandActorKind::McpAgent,
            label: label.into(),
        }
    }
}

/// Explicit world-space target position for a single mesh vertex sculpted on the canvas.
/// Rust core computes the exact inverse world matrix and parameter-space delta so JS never
/// duplicates matrix or deformation math.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct VertexSculptEdit {
    pub vertex_index: usize,
    pub world_position: [f32; 2],
}

/// Typed, versioned command payloads routed through the single canonical execution path
/// shared by Studio human interactions and local MCP agent tools.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum CommandPayload {
    SetParameterDefault {
        param_id: ParamId,
        default_value: f32,
    },
    CommitParameterDefault {
        param_id: ParamId,
    },
    CommitParameterKeyform {
        param_id: ParamId,
    },
    UpsertParameterKeyform {
        param_id: ParamId,
        key_value: f32,
        vertex_deltas: Vec<[f32; 2]>,
    },
    SetNodeTransform {
        node_id: NodeId,
        transform: Transform2D,
    },
    SetNodeOpacity {
        node_id: NodeId,
        opacity: f32,
    },
    SetNodeVisibility {
        node_id: NodeId,
        visible: bool,
    },
    SetNodeDrawOrder {
        node_id: NodeId,
        draw_order: i32,
    },
    ReparentNode {
        node_id: NodeId,
        parent_id: Option<NodeId>,
    },
    RenameNode {
        node_id: NodeId,
        name: String,
    },
    ReplaceTexture {
        texture_id: TextureId,
        width: u32,
        height: u32,
        straight_srgb_rgba: Vec<u8>,
    },
    AutoMeshNode {
        node_id: NodeId,
        density: u32,
        #[serde(default = "default_alpha_threshold")]
        alpha_threshold: u8,
        #[serde(default = "default_padding_px")]
        padding_px: u32,
    },
    ImportPartLayer {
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
    },
    #[serde(rename = "set_parameter_2d_default")]
    SetParameter2DDefault {
        param_id: Param2DId,
        default_x: f32,
        default_y: f32,
    },
    #[serde(rename = "commit_parameter_2d_default")]
    CommitParameter2DDefault {
        param_id: Param2DId,
    },
    SculptMeshVertices {
        node_id: NodeId,
        #[serde(default)]
        param_id: Option<ParamId>,
        edits: Vec<VertexSculptEdit>,
        #[serde(default)]
        brush_radius: f32,
    },
    SetPhysicsRigConfig {
        rig_id: PhysicsRigId,
        enabled: bool,
        stiffness: f32,
        damping: f32,
        input_gain: f32,
        velocity_gain: f32,
    },
    UpsertTimelineKeyframe {
        clip_id: ClipId,
        track_id: String,
        time: f32,
        value: f32,
        easing: TimelineEasing,
        #[serde(default)]
        out_handle: Option<[f32; 2]>,
        #[serde(default)]
        in_handle: Option<[f32; 2]>,
    },
    DeleteTimelineKeyframe {
        clip_id: ClipId,
        track_id: String,
        time: f32,
    },
    CreateAnimationClip {
        name: String,
        duration: f32,
        fps: f32,
        looping: bool,
    },
    UpdateAnimationClip {
        clip_id: ClipId,
        name: String,
        duration: f32,
        fps: f32,
        looping: bool,
    },
    DeleteAnimationClip {
        clip_id: ClipId,
    },
    SetNodeBlendMode {
        node_id: NodeId,
        blend_mode: BlendMode,
    },
    SetNodeMasking {
        node_id: NodeId,
        mask_mode: MaskMode,
        #[serde(default = "default_mask_threshold_cmd")]
        mask_threshold: f32,
        #[serde(default)]
        mask_source_ids: Vec<NodeId>,
    },
    CreateWarpDeformer {
        name: String,
        #[serde(default)]
        parent_node_id: Option<NodeId>,
        target_node_ids: Vec<NodeId>,
        cols: u32,
        rows: u32,
        #[serde(default)]
        bounds: Option<[f32; 4]>,
    },
    SetWarpDeformerHandles {
        deformer_id: WarpDeformerId,
        edits: Vec<WarpHandleEdit>,
        #[serde(default)]
        binding_target: Option<WarpBindingTarget>,
        #[serde(default)]
        brush_radius: f32,
    },
    SetWarpDeformerConfig {
        deformer_id: WarpDeformerId,
        enabled: bool,
        target_node_ids: Vec<NodeId>,
    },
    BindWarpDeformerParameter {
        deformer_id: WarpDeformerId,
        target: WarpBindingTarget,
    },
    UnbindWarpDeformerParameter {
        deformer_id: WarpDeformerId,
        target: WarpBindingTarget,
    },
    #[serde(rename = "synthesize_warp_2d_corners")]
    SynthesizeWarp2DCorners {
        deformer_id: WarpDeformerId,
        param_id: Param2DId,
    },
    MirrorWarpKeyform {
        deformer_id: WarpDeformerId,
        #[serde(default)]
        binding_target: Option<WarpBindingTarget>,
        #[serde(default = "default_warp_mirror_axis")]
        axis: WarpMirrorAxis,
    },
    ResetWarpDeformer {
        deformer_id: WarpDeformerId,
        #[serde(default)]
        binding_target: Option<WarpBindingTarget>,
    },
    DeleteWarpDeformer {
        deformer_id: WarpDeformerId,
    },
    CreateExpression {
        name: String,
        #[serde(default = "default_expression_fade_cmd")]
        fade_in_sec: f32,
        #[serde(default = "default_expression_fade_cmd")]
        fade_out_sec: f32,
        #[serde(default)]
        param_1d_entries: Vec<ExpressionParam1DEntry>,
        #[serde(default)]
        param_2d_entries: Vec<ExpressionParam2DEntry>,
        #[serde(default)]
        node_opacity_entries: Vec<ExpressionNodeOpacityEntry>,
    },
    UpdateExpression {
        expression_id: ExpressionId,
        name: String,
        #[serde(default = "default_expression_fade_cmd")]
        fade_in_sec: f32,
        #[serde(default = "default_expression_fade_cmd")]
        fade_out_sec: f32,
        #[serde(default)]
        param_1d_entries: Vec<ExpressionParam1DEntry>,
        #[serde(default)]
        param_2d_entries: Vec<ExpressionParam2DEntry>,
        #[serde(default)]
        node_opacity_entries: Vec<ExpressionNodeOpacityEntry>,
    },
    DeleteExpression {
        expression_id: ExpressionId,
    },
    UpsertTrackingBinding {
        #[serde(default)]
        binding_id: Option<TrackingBindingId>,
        name: String,
        #[serde(default = "default_tracking_enabled_cmd")]
        enabled: bool,
        channel: TrackingChannel,
        target: TrackingTarget,
        input_min: f32,
        input_max: f32,
        output_min: f32,
        output_max: f32,
        #[serde(default = "default_tracking_attack_cmd")]
        attack_sec: f32,
        #[serde(default = "default_tracking_release_cmd")]
        release_sec: f32,
        #[serde(default = "default_tracking_curve_cmd")]
        curve: f32,
        #[serde(default)]
        blend_mode: ExpressionBlendMode,
    },
    DeleteTrackingBinding {
        binding_id: TrackingBindingId,
    },
    Undo,
    Redo,
}

fn default_tracking_enabled_cmd() -> bool {
    true
}

fn default_tracking_attack_cmd() -> f32 {
    DEFAULT_TRACKING_ATTACK_SEC
}

fn default_tracking_release_cmd() -> f32 {
    DEFAULT_TRACKING_RELEASE_SEC
}

fn default_tracking_curve_cmd() -> f32 {
    1.0
}

fn default_expression_fade_cmd() -> f32 {
    DEFAULT_EXPRESSION_FADE_SEC
}

fn default_warp_mirror_axis() -> WarpMirrorAxis {
    WarpMirrorAxis::Horizontal
}

fn default_mask_threshold_cmd() -> f32 {
    DEFAULT_MASK_THRESHOLD
}

fn default_alpha_threshold() -> u8 {
    12
}

fn default_padding_px() -> u32 {
    3
}

impl CommandPayload {
    pub fn kind_name(&self) -> &'static str {
        match self {
            Self::SetParameterDefault { .. } => "set_parameter_default",
            Self::CommitParameterDefault { .. } => "commit_parameter_default",
            Self::CommitParameterKeyform { .. } => "commit_parameter_keyform",
            Self::UpsertParameterKeyform { .. } => "upsert_parameter_keyform",
            Self::SetNodeTransform { .. } => "set_node_transform",
            Self::SetNodeOpacity { .. } => "set_node_opacity",
            Self::SetNodeVisibility { .. } => "set_node_visibility",
            Self::SetNodeDrawOrder { .. } => "set_node_draw_order",
            Self::ReparentNode { .. } => "reparent_node",
            Self::RenameNode { .. } => "rename_node",
            Self::ReplaceTexture { .. } => "replace_texture",
            Self::AutoMeshNode { .. } => "auto_mesh_node",
            Self::ImportPartLayer { .. } => "import_part_layer",
            Self::SetParameter2DDefault { .. } => "set_parameter_2d_default",
            Self::CommitParameter2DDefault { .. } => "commit_parameter_2d_default",
            Self::SculptMeshVertices { .. } => "sculpt_mesh_vertices",
            Self::SetPhysicsRigConfig { .. } => "set_physics_rig_config",
            Self::UpsertTimelineKeyframe { .. } => "upsert_timeline_keyframe",
            Self::DeleteTimelineKeyframe { .. } => "delete_timeline_keyframe",
            Self::CreateAnimationClip { .. } => "create_animation_clip",
            Self::UpdateAnimationClip { .. } => "update_animation_clip",
            Self::DeleteAnimationClip { .. } => "delete_animation_clip",
            Self::SetNodeBlendMode { .. } => "set_node_blend_mode",
            Self::SetNodeMasking { .. } => "set_node_masking",
            Self::CreateWarpDeformer { .. } => "create_warp_deformer",
            Self::SetWarpDeformerHandles { .. } => "set_warp_deformer_handles",
            Self::SetWarpDeformerConfig { .. } => "set_warp_deformer_config",
            Self::BindWarpDeformerParameter { .. } => "bind_warp_deformer_parameter",
            Self::UnbindWarpDeformerParameter { .. } => "unbind_warp_deformer_parameter",
            Self::SynthesizeWarp2DCorners { .. } => "synthesize_warp_2d_corners",
            Self::MirrorWarpKeyform { .. } => "mirror_warp_keyform",
            Self::ResetWarpDeformer { .. } => "reset_warp_deformer",
            Self::DeleteWarpDeformer { .. } => "delete_warp_deformer",
            Self::CreateExpression { .. } => "create_expression",
            Self::UpdateExpression { .. } => "update_expression",
            Self::DeleteExpression { .. } => "delete_expression",
            Self::UpsertTrackingBinding { .. } => "upsert_tracking_binding",
            Self::DeleteTrackingBinding { .. } => "delete_tracking_binding",
            Self::Undo => "undo",
            Self::Redo => "redo",
        }
    }
}

/// Canonical command envelope with explicit schema version, idempotency key, target project,
/// optimistic concurrency revision precondition, and actor attribution.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CommandEnvelope {
    pub version: u32,
    pub command_id: String,
    pub project_id: String,
    pub base_revision: u32,
    pub actor: CommandActor,
    pub payload: CommandPayload,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommandHistoryEntry {
    pub entry_id: u64,
    pub command_id: String,
    pub actor: CommandActor,
    pub kind: String,
    pub summary: String,
    pub revision_before: u32,
    pub revision_after: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HistoryStateSnapshot {
    pub project_id: String,
    pub document_revision: u32,
    pub max_undo_depth: usize,
    pub undo_count: usize,
    pub redo_count: usize,
    pub can_undo: bool,
    pub can_redo: bool,
    pub undo_stack: Vec<CommandHistoryEntry>,
    pub redo_stack: Vec<CommandHistoryEntry>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CommandApplyResult {
    pub command_id: String,
    pub project_id: String,
    pub revision_before: u32,
    pub revision_after: u32,
    pub deduplicated: bool,
    pub kind: String,
    pub summary: String,
    pub actor: CommandActor,
    pub history: HistoryStateSnapshot,
    pub parameters: Vec<ParameterSnapshot>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CommandErrorCode {
    UnsupportedVersion,
    InvalidCommandId,
    InvalidActor,
    ProjectMismatch,
    RevisionConflict,
    ValidationError,
    UnknownTarget,
    NothingToUndo,
    NothingToRedo,
}

/// Structured, atomic rejection returned when a command fails validation or preconditions.
/// Guaranteed to leave the document, parameters, and undo/redo history completely unchanged.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommandRejection {
    pub code: CommandErrorCode,
    pub message: String,
    pub expected_revision: Option<u32>,
    pub actual_revision: Option<u32>,
}

impl CommandRejection {
    pub fn new(code: CommandErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            expected_revision: None,
            actual_revision: None,
        }
    }

    pub fn revision_conflict(expected: u32, actual: u32) -> Self {
        Self {
            code: CommandErrorCode::RevisionConflict,
            message: format!(
                "revision conflict: command expected base_revision {expected}, but document is at revision {actual}"
            ),
            expected_revision: Some(expected),
            actual_revision: Some(actual),
        }
    }
}

impl std::fmt::Display for CommandRejection {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for CommandRejection {}
