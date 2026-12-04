use crate::error::CoreError;
use crate::expression::Expression;
use crate::ids::{MeshId, NodeId, ParamId, TextureId};
use crate::mesh::MeshRestData;
use crate::param::Parameter1D;
use crate::param2d::Parameter2D;
use crate::physics::SpringPhysicsRig;
use crate::scene::{CoreDocument, SceneNode, TextureAsset, MAX_TEXTURE_DIMENSION};
use crate::timeline::AnimationClip;
use crate::tracking::TrackingBinding;
use crate::warp::WarpDeformer;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

pub const HAYAT_FORMAT_MAGIC: &str = "HAYAT2D_PROJECT";
pub const HAYAT_FORMAT_VERSION: u32 = 1;
/// Hard bound on serialized project JSON bytes to prevent untrusted allocation spikes.
pub const MAX_HAYAT_JSON_BYTES: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SerializedTexture {
    pub id: TextureId,
    pub width: u32,
    pub height: u32,
    pub straight_srgb_rgba_base64: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HayatProjectFileV1 {
    pub magic: String,
    pub format_version: u32,
    pub project_id: String,
    pub document_revision: u32,
    pub textures: Vec<SerializedTexture>,
    pub meshes: Vec<MeshRestData>,
    pub nodes: Vec<SceneNode>,
    pub parameters: Vec<Parameter1D>,
    #[serde(default)]
    pub parameters_2d: Vec<Parameter2D>,
    #[serde(default)]
    pub physics_rigs: Vec<SpringPhysicsRig>,
    #[serde(default)]
    pub animation_clips: Vec<AnimationClip>,
    #[serde(default)]
    pub warp_deformers: Vec<WarpDeformer>,
    #[serde(default)]
    pub expressions: Vec<Expression>,
    #[serde(default)]
    pub tracking_bindings: Vec<TrackingBinding>,
}

const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn base64_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    let mut i = 0;
    while i + 3 <= input.len() {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8) | (input[i + 2] as u32);
        out.push(B64_TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(B64_TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(B64_TABLE[((n >> 6) & 0x3f) as usize] as char);
        out.push(B64_TABLE[(n & 0x3f) as usize] as char);
        i += 3;
    }
    let rem = input.len() - i;
    if rem == 1 {
        let n = (input[i] as u32) << 16;
        out.push(B64_TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(B64_TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push('=');
        out.push('=');
    } else if rem == 2 {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8);
        out.push(B64_TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(B64_TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(B64_TABLE[((n >> 6) & 0x3f) as usize] as char);
        out.push('=');
    }
    out
}

fn b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

pub fn base64_decode(input: &str) -> Result<Vec<u8>, CoreError> {
    let bytes: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if bytes.is_empty() {
        return Ok(Vec::new());
    }
    if bytes.len() % 4 != 0 {
        return Err(CoreError::InvalidFormat {
            message: "base64 texture payload length is not a multiple of 4".to_string(),
        });
    }
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3);
    for (chunk_idx, chunk) in bytes.chunks_exact(4).enumerate() {
        let is_last = (chunk_idx + 1) * 4 == bytes.len();
        let a = b64_val(chunk[0]).ok_or_else(|| CoreError::InvalidFormat {
            message: "invalid base64 character in texture payload".to_string(),
        })?;
        let b = b64_val(chunk[1]).ok_or_else(|| CoreError::InvalidFormat {
            message: "invalid base64 character in texture payload".to_string(),
        })?;

        if chunk[2] == b'=' {
            if !is_last || chunk[3] != b'=' {
                return Err(CoreError::InvalidFormat {
                    message: "invalid base64 padding in texture payload".to_string(),
                });
            }
            out.push((a << 2) | (b >> 4));
        } else if chunk[3] == b'=' {
            if !is_last {
                return Err(CoreError::InvalidFormat {
                    message: "invalid base64 padding in texture payload".to_string(),
                });
            }
            let c = b64_val(chunk[2]).ok_or_else(|| CoreError::InvalidFormat {
                message: "invalid base64 character in texture payload".to_string(),
            })?;
            out.push((a << 2) | (b >> 4));
            out.push((b << 4) | (c >> 2));
        } else {
            let c = b64_val(chunk[2]).ok_or_else(|| CoreError::InvalidFormat {
                message: "invalid base64 character in texture payload".to_string(),
            })?;
            let d = b64_val(chunk[3]).ok_or_else(|| CoreError::InvalidFormat {
                message: "invalid base64 character in texture payload".to_string(),
            })?;
            out.push((a << 2) | (b >> 4));
            out.push((b << 4) | (c >> 2));
            out.push((c << 6) | d);
        }
    }
    Ok(out)
}

impl CoreDocument {
    /// Serializes the persisted authoring state of this document into the canonical versioned
    /// native `.hayat` JSON format. Transient runtime parameter previews and undo history are
    /// deliberately excluded so saved files stay deterministic and clean.
    pub fn to_hayat_file(&self) -> HayatProjectFileV1 {
        let textures = self
            .textures_iter()
            .map(|tex| SerializedTexture {
                id: tex.id,
                width: tex.width,
                height: tex.height,
                straight_srgb_rgba_base64: base64_encode(&tex.straight_srgb_rgba),
            })
            .collect();

        let meshes = self.meshes_iter().cloned().collect();
        let nodes = self.nodes_iter().cloned().collect();
        let parameters = self.parameters_iter().cloned().collect();
        let parameters_2d = self.parameters_2d_iter().cloned().collect();
        let physics_rigs = self.physics_rigs_iter().cloned().collect();
        let animation_clips = self.animation_clips_iter().cloned().collect();
        let warp_deformers = self.warp_deformers_iter().cloned().collect();
        let expressions = self.expressions_iter().cloned().collect();
        let tracking_bindings = self.tracking_bindings_iter().cloned().collect();

        HayatProjectFileV1 {
            magic: HAYAT_FORMAT_MAGIC.to_string(),
            format_version: HAYAT_FORMAT_VERSION,
            project_id: self.project_id().to_string(),
            document_revision: self.document_revision(),
            textures,
            meshes,
            nodes,
            parameters,
            parameters_2d,
            physics_rigs,
            animation_clips,
            warp_deformers,
            expressions,
            tracking_bindings,
        }
    }

    pub fn to_hayat_json(&self) -> Result<String, CoreError> {
        let file = self.to_hayat_file();
        serde_json::to_string(&file).map_err(|err| CoreError::InvalidFormat {
            message: format!("failed to serialize project: {err}"),
        })
    }

    /// Parses and strictly validates a native `.hayat` JSON project file into a fresh `CoreDocument`.
    /// Guarantees:
    /// - Rejects wrong magic, unsupported versions, non-finite values, oversized textures,
    ///   dangling mesh/texture/parent references, duplicate IDs, and hierarchy cycles.
    /// - Preserves exact stable IDs (`NodeId`, `MeshId`, `TextureId`, `ParamId`) and `document_revision`.
    pub fn from_hayat_json(json: &str) -> Result<Self, CoreError> {
        if json.len() > MAX_HAYAT_JSON_BYTES {
            return Err(CoreError::InvalidFormat {
                message: format!(
                    "project payload size ({} bytes) exceeds safety limit ({MAX_HAYAT_JSON_BYTES} bytes)",
                    json.len()
                ),
            });
        }

        let file: HayatProjectFileV1 =
            serde_json::from_str(json).map_err(|err| CoreError::InvalidFormat {
                message: format!("malformed JSON: {err}"),
            })?;

        if file.magic != HAYAT_FORMAT_MAGIC {
            return Err(CoreError::InvalidFormat {
                message: format!(
                    "unrecognized magic header '{}' (expected '{HAYAT_FORMAT_MAGIC}')",
                    file.magic
                ),
            });
        }
        if file.format_version != HAYAT_FORMAT_VERSION {
            return Err(CoreError::UnsupportedFormatVersion {
                version: file.format_version,
                expected: HAYAT_FORMAT_VERSION,
            });
        }
        let trimmed_project = file.project_id.trim();
        if trimmed_project.is_empty() || trimmed_project.len() > 128 {
            return Err(CoreError::InvalidFormat {
                message: "project_id must be a non-empty string up to 128 characters".to_string(),
            });
        }

        let mut doc = CoreDocument::new();
        doc.set_project_id(trimmed_project.to_string());
        doc.set_document_revision_internal(file.document_revision.max(1));

        // 1. Textures (bounded dimensions + strict RGBA byte length)
        for tex in file.textures {
            if tex.width > MAX_TEXTURE_DIMENSION || tex.height > MAX_TEXTURE_DIMENSION {
                return Err(CoreError::TextureTooLarge {
                    texture_id: tex.id,
                    width: tex.width,
                    height: tex.height,
                    max_dimension: MAX_TEXTURE_DIMENSION,
                });
            }
            let rgba = base64_decode(&tex.straight_srgb_rgba_base64)?;
            let asset = TextureAsset::new(tex.id, tex.width, tex.height, rgba)?;
            doc.add_texture(asset)?;
        }

        // 2. Meshes (validated winding, UVs, indices, finite values)
        for mesh in file.meshes {
            doc.add_mesh(mesh)?;
        }

        // 3. Nodes: validate uniqueness, references, and acyclicity regardless of serialized order
        let mut node_map: BTreeMap<NodeId, SceneNode> = BTreeMap::new();
        for node in file.nodes {
            if node_map.contains_key(&node.id) {
                return Err(CoreError::DuplicateId {
                    kind: "node",
                    id: node.id.0,
                });
            }
            node.validate()?;
            node_map.insert(node.id, node);
        }

        // Verify all parent references exist and contain zero cycles, and mask sources exist
        for (&node_id, node) in &node_map {
            let mut visited: HashSet<NodeId> = HashSet::new();
            let mut cur = Some(node_id);
            while let Some(id) = cur {
                if !visited.insert(id) {
                    return Err(CoreError::HierarchyCycle { node_id: id });
                }
                let node_ref = node_map
                    .get(&id)
                    .ok_or(CoreError::UnknownNode { node_id: id })?;
                cur = node_ref.parent_id;
            }
            for &src_id in &node.mask_source_ids {
                if src_id == node_id {
                    return Err(CoreError::SelfMasking { node_id });
                }
                if !node_map.contains_key(&src_id) {
                    return Err(CoreError::UnknownNode { node_id: src_id });
                }
            }
        }

        // Insert topologically (parents before children) so `add_node` invariants hold cleanly
        let mut inserted: HashSet<NodeId> = HashSet::new();
        let all_ids: Vec<NodeId> = node_map.keys().copied().collect();
        while inserted.len() < all_ids.len() {
            let mut progressed = false;
            for &id in &all_ids {
                if inserted.contains(&id) {
                    continue;
                }
                let parent_ready = match node_map[&id].parent_id {
                    None => true,
                    Some(pid) => inserted.contains(&pid),
                };
                if parent_ready {
                    let node = node_map[&id].clone();
                    doc.add_node(node)?;
                    inserted.insert(id);
                    progressed = true;
                }
            }
            if !progressed {
                return Err(CoreError::InvalidFormat {
                    message: "unable to topologically order scene nodes".to_string(),
                });
            }
        }

        // 4. Parameters (validated bounds, keyforms, and target mesh vertex counts)
        for param in file.parameters {
            doc.add_parameter(param)?;
        }

        // 5. 2D Parameters & transform/mesh deformer bindings (backward-compatible default empty)
        for param2d in file.parameters_2d {
            doc.add_parameter_2d(param2d)?;
        }

        // 6. Spring physics rigs (backward-compatible default empty)
        for rig in file.physics_rigs {
            doc.add_physics_rig(rig)?;
        }

        // 7. Keyframe animation clips (backward-compatible default empty)
        for clip in file.animation_clips {
            doc.add_animation_clip(clip)?;
        }

        // 8. Hierarchical Warp Deformer cages (backward-compatible default empty)
        for deformer in file.warp_deformers {
            doc.add_warp_deformer(deformer)?;
        }

        // 9. Named Expressions / Blend Shapes (backward-compatible default empty)
        for expression in file.expressions {
            doc.add_expression(expression)?;
        }

        // 10. Live Tracking & Audio Lip-Sync Bindings (backward-compatible default empty)
        for binding in file.tracking_bindings {
            doc.add_tracking_binding(binding)?;
        }

        // Final evaluation sanity check
        let _ = doc.evaluate_draw_list()?;

        Ok(doc)
    }

    /// Computes deterministic runtime export statistics, including any orphaned textures/meshes
    /// that will be stripped when packaging a compact `HAYAT2D_RUNTIME` v1 bundle.
    pub fn runtime_export_stats(&self) -> RuntimeExportStats {
        let referenced_textures: HashSet<TextureId> =
            self.nodes_iter().map(|n| n.texture_id).collect();
        let referenced_meshes: HashSet<MeshId> = self.nodes_iter().map(|n| n.mesh_id).collect();

        let total_textures = self.textures_iter().count();
        let total_meshes = self.meshes_iter().count();
        let mut vertex_count = 0usize;
        let mut triangle_count = 0usize;
        for mesh in self.meshes_iter() {
            if referenced_meshes.contains(&mesh.id) {
                vertex_count += mesh.positions.len();
                triangle_count += mesh.indices.len() / 3;
            }
        }

        RuntimeExportStats {
            part_count: self.nodes_iter().count(),
            texture_count: referenced_textures.len(),
            mesh_count: referenced_meshes.len(),
            vertex_count,
            triangle_count,
            parameter_1d_count: self.parameters_iter().count(),
            parameter_2d_count: self.parameters_2d_iter().count(),
            physics_rig_count: self.physics_rigs_iter().count(),
            clip_count: self.animation_clips_iter().count(),
            warp_deformer_count: self.warp_deformers_iter().count(),
            expression_count: self.expressions_iter().count(),
            tracking_binding_count: self.tracking_bindings_iter().count(),
            pruned_textures: total_textures.saturating_sub(referenced_textures.len()),
            pruned_meshes: total_meshes.saturating_sub(referenced_meshes.len()),
        }
    }

    /// Packages a validated, minimal `HAYAT2D_RUNTIME` v1 bundle by stripping editor-only undo
    /// history, transient preview state, and any unreferenced orphan textures/meshes.
    pub fn to_runtime_bundle(&self) -> HayatRuntimeBundleV1 {
        let referenced_textures: HashSet<TextureId> =
            self.nodes_iter().map(|n| n.texture_id).collect();
        let referenced_meshes: HashSet<MeshId> = self.nodes_iter().map(|n| n.mesh_id).collect();

        let textures = self
            .textures_iter()
            .filter(|tex| referenced_textures.contains(&tex.id))
            .map(|tex| SerializedTexture {
                id: tex.id,
                width: tex.width,
                height: tex.height,
                straight_srgb_rgba_base64: base64_encode(&tex.straight_srgb_rgba),
            })
            .collect();

        let meshes = self
            .meshes_iter()
            .filter(|mesh| referenced_meshes.contains(&mesh.id))
            .cloned()
            .collect();

        let nodes = self.nodes_iter().cloned().collect();
        let parameters = self.parameters_iter().cloned().collect();
        let parameters_2d = self.parameters_2d_iter().cloned().collect();
        let physics_rigs = self.physics_rigs_iter().cloned().collect();
        let animation_clips = self.animation_clips_iter().cloned().collect();
        let warp_deformers = self.warp_deformers_iter().cloned().collect();
        let expressions = self.expressions_iter().cloned().collect();
        let tracking_bindings = self.tracking_bindings_iter().cloned().collect();

        HayatRuntimeBundleV1 {
            magic: HAYAT_RUNTIME_MAGIC.to_string(),
            format_version: HAYAT_RUNTIME_VERSION,
            project_id: self.project_id().to_string(),
            stats: self.runtime_export_stats(),
            textures,
            meshes,
            nodes,
            parameters,
            parameters_2d,
            physics_rigs,
            animation_clips,
            warp_deformers,
            expressions,
            tracking_bindings,
        }
    }

    pub fn to_runtime_bundle_json(&self) -> Result<String, CoreError> {
        let bundle = self.to_runtime_bundle();
        serde_json::to_string(&bundle).map_err(|err| CoreError::InvalidFormat {
            message: format!("failed to serialize runtime bundle: {err}"),
        })
    }

    /// Parses and validates a `HAYAT2D_RUNTIME` v1 bundle into a playable `CoreDocument`.
    pub fn from_runtime_bundle_json(json: &str) -> Result<Self, CoreError> {
        if json.len() > MAX_HAYAT_JSON_BYTES {
            return Err(CoreError::InvalidFormat {
                message: format!(
                    "runtime bundle payload size ({} bytes) exceeds safety limit ({MAX_HAYAT_JSON_BYTES} bytes)",
                    json.len()
                ),
            });
        }

        let bundle: HayatRuntimeBundleV1 =
            serde_json::from_str(json).map_err(|err| CoreError::InvalidFormat {
                message: format!("malformed runtime bundle JSON: {err}"),
            })?;

        if bundle.magic != HAYAT_RUNTIME_MAGIC {
            return Err(CoreError::InvalidFormat {
                message: format!(
                    "unrecognized runtime magic header '{}' (expected '{HAYAT_RUNTIME_MAGIC}')",
                    bundle.magic
                ),
            });
        }
        if bundle.format_version != HAYAT_RUNTIME_VERSION {
            return Err(CoreError::UnsupportedFormatVersion {
                version: bundle.format_version,
                expected: HAYAT_RUNTIME_VERSION,
            });
        }

        let project_equiv = HayatProjectFileV1 {
            magic: HAYAT_FORMAT_MAGIC.to_string(),
            format_version: HAYAT_FORMAT_VERSION,
            project_id: bundle.project_id,
            document_revision: 1,
            textures: bundle.textures,
            meshes: bundle.meshes,
            nodes: bundle.nodes,
            parameters: bundle.parameters,
            parameters_2d: bundle.parameters_2d,
            physics_rigs: bundle.physics_rigs,
            animation_clips: bundle.animation_clips,
            warp_deformers: bundle.warp_deformers,
            expressions: bundle.expressions,
            tracking_bindings: bundle.tracking_bindings,
        };
        let normalized_json =
            serde_json::to_string(&project_equiv).map_err(|err| CoreError::InvalidFormat {
                message: format!("failed to normalize runtime bundle: {err}"),
            })?;
        Self::from_hayat_json(&normalized_json)
    }
}

pub const HAYAT_RUNTIME_MAGIC: &str = "HAYAT2D_RUNTIME";
pub const HAYAT_RUNTIME_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuntimeExportStats {
    pub part_count: usize,
    pub texture_count: usize,
    pub mesh_count: usize,
    pub vertex_count: usize,
    pub triangle_count: usize,
    pub parameter_1d_count: usize,
    pub parameter_2d_count: usize,
    pub physics_rig_count: usize,
    pub clip_count: usize,
    #[serde(default)]
    pub warp_deformer_count: usize,
    #[serde(default)]
    pub expression_count: usize,
    #[serde(default)]
    pub tracking_binding_count: usize,
    pub pruned_textures: usize,
    pub pruned_meshes: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HayatRuntimeBundleV1 {
    pub magic: String,
    pub format_version: u32,
    pub project_id: String,
    pub stats: RuntimeExportStats,
    pub textures: Vec<SerializedTexture>,
    pub meshes: Vec<MeshRestData>,
    pub nodes: Vec<SceneNode>,
    pub parameters: Vec<Parameter1D>,
    #[serde(default)]
    pub parameters_2d: Vec<Parameter2D>,
    #[serde(default)]
    pub physics_rigs: Vec<SpringPhysicsRig>,
    #[serde(default)]
    pub animation_clips: Vec<AnimationClip>,
    #[serde(default)]
    pub warp_deformers: Vec<WarpDeformer>,
    #[serde(default)]
    pub expressions: Vec<Expression>,
    #[serde(default)]
    pub tracking_bindings: Vec<TrackingBinding>,
}

#[allow(dead_code)]
fn _assert_id_types(_: (NodeId, MeshId, TextureId, ParamId)) {}
