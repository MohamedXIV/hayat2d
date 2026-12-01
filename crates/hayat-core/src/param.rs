use crate::error::CoreError;
use crate::ids::{NodeId, ParamId};
use serde::{Deserialize, Serialize};

/// Tolerance used when matching an evaluation value to an existing authored keyform knot.
pub const KEYFORM_MATCH_EPSILON: f32 = 1e-4;

/// Interpolation mode between adjacent authored 1D keyforms.
/// Informed by Inox2D's `InterpolateMode` (BSD-2-Clause), adapted to Hayat2D's
/// arbitrary per-parameter ranges (`docs/ENGINE_CONTRACT.md` v0.1).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum InterpolateMode {
    Linear,
    Nearest,
}

/// Authored vertex-displacement keyform at a specific 1D parameter coordinate.
/// Deltas are stored in local rest-mesh space (`[dx, dy]` per vertex) and composed
/// additively before the node's canonical `T × R × S` world matrix.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Keyform1D {
    pub key_value: f32,
    pub vertex_deltas: Vec<[f32; 2]>,
}

/// Validated 1D rigging parameter with arbitrary `[min, max]` range, explicit
/// persisted `default_value`, and strictly sorted authored keyforms.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Parameter1D {
    pub id: ParamId,
    pub name: String,
    pub node_id: NodeId,
    pub min: f32,
    pub max: f32,
    pub default_value: f32,
    pub interpolate_mode: InterpolateMode,
    pub keyforms: Vec<Keyform1D>,
}

/// Immutable host-facing snapshot of a 1D parameter separating persisted document
/// state (`default_value`, `keyform_values`, `document_revision`) from transient
/// runtime preview state (`effective_value`, `is_preview_active`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ParameterSnapshot {
    pub param_id: u64,
    pub name: String,
    pub node_id: u64,
    pub min: f32,
    pub max: f32,
    pub default_value: f32,
    pub effective_value: f32,
    pub is_preview_active: bool,
    pub document_revision: u32,
    pub keyform_values: Vec<f32>,
    pub matched_keyform_index: Option<usize>,
}

