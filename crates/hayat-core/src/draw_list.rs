use crate::ids::{MeshId, NodeId, TextureId};
use serde::{Deserialize, Serialize};

/// Canonical conventions header emitted with every DrawList so renderer adapters
/// can assert compatibility explicitly rather than assuming defaults.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoordinateConventions {
    pub version: String,
    pub coordinate_space: String,
    pub handedness: String,
    pub rest_winding: String,
    pub uv_origin: String,
    pub matrix_layout: String,
    pub working_color_space: String,
}

impl Default for CoordinateConventions {
    fn default() -> Self {
        Self {
            version: "0.1".to_string(),
            coordinate_space: "cartesian-2d-y-up".to_string(),
            handedness: "right-handed-z-toward-viewer".to_string(),
            rest_winding: "ccw".to_string(),
            uv_origin: "top-left".to_string(),
            matrix_layout: "column-major".to_string(),
            working_color_space: "linear-srgb-premultiplied".to_string(),
        }
    }
}

/// Canonical linear-space premultiplied blend modes supported by Hayat2D.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BlendMode {
    #[default]
    Normal,
    Multiply,
    Screen,
    Additive,
}

impl BlendMode {
    pub fn label(self) -> &'static str {
        match self {
            Self::Normal => "Normal",
            Self::Multiply => "Multiply",
            Self::Screen => "Screen",
            Self::Additive => "Additive",
        }
    }
}

/// Canonical stencil clipping modes matching Live2D/Inochi2D rigging workflows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MaskMode {
    #[default]
    None,
    /// Draw only where the union of `mask_source_ids` has alpha >= `mask_threshold`.
    Mask,
    /// Cutout / inverted mask: draw only where the union of `mask_source_ids` has alpha < `mask_threshold`.
    DodgeMask,
}

impl MaskMode {
    pub fn label(self) -> &'static str {
        match self {
            Self::None => "None",
            Self::Mask => "Clip (Mask)",
            Self::DodgeMask => "Cutout (Dodge)",
        }
    }
}

pub const DEFAULT_MASK_THRESHOLD: f32 = 0.5;
pub const MIN_MASK_THRESHOLD: f32 = 0.01;
pub const MAX_MASK_THRESHOLD: f32 = 0.99;

/// Renderer-neutral draw instruction evaluated by hayat-core.
/// Positions are already evaluated into canonical world XY space.
/// Indices preserve authored topology even when runtime transforms mirror winding.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DrawItem {
    pub node_id: NodeId,
    pub node_name: String,
    pub mesh_id: MeshId,
    pub texture_id: TextureId,
    pub draw_order: i32,
    /// Flat [x0, y0, x1, y1, ...] world-space evaluated positions (f32).
    pub positions: Vec<f32>,
    /// Flat [u0, v0, u1, v1, ...] canonical top-left UVs (f32).
    pub uvs: Vec<f32>,
    /// Authored triangle indices (never silently rewritten on runtime mirror).
    pub indices: Vec<u32>,
    /// Column-major 4x4 world transform matrix.
    pub world_matrix: [f32; 16],
    /// Linear sRGB tint multiplier.
    pub linear_tint: [f32; 3],
    /// Linear coverage opacity in [0.0, 1.0].
    pub opacity: f32,
    #[serde(default)]
    pub blend_mode: BlendMode,
    #[serde(default)]
    pub mask_mode: MaskMode,
    #[serde(default = "default_mask_threshold_value")]
    pub mask_threshold: f32,
    #[serde(default)]
    pub mask_source_ids: Vec<NodeId>,
    pub rest_signed_area: f32,
    pub evaluated_signed_area: f32,
}

fn default_mask_threshold_value() -> f32 {
    DEFAULT_MASK_THRESHOLD
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DrawList {
    pub conventions: CoordinateConventions,
    /// Ordered deterministically back to front.
    pub items: Vec<DrawItem>,
    /// Evaluated geometry for hidden nodes that are still referenced as active clipping mask sources.
    #[serde(default)]
    pub mask_only_items: Vec<DrawItem>,
}
