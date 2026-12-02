use crate::automesher::{generate_alpha_mesh, AutoMeshOptions, MeshWorldRect};
use crate::error::CoreError;
use crate::ids::{MeshId, NodeId, TextureId};
use crate::math::Transform2D;
use crate::scene::{CoreDocument, SceneNode, TextureAsset, MAX_TEXTURE_DIMENSION};
use serde::{Deserialize, Serialize};

/// Explicit compatibility loss recorded while importing a foreign PSD document.
/// Per Hayat2D Compatibility Contract, losses are NEVER silently swallowed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PsdImportLoss {
    pub layer_name: String,
    pub kind: String,
    pub detail: String,
}

/// Summary report returned alongside a freshly imported PSD document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PsdImportReport {
    pub source_width: u32,
    pub source_height: u32,
    pub total_layers_seen: usize,
    pub imported_parts: usize,
    pub skipped_layers: usize,
    pub losses: Vec<PsdImportLoss>,
}

struct Cursor<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Cursor<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }

    fn remaining(&self) -> usize {
        self.data.len().saturating_sub(self.pos)
    }

    fn read_bytes(&mut self, len: usize) -> Result<&'a [u8], CoreError> {
        let end = self
            .pos
            .checked_add(len)
            .ok_or_else(|| CoreError::InvalidPsd {
                message: "PSD offset overflow".to_string(),
            })?;
        if end > self.data.len() {
            return Err(CoreError::InvalidPsd {
                message: format!(
                    "unexpected end of PSD file (needed {len} bytes at offset {}, total {})",
                    self.pos,
                    self.data.len()
                ),
            });
        }
        let slice = &self.data[self.pos..end];
        self.pos = end;
        Ok(slice)
    }

    fn skip(&mut self, len: usize) -> Result<(), CoreError> {
        let _ = self.read_bytes(len)?;
        Ok(())
    }

    fn read_u8(&mut self) -> Result<u8, CoreError> {
        Ok(self.read_bytes(1)?[0])
    }

    fn read_u16(&mut self) -> Result<u16, CoreError> {
        let b = self.read_bytes(2)?;
        Ok(u16::from_be_bytes([b[0], b[1]]))
    }

    fn read_i16(&mut self) -> Result<i16, CoreError> {
        let b = self.read_bytes(2)?;
        Ok(i16::from_be_bytes([b[0], b[1]]))
    }

    fn read_u32(&mut self) -> Result<u32, CoreError> {
        let b = self.read_bytes(4)?;
        Ok(u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn read_i32(&mut self) -> Result<i32, CoreError> {
        let b = self.read_bytes(4)?;
        Ok(i32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }
}

#[derive(Debug)]
struct PsdLayerRecord {
    top: i32,
    left: i32,
    bottom: i32,
    right: i32,
    channels: Vec<(i16, usize)>,
    blend_mode: [u8; 4],
    opacity: u8,
    clipping: u8,
    flags: u8,
    name: String,
    has_layer_mask: bool,
    is_group_divider: bool,
}

fn decode_packbits_scanline(src: &[u8], expected_len: usize) -> Result<Vec<u8>, CoreError> {
    let mut out = Vec::with_capacity(expected_len);
    let mut i = 0usize;
    while i < src.len() && out.len() < expected_len {
        let header = src[i] as i8;
        i += 1;
        if header >= 0 {
            let count = (header as usize) + 1;
            if i + count > src.len() {
                return Err(CoreError::InvalidPsd {
                    message: "truncated PackBits literal run in PSD channel".to_string(),
                });
            }
            let take = count.min(expected_len - out.len());
            out.extend_from_slice(&src[i..i + take]);
            i += count;
        } else if header != -128 {
            let count = (1 - (header as i32)) as usize;
            if i >= src.len() {
                return Err(CoreError::InvalidPsd {
                    message: "truncated PackBits repeat run in PSD channel".to_string(),
                });
            }
            let byte = src[i];
            i += 1;
            let take = count.min(expected_len - out.len());
            out.resize(out.len() + take, byte);
        }
    }
    if out.len() != expected_len {
        return Err(CoreError::InvalidPsd {
            message: format!(
                "PackBits scanline decoded {} bytes, expected {}",
                out.len(),
                expected_len
            ),
        });
    }
    Ok(out)
}

fn decode_psd_channel(raw: &[u8], width: usize, height: usize) -> Result<Vec<u8>, CoreError> {
    let pixel_count = width.checked_mul(height).ok_or_else(|| CoreError::InvalidPsd {
        message: "layer dimensions overflow".to_string(),
    })?;
    if raw.len() < 2 {
        return Err(CoreError::InvalidPsd {
            message: "truncated PSD channel compression header".to_string(),
        });
    }
    let compression = u16::from_be_bytes([raw[0], raw[1]]);
    let body = &raw[2..];
    match compression {
        0 => {
            // Raw uncompressed channel bytes
            if body.len() < pixel_count {
                return Err(CoreError::InvalidPsd {
                    message: format!(
                        "raw PSD channel too short (got {}, expected {})",
                        body.len(),
                        pixel_count
                    ),
                });
            }
            Ok(body[..pixel_count].to_vec())
        }
        1 => {
            // PackBits RLE: 2-byte big-endian byte count per scanline followed by scanlines
            let table_len = height.checked_mul(2).ok_or_else(|| CoreError::InvalidPsd {
                message: "RLE scanline table overflow".to_string(),
            })?;
            if body.len() < table_len {
                return Err(CoreError::InvalidPsd {
                    message: "truncated PSD RLE scanline byte-count table".to_string(),
                });
            }
            let mut row_lens = Vec::with_capacity(height);
            for row in 0..height {
                let len = u16::from_be_bytes([body[row * 2], body[row * 2 + 1]]) as usize;
                row_lens.push(len);
            }
            let mut offset = table_len;
            let mut out = Vec::with_capacity(pixel_count);
            for row_len in row_lens {
                let end = offset.checked_add(row_len).ok_or_else(|| CoreError::InvalidPsd {
                    message: "RLE scanline offset overflow".to_string(),
                })?;
                if end > body.len() {
                    return Err(CoreError::InvalidPsd {
                        message: "truncated PSD RLE scanline data".to_string(),
                    });
                }
                let decoded = decode_packbits_scanline(&body[offset..end], width)?;
                out.extend_from_slice(&decoded);
                offset = end;
            }
            Ok(out)
        }
        other => Err(CoreError::InvalidPsd {
            message: format!(
                "unsupported PSD channel compression {other} (supported: 0=Raw, 1=PackBits RLE)"
            ),
        }),
    }
}

fn parse_additional_layer_info(
    extra: &[u8],
    unicode_name: &mut Option<String>,
    is_group_divider: &mut bool,
) {
    let mut cur = Cursor::new(extra);
    while cur.remaining() >= 12 {
        let Ok(sig) = cur.read_bytes(4) else { break };
        if sig != b"8BIM" && sig != b"8B64" {
            break;
        }
        let Ok(key) = cur.read_bytes(4) else { break };
        let Ok(len) = cur.read_u32() else { break };
        let padded_len = (len as usize + 1) & !1;
        let Ok(payload) = cur.read_bytes(len as usize) else {
            break;
        };
        if padded_len > len as usize {
            let _ = cur.skip(padded_len - len as usize);
        }

        if key == b"luni" && payload.len() >= 4 {
            let char_count =
                u32::from_be_bytes([payload[0], payload[1], payload[2], payload[3]]) as usize;
            if 4 + char_count * 2 <= payload.len() {
                let mut units = Vec::with_capacity(char_count);
                for idx in 0..char_count {
                    let off = 4 + idx * 2;
                    let code = u16::from_be_bytes([payload[off], payload[off + 1]]);
                    if code != 0 {
                        units.push(code);
                    }
                }
                let decoded = String::from_utf16_lossy(&units).trim().to_string();
                if !decoded.is_empty() {
                    *unicode_name = Some(decoded);
                }
            }
        } else if key == b"lsct" || key == b"lsdk" {
            *is_group_divider = true;
        }
    }
}

/// Imports a binary Adobe Photoshop PSD v1 (`8BPS`, 8-bit RGB/RGBA, Raw or PackBits RLE)
/// into a canonical Hayat2D `CoreDocument` with alpha-contour auto-meshed parts and an
/// explicit `PsdImportReport` listing every compatibility loss.
pub fn import_psd_document(
    bytes: &[u8],
    project_name: &str,
    auto_mesh_density: u32,
) -> Result<(CoreDocument, PsdImportReport), CoreError> {
    let mut cur = Cursor::new(bytes);

    // 1. File Header (26 bytes)
    let sig = cur.read_bytes(4)?;
    if sig != b"8BPS" {
        return Err(CoreError::InvalidPsd {
            message: "invalid PSD signature (expected '8BPS')".to_string(),
        });
    }
    let version = cur.read_u16()?;
    if version != 1 {
        return Err(CoreError::InvalidPsd {
            message: format!("unsupported PSD version {version} (only standard PSD v1 is supported; PSB v2 is not supported)"),
        });
    }
    cur.skip(6)?; // reserved zeros
    let _header_channels = cur.read_u16()?;
    let doc_height = cur.read_u32()?;
    let doc_width = cur.read_u32()?;
    let depth = cur.read_u16()?;
    let color_mode = cur.read_u16()?;

    if doc_width == 0 || doc_height == 0 {
        return Err(CoreError::InvalidPsd {
            message: format!("PSD has zero dimensions ({doc_width}x{doc_height})"),
        });
    }
    if doc_width > MAX_TEXTURE_DIMENSION || doc_height > MAX_TEXTURE_DIMENSION {
        return Err(CoreError::InvalidPsd {
            message: format!(
                "PSD canvas {doc_width}x{doc_height} exceeds maximum allowed {MAX_TEXTURE_DIMENSION}px"
            ),
        });
    }
    if depth != 8 {
        return Err(CoreError::InvalidPsd {
            message: format!("unsupported PSD bit depth {depth} (expected 8-bit per channel)"),
        });
    }
    if color_mode != 3 {
        return Err(CoreError::InvalidPsd {
            message: format!(
                "unsupported PSD color mode {color_mode} (expected RGB color mode 3)"
            ),
        });
    }

    // 2. Color Mode Data Section
    let color_mode_len = cur.read_u32()? as usize;
    cur.skip(color_mode_len)?;

    // 3. Image Resources Section
    let resources_len = cur.read_u32()? as usize;
    cur.skip(resources_len)?;

    // 4. Layer and Mask Information Section
    let layer_mask_len = cur.read_u32()? as usize;
    if layer_mask_len == 0 {
        return Err(CoreError::InvalidPsd {
            message: "PSD contains no layer records (flattened single-image PSD without layers)"
                .to_string(),
        });
    }
    let layer_mask_bytes = cur.read_bytes(layer_mask_len)?;
    let mut lm_cur = Cursor::new(layer_mask_bytes);

    let layer_info_len = lm_cur.read_u32()? as usize;
    if layer_info_len == 0 {
        return Err(CoreError::InvalidPsd {
            message: "PSD layer info section is empty".to_string(),
        });
    }
    let layer_info_bytes = lm_cur.read_bytes(layer_info_len)?;
    let mut li_cur = Cursor::new(layer_info_bytes);

    let raw_layer_count = li_cur.read_i16()?;
    let layer_count = raw_layer_count.unsigned_abs() as usize;
    if layer_count == 0 {
        return Err(CoreError::InvalidPsd {
            message: "PSD contains 0 layers".to_string(),
        });
    }

    // Parse all layer records first (PSD stores all headers before all channel pixel blobs)
    let mut records: Vec<PsdLayerRecord> = Vec::with_capacity(layer_count);
    for idx in 0..layer_count {
        let top = li_cur.read_i32()?;
        let left = li_cur.read_i32()?;
        let bottom = li_cur.read_i32()?;
        let right = li_cur.read_i32()?;
        let num_channels = li_cur.read_u16()? as usize;

        let mut channels = Vec::with_capacity(num_channels);
        let mut has_user_mask_channel = false;
        for _ in 0..num_channels {
            let chan_id = li_cur.read_i16()?;
            let chan_len = li_cur.read_u32()? as usize;
            if chan_id == -2 || chan_id == -3 {
                has_user_mask_channel = true;
            }
            channels.push((chan_id, chan_len));
        }

        let blend_sig = li_cur.read_bytes(4)?;
        if blend_sig != b"8BIM" {
            return Err(CoreError::InvalidPsd {
                message: format!("invalid blend mode signature in layer {idx}"),
            });
        }
        let blend_bytes = li_cur.read_bytes(4)?;
        let blend_mode = [
            blend_bytes[0],
            blend_bytes[1],
            blend_bytes[2],
            blend_bytes[3],
        ];
        let opacity = li_cur.read_u8()?;
        let clipping = li_cur.read_u8()?;
        let flags = li_cur.read_u8()?;
        let _filler = li_cur.read_u8()?;

        let extra_len = li_cur.read_u32()? as usize;
        let extra_bytes = li_cur.read_bytes(extra_len)?;
        let mut ex_cur = Cursor::new(extra_bytes);

        // Layer mask data
        let mask_data_len = ex_cur.read_u32()? as usize;
        ex_cur.skip(mask_data_len)?;
        let has_layer_mask = mask_data_len > 0 || has_user_mask_channel;

        // Layer blending ranges
        let blend_ranges_len = ex_cur.read_u32()? as usize;
        ex_cur.skip(blend_ranges_len)?;

        // Pascal string padded to multiple of 4 bytes (including the 1-byte length prefix)
        let name_len = ex_cur.read_u8()? as usize;
        let name_bytes = ex_cur.read_bytes(name_len)?;
        let padded_total = ((name_len + 1) + 3) & !3;
        let pad_bytes = padded_total.saturating_sub(name_len + 1);
        ex_cur.skip(pad_bytes)?;
        let pascal_name = String::from_utf8_lossy(name_bytes).trim().to_string();

        // Remaining bytes in extra section are tagged Additional Layer Info blocks (luni, lsct, etc.)
        let mut unicode_name: Option<String> = None;
        let mut is_group_divider = false;
        if ex_cur.remaining() > 0 {
            let rest = ex_cur.read_bytes(ex_cur.remaining())?;
            parse_additional_layer_info(rest, &mut unicode_name, &mut is_group_divider);
        }

        let name = unicode_name
            .or_else(|| {
                if pascal_name.is_empty() {
                    None
                } else {
                    Some(pascal_name)
                }
            })
            .unwrap_or_else(|| format!("Layer {}", idx + 1));

        records.push(PsdLayerRecord {
            top,
            left,
            bottom,
            right,
            channels,
            blend_mode,
            opacity,
            clipping,
            flags,
            name,
            has_layer_mask,
            is_group_divider,
        });
    }

    // Build canonical CoreDocument normalized so PSD height maps to 2.2 project units
    let mut doc = CoreDocument::new();
    let clean_proj = project_name
        .trim()
        .trim_end_matches(".psd")
        .trim_end_matches(".PSD");
    let safe_project_id = if clean_proj.is_empty() {
        "imported-psd".to_string()
    } else {
        clean_proj
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                    c.to_ascii_lowercase()
                } else {
                    '-'
                }
            })
            .collect()
    };
    doc.set_project_id(safe_project_id);

    let units_per_px = 2.2f32 / (doc_height as f32);
    let doc_cx = (doc_width as f32) * 0.5;
    let doc_cy = (doc_height as f32) * 0.5;

    let mut losses: Vec<PsdImportLoss> = Vec::new();
    let mut imported_parts = 0usize;
    let mut skipped_layers = 0usize;
    let mut next_id: u64 = 1;

    // PSD stores layers bottom-to-top, which matches Hayat2D's ascending back-to-front draw_order!
    for (idx, rec) in records.iter().enumerate() {
        let mut channel_blobs: Vec<(i16, &[u8])> = Vec::with_capacity(rec.channels.len());
        for &(chan_id, chan_len) in &rec.channels {
            let blob = li_cur.read_bytes(chan_len)?;
            channel_blobs.push((chan_id, blob));
        }

        if rec.is_group_divider {
            skipped_layers += 1;
            losses.push(PsdImportLoss {
                layer_name: rec.name.clone(),
                kind: "group_flattened".to_string(),
                detail: "PSD folder/group divider marker flattened into root part order".to_string(),
            });
            continue;
        }

        let layer_w = rec.right.saturating_sub(rec.left);
        let layer_h = rec.bottom.saturating_sub(rec.top);
        if layer_w <= 0 || layer_h <= 0 {
            skipped_layers += 1;
            losses.push(PsdImportLoss {
                layer_name: rec.name.clone(),
                kind: "empty_layer_skipped".to_string(),
                detail: "Layer has empty pixel bounds (0x0) and was skipped".to_string(),
            });
            continue;
        }

        let lw = layer_w as usize;
        let lh = layer_h as usize;
        if lw as u32 > MAX_TEXTURE_DIMENSION || lh as u32 > MAX_TEXTURE_DIMENSION {
            skipped_layers += 1;
            losses.push(PsdImportLoss {
                layer_name: rec.name.clone(),
                kind: "layer_too_large".to_string(),
                detail: format!("Layer dimensions {lw}x{lh} exceed max {MAX_TEXTURE_DIMENSION}px"),
            });
            continue;
        }

        if &rec.blend_mode != b"norm" && &rec.blend_mode != b"pass" {
            let mode_str = String::from_utf8_lossy(&rec.blend_mode).trim().to_string();
            losses.push(PsdImportLoss {
                layer_name: rec.name.clone(),
                kind: "blend_mode_fallback".to_string(),
                detail: format!(
                    "Blend mode '{mode_str}' is not yet native; imported using Normal source-over"
                ),
            });
        }
        if rec.has_layer_mask {
            losses.push(PsdImportLoss {
                layer_name: rec.name.clone(),
                kind: "layer_mask_ignored".to_string(),
                detail: "PSD layer mask channel was not baked into alpha".to_string(),
            });
        }
        if rec.clipping != 0 {
            losses.push(PsdImportLoss {
                layer_name: rec.name.clone(),
                kind: "clipping_mask_ignored".to_string(),
                detail: "PSD clipping mask flag mapped to standard unclipped part".to_string(),
            });
        }

        let mut red: Option<Vec<u8>> = None;
        let mut green: Option<Vec<u8>> = None;
        let mut blue: Option<Vec<u8>> = None;
        let mut alpha: Option<Vec<u8>> = None;

        for (chan_id, blob) in channel_blobs {
            match chan_id {
                0 => red = Some(decode_psd_channel(blob, lw, lh)?),
                1 => green = Some(decode_psd_channel(blob, lw, lh)?),
                2 => blue = Some(decode_psd_channel(blob, lw, lh)?),
                -1 => alpha = Some(decode_psd_channel(blob, lw, lh)?),
                _ => {} // Mask channels already reported above
            }
        }

        let pixel_count = lw * lh;
        let mut rgba = vec![0u8; pixel_count * 4];
        let mut any_opaque = false;
        for p in 0..pixel_count {
            let a = alpha.as_ref().map(|v| v[p]).unwrap_or(255);
            if a > 0 {
                any_opaque = true;
                rgba[p * 4] = red.as_ref().map(|v| v[p]).unwrap_or(0);
                rgba[p * 4 + 1] = green.as_ref().map(|v| v[p]).unwrap_or(0);
                rgba[p * 4 + 2] = blue.as_ref().map(|v| v[p]).unwrap_or(0);
                rgba[p * 4 + 3] = a;
            }
        }

        if !any_opaque {
            skipped_layers += 1;
            losses.push(PsdImportLoss {
                layer_name: rec.name.clone(),
                kind: "transparent_layer_skipped".to_string(),
                detail: "Layer contained only fully transparent pixels".to_string(),
            });
            continue;
        }

        let tex_id = TextureId(next_id);
        let mesh_id = MeshId(next_id);
        let node_id = NodeId(next_id);
        next_id += 1;

        let texture = TextureAsset::new(tex_id, lw as u32, lh as u32, rgba)?;
        let world_w = (lw as f32) * units_per_px;
        let world_h = (lh as f32) * units_per_px;
        let auto = generate_alpha_mesh(
            mesh_id,
            &texture,
            MeshWorldRect::centered(world_w, world_h),
            AutoMeshOptions {
                density: auto_mesh_density,
                ..AutoMeshOptions::default()
            },
        )?;

        // Map layer center from PSD top-left pixel coords to Hayat2D +Y up project coordinates
        let layer_cx = (rec.left as f32 + rec.right as f32) * 0.5;
        let layer_cy = (rec.top as f32 + rec.bottom as f32) * 0.5;
        let tx = (layer_cx - doc_cx) * units_per_px;
        let ty = (doc_cy - layer_cy) * units_per_px;

        // PSD bit 1 (0x02) in flags means layer is hidden
        let visible = (rec.flags & 0x02) == 0;
        let opacity = (f32::from(rec.opacity) / 255.0).clamp(0.0, 1.0);

        let safe_name = if rec.name.len() > 64 {
            rec.name.chars().take(64).collect()
        } else {
            rec.name.clone()
        };

        doc.add_texture(texture)?;
        doc.add_mesh(auto.mesh)?;
        doc.add_node(SceneNode {
            id: node_id,
            name: safe_name,
            parent_id: None,
            mesh_id,
            texture_id: tex_id,
            transform: Transform2D::new([tx, ty], 0.0, [1.0, 1.0]),
            draw_order: ((idx as i32) + 1) * 10,
            linear_tint: [1.0, 1.0, 1.0],
            opacity,
            visible,
            blend_mode: crate::draw_list::BlendMode::Normal,
            mask_mode: crate::draw_list::MaskMode::None,
            mask_threshold: crate::draw_list::DEFAULT_MASK_THRESHOLD,
            mask_source_ids: Vec::new(),
        })?;
        imported_parts += 1;
    }

    if imported_parts == 0 {
        return Err(CoreError::InvalidPsd {
            message: "PSD contained no importable visible/opaque pixel layers".to_string(),
        });
    }

    let report = PsdImportReport {
        source_width: doc_width,
        source_height: doc_height,
        total_layers_seen: records.len(),
        imported_parts,
        skipped_layers,
        losses,
    };

    Ok((doc, report))
}

