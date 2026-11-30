use crate::draw_list::{CoordinateConventions, DrawItem, DrawList};
use crate::error::CoreError;
use crate::ids::{MeshId, NodeId, TextureId};
use crate::math::{
    compose_world_matrix, signed_triangle_area_2d, transform_point_2d, Transform2D,
};
use crate::mesh::MeshRestData;
use glam::Mat4;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

/// Source texture asset preserved in straight (unassociated) 8-bit sRGB RGBA.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TextureAsset {
    pub id: TextureId,
    pub width: u32,
    pub height: u32,
    pub straight_srgb_rgba: Vec<u8>,
}

impl TextureAsset {
    pub fn new(
        id: TextureId,
        width: u32,
        height: u32,
        straight_srgb_rgba: Vec<u8>,
    ) -> Result<Self, CoreError> {
        if width == 0 || height == 0 {
            return Err(CoreError::InvalidTextureDimensions {
                texture_id: id,
                width,
                height,
            });
        }
        let expected = (width as usize)
            .checked_mul(height as usize)
            .and_then(|px| px.checked_mul(4))
            .ok_or(CoreError::InvalidTextureDimensions {
                texture_id: id,
                width,
                height,
            })?;
        if straight_srgb_rgba.len() != expected {
            return Err(CoreError::InvalidTextureByteLength {
                texture_id: id,
                expected,
                actual: straight_srgb_rgba.len(),
            });
        }
        Ok(Self {
            id,
            width,
            height,
            straight_srgb_rgba,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SceneNode {
    pub id: NodeId,
    pub name: String,
    pub parent_id: Option<NodeId>,
    pub mesh_id: MeshId,
    pub texture_id: TextureId,
    pub transform: Transform2D,
    pub draw_order: i32,
    pub linear_tint: [f32; 3],
    pub opacity: f32,
}

impl SceneNode {
    pub fn validate(&self) -> Result<(), CoreError> {
        self.transform.validate()?;
        if !self.opacity.is_finite() || self.opacity < 0.0 || self.opacity > 1.0 {
            return Err(CoreError::InvalidOpacity {
                node_id: self.id,
                opacity: self.opacity,
            });
        }
        for c in self.linear_tint {
            if !c.is_finite() || c < 0.0 {
                return Err(CoreError::InvalidTint { node_id: self.id });
            }
        }
        Ok(())
    }
}

/// Canonical Hayat2D Slice 01 document owning stable resources and scene nodes.
#[derive(Debug, Default, Clone)]
pub struct CoreDocument {
    textures: BTreeMap<TextureId, TextureAsset>,
    meshes: BTreeMap<MeshId, MeshRestData>,
    nodes: BTreeMap<NodeId, SceneNode>,
}

impl CoreDocument {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn add_texture(&mut self, texture: TextureAsset) -> Result<(), CoreError> {
        if self.textures.contains_key(&texture.id) {
            return Err(CoreError::DuplicateId {
                kind: "texture",
                id: texture.id.0,
            });
        }
        self.textures.insert(texture.id, texture);
        Ok(())
    }

    pub fn add_mesh(&mut self, mesh: MeshRestData) -> Result<(), CoreError> {
        mesh.validate()?;
        if self.meshes.contains_key(&mesh.id) {
            return Err(CoreError::DuplicateId {
                kind: "mesh",
                id: mesh.id.0,
            });
        }
        self.meshes.insert(mesh.id, mesh);
        Ok(())
    }

    pub fn add_node(&mut self, node: SceneNode) -> Result<(), CoreError> {
        node.validate()?;
        if self.nodes.contains_key(&node.id) {
            return Err(CoreError::DuplicateId {
                kind: "node",
                id: node.id.0,
            });
        }
        if !self.meshes.contains_key(&node.mesh_id) {
            return Err(CoreError::UnknownMesh {
                mesh_id: node.mesh_id,
            });
        }
        if !self.textures.contains_key(&node.texture_id) {
            return Err(CoreError::UnknownTexture {
                texture_id: node.texture_id,
            });
        }
        if let Some(parent_id) = node.parent_id {
            if parent_id == node.id {
                return Err(CoreError::HierarchyCycle { node_id: node.id });
            }
            if !self.nodes.contains_key(&parent_id) {
                return Err(CoreError::UnknownNode { node_id: parent_id });
            }
        }
        self.nodes.insert(node.id, node);
        Ok(())
    }

    pub fn set_node_transform(
        &mut self,
        node_id: NodeId,
        transform: Transform2D,
    ) -> Result<(), CoreError> {
        transform.validate()?;
        let node = self
            .nodes
            .get_mut(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        node.transform = transform;
        Ok(())
    }

    pub fn set_node_opacity(&mut self, node_id: NodeId, opacity: f32) -> Result<(), CoreError> {
        if !opacity.is_finite() || opacity < 0.0 || opacity > 1.0 {
            return Err(CoreError::InvalidOpacity { node_id, opacity });
        }
        let node = self
            .nodes
            .get_mut(&node_id)
            .ok_or(CoreError::UnknownNode { node_id })?;
        node.opacity = opacity;
        Ok(())
    }

    pub fn texture(&self, id: TextureId) -> Option<&TextureAsset> {
        self.textures.get(&id)
    }

    pub fn mesh(&self, id: MeshId) -> Option<&MeshRestData> {
        self.meshes.get(&id)
    }

    pub fn node(&self, id: NodeId) -> Option<&SceneNode> {
        self.nodes.get(&id)
    }

    pub fn compute_world_matrix(&self, node_id: NodeId) -> Result<Mat4, CoreError> {
        let mut chain: Vec<NodeId> = Vec::new();
        let mut visited: HashSet<NodeId> = HashSet::new();
        let mut current = Some(node_id);

        while let Some(id) = current {
            if !visited.insert(id) {
                return Err(CoreError::HierarchyCycle { node_id: id });
            }
            let node = self
                .nodes
                .get(&id)
                .ok_or(CoreError::UnknownNode { node_id: id })?;
            chain.push(id);
            current = node.parent_id;
        }

        let mut world = Mat4::IDENTITY;
        for id in chain.into_iter().rev() {
            let local = self.nodes[&id].transform.local_matrix();
            world = compose_world_matrix(world, local);
        }
        Ok(world)
    }

    /// Evaluates the document into a deterministic back-to-front DrawList.
    pub fn evaluate_draw_list(&self) -> Result<DrawList, CoreError> {
        let mut ordered_nodes: Vec<&SceneNode> = self.nodes.values().collect();
        ordered_nodes.sort_by_key(|n| (n.draw_order, n.id));

        let mut items = Vec::with_capacity(ordered_nodes.len());

        for node in ordered_nodes {
            let mesh = self
                .meshes
                .get(&node.mesh_id)
                .ok_or(CoreError::UnknownMesh {
                    mesh_id: node.mesh_id,
                })?;
            if !self.textures.contains_key(&node.texture_id) {
                return Err(CoreError::UnknownTexture {
                    texture_id: node.texture_id,
                });
            }

            let world = self.compute_world_matrix(node.id)?;

            let mut evaluated_points: Vec<[f32; 2]> = Vec::with_capacity(mesh.positions.len());
            let mut flat_positions: Vec<f32> = Vec::with_capacity(mesh.positions.len() * 2);
            let mut flat_uvs: Vec<f32> = Vec::with_capacity(mesh.uvs.len() * 2);

            for (pos, uv) in mesh.positions.iter().zip(mesh.uvs.iter()) {
                let p = transform_point_2d(world, *pos);
                evaluated_points.push(p);
                flat_positions.push(p[0]);
                flat_positions.push(p[1]);
                flat_uvs.push(uv[0]);
                flat_uvs.push(uv[1]);
            }

            let evaluated_signed_area: f32 = mesh
                .indices
                .chunks_exact(3)
                .map(|tri| {
                    signed_triangle_area_2d(
                        evaluated_points[tri[0] as usize],
                        evaluated_points[tri[1] as usize],
                        evaluated_points[tri[2] as usize],
                    )
                })
                .sum();

            items.push(DrawItem {
                node_id: node.id,
                node_name: node.name.clone(),
                mesh_id: node.mesh_id,
                texture_id: node.texture_id,
                draw_order: node.draw_order,
                positions: flat_positions,
                uvs: flat_uvs,
                indices: mesh.indices.clone(),
                world_matrix: world.to_cols_array(),
                linear_tint: node.linear_tint,
                opacity: node.opacity,
                rest_signed_area: mesh.signed_rest_area(),
                evaluated_signed_area,
            });
        }

        Ok(DrawList {
            conventions: CoordinateConventions::default(),
            items,
        })
    }
}
