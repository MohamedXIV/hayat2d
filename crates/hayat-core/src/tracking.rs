use crate::error::CoreError;
use crate::expression::ExpressionBlendMode;
use crate::ids::{Param2DId, ParamId, TrackingBindingId};
use serde::{Deserialize, Serialize};

pub const DEFAULT_TRACKING_ATTACK_SEC: f32 = 0.04;
pub const DEFAULT_TRACKING_RELEASE_SEC: f32 = 0.12;
pub const MAX_TRACKING_SMOOTH_SEC: f32 = 3.0;
pub const MIN_TRACKING_CURVE: f32 = 0.2;
pub const MAX_TRACKING_CURVE: f32 = 4.0;
pub const TRACKING_SETTLE_EPSILON: f32 = 1e-3;

/// Standardized normalized live input channels (audio lip-sync + face/pose tracking).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrackingChannel {
    /// Normalized microphone / voice RMS loudness in `[0.0, 1.0]`.
    AudioVolume,
    /// Vocal low-mid formant energy / jaw openness in `[0.0, 1.0]`.
    AudioVowelOpen,
    /// Horizontal head yaw in `[-1.0, 1.0]`.
    HeadYaw,
    /// Vertical head pitch in `[-1.0, 1.0]`.
    HeadPitch,
    /// Left eye blink closure in `[0.0, 1.0]`.
    EyeBlinkLeft,
    /// Right eye blink closure in `[0.0, 1.0]`.
    EyeBlinkRight,
    /// Averaged binocular blink closure in `[0.0, 1.0]`.
    EyeBlinkAverage,
    /// Smile intensity in `[0.0, 1.0]`.
    Smile,
}

/// Rig parameter axis targeted by a live tracking binding.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TrackingTarget {
    #[serde(rename = "param_1d")]
    Param1D { param_id: ParamId },
    #[serde(rename = "param_2d_x")]
    Param2DX { param_id: Param2DId },
    #[serde(rename = "param_2d_y")]
    Param2DY { param_id: Param2DId },
}

/// Transient normalized live tracking & audio frame pushed from browser WebAudio/tracking bridges.
/// Rust owns 100% of noise gating, response curves, attack/release smoothing, and composition.
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
pub struct LiveTrackingFrame {
    #[serde(default)]
    pub audio_volume: f32,
    #[serde(default)]
    pub audio_vowel_open: f32,
    #[serde(default)]
    pub head_yaw: f32,
    #[serde(default)]
    pub head_pitch: f32,
    #[serde(default)]
    pub eye_blink_left: f32,
    #[serde(default)]
    pub eye_blink_right: f32,
    #[serde(default)]
    pub smile: f32,
}

impl LiveTrackingFrame {
    pub fn validate(&self) -> Result<(), CoreError> {
        let fields = [
            ("tracking.audio_volume", self.audio_volume),
            ("tracking.audio_vowel_open", self.audio_vowel_open),
            ("tracking.head_yaw", self.head_yaw),
            ("tracking.head_pitch", self.head_pitch),
            ("tracking.eye_blink_left", self.eye_blink_left),
            ("tracking.eye_blink_right", self.eye_blink_right),
            ("tracking.smile", self.smile),
        ];
        for (field, v) in fields {
            if !v.is_finite() {
                return Err(CoreError::NonFiniteValue { field });
            }
        }
        Ok(())
    }

    pub fn sample_channel(&self, channel: TrackingChannel) -> f32 {
        match channel {
            TrackingChannel::AudioVolume => self.audio_volume.clamp(0.0, 1.0),
            TrackingChannel::AudioVowelOpen => self.audio_vowel_open.clamp(0.0, 1.0),
            TrackingChannel::HeadYaw => self.head_yaw.clamp(-1.0, 1.0),
            TrackingChannel::HeadPitch => self.head_pitch.clamp(-1.0, 1.0),
            TrackingChannel::EyeBlinkLeft => self.eye_blink_left.clamp(0.0, 1.0),
            TrackingChannel::EyeBlinkRight => self.eye_blink_right.clamp(0.0, 1.0),
            TrackingChannel::EyeBlinkAverage => {
                0.5 * (self.eye_blink_left.clamp(0.0, 1.0) + self.eye_blink_right.clamp(0.0, 1.0))
            }
            TrackingChannel::Smile => self.smile.clamp(0.0, 1.0),
        }
    }
}

