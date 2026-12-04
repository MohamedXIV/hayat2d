use crate::ids::{
    ClipId, ExpressionId, MeshId, NodeId, Param2DId, ParamId, PhysicsRigId, TextureId,
    TrackingBindingId, WarpDeformerId,
};
use std::fmt;

#[derive(Debug, Clone, PartialEq)]
pub enum CoreError {
    NonFiniteValue { field: &'static str },
    EmptyMesh { mesh_id: MeshId },
    MismatchedUvCount { mesh_id: MeshId, positions: usize, uvs: usize },
    InvalidIndexCount { mesh_id: MeshId, count: usize },
    IndexOutOfBounds { mesh_id: MeshId, index: u32, vertex_count: usize },
    DegenerateRestTriangle { mesh_id: MeshId, triangle_index: usize, area: f32 },
    ClockwiseRestTriangle { mesh_id: MeshId, triangle_index: usize, area: f32 },
    InvalidTextureDimensions { texture_id: TextureId, width: u32, height: u32 },
    InvalidTextureByteLength { texture_id: TextureId, expected: usize, actual: usize },
    InvalidOpacity { node_id: NodeId, opacity: f32 },
    InvalidTint { node_id: NodeId },
    DuplicateId { kind: &'static str, id: u64 },
    UnknownMesh { mesh_id: MeshId },
    UnknownTexture { texture_id: TextureId },
    UnknownNode { node_id: NodeId },
    HierarchyCycle { node_id: NodeId },
    UnknownFixture { name: String },
    InvalidParameterRange { param_id: ParamId, min: f32, max: f32 },
    DefaultOutOfRange { param_id: ParamId, default_value: f32, min: f32, max: f32 },
    EmptyKeyforms { param_id: ParamId },
    KeyformOutOfRange { param_id: ParamId, key_value: f32, min: f32, max: f32 },
    UnsortedOrDuplicateKeyform { param_id: ParamId, key_value: f32 },
    MismatchedKeyformVertexCount { param_id: ParamId, expected: usize, actual: usize },
    UnknownParameter { param_id: ParamId },
    EmptyNodeName { node_id: NodeId },
    TextureTooLarge { texture_id: TextureId, width: u32, height: u32, max_dimension: u32 },
    UnsupportedFormatVersion { version: u32, expected: u32 },
    InvalidFormat { message: String },
    InvalidPsd { message: String },
    UnknownParameter2D { param_id: Param2DId },
    InvalidParameter2D { param_id: Param2DId, message: String },
    VertexIndexOutOfBounds { node_id: NodeId, vertex_index: usize, vertex_count: usize },
    UnknownPhysicsRig { rig_id: PhysicsRigId },
    InvalidPhysicsRig { rig_id: PhysicsRigId, message: String },
    UnknownClip { clip_id: ClipId },
    InvalidClip { clip_id: ClipId, message: String },
    InvalidMaskThreshold { node_id: NodeId, threshold: f32 },
    SelfMasking { node_id: NodeId },
    UnknownWarpDeformer { deformer_id: WarpDeformerId },
    InvalidWarpDeformer { deformer_id: WarpDeformerId, message: String },
    WarpHandleIndexOutOfBounds {
        deformer_id: WarpDeformerId,
        handle_index: usize,
        handle_count: usize,
    },
    UnknownExpression { expression_id: ExpressionId },
    InvalidExpression { expression_id: ExpressionId, message: String },
    UnknownTrackingBinding { binding_id: TrackingBindingId },
    InvalidTrackingBinding { binding_id: TrackingBindingId, message: String },
}

impl fmt::Display for CoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NonFiniteValue { field } => {
                write!(f, "non-finite floating point value in field '{field}'")
            }
            Self::EmptyMesh { mesh_id } => write!(f, "{mesh_id} must contain at least 3 vertices"),
            Self::MismatchedUvCount { mesh_id, positions, uvs } => {
                write!(f, "{mesh_id} vertex count ({positions}) does not match UV count ({uvs})")
            }
            Self::InvalidIndexCount { mesh_id, count } => {
                write!(f, "{mesh_id} index count ({count}) must be a non-zero multiple of 3")
            }
            Self::IndexOutOfBounds { mesh_id, index, vertex_count } => {
                write!(f, "{mesh_id} index {index} is out of bounds for {vertex_count} vertices")
            }
            Self::DegenerateRestTriangle { mesh_id, triangle_index, area } => {
                write!(f, "{mesh_id} rest triangle {triangle_index} is degenerate (area={area})")
            }
            Self::ClockwiseRestTriangle { mesh_id, triangle_index, area } => {
                write!(
                    f,
                    "{mesh_id} rest triangle {triangle_index} has clockwise winding (signed area={area}); canonical rest triangles must be CCW"
                )
            }
            Self::InvalidTextureDimensions { texture_id, width, height } => {
                write!(f, "{texture_id} has invalid dimensions {width}x{height}")
            }
            Self::InvalidTextureByteLength { texture_id, expected, actual } => {
                write!(f, "{texture_id} RGBA byte length mismatch: expected {expected}, got {actual}")
            }
            Self::InvalidOpacity { node_id, opacity } => {
                write!(f, "{node_id} opacity ({opacity}) must be finite and within [0.0, 1.0]")
            }
            Self::InvalidTint { node_id } => {
                write!(f, "{node_id} linear tint components must be finite and non-negative")
            }
            Self::DuplicateId { kind, id } => write!(f, "duplicate {kind} id {id}"),
            Self::UnknownMesh { mesh_id } => write!(f, "referenced {mesh_id} does not exist"),
            Self::UnknownTexture { texture_id } => {
                write!(f, "referenced {texture_id} does not exist")
            }
            Self::UnknownNode { node_id } => write!(f, "referenced {node_id} does not exist"),
            Self::HierarchyCycle { node_id } => {
                write!(f, "hierarchy cycle detected involving {node_id}")
            }
            Self::UnknownFixture { name } => write!(f, "unknown conformance fixture '{name}'"),
            Self::InvalidParameterRange { param_id, min, max } => {
                write!(f, "{param_id} requires finite range with min < max (got [{min}, {max}])")
            }
            Self::DefaultOutOfRange { param_id, default_value, min, max } => {
                write!(f, "{param_id} default ({default_value}) must be within [{min}, {max}]")
            }
            Self::EmptyKeyforms { param_id } => {
                write!(f, "{param_id} must contain at least one authored keyform")
            }
            Self::KeyformOutOfRange { param_id, key_value, min, max } => {
                write!(f, "{param_id} keyform value ({key_value}) must be within [{min}, {max}]")
            }
            Self::UnsortedOrDuplicateKeyform { param_id, key_value } => {
                write!(f, "{param_id} keyform at {key_value} must be strictly increasing and unique")
            }
            Self::MismatchedKeyformVertexCount { param_id, expected, actual } => {
                write!(f, "{param_id} keyform vertex delta count mismatch: expected {expected}, got {actual}")
            }
            Self::UnknownParameter { param_id } => {
                write!(f, "referenced {param_id} does not exist")
            }
            Self::EmptyNodeName { node_id } => {
                write!(f, "{node_id} name must be non-empty and up to 64 characters")
            }
            Self::TextureTooLarge { texture_id, width, height, max_dimension } => {
                write!(
                    f,
                    "{texture_id} dimensions {width}x{height} exceed maximum allowed {max_dimension}px"
                )
            }
            Self::UnsupportedFormatVersion { version, expected } => {
                write!(
                    f,
                    "unsupported .hayat project format version {version} (expected {expected})"
                )
            }
            Self::InvalidFormat { message } => {
                write!(f, "invalid .hayat project format: {message}")
            }
            Self::InvalidPsd { message } => {
                write!(f, "invalid PSD document: {message}")
            }
            Self::UnknownParameter2D { param_id } => {
                write!(f, "referenced {param_id} does not exist")
            }
            Self::InvalidParameter2D { param_id, message } => {
                write!(f, "{param_id} is invalid: {message}")
            }
            Self::VertexIndexOutOfBounds {
                node_id,
                vertex_index,
                vertex_count,
            } => {
                write!(
                    f,
                    "{node_id} vertex index {vertex_index} is out of bounds for {vertex_count} vertices"
                )
            }
            Self::UnknownPhysicsRig { rig_id } => {
                write!(f, "referenced {rig_id} does not exist")
            }
            Self::InvalidPhysicsRig { rig_id, message } => {
                write!(f, "{rig_id} is invalid: {message}")
            }
            Self::UnknownClip { clip_id } => {
                write!(f, "referenced {clip_id} does not exist")
            }
            Self::InvalidClip { clip_id, message } => {
                write!(f, "{clip_id} is invalid: {message}")
            }
            Self::InvalidMaskThreshold { node_id, threshold } => {
                write!(
                    f,
                    "{node_id} mask threshold ({threshold}) must be finite and within [0.01, 0.99]"
                )
            }
            Self::SelfMasking { node_id } => {
                write!(f, "{node_id} cannot reference itself as a clipping mask source")
            }
            Self::UnknownWarpDeformer { deformer_id } => {
                write!(f, "referenced {deformer_id} does not exist")
            }
            Self::InvalidWarpDeformer {
                deformer_id,
                message,
            } => {
                write!(f, "{deformer_id} is invalid: {message}")
            }
            Self::WarpHandleIndexOutOfBounds {
                deformer_id,
                handle_index,
                handle_count,
            } => {
                write!(
                    f,
                    "{deformer_id} handle index {handle_index} is out of bounds for {handle_count} handles"
                )
            }
            Self::UnknownExpression { expression_id } => {
                write!(f, "referenced {expression_id} does not exist")
            }
            Self::InvalidExpression {
                expression_id,
                message,
            } => {
                write!(f, "{expression_id} is invalid: {message}")
            }
            Self::UnknownTrackingBinding { binding_id } => {
                write!(f, "referenced {binding_id} does not exist")
            }
            Self::InvalidTrackingBinding {
                binding_id,
                message,
            } => {
                write!(f, "{binding_id} is invalid: {message}")
            }
        }
    }
}

impl std::error::Error for CoreError {}
