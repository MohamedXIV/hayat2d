use crate::error::CoreError;
use crate::ids::{NodeId, Param2DId, ParamId, WarpDeformerId};
use crate::param::KEYFORM_MATCH_EPSILON;
use serde::{Deserialize, Serialize};

pub const MIN_WARP_GRID_DIM: u32 = 2;
pub const MAX_WARP_GRID_DIM: u32 = 8;
pub const DEFAULT_WARP_GRID_DIM: u32 = 3;

fn default_true() -> bool {
    true
}

/// Identifies a 1D or 2D rigging parameter bound to a Warp Deformer cage.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum WarpBindingTarget {
    #[serde(rename = "param_1d")]
    Param1D { param_id: ParamId },
    #[serde(rename = "param_2d")]
    Param2D { param_id: Param2DId },
}

/// Symmetry axis for mirroring Warp Deformer lattice keyform offsets.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WarpMirrorAxis {
    Horizontal,
    Vertical,
}

/// Smooth raised-cosine brush falloff weight in `[0.0, 1.0]`.
/// Returns `1.0` at `dist == 0.0`, smoothly decays to `0.0` at `dist >= radius`.
/// When `radius <= 0.0`, behaves as a single-point hard brush (`dist <= 1e-6 => 1.0`, else `0.0`).
pub fn soft_brush_weight(dist: f32, radius: f32) -> f32 {
    if !dist.is_finite() || !radius.is_finite() || radius <= 1e-6 {
        return if dist.is_finite() && dist <= 1e-6 {
            1.0
        } else {
            0.0
        };
    }
    if dist <= 0.0 {
        return 1.0;
    }
    if dist >= radius {
        return 0.0;
    }
    let t = (dist / radius).clamp(0.0, 1.0);
    0.5 * (1.0 + (std::f32::consts::PI * t).cos())
}

/// Mirrors a row-major `cols × rows` Warp Deformer lattice offset array across the given axis.
/// - `Horizontal`: maps `(col, row) -> (cols - 1 - col, row)` and negates `dx`.
/// - `Vertical`: maps `(col, row) -> (col, rows - 1 - row)` and negates `dy`.
pub fn mirror_lattice_offsets(
    offsets: &[[f32; 2]],
    cols: u32,
    rows: u32,
    axis: WarpMirrorAxis,
) -> Vec<[f32; 2]> {
    let c = cols as usize;
    let r = rows as usize;
    if c == 0 || r == 0 || offsets.len() != c * r {
        return offsets.to_vec();
    }
    let mut out = vec![[0.0f32, 0.0f32]; c * r];
    for row in 0..r {
        for col in 0..c {
            let src_idx = row * c + col;
            let (dst_col, dst_row, sign_x, sign_y) = match axis {
                WarpMirrorAxis::Horizontal => (c - 1 - col, row, -1.0f32, 1.0f32),
                WarpMirrorAxis::Vertical => (col, r - 1 - row, 1.0f32, -1.0f32),
            };
            let dst_idx = dst_row * c + dst_col;
            let [dx, dy] = offsets[src_idx];
            out[dst_idx] = [dx * sign_x, dy * sign_y];
        }
    }
    out
}

/// Authored lattice handle offsets at a single 1D parameter key value.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WarpKeyform1D {
    pub key_value: f32,
    pub handle_offsets: Vec<[f32; 2]>,
}

/// Binds a 1D parameter to a Warp Deformer cage via sorted keyforms.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WarpParam1DBinding {
    pub param_id: ParamId,
    pub keyforms: Vec<WarpKeyform1D>,
}

/// Binds a 2D bilinear parameter to a Warp Deformer cage via a row-major (`iy * nx + ix`) knot grid.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WarpParam2DBinding {
    pub param_id: Param2DId,
    pub grid: Vec<Vec<[f32; 2]>>,
}

/// Read-only summary of a 1D parameter binding on a Warp Deformer cage.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WarpParam1DBindingSummary {
    pub param_id: u64,
    pub param_name: String,
    pub key_values: Vec<f32>,
    pub effective_value: f32,
    pub matched_keyform_index: Option<usize>,
    pub active_delta_norm: f32,
}

