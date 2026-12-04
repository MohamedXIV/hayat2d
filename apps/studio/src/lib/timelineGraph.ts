import type { TimelineEasing, TimelineKeyframe } from '@hayat2d/sdk';

export interface GraphViewport {
  width: number;
  height: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
}

export const DEFAULT_GRAPH_VIEWPORT: GraphViewport = {
  width: 680,
  height: 146,
  padLeft: 38,
  padRight: 16,
  padTop: 14,
  padBottom: 16,
};

export type CurvePresetId = 'linear' | 'smooth' | 'snappy' | 'overshoot' | 'step';

export interface CurveEasingPreset {
  id: CurvePresetId;
  label: string;
  easing: TimelineEasing;
  outHandle: [number, number];
  inHandle: [number, number];
}

export const CURVE_EASING_PRESETS: readonly CurveEasingPreset[] = [
  {
    id: 'linear',
    label: 'Linear',
    easing: 'linear',
    outHandle: [0.33, 0.33],
    inHandle: [0.67, 0.67],
  },
  {
    id: 'smooth',
    label: 'Smooth',
    easing: 'ease_in_out',
    outHandle: [0.42, 0.0],
    inHandle: [0.58, 1.0],
  },
  {
    id: 'snappy',
    label: 'Snappy',
    easing: 'cubic_bezier',
    outHandle: [0.16, 1.0],
    inHandle: [0.3, 1.0],
  },
  {
    id: 'overshoot',
    label: 'Bounce',
    easing: 'cubic_bezier',
    outHandle: [0.34, 1.45],
    inHandle: [0.64, 1.0],
  },
  {
    id: 'step',
    label: 'Step',
    easing: 'step',
    outHandle: [0.33, 0.33],
    inHandle: [0.67, 0.67],
  },
] as const;

export function plotBounds(vp: GraphViewport) {
  const innerWidth = Math.max(1, vp.width - vp.padLeft - vp.padRight);
  const innerHeight = Math.max(1, vp.height - vp.padTop - vp.padBottom);
  return { innerWidth, innerHeight };
}

export function timeToX(time: number, duration: number, vp: GraphViewport): number {
  const safeDuration = duration > 1e-6 ? duration : 1;
  const { innerWidth } = plotBounds(vp);
  const ratio = Math.max(0, Math.min(1, time / safeDuration));
  return vp.padLeft + ratio * innerWidth;
}

export function xToTime(px: number, duration: number, vp: GraphViewport): number {
  const safeDuration = duration > 1e-6 ? duration : 1;
  const { innerWidth } = plotBounds(vp);
  const ratio = Math.max(0, Math.min(1, (px - vp.padLeft) / innerWidth));
  return Math.round(ratio * safeDuration * 1000) / 1000;
}

export function valueToY(value: number, min: number, max: number, vp: GraphViewport): number {
  const span = max - min > 1e-6 ? max - min : 1;
  const { innerHeight } = plotBounds(vp);
  const norm = (value - min) / span;
  return vp.padTop + (1 - norm) * innerHeight;
}

export function yToValue(py: number, min: number, max: number, vp: GraphViewport): number {
  const span = max - min > 1e-6 ? max - min : 1;
  const { innerHeight } = plotBounds(vp);
  const norm = 1 - (py - vp.padTop) / innerHeight;
  const clamped = Math.max(min, Math.min(max, min + norm * span));
  return Math.round(clamped * 1000) / 1000;
}

/**
 * Projects a normalized cubic Bezier handle `[hx, hy]` on segment `kfA -> kfB` into SVG canvas pixels.
 * When `kfA.value === kfB.value`, uses a synthetic visual amplitude so handles remain reachable.
 */
export function bezierHandleToCanvas(
  kfA: Pick<TimelineKeyframe, 'time' | 'value'>,
  kfB: Pick<TimelineKeyframe, 'time' | 'value'>,
  handle: [number, number],
  duration: number,
  min: number,
  max: number,
  vp: GraphViewport
): [number, number] {
  const xA = timeToX(kfA.time, duration, vp);
  const xB = timeToX(kfB.time, duration, vp);
  const yA = valueToY(kfA.value, min, max, vp);
  const yB = valueToY(kfB.value, min, max, vp);
  const dx = xB - xA;
  const dy = yB - yA;
  const px = xA + handle[0] * dx;
  const py = Math.abs(dy) < 2 ? yA - (handle[1] - 0.5) * 28 : yA + handle[1] * dy;
  return [px, py];
}

/**
 * Maps an SVG canvas pointer coordinate back into a normalized clamped cubic Bezier handle `[hx, hy]`.
 */
export function canvasToBezierHandle(
  px: number,
  py: number,
  kfA: Pick<TimelineKeyframe, 'time' | 'value'>,
  kfB: Pick<TimelineKeyframe, 'time' | 'value'>,
  duration: number,
  min: number,
  max: number,
  vp: GraphViewport
): [number, number] {
  const xA = timeToX(kfA.time, duration, vp);
  const xB = timeToX(kfB.time, duration, vp);
  const yA = valueToY(kfA.value, min, max, vp);
  const yB = valueToY(kfB.value, min, max, vp);
  const dx = xB - xA;
  const dy = yB - yA;
  const rawX = Math.abs(dx) < 1e-4 ? 0.5 : (px - xA) / dx;
  const rawY = Math.abs(dy) < 2 ? 0.5 - (py - yA) / 28 : (py - yA) / dy;
  const clampedX = Math.max(0.02, Math.min(0.98, rawX));
  const clampedY = Math.max(-1.6, Math.min(2.6, rawY));
  return [Math.round(clampedX * 100) / 100, Math.round(clampedY * 100) / 100];
}

/**
 * Builds an SVG path string directly from Rust's authoritative `curveSamples` pairs `[time, value]`.
 */
export function buildCurveSvgPath(
  samples: readonly [number, number][],
  duration: number,
  min: number,
  max: number,
  vp: GraphViewport
): string {
  if (samples.length === 0) return '';
  return samples
    .map(([t, v], idx) => {
      const x = timeToX(t, duration, vp).toFixed(1);
      const y = valueToY(v, min, max, vp).toFixed(1);
      return `${idx === 0 ? 'M' : 'L'} ${x} ${y}`;
    })
    .join(' ');
}

export function matchCurvePresetId(
  kf: Pick<TimelineKeyframe, 'easing' | 'out_handle' | 'in_handle'>
): CurvePresetId | 'custom' {
  if (kf.easing === 'linear') return 'linear';
  if (kf.easing === 'ease_in_out') return 'smooth';
  if (kf.easing === 'step') return 'step';
  for (const preset of CURVE_EASING_PRESETS) {
    if (preset.easing !== 'cubic_bezier') continue;
    const matchOut =
      Math.abs(kf.out_handle[0] - preset.outHandle[0]) < 0.03 &&
      Math.abs(kf.out_handle[1] - preset.outHandle[1]) < 0.03;
    const matchIn =
      Math.abs(kf.in_handle[0] - preset.inHandle[0]) < 0.03 &&
      Math.abs(kf.in_handle[1] - preset.inHandle[1]) < 0.03;
    if (matchOut && matchIn) return preset.id;
  }
  return 'custom';
}
