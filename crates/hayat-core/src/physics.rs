use crate::error::CoreError;
use crate::ids::{Param2DId, ParamId, PhysicsRigId};
use serde::{Deserialize, Serialize};

pub const MIN_SPRING_STIFFNESS: f32 = 1.0;
pub const MAX_SPRING_STIFFNESS: f32 = 200.0;
pub const MIN_SPRING_DAMPING: f32 = 0.5;
pub const MAX_SPRING_DAMPING: f32 = 40.0;
pub const MIN_SPRING_INPUT_GAIN: f32 = -5.0;
pub const MAX_SPRING_INPUT_GAIN: f32 = 5.0;
pub const MIN_SPRING_VELOCITY_GAIN: f32 = -3.0;
pub const MAX_SPRING_VELOCITY_GAIN: f32 = 3.0;
pub const MIN_SPRING_MAX_OUTPUT: f32 = 0.05;
pub const MAX_SPRING_MAX_OUTPUT: f32 = 2.0;
pub const PHYSICS_MAX_SUBSTEP_DT: f32 = 1.0 / 120.0;
pub const PHYSICS_MAX_STEP_DT: f32 = 0.1;
pub const PHYSICS_SETTLE_EPSILON: f32 = 5e-4;

fn default_true() -> bool {
    true
}

/// Source channel driving a deterministic spring/pendulum physics rig.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PhysicsDriverSource {
    #[serde(rename = "param_2d_x")]
    Param2DX { param_id: Param2DId },
    #[serde(rename = "param_2d_y")]
    Param2DY { param_id: Param2DId },
    #[serde(rename = "param_1d")]
    Param1D { param_id: ParamId },
}

/// Persisted deterministic spring-damper physics rig configuration.
/// Drives additive secondary motion on a target 1D parameter from an input parameter channel.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SpringPhysicsRig {
    pub id: PhysicsRigId,
    pub name: String,
    pub driver: PhysicsDriverSource,
    pub target_param_id: ParamId,
    pub stiffness: f32,
    pub damping: f32,
    pub input_gain: f32,
    pub velocity_gain: f32,
    pub max_output: f32,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

impl SpringPhysicsRig {
    pub fn validate(&self) -> Result<(), CoreError> {
        let trimmed = self.name.trim();
        if trimmed.is_empty() || trimmed.len() > 64 {
            return Err(CoreError::InvalidPhysicsRig {
                rig_id: self.id,
                message: "name must be non-empty and up to 64 characters".to_string(),
            });
        }
        if !self.stiffness.is_finite()
            || !(MIN_SPRING_STIFFNESS..=MAX_SPRING_STIFFNESS).contains(&self.stiffness)
        {
            return Err(CoreError::InvalidPhysicsRig {
                rig_id: self.id,
                message: format!(
                    "stiffness ({}) must be finite and within [{MIN_SPRING_STIFFNESS}, {MAX_SPRING_STIFFNESS}]",
                    self.stiffness
                ),
            });
        }
        if !self.damping.is_finite()
            || !(MIN_SPRING_DAMPING..=MAX_SPRING_DAMPING).contains(&self.damping)
        {
            return Err(CoreError::InvalidPhysicsRig {
                rig_id: self.id,
                message: format!(
                    "damping ({}) must be finite and within [{MIN_SPRING_DAMPING}, {MAX_SPRING_DAMPING}]",
                    self.damping
                ),
            });
        }
        if !self.input_gain.is_finite()
            || !(MIN_SPRING_INPUT_GAIN..=MAX_SPRING_INPUT_GAIN).contains(&self.input_gain)
        {
            return Err(CoreError::InvalidPhysicsRig {
                rig_id: self.id,
                message: format!(
                    "input_gain ({}) must be finite and within [{MIN_SPRING_INPUT_GAIN}, {MAX_SPRING_INPUT_GAIN}]",
                    self.input_gain
                ),
            });
        }
        if !self.velocity_gain.is_finite()
            || !(MIN_SPRING_VELOCITY_GAIN..=MAX_SPRING_VELOCITY_GAIN).contains(&self.velocity_gain)
        {
            return Err(CoreError::InvalidPhysicsRig {
                rig_id: self.id,
                message: format!(
                    "velocity_gain ({}) must be finite and within [{MIN_SPRING_VELOCITY_GAIN}, {MAX_SPRING_VELOCITY_GAIN}]",
                    self.velocity_gain
                ),
            });
        }
        if !self.max_output.is_finite()
            || !(MIN_SPRING_MAX_OUTPUT..=MAX_SPRING_MAX_OUTPUT).contains(&self.max_output)
        {
            return Err(CoreError::InvalidPhysicsRig {
                rig_id: self.id,
                message: format!(
                    "max_output ({}) must be finite and within [{MIN_SPRING_MAX_OUTPUT}, {MAX_SPRING_MAX_OUTPUT}]",
                    self.max_output
                ),
            });
        }
        Ok(())
    }