/// Persisted live tracking / audio lip-sync routing rule stored in `.hayat` & `HAYAT2D_RUNTIME` v1.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TrackingBinding {
    pub id: TrackingBindingId,
    pub name: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub channel: TrackingChannel,
    pub target: TrackingTarget,
    pub input_min: f32,
    pub input_max: f32,
    pub output_min: f32,
    pub output_max: f32,
    #[serde(default = "default_attack_sec")]
    pub attack_sec: f32,
    #[serde(default = "default_release_sec")]
    pub release_sec: f32,
    #[serde(default = "default_curve")]
    pub curve: f32,
    #[serde(default)]
    pub blend_mode: ExpressionBlendMode,
}

fn default_true() -> bool {
    true
}

fn default_attack_sec() -> f32 {
    DEFAULT_TRACKING_ATTACK_SEC
}

fn default_release_sec() -> f32 {
    DEFAULT_TRACKING_RELEASE_SEC
}

fn default_curve() -> f32 {
    1.0
}

impl TrackingBinding {
    pub fn validate(&self) -> Result<(), CoreError> {
        let trimmed = self.name.trim();
        if trimmed.is_empty() || trimmed.len() > 64 {
            return Err(CoreError::InvalidTrackingBinding {
                binding_id: self.id,
                message: "tracking binding name must be 1..=64 characters".to_string(),
            });
        }
        let nums = [
            self.input_min,
            self.input_max,
            self.output_min,
            self.output_max,
            self.attack_sec,
            self.release_sec,
            self.curve,
        ];
        if nums.iter().any(|v| !v.is_finite()) {
            return Err(CoreError::InvalidTrackingBinding {
                binding_id: self.id,
                message: "tracking binding parameters must be finite".to_string(),
            });
        }
        if (self.input_max - self.input_min).abs() <= 1e-5 {
            return Err(CoreError::InvalidTrackingBinding {
                binding_id: self.id,
                message: "input_min and input_max must define a non-zero span".to_string(),
            });
        }
        if self.attack_sec < 0.0 || self.attack_sec > MAX_TRACKING_SMOOTH_SEC {
            return Err(CoreError::InvalidTrackingBinding {
                binding_id: self.id,
                message: format!(
                    "attack_sec ({}) must be within [0.0, {MAX_TRACKING_SMOOTH_SEC}]",
                    self.attack_sec
                ),
            });
        }
        if self.release_sec < 0.0 || self.release_sec > MAX_TRACKING_SMOOTH_SEC {
            return Err(CoreError::InvalidTrackingBinding {
                binding_id: self.id,
                message: format!(
                    "release_sec ({}) must be within [0.0, {MAX_TRACKING_SMOOTH_SEC}]",
                    self.release_sec
                ),
            });
        }
        if self.curve < MIN_TRACKING_CURVE || self.curve > MAX_TRACKING_CURVE {
            return Err(CoreError::InvalidTrackingBinding {
                binding_id: self.id,
                message: format!(
                    "curve ({}) must be within [{MIN_TRACKING_CURVE}, {MAX_TRACKING_CURVE}]",
                    self.curve
                ),
            });
        }
        Ok(())
    }

    /// Maps a raw normalized channel reading through noise gate `[input_min, input_max]`,
    /// response gamma `curve`, and output remap `[output_min, output_max]`.
    pub fn map_raw_value(&self, raw: f32) -> f32 {
        let span = self.input_max - self.input_min;
        if span.abs() <= 1e-6 {
            return self.output_min;
        }
        let u = ((raw - self.input_min) / span).clamp(0.0, 1.0);
        let shaped = if (self.curve - 1.0).abs() <= 1e-5 {
            u
        } else {
            u.powf(self.curve)
        };
        self.output_min + (self.output_max - self.output_min) * shaped
    }
}

/// Transient runtime attack/release envelope state for a single `TrackingBinding`.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct TrackingBindingRuntimeState {
    pub raw_input: f32,
    pub target_output: f32,
    pub smoothed_output: f32,
}

