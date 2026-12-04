use crate::error::CoreError;
use crate::ids::{ExpressionId, NodeId, Param2DId, ParamId};
use serde::{Deserialize, Serialize};

pub const DEFAULT_EXPRESSION_FADE_SEC: f32 = 0.25;
pub const MAX_EXPRESSION_FADE_SEC: f32 = 5.0;
pub const EXPRESSION_WEIGHT_EPSILON: f32 = 1e-4;

/// How an expression entry combines with the base/timeline parameter or opacity value.
/// Matches industry Live2D Cubism / Inochi2D expression blending semantics.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExpressionBlendMode {
    /// Adds `value * weight` on top of the current evaluated value.
    #[default]
    Add,
    /// Multiplies the current evaluated value by `lerp(1.0, value, weight)`.
    Multiply,
    /// Interpolates the current evaluated value toward `value` by `weight`.
    Override,
}

impl ExpressionBlendMode {
    pub fn apply(self, current: f32, target: f32, weight: f32) -> f32 {
        let w = weight.clamp(0.0, 1.0);
        if w <= 0.0 {
            return current;
        }
        match self {
            Self::Add => current + target * w,
            Self::Multiply => current * (1.0 + (target - 1.0) * w),
            Self::Override => current + (target - current) * w,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct ExpressionParam1DEntry {
    pub param_id: ParamId,
    pub value: f32,
    #[serde(default)]
    pub blend_mode: ExpressionBlendMode,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct ExpressionParam2DEntry {
    pub param_id: Param2DId,
    pub x: f32,
    pub y: f32,
    #[serde(default)]
    pub blend_mode: ExpressionBlendMode,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct ExpressionNodeOpacityEntry {
    pub node_id: NodeId,
    pub opacity: f32,
    #[serde(default = "default_override_blend")]
    pub blend_mode: ExpressionBlendMode,
}

fn default_override_blend() -> ExpressionBlendMode {
    ExpressionBlendMode::Override
}

fn default_fade_sec() -> f32 {
    DEFAULT_EXPRESSION_FADE_SEC
}

/// Authored named Expression / Blend Shape preset combining 1D parameters, 2D parameters,
/// and optional part opacity overrides with smooth cubic fade-in / fade-out transitions.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Expression {
    pub id: ExpressionId,
    pub name: String,
    #[serde(default = "default_fade_sec")]
    pub fade_in_sec: f32,
    #[serde(default = "default_fade_sec")]
    pub fade_out_sec: f32,
    #[serde(default)]
    pub param_1d_entries: Vec<ExpressionParam1DEntry>,
    #[serde(default)]
    pub param_2d_entries: Vec<ExpressionParam2DEntry>,
    #[serde(default)]
    pub node_opacity_entries: Vec<ExpressionNodeOpacityEntry>,
}

impl Expression {
    pub fn validate(&self) -> Result<(), CoreError> {
        let trimmed = self.name.trim();
        if trimmed.is_empty() || trimmed.len() > 64 {
            return Err(CoreError::InvalidExpression {
                expression_id: self.id,
                message: "expression name must be non-empty and up to 64 characters".to_string(),
            });
        }
        if !self.fade_in_sec.is_finite()
            || self.fade_in_sec < 0.0
            || self.fade_in_sec > MAX_EXPRESSION_FADE_SEC
        {
            return Err(CoreError::InvalidExpression {
                expression_id: self.id,
                message: format!(
                    "fade_in_sec ({}) must be finite and within [0.0, {MAX_EXPRESSION_FADE_SEC}]",
                    self.fade_in_sec
                ),
            });
        }
        if !self.fade_out_sec.is_finite()
            || self.fade_out_sec < 0.0
            || self.fade_out_sec > MAX_EXPRESSION_FADE_SEC
        {
            return Err(CoreError::InvalidExpression {
                expression_id: self.id,
                message: format!(
                    "fade_out_sec ({}) must be finite and within [0.0, {MAX_EXPRESSION_FADE_SEC}]",
                    self.fade_out_sec
                ),
            });
        }
        for e in &self.param_1d_entries {
            if !e.value.is_finite() {
                return Err(CoreError::NonFiniteValue {
                    field: "expression.param_1d.value",
                });
            }
        }
        for e in &self.param_2d_entries {
            if !e.x.is_finite() || !e.y.is_finite() {
                return Err(CoreError::NonFiniteValue {
                    field: "expression.param_2d.xy",
                });
            }
        }
        for e in &self.node_opacity_entries {
            if !e.opacity.is_finite() || e.opacity < -1.0 || e.opacity > 1.0 {
                return Err(CoreError::InvalidExpression {
                    expression_id: self.id,
                    message: format!(
                        "node opacity entry ({}) must be finite and within [-1.0, 1.0]",
                        e.opacity
                    ),
                });
            }
        }
        Ok(())
    }
}

/// Deterministic transient fade state for a single runtime expression weight.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ExpressionRuntimeState {
    pub current_weight: f32,
    pub target_weight: f32,
    pub start_weight: f32,
    pub fade_duration: f32,
    pub elapsed: f32,
}

impl Default for ExpressionRuntimeState {
    fn default() -> Self {
        Self {
            current_weight: 0.0,
            target_weight: 0.0,
            start_weight: 0.0,
            fade_duration: 0.0,
            elapsed: 0.0,
        }
    }
}

impl ExpressionRuntimeState {
    pub fn set_target(&mut self, target: f32, fade_in_sec: f32, fade_out_sec: f32, instant: bool) {
        let clamped = target.clamp(0.0, 1.0);
        let duration = if clamped >= self.current_weight {
            fade_in_sec.max(0.0)
        } else {
            fade_out_sec.max(0.0)
        };
        if instant || duration <= 1e-5 || (clamped - self.current_weight).abs() <= 1e-6 {
            self.current_weight = clamped;
            self.target_weight = clamped;
            self.start_weight = clamped;
            self.fade_duration = 0.0;
            self.elapsed = 0.0;
        } else {
            self.start_weight = self.current_weight;
            self.target_weight = clamped;
            self.fade_duration = duration;
            self.elapsed = 0.0;
        }
    }

    pub fn is_settled(&self) -> bool {
        (self.current_weight - self.target_weight).abs() <= EXPRESSION_WEIGHT_EPSILON
    }

    pub fn step(&mut self, dt_seconds: f32) {
        if self.is_settled() {
            self.current_weight = self.target_weight;
            return;
        }
        if self.fade_duration <= 1e-5 {
            self.current_weight = self.target_weight;
            return;
        }
        self.elapsed = (self.elapsed + dt_seconds.max(0.0)).min(self.fade_duration);
        let t = (self.elapsed / self.fade_duration).clamp(0.0, 1.0);
        // Cubic Hermite smoothstep for organic expression transitions
        let eased = t * t * (3.0 - 2.0 * t);
        self.current_weight =
            (self.start_weight + (self.target_weight - self.start_weight) * eased).clamp(0.0, 1.0);
        if t >= 1.0 - 1e-6 {
            self.current_weight = self.target_weight;
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ExpressionSnapshot {
    pub expression_id: u64,
    pub name: String,
    pub fade_in_sec: f32,
    pub fade_out_sec: f32,
    pub current_weight: f32,
    pub target_weight: f32,
    pub is_active: bool,
    pub param_1d_entries: Vec<ExpressionParam1DEntry>,
    pub param_2d_entries: Vec<ExpressionParam2DEntry>,
    pub node_opacity_entries: Vec<ExpressionNodeOpacityEntry>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expression_blend_modes_and_smoothstep_fade_are_exact() {
        // Add, Multiply, Override at half weight
        assert!((ExpressionBlendMode::Add.apply(0.2, 0.6, 0.5) - 0.5).abs() < 1e-6);
        assert!((ExpressionBlendMode::Multiply.apply(0.8, 0.5, 0.5) - 0.6).abs() < 1e-6);
        assert!((ExpressionBlendMode::Override.apply(0.2, 1.0, 0.5) - 0.6).abs() < 1e-6);

        // Smoothstep fade-in over 0.4s
        let mut st = ExpressionRuntimeState::default();
        st.set_target(1.0, 0.4, 0.2, false);
        assert!(!st.is_settled());
        st.step(0.2); // t = 0.5 -> smoothstep(0.5) = 0.5
        assert!((st.current_weight - 0.5).abs() < 1e-5);
        st.step(0.2); // t = 1.0 -> settled at 1.0
        assert!(st.is_settled());
        assert!((st.current_weight - 1.0).abs() < 1e-6);

        // Instant override settles immediately
        st.set_target(0.35, 0.4, 0.2, true);
        assert!(st.is_settled());
        assert!((st.current_weight - 0.35).abs() < 1e-6);
    }
}
