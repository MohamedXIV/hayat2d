use crate::error::CoreError;
use crate::ids::{NodeId, Param2DId};
use crate::mesh::MeshRestData;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

/// Additive local-space 2D transform offset driven by a rigging parameter or rotation deformer.
/// Neutral identity delta is `translation=[0,0], rotation=0.0, scale=[0,0]`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct TransformDelta2D {
    pub translation: [f32; 2],
    pub rotation: f32,
    pub scale: [f32; 2],
}

impl Default for TransformDelta2D {
    fn default() -> Self {
        Self::ZERO
    }
}

impl TransformDelta2D {
    pub const ZERO: Self = Self {
        translation: [0.0, 0.0],
        rotation: 0.0,
        scale: [0.0, 0.0],
    };

    pub fn new(translation: [f32; 2], rotation: f32, scale: [f32; 2]) -> Self {
        Self {
            translation,
            rotation,
            scale,
        }
    }

    pub fn validate(&self) -> Result<(), CoreError> {
        if !self.translation[0].is_finite() || !self.translation[1].is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "transform_delta.translation",
            });
        }
        if !self.rotation.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "transform_delta.rotation",
            });
        }
        if !self.scale[0].is_finite() || !self.scale[1].is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "transform_delta.scale",
            });
        }
        Ok(())
    }

    pub fn add(self, other: Self) -> Self {
        Self {
            translation: [
                self.translation[0] + other.translation[0],
                self.translation[1] + other.translation[1],
            ],
            rotation: self.rotation + other.rotation,
            scale: [self.scale[0] + other.scale[0], self.scale[1] + other.scale[1]],
        }
    }

    pub fn lerp(a: Self, b: Self, t: f32) -> Self {
        Self {
            translation: [
                a.translation[0] + (b.translation[0] - a.translation[0]) * t,
                a.translation[1] + (b.translation[1] - a.translation[1]) * t,
            ],
            rotation: a.rotation + (b.rotation - a.rotation) * t,
            scale: [
                a.scale[0] + (b.scale[0] - a.scale[0]) * t,
                a.scale[1] + (b.scale[1] - a.scale[1]) * t,
            ],
        }
    }
}

/// Binds a 2D parameter knot grid (row-major `iy * x_knots.len() + ix`) to a node's
/// local transform (rotation/translation/scale deformer).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NodeTransformBinding2D {
    pub node_id: NodeId,
    pub grid: Vec<TransformDelta2D>,
}

/// Binds a 2D parameter knot grid (row-major `iy * x_knots.len() + ix`) to per-vertex
/// local mesh displacement vectors for bilinear mesh warping.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MeshDeformBinding2D {
    pub node_id: NodeId,
    pub grid: Vec<Vec<[f32; 2]>>,
}

/// Validated 2D bilinear rigging parameter driving multiple transform/rotation deformers
/// and/or mesh warp bindings across a 2D `(X, Y)` control pad (e.g., Head Angle X/Y).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Parameter2D {
    pub id: Param2DId,
    pub name: String,
    pub x_name: String,
    pub y_name: String,
    pub min_x: f32,
    pub max_x: f32,
    pub min_y: f32,
    pub max_y: f32,
    pub default_x: f32,
    pub default_y: f32,
    pub x_knots: Vec<f32>,
    pub y_knots: Vec<f32>,
    #[serde(default)]
    pub transform_bindings: Vec<NodeTransformBinding2D>,
    #[serde(default)]
    pub mesh_bindings: Vec<MeshDeformBinding2D>,
}

/// Immutable host-facing snapshot of a 2D rigging parameter separating persisted defaults
/// from transient runtime preview coordinates.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Parameter2DSnapshot {
    pub param_id: u64,
    pub name: String,
    pub x_name: String,
    pub y_name: String,
    pub min_x: f32,
    pub max_x: f32,
    pub min_y: f32,
    pub max_y: f32,
    pub default_x: f32,
    pub default_y: f32,
    pub effective_x: f32,
    pub effective_y: f32,
    pub is_preview_active: bool,
    pub document_revision: u32,
    pub x_knots: Vec<f32>,
    pub y_knots: Vec<f32>,
    pub bound_node_ids: Vec<u64>,
}

fn locate_axis_bracket(knots: &[f32], clamped: f32) -> (usize, usize, f32) {
    let last = knots.len() - 1;
    if last == 0 || clamped <= knots[0] {
        return (0, 0, 0.0);
    }
    if clamped >= knots[last] {
        return (last, last, 0.0);
    }
    match knots.binary_search_by(|k| k.total_cmp(&clamped)) {
        Ok(exact) => (exact, exact, 0.0),
        Err(insert_pos) => {
            let lo = insert_pos - 1;
            let hi = insert_pos;
            let span = knots[hi] - knots[lo];
            if span.abs() <= 1e-7 {
                (lo, lo, 0.0)
            } else {
                (lo, hi, ((clamped - knots[lo]) / span).clamp(0.0, 1.0))
            }
        }
    }
}

