use crate::error::CoreError;
use crate::ids::MeshId;
use crate::mesh::MeshRestData;
use crate::param::Parameter1D;
use crate::scene::TextureAsset;
use serde::{Deserialize, Serialize};

pub const MIN_AUTO_MESH_DENSITY: u32 = 2;
pub const MAX_AUTO_MESH_DENSITY: u32 = 12;

/// Configuration for Hayat2D's deterministic alpha-contour auto-mesher.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AutoMeshOptions {
    /// Target grid subdivisions along the longest opaque axis (clamped to 2..=12).
    pub density: u32,
    /// Minimum 8-bit alpha [0..=255] treated as opaque artwork (default 12).
    pub alpha_threshold: u8,
    /// Extra pixel padding around opaque artwork to preserve soft anti-aliased edges (default 3).
    pub padding_px: u32,
}

impl Default for AutoMeshOptions {
    fn default() -> Self {
        Self {
            density: 6,
            alpha_threshold: 12,
            padding_px: 3,
        }
    }
}

/// Summary statistics emitted by the Rust auto-mesher so UI & tests can inspect mesh efficiency.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct AutoMeshStats {
    pub vertex_count: usize,
    pub triangle_count: usize,
    pub active_cells: usize,
    pub pruned_cells: usize,
    pub total_cells: usize,
}

#[derive(Debug, Clone)]
pub struct AutoMeshOutput {
    pub mesh: MeshRestData,
    pub stats: AutoMeshStats,
}

/// Canonical spatial rect in local part units (+X right, +Y up) corresponding to the full
/// texture UV extent ([0, 1] x [0, 1]).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MeshWorldRect {
    pub min_x: f32,
    pub max_x: f32,
    pub min_y: f32,
    pub max_y: f32,
}

impl MeshWorldRect {
    pub fn from_existing_mesh(mesh: &MeshRestData) -> Self {
        let mut min_x = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        let mut min_y = f32::INFINITY;
        let mut max_y = f32::NEG_INFINITY;
        let mut min_u = f32::INFINITY;
        let mut max_u = f32::NEG_INFINITY;
        let mut min_v = f32::INFINITY;
        let mut max_v = f32::NEG_INFINITY;

        for (pos, uv) in mesh.positions.iter().zip(mesh.uvs.iter()) {
            min_x = min_x.min(pos[0]);
            max_x = max_x.max(pos[0]);
            min_y = min_y.min(pos[1]);
            max_y = max_y.max(pos[1]);
            min_u = min_u.min(uv[0]);
            max_u = max_u.max(uv[0]);
            min_v = min_v.min(uv[1]);
            max_v = max_v.max(uv[1]);
        }

        // Reconstruct full UV [0, 1] world rect so repeated auto-meshing does not drift or shrink!
        let du = (max_u - min_u).max(1e-4);
        let dv = (max_v - min_v).max(1e-4);
        let full_w = (max_x - min_x) / du;
        let full_h = (max_y - min_y) / dv;
        let full_min_x = min_x - min_u * full_w;
        // Canonical top-left UV: v=0 -> max_y (top), v=1 -> min_y (bottom)
        let full_max_y = max_y + min_v * full_h;

        Self {
            min_x: full_min_x,
            max_x: full_min_x + full_w,
            min_y: full_max_y - full_h,
            max_y: full_max_y,
        }
    }

    pub fn centered(width: f32, height: f32) -> Self {
        let hw = width * 0.5;
        let hh = height * 0.5;
        Self {
            min_x: -hw,
            max_x: hw,
            min_y: -hh,
            max_y: hh,
        }
    }
}

