use crate::error::CoreError;
use crate::ids::{MeshId, NodeId, ParamId, TextureId};
use crate::mesh::MeshRestData;
use crate::param::Parameter1D;
use crate::param2d::Parameter2D;
use crate::physics::SpringPhysicsRig;
use crate::scene::{CoreDocument, SceneNode, TextureAsset, MAX_TEXTURE_DIMENSION};
use crate::timeline::AnimationClip;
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

        // Verify all parent references exist and contain zero cycles before inserting
        for (&node_id, _) in &node_map {
            let mut visited: HashSet<NodeId> = HashSet::new();
            let mut cur = Some(node_id);
            while let Some(id) = cur {
                if !visited.insert(id) {
                    return Err(CoreError::HierarchyCycle { node_id: id });
                }
                let node = node_map
                    .get(&id)
                    .ok_or(CoreError::UnknownNode { node_id: id })?;
                cur = node.parent_id;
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

        // Final evaluation sanity check
        let _ = doc.evaluate_draw_list()?;

        Ok(doc)
    }
}

#[allow(dead_code)]
fn _assert_id_types(_: (NodeId, MeshId, TextureId, ParamId)) {}