impl Parameter2D {
    pub fn validate(&self) -> Result<(), CoreError> {
        if self.name.trim().is_empty() || self.name.len() > 64 {
            return Err(CoreError::InvalidParameter2D {
                param_id: self.id,
                message: "name must be non-empty and up to 64 characters".to_string(),
            });
        }
        if !self.min_x.is_finite()
            || !self.max_x.is_finite()
            || !self.min_y.is_finite()
            || !self.max_y.is_finite()
        {
            return Err(CoreError::NonFiniteValue {
                field: "parameter2d.range",
            });
        }
        if self.min_x >= self.max_x || self.min_y >= self.max_y {
            return Err(CoreError::InvalidParameter2D {
                param_id: self.id,
                message: format!(
                    "ranges must satisfy min < max (got X:[{}, {}], Y:[{}, {}])",
                    self.min_x, self.max_x, self.min_y, self.max_y
                ),
            });
        }
        if !self.default_x.is_finite() || !self.default_y.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "parameter2d.default",
            });
        }
        if self.default_x < self.min_x
            || self.default_x > self.max_x
            || self.default_y < self.min_y
            || self.default_y > self.max_y
        {
            return Err(CoreError::InvalidParameter2D {
                param_id: self.id,
                message: format!(
                    "default ({}, {}) outside [{}, {}] x [{}, {}]",
                    self.default_x, self.default_y, self.min_x, self.max_x, self.min_y, self.max_y
                ),
            });
        }
        if self.x_knots.is_empty() || self.y_knots.is_empty() {
            return Err(CoreError::InvalidParameter2D {
                param_id: self.id,
                message: "x_knots and y_knots must each contain at least one knot".to_string(),
            });
        }

        let check_knots = |knots: &[f32], min: f32, max: f32, axis: &str| -> Result<(), CoreError> {
            let mut prev: Option<f32> = None;
            for &k in knots {
                if !k.is_finite() {
                    return Err(CoreError::NonFiniteValue {
                        field: "parameter2d.knots",
                    });
                }
                if k < min || k > max {
                    return Err(CoreError::InvalidParameter2D {
                        param_id: self.id,
                        message: format!("{axis} knot {k} out of range [{min}, {max}]"),
                    });
                }
                if let Some(p) = prev {
                    if k <= p + 1e-6 {
                        return Err(CoreError::InvalidParameter2D {
                            param_id: self.id,
                            message: format!("{axis} knots must be strictly increasing"),
                        });
                    }
                }
                prev = Some(k);
            }
            Ok(())
        };

        check_knots(&self.x_knots, self.min_x, self.max_x, "X")?;
        check_knots(&self.y_knots, self.min_y, self.max_y, "Y")?;

        let grid_len = self.x_knots.len() * self.y_knots.len();
        for tb in &self.transform_bindings {
            if tb.grid.len() != grid_len {
                return Err(CoreError::InvalidParameter2D {
                    param_id: self.id,
                    message: format!(
                        "transform binding for {} expected {grid_len} grid entries, got {}",
                        tb.node_id,
                        tb.grid.len()
                    ),
                });
            }
            for td in &tb.grid {
                td.validate()?;
            }
        }
        for mb in &self.mesh_bindings {
            if mb.grid.len() != grid_len {
                return Err(CoreError::InvalidParameter2D {
                    param_id: self.id,
                    message: format!(
                        "mesh binding for {} expected {grid_len} grid entries, got {}",
                        mb.node_id,
                        mb.grid.len()
                    ),
                });
            }
            let expected_verts = mb.grid.first().map(|v| v.len()).unwrap_or(0);
            for cell in &mb.grid {
                if cell.len() != expected_verts {
                    return Err(CoreError::InvalidParameter2D {
                        param_id: self.id,
                        message: format!(
                            "mesh binding for {} has inconsistent vertex counts ({expected_verts} vs {})",
                            mb.node_id,
                            cell.len()
                        ),
                    });
                }
                for d in cell {
                    if !d[0].is_finite() || !d[1].is_finite() {
                        return Err(CoreError::NonFiniteValue {
                            field: "parameter2d.mesh_deltas",
                        });
                    }
                }
            }
        }

        Ok(())
    }

    pub fn clamp_xy(&self, x: f32, y: f32) -> Result<[f32; 2], CoreError> {
        if !x.is_finite() || !y.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "parameter2d.value",
            });
        }
        Ok([x.clamp(self.min_x, self.max_x), y.clamp(self.min_y, self.max_y)])
    }

    /// Evaluates bilinear transform deformer delta for `node_id` at `(x, y)`.
    pub fn evaluate_transform_delta_for_node(
        &self,
        node_id: NodeId,
        x: f32,
        y: f32,
    ) -> Result<TransformDelta2D, CoreError> {
        let [cx, cy] = self.clamp_xy(x, y)?;
        let (ix0, ix1, tx) = locate_axis_bracket(&self.x_knots, cx);
        let (iy0, iy1, ty) = locate_axis_bracket(&self.y_knots, cy);
        let nx = self.x_knots.len();

        let mut total = TransformDelta2D::ZERO;
        for tb in self.transform_bindings.iter().filter(|b| b.node_id == node_id) {
            let d00 = tb.grid[iy0 * nx + ix0];
            let d10 = tb.grid[iy0 * nx + ix1];
            let d01 = tb.grid[iy1 * nx + ix0];
            let d11 = tb.grid[iy1 * nx + ix1];
            let row0 = TransformDelta2D::lerp(d00, d10, tx);
            let row1 = TransformDelta2D::lerp(d01, d11, tx);
            total = total.add(TransformDelta2D::lerp(row0, row1, ty));
        }
        Ok(total)
    }

    /// Accumulates bilinear per-vertex local mesh deltas for `node_id` at `(x, y)` into `accum`.
    pub fn accumulate_mesh_deltas_for_node(
        &self,
        node_id: NodeId,
        x: f32,
        y: f32,
        accum: &mut [[f32; 2]],
    ) -> Result<(), CoreError> {
        let [cx, cy] = self.clamp_xy(x, y)?;
        let (ix0, ix1, tx) = locate_axis_bracket(&self.x_knots, cx);
        let (iy0, iy1, ty) = locate_axis_bracket(&self.y_knots, cy);
        let nx = self.x_knots.len();

        for mb in self.mesh_bindings.iter().filter(|b| b.node_id == node_id) {
            let g00 = &mb.grid[iy0 * nx + ix0];
            let g10 = &mb.grid[iy0 * nx + ix1];
            let g01 = &mb.grid[iy1 * nx + ix0];
            let g11 = &mb.grid[iy1 * nx + ix1];
            for (v_idx, dst) in accum.iter_mut().enumerate() {
                if v_idx >= g00.len() {
                    break;
                }
                let rx0 = g00[v_idx][0] + (g10[v_idx][0] - g00[v_idx][0]) * tx;
                let ry0 = g00[v_idx][1] + (g10[v_idx][1] - g00[v_idx][1]) * tx;
                let rx1 = g01[v_idx][0] + (g11[v_idx][0] - g01[v_idx][0]) * tx;
                let ry1 = g01[v_idx][1] + (g11[v_idx][1] - g01[v_idx][1]) * tx;
                dst[0] += rx0 + (rx1 - rx0) * ty;
                dst[1] += ry0 + (ry1 - ry0) * ty;
            }
        }
        Ok(())
    }

    pub fn snapshot(
        &self,
        effective_x: f32,
        effective_y: f32,
        is_preview_active: bool,
        document_revision: u32,
    ) -> Parameter2DSnapshot {
        let mut bound = BTreeSet::new();
        for tb in &self.transform_bindings {
            bound.insert(tb.node_id.0);
        }
        for mb in &self.mesh_bindings {
            bound.insert(mb.node_id.0);
        }
        Parameter2DSnapshot {
            param_id: self.id.0,
            name: self.name.clone(),
            x_name: self.x_name.clone(),
            y_name: self.y_name.clone(),
            min_x: self.min_x,
            max_x: self.max_x,
            min_y: self.min_y,
            max_y: self.max_y,
            default_x: self.default_x,
            default_y: self.default_y,
            effective_x,
            effective_y,
            is_preview_active,
            document_revision,
            x_knots: self.x_knots.clone(),
            y_knots: self.y_knots.clone(),
            bound_node_ids: bound.into_iter().collect(),
        }
    }
}

