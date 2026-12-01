use crate::error::CoreError;
use crate::ids::{ClipId, Param2DId, ParamId};
use serde::{Deserialize, Serialize};
use std::f32::consts::PI;

pub const TIMELINE_KEYFRAME_MATCH_EPSILON: f32 = 1e-3;
pub const MIN_CLIP_DURATION: f32 = 0.1;
pub const MAX_CLIP_DURATION: f32 = 600.0;
pub const MIN_CLIP_FPS: f32 = 1.0;
pub const MAX_CLIP_FPS: f32 = 120.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TimelineEasing {
    Linear,
    EaseInOut,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TimelineTarget {
    #[serde(rename = "param_1d")]
    Param1D { param_id: ParamId },
    #[serde(rename = "param_2d_x")]
    Param2DX { param_id: Param2DId },
    #[serde(rename = "param_2d_y")]
    Param2DY { param_id: Param2DId },
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct TimelineKeyframe {
    pub time: f32,
    pub value: f32,
    pub easing: TimelineEasing,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TimelineTrack {
    pub id: String,
    pub label: String,
    pub target: TimelineTarget,
    pub keyframes: Vec<TimelineKeyframe>,
}

impl TimelineTrack {
    pub fn validate(&self, clip_id: ClipId, duration: f32) -> Result<(), CoreError> {
        let id_trimmed = self.id.trim();
        if id_trimmed.is_empty() || id_trimmed.len() > 64 {
            return Err(CoreError::InvalidClip {
                clip_id,
                message: "track id must be non-empty and up to 64 characters".to_string(),
            });
        }
        let label_trimmed = self.label.trim();
        if label_trimmed.is_empty() || label_trimmed.len() > 64 {
            return Err(CoreError::InvalidClip {
                clip_id,
                message: format!("track '{}' label must be non-empty and up to 64 characters", self.id),
            });
        }
        let mut prev_time: Option<f32> = None;
        for kf in &self.keyframes {
            if !kf.time.is_finite() || !kf.value.is_finite() {
                return Err(CoreError::NonFiniteValue {
                    field: "timeline.keyframe",
                });
            }
            if kf.time < 0.0 || kf.time > duration + TIMELINE_KEYFRAME_MATCH_EPSILON {
                return Err(CoreError::InvalidClip {
                    clip_id,
                    message: format!(
                        "track '{}' keyframe time ({}) outside clip duration [0, {duration}]",
                        self.id, kf.time
                    ),
                });
            }
            if let Some(prev) = prev_time {
                if kf.time <= prev {
                    return Err(CoreError::InvalidClip {
                        clip_id,
                        message: format!(
                            "track '{}' keyframes must be strictly increasing in time",
                            self.id
                        ),
                    });
                }
            }
            prev_time = Some(kf.time);
        }
        Ok(())
    }

    pub fn evaluate(&self, time: f32) -> Option<f32> {
        if self.keyframes.is_empty() || !time.is_finite() {
            return None;
        }
        if self.keyframes.len() == 1 || time <= self.keyframes[0].time {
            return Some(self.keyframes[0].value);
        }
        let last = self.keyframes[self.keyframes.len() - 1];
        if time >= last.time {
            return Some(last.value);
        }
        for pair in self.keyframes.windows(2) {
            let a = pair[0];
            let b = pair[1];
            if time >= a.time && time <= b.time {
                let span = b.time - a.time;
                if span <= 1e-6 {
                    return Some(b.value);
                }
                let raw_t = ((time - a.time) / span).clamp(0.0, 1.0);
                let t = match a.easing {
                    TimelineEasing::Linear => raw_t,
                    TimelineEasing::EaseInOut => 0.5 - 0.5 * (PI * raw_t).cos(),
                };
                return Some(a.value + (b.value - a.value) * t);
            }
        }
        Some(last.value)
    }

    pub fn upsert_keyframe(
        &mut self,
        clip_id: ClipId,
        duration: f32,
        time: f32,
        value: f32,
        easing: TimelineEasing,
    ) -> Result<(), CoreError> {
        if !time.is_finite() || !value.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "timeline.keyframe",
            });
        }
        if time < 0.0 || time > duration + TIMELINE_KEYFRAME_MATCH_EPSILON {
            return Err(CoreError::InvalidClip {
                clip_id,
                message: format!("keyframe time ({time}) outside clip duration [0, {duration}]"),
            });
        }
        let clamped_time = time.clamp(0.0, duration);
        if let Some(existing) = self
            .keyframes
            .iter_mut()
            .find(|kf| (kf.time - clamped_time).abs() <= TIMELINE_KEYFRAME_MATCH_EPSILON)
        {
            existing.value = value;
            existing.easing = easing;
        } else {
            self.keyframes.push(TimelineKeyframe {
                time: clamped_time,
                value,
                easing,
            });
            self.keyframes
                .sort_by(|a, b| a.time.total_cmp(&b.time));
        }
        Ok(())
    }

    pub fn delete_keyframe(&mut self, clip_id: ClipId, time: f32) -> Result<bool, CoreError> {
        if !time.is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "timeline.delete_time",
            });
        }
        let before = self.keyframes.len();
        self.keyframes
            .retain(|kf| (kf.time - time).abs() > TIMELINE_KEYFRAME_MATCH_EPSILON);
        if self.keyframes.len() == before {
            return Err(CoreError::InvalidClip {
                clip_id,
                message: format!(
                    "no keyframe found on track '{}' within tolerance of {time:.3}s",
                    self.id
                ),
            });
        }
        Ok(true)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AnimationClip {
    pub id: ClipId,
    pub name: String,
    pub duration: f32,
    pub fps: f32,
    pub looping: bool,
    pub tracks: Vec<TimelineTrack>,
}