/// Generates a tight, alpha-pruned, guaranteed CCW rest mesh for `texture` inside `full_rect`.
///
/// Empty transparent cells outside the padded silhouette are culled so irregular artwork
/// (hair crests, arms, props, imported PSD/PNG layers) receives clean triangulated coverage
/// without wasting vertices in empty corners.
pub fn generate_alpha_mesh(
    mesh_id: MeshId,
    texture: &TextureAsset,
    full_rect: MeshWorldRect,
    options: AutoMeshOptions,
) -> Result<AutoMeshOutput, CoreError> {
    if !full_rect.min_x.is_finite()
        || !full_rect.max_x.is_finite()
        || !full_rect.min_y.is_finite()
        || !full_rect.max_y.is_finite()
        || full_rect.max_x <= full_rect.min_x
        || full_rect.max_y <= full_rect.min_y
    {
        return Err(CoreError::InvalidFormat {
            message: "auto-mesh target bounds must be finite and non-empty".to_string(),
        });
    }

    let density = options
        .density
        .clamp(MIN_AUTO_MESH_DENSITY, MAX_AUTO_MESH_DENSITY);
    let w = texture.width as usize;
    let h = texture.height as usize;
    let pad = options.padding_px as usize;
    let threshold = options.alpha_threshold;

    // 1. Find tight opaque pixel bounding box
    let mut min_px = w;
    let mut max_px = 0usize;
    let mut min_py = h;
    let mut max_py = 0usize;
    let mut has_opaque = false;

    for py in 0..h {
        let row_base = py * w * 4;
        for px in 0..w {
            let a = texture.straight_srgb_rgba[row_base + px * 4 + 3];
            if a >= threshold {
                has_opaque = true;
                min_px = min_px.min(px);
                max_px = max_px.max(px);
                min_py = min_py.min(py);
                max_py = max_py.max(py);
            }
        }
    }

    let (bx0, bx1, by0, by1) = if has_opaque {
        let x0 = min_px.saturating_sub(pad);
        let y0 = min_py.saturating_sub(pad);
        let x1 = (max_px + 1 + pad).min(w);
        let y1 = (max_py + 1 + pad).min(h);
        (x0, x1.max(x0 + 1), y0, y1.max(y0 + 1))
    } else {
        (0, w, 0, h)
    };

    let bw = (bx1 - bx0) as f32;
    let bh = (by1 - by0) as f32;

    // 2. Choose aspect-matched grid cells over tight bounding box
    let (cols, rows) = if bw >= bh {
        let c = density;
        let r = ((density as f32 * (bh / bw)).round() as u32)
            .clamp(MIN_AUTO_MESH_DENSITY, MAX_AUTO_MESH_DENSITY);
        (c as usize, r as usize)
    } else {
        let r = density;
        let c = ((density as f32 * (bw / bh)).round() as u32)
            .clamp(MIN_AUTO_MESH_DENSITY, MAX_AUTO_MESH_DENSITY);
        (c as usize, r as usize)
    };

    // 3. Classify each grid cell as active if any pixel inside the cell (+ padding margin) is opaque
    let total_cells = cols * rows;
    let mut active_grid = vec![false; total_cells];
    let mut active_cells = 0usize;

    let margin_px = pad.max(1);
    for cy in 0..rows {
        let py0 = (by0 + ((cy * (by1 - by0)) / rows)).saturating_sub(margin_px);
        let py1 = (by0 + (((cy + 1) * (by1 - by0)) / rows) + margin_px).min(h);
        for cx in 0..cols {
            let px0 = (bx0 + ((cx * (bx1 - bx0)) / cols)).saturating_sub(margin_px);
            let px1 = (bx0 + (((cx + 1) * (bx1 - bx0)) / cols) + margin_px).min(w);

            let mut opaque = !has_opaque;
            if !opaque {
                'cell_scan: for py in py0..py1 {
                    let row_base = py * w * 4;
                    for px in px0..px1 {
                        if texture.straight_srgb_rgba[row_base + px * 4 + 3] >= threshold {
                            opaque = true;
                            break 'cell_scan;
                        }
                    }
                }
            }

            if opaque {
                active_grid[cy * cols + cx] = true;
                active_cells += 1;
            }
        }
    }

    // Safety fallback if every cell somehow missed (e.g. tiny sub-pixel alpha)
    if active_cells == 0 {
        active_grid.fill(true);
        active_cells = total_cells;
    }

    // 4. Emit compact vertex buffer containing only vertices referenced by active cells
    let stride = cols + 1;
    let mut grid_to_compact: Vec<Option<u32>> = vec![None; (cols + 1) * (rows + 1)];
    let mut positions: Vec<[f32; 2]> = Vec::new();
    let mut uvs: Vec<[f32; 2]> = Vec::new();
    let mut indices: Vec<u32> = Vec::with_capacity(active_cells * 6);

    let full_w = full_rect.max_x - full_rect.min_x;
    let full_h = full_rect.max_y - full_rect.min_y;
    let u0 = bx0 as f32 / w as f32;
    let u1 = bx1 as f32 / w as f32;
    let v0 = by0 as f32 / h as f32;
    let v1 = by1 as f32 / h as f32;

    let mut get_or_insert_vertex = |gx: usize, gy: usize| -> u32 {
        let slot = gy * stride + gx;
        if let Some(existing) = grid_to_compact[slot] {
            return existing;
        }
        let tx = gx as f32 / cols as f32;
        let ty = gy as f32 / rows as f32;
        let u = u0 + (u1 - u0) * tx;
        let v = v0 + (v1 - v0) * ty;
        // Canonical top-left UV: u in [0,1] left->right, v in [0,1] top->bottom -> +Y up!
        let x = full_rect.min_x + u * full_w;
        let y = full_rect.max_y - v * full_h;
        let next_idx = positions.len() as u32;
        positions.push([x, y]);
        uvs.push([u, v]);
        grid_to_compact[slot] = Some(next_idx);
        next_idx
    };

    for cy in 0..rows {
        for cx in 0..cols {
            if !active_grid[cy * cols + cx] {
                continue;
            }
            // gy increases downward (v increases downward, y decreases downward)
            let tl = get_or_insert_vertex(cx, cy);
            let tr = get_or_insert_vertex(cx + 1, cy);
            let bl = get_or_insert_vertex(cx, cy + 1);
            let br = get_or_insert_vertex(cx + 1, cy + 1);

            // Guaranteed CCW winding in +X right, +Y up:
            // Triangle 1: bl -> br -> tr
            // Triangle 2: bl -> tr -> tl
            indices.extend_from_slice(&[bl, br, tr, bl, tr, tl]);
        }
    }

    let mesh = MeshRestData::new(mesh_id, positions, uvs, indices)?;
    let stats = AutoMeshStats {
        vertex_count: mesh.positions.len(),
        triangle_count: mesh.triangle_count(),
        active_cells,
        pruned_cells: total_cells.saturating_sub(active_cells),
        total_cells,
    };

    Ok(AutoMeshOutput { mesh, stats })
}