/// Smoothly remaps any 2D parameter mesh-warp bindings for `node_id` onto a regenerated mesh
/// using inverse-distance weighting in canonical UV space (matching 1D auto-mesh remapping).
pub fn remap_parameter2d_mesh_bindings(
    param: &mut Parameter2D,
    node_id: NodeId,
    old_mesh: &MeshRestData,
    new_mesh: &MeshRestData,
) {
    for mb in param.mesh_bindings.iter_mut().filter(|b| b.node_id == node_id) {
        if mb.grid.first().map(|g| g.len()).unwrap_or(0) != old_mesh.uvs.len() {
            continue;
        }
        for cell in &mut mb.grid {
            let mut remapped = Vec::with_capacity(new_mesh.uvs.len());
            for &[nu, nv] in &new_mesh.uvs {
                let mut sum_w = 0.0f32;
                let mut sum_dx = 0.0f32;
                let mut sum_dy = 0.0f32;
                let mut exact: Option<[f32; 2]> = None;

                for (idx, &[ou, ov]) in old_mesh.uvs.iter().enumerate() {
                    let du = nu - ou;
                    let dv = nv - ov;
                    let d2 = du * du + dv * dv;
                    if d2 <= 1e-10 {
                        exact = Some(cell[idx]);
                        break;
                    }
                    let w = 1.0 / (d2 * d2.sqrt());
                    sum_w += w;
                    sum_dx += w * cell[idx][0];
                    sum_dy += w * cell[idx][1];
                }

                if let Some(d) = exact {
                    remapped.push(d);
                } else if sum_w > 0.0 {
                    remapped.push([sum_dx / sum_w, sum_dy / sum_w]);
                } else {
                    remapped.push([0.0, 0.0]);
                }
            }
            *cell = remapped;
        }
    }
}