/// Read-only summary of a 2D parameter binding on a Warp Deformer cage.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WarpParam2DBindingSummary {
    pub param_id: u64,
    pub param_name: String,
    pub x_knots: Vec<f32>,
    pub y_knots: Vec<f32>,
    pub effective_x: f32,
    pub effective_y: f32,
    pub nearest_knot_x: f32,
    pub nearest_knot_y: f32,
    pub on_exact_knot: bool,
    pub active_delta_norm: f32,
}

/// Explicit world-space target position for a single Warp Deformer cage handle.
/// Rust core computes the exact inverse parent world matrix and deformer-local offset so
/// TypeScript/UI code never duplicates matrix or deformation math.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct WarpHandleEdit {
    pub handle_index: usize,
    pub world_position: [f32; 2],
}

/// Live2D-style hierarchical piecewise-bilinear Warp Deformer lattice cage.
/// Lives in `parent_node_id` local space (or world space when `parent_node_id` is `None`)
/// and deforms one or more target parts coherently in a single unified lattice.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WarpDeformer {
    pub id: WarpDeformerId,
    pub name: String,
    pub parent_node_id: Option<NodeId>,
    pub target_node_ids: Vec<NodeId>,
    pub cols: u32,
    pub rows: u32,
    /// Rest bounding box `[min_x, min_y, max_x, max_y]` in deformer space.
    pub bounds: [f32; 4],
    /// Row-major (`row * cols + col`, bottom-to-top, left-to-right) control point offsets
    /// relative to the uniform rest lattice in deformer space.
    pub base_offsets: Vec<[f32; 2]>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// Optional 1D parameter bindings driving additive lattice offsets across keyforms.
    #[serde(default)]
    pub param_1d_bindings: Vec<WarpParam1DBinding>,
    /// Optional 2D bilinear parameter bindings driving additive lattice offsets across knot grids.
    #[serde(default)]
    pub param_2d_bindings: Vec<WarpParam2DBinding>,
}

/// Read-only evaluated snapshot of a Warp Deformer cage for Studio overlay & MCP inspection.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WarpDeformerSnapshot {
    pub deformer_id: u64,
    pub name: String,
    pub parent_node_id: Option<u64>,
    pub target_node_ids: Vec<u64>,
    pub cols: u32,
    pub rows: u32,
    pub bounds: [f32; 4],
    pub enabled: bool,
    pub rest_points_world: Vec<[f32; 2]>,
    pub evaluated_points_world: Vec<[f32; 2]>,
    pub base_offsets: Vec<[f32; 2]>,
    #[serde(default)]
    pub param_1d_bindings: Vec<WarpParam1DBindingSummary>,
    #[serde(default)]
    pub param_2d_bindings: Vec<WarpParam2DBindingSummary>,
}

fn locate_axis_bracket(knots: &[f32], value: f32) -> (usize, usize, f32) {
    let last = knots.len().saturating_sub(1);
    if last == 0 || value <= knots[0] {
        return (0, 0, 0.0);
    }
    if value >= knots[last] {
        return (last, last, 0.0);
    }
    match knots.binary_search_by(|k| k.total_cmp(&value)) {
        Ok(exact) => (exact, exact, 0.0),
        Err(insert_pos) => {
            let lo = insert_pos - 1;
            let hi = insert_pos;
            let span = knots[hi] - knots[lo];
            if span.abs() <= 1e-7 {
                (lo, lo, 0.0)
            } else {
                (lo, hi, ((value - knots[lo]) / span).clamp(0.0, 1.0))
            }
        }
    }
}

pub fn nearest_knot_index(knots: &[f32], value: f32) -> usize {
    let mut best_idx = 0usize;
    let mut best_dist = f32::INFINITY;
    for (idx, &k) in knots.iter().enumerate() {
        let d = (k - value).abs();
        if d < best_dist {
            best_dist = d;
            best_idx = idx;
        }
    }
    best_idx
}

pub fn max_offset_norm(offsets: &[[f32; 2]]) -> f32 {
    offsets
        .iter()
        .map(|[dx, dy]| dx.hypot(*dy))
        .fold(0.0f32, f32::max)
}

impl WarpParam1DBinding {
    pub fn matched_keyform_index(&self, value: f32) -> Option<usize> {
        self.keyforms
            .iter()
            .position(|kf| (kf.key_value - value).abs() <= KEYFORM_MATCH_EPSILON)
    }