/// Encodes a single scanline using Adobe Photoshop PackBits RLE compression.
fn encode_packbits_scanline(row: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut i = 0usize;
    while i < row.len() {
        // Check for run of identical bytes >= 3
        let mut run_len = 1usize;
        while i + run_len < row.len() && run_len < 128 && row[i + run_len] == row[i] {
            run_len += 1;
        }
        if run_len >= 3 {
            let header = (1 - (run_len as i32)) as i8;
            out.push(header as u8);
            out.push(row[i]);
            i += run_len;
        } else {
            let start = i;
            let mut lit_len = 0usize;
            while i < row.len() && lit_len < 128 {
                let mut next_run = 1usize;
                while i + next_run < row.len()
                    && next_run < 3
                    && row[i + next_run] == row[i]
                {
                    next_run += 1;
                }
                if next_run >= 3 && lit_len > 0 {
                    break;
                }
                i += 1;
                lit_len += 1;
            }
            out.push((lit_len - 1) as u8);
            out.extend_from_slice(&row[start..start + lit_len]);
        }
    }
    out
}

fn encode_rle_channel(channel: &[u8], width: usize, height: usize) -> Vec<u8> {
    let mut rows = Vec::with_capacity(height);
    for y in 0..height {
        let row = &channel[y * width..(y + 1) * width];
        rows.push(encode_packbits_scanline(row));
    }
    let mut out = Vec::new();
    out.extend_from_slice(&1u16.to_be_bytes()); // PackBits RLE
    for r in &rows {
        out.extend_from_slice(&(r.len() as u16).to_be_bytes());
    }
    for r in rows {
        out.extend_from_slice(&r);
    }
    out
}

