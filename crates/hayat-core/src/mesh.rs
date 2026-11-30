use crate::error::CoreError;
use crate::ids::MeshId;
use crate::math::{signed_triangle_area_2d, REST_AREA_EPSILON};
use serde::{Deserialize, Serialize};

/// Authored rest-pose mesh geometry in canonical project coordinates (+X right, +Y up)
/// with top-left canonical UVs ((0,0) top-left, (1,1) bottom-right) and CCW rest winding.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MeshRestData {
    pub id: MeshId,
    pub positions: Vec<[f32; 2]>,
    pub uvs: Vec<[f32; 2]>,
    pub indices: Vec<u32>,
}

impl MeshRestData {
    pub fn new(
        id: MeshId,
        positions: Vec<[f32; 2]>,
        uvs: Vec<[f32; 2]>,
        indices: Vec<u32>,
    ) -> Result<Self, CoreError> {
        let mesh = Self {
            id,
            positions,
            uvs,
            indices,
        };
        mesh.validate()?;
        Ok(mesh)
    }

    pub fn validate(&self) -> Result<(), CoreError> {
        if self.positions.len() < 3 {
            return Err(CoreError::EmptyMesh { mesh_id: self.id });
        }
        if self.positions.len() != self.uvs.len() {
            return Err(CoreError::MismatchedUvCount {
                mesh_id: self.id,
                positions: self.positions.len(),
                uvs: self.uvs.len(),
            });
        }
        if self.indices.is_empty() || self.indices.len() % 3 != 0 {
            return Err(CoreError::InvalidIndexCount {
                mesh_id: self.id,
                count: self.indices.len(),
            });
        }

        for p in &self.positions {
            if !p[0].is_finite() || !p[1].is_finite() {
                return Err(CoreError::NonFiniteValue {
                    field: "mesh.positions",
                });
            }
        }
        for uv in &self.uvs {
            if !uv[0].is_finite() || !uv[1].is_finite() {
                return Err(CoreError::NonFiniteValue { field: "mesh.uvs" });
            }
        }

        let vertex_count = self.positions.len();
        for &idx in &self.indices {
            if (idx as usize) >= vertex_count {
                return Err(CoreError::IndexOutOfBounds {
                    mesh_id: self.id,
                    index: idx,
                    vertex_count,
                });
            }
        }

        for (tri_idx, tri) in self.indices.chunks_exact(3).enumerate() {
            let a = self.positions[tri[0] as usize];
            let b = self.positions[tri[1] as usize];
            let c = self.positions[tri[2] as usize];
            let area = signed_triangle_area_2d(a, b, c);
            if area.abs() <= REST_AREA_EPSILON {
                return Err(CoreError::DegenerateRestTriangle {
                    mesh_id: self.id,
                    triangle_index: tri_idx,
                    area,
                });
            }
            if area < 0.0 {
                return Err(CoreError::ClockwiseRestTriangle {
                    mesh_id: self.id,
                    triangle_index: tri_idx,
                    area,
                });
            }
        }

        Ok(())
    }

    pub fn signed_rest_area(&self) -> f32 {
        self.indices
            .chunks_exact(3)
            .map(|tri| {
                signed_triangle_area_2d(
                    self.positions[tri[0] as usize],
                    self.positions[tri[1] as usize],
                    self.positions[tri[2] as usize],
                )
            })
            .sum()
    }

    pub fn triangle_count(&self) -> usize {
        self.indices.len() / 3
    }
}