    pub fn evaluate_offsets(&self, value: f32, handle_count: usize) -> Vec<[f32; 2]> {
        if self.keyforms.is_empty() {
            return vec![[0.0, 0.0]; handle_count];
        }
        if self.keyforms.len() == 1 || value <= self.keyforms[0].key_value {
            return self.keyforms[0].handle_offsets.clone();
        }
        let last = self.keyforms.len() - 1;
        if value >= self.keyforms[last].key_value {
            return self.keyforms[last].handle_offsets.clone();
        }
        for i in 0..last {
            let a = &self.keyforms[i];
            let b = &self.keyforms[i + 1];
            if value >= a.key_value && value <= b.key_value {
                let span = b.key_value - a.key_value;
                let t = if span.abs() <= 1e-7 {
                    0.0
                } else {
                    ((value - a.key_value) / span).clamp(0.0, 1.0)
                };
                return a
                    .handle_offsets
                    .iter()
                    .zip(b.handle_offsets.iter())
                    .map(|(oa, ob)| {
                        [
                            oa[0] + (ob[0] - oa[0]) * t,
                            oa[1] + (ob[1] - oa[1]) * t,
                        ]
                    })
                    .collect();
            }
        }
        self.keyforms[last].handle_offsets.clone()
    }

    pub fn upsert_keyform_at(
        &mut self,
        key_value: f32,
        handle_count: usize,
    ) -> &mut WarpKeyform1D {
        if let Some(idx) = self.matched_keyform_index(key_value) {
            return &mut self.keyforms[idx];
        }
        let interpolated = self.evaluate_offsets(key_value, handle_count);
        let insert_idx = self
            .keyforms
            .iter()
            .position(|kf| kf.key_value > key_value)
            .unwrap_or(self.keyforms.len());
        self.keyforms.insert(
            insert_idx,
            WarpKeyform1D {
                key_value,
                handle_offsets: interpolated,
            },
        );
        &mut self.keyforms[insert_idx]
    }
}

impl WarpParam2DBinding {
    pub fn evaluate_offsets(
        &self,
        x_knots: &[f32],
        y_knots: &[f32],
        x: f32,
        y: f32,
        handle_count: usize,
    ) -> Vec<[f32; 2]> {
        let nx = x_knots.len();
        let ny = y_knots.len();
        if nx == 0 || ny == 0 || self.grid.len() != nx * ny {
            return vec![[0.0, 0.0]; handle_count];
        }
        let (ix0, ix1, tx) = locate_axis_bracket(x_knots, x);
        let (iy0, iy1, ty) = locate_axis_bracket(y_knots, y);

        let g00 = &self.grid[iy0 * nx + ix0];
        let g10 = &self.grid[iy0 * nx + ix1];
        let g01 = &self.grid[iy1 * nx + ix0];
        let g11 = &self.grid[iy1 * nx + ix1];

        let w00 = (1.0 - tx) * (1.0 - ty);
        let w10 = tx * (1.0 - ty);
        let w01 = (1.0 - tx) * ty;
        let w11 = tx * ty;

        let mut out = Vec::with_capacity(handle_count);
        for i in 0..handle_count {
            let p00 = g00.get(i).copied().unwrap_or([0.0, 0.0]);
            let p10 = g10.get(i).copied().unwrap_or([0.0, 0.0]);
            let p01 = g01.get(i).copied().unwrap_or([0.0, 0.0]);
            let p11 = g11.get(i).copied().unwrap_or([0.0, 0.0]);
            out.push([
                p00[0] * w00 + p10[0] * w10 + p01[0] * w01 + p11[0] * w11,
                p00[1] * w00 + p10[1] * w10 + p01[1] * w01 + p11[1] * w11,
            ]);
        }
        out
    }