impl AnimationClip {
    pub fn validate(&self) -> Result<(), CoreError> {
        let trimmed = self.name.trim();
        if trimmed.is_empty() || trimmed.len() > 64 {
            return Err(CoreError::InvalidClip {
                clip_id: self.id,
                message: "clip name must be non-empty and up to 64 characters".to_string(),
            });
        }
        if !self.duration.is_finite()
            || !(MIN_CLIP_DURATION..=MAX_CLIP_DURATION).contains(&self.duration)
        {
            return Err(CoreError::InvalidClip {
                clip_id: self.id,
                message: format!(
                    "duration ({}) must be within [{MIN_CLIP_DURATION}, {MAX_CLIP_DURATION}]",
                    self.duration
                ),
            });
        }
        if !self.fps.is_finite() || !(MIN_CLIP_FPS..=MAX_CLIP_FPS).contains(&self.fps) {
            return Err(CoreError::InvalidClip {
                clip_id: self.id,
                message: format!("fps ({}) must be within [{MIN_CLIP_FPS}, {MAX_CLIP_FPS}]", self.fps),
            });
        }
        let mut seen_ids = std::collections::HashSet::new();
        for track in &self.tracks {
            if !seen_ids.insert(track.id.clone()) {
                return Err(CoreError::InvalidClip {
                    clip_id: self.id,
                    message: format!("duplicate track id '{}'", track.id),
                });
            }
            track.validate(self.id, self.duration)?;
        }
        Ok(())
    }

    pub fn wrap_or_clamp_time(&self, time: f32) -> f32 {
        if self.looping {
            time.rem_euclid(self.duration)
        } else {
            time.clamp(0.0, self.duration)
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TimelineTrackSnapshot {
    pub id: String,
    pub label: String,
    pub target: TimelineTarget,
    pub min: f32,
    pub max: f32,
    pub current_value: f32,
    pub keyframes: Vec<TimelineKeyframe>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TimelineSnapshot {
    pub clip_id: u64,
    pub name: String,
    pub duration: f32,
    pub fps: f32,
    pub looping: bool,
    pub current_time: f32,
    pub timeline_active: bool,
    pub physics_enabled: bool,
    pub is_physics_settled: bool,
    pub tracks: Vec<TimelineTrackSnapshot>,
}