impl TrackingBindingRuntimeState {
    pub fn step(&mut self, binding: &TrackingBinding, raw_input: f32, dt: f32) {
        self.raw_input = raw_input;
        self.target_output = binding.map_raw_value(raw_input);
        if dt <= 0.0 {
            return;
        }
        let diff = self.target_output - self.smoothed_output;
        if diff.abs() <= TRACKING_SETTLE_EPSILON {
            self.smoothed_output = self.target_output;
            return;
        }
        let rising = self.target_output.abs() > self.smoothed_output.abs()
            || (self.target_output > self.smoothed_output && self.smoothed_output >= 0.0);
        let tau = if rising {
            binding.attack_sec
        } else {
            binding.release_sec
        };
        if tau <= 1e-5 {
            self.smoothed_output = self.target_output;
        } else {
            let alpha = 1.0 - (-dt / tau).exp();
            self.smoothed_output += diff * alpha;
            if (self.target_output - self.smoothed_output).abs() <= TRACKING_SETTLE_EPSILON {
                self.smoothed_output = self.target_output;
            }
        }
    }

    pub fn decay_to_zero(&mut self, binding: &TrackingBinding, dt: f32) {
        self.raw_input = 0.0;
        self.target_output = 0.0;
        if dt <= 0.0 {
            return;
        }
        if self.smoothed_output.abs() <= TRACKING_SETTLE_EPSILON {
            self.smoothed_output = 0.0;
            return;
        }
        if binding.release_sec <= 1e-5 {
            self.smoothed_output = 0.0;
        } else {
            let alpha = 1.0 - (-dt / binding.release_sec).exp();
            self.smoothed_output += (0.0 - self.smoothed_output) * alpha;
            if self.smoothed_output.abs() <= TRACKING_SETTLE_EPSILON {
                self.smoothed_output = 0.0;
            }
        }
    }

    pub fn is_settled(&self) -> bool {
        (self.target_output - self.smoothed_output).abs() <= TRACKING_SETTLE_EPSILON
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TrackingBindingSnapshot {
    pub binding_id: u64,
    pub name: String,
    pub enabled: bool,
    pub channel: TrackingChannel,
    pub target: TrackingTarget,
    pub input_min: f32,
    pub input_max: f32,
    pub output_min: f32,
    pub output_max: f32,
    pub attack_sec: f32,
    pub release_sec: f32,
    pub curve: f32,
    pub blend_mode: ExpressionBlendMode,
    pub raw_input: f32,
    pub target_output: f32,
    pub smoothed_output: f32,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracking_envelope_attack_release_and_noise_gate_are_exact() {
        let binding = TrackingBinding {
            id: TrackingBindingId(1),
            name: "Lip-Sync Mouth Open".to_string(),
            enabled: true,
            channel: TrackingChannel::AudioVolume,
            target: TrackingTarget::Param1D {
                param_id: ParamId(4),
            },
            input_min: 0.05,
            input_max: 0.55,
            output_min: 0.0,
            output_max: 1.0,
            attack_sec: 0.03,
            release_sec: 0.15,
            curve: 1.0,
            blend_mode: ExpressionBlendMode::Add,
        };
        binding.validate().expect("binding valid");

        assert!((binding.map_raw_value(0.03) - 0.0).abs() < 1e-6);
        assert!((binding.map_raw_value(0.30) - 0.5).abs() < 1e-6);
        assert!((binding.map_raw_value(0.95) - 1.0).abs() < 1e-6);

        let mut st = TrackingBindingRuntimeState::default();
        st.step(&binding, 0.55, 0.03);
        let expected_rise = 1.0 - (-1.0f32).exp();
        assert!((st.smoothed_output - expected_rise).abs() < 1e-4);
        assert!(!st.is_settled());

        let peak = st.smoothed_output;
        st.step(&binding, 0.0, 0.03);
        let expected_after_release = peak * (-0.03f32 / 0.15).exp();
        assert!((st.smoothed_output - expected_after_release).abs() < 1e-4);
        assert!(st.smoothed_output > 0.5);

        for _ in 0..50 {
            st.step(&binding, 0.0, 0.03);
        }
        assert!(st.is_settled());
        assert!(st.smoothed_output.abs() < 1e-4);
    }
}