    /// Synthesizes all 4 outer corner cells (and any non-cardinal interior diagonal cells)
    /// from the center knot `(ix0, iy0)` and the two cardinal axes `(ix, iy0)` + `(ix0, iy)`:
    /// `corner(ix, iy) = horiz(ix, iy0) + vert(ix0, iy) - center(ix0, iy0)`.
    ///
    /// Follows Live2D's standard "Synthesize Corners" workflow so artists sculpt Left/Right/Up/Down
    /// and derive all 4 diagonal corners deterministically in one click.
    pub fn synthesize_corners(
        &mut self,
        x_knots: &[f32],
        y_knots: &[f32],
        handle_count: usize,
    ) -> Result<usize, CoreError> {
        let nx = x_knots.len();
        let ny = y_knots.len();
        if nx < 3 || ny < 3 || self.grid.len() != nx * ny {
            return Err(CoreError::InvalidFormat {
                message: format!(
                    "corner synthesis requires at least a 3x3 2D parameter grid (got {nx}x{ny})"
                ),
            });
        }
        let ix0 = nearest_knot_index(x_knots, 0.0);
        let iy0 = nearest_knot_index(y_knots, 0.0);
        let center = self.grid[iy0 * nx + ix0].clone();

        let mut synthesized = 0usize;
        for iy in 0..ny {
            if iy == iy0 {
                continue;
            }
            let vert = self.grid[iy * nx + ix0].clone();
            for ix in 0..nx {
                if ix == ix0 {
                    continue;
                }
                let horiz = self.grid[iy0 * nx + ix].clone();
                let mut cell = Vec::with_capacity(handle_count);
                for h in 0..handle_count {
                    let c = center.get(h).copied().unwrap_or([0.0, 0.0]);
                    let hx = horiz.get(h).copied().unwrap_or([0.0, 0.0]);
                    let vy = vert.get(h).copied().unwrap_or([0.0, 0.0]);
                    cell.push([hx[0] + vy[0] - c[0], hx[1] + vy[1] - c[1]]);
                }
                self.grid[iy * nx + ix] = cell;
                synthesized += 1;
            }
        }
        Ok(synthesized)
    }
}

impl WarpDeformer {
    pub fn new(
        id: WarpDeformerId,
        name: impl Into<String>,
        parent_node_id: Option<NodeId>,
        target_node_ids: Vec<NodeId>,
        cols: u32,
        rows: u32,
        bounds: [f32; 4],
    ) -> Result<Self, CoreError> {
        let count = (cols as usize).saturating_mul(rows as usize);
        let deformer = Self {
            id,
            name: name.into(),
            parent_node_id,
            target_node_ids,
            cols,
            rows,
            bounds,
            base_offsets: vec![[0.0, 0.0]; count],
            enabled: true,
            param_1d_bindings: Vec::new(),
            param_2d_bindings: Vec::new(),
        };
        deformer.validate()?;
        Ok(deformer)
    }

    pub fn handle_count(&self) -> usize {
        (self.cols as usize) * (self.rows as usize)
    }