struct SyntheticPsdLayer {
    name: &'static str,
    left: i32,
    top: i32,
    width: usize,
    height: usize,
    blend_mode: [u8; 4],
    opacity: u8,
    visible: bool,
    rgba: Vec<u8>,
}

/// Generates a real, spec-compliant binary PSD v1 (`8BPS`) with PackBits RLE compression,
/// 4 layered parts (`Sky Badge`, `Coral Emblem`, `Multiply Glow`, `Lagoon Star`) plus an
/// intentional `Empty Guide` layer and `mul ` blend mode so tests and Studio users can
/// verify real binary PSD parsing AND explicit loss reporting end-to-end.
pub fn build_sample_psd_bytes() -> Vec<u8> {
    let canvas_w: u32 = 256;
    let canvas_h: u32 = 256;

    let paint_circle = |w: usize, h: usize, rgb: [u8; 3], ring_rgb: [u8; 3]| -> Vec<u8> {
        let mut rgba = vec![0u8; w * h * 4];
        let cx = w as f32 * 0.5;
        let cy = h as f32 * 0.5;
        let r = (w.min(h) as f32) * 0.44;
        for y in 0..h {
            for x in 0..w {
                let d = ((x as f32 + 0.5 - cx).hypot(y as f32 + 0.5 - cy)) - r;
                let cov = (0.5 - d / 2.0).clamp(0.0, 1.0);
                if cov > 0.0 {
                    let is_border = d > -5.5;
                    let col = if is_border { ring_rgb } else { rgb };
                    let idx = (y * w + x) * 4;
                    rgba[idx] = col[0];
                    rgba[idx + 1] = col[1];
                    rgba[idx + 2] = col[2];
                    rgba[idx + 3] = (cov * 255.0).round() as u8;
                }
            }
        }
        rgba
    };

    let paint_diamond = |w: usize, h: usize, rgb: [u8; 3], ring_rgb: [u8; 3]| -> Vec<u8> {
        let mut rgba = vec![0u8; w * h * 4];
        let cx = w as f32 * 0.5;
        let cy = h as f32 * 0.5;
        let r = (w.min(h) as f32) * 0.42;
        for y in 0..h {
            for x in 0..w {
                let d = (x as f32 + 0.5 - cx).abs() + (y as f32 + 0.5 - cy).abs() - r;
                let cov = (0.5 - d / 2.0).clamp(0.0, 1.0);
                if cov > 0.0 {
                    let col = if d > -5.0 { ring_rgb } else { rgb };
                    let idx = (y * w + x) * 4;
                    rgba[idx] = col[0];
                    rgba[idx + 1] = col[1];
                    rgba[idx + 2] = col[2];
                    rgba[idx + 3] = (cov * 255.0).round() as u8;
                }
            }
        }
        rgba
    };

    let layers = vec![
        SyntheticPsdLayer {
            name: "Navy Crest Base",
            left: 36,
            top: 44,
            width: 184,
            height: 184,
            blend_mode: *b"norm",
            opacity: 255,
            visible: true,
            rgba: paint_circle(184, 184, [38, 52, 84], [21, 30, 50]),
        },
        SyntheticPsdLayer {
            name: "Coral Core",
            left: 68,
            top: 64,
            width: 120,
            height: 120,
            blend_mode: *b"norm",
            opacity: 255,
            visible: true,
            rgba: paint_circle(120, 120, [255, 107, 120], [180, 48, 66]),
        },
        SyntheticPsdLayer {
            name: "Multiply Rim Shade",
            left: 96,
            top: 108,
            width: 96,
            height: 96,
            blend_mode: *b"mul ",
            opacity: 192,
            visible: true,
            rgba: paint_circle(96, 96, [120, 96, 170], [64, 48, 108]),
        },
        SyntheticPsdLayer {
            name: "Lagoon Star",
            left: 90,
            top: 86,
            width: 76,
            height: 76,
            blend_mode: *b"norm",
            opacity: 255,
            visible: true,
            rgba: paint_diamond(76, 76, [56, 217, 210], [255, 209, 102]),
        },
        SyntheticPsdLayer {
            name: "Empty Guide Layer",
            left: 0,
            top: 0,
            width: 0,
            height: 0,
            blend_mode: *b"norm",
            opacity: 255,
            visible: true,
            rgba: Vec::new(),
        },
    ];

    // Encode each layer's 4 channels (A, R, G, B)
    let mut layer_channel_blobs: Vec<Vec<(i16, Vec<u8>)>> = Vec::with_capacity(layers.len());
    for l in &layers {
        let count = l.width * l.height;
        if count == 0 {
            let empty_raw = 0u16.to_be_bytes().to_vec();
            layer_channel_blobs.push(vec![
                (-1, empty_raw.clone()),
                (0, empty_raw.clone()),
                (1, empty_raw.clone()),
                (2, empty_raw),
            ]);
            continue;
        }
        let mut r = Vec::with_capacity(count);
        let mut g = Vec::with_capacity(count);
        let mut b = Vec::with_capacity(count);
        let mut a = Vec::with_capacity(count);
        for px in l.rgba.chunks_exact(4) {
            r.push(px[0]);
            g.push(px[1]);
            b.push(px[2]);
            a.push(px[3]);
        }
        layer_channel_blobs.push(vec![
            (-1, encode_rle_channel(&a, l.width, l.height)),
            (0, encode_rle_channel(&r, l.width, l.height)),
            (1, encode_rle_channel(&g, l.width, l.height)),
            (2, encode_rle_channel(&b, l.width, l.height)),
        ]);
    }

    // Build Layer Info Section
    let mut layer_info = Vec::new();
    layer_info.extend_from_slice(&(layers.len() as i16).to_be_bytes());
    for (idx, l) in layers.iter().enumerate() {
        layer_info.extend_from_slice(&l.top.to_be_bytes());
        layer_info.extend_from_slice(&l.left.to_be_bytes());
        layer_info.extend_from_slice(&(l.top + l.height as i32).to_be_bytes());
        layer_info.extend_from_slice(&(l.left + l.width as i32).to_be_bytes());
        let chans = &layer_channel_blobs[idx];
        layer_info.extend_from_slice(&(chans.len() as u16).to_be_bytes());
        for (cid, blob) in chans {
            layer_info.extend_from_slice(&cid.to_be_bytes());
            layer_info.extend_from_slice(&(blob.len() as u32).to_be_bytes());
        }
        layer_info.extend_from_slice(b"8BIM");
        layer_info.extend_from_slice(&l.blend_mode);
        layer_info.push(l.opacity);
        layer_info.push(0); // clipping
        layer_info.push(if l.visible { 0 } else { 0x02 });
        layer_info.push(0); // filler

        // Extra data: mask len (0) + blend ranges len (0) + Pascal name padded to 4 bytes
        let name_bytes = l.name.as_bytes();
        let mut extra = Vec::new();
        extra.extend_from_slice(&0u32.to_be_bytes());
        extra.extend_from_slice(&0u32.to_be_bytes());
        extra.push(name_bytes.len() as u8);
        extra.extend_from_slice(name_bytes);
        let padded = ((name_bytes.len() + 1) + 3) & !3;
        extra.resize(extra.len() + padded - (name_bytes.len() + 1), 0);

        layer_info.extend_from_slice(&(extra.len() as u32).to_be_bytes());
        layer_info.extend_from_slice(&extra);
    }
    for chans in &layer_channel_blobs {
        for (_, blob) in chans {
            layer_info.extend_from_slice(blob);
        }
    }
    if layer_info.len() % 2 != 0 {
        layer_info.push(0);
    }

    let mut layer_mask_section = Vec::new();
    layer_mask_section.extend_from_slice(&(layer_info.len() as u32).to_be_bytes());
    layer_mask_section.extend_from_slice(&layer_info);
    // Global layer mask info len = 0
    layer_mask_section.extend_from_slice(&0u32.to_be_bytes());

    let mut psd = Vec::new();
    // Header
    psd.extend_from_slice(b"8BPS");
    psd.extend_from_slice(&1u16.to_be_bytes());
    psd.extend_from_slice(&[0u8; 6]);
    psd.extend_from_slice(&4u16.to_be_bytes()); // RGBA
    psd.extend_from_slice(&canvas_h.to_be_bytes());
    psd.extend_from_slice(&canvas_w.to_be_bytes());
    psd.extend_from_slice(&8u16.to_be_bytes()); // 8-bit
    psd.extend_from_slice(&3u16.to_be_bytes()); // RGB
    // Empty Color Mode Data + Empty Image Resources
    psd.extend_from_slice(&0u32.to_be_bytes());
    psd.extend_from_slice(&0u32.to_be_bytes());
    // Layer & Mask Section
    psd.extend_from_slice(&(layer_mask_section.len() as u32).to_be_bytes());
    psd.extend_from_slice(&layer_mask_section);
    // Minimal merged Image Data (compression=0, zeroed RGB+A not required by layer parser)
    psd.extend_from_slice(&0u16.to_be_bytes());
    psd
}
