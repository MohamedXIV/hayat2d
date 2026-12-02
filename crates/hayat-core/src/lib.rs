pub mod automesher;
pub mod command;
pub mod draw_list;
pub mod error;
pub mod fixtures;
pub mod format;
pub mod ids;
pub mod math;
pub mod mesh;
pub mod param;
pub mod param2d;
pub mod physics;
pub mod psd;
pub mod scene;
pub mod timeline;
pub mod warp;

pub use command::{
    CommandActor, CommandActorKind, CommandApplyResult, CommandEnvelope, CommandErrorCode,
    CommandHistoryEntry, CommandPayload, CommandRejection, HistoryStateSnapshot, VertexSculptEdit,
    COMMAND_SCHEMA_VERSION, DEFAULT_MAX_UNDO_DEPTH,
};
pub use draw_list::{
    BlendMode, CoordinateConventions, DrawItem, DrawList, MaskMode, DEFAULT_MASK_THRESHOLD,
    MAX_MASK_THRESHOLD, MIN_MASK_THRESHOLD,
};
pub use error::CoreError;
pub use format::{
    base64_decode, base64_encode, HayatProjectFileV1, HayatRuntimeBundleV1, RuntimeExportStats,
    SerializedTexture, HAYAT_FORMAT_MAGIC, HAYAT_FORMAT_VERSION, HAYAT_RUNTIME_MAGIC,
    HAYAT_RUNTIME_VERSION,
};
pub use ids::{
    ClipId, MeshId, NodeId, Param2DId, ParamId, PhysicsRigId, TextureId, WarpDeformerId,
};
pub use math::{
    compose_world_matrix, linear_channel_to_srgb, linear_to_srgb_u8, premultiply_linear_rgba,
    signed_triangle_area_2d, source_over_premul, srgb_channel_to_linear, srgb_u8_to_linear,
    transform_point_2d, unpremultiply_linear_to_straight_srgb_u8, Transform2D, GEOMETRY_TOLERANCE,
    REST_AREA_EPSILON,
};
pub use mesh::MeshRestData;
pub use param::{InterpolateMode, Keyform1D, Parameter1D, ParameterSnapshot, KEYFORM_MATCH_EPSILON};
pub use param2d::{
    remap_parameter2d_mesh_bindings, MeshDeformBinding2D, NodeTransformBinding2D, Parameter2D,
    Parameter2DSnapshot, TransformDelta2D,
};
pub use physics::{
    PhysicsDriverSource, PhysicsRigSnapshot, SpringPhysicsRig, SpringRuntimeState,
    MAX_SPRING_DAMPING, MAX_SPRING_STIFFNESS, MIN_SPRING_DAMPING, MIN_SPRING_STIFFNESS,
};
pub use automesher::{
    generate_alpha_mesh, remap_parameter_to_new_mesh, AutoMeshOptions, AutoMeshOutput,
    AutoMeshStats, MeshWorldRect, MAX_AUTO_MESH_DENSITY, MIN_AUTO_MESH_DENSITY,
};
pub use psd::{build_sample_psd_bytes, import_psd_document, PsdImportLoss, PsdImportReport};
pub use scene::{
    CoreDocument, SceneNode, SceneNodeSummary, TextureAsset, DEFAULT_PROJECT_ID,
    MAX_TEXTURE_DIMENSION,
};
pub use timeline::{
    AnimationClip, TimelineEasing, TimelineKeyframe, TimelineSnapshot, TimelineTarget,
    TimelineTrack, TimelineTrackSnapshot,
};
pub use warp::{
    WarpDeformer, WarpDeformerSnapshot, WarpHandleEdit, DEFAULT_WARP_GRID_DIM, MAX_WARP_GRID_DIM,
    MIN_WARP_GRID_DIM,
};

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
                visible: true,
                blend_mode: BlendMode::Normal,
                mask_mode: MaskMode::None,
                mask_threshold: DEFAULT_MASK_THRESHOLD,
                mask_source_ids: Vec::new(),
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

    #[test]
    fn parameter_1d_endpoints_midpoint_and_clamping_match_analytic_values() {
        let mut doc = fixtures::deformable_bend_3x3_fixture().expect("bend fixture valid");
        let rest_mesh = doc.mesh(MeshId(1)).unwrap().clone();
        assert_eq!(rest_mesh.positions.len(), 16);
        assert_eq!(rest_mesh.indices.len(), 54);
        assert!((rest_mesh.signed_rest_area() - 4.0).abs() <= GEOMETRY_TOLERANCE);

        // Top-left corner is vertex index 12 (row=3, col=0) -> rest (-1.0, +1.0)
        // Top-right corner is vertex index 15 (row=3, col=3) -> rest (+1.0, +1.0)
        // Center-top-left interior vertex index 9 (row=2, col=1) -> rest (-1/3, +1/3)
        let eval_vertex = |d: &CoreDocument, idx: usize| -> [f32; 2] {
            let dl = d.evaluate_draw_list().unwrap();
            [dl.items[0].positions[idx * 2], dl.items[0].positions[idx * 2 + 1]]
        };

        // Neutral default (0.0): exact rest geometry
        assert_vec2_close(eval_vertex(&doc, 12), [-1.0, 1.0]);
        assert_vec2_close(eval_vertex(&doc, 15), [1.0, 1.0]);

        // Positive endpoint (+1.0): dx = +0.45 * y^2, dy = -0.12 * x^2
        doc.set_parameter_preview(ParamId(1), 1.0).unwrap();
        assert_vec2_close(eval_vertex(&doc, 12), [-0.55, 0.88]);
        assert_vec2_close(eval_vertex(&doc, 15), [1.45, 0.88]);

        // Negative endpoint (-1.0): dx = -0.45 * y^2, dy = -0.12 * x^2
        doc.set_parameter_preview(ParamId(1), -1.0).unwrap();
        assert_vec2_close(eval_vertex(&doc, 12), [-1.45, 0.88]);
        assert_vec2_close(eval_vertex(&doc, 15), [0.55, 0.88]);

        // Exact midpoint (+0.5): linear interp halfway between k=0 and k=+1
        doc.set_parameter_preview(ParamId(1), 0.5).unwrap();
        assert_vec2_close(eval_vertex(&doc, 12), [-0.775, 0.94]);
        assert_vec2_close(eval_vertex(&doc, 15), [1.225, 0.94]);
        let third = 1.0f32 / 3.0;
        let expected_v9 = [
            -third + 0.225 * third * third,
            third - 0.06 * third * third,
        ];
        assert_vec2_close(eval_vertex(&doc, 9), expected_v9);

        // Deterministic clamping outside [-1.0, 1.0]
        let snap_hi = doc.set_parameter_preview(ParamId(1), 4.25).unwrap();
        assert!((snap_hi.effective_value - 1.0).abs() <= GEOMETRY_TOLERANCE);
        assert_vec2_close(eval_vertex(&doc, 15), [1.45, 0.88]);

        let snap_lo = doc.set_parameter_preview(ParamId(1), -9.0).unwrap();
        assert!((snap_lo.effective_value + 1.0).abs() <= GEOMETRY_TOLERANCE);
        assert_vec2_close(eval_vertex(&doc, 12), [-1.45, 0.88]);
    }

    #[test]
    fn parameter_1d_custom_range_and_single_keyform_avoid_nan() {
        // Non-[-1,1] custom range [0.0, 100.0] with default 25.0
        let param = Parameter1D::new(
            ParamId(2),
            "Blink",
            NodeId(1),
            0.0,
            100.0,
            25.0,
            InterpolateMode::Linear,
            vec![
                Keyform1D {
                    key_value: 0.0,
                    vertex_deltas: vec![[0.0, 0.0]],
                },
                Keyform1D {
                    key_value: 100.0,
                    vertex_deltas: vec![[0.0, -2.0]],
                },
            ],
        )
        .unwrap();
        let (val, deltas) = param.evaluate_deltas(25.0).unwrap();
        assert!((val - 25.0).abs() <= GEOMETRY_TOLERANCE);
        assert_vec2_close(deltas[0], [0.0, -0.5]);

        // Single-keyform degenerate interval must never divide by zero -> NaN
        let single = Parameter1D::new(
            ParamId(3),
            "Static",
            NodeId(1),
            10.0,
            20.0,
            15.0,
            InterpolateMode::Linear,
            vec![Keyform1D {
                key_value: 15.0,
                vertex_deltas: vec![[0.25, -0.75]],
            }],
        )
        .unwrap();
        let (_, single_deltas) = single.evaluate_deltas(12.0).unwrap();
        assert_vec2_close(single_deltas[0], [0.25, -0.75]);
    }

    #[test]
    fn parameter_transient_preview_vs_persisted_document_edits() {
        let mut doc = fixtures::deformable_bend_3x3_fixture().unwrap();
        assert_eq!(doc.document_revision(), 1);

        // Transient preview must NOT increment document revision or alter persisted default
        let snap = doc.set_parameter_preview(ParamId(1), 0.5).unwrap();
        assert!(snap.is_preview_active);
        assert!((snap.effective_value - 0.5).abs() <= GEOMETRY_TOLERANCE);
        assert!((snap.default_value - 0.0).abs() <= GEOMETRY_TOLERANCE);
        assert_eq!(doc.document_revision(), 1);

        // Persisting keyform at +0.5 increments document_revision and adds sorted knot
        let snap_kf = doc.commit_parameter_keyform(ParamId(1)).unwrap();
        assert_eq!(doc.document_revision(), 2);
        assert_eq!(snap_kf.keyform_values, vec![-1.0, 0.0, 0.5, 1.0]);
        assert_eq!(snap_kf.matched_keyform_index, Some(2));

        // Discarding preview restores default 0.0 without incrementing revision
        let snap_discard = doc.discard_parameter_preview(ParamId(1)).unwrap();
        assert!(!snap_discard.is_preview_active);
        assert!((snap_discard.effective_value - 0.0).abs() <= GEOMETRY_TOLERANCE);
        assert_eq!(doc.document_revision(), 2);

        // Committing preview as persisted default updates default_value and increments revision
        doc.set_parameter_preview(ParamId(1), -0.5).unwrap();
        let snap_commit = doc.commit_parameter_default(ParamId(1)).unwrap();
        assert!(!snap_commit.is_preview_active);
        assert!((snap_commit.default_value + 0.5).abs() <= GEOMETRY_TOLERANCE);
        assert!((snap_commit.effective_value + 0.5).abs() <= GEOMETRY_TOLERANCE);
        assert_eq!(doc.document_revision(), 3);
    }

    #[test]
    fn parameter_1d_rejects_invalid_ranges_nan_and_mismatched_counts() {
        // Invalid range min >= max
        let err = Parameter1D::new(
            ParamId(10),
            "BadRange",
            NodeId(1),
            1.0,
            1.0,
            1.0,
            InterpolateMode::Linear,
            vec![Keyform1D {
                key_value: 1.0,
                vertex_deltas: vec![[0.0, 0.0]],
            }],
        )
        .unwrap_err();
        assert!(matches!(err, CoreError::InvalidParameterRange { .. }));

        // Default outside [min, max]
        let err = Parameter1D::new(
            ParamId(11),
            "BadDefault",
            NodeId(1),
            -1.0,
            1.0,
            2.0,
            InterpolateMode::Linear,
            vec![Keyform1D {
                key_value: 0.0,
                vertex_deltas: vec![[0.0, 0.0]],
            }],
        )
        .unwrap_err();
        assert!(matches!(err, CoreError::DefaultOutOfRange { .. }));

        // NaN preview value rejected
        let mut doc = fixtures::deformable_bend_3x3_fixture().unwrap();
        let err = doc
            .set_parameter_preview(ParamId(1), f32::NAN)
            .unwrap_err();
        assert!(matches!(err, CoreError::NonFiniteValue { .. }));

        // +Inf preview value rejected
        let err = doc
            .set_parameter_preview(ParamId(1), f32::INFINITY)
            .unwrap_err();
        assert!(matches!(err, CoreError::NonFiniteValue { .. }));

        // Mismatched vertex delta count against target mesh (4 vs 16)
        let bad_param = Parameter1D::new(
            ParamId(12),
            "WrongCount",
            NodeId(1),
            -1.0,
            1.0,
            0.0,
            InterpolateMode::Linear,
            vec![Keyform1D {
                key_value: 0.0,
                vertex_deltas: vec![[0.0, 0.0]; 4],
            }],
        )
        .unwrap();
        let err = doc.add_parameter(bad_param).unwrap_err();
        assert!(matches!(
            err,
            CoreError::MismatchedKeyformVertexCount {
                expected: 16,
                actual: 4,
                ..
            }
        ));
    }

    #[test]
    fn canonical_commands_handle_idempotency_conflicts_atomic_rejection_and_undo_redo() {
        let mut doc = fixtures::deformable_bend_3x3_fixture().unwrap();
        let project_id = doc.project_id().to_string();
        assert_eq!(doc.document_revision(), 1);

        // 1. Invalid command (out-of-range default) leaves document and history completely unchanged
        let bad_res = doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "cmd-bad-range".to_string(),
            project_id: project_id.clone(),
            base_revision: 1,
            actor: CommandActor::mcp_agent("MCP Agent"),
            payload: CommandPayload::SetParameterDefault {
                param_id: ParamId(1),
                default_value: 9.5,
            },
        });
        let rejection = bad_res.unwrap_err();
        assert_eq!(rejection.code, CommandErrorCode::ValidationError);
        assert_eq!(doc.document_revision(), 1);
        assert_eq!(doc.history_snapshot().undo_count, 0);
        assert!((doc.parameter_snapshot(ParamId(1)).unwrap().default_value - 0.0).abs() <= GEOMETRY_TOLERANCE);

        // 2. Non-finite command value rejected atomically
        let nan_rej = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "cmd-nan".to_string(),
                project_id: project_id.clone(),
                base_revision: 1,
                actor: CommandActor::human("Human"),
                payload: CommandPayload::SetParameterDefault {
                    param_id: ParamId(1),
                    default_value: f32::NAN,
                },
            })
            .unwrap_err();
        assert_eq!(nan_rej.code, CommandErrorCode::ValidationError);
        assert_eq!(doc.document_revision(), 1);

        // 3. Valid MCP agent parameter edit applies cleanly
        let cmd1 = CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "cmd-mcp-1".to_string(),
            project_id: project_id.clone(),
            base_revision: 1,
            actor: CommandActor::mcp_agent("MCP Agent"),
            payload: CommandPayload::SetParameterDefault {
                param_id: ParamId(1),
                default_value: 0.75,
            },
        };
        let res1 = doc.apply_command(cmd1.clone()).unwrap();
        assert!(!res1.deduplicated);
        assert_eq!(res1.revision_before, 1);
        assert_eq!(res1.revision_after, 2);
        assert_eq!(res1.actor.kind, CommandActorKind::McpAgent);
        assert_eq!(doc.document_revision(), 2);
        assert!((doc.parameter_snapshot(ParamId(1)).unwrap().default_value - 0.75).abs() <= GEOMETRY_TOLERANCE);

        // 4. Retry with identical command_id does NOT apply twice and returns deduplicated=true
        let retry = doc.apply_command(cmd1).unwrap();
        assert!(retry.deduplicated);
        assert_eq!(retry.revision_after, 2);
        assert_eq!(doc.document_revision(), 2);
        assert_eq!(doc.history_snapshot().undo_count, 1);

        // 5. Stale base_revision produces explicit RevisionConflict and leaves state unchanged
        let conflict = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "cmd-stale-rev".to_string(),
                project_id: project_id.clone(),
                base_revision: 1,
                actor: CommandActor::human("Human"),
                payload: CommandPayload::SetParameterDefault {
                    param_id: ParamId(1),
                    default_value: -0.5,
                },
            })
            .unwrap_err();
        assert_eq!(conflict.code, CommandErrorCode::RevisionConflict);
        assert_eq!(conflict.expected_revision, Some(1));
        assert_eq!(conflict.actual_revision, Some(2));
        assert_eq!(doc.document_revision(), 2);

        // 6. Human undo restores prior default value (0.0) cleanly
        let undo_res = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "cmd-human-undo".to_string(),
                project_id: project_id.clone(),
                base_revision: 2,
                actor: CommandActor::human("Human"),
                payload: CommandPayload::Undo,
            })
            .unwrap();
        assert_eq!(undo_res.revision_after, 3);
        assert_eq!(undo_res.history.undo_count, 0);
        assert_eq!(undo_res.history.redo_count, 1);
        assert!((doc.parameter_snapshot(ParamId(1)).unwrap().default_value - 0.0).abs() <= GEOMETRY_TOLERANCE);

        // 7. Redo restores 0.75
        let redo_res = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "cmd-human-redo".to_string(),
                project_id: project_id.clone(),
                base_revision: 3,
                actor: CommandActor::human("Human"),
                payload: CommandPayload::Redo,
            })
            .unwrap();
        assert_eq!(redo_res.revision_after, 4);
        assert_eq!(redo_res.history.undo_count, 1);
        assert_eq!(redo_res.history.redo_count, 0);
        assert!((doc.parameter_snapshot(ParamId(1)).unwrap().default_value - 0.75).abs() <= GEOMETRY_TOLERANCE);

        // 8. Undo then apply a new edit truncates the redo stack cleanly
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "cmd-undo-2".to_string(),
            project_id: project_id.clone(),
            base_revision: 4,
            actor: CommandActor::human("Human"),
            payload: CommandPayload::Undo,
        })
        .unwrap();
        assert_eq!(doc.history_snapshot().redo_count, 1);

        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "cmd-new-branch".to_string(),
            project_id: project_id.clone(),
            base_revision: 5,
            actor: CommandActor::human("Human"),
            payload: CommandPayload::SetParameterDefault {
                param_id: ParamId(1),
                default_value: -0.25,
            },
        })
        .unwrap();
        assert_eq!(doc.history_snapshot().redo_count, 0);
        assert_eq!(doc.history_snapshot().undo_count, 1);
        assert!((doc.parameter_snapshot(ParamId(1)).unwrap().default_value + 0.25).abs() <= GEOMETRY_TOLERANCE);
    }

    #[test]
    fn bounded_undo_stack_evicts_oldest_entries() {
        let mut doc = fixtures::deformable_bend_3x3_fixture().unwrap();
        doc.set_max_undo_depth(2);
        let project_id = doc.project_id().to_string();

        for (idx, val) in [0.1f32, 0.2, 0.3].into_iter().enumerate() {
            let rev = doc.document_revision();
            doc.apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: format!("cmd-bounded-{idx}"),
                project_id: project_id.clone(),
                base_revision: rev,
                actor: CommandActor::human("Human"),
                payload: CommandPayload::SetParameterDefault {
                    param_id: ParamId(1),
                    default_value: val,
                },
            })
            .unwrap();
        }

        let hist = doc.history_snapshot();
        assert_eq!(hist.max_undo_depth, 2);
        assert_eq!(hist.undo_count, 2);
        assert_eq!(hist.undo_stack[0].command_id, "cmd-bounded-1");
        assert_eq!(hist.undo_stack[1].command_id, "cmd-bounded-2");
    }

    #[test]
    fn coral_puppet_hierarchy_draw_order_visibility_opacity_and_cycle_rejection() {
        let mut doc = fixtures::coral_puppet_fixture().expect("coral-puppet fixture valid");
        let project_id = doc.project_id().to_string();
        assert_eq!(project_id, "hayat-coral-puppet");

        // 6 parts ordered strictly back-to-front by draw_order
        let dl = doc.evaluate_draw_list().unwrap();
        assert_eq!(dl.items.len(), 6);
        let order: Vec<u64> = dl.items.iter().map(|i| i.node_id.0).collect();
        assert_eq!(order, vec![2, 1, 3, 4, 6, 5]); // Left Arm(6), Torso(10), Right Arm(14), Head(20), Eyes(25), Hair Crest(30)

        // Verify multi-level W_child = W_parent * L_child:
        // Torso=(0,-0.34), Head=(0,0.34) => Head world origin=(0, 0.0)
        // Hair Crest local=(0,0.62) => Hair Crest world origin=(0, 0.62)
        let hair_world = doc.compute_world_matrix(NodeId(5)).unwrap();
        assert_vec2_close(transform_point_2d(hair_world, [0.0, 0.0]), [0.0, 0.62]);

        // Rotate Head (NodeId 4) by +pi/2 -> Hair Crest local (0, 0.62) rotates around neck (0,0) to (-0.62, 0.0)!
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "cmd-rot-head".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::SetNodeTransform {
                node_id: NodeId(4),
                transform: Transform2D::new([0.0, 0.34], FRAC_PI_2, [1.0, 1.0]),
            },
        })
        .unwrap();
        let hair_world_rot = doc.compute_world_matrix(NodeId(5)).unwrap();
        assert_vec2_close(transform_point_2d(hair_world_rot, [0.0, 0.0]), [-0.62, 0.0]);

        // Hiding Head (NodeId 4) cascades to its children Eyes (6) and Hair Crest (5) in DrawList
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "cmd-hide-head".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::SetNodeVisibility {
                node_id: NodeId(4),
                visible: false,
            },
        })
        .unwrap();
        let dl_hidden = doc.evaluate_draw_list().unwrap();
        let visible_ids: Vec<u64> = dl_hidden.items.iter().map(|i| i.node_id.0).collect();
        assert_eq!(visible_ids, vec![2, 1, 3]); // Only Torso + Arms remain visible

        // Undo restores Head, Eyes, and Hair Crest cleanly
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "cmd-undo-hide".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::Undo,
        })
        .unwrap();
        assert_eq!(doc.evaluate_draw_list().unwrap().items.len(), 6);

        // Opacity propagates from parent (Head = 0.5) to child (Eyes = 1.0 -> effective 0.5)
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "cmd-head-opacity".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::SetNodeOpacity {
                node_id: NodeId(4),
                opacity: 0.5,
            },
        })
        .unwrap();
        let dl_op = doc.evaluate_draw_list().unwrap();
        let eyes_item = dl_op.items.iter().find(|i| i.node_id == NodeId(6)).unwrap();
        assert!((eyes_item.opacity - 0.5).abs() <= GEOMETRY_TOLERANCE);

        // Indirect cycle rejection: reparenting Torso (1) under Hair Crest (5, grandchild of Torso) MUST fail atomically!
        let rev_before = doc.document_revision();
        let cycle_err = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "cmd-bad-cycle".to_string(),
                project_id: project_id.clone(),
                base_revision: rev_before,
                actor: CommandActor::mcp_agent("MCP Agent"),
                payload: CommandPayload::ReparentNode {
                    node_id: NodeId(1),
                    parent_id: Some(NodeId(5)),
                },
            })
            .unwrap_err();
        assert_eq!(cycle_err.code, CommandErrorCode::ValidationError);
        assert_eq!(doc.document_revision(), rev_before);
        assert_eq!(doc.node(NodeId(1)).unwrap().parent_id, None);
    }

    #[test]
    fn native_hayat_format_roundtrip_preserves_stable_ids_and_recovers_from_corrupt_files() {
        let mut doc = fixtures::coral_puppet_fixture().unwrap();
        let project_id = doc.project_id().to_string();

        // Apply edits: parameter default, draw order, visibility, and texture replacement
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "cmd-rt-1".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::SetParameterDefault {
                param_id: ParamId(2),
                default_value: 0.65,
            },
        })
        .unwrap();
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "cmd-rt-2".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::SetNodeDrawOrder {
                node_id: NodeId(2),
                draw_order: 35,
            },
        })
        .unwrap();
        let custom_rgba = vec![255, 107, 120, 255, 56, 217, 210, 255, 255, 209, 102, 255, 155, 114, 242, 255];
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "cmd-rt-3".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::ReplaceTexture {
                texture_id: TextureId(2),
                width: 2,
                height: 2,
                straight_srgb_rgba: custom_rgba.clone(),
            },
        })
        .unwrap();

        let saved_json = doc.to_hayat_json().expect("serialization must succeed");
        let loaded = CoreDocument::from_hayat_json(&saved_json).expect("round-trip load must succeed");

        assert_eq!(loaded.project_id(), doc.project_id());
        assert_eq!(loaded.document_revision(), doc.document_revision());
        assert_eq!(loaded.scene_nodes_summary(), doc.scene_nodes_summary());
        assert_eq!(loaded.parameter_snapshots(), doc.parameter_snapshots());
        assert_eq!(
            loaded.texture(TextureId(2)).unwrap().straight_srgb_rgba,
            custom_rgba
        );
        assert_eq!(
            loaded.evaluate_draw_list().unwrap(),
            doc.evaluate_draw_list().unwrap()
        );

        // Recovery tests: malformed JSON, wrong magic, unsupported version, and cyclic hierarchy
        assert!(matches!(
            CoreDocument::from_hayat_json("{not valid json"),
            Err(CoreError::InvalidFormat { .. })
        ));

        let wrong_magic = saved_json.replace(HAYAT_FORMAT_MAGIC, "UNKNOWN_APP");
        assert!(matches!(
            CoreDocument::from_hayat_json(&wrong_magic),
            Err(CoreError::InvalidFormat { .. })
        ));

        let wrong_version = saved_json.replace("\"format_version\":1", "\"format_version\":99");
        assert!(matches!(
            CoreDocument::from_hayat_json(&wrong_version),
            Err(CoreError::UnsupportedFormatVersion { version: 99, expected: 1 })
        ));

        // Inject a cycle directly into JSON (Node 1 -> parent 5, where 5 -> 4 -> 1)
        let mut parsed: HayatProjectFileV1 = serde_json::from_str(&saved_json).unwrap();
        parsed.nodes.iter_mut().find(|n| n.id == NodeId(1)).unwrap().parent_id = Some(NodeId(5));
        let cyclic_json = serde_json::to_string(&parsed).unwrap();
        assert!(matches!(
            CoreDocument::from_hayat_json(&cyclic_json),
            Err(CoreError::HierarchyCycle { .. })
        ));
    }

    #[test]
    fn slice05_auto_mesher_prunes_empty_alpha_preserves_parameter_and_is_undoable() {
        let mut doc = fixtures::coral_puppet_fixture().unwrap();
        let project_id = doc.project_id().to_string();

        // Hair Crest (NodeId 5) starts as a full 3x3 grid (16 vertices, 18 triangles)
        let before_mesh = doc.mesh(MeshId(5)).unwrap().clone();
        assert_eq!(before_mesh.positions.len(), 16);

        // Run alpha-contour auto-mesh at density 8 -> should prune empty corners and stay valid CCW
        let res = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "s05-automesh-hair".to_string(),
                project_id: project_id.clone(),
                base_revision: doc.document_revision(),
                actor: CommandActor::human("Human"),
                payload: CommandPayload::AutoMeshNode {
                    node_id: NodeId(5),
                    density: 8,
                    alpha_threshold: 12,
                    padding_px: 2,
                },
            })
            .unwrap();
        assert!(res.summary.contains("pruned"));
        let after_mesh = doc.mesh(MeshId(5)).unwrap().clone();
        assert!(after_mesh.validate().is_ok());
        assert_ne!(after_mesh.positions.len(), before_mesh.positions.len());

        // Hair Sway (ParamId 1, bound to Hair Crest node 5) must still evaluate cleanly after remapping
        let dl_neutral = doc.evaluate_draw_list().unwrap();
        let hair_neutral = dl_neutral
            .items
            .iter()
            .find(|i| i.node_id == NodeId(5))
            .unwrap()
            .positions
            .clone();
        doc.set_parameter_preview(ParamId(1), 1.0).unwrap();
        let dl_swayed = doc.evaluate_draw_list().unwrap();
        let hair_swayed = dl_swayed
            .items
            .iter()
            .find(|i| i.node_id == NodeId(5))
            .unwrap()
            .positions
            .clone();
        let max_shift = hair_neutral
            .chunks_exact(2)
            .zip(hair_swayed.chunks_exact(2))
            .map(|(a, b)| (a[0] - b[0]).hypot(a[1] - b[1]))
            .fold(0.0f32, f32::max);
        assert!(
            max_shift > 0.08,
            "Hair Sway deformation should remain active after auto-meshing (shift={max_shift})"
        );
        doc.discard_parameter_preview(ParamId(1)).unwrap();

        // Undo restores the exact original 16-vertex rest mesh cleanly
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s05-undo-automesh".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::Undo,
        })
        .unwrap();
        assert_eq!(doc.mesh(MeshId(5)).unwrap().positions.len(), 16);

        // Import a brand-new PNG part layer atomically + undo
        let mut rgba = vec![0u8; 32 * 32 * 4];
        for y in 6..26 {
            for x in 6..26 {
                let idx = (y * 32 + x) * 4;
                rgba[idx] = 255;
                rgba[idx + 1] = 107;
                rgba[idx + 2] = 120;
                rgba[idx + 3] = 255;
            }
        }
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s05-import-badge".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::ImportPartLayer {
                name: "Accessory Badge".to_string(),
                parent_id: Some(NodeId(1)),
                draw_order: 35,
                width: 32,
                height: 32,
                position: [0.2, 0.1],
                target_width: 0.4,
                opacity: 1.0,
                visible: true,
                auto_mesh_density: 5,
                straight_srgb_rgba: rgba,
            },
        })
        .unwrap();
        assert_eq!(doc.scene_nodes_summary().len(), 7);
        assert_eq!(doc.evaluate_draw_list().unwrap().items.len(), 7);

        // Undo removes the newly imported part completely
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s05-undo-import".to_string(),
            project_id,
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::Undo,
        })
        .unwrap();
        assert_eq!(doc.scene_nodes_summary().len(), 6);
    }

    #[test]
    fn slice05_binary_psd_import_decodes_rle_layers_reports_losses_and_rejects_malformed() {
        let psd_bytes = build_sample_psd_bytes();
        let (doc, report) =
            CoreDocument::from_psd_bytes(&psd_bytes, "Sample Emblem.psd", 6).unwrap();

        assert_eq!(report.source_width, 256);
        assert_eq!(report.source_height, 256);
        assert_eq!(report.total_layers_seen, 5);
        assert_eq!(report.imported_parts, 4);
        assert_eq!(report.skipped_layers, 1);

        assert!(
            report
                .losses
                .iter()
                .any(|l| l.kind == "blend_mode_fallback" && l.layer_name == "Multiply Rim Shade"),
            "Expected blend_mode_fallback loss report, got {:?}",
            report.losses
        );
        assert!(
            report
                .losses
                .iter()
                .any(|l| l.kind == "empty_layer_skipped" && l.layer_name == "Empty Guide Layer"),
            "Expected empty_layer_skipped loss report, got {:?}",
            report.losses
        );

        let dl = doc.evaluate_draw_list().unwrap();
        assert_eq!(dl.items.len(), 4);
        assert_eq!(dl.items[0].node_name, "Navy Crest Base");
        assert_eq!(dl.items[3].node_name, "Lagoon Star");
        for item in &dl.items {
            assert!(item.rest_signed_area > 0.0);
        }

        // Malformed / truncated / wrong-signature PSDs rejected cleanly
        assert!(matches!(
            CoreDocument::from_psd_bytes(b"NOT_A_PSD", "bad.psd", 6),
            Err(CoreError::InvalidPsd { .. })
        ));
        assert!(matches!(
            CoreDocument::from_psd_bytes(&psd_bytes[..32], "trunc.psd", 6),
            Err(CoreError::InvalidPsd { .. })
        ));
    }

    #[test]
    fn slice06_parameter_2d_bilinear_transform_and_mesh_deformers_with_hayat_roundtrip() {
        let mut doc = fixtures::coral_puppet_fixture().expect("coral-puppet valid");
        let project_id = doc.project_id().to_string();

        // Living Coral Puppet ships with Head Angle XY (Param2DId 1) bound to Head (4), Hair Crest (5), Eyes (6)
        let snaps = doc.parameter_2d_snapshots();
        assert_eq!(snaps.len(), 1);
        assert_eq!(snaps[0].param_id, 1);
        assert_eq!(snaps[0].name, "Head Angle XY");
        assert_eq!(snaps[0].x_knots, vec![-1.0, 0.0, 1.0]);
        assert_eq!(snaps[0].y_knots, vec![-1.0, 0.0, 1.0]);
        assert_eq!(snaps[0].bound_node_ids, vec![4, 5, 6]);

        let neutral_head = transform_point_2d(doc.compute_world_matrix(NodeId(4)).unwrap(), [0.0, 0.0]);
        let neutral_eyes = transform_point_2d(doc.compute_world_matrix(NodeId(6)).unwrap(), [0.0, 0.0]);
        let neutral_hair = doc
            .evaluate_draw_list()
            .unwrap()
            .items
            .into_iter()
            .find(|i| i.node_id == NodeId(5))
            .unwrap()
            .positions;

        // Transient preview at diagonal (+0.5, +0.5) must NOT bump revision and must move Head, Eyes (2.5D parallax), and warp Hair Crest
        let rev_before = doc.document_revision();
        let preview = doc.set_parameter_2d_preview(Param2DId(1), 0.5, 0.5).unwrap();
        assert!(preview.is_preview_active);
        assert!((preview.effective_x - 0.5).abs() <= GEOMETRY_TOLERANCE);
        assert!((preview.effective_y - 0.5).abs() <= GEOMETRY_TOLERANCE);
        assert_eq!(doc.document_revision(), rev_before);

        let turned_head = transform_point_2d(doc.compute_world_matrix(NodeId(4)).unwrap(), [0.0, 0.0]);
        let turned_eyes = transform_point_2d(doc.compute_world_matrix(NodeId(6)).unwrap(), [0.0, 0.0]);
        assert!(turned_head[0] > neutral_head[0] + 0.02);
        assert!(turned_head[1] > neutral_head[1] + 0.01);
        // Eyes shift further in X than Head due to 2.5D parallax child deformer
        assert!((turned_eyes[0] - neutral_eyes[0]) > (turned_head[0] - neutral_head[0]) + 0.03);

        let turned_hair = doc
            .evaluate_draw_list()
            .unwrap()
            .items
            .into_iter()
            .find(|i| i.node_id == NodeId(5))
            .unwrap()
            .positions;
        let max_hair_shift = neutral_hair
            .chunks_exact(2)
            .zip(turned_hair.chunks_exact(2))
            .map(|(a, b)| (a[0] - b[0]).hypot(a[1] - b[1]))
            .fold(0.0f32, f32::max);
        assert!(max_hair_shift > 0.05);

        // Commit preview as persisted default via canonical command + round-trip .hayat JSON
        let res = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "s06-commit-2d".to_string(),
                project_id: project_id.clone(),
                base_revision: doc.document_revision(),
                actor: CommandActor::human("Human"),
                payload: CommandPayload::CommitParameter2DDefault {
                    param_id: Param2DId(1),
                },
            })
            .unwrap();
        assert_eq!(res.revision_after, rev_before + 1);

        let saved_json = doc.to_hayat_json().unwrap();
        let loaded = CoreDocument::from_hayat_json(&saved_json).unwrap();
        assert_eq!(loaded.parameter_2d_snapshots(), doc.parameter_2d_snapshots());
        assert_eq!(
            loaded.evaluate_draw_list().unwrap(),
            doc.evaluate_draw_list().unwrap()
        );

        // Auto-meshing Hair Crest (Node 5) remaps 2D mesh bindings seamlessly without validation errors
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s06-automesh-hair-with-2d".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::AutoMeshNode {
                node_id: NodeId(5),
                density: 7,
                alpha_threshold: 12,
                padding_px: 2,
            },
        })
        .unwrap();
        assert!(doc.evaluate_draw_list().is_ok());

        // Undo auto-mesh + undo 2D default commit restores neutral (0, 0)
        for idx in 0..2 {
            doc.apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: format!("s06-undo-{idx}"),
                project_id: project_id.clone(),
                base_revision: doc.document_revision(),
                actor: CommandActor::human("Human"),
                payload: CommandPayload::Undo,
            })
            .unwrap();
        }
        let restored = doc.parameter_2d_snapshot(Param2DId(1)).unwrap();
        assert!((restored.default_x - 0.0).abs() <= GEOMETRY_TOLERANCE);
        assert!((restored.default_y - 0.0).abs() <= GEOMETRY_TOLERANCE);
    }

    #[test]
    fn slice06_direct_vertex_sculpting_keyform_rest_validation_and_undo() {
        let mut doc = fixtures::coral_puppet_fixture().expect("coral-puppet valid");
        let project_id = doc.project_id().to_string();

        // Pick top-left vertex of Hair Crest (NodeId 5) using its evaluated world coordinates
        let dl0 = doc.evaluate_draw_list().unwrap();
        let hair0 = dl0.items.iter().find(|i| i.node_id == NodeId(5)).unwrap();
        let target_v = 12usize;
        let orig_world = [hair0.positions[target_v * 2], hair0.positions[target_v * 2 + 1]];

        let picked = doc
            .pick_vertex_at_world(NodeId(5), [orig_world[0] + 0.01, orig_world[1] - 0.01], 0.08)
            .unwrap();
        assert_eq!(picked, Some(target_v));

        // 1. Keyform sculpting: activate Hair Sway (ParamId 1) at +0.6, preview drag, then commit sculpt
        doc.set_parameter_preview(ParamId(1), 0.6).unwrap();
        let desired_world = [orig_world[0] + 0.14, orig_world[1] + 0.09];
        doc.set_sculpt_preview_vertex(NodeId(5), target_v, desired_world)
            .unwrap();
        let dl_prev = doc.evaluate_draw_list().unwrap();
        let hair_prev = dl_prev.items.iter().find(|i| i.node_id == NodeId(5)).unwrap();
        assert_vec2_close(
            [hair_prev.positions[target_v * 2], hair_prev.positions[target_v * 2 + 1]],
            desired_world,
        );

        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s06-sculpt-keyform".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::SculptMeshVertices {
                node_id: NodeId(5),
                param_id: Some(ParamId(1)),
                edits: vec![VertexSculptEdit {
                    vertex_index: target_v,
                    world_position: desired_world,
                }],
            },
        })
        .unwrap();

        // At Hair Sway = +0.6, the evaluated world vertex must now match desired_world exactly
        let dl_sculpted = doc.evaluate_draw_list().unwrap();
        let hair_sculpted = dl_sculpted
            .items
            .iter()
            .find(|i| i.node_id == NodeId(5))
            .unwrap();
        assert_vec2_close(
            [
                hair_sculpted.positions[target_v * 2],
                hair_sculpted.positions[target_v * 2 + 1],
            ],
            desired_world,
        );
        // And a new keyform at +0.6 was persisted without altering rest mesh positions
        let sway_snap = doc.parameter_snapshot(ParamId(1)).unwrap();
        assert!(sway_snap.keyform_values.iter().any(|k| (*k - 0.6).abs() < 1e-4));

        // Undo removes the sculpted keyform cleanly
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s06-undo-sculpt-kf".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::Undo,
        })
        .unwrap();
        assert!(!doc
            .parameter_snapshot(ParamId(1))
            .unwrap()
            .keyform_values
            .iter()
            .any(|k| (*k - 0.6).abs() < 1e-4));

        // 2. Rest-mesh sculpting on Left Arm (NodeId 2, no bound 1D parameter)
        let dl_arm0 = doc.evaluate_draw_list().unwrap();
        let arm0 = dl_arm0.items.iter().find(|i| i.node_id == NodeId(2)).unwrap();
        let arm_v0 = [arm0.positions[0], arm0.positions[1]];
        let arm_target = [arm_v0[0] - 0.08, arm_v0[1] - 0.05];
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s06-sculpt-rest".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::mcp_agent("MCP Agent"),
            payload: CommandPayload::SculptMeshVertices {
                node_id: NodeId(2),
                param_id: None,
                edits: vec![VertexSculptEdit {
                    vertex_index: 0,
                    world_position: arm_target,
                }],
            },
        })
        .unwrap();
        let dl_arm1 = doc.evaluate_draw_list().unwrap();
        let arm1 = dl_arm1.items.iter().find(|i| i.node_id == NodeId(2)).unwrap();
        assert_vec2_close([arm1.positions[0], arm1.positions[1]], arm_target);

        // 3. Attempting to fold/invert a rest-mesh triangle is rejected atomically (CCW invariant!)
        let rev_before_bad = doc.document_revision();
        let bad_fold = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "s06-sculpt-invert".to_string(),
                project_id,
                base_revision: rev_before_bad,
                actor: CommandActor::human("Human"),
                payload: CommandPayload::SculptMeshVertices {
                    node_id: NodeId(2),
                    param_id: None,
                    edits: vec![VertexSculptEdit {
                        vertex_index: 0,
                        world_position: [arm_v0[0] + 10.0, arm_v0[1] + 10.0],
                    }],
                },
            })
            .unwrap_err();
        assert_eq!(bad_fold.code, CommandErrorCode::ValidationError);
        assert_eq!(doc.document_revision(), rev_before_bad);
    }

    #[test]
    fn slice07_spring_physics_secondary_motion_settles_clamps_and_roundtrips_hayat() {
        let mut doc = fixtures::coral_puppet_fixture().expect("coral-puppet valid");
        let project_id = doc.project_id().to_string();

        // Initially settled at rest with zero hair sway offset
        assert!(doc.is_physics_settled());
        let initial_rigs = doc.physics_rig_snapshots();
        assert_eq!(initial_rigs.len(), 1);
        assert_eq!(initial_rigs[0].name, "Hair Inertia Spring");
        assert!(initial_rigs[0].current_output.abs() <= GEOMETRY_TOLERANCE);

        // Rapidly turn Head Angle X to +0.9 -> physics wakes up and produces inertia lag followed by damped settle
        let rev_before = doc.document_revision();
        doc.set_parameter_2d_preview(Param2DId(1), 0.9, 0.0).unwrap();
        assert!(!doc.is_physics_settled());

        // Step once (16ms): velocity impulse pulls hair negatively (inertia lag!) without bumping revision
        doc.step_simulation(1.0 / 60.0, false).unwrap();
        assert_eq!(doc.document_revision(), rev_before);
        let after_impulse = doc.physics_rig_snapshot(PhysicsRigId(1)).unwrap();
        assert!(
            after_impulse.current_output < -0.005,
            "Expected negative inertia lag on rapid positive head turn, got {}",
            after_impulse.current_output
        );
        // Effective Hair Sway parameter reflects the additive physics output directly
        let hair_sway = doc.parameter_snapshot(ParamId(1)).unwrap();
        assert!((hair_sway.effective_value - after_impulse.current_output).abs() <= 1e-4);

        // Step 240 frames (4 seconds) -> spring must settle smoothly to exact steady target (0.9 * 0.28 = 0.252)
        for _ in 0..240 {
            doc.step_simulation(1.0 / 60.0, false).unwrap();
        }
        assert!(doc.is_physics_settled());
        let settled = doc.physics_rig_snapshot(PhysicsRigId(1)).unwrap();
        assert!(
            (settled.current_output - 0.9 * 0.28).abs() <= 1e-3,
            "Expected settled output ~0.252, got {}",
            settled.current_output
        );

        // Canonical command tunes physics stiffness/damping, round-trips in .hayat JSON, and undoes cleanly
        let tune_res = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "s07-tune-physics".to_string(),
                project_id: project_id.clone(),
                base_revision: doc.document_revision(),
                actor: CommandActor::human("Human"),
                payload: CommandPayload::SetPhysicsRigConfig {
                    rig_id: PhysicsRigId(1),
                    enabled: true,
                    stiffness: 80.0,
                    damping: 9.5,
                    input_gain: 0.35,
                    velocity_gain: 0.45,
                },
            })
            .unwrap();
        assert_eq!(tune_res.revision_after, rev_before + 1);

        let saved_json = doc.to_hayat_json().unwrap();
        let loaded = CoreDocument::from_hayat_json(&saved_json).unwrap();
        let loaded_rig = loaded.physics_rig_snapshot(PhysicsRigId(1)).unwrap();
        assert!((loaded_rig.stiffness - 80.0).abs() <= GEOMETRY_TOLERANCE);
        assert!((loaded_rig.damping - 9.5).abs() <= GEOMETRY_TOLERANCE);

        // Invalid out-of-range stiffness is rejected atomically
        let bad = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "s07-bad-stiffness".to_string(),
                project_id: project_id.clone(),
                base_revision: doc.document_revision(),
                actor: CommandActor::mcp_agent("MCP Agent"),
                payload: CommandPayload::SetPhysicsRigConfig {
                    rig_id: PhysicsRigId(1),
                    enabled: true,
                    stiffness: 9999.0,
                    damping: 8.0,
                    input_gain: 0.3,
                    velocity_gain: 0.3,
                },
            })
            .unwrap_err();
        assert_eq!(bad.code, CommandErrorCode::ValidationError);

        // Undo restores original stiffness (46.0)
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s07-undo-tune".to_string(),
            project_id,
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::Undo,
        })
        .unwrap();
        assert!((doc.physics_rig_snapshot(PhysicsRigId(1)).unwrap().stiffness - 46.0).abs() <= GEOMETRY_TOLERANCE);
    }

    #[test]
    fn slice07_timeline_playback_keyframe_authoring_undo_and_physics_coupling() {
        let mut doc = fixtures::coral_puppet_fixture().expect("coral-puppet valid");
        let project_id = doc.project_id().to_string();
        let rev0 = doc.document_revision();

        let tl0 = doc.timeline_snapshot().expect("fixture has default animation clip");
        assert_eq!(tl0.name, "Idle Look & Blink");
        assert_eq!(tl0.tracks.len(), 4);
        assert!(!tl0.timeline_active);

        // Scrub to t=1.60s (peak of Blink track) without bumping document_revision
        let tl_blink = doc.scrub_timeline(1.60).unwrap();
        assert!(tl_blink.timeline_active);
        assert_eq!(doc.document_revision(), rev0);
        let blink_snap = doc.parameter_snapshot(ParamId(2)).unwrap();
        assert!((blink_snap.effective_value - 1.0).abs() <= 1e-3);

        // Step playback from t=0.0s for 0.6s -> Head Angle X moves AND Hair Inertia Spring responds!
        doc.scrub_timeline(0.0).unwrap();
        doc.reset_physics();
        for _ in 0..36 {
            doc.step_simulation(1.0 / 60.0, true).unwrap();
        }
        assert_eq!(doc.document_revision(), rev0);
        let tl_mid = doc.timeline_snapshot().unwrap();
        assert!((tl_mid.current_time - 0.6).abs() <= 0.02);
        let head_xy = doc.effective_parameter_2d_value(Param2DId(1)).unwrap();
        assert!(head_xy[0] > 0.3, "Expected animated Head Angle X > 0.3 at 0.6s, got {}", head_xy[0]);
        let hair_phys = doc.physics_rig_snapshot(PhysicsRigId(1)).unwrap();
        assert!(
            hair_phys.current_output.abs() > 0.01,
            "Expected timeline Head Angle X to drive Hair Inertia Spring, got {}",
            hair_phys.current_output
        );

        // Author a new keyframe via canonical command, verify evaluation, .hayat round-trip, delete & undo
        let before_kf_count = doc
            .timeline_snapshot()
            .unwrap()
            .tracks
            .iter()
            .find(|t| t.id == "head_x")
            .unwrap()
            .keyframes
            .len();

        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s07-add-kf".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::mcp_agent("MCP Agent"),
            payload: CommandPayload::UpsertTimelineKeyframe {
                clip_id: ClipId(1),
                track_id: "head_x".to_string(),
                time: 2.5,
                value: 0.95,
                easing: TimelineEasing::EaseInOut,
            },
        })
        .unwrap();

        let after_kf_count = doc
            .timeline_snapshot()
            .unwrap()
            .tracks
            .iter()
            .find(|t| t.id == "head_x")
            .unwrap()
            .keyframes
            .len();
        assert_eq!(after_kf_count, before_kf_count + 1);
        doc.scrub_timeline(2.5).unwrap();
        assert!((doc.effective_parameter_2d_value(Param2DId(1)).unwrap()[0] - 0.95).abs() <= 1e-3);

        // .hayat JSON round-trip preserves the authored keyframe
        let json = doc.to_hayat_json().unwrap();
        let mut loaded = CoreDocument::from_hayat_json(&json).unwrap();
        loaded.scrub_timeline(2.5).unwrap();
        assert!((loaded.effective_parameter_2d_value(Param2DId(1)).unwrap()[0] - 0.95).abs() <= 1e-3);

        // Delete the keyframe via canonical command
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s07-del-kf".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::DeleteTimelineKeyframe {
                clip_id: ClipId(1),
                track_id: "head_x".to_string(),
                time: 2.5,
            },
        })
        .unwrap();
        assert_eq!(
            doc.timeline_snapshot()
                .unwrap()
                .tracks
                .iter()
                .find(|t| t.id == "head_x")
                .unwrap()
                .keyframes
                .len(),
            before_kf_count
        );

        // Undo restores the deleted keyframe cleanly
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s07-undo-del-kf".to_string(),
            project_id,
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::Undo,
        })
        .unwrap();
        assert_eq!(
            doc.timeline_snapshot()
                .unwrap()
                .tracks
                .iter()
                .find(|t| t.id == "head_x")
                .unwrap()
                .keyframes
                .len(),
            before_kf_count + 1
        );
    }

    #[test]
    fn live_opacity_and_physics_previews_update_without_bumping_revision_and_head_xy_keeps_eyes_above_smile() {
        let mut doc = fixtures::coral_puppet_fixture().unwrap();
        let rev0 = doc.document_revision();

        // 1. Live opacity preview updates DrawList immediately without mutating persisted node or revision
        doc.set_node_opacity_preview(NodeId(1), 0.35).unwrap();
        assert_eq!(doc.document_revision(), rev0);
        let dl_prev = doc.evaluate_draw_list().unwrap();
        let torso_item = dl_prev.items.iter().find(|i| i.node_id == NodeId(1)).unwrap();
        assert!((torso_item.opacity - 0.35).abs() <= 1e-5);
        // Child Head inherits Torso preview opacity multiplicatively
        let head_item = dl_prev.items.iter().find(|i| i.node_id == NodeId(4)).unwrap();
        assert!((head_item.opacity - 0.35).abs() <= 1e-5);
        // Persisted summary opacity remains 1.0 until committed
        let torso_summary = doc
            .scene_nodes_summary()
            .into_iter()
            .find(|n| n.node_id == 1)
            .unwrap();
        assert!((torso_summary.opacity - 1.0).abs() <= 1e-5);

        doc.clear_node_opacity_preview(NodeId(1));
        let dl_restored = doc.evaluate_draw_list().unwrap();
        let torso_restored = dl_restored
            .items
            .iter()
            .find(|i| i.node_id == NodeId(1))
            .unwrap();
        assert!((torso_restored.opacity - 1.0).abs() <= 1e-5);

        // 2. Live physics rig preview updates snapshot & simulation without bumping revision
        let phys_prev = doc
            .set_physics_rig_preview(PhysicsRigId(1), true, 92.0, 3.4, 0.55, 0.72)
            .unwrap();
        assert_eq!(doc.document_revision(), rev0);
        assert!((phys_prev.stiffness - 92.0).abs() <= 1e-4);
        assert!((phys_prev.input_gain - 0.55).abs() <= 1e-4);
        doc.clear_physics_rig_preview(PhysicsRigId(1));
        let phys_after = doc.physics_rig_snapshot(PhysicsRigId(1)).unwrap();
        assert!((phys_after.stiffness - 46.0).abs() <= 1e-4);

        // 3. Head Angle XY at extreme (-1.0, -1.0): Head warps cohesively with Eyes so Eyes
        // stay cleanly above the painted smile (Head local row y=0.22) with positive mesh areas
        doc.set_parameter_2d_preview(Param2DId(1), -1.0, -1.0).unwrap();
        let dl_extreme = doc.evaluate_draw_list().unwrap();
        let head_extreme = dl_extreme.items.iter().find(|i| i.node_id == NodeId(4)).unwrap();
        let eyes_extreme = dl_extreme.items.iter().find(|i| i.node_id == NodeId(6)).unwrap();
        assert!(head_extreme.evaluated_signed_area > 0.5);
        assert!(eyes_extreme.evaluated_signed_area > 0.1);

        // Head inner smile row (vertices 5 & 6 in 4x4 grid, local y=0.22) average world Y
        let smile_y = 0.5 * (head_extreme.positions[5 * 2 + 1] + head_extreme.positions[6 * 2 + 1]);
        // Eyes center world Y (average of all 16 vertices)
        let eyes_center_y = eyes_extreme
            .positions
            .chunks_exact(2)
            .map(|p| p[1])
            .sum::<f32>()
            / (eyes_extreme.positions.len() as f32 / 2.0);
        // Eyes center must remain well above the smile row even at full downward turn (-1, -1)
        assert!(
            eyes_center_y > smile_y + 0.11,
            "eyes_center_y ({eyes_center_y}) must stay above smile_y ({smile_y})"
        );
    }

    #[test]
    fn slice08_runtime_bundle_export_prunes_orphans_and_roundtrips_cleanly() {
        let mut doc = fixtures::coral_puppet_fixture().unwrap();
        // Add an unreferenced orphan texture and mesh to verify runtime export prunes them
        doc.add_texture(TextureAsset::new(TextureId(99), 2, 2, vec![255; 16]).unwrap())
            .unwrap();
        doc.add_mesh(
            MeshRestData::new(
                MeshId(99),
                vec![[0.0, 0.0], [1.0, 0.0], [1.0, 1.0]],
                vec![[0.0, 1.0], [1.0, 1.0], [1.0, 0.0]],
                vec![0, 1, 2],
            )
            .unwrap(),
        )
        .unwrap();

        let stats = doc.runtime_export_stats();
        assert_eq!(stats.part_count, 6);
        assert_eq!(stats.texture_count, 6);
        assert_eq!(stats.mesh_count, 6);
        assert_eq!(stats.pruned_textures, 1);
        assert_eq!(stats.pruned_meshes, 1);
        assert_eq!(stats.parameter_1d_count, 3);
        assert_eq!(stats.parameter_2d_count, 1);
        assert_eq!(stats.physics_rig_count, 1);
        assert_eq!(stats.clip_count, 1);

        let bundle_json = doc.to_runtime_bundle_json().unwrap();
        let parsed: HayatRuntimeBundleV1 = serde_json::from_str(&bundle_json).unwrap();
        assert_eq!(parsed.magic, HAYAT_RUNTIME_MAGIC);
        assert_eq!(parsed.format_version, HAYAT_RUNTIME_VERSION);
        assert_eq!(parsed.textures.len(), 6);
        assert_eq!(parsed.meshes.len(), 6);

        let mut loaded = CoreDocument::from_runtime_bundle_json(&bundle_json).unwrap();
        assert_eq!(loaded.runtime_export_stats().pruned_textures, 0);
        assert_eq!(loaded.runtime_export_stats().pruned_meshes, 0);
        assert_eq!(
            loaded.evaluate_draw_list().unwrap(),
            doc.evaluate_draw_list().unwrap()
        );
        // Playable timeline & spring physics survive runtime bundle round-trip
        loaded.step_simulation(0.05, true).unwrap();
        assert!(loaded.timeline_snapshot().unwrap().current_time > 0.04);

        // Wrong magic is rejected cleanly
        let bad_magic = bundle_json.replace(HAYAT_RUNTIME_MAGIC, "WRONG_MAGIC");
        assert!(CoreDocument::from_runtime_bundle_json(&bad_magic).is_err());
    }

    #[test]
    fn slice09_clipping_masks_and_blend_modes_commands_undo_and_roundtrip() {
        // 1. Conformance fixture emits visible items + hidden mask_only_items
        let mut doc = fixtures::clipping_mask_and_blend_fixture().expect("slice09 fixture valid");
        let dl = doc.evaluate_draw_list().unwrap();
        assert_eq!(dl.items.len(), 7); // Node 4 is hidden!
        assert_eq!(dl.mask_only_items.len(), 1);
        assert_eq!(dl.mask_only_items[0].node_id, NodeId(4));

        let clipped = dl.items.iter().find(|i| i.node_id == NodeId(3)).unwrap();
        assert_eq!(clipped.mask_mode, MaskMode::Mask);
        assert_eq!(clipped.mask_source_ids, vec![NodeId(2)]);
        let cutout = dl.items.iter().find(|i| i.node_id == NodeId(5)).unwrap();
        assert_eq!(cutout.mask_mode, MaskMode::DodgeMask);
        assert_eq!(cutout.mask_source_ids, vec![NodeId(4)]);
        assert_eq!(
            dl.items.iter().find(|i| i.node_id == NodeId(6)).unwrap().blend_mode,
            BlendMode::Multiply
        );
        assert_eq!(
            dl.items.iter().find(|i| i.node_id == NodeId(7)).unwrap().blend_mode,
            BlendMode::Screen
        );
        assert_eq!(
            dl.items.iter().find(|i| i.node_id == NodeId(8)).unwrap().blend_mode,
            BlendMode::Additive
        );

        // 2. Canonical commands update blend mode & masking atomically and support Undo/Redo
        let project_id = doc.project_id().to_string();
        let rev0 = doc.document_revision();
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s09-blend-1".to_string(),
            project_id: project_id.clone(),
            base_revision: rev0,
            actor: CommandActor::human("Human"),
            payload: CommandPayload::SetNodeBlendMode {
                node_id: NodeId(3),
                blend_mode: BlendMode::Screen,
            },
        })
        .unwrap();
        assert_eq!(doc.node(NodeId(3)).unwrap().blend_mode, BlendMode::Screen);

        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s09-mask-1".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::mcp_agent("MCP Agent"),
            payload: CommandPayload::SetNodeMasking {
                node_id: NodeId(3),
                mask_mode: MaskMode::DodgeMask,
                mask_threshold: 0.35,
                mask_source_ids: vec![NodeId(2), NodeId(4), NodeId(2)], // duplicate deduplicated
            },
        })
        .unwrap();
        let node3 = doc.node(NodeId(3)).unwrap();
        assert_eq!(node3.mask_mode, MaskMode::DodgeMask);
        assert!((node3.mask_threshold - 0.35).abs() <= 1e-5);
        assert_eq!(node3.mask_source_ids, vec![NodeId(2), NodeId(4)]);

        // 3. Self-masking, unknown mask source, and out-of-range threshold are rejected atomically
        let rev_before_bad = doc.document_revision();
        let self_err = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "s09-bad-self".to_string(),
                project_id: project_id.clone(),
                base_revision: rev_before_bad,
                actor: CommandActor::human("Human"),
                payload: CommandPayload::SetNodeMasking {
                    node_id: NodeId(3),
                    mask_mode: MaskMode::Mask,
                    mask_threshold: 0.5,
                    mask_source_ids: vec![NodeId(3)],
                },
            })
            .unwrap_err();
        assert_eq!(self_err.code, CommandErrorCode::ValidationError);

        let unknown_err = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "s09-bad-unknown".to_string(),
                project_id: project_id.clone(),
                base_revision: rev_before_bad,
                actor: CommandActor::human("Human"),
                payload: CommandPayload::SetNodeMasking {
                    node_id: NodeId(3),
                    mask_mode: MaskMode::Mask,
                    mask_threshold: 0.5,
                    mask_source_ids: vec![NodeId(999)],
                },
            })
            .unwrap_err();
        assert_eq!(unknown_err.code, CommandErrorCode::UnknownTarget);

        let thresh_err = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "s09-bad-thresh".to_string(),
                project_id: project_id.clone(),
                base_revision: rev_before_bad,
                actor: CommandActor::human("Human"),
                payload: CommandPayload::SetNodeMasking {
                    node_id: NodeId(3),
                    mask_mode: MaskMode::Mask,
                    mask_threshold: 1.5,
                    mask_source_ids: vec![NodeId(2)],
                },
            })
            .unwrap_err();
        assert_eq!(thresh_err.code, CommandErrorCode::ValidationError);
        assert_eq!(doc.document_revision(), rev_before_bad);

        // 4. Native .hayat v1 and HAYAT2D_RUNTIME v1 round-trips preserve mask & blend modes
        let hayat_json = doc.to_hayat_json().unwrap();
        let loaded_hayat = CoreDocument::from_hayat_json(&hayat_json).unwrap();
        assert_eq!(
            loaded_hayat.evaluate_draw_list().unwrap(),
            doc.evaluate_draw_list().unwrap()
        );

        let runtime_json = doc.to_runtime_bundle_json().unwrap();
        let loaded_runtime = CoreDocument::from_runtime_bundle_json(&runtime_json).unwrap();
        assert_eq!(
            loaded_runtime.evaluate_draw_list().unwrap(),
            doc.evaluate_draw_list().unwrap()
        );

        // 5. Undo reverts masking & blend mode cleanly
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s09-undo-1".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::Undo,
        })
        .unwrap();
        assert_eq!(doc.node(NodeId(3)).unwrap().mask_mode, MaskMode::Mask);
        assert_eq!(doc.node(NodeId(3)).unwrap().mask_source_ids, vec![NodeId(2)]);

        // 6. Coral Puppet default Eyes clipping to Head
        let coral = fixtures::coral_puppet_fixture().unwrap();
        let eyes = coral.node(NodeId(6)).unwrap();
        assert_eq!(eyes.mask_mode, MaskMode::Mask);
        assert_eq!(eyes.mask_source_ids, vec![NodeId(4)]);
    }

    #[test]
    fn slice10_warp_deformer_cages_multi_part_warp_undo_and_roundtrip() {
        let mut doc = fixtures::coral_puppet_fixture().expect("coral-puppet valid");
        let project_id = doc.project_id().to_string();

        // 1. Coral Puppet includes 1 default 3x3 Head & Hair Warp Cage wrapping Head(4), Hair(5), Eyes(6)
        let warps = doc.warp_deformer_snapshots();
        assert_eq!(warps.len(), 1);
        assert_eq!(warps[0].deformer_id, 1);
        assert_eq!(warps[0].cols, 3);
        assert_eq!(warps[0].rows, 3);
        assert_eq!(warps[0].evaluated_points_world.len(), 9);
        assert_eq!(warps[0].target_node_ids, vec![4, 5, 6]);

        let neutral_dl = doc.evaluate_draw_list().unwrap();
        let part_positions = |dl: &DrawList, nid: NodeId| -> Vec<f32> {
            dl.items
                .iter()
                .find(|i| i.node_id == nid)
                .unwrap()
                .positions
                .clone()
        };
        let head_before = part_positions(&neutral_dl, NodeId(4));
        let hair_before = part_positions(&neutral_dl, NodeId(5));
        let eyes_before = part_positions(&neutral_dl, NodeId(6));
        let torso_before = part_positions(&neutral_dl, NodeId(1));

        // 2. Picking top-center handle (index 7) at its exact world position succeeds
        let h7_world = warps[0].evaluated_points_world[7];
        assert_eq!(
            doc.pick_warp_handle_at_world(WarpDeformerId(1), h7_world, 0.08)
                .unwrap(),
            Some(7)
        );

        // 3. Transient preview deforms Head, Hair, and Eyes without bumping revision, leaves Torso untouched
        let rev0 = doc.document_revision();
        let dragged_target = [h7_world[0] + 0.35, h7_world[1] + 0.22];
        doc.set_warp_handle_preview(WarpDeformerId(1), 7, dragged_target)
            .unwrap();
        assert_eq!(doc.document_revision(), rev0);
        let preview_dl = doc.evaluate_draw_list().unwrap();
        let max_delta = |a: &[f32], b: &[f32]| -> f32 {
            a.chunks_exact(2)
                .zip(b.chunks_exact(2))
                .map(|(p, q)| (p[0] - q[0]).hypot(p[1] - q[1]))
                .fold(0.0f32, f32::max)
        };
        assert!(max_delta(&head_before, &part_positions(&preview_dl, NodeId(4))) > 0.12);
        assert!(max_delta(&hair_before, &part_positions(&preview_dl, NodeId(5))) > 0.20);
        assert!(max_delta(&torso_before, &part_positions(&preview_dl, NodeId(1))) <= 1e-6);

        // Center handle (#4, row 1 col 1) sits directly across the face and strongly warps Head, Hair, and Eyes
        let h4_world = warps[0].evaluated_points_world[4];
        doc.set_warp_handle_preview(WarpDeformerId(1), 4, [h4_world[0] + 0.28, h4_world[1] + 0.12])
            .unwrap();
        let center_preview_dl = doc.evaluate_draw_list().unwrap();
        assert!(max_delta(&head_before, &part_positions(&center_preview_dl, NodeId(4))) > 0.15);
        assert!(max_delta(&hair_before, &part_positions(&center_preview_dl, NodeId(5))) > 0.15);
        assert!(max_delta(&eyes_before, &part_positions(&center_preview_dl, NodeId(6))) > 0.18);
        assert!(max_delta(&torso_before, &part_positions(&center_preview_dl, NodeId(1))) <= 1e-6);
        doc.set_warp_handle_preview(WarpDeformerId(1), 7, dragged_target)
            .unwrap();

        // 4. Commit handle warp via canonical command + verify .hayat & HAYAT2D_RUNTIME round-trips
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s10-warp-drag".to_string(),
            project_id: project_id.clone(),
            base_revision: rev0,
            actor: CommandActor::human("Human"),
            payload: CommandPayload::SetWarpDeformerHandles {
                deformer_id: WarpDeformerId(1),
                edits: vec![WarpHandleEdit {
                    handle_index: 7,
                    world_position: dragged_target,
                }],
            },
        })
        .unwrap();
        assert_eq!(doc.document_revision(), rev0 + 1);
        let committed_dl = doc.evaluate_draw_list().unwrap();
        assert_eq!(committed_dl, preview_dl);

        let hayat_json = doc.to_hayat_json().unwrap();
        let loaded_hayat = CoreDocument::from_hayat_json(&hayat_json).unwrap();
        assert_eq!(loaded_hayat.warp_deformer_snapshots(), doc.warp_deformer_snapshots());
        assert_eq!(loaded_hayat.evaluate_draw_list().unwrap(), committed_dl);

        let runtime_json = doc.to_runtime_bundle_json().unwrap();
        let loaded_runtime = CoreDocument::from_runtime_bundle_json(&runtime_json).unwrap();
        assert_eq!(loaded_runtime.runtime_export_stats().warp_deformer_count, 1);
        assert_eq!(loaded_runtime.evaluate_draw_list().unwrap(), committed_dl);

        // 5. Parent hierarchy inheritance: moving Torso (Node 1) moves the cage & warped parts coherently
        let moved_rev = doc.document_revision();
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s10-move-torso".to_string(),
            project_id: project_id.clone(),
            base_revision: moved_rev,
            actor: CommandActor::mcp_agent("MCP Agent"),
            payload: CommandPayload::SetNodeTransform {
                node_id: NodeId(1),
                transform: Transform2D::new([0.4, -0.34], 0.0, [1.0, 1.0]),
            },
        })
        .unwrap();
        let shifted_h7 = doc.warp_deformer_snapshot(WarpDeformerId(1)).unwrap().evaluated_points_world[7];
        assert_vec2_close(shifted_h7, [dragged_target[0] + 0.4, dragged_target[1]]);

        // 6. Reset warp deformer + Undo/Redo + invalid handle index atomic rejection
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s10-reset".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::ResetWarpDeformer {
                deformer_id: WarpDeformerId(1),
            },
        })
        .unwrap();
        let reset_snap = doc.warp_deformer_snapshot(WarpDeformerId(1)).unwrap();
        assert!(reset_snap.base_offsets.iter().all(|o| *o == [0.0, 0.0]));

        // Invalid handle index rejected atomically
        let rev_before_err = doc.document_revision();
        let bad = doc
            .apply_command(CommandEnvelope {
                version: COMMAND_SCHEMA_VERSION,
                command_id: "s10-bad-handle".to_string(),
                project_id: project_id.clone(),
                base_revision: rev_before_err,
                actor: CommandActor::mcp_agent("MCP Agent"),
                payload: CommandPayload::SetWarpDeformerHandles {
                    deformer_id: WarpDeformerId(1),
                    edits: vec![WarpHandleEdit {
                        handle_index: 99,
                        world_position: [0.0, 0.0],
                    }],
                },
            })
            .unwrap_err();
        assert_eq!(bad.code, CommandErrorCode::ValidationError);
        assert_eq!(doc.document_revision(), rev_before_err);

        // Create & delete secondary cage
        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s10-create-2".to_string(),
            project_id: project_id.clone(),
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::CreateWarpDeformer {
                name: "Torso Cage".to_string(),
                parent_node_id: None,
                target_node_ids: vec![NodeId(1)],
                cols: 2,
                rows: 2,
                bounds: None,
            },
        })
        .unwrap();
        assert_eq!(doc.warp_deformer_snapshots().len(), 2);

        doc.apply_command(CommandEnvelope {
            version: COMMAND_SCHEMA_VERSION,
            command_id: "s10-delete-2".to_string(),
            project_id,
            base_revision: doc.document_revision(),
            actor: CommandActor::human("Human"),
            payload: CommandPayload::DeleteWarpDeformer {
                deformer_id: WarpDeformerId(2),
            },
        })
        .unwrap();
        assert_eq!(doc.warp_deformer_snapshots().len(), 1);
    }
}
