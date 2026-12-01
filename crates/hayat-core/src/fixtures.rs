use crate::error::CoreError;
use crate::ids::{MeshId, NodeId, ParamId, TextureId};
use crate::math::Transform2D;
use crate::mesh::MeshRestData;
use crate::param::{InterpolateMode, Keyform1D, Parameter1D};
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
    })?;
    Ok(doc)
}

/// Canonical 3x3 subdivided mesh covering [-1, 1] x [-1, 1]:
/// - 4x4 = 16 vertices ordered bottom-to-top (row 0..=3), left-to-right (col 0..=3)
/// - Canonical top-left UVs: u = col / 3, v = 1 - row / 3
/// - 9 cells x 2 CCW triangles = 18 triangles (54 indices), rest signed area = 4.0
pub fn grid_3x3_unit_mesh(id: MeshId) -> Result<MeshRestData, CoreError> {
    let mut positions = Vec::with_capacity(16);
    let mut uvs = Vec::with_capacity(16);
    for row in 0..4usize {
        let t_y = (row as f32) / 3.0;
        let y = -1.0 + 2.0 * t_y;
        let v = 1.0 - t_y;
        for col in 0..4usize {
            let t_x = (col as f32) / 3.0;
            let x = -1.0 + 2.0 * t_x;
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

pub fn build_named_fixture(name: &str) -> Result<CoreDocument, CoreError> {
    match name {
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
