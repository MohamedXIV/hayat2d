use crate::error::CoreError;
use crate::ids::{ClipId, Param2DId, ParamId};
use serde::{Deserialize, Serialize};
use std::f32::consts::PI;

pub const TIMELINE_KEYFRAME_MATCH_EPSILON: f32 = 1e-3;
pub const MIN_CLIP_DURATION: f32 = 0.1;
pub const MAX_CLIP_DURATION: f32 = 600.0;
pub const MIN_CLIP_FPS: f32 = 1.0;
pub const MAX_CLIP_FPS: f32 = 120.0;
pub const MAX_CLIP_CROSSFADE_SEC: f32 = 2.0;
pub const MIN_BEZIER_HANDLE_Y: f32 = -2.0;
pub const MAX_BEZIER_HANDLE_Y: f32 = 3.0;
pub const DEFAULT_BEZIER_OUT_HANDLE: [f32; 2] = [0.33, 0.33];
pub const DEFAULT_BEZIER_IN_HANDLE: [f32; 2] = [0.67, 0.67];
pub const CURVE_SAMPLES_PER_SEGMENT: usize = 12;

fn default_bezier_out_handle() -> [f32; 2] {
    DEFAULT_BEZIER_OUT_HANDLE
}

fn default_bezier_in_handle() -> [f32; 2] {
    DEFAULT_BEZIER_IN_HANDLE
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TimelineEasing {
    Linear,
    EaseInOut,
    Step,
    CubicBezier,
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
    #[serde(default = "default_bezier_out_handle")]
    pub out_handle: [f32; 2],
    #[serde(default = "default_bezier_in_handle")]
    pub in_handle: [f32; 2],
}

impl TimelineKeyframe {
    pub fn new(time: f32, value: f32, easing: TimelineEasing) -> Self {
        let (out_handle, in_handle) = match easing {
            TimelineEasing::EaseInOut => ([0.42, 0.0], [0.58, 1.0]),
            _ => (DEFAULT_BEZIER_OUT_HANDLE, DEFAULT_BEZIER_IN_HANDLE),
        };
        Self {
            time,
            value,
            easing,
            out_handle,
            in_handle,
        }
    }

    pub fn cubic_bezier(
        time: f32,
        value: f32,
        out_handle: [f32; 2],
        in_handle: [f32; 2],
    ) -> Self {
        Self {
            time,
            value,
            easing: TimelineEasing::CubicBezier,
            out_handle,
            in_handle,
        }
    }
}

pub fn validate_bezier_handles(
    clip_id: ClipId,
    track_id: &str,
    out_handle: [f32; 2],
    in_handle: [f32; 2],
) -> Result<(), CoreError> {
    for (name, h) in [("out_handle", out_handle), ("in_handle", in_handle)] {
        if !h[0].is_finite() || !h[1].is_finite() {
            return Err(CoreError::NonFiniteValue {
                field: "timeline.keyframe.bezier_handle",
            });
        }
        if !(0.0..=1.0).contains(&h[0]) {
            return Err(CoreError::InvalidClip {
                clip_id,
                message: format!(
                    "track '{track_id}' {name}.x ({}) must be within [0.0, 1.0]",
                    h[0]
                ),
            });
        }
        if !(MIN_BEZIER_HANDLE_Y..=MAX_BEZIER_HANDLE_Y).contains(&h[1]) {
            return Err(CoreError::InvalidClip {
                clip_id,
                message: format!(
                    "track '{track_id}' {name}.y ({}) must be within [{MIN_BEZIER_HANDLE_Y}, {MAX_BEZIER_HANDLE_Y}]",
                    h[1]
                ),
            });
        }
    }
    Ok(())
}

/// Evaluates normalized cubic Bezier Y(x) for endpoints P0=(0,0), P1=out_handle, P2=in_handle, P3=(1,1).
/// Monotonic in X (`0 <= x1, x2 <= 1`); solves B_x(u) = x via Newton-Raphson with guaranteed bisection fallback.
pub fn solve_cubic_bezier_y(x: f32, out_handle: [f32; 2], in_handle: [f32; 2]) -> f32 {
    let target_x = x.clamp(0.0, 1.0);
    if target_x <= 0.0 {
        return 0.0;
    }
    if target_x >= 1.0 {
        return 1.0;
    }
    let x1 = out_handle[0].clamp(0.0, 1.0);
    let y1 = out_handle[1].clamp(MIN_BEZIER_HANDLE_Y, MAX_BEZIER_HANDLE_Y);
    let x2 = in_handle[0].clamp(0.0, 1.0);
    let y2 = in_handle[1].clamp(MIN_BEZIER_HANDLE_Y, MAX_BEZIER_HANDLE_Y);

    let cx = 3.0 * x1;
    let bx = 3.0 * (x2 - x1) - cx;
    let ax = 1.0 - cx - bx;

    let sample_x = |u: f32| -> f32 { ((ax * u + bx) * u + cx) * u };
    let sample_dx = |u: f32| -> f32 { (3.0 * ax * u + 2.0 * bx) * u + cx };

    let mut u = target_x;
    let mut converged = false;
    for _ in 0..8 {
        let err = sample_x(u) - target_x;
        if err.abs() < 1e-6 {
            converged = true;
            break;
        }
        let d = sample_dx(u);
        if d.abs() < 1e-6 {
            break;
        }
        u = (u - err / d).clamp(0.0, 1.0);
    }

    if !converged {
        let mut lo = 0.0f32;
        let mut hi = 1.0f32;
        u = target_x;
        for _ in 0..20 {
            let err = sample_x(u) - target_x;
            if err.abs() < 1e-6 {
                break;
            }
            if err < 0.0 {
                lo = u;
            } else {
                hi = u;
            }
            u = 0.5 * (lo + hi);
        }
    }

    let cy = 3.0 * y1;
    let by = 3.0 * (y2 - y1) - cy;
    let ay = 1.0 - cy - by;
    ((ay * u + by) * u + cy) * u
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
                message: format!(
                    "track '{}' label must be non-empty and up to 64 characters",
                    self.id
                ),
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
            validate_bezier_handles(clip_id, &self.id, kf.out_handle, kf.in_handle)?;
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
                    TimelineEasing::Step => {
                        if raw_t >= 1.0 - 1e-6 {
                            1.0
                        } else {
                            0.0
                        }
                    }
                    TimelineEasing::CubicBezier => {
                        solve_cubic_bezier_y(raw_t, a.out_handle, a.in_handle)
                    }
                };
                return Some(a.value + (b.value - a.value) * t);
            }
        }
        Some(last.value)
    }

    /// Samples exact Rust-evaluated `(time, value)` points across the track so the Studio Graph
    /// Editor renders the authoritative core curve without duplicating Bezier/easing math in TS.
    pub fn sample_curve_points(&self, duration: f32, min_val: f32, max_val: f32) -> Vec<[f32; 2]> {
        if self.keyframes.is_empty() {
            return Vec::new();
        }
        let mut pts = Vec::new();
        let first = self.keyframes[0];
        if first.time > TIMELINE_KEYFRAME_MATCH_EPSILON {
            pts.push([0.0, first.value.clamp(min_val, max_val)]);
        }
        pts.push([first.time, first.value.clamp(min_val, max_val)]);

        for pair in self.keyframes.windows(2) {
            let a = pair[0];
            let b = pair[1];
            match a.easing {
                TimelineEasing::Linear => {
                    pts.push([b.time, b.value.clamp(min_val, max_val)]);
                }
                TimelineEasing::Step => {
                    pts.push([b.time, a.value.clamp(min_val, max_val)]);
                    pts.push([b.time, b.value.clamp(min_val, max_val)]);
                }
                TimelineEasing::EaseInOut | TimelineEasing::CubicBezier => {
                    let steps = CURVE_SAMPLES_PER_SEGMENT;
                    for step in 1..=steps {
                        let frac = step as f32 / steps as f32;
                        let sample_t = a.time + (b.time - a.time) * frac;
                        let raw_val = if step == steps {
                            b.value
                        } else {
                            self.evaluate(sample_t).unwrap_or(b.value)
                        };
                        pts.push([sample_t, raw_val.clamp(min_val, max_val)]);
                    }
                }
            }
        }

        let last = self.keyframes[self.keyframes.len() - 1];
        if duration - last.time > TIMELINE_KEYFRAME_MATCH_EPSILON {
            pts.push([duration, last.value.clamp(min_val, max_val)]);
        }
        pts
    }

    #[allow(clippy::too_many_arguments)]
    pub fn upsert_keyframe(
        &mut self,
        clip_id: ClipId,
        duration: f32,
        time: f32,
        value: f32,
        easing: TimelineEasing,
        out_handle: Option<[f32; 2]>,
        in_handle: Option<[f32; 2]>,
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
        let default_kf = TimelineKeyframe::new(clamped_time, value, easing);
        if let Some(existing) = self
            .keyframes
            .iter_mut()
            .find(|kf| (kf.time - clamped_time).abs() <= TIMELINE_KEYFRAME_MATCH_EPSILON)
        {
            let next_out = out_handle.unwrap_or_else(|| {
                if easing == TimelineEasing::CubicBezier {
                    existing.out_handle
                } else {
                    default_kf.out_handle
                }
            });
            let next_in = in_handle.unwrap_or_else(|| {
                if easing == TimelineEasing::CubicBezier {
                    existing.in_handle
                } else {
                    default_kf.in_handle
                }
            });
            validate_bezier_handles(clip_id, &self.id, next_out, next_in)?;
            existing.value = value;
            existing.easing = easing;
            existing.out_handle = next_out;
            existing.in_handle = next_in;
        } else {
            let next_out = out_handle.unwrap_or(default_kf.out_handle);
            let next_in = in_handle.unwrap_or(default_kf.in_handle);
            validate_bezier_handles(clip_id, &self.id, next_out, next_in)?;
            self.keyframes.push(TimelineKeyframe {
                time: clamped_time,
                value,
                easing,
                out_handle: next_out,
                in_handle: next_in,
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
                message: format!(
                    "fps ({}) must be within [{MIN_CLIP_FPS}, {MAX_CLIP_FPS}]",
                    self.fps
                ),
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
pub struct AnimationClipSummary {
    pub clip_id: u64,
    pub name: String,
    pub duration: f32,
    pub fps: f32,
    pub looping: bool,
    pub track_count: usize,
    pub is_active: bool,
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
    pub curve_samples: Vec<[f32; 2]>,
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
    pub clips: Vec<AnimationClipSummary>,
    pub blend_progress: f32,
    pub blending_from_clip_id: Option<u64>,
}
