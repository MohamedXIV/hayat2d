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
    pub rest_signed_area: f32,
    pub evaluated_signed_area: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DrawList {
    pub conventions: CoordinateConventions,
    /// Ordered deterministically back to front.
    pub items: Vec<DrawItem>,
}
