use hayat_core::{
    fixtures, CoreDocument, DrawList, MeshId, MeshRestData, NodeId, TextureId, Transform2D,
};
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct DrawItemMeta {
    node_id: u64,
    node_name: String,
    mesh_id: u64,
    texture_id: u64,
    draw_order: i32,
    vertex_count: usize,
    index_count: usize,
    linear_tint: [f32; 3],
    opacity: f32,
    rest_signed_area: f32,
    evaluated_signed_area: f32,
}

#[derive(Serialize)]
struct TextureMeta {
    texture_id: u64,
    width: u32,
    height: u32,
    byte_length: usize,
}

/// Thin WASM host handle owning a single CoreDocument and its latest evaluated DrawList.
///
/// Buffer ownership contract:
/// - All geometry, matrix, and texture getters return freshly copied JS TypedArrays (`Vec<T>` ->
///   `Float32Array` / `Uint32Array` / `Uint8Array`) so WASM linear memory growth can never
///   invalidate views held by TypeScript callers or renderer adapters.
/// - Callers must call `free()` (wrapped by SDK `dispose()`) when done.
#[wasm_bindgen]
pub struct HayatWasmEngine {
    document: CoreDocument,
    last_draw_list: Option<DrawList>,
}

#[wasm_bindgen]
impl HayatWasmEngine {
    /// Constructs an engine handle preloaded with one of the canonical Slice 01 fixtures.
    #[wasm_bindgen(constructor)]
    pub fn new(fixture_name: &str) -> Result<HayatWasmEngine, JsValue> {
        let document = fixtures::build_named_fixture(fixture_name)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        let mut engine = HayatWasmEngine {
            document,
            last_draw_list: None,
        };
        engine.evaluate()?;
        Ok(engine)
    }

    /// Validates a candidate custom mesh through hayat-core without JS math duplication.
    pub fn validate_mesh(
        &self,
        mesh_id: u32,
        positions: &[f32],
        uvs: &[f32],
        indices: &[u32],
    ) -> Result<f32, JsValue> {
        if positions.len() % 2 != 0 || uvs.len() % 2 != 0 {
            return Err(JsValue::from_str(
                "positions and uvs must contain an even number of f32 coordinates",
            ));
        }
        let pos_pairs: Vec<[f32; 2]> = positions.chunks_exact(2).map(|c| [c[0], c[1]]).collect();
        let uv_pairs: Vec<[f32; 2]> = uvs.chunks_exact(2).map(|c| [c[0], c[1]]).collect();
        let mesh = MeshRestData::new(MeshId(mesh_id as u64), pos_pairs, uv_pairs, indices.to_vec())
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        Ok(mesh.signed_rest_area())
    }

    /// Updates a node's canonical 2D transform (radians CCW, column-vector T*R*S).
    pub fn set_node_transform(
        &mut self,
        node_id: u32,
        tx: f32,
        ty: f32,
        rotation_rad: f32,
        sx: f32,
        sy: f32,
    ) -> Result<(), JsValue> {
        self.document
            .set_node_transform(
                NodeId(node_id as u64),
                Transform2D::new([tx, ty], rotation_rad, [sx, sy]),
            )
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()
    }

    /// Updates a node's linear coverage opacity in [0.0, 1.0].
    pub fn set_node_opacity(&mut self, node_id: u32, opacity: f32) -> Result<(), JsValue> {
        self.document
            .set_node_opacity(NodeId(node_id as u64), opacity)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.evaluate()
    }

    /// Evaluates the document into an immutable DrawList snapshot owned inside WASM.
    pub fn evaluate(&mut self) -> Result<(), JsValue> {
        let draw_list = self
            .document
            .evaluate_draw_list()
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.last_draw_list = Some(draw_list);
        Ok(())
    }

    /// Returns JSON metadata for the canonical CoordinateConventions of the evaluated DrawList.
    pub fn conventions_json(&self) -> Result<String, JsValue> {
        let dl = self
            .last_draw_list
            .as_ref()
            .ok_or_else(|| JsValue::from_str("draw list not evaluated"))?;
        serde_json::to_string(&dl.conventions)
            .map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Number of draw items in the evaluated DrawList.
    pub fn draw_item_count(&self) -> usize {
        self.last_draw_list
            .as_ref()
            .map(|dl| dl.items.len())
            .unwrap_or(0)
    }

    /// JSON metadata for draw item at `index`. Geometry buffers are retrieved via typed-array copies.
    pub fn draw_item_meta_json(&self, index: usize) -> Result<String, JsValue> {
        let item = self.get_item(index)?;
        let meta = DrawItemMeta {
            node_id: item.node_id.0,
            node_name: item.node_name.clone(),
            mesh_id: item.mesh_id.0,
            texture_id: item.texture_id.0,
            draw_order: item.draw_order,
            vertex_count: item.positions.len() / 2,
            index_count: item.indices.len(),
            linear_tint: item.linear_tint,
            opacity: item.opacity,
            rest_signed_area: item.rest_signed_area,
            evaluated_signed_area: item.evaluated_signed_area,
        };
        serde_json::to_string(&meta).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Copied Float32Array of evaluated canonical XY positions [x0, y0, x1, y1, ...].
    pub fn copy_draw_item_positions(&self, index: usize) -> Result<Vec<f32>, JsValue> {
        Ok(self.get_item(index)?.positions.clone())
    }

    /// Copied Float32Array of canonical top-left UVs [u0, v0, u1, v1, ...].
    pub fn copy_draw_item_uvs(&self, index: usize) -> Result<Vec<f32>, JsValue> {
        Ok(self.get_item(index)?.uvs.clone())
    }

    /// Copied Uint32Array of authored triangle indices.
    pub fn copy_draw_item_indices(&self, index: usize) -> Result<Vec<u32>, JsValue> {
        Ok(self.get_item(index)?.indices.clone())
    }

    /// Copied Float32Array of column-major 4x4 world matrix.
    pub fn copy_draw_item_world_matrix(&self, index: usize) -> Result<Vec<f32>, JsValue> {
        Ok(self.get_item(index)?.world_matrix.to_vec())
    }

    /// Returns JSON texture dimensions and byte length for a TextureId.
    pub fn texture_meta_json(&self, texture_id: u32) -> Result<String, JsValue> {
        let tex = self
            .document
            .texture(TextureId(texture_id as u64))
            .ok_or_else(|| JsValue::from_str(&format!("unknown texture id {texture_id}")))?;
        let meta = TextureMeta {
            texture_id: tex.id.0,
            width: tex.width,
            height: tex.height,
            byte_length: tex.straight_srgb_rgba.len(),
        };
        serde_json::to_string(&meta).map_err(|err| JsValue::from_str(&err.to_string()))
    }

    /// Copied Uint8Array of straight-alpha 8-bit sRGB RGBA source pixels.
    pub fn copy_texture_rgba(&self, texture_id: u32) -> Result<Vec<u8>, JsValue> {
        let tex = self
            .document
            .texture(TextureId(texture_id as u64))
            .ok_or_else(|| JsValue::from_str(&format!("unknown texture id {texture_id}")))?;
        Ok(tex.straight_srgb_rgba.clone())
    }

    fn get_item(&self, index: usize) -> Result<&hayat_core::DrawItem, JsValue> {
        let dl = self
            .last_draw_list
            .as_ref()
            .ok_or_else(|| JsValue::from_str("draw list not evaluated"))?;
        dl.items
            .get(index)
            .ok_or_else(|| JsValue::from_str(&format!("draw item index {index} out of bounds")))
    }
}