    pub fn validate(&self) -> Result<(), CoreError> {
        let trimmed = self.name.trim();
        if trimmed.is_empty() || trimmed.len() > 64 {
            return Err(CoreError::InvalidWarpDeformer {
                deformer_id: self.id,
                message: "name must be non-empty and up to 64 characters".to_string(),
            });
        }
        if self.cols < MIN_WARP_GRID_DIM
            || self.cols > MAX_WARP_GRID_DIM
            || self.rows < MIN_WARP_GRID_DIM
            || self.rows > MAX_WARP_GRID_DIM
        {
            return Err(CoreError::InvalidWarpDeformer {
                deformer_id: self.id,
                message: format!(
                    "grid dimensions {}x{} must be within [{MIN_WARP_GRID_DIM}, {MAX_WARP_GRID_DIM}]",
                    self.cols, self.rows
                ),
            });
        }
        for (idx, val) in self.bounds.iter().enumerate() {
            if !val.is_finite() {
                return Err(CoreError::InvalidWarpDeformer {
                    deformer_id: self.id,
                    message: format!("bounds[{idx}] must be finite"),
                });
            }
        }
        let [min_x, min_y, max_x, max_y] = self.bounds;
        if max_x <= min_x + 1e-4 || max_y <= min_y + 1e-4 {
            return Err(CoreError::InvalidWarpDeformer {
                deformer_id: self.id,
                message: format!(
                    "bounds [{min_x}, {min_y}, {max_x}, {max_y}] must have strictly positive width and height"
                ),
            });
        }
        let expected = self.handle_count();
        if self.base_offsets.len() != expected {
            return Err(CoreError::InvalidWarpDeformer {
                deformer_id: self.id,
                message: format!(
                    "base_offsets length {} does not match grid handle count {expected} ({}x{})",
                    self.base_offsets.len(),
                    self.cols,
                    self.rows
                ),
            });
        }
        for (idx, offset) in self.base_offsets.iter().enumerate() {
            if !offset[0].is_finite() || !offset[1].is_finite() {
                return Err(CoreError::InvalidWarpDeformer {
                    deformer_id: self.id,
                    message: format!("base_offsets[{idx}] contains non-finite coordinate"),
                });
            }
        }
        for binding in &self.param_1d_bindings {
            if binding.keyforms.is_empty() {
                return Err(CoreError::InvalidWarpDeformer {
                    deformer_id: self.id,
                    message: format!(
                        "param_1d binding {} must contain at least one keyform",
                        binding.param_id.0
                    ),
                });
            }
            let mut prev_key: Option<f32> = None;
            for kf in &binding.keyforms {
                if !kf.key_value.is_finite() {
                    return Err(CoreError::InvalidWarpDeformer {
                        deformer_id: self.id,
                        message: "param_1d binding key_value must be finite".to_string(),
                    });
                }
                if let Some(prev) = prev_key {
                    if kf.key_value <= prev + 1e-6 {
                        return Err(CoreError::InvalidWarpDeformer {
                            deformer_id: self.id,
                            message: "param_1d binding keyforms must be strictly increasing"
                                .to_string(),
                        });
                    }
                }
                prev_key = Some(kf.key_value);
                if kf.handle_offsets.len() != expected {
                    return Err(CoreError::InvalidWarpDeformer {
                        deformer_id: self.id,
                        message: format!(
                            "param_1d keyform handle_offsets length {} does not match handle count {expected}",
                            kf.handle_offsets.len()
                        ),
                    });
                }
                for off in &kf.handle_offsets {
                    if !off[0].is_finite() || !off[1].is_finite() {
                        return Err(CoreError::InvalidWarpDeformer {
                            deformer_id: self.id,
                            message: "param_1d keyform contains non-finite offset".to_string(),
                        });
                    }
                }
            }
        }
        for binding in &self.param_2d_bindings {
            if binding.grid.is_empty() {
                return Err(CoreError::InvalidWarpDeformer {
                    deformer_id: self.id,
                    message: format!(
                        "param_2d binding {} must contain at least one grid cell",
                        binding.param_id.0
                    ),
                });
            }
            for cell in &binding.grid {
                if cell.len() != expected {
                    return Err(CoreError::InvalidWarpDeformer {
                        deformer_id: self.id,
                        message: format!(
                            "param_2d grid cell length {} does not match handle count {expected}",
                            cell.len()
                        ),
                    });
                }
                for off in cell {
                    if !off[0].is_finite() || !off[1].is_finite() {
                        return Err(CoreError::InvalidWarpDeformer {
                            deformer_id: self.id,
                            message: "param_2d grid contains non-finite offset".to_string(),
                        });
                    }
                }
            }
        }
        Ok(())
    }

    /// Generates the uniform rest control lattice in deformer space (row-major, bottom-to-top, left-to-right).
    pub fn rest_control_points(&self) -> Vec<[f32; 2]> {
        let [min_x, min_y, max_x, max_y] = self.bounds;
        let cols = self.cols as usize;
        let rows = self.rows as usize;
        let dx = max_x - min_x;
        let dy = max_y - min_y;
        let denom_x = (cols.saturating_sub(1)).max(1) as f32;
        let denom_y = (rows.saturating_sub(1)).max(1) as f32;
        let mut pts = Vec::with_capacity(cols * rows);
        for r in 0..rows {
            let v = (r as f32) / denom_y;
            let y = min_y + dy * v;
            for c in 0..cols {
                let u = (c as f32) / denom_x;
                let x = min_x + dx * u;
                pts.push([x, y]);
            }
        }
        pts
    }

    /// Evaluates the deformed control point positions (`rest + base_offsets`) in deformer space.
    pub fn evaluated_control_points_local(&self) -> Vec<[f32; 2]> {
        self.rest_control_points()
            .into_iter()
            .zip(self.base_offsets.iter())
            .map(|(rest, off)| [rest[0] + off[0], rest[1] + off[1]])
            .collect()
    }