    pub fn steady_target(&self, driver_value: f32) -> f32 {
        (driver_value * self.input_gain).clamp(-self.max_output, self.max_output)
    }
}

/// Transient runtime integration state for a spring rig (never persisted in `.hayat` files).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpringRuntimeState {
    pub position: f32,
    pub velocity: f32,
    pub last_driver_value: f32,
}

impl SpringRuntimeState {
    pub fn settled_at(rig: &SpringPhysicsRig, driver_value: f32) -> Self {
        Self {
            position: rig.steady_target(driver_value),
            velocity: 0.0,
            last_driver_value: driver_value,
        }
    }

    pub fn is_settled(&self, rig: &SpringPhysicsRig, current_driver: f32) -> bool {
        if !rig.enabled {
            return true;
        }
        let steady = rig.steady_target(current_driver);
        (current_driver - self.last_driver_value).abs() <= 1e-4
            && (self.position - steady).abs() <= PHYSICS_SETTLE_EPSILON
            && self.velocity.abs() <= PHYSICS_SETTLE_EPSILON
    }

    /// Deterministically integrates the spring-damper ODE over `dt` seconds using fixed-cap
    /// semi-implicit Euler substepping (`<= 1/120s`) so playback stays stable across frame rates.
    pub fn step(&mut self, rig: &SpringPhysicsRig, current_driver: f32, dt: f32) {
        if !rig.enabled || dt <= 0.0 {
            self.last_driver_value = current_driver;
            return;
        }

        let clamped_dt = dt.min(PHYSICS_MAX_STEP_DT);
        let prev_driver = self.last_driver_value;
        let driver_delta = current_driver - prev_driver;
        let driver_vel = (driver_delta / clamped_dt).clamp(-12.0, 12.0);

        let steps = ((clamped_dt / PHYSICS_MAX_SUBSTEP_DT).ceil() as u32).max(1);
        let sub_dt = clamped_dt / (steps as f32);

        for step_idx in 1..=steps {
            let frac = (step_idx as f32) / (steps as f32);
            let interp_driver = prev_driver + driver_delta * frac;
            let target = (interp_driver * rig.input_gain - driver_vel * rig.velocity_gain)
                .clamp(-rig.max_output, rig.max_output);

            let accel = rig.stiffness * (target - self.position) - rig.damping * self.velocity;
            self.velocity += accel * sub_dt;
            self.position += self.velocity * sub_dt;

            if self.position > rig.max_output {
                self.position = rig.max_output;
                if self.velocity > 0.0 {
                    self.velocity = 0.0;
                }
            } else if self.position < -rig.max_output {
                self.position = -rig.max_output;
                if self.velocity < 0.0 {
                    self.velocity = 0.0;
                }
            }
        }

        self.last_driver_value = current_driver;

        // Snap negligible residual energy so auto-sleep settles cleanly to exact equilibrium.
        let steady = rig.steady_target(current_driver);
        if driver_delta.abs() <= 1e-5
            && (self.position - steady).abs() <= PHYSICS_SETTLE_EPSILON
            && self.velocity.abs() <= PHYSICS_SETTLE_EPSILON
        {
            self.position = steady;
            self.velocity = 0.0;
        }
    }
}

/// Read-only runtime snapshot exposed to Studio UI, WASM, SDK, and MCP inspection.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PhysicsRigSnapshot {
    pub rig_id: u64,
    pub name: String,
    pub driver: PhysicsDriverSource,
    pub target_param_id: u64,
    pub target_param_name: String,
    pub stiffness: f32,
    pub damping: f32,
    pub input_gain: f32,
    pub velocity_gain: f32,
    pub max_output: f32,
    pub enabled: bool,
    pub current_output: f32,
    pub current_velocity: f32,
    pub driver_value: f32,
    pub is_settled: bool,
}
