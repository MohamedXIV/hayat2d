use crate::error::CoreError;
use crate::ids::{NodeId, WarpDeformerId};
use serde::{Deserialize, Serialize};

pub const MIN_WARP_GRID_DIM: u32 = 2;
pub const MAX_WARP_GRID_DIM: u32 = 8;
pub const DEFAULT_WARP_GRID_DIM: u32 = 3;

fn default_true() -> bool {
    true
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
}
