pub mod draw_list;
pub mod error;
pub mod fixtures;
pub mod ids;
pub mod math;
pub mod mesh;
pub mod scene;

pub use draw_list::{CoordinateConventions, DrawItem, DrawList};
pub use error::CoreError;
pub use ids::{MeshId, NodeId, TextureId};
pub use math::{
    compose_world_matrix, linear_channel_to_srgb, linear_to_srgb_u8, premultiply_linear_rgba,
    signed_triangle_area_2d, source_over_premul, srgb_channel_to_linear, srgb_u8_to_linear,
    transform_point_2d, unpremultiply_linear_to_straight_srgb_u8, Transform2D, GEOMETRY_TOLERANCE,
    REST_AREA_EPSILON,
};
pub use mesh::MeshRestData;
pub use scene::{CoreDocument, SceneNode, TextureAsset};

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::FRAC_PI_2;

    fn assert_vec2_close(actual: [f32; 2], expected: [f32; 2]) {
        assert!(
            (actual[0] - expected[0]).abs() <= GEOMETRY_TOLERANCE,
            "x mismatch: actual={}, expected={}, tol={}",
            actual[0],
            expected[0],
            GEOMETRY_TOLERANCE
        );
        assert!(
            (actual[1] - expected[1]).abs() <= GEOMETRY_TOLERANCE,
            "y mismatch: actual={}, expected={}, tol={}",
            actual[1],
            expected[1],
            GEOMETRY_TOLERANCE
        );
    }

    #[test]
    fn asymmetric_quad_fixture_matches_contract_exactly() {
        let doc = fixtures::asymmetric_quad_fixture().expect("fixture must be valid");
        let draw_list = doc.evaluate_draw_list().expect("evaluation must succeed");

        assert_eq!(draw_list.conventions.coordinate_space, "cartesian-2d-y-up");
        assert_eq!(draw_list.conventions.rest_winding, "ccw");
        assert_eq!(draw_list.conventions.uv_origin, "top-left");
        assert_eq!(draw_list.items.len(), 1);

        let item = &draw_list.items[0];
        assert_eq!(item.node_id, NodeId(1));
        assert_eq!(item.mesh_id, MeshId(1));
        assert_eq!(item.texture_id, TextureId(1));
        assert_eq!(item.positions, vec![-1.0, -1.0, 1.0, -1.0, 1.0, 1.0, -1.0, 1.0]);
        assert_eq!(item.uvs, vec![0.0, 1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0]);
        assert_eq!(item.indices, vec![0, 1, 2, 0, 2, 3]);
        assert!((item.rest_signed_area - 4.0).abs() <= GEOMETRY_TOLERANCE);
        assert!((item.evaluated_signed_area - 4.0).abs() <= GEOMETRY_TOLERANCE);
    }

    #[test]
    fn positive_rotation_and_trs_order_match_contract() {
        // +pi/2 maps (1,0) -> (0,1)
        let rot = Transform2D::new([0.0, 0.0], FRAC_PI_2, [1.0, 1.0]).local_matrix();
        assert_vec2_close(transform_point_2d(rot, [1.0, 0.0]), [0.0, 1.0]);

        // T=(10,20), R=+pi/2, S=(2,3) maps (1,0) -> (10,22)
        let trs = Transform2D::new([10.0, 20.0], FRAC_PI_2, [2.0, 3.0]).local_matrix();
        assert_vec2_close(transform_point_2d(trs, [1.0, 0.0]), [10.0, 22.0]);
    }

    #[test]
    fn parent_child_matrix_composition_matches_contract() {
        let parent = Transform2D::new([10.0, 20.0], FRAC_PI_2, [2.0, 3.0]).local_matrix();
        let child = Transform2D::new([1.0, 0.0], 0.0, [1.0, 1.0]).local_matrix();
        let world_child = compose_world_matrix(parent, child);
        assert_vec2_close(transform_point_2d(world_child, [0.0, 0.0]), [10.0, 22.0]);
    }

    #[test]
    fn mirrored_quad_reverses_winding_without_rewriting_indices() {
        let doc = fixtures::mirrored_quad_fixture().expect("mirrored fixture valid");
        let draw_list = doc.evaluate_draw_list().expect("evaluation succeeds");
        let item = &draw_list.items[0];

        // Indices remain identical to authored rest topology
        assert_eq!(item.indices, vec![0, 1, 2, 0, 2, 3]);
        // Rest signed area is positive (+4), runtime evaluated signed area reverses to -4
        assert!((item.rest_signed_area - 4.0).abs() <= GEOMETRY_TOLERANCE);
        assert!((item.evaluated_signed_area + 4.0).abs() <= GEOMETRY_TOLERANCE);
        // X coordinates mirrored
        assert_eq!(item.positions, vec![1.0, -1.0, -1.0, -1.0, -1.0, 1.0, 1.0, 1.0]);
    }

    #[test]
    fn linear_color_and_alpha_pipeline_matches_contract() {
        // Half-alpha red over opaque blue -> linear (0.5, 0, 0.5), sRGB ~(188, 0, 188)
        let src_red = premultiply_linear_rgba([1.0, 0.0, 0.0], 0.5);
        let dst_blue = premultiply_linear_rgba([0.0, 0.0, 1.0], 1.0);
        let out = source_over_premul(src_red, dst_blue);
        assert!((out[0] - 0.5).abs() <= 1e-6);
        assert!((out[1] - 0.0).abs() <= 1e-6);
        assert!((out[2] - 0.5).abs() <= 1e-6);
        assert!((out[3] - 1.0).abs() <= 1e-6);
        assert_eq!(linear_to_srgb_u8(out[0]), 188);
        assert_eq!(linear_to_srgb_u8(out[1]), 0);
        assert_eq!(linear_to_srgb_u8(out[2]), 188);

        // Half-alpha white over opaque black -> sRGB ~(188, 188, 188), not 128
        let src_white = premultiply_linear_rgba([1.0, 1.0, 1.0], 0.5);
        let dst_black = premultiply_linear_rgba([0.0, 0.0, 0.0], 1.0);
        let gray = source_over_premul(src_white, dst_black);
        assert_eq!(linear_to_srgb_u8(gray[0]), 188);
        assert_eq!(linear_to_srgb_u8(gray[1]), 188);
        assert_eq!(linear_to_srgb_u8(gray[2]), 188);

        // Half-alpha red over transparent -> straight PNG export ~(255, 0, 0, 128)
        let over_transparent = source_over_premul(src_red, [0.0, 0.0, 0.0, 0.0]);
        assert_eq!(
            unpremultiply_linear_to_straight_srgb_u8(over_transparent),
            [255, 0, 0, 128]
        );

        // Transparent-edge filtering: equal interpolation between opaque red and transparent blue
        // in linear premultiplied space stays pure red (no purple fringe).
        let opaque_red = premultiply_linear_rgba([1.0, 0.0, 0.0], 1.0);
        let transparent_blue = premultiply_linear_rgba([0.0, 0.0, 1.0], 0.0);
        let mid = [
            0.5 * (opaque_red[0] + transparent_blue[0]),
            0.5 * (opaque_red[1] + transparent_blue[1]),
            0.5 * (opaque_red[2] + transparent_blue[2]),
            0.5 * (opaque_red[3] + transparent_blue[3]),
        ];
        assert_eq!(unpremultiply_linear_to_straight_srgb_u8(mid), [255, 0, 0, 128]);
    }

    #[test]
    fn invalid_inputs_are_rejected_cleanly() {
        // Non-finite position
        let err = MeshRestData::new(
            MeshId(10),
            vec![[f32::NAN, 0.0], [1.0, 0.0], [0.0, 1.0]],
            vec![[0.0, 1.0], [1.0, 1.0], [0.5, 0.0]],
            vec![0, 1, 2],
        )
        .unwrap_err();
        assert!(matches!(err, CoreError::NonFiniteValue { .. }));

        // Out-of-bounds index
        let err = MeshRestData::new(
            MeshId(11),
            vec![[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]],
            vec![[0.0, 1.0], [1.0, 1.0], [0.5, 0.0]],
            vec![0, 1, 9],
        )
        .unwrap_err();
        assert!(matches!(err, CoreError::IndexOutOfBounds { index: 9, .. }));

        // Zero-area degenerate triangle
        let err = MeshRestData::new(
            MeshId(12),
            vec![[0.0, 0.0], [1.0, 0.0], [2.0, 0.0]],
            vec![[0.0, 1.0], [0.5, 1.0], [1.0, 1.0]],
            vec![0, 1, 2],
        )
        .unwrap_err();
        assert!(matches!(err, CoreError::DegenerateRestTriangle { .. }));

        // Clockwise rest winding
        let err = MeshRestData::new(
            MeshId(13),
            vec![[0.0, 0.0], [0.0, 1.0], [1.0, 0.0]],
            vec![[0.0, 1.0], [0.0, 0.0], [1.0, 1.0]],
            vec![0, 1, 2],
        )
        .unwrap_err();
        assert!(matches!(err, CoreError::ClockwiseRestTriangle { .. }));

        // Unknown texture reference
        let mut doc = CoreDocument::new();
        doc.add_mesh(fixtures::canonical_unit_quad_mesh(MeshId(1)).unwrap())
            .unwrap();
        let err = doc
            .add_node(SceneNode {
                id: NodeId(1),
                name: "Bad Node".to_string(),
                parent_id: None,
                mesh_id: MeshId(1),
                texture_id: TextureId(999),
                transform: Transform2D::default(),
                draw_order: 0,
                linear_tint: [1.0, 1.0, 1.0],
                opacity: 1.0,
            })
            .unwrap_err();
        assert!(matches!(err, CoreError::UnknownTexture { .. }));

        // Non-finite transform update
        let mut doc = fixtures::asymmetric_quad_fixture().unwrap();
        let err = doc
            .set_node_transform(NodeId(1), Transform2D::new([f32::INFINITY, 0.0], 0.0, [1.0, 1.0]))
            .unwrap_err();
        assert!(matches!(err, CoreError::NonFiniteValue { .. }));
    }
}
