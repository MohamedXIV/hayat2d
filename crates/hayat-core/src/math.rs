use crate::error::CoreError;
use glam::{Mat4, Vec2, Vec3, Vec4};
use serde::{Deserialize, Serialize};

/// Analytical geometry comparison tolerance documented in docs/ENGINE_CONTRACT.md v0.1.
pub const GEOMETRY_TOLERANCE: f32 = 1e-5;

/// Minimum positive signed triangle area accepted for authored rest triangles in project units^2.
pub const REST_AREA_EPSILON: f32 = 1e-6;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Transform2D {
    pub translation: [f32; 2],
    /// Positive counterclockwise rotation in radians.
    pub rotation: f32,
    pub scale: [f32; 2],
    /// Local pivot point in project units.
    #[serde(default)]
    pub pivot: [f32; 2],
}

impl Default for Transform2D {
    fn default() -> Self {
        Self {
            translation: [0.0, 0.0],
            rotation: 0.0,
            scale: [1.0, 1.0],
            pivot: [0.0, 0.0],
        }
    }
}

impl Transform2D {
    pub fn new(translation: [f32; 2], rotation: f32, scale: [f32; 2]) -> Self {
        Self {
            translation,
            rotation,
            scale,
            pivot: [0.0, 0.0],
        }
    }

    pub fn validate(&self) -> Result<(), CoreError> {
        if !self.translation[0].is_finite() || !self.translation[1].is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "transform.translation",
            });
        }
        if !self.rotation.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "transform.rotation",
            });
        }
        if !self.scale[0].is_finite() || !self.scale[1].is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "transform.scale",
            });
        }
        if !self.pivot[0].is_finite() || !self.pivot[1].is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "transform.pivot",
            });
        }
        Ok(())
    }

    /// Canonical local transform matrix (column vectors, column-major storage):
    /// L = T(t) * T(p) * R(r) * S(s) * T(-p)
    /// Rightmost operation acts first.
    pub fn local_matrix(&self) -> Mat4 {
        let t = Mat4::from_translation(Vec3::new(self.translation[0], self.translation[1], 0.0));
        let tp = Mat4::from_translation(Vec3::new(self.pivot[0], self.pivot[1], 0.0));
        let r = Mat4::from_rotation_z(self.rotation);
        let s = Mat4::from_scale(Vec3::new(self.scale[0], self.scale[1], 1.0));
        let t_neg_p = Mat4::from_translation(Vec3::new(-self.pivot[0], -self.pivot[1], 0.0));
        t * tp * r * s * t_neg_p
    }
}

/// Canonical hierarchy composition: W_child = W_parent * L_child.
#[inline]
pub fn compose_world_matrix(parent_world: Mat4, child_local: Mat4) -> Mat4 {
    parent_world * child_local
}

/// Transforms a 2D point as column vector [x, y, 0, 1]^T by matrix M.
#[inline]
pub fn transform_point_2d(matrix: Mat4, point: [f32; 2]) -> [f32; 2] {
    let v = matrix * Vec4::new(point[0], point[1], 0.0, 1.0);
    [v.x, v.y]
}

/// Signed triangle area in canonical XY (+X right, +Y up).
/// Positive area => counterclockwise (CCW) viewed from +Z.
#[inline]
pub fn signed_triangle_area_2d(a: [f32; 2], b: [f32; 2], c: [f32; 2]) -> f32 {
    let ab = Vec2::new(b[0] - a[0], b[1] - a[1]);
    let ac = Vec2::new(c[0] - a[0], c[1] - a[1]);
    0.5 * (ab.x * ac.y - ab.y * ac.x)
}

/// Converts a normalized sRGB channel [0, 1] to linear sRGB.
#[inline]
pub fn srgb_channel_to_linear(c: f32) -> f32 {
    let c = c.clamp(0.0, 1.0);
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

/// Converts a normalized linear sRGB channel [0, 1] to sRGB.
#[inline]
pub fn linear_channel_to_srgb(c: f32) -> f32 {
    let c = c.clamp(0.0, 1.0);
    if c <= 0.0031308 {
        c * 12.92
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    }
}

#[inline]
pub fn srgb_u8_to_linear(value: u8) -> f32 {
    srgb_channel_to_linear(f32::from(value) / 255.0)
}

#[inline]
pub fn linear_to_srgb_u8(value: f32) -> u8 {
    (linear_channel_to_srgb(value) * 255.0).round().clamp(0.0, 255.0) as u8
}

/// Premultiplies straight linear RGB by linear coverage alpha.
#[inline]
pub fn premultiply_linear_rgba(straight_linear_rgb: [f32; 3], alpha: f32) -> [f32; 4] {
    let a = alpha.clamp(0.0, 1.0);
    [
        straight_linear_rgb[0] * a,
        straight_linear_rgb[1] * a,
        straight_linear_rgb[2] * a,
        a,
    ]
}

/// Canonical normal source-over compositing in linear premultiplied RGBA space:
/// Pout = Ps + Pd * (1 - as), aout = as + ad * (1 - as)
#[inline]
pub fn source_over_premul(src: [f32; 4], dst: [f32; 4]) -> [f32; 4] {
    let inv_sa = 1.0 - src[3];
    [
        src[0] + dst[0] * inv_sa,
        src[1] + dst[1] * inv_sa,
        src[2] + dst[2] * inv_sa,
        src[3] + dst[3] * inv_sa,
    ]
}

/// Unpremultiplies linear premultiplied RGBA into straight 8-bit sRGB RGBA for PNG export.
/// Zero-alpha output RGB is explicitly zeroed per ENGINE_CONTRACT.md v0.1.
pub fn unpremultiply_linear_to_straight_srgb_u8(premul: [f32; 4]) -> [u8; 4] {
    let alpha = premul[3].clamp(0.0, 1.0);
    if alpha <= 1e-6 {
        return [0, 0, 0, 0];
    }
    let r = linear_to_srgb_u8(premul[0] / alpha);
    let g = linear_to_srgb_u8(premul[1] / alpha);
    let b = linear_to_srgb_u8(premul[2] / alpha);
    let a = (alpha * 255.0).round().clamp(0.0, 255.0) as u8;
    [r, g, b, a]
}