impl Parameter1D {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        id: ParamId,
        name: impl Into<String>,
        node_id: NodeId,
        min: f32,
        max: f32,
        default_value: f32,
        interpolate_mode: InterpolateMode,
        keyforms: Vec<Keyform1D>,
    ) -> Result<Self, CoreError> {
        let param = Self {
            id,
            name: name.into(),
            node_id,
            min,
            max,
            default_value,
            interpolate_mode,
            keyforms,
        };
        param.validate()?;
        Ok(param)
    }

    pub fn validate(&self) -> Result<(), CoreError> {
        if !self.min.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "parameter.min",
            });
        }
        if !self.max.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "parameter.max",
            });
        }
        if self.min >= self.max {
            return Err(CoreError::InvalidParameterRange {
                param_id: self.id,
                min: self.min,
                max: self.max,
            });
        }
        if !self.default_value.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "parameter.default_value",
            });
        }
        if self.default_value < self.min || self.default_value > self.max {
            return Err(CoreError::DefaultOutOfRange {
                param_id: self.id,
                default_value: self.default_value,
                min: self.min,
                max: self.max,
            });
        }
        if self.keyforms.is_empty() {
            return Err(CoreError::EmptyKeyforms { param_id: self.id });
        }

        let expected_vertex_count = self.keyforms[0].vertex_deltas.len();
        let mut prev_key: Option<f32> = None;

        for kf in &self.keyforms {
            if !kf.key_value.is_finite() {
                return Err(CoreError::NonFiniteValue {
                    field: "keyform.key_value",
                });
            }
            if kf.key_value < self.min || kf.key_value > self.max {
                return Err(CoreError::KeyformOutOfRange {
                    param_id: self.id,
                    key_value: kf.key_value,
                    min: self.min,
                    max: self.max,
                });
            }
            if let Some(prev) = prev_key {
                if kf.key_value <= prev + 1e-6 {
                    return Err(CoreError::UnsortedOrDuplicateKeyform {
                        param_id: self.id,
                        key_value: kf.key_value,
                    });
                }
            }
            prev_key = Some(kf.key_value);

            if kf.vertex_deltas.len() != expected_vertex_count {
                return Err(CoreError::MismatchedKeyformVertexCount {
                    param_id: self.id,
                    expected: expected_vertex_count,
                    actual: kf.vertex_deltas.len(),
                });
            }
            for delta in &kf.vertex_deltas {
                if !delta[0].is_finite() || !delta[1].is_finite() {
                    return Err(CoreError::NonFiniteValue {
                        field: "keyform.vertex_deltas",
                    });
                }
            }
        }

        Ok(())
    }

    pub fn vertex_count(&self) -> usize {
        self.keyforms
            .first()
            .map(|kf| kf.vertex_deltas.len())
            .unwrap_or(0)
    }

    /// Rejects non-finite values and clamps finite values deterministically to `[min, max]`.
    pub fn clamp_value(&self, value: f32) -> Result<f32, CoreError> {
        if !value.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "parameter.value",
            });
        }
        Ok(value.clamp(self.min, self.max))
    }

    /// Deterministically evaluates per-vertex `[dx, dy]` displacement vectors at `value`.
    ///
    /// Behavior:
    /// - Rejects `NaN` and `±Inf`.
    /// - Clamps finite inputs outside `[min, max]` to `[min, max]`.
    /// - Returns exact endpoint keyforms at or outside the outer authored knots.
    /// - Guards against degenerate zero-width intervals so division by zero can never occur.
    pub fn evaluate_deltas(&self, value: f32) -> Result<(f32, Vec<[f32; 2]>), CoreError> {
        let clamped = self.clamp_value(value)?;
        let last_idx = self.keyforms.len() - 1;

        if last_idx == 0 || clamped <= self.keyforms[0].key_value {
            return Ok((clamped, self.keyforms[0].vertex_deltas.clone()));
        }
        if clamped >= self.keyforms[last_idx].key_value {
            return Ok((clamped, self.keyforms[last_idx].vertex_deltas.clone()));
        }

        // Locate bracketing interval [lo, hi] such that keyforms[lo] <= clamped <= keyforms[hi].
        let (lo, hi) = match self
            .keyforms
            .binary_search_by(|kf| kf.key_value.total_cmp(&clamped))
        {
            Ok(exact) => return Ok((clamped, self.keyforms[exact].vertex_deltas.clone())),
            Err(insert_pos) => (insert_pos - 1, insert_pos),
        };

        let k0 = &self.keyforms[lo];
        let k1 = &self.keyforms[hi];
        let span = k1.key_value - k0.key_value;

        // Degenerate range guard (zero-width interval cannot divide by zero -> NaN)
        if span.abs() <= 1e-7 {
            return Ok((clamped, k0.vertex_deltas.clone()));
        }

        match self.interpolate_mode {
            InterpolateMode::Nearest => {
                if (k1.key_value - clamped) < (clamped - k0.key_value) {
                    Ok((clamped, k1.vertex_deltas.clone()))
                } else {
                    Ok((clamped, k0.vertex_deltas.clone()))
                }
            }
            InterpolateMode::Linear => {
                let t = ((clamped - k0.key_value) / span).clamp(0.0, 1.0);
                let mut out = Vec::with_capacity(k0.vertex_deltas.len());
                for (d0, d1) in k0.vertex_deltas.iter().zip(k1.vertex_deltas.iter()) {
                    out.push([
                        d0[0] + (d1[0] - d0[0]) * t,
                        d0[1] + (d1[1] - d0[1]) * t,
                    ]);
                }
                Ok((clamped, out))
            }
        }
    }

    /// Inserts or updates a persisted keyform at `key_value` while preserving sorted order.
    pub fn upsert_keyform(
        &mut self,
        key_value: f32,
        vertex_deltas: Vec<[f32; 2]>,
    ) -> Result<(), CoreError> {
        if !key_value.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "keyform.key_value",
            });
        }
        if key_value < self.min || key_value > self.max {
            return Err(CoreError::KeyformOutOfRange {
                param_id: self.id,
                key_value,
                min: self.min,
                max: self.max,
            });
        }
        let expected = self.vertex_count();
        if vertex_deltas.len() != expected {
            return Err(CoreError::MismatchedKeyformVertexCount {
                param_id: self.id,
                expected,
                actual: vertex_deltas.len(),
            });
        }
        for delta in &vertex_deltas {
            if !delta[0].is_finite() || !delta[1].is_finite() {
                return Err(CoreError::NonFiniteValue {
                    field: "keyform.vertex_deltas",
                });
            }
        }

        if let Some(existing) = self
            .keyforms
            .iter_mut()
            .find(|kf| (kf.key_value - key_value).abs() <= KEYFORM_MATCH_EPSILON)
        {
            existing.vertex_deltas = vertex_deltas;
            return Ok(());
        }

        let insert_idx = self
            .keyforms
            .partition_point(|kf| kf.key_value < key_value);
        self.keyforms.insert(
            insert_idx,
            Keyform1D {
                key_value,
                vertex_deltas,
            },
        );
        self.validate()
    }

    pub fn snapshot(
        &self,
        effective_value: f32,
        is_preview_active: bool,
        document_revision: u32,
    ) -> ParameterSnapshot {
        let matched_keyform_index = self
            .keyforms
            .iter()
            .position(|kf| (kf.key_value - effective_value).abs() <= KEYFORM_MATCH_EPSILON);
        ParameterSnapshot {
            param_id: self.id.0,
            name: self.name.clone(),
            node_id: self.node_id.0,
            min: self.min,
            max: self.max,
            default_value: self.default_value,
            effective_value,
            is_preview_active,
            document_revision,
            keyform_values: self.keyforms.iter().map(|kf| kf.key_value).collect(),
            matched_keyform_index,
        }
    }
}
