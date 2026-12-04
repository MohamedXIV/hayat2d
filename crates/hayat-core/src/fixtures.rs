use crate::draw_list::{BlendMode, MaskMode, DEFAULT_MASK_THRESHOLD};
use crate::error::CoreError;
use crate::ids::{MeshId, NodeId, Param2DId, ParamId, TextureId};
use crate::math::Transform2D;
use crate::mesh::MeshRestData;
use crate::param::{InterpolateMode, Keyform1D, Parameter1D};
use crate::param2d::{
    MeshDeformBinding2D, NodeTransformBinding2D, Parameter2D, TransformDelta2D,
};
use crate::scene::{CoreDocument, SceneNode, TextureAsset};

/// Canonical asymmetric quad geometry defined in docs/ENGINE_CONTRACT.md v0.1:
/// BL=(-1,-1) UV=(0,1), BR=(1,-1) UV=(1,1), TR=(1,1) UV=(1,0), TL=(-1,1) UV=(0,0)
/// Indices: [0, 1, 2, 0, 2, 3] (both triangles CCW viewed from +Z).
pub fn canonical_unit_quad_mesh(id: MeshId) -> Result<MeshRestData, CoreError> {
    MeshRestData::new(
        id,
        vec![[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]],
        vec![[0.0, 1.0], [1.0, 1.0], [1.0, 0.0], [0.0, 0.0]],
        vec![0, 1, 2, 0, 2, 3],
    )
}

/// Generates an original synthetic 64x64 straight-alpha sRGB 4-quadrant Living Coral texture:
/// - Top-Left     (y < 32, x < 32): Coral    #FF6B78 (255, 107, 120, 255)
/// - Top-Right    (y < 32, x >=32): Sunlight #FFD166 (255, 209, 102, 255)
/// - Bottom-Left  (y >=32, x < 32): Lagoon   #38D9D2 ( 56, 217, 210, 255)
/// - Bottom-Right (y >=32, x >=32): Orchid   #9B72F2 (155, 114, 242, 255)
pub fn asymmetric_four_color_texture(id: TextureId) -> Result<TextureAsset, CoreError> {
    let width = 64u32;
    let height = 64u32;
    let mut rgba = Vec::with_capacity((width * height * 4) as usize);

    for y in 0..height {
        for x in 0..width {
            let color: [u8; 4] = match (x < width / 2, y < height / 2) {
                (true, true) => [255, 107, 120, 255],  // Top-left: Coral
                (false, true) => [255, 209, 102, 255], // Top-right: Sunlight yellow
                (true, false) => [56, 217, 210, 255],  // Bottom-left: Lagoon aqua
                (false, false) => [155, 114, 242, 255], // Bottom-right: Orchid violet
            };
            rgba.extend_from_slice(&color);
        }
    }

    TextureAsset::new(id, width, height, rgba)
}

/// Generates a solid straight-alpha sRGB texture of size 4x4.
pub fn solid_color_texture(id: TextureId, rgba_color: [u8; 4]) -> Result<TextureAsset, CoreError> {
    let width = 4u32;
    let height = 4u32;
    let mut rgba = Vec::with_capacity((width * height * 4) as usize);
    for _ in 0..(width * height) {
        rgba.extend_from_slice(&rgba_color);
    }
    TextureAsset::new(id, width, height, rgba)
}

/// Generates a 2x1 straight-alpha sRGB texture for transparent-edge filtering verification:
/// Left texel: opaque red (255, 0, 0, 255); Right texel: transparent blue (0, 0, 255, 0).
/// Under linear premultiplied filtering, interpolating at U=0.5 yields pure red with 0.5 coverage,
/// NEVER purple!
pub fn transparent_edge_red_blue_texture(id: TextureId) -> Result<TextureAsset, CoreError> {
    let rgba = vec![
        255, 0, 0, 255, // x=0: opaque red
        0, 0, 255, 0,   // x=1: transparent blue
    ];
    TextureAsset::new(id, 2, 1, rgba)
}

