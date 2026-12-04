import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GRAPH_VIEWPORT,
  CURVE_EASING_PRESETS,
  bezierHandleToCanvas,
  buildCurveSvgPath,
  canvasToBezierHandle,
  matchCurvePresetId,
  timeToX,
  valueToY,
  xToTime,
  yToValue,
} from './timelineGraph';

test('time/value <-> SVG pixel projections round-trip accurately within bounds', () => {
  const vp = DEFAULT_GRAPH_VIEWPORT;
  const duration = 4.0;
  const x = timeToX(1.5, duration, vp);
  assert.ok(Math.abs(xToTime(x, duration, vp) - 1.5) < 0.01);

  const y = valueToY(0.25, -1, 1, vp);
  assert.ok(Math.abs(yToValue(y, -1, 1, vp) - 0.25) < 0.01);

  // Clamping at boundaries
  assert.equal(xToTime(-100, duration, vp), 0);
  assert.equal(xToTime(9999, duration, vp), duration);
  assert.equal(yToValue(-100, -1, 1, vp), 1);
  assert.equal(yToValue(9999, -1, 1, vp), -1);
});

test('Bezier handle canvas round-trip and clamping keep handles monotonic and overshoot-capable', () => {
  const vp = DEFAULT_GRAPH_VIEWPORT;
  const kfA = { time: 0.0, value: 0.0 };
  const kfB = { time: 1.0, value: 0.8 };
  const [px, py] = bezierHandleToCanvas(kfA, kfB, [0.34, 1.45], 2.8, -1, 1, vp);
  const [hx, hy] = canvasToBezierHandle(px, py, kfA, kfB, 2.8, -1, 1, vp);
  assert.ok(Math.abs(hx - 0.34) <= 0.02);
  assert.ok(Math.abs(hy - 1.45) <= 0.02);

  // Out-of-bounds pointer drag clamps X inside [0.02, 0.98] and Y inside [-1.6, 2.6]
  const [clampedX, clampedY] = canvasToBezierHandle(-500, -500, kfA, kfB, 2.8, -1, 1, vp);
  assert.equal(clampedX, 0.02);
  assert.equal(clampedY, 2.6);
});

test('SVG path builder consumes Rust curve samples and preset matcher identifies easing modes', () => {
  const vp = DEFAULT_GRAPH_VIEWPORT;
  const path = buildCurveSvgPath(
    [
      [0, 0],
      [1, 0.5],
      [2, 1],
    ],
    2.0,
    0,
    1,
    vp
  );
  assert.ok(path.startsWith('M '));
  assert.equal(path.split(' L ').length, 3);

  const overshoot = CURVE_EASING_PRESETS.find((p) => p.id === 'overshoot')!;
  assert.equal(
    matchCurvePresetId({
      easing: overshoot.easing,
      out_handle: overshoot.outHandle,
      in_handle: overshoot.inHandle,
    }),
    'overshoot'
  );
  assert.equal(
    matchCurvePresetId({
      easing: 'cubic_bezier',
      out_handle: [0.11, 0.77],
      in_handle: [0.89, 0.22],
    }),
    'custom'
  );
  assert.equal(
    matchCurvePresetId({
      easing: 'step',
      out_handle: [0.33, 0.33],
      in_handle: [0.67, 0.67],
    }),
    'step'
  );
});