/// Transfers authored 1D parameter keyform vertex deltas from `old_mesh` onto `new_mesh`
/// using smooth inverse-distance weighting in canonical UV space so existing rigging
/// animations continue working seamlessly after regenerating a part's mesh.
pub fn remap_parameter_to_new_mesh(
    param: &mut Parameter1D,
    old_mesh: &MeshRestData,
    new_mesh: &MeshRestData,
) {
    let old_uvs = &old_mesh.uvs;
    let new_uvs = &new_mesh.uvs;
    if old_uvs.is_empty() || new_uvs.is_empty() {
        return;
    }

    for kf in &mut param.keyforms {
        if kf.vertex_deltas.len() != old_uvs.len() {
            kf.vertex_deltas = vec![[0.0, 0.0]; new_uvs.len()];
            continue;
        }
        let mut remapped = Vec::with_capacity(new_uvs.len());
        for &nuv in new_uvs {
            // Exact or near-exact UV hit
            let mut exact: Option<[f32; 2]> = None;
            let mut w_sum = 0.0f32;
            let mut dx_sum = 0.0f32;
            let mut dy_sum = 0.0f32;

            for (idx, &ouv) in old_uvs.iter().enumerate() {
                let du = nuv[0] - ouv[0];
                let dv = nuv[1] - ouv[1];
                let d2 = du * du + dv * dv;
                if d2 <= 1e-8 {
                    exact = Some(kf.vertex_deltas[idx]);
                    break;
                }
                // Shepard inverse-distance weight (p=3 for crisp local locality)
                let w = 1.0 / (d2 * d2.sqrt() + 1e-6);
                w_sum += w;
                dx_sum += kf.vertex_deltas[idx][0] * w;
                dy_sum += kf.vertex_deltas[idx][1] * w;
            }

            if let Some(hit) = exact {
                remapped.push(hit);
            } else if w_sum > 0.0 {
                remapped.push([dx_sum / w_sum, dy_sum / w_sum]);
            } else {
                remapped.push([0.0, 0.0]);
            }
        }
        kf.vertex_deltas = remapped;
    }
}