    /// Piecewise bilinear lattice warp of a point in deformer space.
    /// - Exact identity when `base_offsets` are all `[0, 0]`.
    /// - Smooth boundary-cell extrapolation for points outside `bounds` (never clamps/tears).
    pub fn warp_point(&self, point: [f32; 2], control_points: &[[f32; 2]]) -> [f32; 2] {
        let [min_x, min_y, max_x, max_y] = self.bounds;
        let cols = self.cols as usize;
        let rows = self.rows as usize;
        if cols < 2 || rows < 2 || control_points.len() != cols * rows {
            return point;
        }
        let width = max_x - min_x;
        let height = max_y - min_y;
        if width.abs() <= 1e-6 || height.abs() <= 1e-6 {
            return point;
        }

        let u = ((point[0] - min_x) / width) * ((cols - 1) as f32);
        let v = ((point[1] - min_y) / height) * ((rows - 1) as f32);

        let max_ix = (cols - 2) as isize;
        let max_iy = (rows - 2) as isize;
        let ix = (u.floor() as isize).clamp(0, max_ix) as usize;
        let iy = (v.floor() as isize).clamp(0, max_iy) as usize;

        let fx = u - (ix as f32);
        let fy = v - (iy as f32);

        let p00 = control_points[iy * cols + ix];
        let p10 = control_points[iy * cols + (ix + 1)];
        let p01 = control_points[(iy + 1) * cols + ix];
        let p11 = control_points[(iy + 1) * cols + (ix + 1)];

        let w00 = (1.0 - fx) * (1.0 - fy);
        let w10 = fx * (1.0 - fy);
        let w01 = (1.0 - fx) * fy;
        let w11 = fx * fy;

        [
            p00[0] * w00 + p10[0] * w10 + p01[0] * w01 + p11[0] * w11,
            p00[1] * w00 + p10[1] * w10 + p01[1] * w01 + p11[1] * w11,
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_close(a: [f32; 2], b: [f32; 2]) {
        assert!(
            (a[0] - b[0]).abs() <= 1e-5 && (a[1] - b[1]).abs() <= 1e-5,
            "point mismatch: actual={a:?}, expected={b:?}"
        );
    }

    #[test]
    fn warp_deformer_identity_interior_corner_and_extrapolation() {
        let mut deformer = WarpDeformer::new(
            WarpDeformerId(1),
            "Test 3x3 Cage",
            None,
            vec![NodeId(1)],
            3,
            3,
            [-1.0, -1.0, 1.0, 1.0],
        )
        .unwrap();

        // 1. Identity when all base_offsets are zero (interior, boundary, and exterior points)
        let rest_ctrl = deformer.evaluated_control_points_local();
        for pt in [[-1.0, -1.0], [0.0, 0.0], [0.35, -0.72], [1.0, 1.0], [1.4, -1.3]] {
            assert_close(deformer.warp_point(pt, &rest_ctrl), pt);
        }

        // 2. Move top-right corner handle (row=2, col=2 => index 8) by (+0.4, +0.2)
        deformer.base_offsets[8] = [0.4, 0.2];
        let ctrl = deformer.evaluated_control_points_local();

        // Corner itself lands exactly at (1.4, 1.2)
        assert_close(deformer.warp_point([1.0, 1.0], &ctrl), [1.4, 1.2]);
        // Center (0,0) is outside the top-right cell's moving vertex -> unaffected (exact 0,0)
        assert_close(deformer.warp_point([0.0, 0.0], &ctrl), [0.0, 0.0]);
        // Midpoint of top-right cell (0.5, 0.5) has fx=0.5, fy=0.5 => w11 = 0.25 => (+0.1, +0.05)
        assert_close(deformer.warp_point([0.5, 0.5], &ctrl), [0.6, 0.55]);
        // Bottom-left quadrant (-0.5, -0.5) completely unaffected
        assert_close(deformer.warp_point([-0.5, -0.5], &ctrl), [-0.5, -0.5]);
        // Smooth exterior extrapolation at (1.5, 1.5): fx=1.5, fy=1.5 => w11=2.25 => base(1.5,1.5) + 2.25*(0.4,0.2)
        assert_close(deformer.warp_point([1.5, 1.5], &ctrl), [2.4, 1.95]);
    }

    #[test]
    fn warp_parameter_1d_and_2d_bilinear_binding_evaluation() {
        let mut b1 = WarpParam1DBinding {
            param_id: ParamId(1),
            keyforms: vec![
                WarpKeyform1D {
                    key_value: 0.0,
                    handle_offsets: vec![[0.0, 0.0]; 4],
                },
                WarpKeyform1D {
                    key_value: 1.0,
                    handle_offsets: vec![[0.0, 0.0], [0.2, 0.4], [0.0, 0.0], [-0.4, 0.2]],
                },
            ],
        };
        let mid1 = b1.evaluate_offsets(0.5, 4);
        assert_close(mid1[1], [0.1, 0.2]);
        assert_close(mid1[3], [-0.2, 0.1]);

        // Upsert new intermediate keyform at 0.5 preserves interpolated handles
        b1.upsert_keyform_at(0.5, 4).handle_offsets[0] = [0.05, -0.05];
        assert_eq!(b1.keyforms.len(), 3);
        let at_half = b1.evaluate_offsets(0.5, 4);
        assert_close(at_half[0], [0.05, -0.05]);
        assert_close(at_half[1], [0.1, 0.2]);

        // 2D bilinear binding over [-1, 1] x [-1, 1]
        let x_knots = [-1.0, 1.0];
        let y_knots = [-1.0, 1.0];
        let b2 = WarpParam2DBinding {
            param_id: Param2DId(1),
            grid: vec![
                vec![[-0.2, -0.1]; 4], // (-1, -1)
                vec![[0.2, -0.1]; 4],  // (+1, -1)
                vec![[-0.2, 0.3]; 4],  // (-1, +1)
                vec![[0.2, 0.3]; 4],   // (+1, +1)
            ],
        };
        let center = b2.evaluate_offsets(&x_knots, &y_knots, 0.0, 0.0, 4);
        assert_close(center[0], [0.0, 0.1]);
        let top_right = b2.evaluate_offsets(&x_knots, &y_knots, 1.0, 1.0, 4);
        assert_close(top_right[0], [0.2, 0.3]);
    }

    #[test]
    fn warp_corner_synthesis_mirroring_and_soft_brush_math() {
        // 1. Raised-cosine soft brush falloff kernel
        assert!((soft_brush_weight(0.0, 0.5) - 1.0).abs() < 1e-6);
        assert!((soft_brush_weight(0.25, 0.5) - 0.5).abs() < 1e-6);
        assert!((soft_brush_weight(0.5, 0.5) - 0.0).abs() < 1e-6);
        assert!((soft_brush_weight(0.9, 0.5) - 0.0).abs() < 1e-6);
        // Hard brush (radius == 0)
        assert!((soft_brush_weight(0.0, 0.0) - 1.0).abs() < 1e-6);
        assert!((soft_brush_weight(0.01, 0.0) - 0.0).abs() < 1e-6);

        // 2. Horizontal lattice mirroring on a 3x3 cage
        let mut src = vec![[0.0f32, 0.0f32]; 9];
        src[0] = [0.10, 0.20]; // bottom-left (col=0, row=0)
        src[7] = [0.15, -0.05]; // top-center (col=1, row=2)
        src[8] = [0.30, 0.40]; // top-right (col=2, row=2)
        let mirrored_h = mirror_lattice_offsets(&src, 3, 3, WarpMirrorAxis::Horizontal);
        assert_close(mirrored_h[2], [-0.10, 0.20]); // bottom-right
        assert_close(mirrored_h[7], [-0.15, -0.05]); // top-center flips dx only
        assert_close(mirrored_h[6], [-0.30, 0.40]); // top-left

        // 3. 3x3 Bilinear Corner Synthesis
        let knots = [-1.0, 0.0, 1.0];
        let mut b2 = WarpParam2DBinding {
            param_id: Param2DId(1),
            grid: vec![vec![[0.0, 0.0]; 9]; 9],
        };
        // Sculpt cardinals: Right (+1,0) idx=5, Left (-1,0) idx=3, Up (0,+1) idx=7, Down (0,-1) idx=1
        b2.grid[5][7] = [0.12, -0.02]; // Right
        b2.grid[3][7] = [-0.12, -0.02]; // Left
        b2.grid[7][7] = [0.00, 0.08]; // Up
        b2.grid[1][7] = [0.00, -0.06]; // Down
        let count = b2.synthesize_corners(&knots, &knots, 9).unwrap();
        assert_eq!(count, 4);
        assert_close(b2.grid[8][7], [0.12, 0.06]); // Top-Right (+1, +1) = Right + Up - Center
        assert_close(b2.grid[6][7], [-0.12, 0.06]); // Top-Left (-1, +1) = Left + Up - Center
        assert_close(b2.grid[2][7], [0.12, -0.08]); // Bottom-Right (+1, -1) = Right + Down - Center
        assert_close(b2.grid[0][7], [-0.12, -0.08]); // Bottom-Left (-1, -1) = Left + Down - Center
    }
}