/// Fixture 1: Asymmetric four-color quad (identity transform).
pub fn asymmetric_quad_fixture() -> Result<CoreDocument, CoreError> {
    let mut doc = CoreDocument::new();
    doc.add_texture(asymmetric_four_color_texture(TextureId(1))?)?;
    doc.add_mesh(canonical_unit_quad_mesh(MeshId(1))?)?;
    doc.add_node(SceneNode {
        id: NodeId(1),
        name: "Asymmetric Four-Color Quad".to_string(),
        parent_id: None,
        mesh_id: MeshId(1),
        texture_id: TextureId(1),
        transform: Transform2D::default(),
        draw_order: 0,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;
    Ok(doc)
}

/// Fixture 2: Mirrored quad (scale X = -1, preserving authored indices without culling).
pub fn mirrored_quad_fixture() -> Result<CoreDocument, CoreError> {
    let mut doc = asymmetric_quad_fixture()?;
    doc.set_node_transform(NodeId(1), Transform2D::new([0.0, 0.0], 0.0, [-1.0, 1.0]))?;
    Ok(doc)
}

/// Fixture 3: Half-alpha red over opaque blue (linear source-over -> ~(188, 0, 188, 255)).
pub fn alpha_red_over_blue_fixture() -> Result<CoreDocument, CoreError> {
    let mut doc = CoreDocument::new();
    doc.add_texture(solid_color_texture(TextureId(1), [0, 0, 255, 255])?)?;
    doc.add_texture(solid_color_texture(TextureId(2), [255, 0, 0, 255])?)?;
    doc.add_mesh(canonical_unit_quad_mesh(MeshId(1))?)?;

    doc.add_node(SceneNode {
        id: NodeId(1),
        name: "Opaque Blue Backdrop Quad".to_string(),
        parent_id: None,
        mesh_id: MeshId(1),
        texture_id: TextureId(1),
        transform: Transform2D::default(),
        draw_order: 0,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;
    doc.add_node(SceneNode {
        id: NodeId(2),
        name: "Half-Alpha Red Foreground Quad".to_string(),
        parent_id: None,
        mesh_id: MeshId(1),
        texture_id: TextureId(2),
        transform: Transform2D::default(),
        draw_order: 1,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 0.5,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;
    Ok(doc)
}

/// Fixture 4: Half-alpha white over opaque black (linear blending -> ~(188, 188, 188, 255)).
pub fn linear_white_over_black_fixture() -> Result<CoreDocument, CoreError> {
    let mut doc = CoreDocument::new();
    doc.add_texture(solid_color_texture(TextureId(1), [0, 0, 0, 255])?)?;
    doc.add_texture(solid_color_texture(TextureId(2), [255, 255, 255, 255])?)?;
    doc.add_mesh(canonical_unit_quad_mesh(MeshId(1))?)?;

    doc.add_node(SceneNode {
        id: NodeId(1),
        name: "Opaque Black Backdrop Quad".to_string(),
        parent_id: None,
        mesh_id: MeshId(1),
        texture_id: TextureId(1),
        transform: Transform2D::default(),
        draw_order: 0,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;
    doc.add_node(SceneNode {
        id: NodeId(2),
        name: "Half-Alpha White Foreground Quad".to_string(),
        parent_id: None,
        mesh_id: MeshId(1),
        texture_id: TextureId(2),
        transform: Transform2D::default(),
        draw_order: 1,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 0.5,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;
    Ok(doc)
}

/// Fixture 5: Half-alpha red over transparent destination (transparent target readback test).
pub fn half_alpha_red_transparent_fixture() -> Result<CoreDocument, CoreError> {
    let mut doc = CoreDocument::new();
    doc.add_texture(solid_color_texture(TextureId(1), [255, 0, 0, 255])?)?;
    doc.add_mesh(canonical_unit_quad_mesh(MeshId(1))?)?;

    doc.add_node(SceneNode {
        id: NodeId(1),
        name: "Half-Alpha Red Over Transparent".to_string(),
        parent_id: None,
        mesh_id: MeshId(1),
        texture_id: TextureId(1),
        transform: Transform2D::default(),
        draw_order: 0,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 0.5,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;
    Ok(doc)
}

/// Fixture 6: Transparent-edge filtering (opaque red texel next to transparent blue texel).
pub fn transparent_edge_filtering_fixture() -> Result<CoreDocument, CoreError> {
    let mut doc = CoreDocument::new();
    doc.add_texture(transparent_edge_red_blue_texture(TextureId(1))?)?;
    doc.add_mesh(canonical_unit_quad_mesh(MeshId(1))?)?;

    doc.add_node(SceneNode {
        id: NodeId(1),
        name: "Transparent-Edge Red/Blue Quad".to_string(),
        parent_id: None,
        mesh_id: MeshId(1),
        texture_id: TextureId(1),
        transform: Transform2D::default(),
        draw_order: 0,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;
    Ok(doc)
}

/// Canonical 3x3 subdivided mesh covering `[min_x, max_x] x [min_y, max_y]`:
/// - 4x4 = 16 vertices ordered bottom-to-top (row 0..=3), left-to-right (col 0..=3)
/// - Canonical top-left UVs: u = col / 3, v = 1 - row / 3
/// - 9 cells x 2 CCW triangles = 18 triangles (54 indices)
pub fn grid_3x3_rect_mesh(
    id: MeshId,
    min_x: f32,
    max_x: f32,
    min_y: f32,
    max_y: f32,
) -> Result<MeshRestData, CoreError> {
    let mut positions = Vec::with_capacity(16);
    let mut uvs = Vec::with_capacity(16);
    for row in 0..4usize {
        let t_y = (row as f32) / 3.0;
        let y = min_y + (max_y - min_y) * t_y;
        let v = 1.0 - t_y;
        for col in 0..4usize {
            let t_x = (col as f32) / 3.0;
            let x = min_x + (max_x - min_x) * t_x;
            let u = t_x;
            positions.push([x, y]);
            uvs.push([u, v]);
        }
    }

    let mut indices = Vec::with_capacity(9 * 6);
    for row in 0..3u32 {
        for col in 0..3u32 {
            let bl = row * 4 + col;
            let br = row * 4 + (col + 1);
            let tr = (row + 1) * 4 + (col + 1);
            let tl = (row + 1) * 4 + col;
            indices.extend_from_slice(&[bl, br, tr, bl, tr, tl]);
        }
    }

    MeshRestData::new(id, positions, uvs, indices)
}

/// Canonical rectangular quad mesh covering `[min_x, max_x] x [min_y, max_y]` (CCW, top-left UV).
pub fn rect_quad_mesh(
    id: MeshId,
    min_x: f32,
    max_x: f32,
    min_y: f32,
    max_y: f32,
) -> Result<MeshRestData, CoreError> {
    MeshRestData::new(
        id,
        vec![[min_x, min_y], [max_x, min_y], [max_x, max_y], [min_x, max_y]],
        vec![[0.0, 1.0], [1.0, 1.0], [1.0, 0.0], [0.0, 0.0]],
        vec![0, 1, 2, 0, 2, 3],
    )
}

/// Canonical 3x3 subdivided mesh covering [-1, 1] x [-1, 1]:
/// - 4x4 = 16 vertices ordered bottom-to-top (row 0..=3), left-to-right (col 0..=3)
/// - Canonical top-left UVs: u = col / 3, v = 1 - row / 3
/// - 9 cells x 2 CCW triangles = 18 triangles (54 indices), rest signed area = 4.0
pub fn grid_3x3_unit_mesh(id: MeshId) -> Result<MeshRestData, CoreError> {
    grid_3x3_rect_mesh(id, -1.0, 1.0, -1.0, 1.0)
}

/// Analytic keyform delta formula for the Slice 02 `Bend` parameter at knot `k` in [-1, 1]:
/// - `dx = k * 0.45 * y^2` (top & bottom rows bend smoothly horizontally into a C-curve)
/// - `dy = -|k| * 0.12 * x^2` (symmetric vertical compression at left/right edges)
pub fn bend_3x3_analytic_deltas(rest_positions: &[[f32; 2]], k: f32) -> Vec<[f32; 2]> {
    rest_positions
        .iter()
        .map(|[x, y]| [k * 0.45 * y * y, -k.abs() * 0.12 * x * x])
        .collect()
}

/// Fixture 7 (Slice 02): 3x3 deformable living mesh driven by a 1D `Bend` parameter [-1, 1]
/// with authored keyforms at -1.0 (Bend Left), 0.0 (Neutral), and +1.0 (Bend Right).
pub fn deformable_bend_3x3_fixture() -> Result<CoreDocument, CoreError> {
    let mut doc = CoreDocument::new();
    doc.add_texture(asymmetric_four_color_texture(TextureId(1))?)?;
    let mesh = grid_3x3_unit_mesh(MeshId(1))?;
    let rest_positions = mesh.positions.clone();
    doc.add_mesh(mesh)?;
    doc.add_node(SceneNode {
        id: NodeId(1),
        name: "Bendable 3x3 Living Mesh".to_string(),
        parent_id: None,
        mesh_id: MeshId(1),
        texture_id: TextureId(1),
        transform: Transform2D::default(),
        draw_order: 0,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;

    let bend_param = Parameter1D::new(
        ParamId(1),
        "Bend",
        NodeId(1),
        -1.0,
        1.0,
        0.0,
        InterpolateMode::Linear,
        vec![
            Keyform1D {
                key_value: -1.0,
                vertex_deltas: bend_3x3_analytic_deltas(&rest_positions, -1.0),
            },
            Keyform1D {
                key_value: 0.0,
                vertex_deltas: bend_3x3_analytic_deltas(&rest_positions, 0.0),
            },
            Keyform1D {
                key_value: 1.0,
                vertex_deltas: bend_3x3_analytic_deltas(&rest_positions, 1.0),
            },
        ],
    )?;
    doc.add_parameter(bend_param)?;
    Ok(doc)
}

// ---------------------------------------------------------------------------
// Slice 04 Synthetic Straight-Alpha Anti-Aliased Puppet Artwork Generators
// ---------------------------------------------------------------------------

fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn aa_cov(signed_dist: f32, feather: f32) -> f32 {
    1.0 - smoothstep(-feather, feather, signed_dist)
}

fn sd_rounded_box(px: f32, py: f32, bx: f32, by: f32, r: f32) -> f32 {
    let qx = px.abs() - bx + r;
    let qy = py.abs() - by + r;
    let out = (qx.max(0.0).hypot(qy.max(0.0))) + qx.max(qy).min(0.0) - r;
    out
}

fn sd_ellipse(px: f32, py: f32, rx: f32, ry: f32) -> f32 {
    let nx = px / rx;
    let ny = py / ry;
    ((nx * nx + ny * ny).sqrt() - 1.0) * rx.min(ry)
}

fn sd_capsule(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32, r: f32) -> f32 {
    let pax = px - ax;
    let pay = py - ay;
    let bax = bx - ax;
    let bay = by - ay;
    let denom = (bax * bax + bay * bay).max(1e-6);
    let h = ((pax * bax + pay * bay) / denom).clamp(0.0, 1.0);
    (pax - bax * h).hypot(pay - bay * h) - r
}

fn composite_straight(dst: &mut [f32; 4], src_rgb: [f32; 3], src_a: f32) {
    let a = src_a.clamp(0.0, 1.0);
    if a <= 1e-5 {
        return;
    }
    let out_a = a + dst[3] * (1.0 - a);
    if out_a <= 1e-5 {
        *dst = [0.0, 0.0, 0.0, 0.0];
        return;
    }
    for c in 0..3 {
        dst[c] = (src_rgb[c] * a + dst[c] * dst[3] * (1.0 - a)) / out_a;
    }
    dst[3] = out_a;
}

fn render_sdf_texture<F>(
    id: TextureId,
    width: u32,
    height: u32,
    paint: F,
) -> Result<TextureAsset, CoreError>
where
    F: Fn(f32, f32) -> [f32; 4],
{
    let mut rgba = Vec::with_capacity((width * height * 4) as usize);
    for py in 0..height {
        // Canonical top-left UV: v=0 top, v=1 bottom -> map to normalized [-1, 1] with +Y up
        let ny = 1.0 - 2.0 * ((py as f32 + 0.5) / height as f32);
        for px in 0..width {
            let nx = -1.0 + 2.0 * ((px as f32 + 0.5) / width as f32);
            let col = paint(nx, ny);
            let a = (col[3].clamp(0.0, 1.0) * 255.0).round() as u8;
            if a == 0 {
                rgba.extend_from_slice(&[0, 0, 0, 0]);
            } else {
                let r = (col[0].clamp(0.0, 1.0) * 255.0).round() as u8;
                let g = (col[1].clamp(0.0, 1.0) * 255.0).round() as u8;
                let b = (col[2].clamp(0.0, 1.0) * 255.0).round() as u8;
                rgba.extend_from_slice(&[r, g, b, a]);
            }
        }
    }
    TextureAsset::new(id, width, height, rgba)
}

fn puppet_torso_texture(id: TextureId) -> Result<TextureAsset, CoreError> {
    let ink = [0.09, 0.12, 0.21];
    let navy = [0.14, 0.19, 0.31];
    let navy_hi = [0.20, 0.27, 0.42];
    let coral = [1.0, 0.42, 0.47];
    let lagoon = [0.22, 0.85, 0.82];
    let sun = [1.0, 0.82, 0.40];

    render_sdf_texture(id, 128, 128, |x, y| {
        let mut p = [0.0f32; 4];
        let body_d = sd_rounded_box(x, y + 0.05, 0.56 - (y * 0.10), 0.78, 0.32);
        // Dark ink outer silhouette
        composite_straight(&mut p, ink, aa_cov(body_d - 0.055, 0.025));
        // Navy tunic interior with gentle vertical gradient
        let grad = ((y + 0.8) / 1.6).clamp(0.0, 1.0);
        let tunic = [
            navy[0] + (navy_hi[0] - navy[0]) * grad,
            navy[1] + (navy_hi[1] - navy[1]) * grad,
            navy[2] + (navy_hi[2] - navy[2]) * grad,
        ];
        composite_straight(&mut p, tunic, aa_cov(body_d, 0.025));

        // Living Coral collar / scarf across upper shoulders
        let scarf_d = sd_rounded_box(x, y - 0.48, 0.56, 0.20, 0.16);
        composite_straight(&mut p, ink, aa_cov(scarf_d - 0.04, 0.025));
        composite_straight(&mut p, coral, aa_cov(scarf_d, 0.025));

        // Lagoon scarf tail & sunlit diamond emblem on chest
        let diamond_d = (x.abs() + (y - 0.04).abs()) - 0.22;
        composite_straight(&mut p, ink, aa_cov(diamond_d - 0.035, 0.02));
        composite_straight(&mut p, lagoon, aa_cov(diamond_d, 0.02));
        let inner_d = (x.abs() + (y - 0.04).abs()) - 0.11;
        composite_straight(&mut p, sun, aa_cov(inner_d, 0.02));
        p
    })
}

fn puppet_arm_texture(id: TextureId, mirrored: bool) -> Result<TextureAsset, CoreError> {
    let ink = [0.09, 0.12, 0.21];
    let coral = [1.0, 0.42, 0.47];
    let cuff = [0.96, 0.94, 0.92];
    let skin = [1.0, 0.90, 0.84];

    render_sdf_texture(id, 96, 96, |raw_x, y| {
        let x = if mirrored { -raw_x } else { raw_x };
        let mut p = [0.0f32; 4];
        // Sleeve extending from shoulder (top-right in local left-arm space) to hand (bottom-left)
        let sleeve_d = sd_capsule(x, y, 0.34, 0.36, -0.34, -0.32, 0.26);
        composite_straight(&mut p, ink, aa_cov(sleeve_d - 0.055, 0.03));
        composite_straight(&mut p, coral, aa_cov(sleeve_d, 0.03));

        // Wrist cuff
        let cuff_d = sd_ellipse(x + 0.30, y + 0.28, 0.22, 0.20);
        composite_straight(&mut p, ink, aa_cov(cuff_d - 0.04, 0.025));
        composite_straight(&mut p, cuff, aa_cov(cuff_d, 0.025));

        // Hand mitt
        let hand_d = sd_ellipse(x + 0.44, y + 0.42, 0.21, 0.21);
        composite_straight(&mut p, ink, aa_cov(hand_d - 0.045, 0.025));
        composite_straight(&mut p, skin, aa_cov(hand_d, 0.025));
        p
    })
}

fn puppet_head_texture(id: TextureId) -> Result<TextureAsset, CoreError> {
    let ink = [0.09, 0.12, 0.21];
    let skin = [1.0, 0.92, 0.87];
    let skin_shade = [0.97, 0.84, 0.79];
    let blush = [1.0, 0.44, 0.50];

    render_sdf_texture(id, 160, 160, |x, y| {
        let mut p = [0.0f32; 4];
        // Ears
        let ear_l = sd_ellipse(x + 0.76, y - 0.02, 0.14, 0.18);
        let ear_r = sd_ellipse(x - 0.76, y - 0.02, 0.14, 0.18);
        let ears = ear_l.min(ear_r);
        composite_straight(&mut p, ink, aa_cov(ears - 0.045, 0.02));
        composite_straight(&mut p, skin_shade, aa_cov(ears, 0.02));

        // Soft chibi head contour
        let head_d = sd_ellipse(x, y - 0.02, 0.74, 0.70);
        composite_straight(&mut p, ink, aa_cov(head_d - 0.05, 0.02));
        let shade_t = smoothstep(-0.72, 0.20, y);
        let face_col = [
            skin_shade[0] + (skin[0] - skin_shade[0]) * shade_t,
            skin_shade[1] + (skin[1] - skin_shade[1]) * shade_t,
            skin_shade[2] + (skin[2] - skin_shade[2]) * shade_t,
        ];
        composite_straight(&mut p, face_col, aa_cov(head_d, 0.02));

        // Soft Living Coral rosy cheeks
        let blush_l = sd_ellipse(x + 0.40, y + 0.20, 0.16, 0.10);
        let blush_r = sd_ellipse(x - 0.40, y + 0.20, 0.16, 0.10);
        let blush_cov = aa_cov(blush_l.min(blush_r), 0.08) * 0.42;
        composite_straight(&mut p, blush, blush_cov);

        // Warm little smile arc
        let smile_r = ((x * x) + (y + 0.22) * (y + 0.22)).sqrt();
        let smile_d = (smile_r - 0.16).abs() - 0.022;
        if y < -0.24 && x.abs() < 0.17 {
            composite_straight(&mut p, ink, aa_cov(smile_d, 0.015));
        }
        p
    })
}

fn puppet_hair_crest_texture(id: TextureId) -> Result<TextureAsset, CoreError> {
    let ink = [0.09, 0.12, 0.21];
    let coral = [1.0, 0.42, 0.47];
    let coral_deep = [0.85, 0.26, 0.36];
    let lagoon = [0.22, 0.85, 0.82];
    let sun = [1.0, 0.84, 0.45];

    render_sdf_texture(id, 160, 128, |x, y| {
        let mut p = [0.0f32; 4];
        // Layered flowing coral bangs & crown
        let crown = sd_ellipse(x, y - 0.10, 0.78, 0.56);
        let tuft_c = sd_capsule(x, y, 0.0, 0.25, 0.16, 0.76, 0.16);
        let tuft_l = sd_capsule(x, y, -0.44, 0.08, -0.74, -0.46, 0.20);
        let tuft_r = sd_capsule(x, y, 0.44, 0.08, 0.74, -0.46, 0.20);
        let bang_l = sd_capsule(x, y, -0.22, 0.06, -0.34, -0.46, 0.15);
        let bang_m = sd_capsule(x, y, 0.0, 0.10, 0.04, -0.42, 0.16);
        let bang_r = sd_capsule(x, y, 0.24, 0.06, 0.36, -0.46, 0.15);

        let hair_d = crown
            .min(tuft_c)
            .min(tuft_l)
            .min(tuft_r)
            .min(bang_l)
            .min(bang_m)
            .min(bang_r);

        composite_straight(&mut p, ink, aa_cov(hair_d - 0.05, 0.025));

        let grad = smoothstep(-0.55, 0.55, y);
        let base_col = [
            coral_deep[0] + (coral[0] - coral_deep[0]) * grad,
            coral_deep[1] + (coral[1] - coral_deep[1]) * grad,
            coral_deep[2] + (coral[2] - coral_deep[2]) * grad,
        ];
        composite_straight(&mut p, base_col, aa_cov(hair_d, 0.025));

        // Soft sunlit highlight band across upper crown (clipped to hair)
        if hair_d < 0.0 {
            let hi_d = sd_ellipse(x + 0.06, y - 0.28, 0.42, 0.12);
            composite_straight(&mut p, sun, aa_cov(hi_d, 0.06) * 0.45);
        }

        // Lagoon hairpin ribbon on the right side
        let pin_d = sd_rounded_box(x - 0.42, y - 0.06, 0.16, 0.075, 0.05);
        composite_straight(&mut p, ink, aa_cov(pin_d - 0.03, 0.02));
        composite_straight(&mut p, lagoon, aa_cov(pin_d, 0.02));
        p
    })
}

fn puppet_eyes_texture(id: TextureId) -> Result<TextureAsset, CoreError> {
    let ink = [0.08, 0.11, 0.20];
    let white = [0.99, 0.99, 1.0];
    let iris_top = [0.11, 0.46, 0.52];
    let iris_bot = [0.22, 0.85, 0.82];
    let sun = [1.0, 0.86, 0.48];

    render_sdf_texture(id, 128, 64, |x, y| {
        let mut p = [0.0f32; 4];
        for side in [-1.0f32, 1.0f32] {
            let ex = x - side * 0.46;
            let ey = y;
            let eye_d = sd_ellipse(ex, ey, 0.28, 0.56);
            // Crisp upper lash frame
            let lash_d = sd_ellipse(ex, ey - 0.08, 0.32, 0.58);
            composite_straight(&mut p, ink, aa_cov(lash_d, 0.04));
            // Sclera
            composite_straight(&mut p, white, aa_cov(eye_d, 0.035));

            // Lagoon gradient iris
            let iris_d = sd_ellipse(ex, ey - 0.02, 0.19, 0.42);
            let t = smoothstep(-0.42, 0.36, ey);
            let iris_col = [
                iris_bot[0] + (iris_top[0] - iris_bot[0]) * t,
                iris_bot[1] + (iris_top[1] - iris_bot[1]) * t,
                iris_bot[2] + (iris_top[2] - iris_bot[2]) * t,
            ];
            composite_straight(&mut p, iris_col, aa_cov(iris_d, 0.03));

            // Deep pupil
            let pupil_d = sd_ellipse(ex, ey - 0.02, 0.095, 0.21);
            composite_straight(&mut p, ink, aa_cov(pupil_d, 0.03));

            // Primary specular highlight & sunlit lower sparkle
            let spec1 = sd_ellipse(ex + 0.08, ey - 0.20, 0.065, 0.13);
            composite_straight(&mut p, white, aa_cov(spec1, 0.025));
            let spec2 = sd_ellipse(ex - 0.07, ey + 0.18, 0.045, 0.09);
            composite_straight(&mut p, sun, aa_cov(spec2, 0.025));
        }
        p
    })
}

/// Fixture 8 (Slice 04): 6-part Living Coral Mascot Puppet proving:
/// - True multi-level parent-child hierarchy (`Torso -> Head -> Hair Crest / Eyes`, `Torso -> Arms`)
/// - Deterministic back-to-front draw ordering across 6 separate straight-alpha textures
/// - 3 bound 1D parameters (`Hair Sway [-1,1]`, `Blink [0,1]`, `Breathing [0,1]`)
/// - Stable IDs across native `.hayat` save/load round-trips
pub fn coral_puppet_fixture() -> Result<CoreDocument, CoreError> {
    let mut doc = CoreDocument::new();
    doc.set_project_id("hayat-coral-puppet");

    // 6 distinct synthetic straight-alpha textures
    doc.add_texture(puppet_torso_texture(TextureId(1))?)?;
    doc.add_texture(puppet_arm_texture(TextureId(2), false)?)?;
    doc.add_texture(puppet_arm_texture(TextureId(3), true)?)?;
    doc.add_texture(puppet_head_texture(TextureId(4))?)?;
    doc.add_texture(puppet_hair_crest_texture(TextureId(5))?)?;
    doc.add_texture(puppet_eyes_texture(TextureId(6))?)?;

    // 6 stable authored rest meshes (pivots positioned at natural joints: neck & shoulders)
    let torso_mesh = grid_3x3_rect_mesh(MeshId(1), -0.56, 0.56, -0.62, 0.42)?;
    let torso_rest = torso_mesh.positions.clone();
    doc.add_mesh(torso_mesh)?;

    doc.add_mesh(rect_quad_mesh(MeshId(2), -0.46, 0.16, -0.46, 0.16)?)?;
    doc.add_mesh(rect_quad_mesh(MeshId(3), -0.16, 0.46, -0.46, 0.16)?)?;
    let head_mesh = grid_3x3_rect_mesh(MeshId(4), -0.58, 0.58, -0.14, 0.94)?;
    let head_rest = head_mesh.positions.clone();
    doc.add_mesh(head_mesh)?;

    let hair_mesh = grid_3x3_rect_mesh(MeshId(5), -0.74, 0.74, -0.26, 0.54)?;
    let hair_rest = hair_mesh.positions.clone();
    doc.add_mesh(hair_mesh)?;

    let eyes_mesh = grid_3x3_rect_mesh(MeshId(6), -0.40, 0.40, -0.15, 0.15)?;
    let eyes_rest = eyes_mesh.positions.clone();
    doc.add_mesh(eyes_mesh)?;

    // Multi-level scene graph:
    // Torso (1, root)
    //  ├── Left Arm (2, Z:6)
    //  ├── Right Arm (3, Z:14)
    //  └── Head (4, Z:20)
    //       ├── Eyes (6, Z:25)
    //       └── Hair Crest (5, Z:30)
    doc.add_node(SceneNode {
        id: NodeId(1),
        name: "Torso".to_string(),
        parent_id: None,
        mesh_id: MeshId(1),
        texture_id: TextureId(1),
        transform: Transform2D::new([0.0, -0.34], 0.0, [1.0, 1.0]),
        draw_order: 10,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;

    doc.add_node(SceneNode {
        id: NodeId(2),
        name: "Left Arm".to_string(),
        parent_id: Some(NodeId(1)),
        mesh_id: MeshId(2),
        texture_id: TextureId(2),
        transform: Transform2D::new([-0.35, 0.14], 0.0, [1.0, 1.0]),
        draw_order: 6,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;

    doc.add_node(SceneNode {
        id: NodeId(3),
        name: "Right Arm".to_string(),
        parent_id: Some(NodeId(1)),
        mesh_id: MeshId(3),
        texture_id: TextureId(3),
        transform: Transform2D::new([0.35, 0.14], 0.24, [1.0, 1.0]),
        draw_order: 14,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;

    doc.add_node(SceneNode {
        id: NodeId(4),
        name: "Head".to_string(),
        parent_id: Some(NodeId(1)),
        mesh_id: MeshId(4),
        texture_id: TextureId(4),
        transform: Transform2D::new([0.0, 0.34], 0.0, [1.0, 1.0]),
        draw_order: 20,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;

    doc.add_node(SceneNode {
        id: NodeId(5),
        name: "Hair Crest".to_string(),
        parent_id: Some(NodeId(4)),
        mesh_id: MeshId(5),
        texture_id: TextureId(5),
        transform: Transform2D::new([0.0, 0.62], 0.0, [1.0, 1.0]),
        draw_order: 30,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;

    doc.add_node(SceneNode {
        id: NodeId(6),
        name: "Eyes".to_string(),
        parent_id: Some(NodeId(4)),
        mesh_id: MeshId(6),
        texture_id: TextureId(6),
        transform: Transform2D::new([0.0, 0.38], 0.0, [1.0, 1.0]),
        draw_order: 25,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::Mask,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: vec![NodeId(4)],
    })?;

    // Parameter 1: Hair Sway [-1, 1] on Hair Crest (NodeId 5)
    let hair_deltas = |k: f32| -> Vec<[f32; 2]> {
        hair_rest
            .iter()
            .map(|[x, y]| {
                let weight = ((y + 0.26) / 0.80).clamp(0.0, 1.0);
                [k * 0.26 * weight * weight, -k.abs() * 0.05 * x * x]
            })
            .collect()
    };
    doc.add_parameter(Parameter1D::new(
        ParamId(1),
        "Hair Sway",
        NodeId(5),
        -1.0,
        1.0,
        0.0,
        InterpolateMode::Linear,
        vec![
            Keyform1D {
                key_value: -1.0,
                vertex_deltas: hair_deltas(-1.0),
            },
            Keyform1D {
                key_value: 0.0,
                vertex_deltas: hair_deltas(0.0),
            },
            Keyform1D {
                key_value: 1.0,
                vertex_deltas: hair_deltas(1.0),
            },
        ],
    )?)?;

    // Parameter 2: Blink [0, 1] on Eyes (NodeId 6) — non-[-1,1] custom range!
    let blink_open = vec![[0.0, 0.0]; eyes_rest.len()];
    let blink_closed: Vec<[f32; 2]> = eyes_rest
        .iter()
        .map(|[_x, y]| [0.0, -y * 0.88])
        .collect();
    doc.add_parameter(Parameter1D::new(
        ParamId(2),
        "Blink",
        NodeId(6),
        0.0,
        1.0,
        0.0,
        InterpolateMode::Linear,
        vec![
            Keyform1D {
                key_value: 0.0,
                vertex_deltas: blink_open,
            },
            Keyform1D {
                key_value: 1.0,
                vertex_deltas: blink_closed,
            },
        ],
    )?)?;

    // Parameter 3: Breathing [0, 1] on Torso (NodeId 1)
    let breathe_rest = vec![[0.0, 0.0]; torso_rest.len()];
    let breathe_inhale: Vec<[f32; 2]> = torso_rest
        .iter()
        .map(|[x, y]| {
            let lift = ((y + 0.62) / 1.04).clamp(0.0, 1.0);
            [x * 0.07 * lift, 0.055 * lift]
        })
        .collect();
    doc.add_parameter(Parameter1D::new(
        ParamId(3),
        "Breathing",
        NodeId(1),
        0.0,
        1.0,
        0.0,
        InterpolateMode::Linear,
        vec![
            Keyform1D {
                key_value: 0.0,
                vertex_deltas: breathe_rest,
            },
            Keyform1D {
                key_value: 1.0,
                vertex_deltas: breathe_inhale,
            },
        ],
    )?)?;

    // Parameter 4 (Slice 14): Mouth Open [0, 1] on Head (NodeId 4) for real-time audio lip-sync.
    // Exact zero at rest (0.0); smoothly opens the lower-center mouth/jaw contour at 1.0 without
    // disturbing the upper eye region.
    let mouth_closed = vec![[0.0, 0.0]; head_rest.len()];
    let mouth_open: Vec<[f32; 2]> = head_rest
        .iter()
        .map(|[x, y]| {
            let nx = (*x / 0.58).abs();
            let center_focus = (1.0 - nx * 1.15).clamp(0.0, 1.0);
            let lower_jaw = ((0.38 - *y) / 0.52).clamp(0.0, 1.0);
            let w = center_focus * lower_jaw;
            let dx = x.signum() * 0.036 * w * (1.0 - lower_jaw * 0.4);
            let dy = -0.125 * w;
            [dx, dy]
        })
        .collect();
    doc.add_parameter(Parameter1D::new(
        ParamId(4),
        "Mouth Open",
        NodeId(4),
        0.0,
        1.0,
        0.0,
        InterpolateMode::Linear,
        vec![
            Keyform1D {
                key_value: 0.0,
                vertex_deltas: mouth_closed,
            },
            Keyform1D {
                key_value: 1.0,
                vertex_deltas: mouth_open,
            },
        ],
    )?)?;

    // Parameter 2D (Slice 06): Head Angle XY [-1, 1] x [-1, 1] 3x3 bilinear rigging pad.
    // Follows Live2D/Inochi2D 2.5D spherical head-turn principles:
    // - Head mesh warps its front facial plane (smile + cheeks) WITH gaze while outer ears/contour
    //   counter-parallax subtly, preserving head volume and preventing eye-to-mouth collisions.
    // - Eyes shift in lockstep with the facial plane + perspective foreshortening across the curve.
    // - Hair Crest adds organic depth separation and sweeping tip warp.
    let knots = vec![-1.0f32, 0.0, 1.0];
    let mut head_grid = Vec::with_capacity(9);
    let mut head_mesh_grid = Vec::with_capacity(9);
    let mut eyes_grid = Vec::with_capacity(9);
    let mut eyes_mesh_grid = Vec::with_capacity(9);
    let mut hair_xform_grid = Vec::with_capacity(9);
    let mut hair_mesh_grid = Vec::with_capacity(9);

    for &ky in &knots {
        for &kx in &knots {
            // Head (Node 4): subtle 2.5D neck pivot turn, gentle Z-tilt, slight volume foreshortening
            head_grid.push(TransformDelta2D::new(
                [kx * 0.055, ky * 0.035],
                -kx * 0.12,
                [-kx.abs() * 0.03, -ky.abs() * 0.02],
            ));
            // Head 2.5D spherical facial-plane warp: interior face (smile & cheeks) shifts with
            // gaze while outer ears/head rim stay grounded with subtle counter-parallax.
            let head_warp: Vec<[f32; 2]> = head_rest
                .iter()
                .map(|[x, y]| {
                    let nx = *x / 0.58;
                    let ny = (*y - 0.40) / 0.54;
                    let r2 = nx * nx + ny * ny;
                    let front = (-1.6 * r2).exp();
                    [
                        kx * 0.088 * front - kx * 0.014 * (1.0 - front),
                        ky * 0.062 * front - ky * 0.010 * (1.0 - front),
                    ]
                })
                .collect();
            head_mesh_grid.push(head_warp);

            // Eyes (Node 6): calibrated to travel cohesively with the warped facial plane above
            // the smile (never dropping onto the mouth at extreme angles), with 2.5D foreshortening
            eyes_grid.push(TransformDelta2D::new(
                [kx * 0.066, ky * 0.038],
                0.0,
                [-kx.abs() * 0.09, -ky.abs() * 0.06],
            ));
            // Eyes perspective mesh warp: slight far-side eye compression and latitude curve
            let eyes_warp: Vec<[f32; 2]> = eyes_rest
                .iter()
                .map(|[x, y]| {
                    let ex = *x / 0.40;
                    let _ey = *y / 0.15;
                    [
                        kx * 0.012 * (1.0 - ex * ex) - kx.abs() * 0.016 * ex,
                        ky * 0.012 * (0.45 - ex * ex) + kx * 0.010 * ex * ky,
                    ]
                })
                .collect();
            eyes_mesh_grid.push(eyes_warp);

            // Hair Crest (Node 5): foreground crown parallax + gentle secondary tilt
            hair_xform_grid.push(TransformDelta2D::new(
                [kx * 0.038, ky * 0.028],
                -kx * 0.05,
                [0.0, 0.0],
            ));
            // Hair Crest bilinear mesh warp so bangs & crown tips sweep organically with head turn
            let hair_warp: Vec<[f32; 2]> = hair_rest
                .iter()
                .map(|[x, y]| {
                    let tip_weight = ((y + 0.26) / 0.80).clamp(0.0, 1.0);
                    [
                        kx * 0.10 * tip_weight + ky * 0.025 * x,
                        ky * 0.055 * tip_weight - kx.abs() * 0.02 * x * x,
                    ]
                })
                .collect();
            hair_mesh_grid.push(hair_warp);
        }
    }

    doc.add_parameter_2d(Parameter2D {
        id: Param2DId(1),
        name: "Head Angle XY".to_string(),
        x_name: "Angle X".to_string(),
        y_name: "Angle Y".to_string(),
        min_x: -1.0,
        max_x: 1.0,
        min_y: -1.0,
        max_y: 1.0,
        default_x: 0.0,
        default_y: 0.0,
        x_knots: knots.clone(),
        y_knots: knots,
        transform_bindings: vec![
            NodeTransformBinding2D {
                node_id: NodeId(4),
                grid: head_grid,
            },
            NodeTransformBinding2D {
                node_id: NodeId(6),
                grid: eyes_grid,
            },
            NodeTransformBinding2D {
                node_id: NodeId(5),
                grid: hair_xform_grid,
            },
        ],
        mesh_bindings: vec![
            MeshDeformBinding2D {
                node_id: NodeId(4),
                grid: head_mesh_grid,
            },
            MeshDeformBinding2D {
                node_id: NodeId(6),
                grid: eyes_mesh_grid,
            },
            MeshDeformBinding2D {
                node_id: NodeId(5),
                grid: hair_mesh_grid,
            },
        ],
    })?;

    // Spring Physics Rig (Slice 07): Hair Inertia Spring driven by Head Angle X -> Hair Sway
    doc.add_physics_rig(crate::physics::SpringPhysicsRig {
        id: crate::ids::PhysicsRigId(1),
        name: "Hair Inertia Spring".to_string(),
        driver: crate::physics::PhysicsDriverSource::Param2DX {
            param_id: Param2DId(1),
        },
        target_param_id: ParamId(1),
        stiffness: 46.0,
        damping: 5.8,
        input_gain: 0.28,
        velocity_gain: 0.36,
        max_output: 1.0,
        enabled: true,
    })?;

    // Animation Clip 1 (Slice 07): Idle Look & Blink (4.0s @ 30fps, looping)
    doc.add_animation_clip(crate::timeline::AnimationClip {
        id: crate::ids::ClipId(1),
        name: "Idle Look & Blink".to_string(),
        duration: 4.0,
        fps: 30.0,
        looping: true,
        tracks: vec![
            crate::timeline::TimelineTrack {
                id: "head_x".to_string(),
                label: "Head Angle X".to_string(),
                target: crate::timeline::TimelineTarget::Param2DX {
                    param_id: Param2DId(1),
                },
                keyframes: vec![
                    crate::timeline::TimelineKeyframe::new(
                        0.0,
                        0.0,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        1.0,
                        0.72,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        2.2,
                        -0.68,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        3.3,
                        0.24,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        4.0,
                        0.0,
                        crate::timeline::TimelineEasing::Linear,
                    ),
                ],
            },
            crate::timeline::TimelineTrack {
                id: "head_y".to_string(),
                label: "Head Angle Y".to_string(),
                target: crate::timeline::TimelineTarget::Param2DY {
                    param_id: Param2DId(1),
                },
                keyframes: vec![
                    crate::timeline::TimelineKeyframe::new(
                        0.0,
                        0.0,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        1.2,
                        0.35,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        2.6,
                        -0.28,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        4.0,
                        0.0,
                        crate::timeline::TimelineEasing::Linear,
                    ),
                ],
            },
            crate::timeline::TimelineTrack {
                id: "blink".to_string(),
                label: "Blink".to_string(),
                target: crate::timeline::TimelineTarget::Param1D {
                    param_id: ParamId(2),
                },
                keyframes: vec![
                    crate::timeline::TimelineKeyframe::new(
                        0.0,
                        0.0,
                        crate::timeline::TimelineEasing::Linear,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        1.45,
                        0.0,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        1.60,
                        1.0,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        1.78,
                        0.0,
                        crate::timeline::TimelineEasing::Linear,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        4.0,
                        0.0,
                        crate::timeline::TimelineEasing::Linear,
                    ),
                ],
            },
            crate::timeline::TimelineTrack {
                id: "breathing".to_string(),
                label: "Breathing".to_string(),
                target: crate::timeline::TimelineTarget::Param1D {
                    param_id: ParamId(3),
                },
                keyframes: vec![
                    crate::timeline::TimelineKeyframe::new(
                        0.0,
                        0.12,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        1.0,
                        0.86,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        2.0,
                        0.12,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        3.0,
                        0.86,
                        crate::timeline::TimelineEasing::EaseInOut,
                    ),
                    crate::timeline::TimelineKeyframe::new(
                        4.0,
                        0.12,
                        crate::timeline::TimelineEasing::Linear,
                    ),
                ],
            },
        ],
    })?;

    // Animation Clip 2 (Slice 15): Cheerful Wave & Nod (2.8s @ 30fps, looping, CubicBezier bounce curves)
    doc.add_animation_clip(crate::timeline::AnimationClip {
        id: crate::ids::ClipId(2),
        name: "Cheerful Wave & Nod".to_string(),
        duration: 2.8,
        fps: 30.0,
        looping: true,
        tracks: vec![
            crate::timeline::TimelineTrack {
                id: "head_x".to_string(),
                label: "Head Angle X".to_string(),
                target: crate::timeline::TimelineTarget::Param2DX {
                    param_id: Param2DId(1),
                },
                keyframes: vec![
                    crate::timeline::TimelineKeyframe::cubic_bezier(0.0, 0.0, [0.34, 1.45], [0.64, 1.0]),
                    crate::timeline::TimelineKeyframe::cubic_bezier(0.7, 0.62, [0.36, 0.0], [0.66, 1.25]),
                    crate::timeline::TimelineKeyframe::cubic_bezier(1.4, -0.56, [0.34, 1.45], [0.64, 1.0]),
                    crate::timeline::TimelineKeyframe::cubic_bezier(2.1, 0.42, [0.42, 0.0], [0.58, 1.0]),
                    crate::timeline::TimelineKeyframe::new(2.8, 0.0, crate::timeline::TimelineEasing::Linear),
                ],
            },
            crate::timeline::TimelineTrack {
                id: "head_y".to_string(),
                label: "Head Angle Y".to_string(),
                target: crate::timeline::TimelineTarget::Param2DY {
                    param_id: Param2DId(1),
                },
                keyframes: vec![
                    crate::timeline::TimelineKeyframe::cubic_bezier(0.0, 0.12, [0.22, 1.35], [0.36, 1.0]),
                    crate::timeline::TimelineKeyframe::cubic_bezier(0.55, 0.68, [0.45, 0.0], [0.55, 1.0]),
                    crate::timeline::TimelineKeyframe::cubic_bezier(1.15, -0.22, [0.22, 1.35], [0.36, 1.0]),
                    crate::timeline::TimelineKeyframe::cubic_bezier(1.85, 0.54, [0.42, 0.0], [0.58, 1.0]),
                    crate::timeline::TimelineKeyframe::new(2.8, 0.12, crate::timeline::TimelineEasing::Linear),
                ],
            },
            crate::timeline::TimelineTrack {
                id: "mouth_open".to_string(),
                label: "Mouth Open".to_string(),
                target: crate::timeline::TimelineTarget::Param1D {
                    param_id: ParamId(4),
                },
                keyframes: vec![
                    crate::timeline::TimelineKeyframe::cubic_bezier(0.0, 0.08, [0.2, 1.0], [0.4, 1.0]),
                    crate::timeline::TimelineKeyframe::cubic_bezier(0.6, 0.78, [0.42, 0.0], [0.58, 1.0]),
                    crate::timeline::TimelineKeyframe::cubic_bezier(1.25, 0.18, [0.2, 1.0], [0.4, 1.0]),
                    crate::timeline::TimelineKeyframe::cubic_bezier(1.9, 0.64, [0.42, 0.0], [0.58, 1.0]),
                    crate::timeline::TimelineKeyframe::new(2.8, 0.08, crate::timeline::TimelineEasing::Linear),
                ],
            },
            crate::timeline::TimelineTrack {
                id: "breathing".to_string(),
                label: "Breathing".to_string(),
                target: crate::timeline::TimelineTarget::Param1D {
                    param_id: ParamId(3),
                },
                keyframes: vec![
                    crate::timeline::TimelineKeyframe::new(0.0, 0.35, crate::timeline::TimelineEasing::EaseInOut),
                    crate::timeline::TimelineKeyframe::new(1.4, 0.92, crate::timeline::TimelineEasing::EaseInOut),
                    crate::timeline::TimelineKeyframe::new(2.8, 0.35, crate::timeline::TimelineEasing::Linear),
                ],
            },
        ],
    })?;

    // Animation Clip 3 (Slice 15): Quick Double-Take (2.2s @ 30fps, looping, Step holds + snappy CubicBezier)
    doc.add_animation_clip(crate::timeline::AnimationClip {
        id: crate::ids::ClipId(3),
        name: "Quick Double-Take".to_string(),
        duration: 2.2,
        fps: 30.0,
        looping: true,
        tracks: vec![
            crate::timeline::TimelineTrack {
                id: "head_x".to_string(),
                label: "Head Angle X".to_string(),
                target: crate::timeline::TimelineTarget::Param2DX {
                    param_id: Param2DId(1),
                },
                keyframes: vec![
                    crate::timeline::TimelineKeyframe::new(0.0, 0.0, crate::timeline::TimelineEasing::Step),
                    crate::timeline::TimelineKeyframe::cubic_bezier(0.35, -0.82, [0.16, 1.28], [0.3, 1.0]),
                    crate::timeline::TimelineKeyframe::new(0.95, -0.78, crate::timeline::TimelineEasing::Step),
                    crate::timeline::TimelineKeyframe::cubic_bezier(1.25, 0.85, [0.16, 1.28], [0.3, 1.0]),
                    crate::timeline::TimelineKeyframe::new(2.2, 0.0, crate::timeline::TimelineEasing::Linear),
                ],
            },
            crate::timeline::TimelineTrack {
                id: "blink".to_string(),
                label: "Blink".to_string(),
                target: crate::timeline::TimelineTarget::Param1D {
                    param_id: ParamId(2),
                },
                keyframes: vec![
                    crate::timeline::TimelineKeyframe::new(0.0, 0.0, crate::timeline::TimelineEasing::Step),
                    crate::timeline::TimelineKeyframe::new(0.85, 1.0, crate::timeline::TimelineEasing::Step),
                    crate::timeline::TimelineKeyframe::new(0.98, 0.0, crate::timeline::TimelineEasing::Step),
                    crate::timeline::TimelineKeyframe::new(1.12, 1.0, crate::timeline::TimelineEasing::Step),
                    crate::timeline::TimelineKeyframe::new(1.24, 0.0, crate::timeline::TimelineEasing::Linear),
                    crate::timeline::TimelineKeyframe::new(2.2, 0.0, crate::timeline::TimelineEasing::Linear),
                ],
            },
            crate::timeline::TimelineTrack {
                id: "mouth_open".to_string(),
                label: "Mouth Open".to_string(),
                target: crate::timeline::TimelineTarget::Param1D {
                    param_id: ParamId(4),
                },
                keyframes: vec![
                    crate::timeline::TimelineKeyframe::new(0.0, 0.0, crate::timeline::TimelineEasing::Step),
                    crate::timeline::TimelineKeyframe::cubic_bezier(0.38, 0.72, [0.18, 1.0], [0.35, 1.0]),
                    crate::timeline::TimelineKeyframe::cubic_bezier(1.25, 0.88, [0.42, 0.0], [0.58, 1.0]),
                    crate::timeline::TimelineKeyframe::new(2.2, 0.0, crate::timeline::TimelineEasing::Linear),
                ],
            },
        ],
    })?;

    // Hierarchical Warp Deformer Cage (Slice 10 & 11): 3x3 cage parented to Torso wrapping Head, Hair Crest, and Eyes,
    // driven parametrically by Head Angle XY (2D) and Breathing (1D) with exact zero identity at neutral rest pose.
    doc.create_warp_deformer(
        "Head & Hair Warp Cage".to_string(),
        Some(NodeId(1)),
        vec![NodeId(4), NodeId(5), NodeId(6)],
        3,
        3,
        None,
    )?;
    doc.bind_warp_deformer_parameter(
        crate::ids::WarpDeformerId(1),
        crate::warp::WarpBindingTarget::Param2D {
            param_id: Param2DId(1),
        },
    )?;
    doc.bind_warp_deformer_parameter(
        crate::ids::WarpDeformerId(1),
        crate::warp::WarpBindingTarget::Param1D {
            param_id: ParamId(3),
        },
    )?;
    if let Some(cage) = doc.warp_deformer_mut(crate::ids::WarpDeformerId(1)) {
        // Populate 3x3 Head Angle XY cage perspective lattice (exact zero at (0, 0))
        if let Some(b2) = cage
            .param_2d_bindings
            .iter_mut()
            .find(|b| b.param_id == Param2DId(1))
        {
            let axis = [-1.0f32, 0.0, 1.0];
            for (iy, &ky) in axis.iter().enumerate() {
                for (ix, &kx) in axis.iter().enumerate() {
                    let cell = &mut b2.grid[iy * 3 + ix];
                    for r in 0..3usize {
                        let v = (r as f32) / 2.0; // 0.0 bottom, 0.5 mid, 1.0 top
                        for c in 0..3usize {
                            let u = (c as f32) - 1.0; // -1, 0, +1
                            let dx = kx * 0.042 * v + ky * 0.012 * u * (v - 0.5);
                            let dy = ky * 0.032 * v - kx * 0.018 * u * (0.35 + 0.65 * v);
                            cell[r * 3 + c] = [dx, dy];
                        }
                    }
                }
            }
        }
        // Populate Breathing 1D cage keyforms (0.0 = neutral zero, 1.0 = subtle crown lift & breath flare)
        if let Some(b1) = cage
            .param_1d_bindings
            .iter_mut()
            .find(|b| b.param_id == ParamId(3))
        {
            for kf in &mut b1.keyforms {
                let s = kf.key_value.clamp(0.0, 1.0);
                for r in 0..3usize {
                    let v = (r as f32) / 2.0;
                    for c in 0..3usize {
                        let u = (c as f32) - 1.0;
                        let flare = if r == 1 { 0.016 } else { 0.008 };
                        kf.handle_offsets[r * 3 + c] = [u * flare * s, 0.026 * v * s];
                    }
                }
            }
        }
    }

    // Named Expressions / Blend Shapes (Slice 13): smooth fade-in/out expressive poses
    // combining 2D Head Angle XY, 1D Blink / Breathing / Hair Sway (all weight 0.0 at rest).
    use crate::expression::{
        Expression, ExpressionBlendMode, ExpressionParam1DEntry, ExpressionParam2DEntry,
    };
    use crate::ids::ExpressionId;

    doc.add_expression(Expression {
        id: ExpressionId(1),
        name: "Happy".to_string(),
        fade_in_sec: 0.25,
        fade_out_sec: 0.25,
        param_1d_entries: vec![
            ExpressionParam1DEntry {
                param_id: ParamId(2), // Blink: warm smiling squint
                value: 0.42,
                blend_mode: ExpressionBlendMode::Add,
            },
            ExpressionParam1DEntry {
                param_id: ParamId(3), // Breathing: upbeat chest/crown lift
                value: 0.65,
                blend_mode: ExpressionBlendMode::Add,
            },
            ExpressionParam1DEntry {
                param_id: ParamId(1), // Hair Sway: cheerful bounce
                value: 0.24,
                blend_mode: ExpressionBlendMode::Add,
            },
        ],
        param_2d_entries: vec![ExpressionParam2DEntry {
            param_id: Param2DId(1),
            x: 0.24,
            y: 0.36,
            blend_mode: ExpressionBlendMode::Add,
        }],
        node_opacity_entries: Vec::new(),
    })?;

    doc.add_expression(Expression {
        id: ExpressionId(2),
        name: "Surprised".to_string(),
        fade_in_sec: 0.14,
        fade_out_sec: 0.25,
        param_1d_entries: vec![
            ExpressionParam1DEntry {
                param_id: ParamId(2), // Wide-open eyes
                value: 0.0,
                blend_mode: ExpressionBlendMode::Override,
            },
            ExpressionParam1DEntry {
                param_id: ParamId(3), // Sharp inhale lift
                value: 0.95,
                blend_mode: ExpressionBlendMode::Override,
            },
            ExpressionParam1DEntry {
                param_id: ParamId(1), // Startled crest flare
                value: -0.35,
                blend_mode: ExpressionBlendMode::Add,
            },
        ],
        param_2d_entries: vec![ExpressionParam2DEntry {
            param_id: Param2DId(1),
            x: -0.18,
            y: 0.58,
            blend_mode: ExpressionBlendMode::Add,
        }],
        node_opacity_entries: Vec::new(),
    })?;

    doc.add_expression(Expression {
        id: ExpressionId(3),
        name: "Shy".to_string(),
        fade_in_sec: 0.30,
        fade_out_sec: 0.30,
        param_1d_entries: vec![
            ExpressionParam1DEntry {
                param_id: ParamId(2), // Bashful half-lids
                value: 0.34,
                blend_mode: ExpressionBlendMode::Add,
            },
            ExpressionParam1DEntry {
                param_id: ParamId(3),
                value: 0.20,
                blend_mode: ExpressionBlendMode::Add,
            },
        ],
        param_2d_entries: vec![ExpressionParam2DEntry {
            param_id: Param2DId(1),
            x: -0.64,
            y: -0.44,
            blend_mode: ExpressionBlendMode::Add,
        }],
        node_opacity_entries: Vec::new(),
    })?;

    doc.add_expression(Expression {
        id: ExpressionId(4),
        name: "Sleepy".to_string(),
        fade_in_sec: 0.40,
        fade_out_sec: 0.35,
        param_1d_entries: vec![
            ExpressionParam1DEntry {
                param_id: ParamId(2), // Heavy eyelids
                value: 0.88,
                blend_mode: ExpressionBlendMode::Override,
            },
            ExpressionParam1DEntry {
                param_id: ParamId(3), // Deep slow breath
                value: 0.52,
                blend_mode: ExpressionBlendMode::Add,
            },
        ],
        param_2d_entries: vec![ExpressionParam2DEntry {
            param_id: Param2DId(1),
            x: 0.32,
            y: -0.58,
            blend_mode: ExpressionBlendMode::Add,
        }],
        node_opacity_entries: Vec::new(),
    })?;

    // Live Tracking & Audio Lip-Sync Bindings (Slice 14): inactive until live tracking frames arrive,
    // preserving exact neutral rest pose on load.
    use crate::ids::TrackingBindingId;
    use crate::tracking::{TrackingBinding, TrackingChannel, TrackingTarget};

    doc.add_tracking_binding(TrackingBinding {
        id: TrackingBindingId(1),
        name: "Lip-Sync Mouth Open".to_string(),
        enabled: true,
        channel: TrackingChannel::AudioVolume,
        target: TrackingTarget::Param1D {
            param_id: ParamId(4),
        },
        input_min: 0.04,
        input_max: 0.65,
        output_min: 0.0,
        output_max: 1.0,
        attack_sec: 0.03,
        release_sec: 0.11,
        curve: 0.85,
        blend_mode: ExpressionBlendMode::Add,
    })?;

    doc.add_tracking_binding(TrackingBinding {
        id: TrackingBindingId(2),
        name: "Voice Breath Lift".to_string(),
        enabled: true,
        channel: TrackingChannel::AudioVolume,
        target: TrackingTarget::Param1D {
            param_id: ParamId(3),
        },
        input_min: 0.08,
        input_max: 0.75,
        output_min: 0.0,
        output_max: 0.28,
        attack_sec: 0.08,
        release_sec: 0.24,
        curve: 1.0,
        blend_mode: ExpressionBlendMode::Add,
    })?;

    doc.add_tracking_binding(TrackingBinding {
        id: TrackingBindingId(3),
        name: "Live Head Yaw".to_string(),
        enabled: true,
        channel: TrackingChannel::HeadYaw,
        target: TrackingTarget::Param2DX {
            param_id: Param2DId(1),
        },
        input_min: -1.0,
        input_max: 1.0,
        output_min: -1.0,
        output_max: 1.0,
        attack_sec: 0.06,
        release_sec: 0.09,
        curve: 1.0,
        blend_mode: ExpressionBlendMode::Add,
    })?;

    doc.add_tracking_binding(TrackingBinding {
        id: TrackingBindingId(4),
        name: "Live Head Pitch".to_string(),
        enabled: true,
        channel: TrackingChannel::HeadPitch,
        target: TrackingTarget::Param2DY {
            param_id: Param2DId(1),
        },
        input_min: -1.0,
        input_max: 1.0,
        output_min: -1.0,
        output_max: 1.0,
        attack_sec: 0.06,
        release_sec: 0.09,
        curve: 1.0,
        blend_mode: ExpressionBlendMode::Add,
    })?;

    doc.add_tracking_binding(TrackingBinding {
        id: TrackingBindingId(5),
        name: "Live Eye Blink".to_string(),
        enabled: true,
        channel: TrackingChannel::EyeBlinkAverage,
        target: TrackingTarget::Param1D {
            param_id: ParamId(2),
        },
        input_min: 0.05,
        input_max: 0.95,
        output_min: 0.0,
        output_max: 1.0,
        attack_sec: 0.025,
        release_sec: 0.07,
        curve: 1.0,
        blend_mode: ExpressionBlendMode::Add,
    })?;

    Ok(doc)
}

fn solid_disc_texture(
    id: TextureId,
    size: u32,
    radius: f32,
    srgb_color: [u8; 3],
) -> Result<TextureAsset, CoreError> {
    let rgb = [
        srgb_color[0] as f32 / 255.0,
        srgb_color[1] as f32 / 255.0,
        srgb_color[2] as f32 / 255.0,
    ];
    render_sdf_texture(id, size, size, |x, y| {
        let d = (x * x + y * y).sqrt() - radius;
        let cov = aa_cov(d, 0.035);
        [rgb[0], rgb[1], rgb[2], cov]
    })
}

/// Fixture 9 (Slice 09): Stencil Clipping Masks (`Mask` + hidden-source `DodgeMask`) and
/// linear premultiplied blend modes (`Multiply`, `Screen`, `Additive`) over a calibrated
/// linear-0.5 (`sRGB 188, 188, 188`) backdrop card.
pub fn clipping_mask_and_blend_fixture() -> Result<CoreDocument, CoreError> {
    let mut doc = CoreDocument::new();
    doc.set_project_id("hayat-clipping-mask-blend");

    // Textures
    doc.add_texture(solid_color_texture(TextureId(1), [188, 188, 188, 255])?)?; // Linear ~0.5 neutral backdrop
    doc.add_texture(solid_disc_texture(TextureId(2), 96, 0.72, [56, 217, 210])?)?; // Lagoon mask disc
    doc.add_texture(solid_color_texture(TextureId(3), [255, 107, 120, 255])?)?; // Coral stripe
    doc.add_texture(solid_disc_texture(TextureId(4), 96, 0.48, [255, 255, 255])?)?; // Hidden cutout stencil disc
    doc.add_texture(solid_color_texture(TextureId(5), [155, 114, 242, 255])?)?; // Orchid plate
    doc.add_texture(solid_disc_texture(TextureId(6), 96, 0.76, [255, 0, 0])?)?; // Multiply red disc
    doc.add_texture(solid_disc_texture(TextureId(7), 96, 0.76, [0, 188, 188])?)?; // Screen lagoon-mid disc
    doc.add_texture(solid_disc_texture(TextureId(8), 96, 0.76, [188, 188, 0])?)?; // Additive sunlit-mid disc

    // Meshes
    doc.add_mesh(rect_quad_mesh(MeshId(1), -0.94, 0.94, -0.94, 0.94)?)?; // Backdrop card
    doc.add_mesh(rect_quad_mesh(MeshId(2), -0.34, 0.34, -0.34, 0.34)?)?; // Mask disc
    doc.add_mesh(rect_quad_mesh(MeshId(3), -0.42, 0.42, -0.14, 0.14)?)?; // Wide stripe (wider than disc)
    doc.add_mesh(rect_quad_mesh(MeshId(4), -0.34, 0.34, -0.34, 0.34)?)?; // Cutout stencil disc
    doc.add_mesh(rect_quad_mesh(MeshId(5), -0.34, 0.34, -0.34, 0.34)?)?; // Orchid plate
    doc.add_mesh(rect_quad_mesh(MeshId(6), -0.27, 0.27, -0.27, 0.27)?)?; // Blend mode discs

    // 1. Calibrated linear-0.5 neutral backdrop
    doc.add_node(SceneNode {
        id: NodeId(1),
        name: "Neutral 0.5 Backdrop".to_string(),
        parent_id: None,
        mesh_id: MeshId(1),
        texture_id: TextureId(1),
        transform: Transform2D::default(),
        draw_order: 0,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;

    // 2. Top-Left visible mask source disc (-0.45, 0.46)
    doc.add_node(SceneNode {
        id: NodeId(2),
        name: "Circle Mask Base".to_string(),
        parent_id: None,
        mesh_id: MeshId(2),
        texture_id: TextureId(2),
        transform: Transform2D::new([-0.45, 0.46], 0.0, [1.0, 1.0]),
        draw_order: 10,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;

    // 3. Top-Left wide Coral stripe clipped to Circle Mask Base (NodeId 2)
    doc.add_node(SceneNode {
        id: NodeId(3),
        name: "Clipped Coral Stripe".to_string(),
        parent_id: None,
        mesh_id: MeshId(3),
        texture_id: TextureId(3),
        transform: Transform2D::new([-0.45, 0.46], 0.0, [1.0, 1.0]),
        draw_order: 15,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::Mask,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: vec![NodeId(2)],
    })?;

    // 4. Top-Right HIDDEN stencil cutout disc (0.45, 0.46) -> exercises mask_only_items!
    doc.add_node(SceneNode {
        id: NodeId(4),
        name: "Hidden Cutout Stencil".to_string(),
        parent_id: None,
        mesh_id: MeshId(4),
        texture_id: TextureId(4),
        transform: Transform2D::new([0.45, 0.46], 0.0, [1.0, 1.0]),
        draw_order: 18,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: false,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;

    // 5. Top-Right Orchid plate punched out by Hidden Cutout Stencil (NodeId 4)
    doc.add_node(SceneNode {
        id: NodeId(5),
        name: "Cutout Orchid Plate".to_string(),
        parent_id: None,
        mesh_id: MeshId(5),
        texture_id: TextureId(5),
        transform: Transform2D::new([0.45, 0.46], 0.0, [1.0, 1.0]),
        draw_order: 20,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Normal,
        mask_mode: MaskMode::DodgeMask,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: vec![NodeId(4)],
    })?;

    // 6. Bottom-Left: Multiply red disc (-0.58, -0.45)
    doc.add_node(SceneNode {
        id: NodeId(6),
        name: "Multiply Shade Disc".to_string(),
        parent_id: None,
        mesh_id: MeshId(6),
        texture_id: TextureId(6),
        transform: Transform2D::new([-0.58, -0.45], 0.0, [1.0, 1.0]),
        draw_order: 30,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Multiply,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;

    // 7. Bottom-Center: Screen lagoon disc (0.0, -0.45)
    doc.add_node(SceneNode {
        id: NodeId(7),
        name: "Screen Glow Disc".to_string(),
        parent_id: None,
        mesh_id: MeshId(6),
        texture_id: TextureId(7),
        transform: Transform2D::new([0.0, -0.45], 0.0, [1.0, 1.0]),
        draw_order: 35,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Screen,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;

    // 8. Bottom-Right: Additive sunlit disc (0.58, -0.45)
    doc.add_node(SceneNode {
        id: NodeId(8),
        name: "Additive Spark Disc".to_string(),
        parent_id: None,
        mesh_id: MeshId(6),
        texture_id: TextureId(8),
        transform: Transform2D::new([0.58, -0.45], 0.0, [1.0, 1.0]),
        draw_order: 40,
        linear_tint: [1.0, 1.0, 1.0],
        opacity: 1.0,
        visible: true,
        blend_mode: BlendMode::Additive,
        mask_mode: MaskMode::None,
        mask_threshold: DEFAULT_MASK_THRESHOLD,
        mask_source_ids: Vec::new(),
    })?;

    Ok(doc)
}

pub fn build_named_fixture(name: &str) -> Result<CoreDocument, CoreError> {
    match name {
        "coral-puppet" => coral_puppet_fixture(),
        "clipping-mask-blend" => clipping_mask_and_blend_fixture(),
        "asymmetric-quad" => asymmetric_quad_fixture(),
        "mirrored-quad" => mirrored_quad_fixture(),
        "alpha-red-over-blue" => alpha_red_over_blue_fixture(),
        "linear-white-over-black" => linear_white_over_black_fixture(),
        "half-alpha-red-transparent" => half_alpha_red_transparent_fixture(),
        "transparent-edge" => transparent_edge_filtering_fixture(),
        "deformable-3x3-bend" => deformable_bend_3x3_fixture(),
        _ => Err(CoreError::UnknownFixture {
            name: name.to_string(),
        }),
    }
}
