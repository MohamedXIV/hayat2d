'use client';

import React, { useMemo, useRef, useState } from 'react';
import type { TimelineEasing, TimelineTrackSnapshot } from '@hayat2d/sdk';
import {
  CURVE_EASING_PRESETS,
  DEFAULT_GRAPH_VIEWPORT,
  bezierHandleToCanvas,
  buildCurveSvgPath,
  canvasToBezierHandle,
  matchCurvePresetId,
  timeToX,
  valueToY,
  xToTime,
  yToValue,
  type CurvePresetId,
} from '../lib/timelineGraph';

interface TimelineGraphEditorProps {
  track: TimelineTrackSnapshot;
  duration: number;
  currentTime: number;
  onScrub: (timeSeconds: number) => void;
  onUpsertKeyframe: (args: {
    trackId: string;
    time: number;
    value: number;
    easing: TimelineEasing;
    outHandle?: [number, number];
    inHandle?: [number, number];
  }) => void;
}

type ActiveDragState =
  | {
      kind: 'keyframe';
      keyIndex: number;
      time: number;
      value: number;
      easing: TimelineEasing;
      outHandle: [number, number];
      inHandle: [number, number];
    }
  | {
      kind: 'out_handle' | 'in_handle';
      keyIndex: number;
      time: number;
      value: number;
      outHandle: [number, number];
      inHandle: [number, number];
    }
  | { kind: 'scrub' }
  | null;

const KEY_MATCH_EPSILON = 0.06;

export function TimelineGraphEditor({
  track,
  duration,
  currentTime,
  onScrub,
  onUpsertKeyframe,
}: TimelineGraphEditorProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selectedKeyIndex, setSelectedKeyIndex] = useState<number>(0);
  const [dragState, setDragState] = useState<ActiveDragState>(null);

  const vp = DEFAULT_GRAPH_VIEWPORT;

  const effectiveKeyIndex = useMemo(() => {
    if (track.keyframes.length === 0) return -1;
    const atPlayhead = track.keyframes.findIndex(
      (kf) => Math.abs(kf.time - currentTime) <= KEY_MATCH_EPSILON
    );
    if (atPlayhead >= 0) return atPlayhead;
    return Math.min(Math.max(0, selectedKeyIndex), track.keyframes.length - 1);
  }, [track.keyframes, currentTime, selectedKeyIndex]);

  const selectedKf =
    effectiveKeyIndex >= 0 ? track.keyframes[effectiveKeyIndex] ?? null : null;
  const nextKf =
    effectiveKeyIndex >= 0 && effectiveKeyIndex + 1 < track.keyframes.length
      ? track.keyframes[effectiveKeyIndex + 1]
      : null;

  const activeOutHandle: [number, number] =
    dragState &&
    (dragState.kind === 'out_handle' || dragState.kind === 'in_handle') &&
    dragState.keyIndex === effectiveKeyIndex
      ? dragState.outHandle
      : selectedKf?.out_handle ?? [0.33, 0.33];

  const activeInHandle: [number, number] =
    dragState &&
    (dragState.kind === 'out_handle' || dragState.kind === 'in_handle') &&
    dragState.keyIndex === effectiveKeyIndex
      ? dragState.inHandle
      : selectedKf?.in_handle ?? [0.67, 0.67];

  const svgPointFromEvent = (e: React.PointerEvent<Element>): [number, number] => {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return [0, 0];
    const sx = ((e.clientX - rect.left) / rect.width) * vp.width;
    const sy = ((e.clientY - rect.top) / rect.height) * vp.height;
    return [sx, sy];
  };

  const curvePath = useMemo(
    () => buildCurveSvgPath(track.curveSamples, duration, track.min, track.max, vp),
    [track.curveSamples, duration, track.min, track.max, vp]
  );

  const timeTicks = useMemo(() => {
    const count = Math.max(2, Math.min(9, Math.round(duration) + 1));
    return Array.from({ length: count }, (_, idx) => (duration * idx) / (count - 1));
  }, [duration]);

  const valueTicks = useMemo(() => {
    const mid = (track.min + track.max) * 0.5;
    return [track.max, mid, track.min];
  }, [track.min, track.max]);

  const playheadX = timeToX(currentTime, duration, vp);
  const currentValueY = valueToY(track.currentValue, track.min, track.max, vp);

  const activePresetId = selectedKf ? matchCurvePresetId(selectedKf) : 'smooth';

  const applyPreset = (presetId: CurvePresetId) => {
    if (!selectedKf) return;
    const preset = CURVE_EASING_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onUpsertKeyframe({
      trackId: track.id,
      time: selectedKf.time,
      value: selectedKf.value,
      easing: preset.easing,
      outHandle: preset.outHandle,
      inHandle: preset.inHandle,
    });
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState) return;
    const [sx, sy] = svgPointFromEvent(e);
    if (dragState.kind === 'scrub') {
      onScrub(xToTime(sx, duration, vp));
      return;
    }
    if (dragState.kind === 'keyframe') {
      const nextVal = yToValue(sy, track.min, track.max, vp);
      setDragState({ ...dragState, value: nextVal });
      return;
    }
    if ((dragState.kind === 'out_handle' || dragState.kind === 'in_handle') && selectedKf && nextKf) {
      const nextHandle = canvasToBezierHandle(
        sx,
        sy,
        selectedKf,
        nextKf,
        duration,
        track.min,
        track.max,
        vp
      );
      setDragState({
        ...dragState,
        outHandle: dragState.kind === 'out_handle' ? nextHandle : dragState.outHandle,
        inHandle: dragState.kind === 'in_handle' ? nextHandle : dragState.inHandle,
      });
    }
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState) return;
    const finished = dragState;
    setDragState(null);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if capture already released
    }
    if (finished.kind === 'keyframe') {
      onUpsertKeyframe({
        trackId: track.id,
        time: finished.time,
        value: finished.value,
        easing: finished.easing,
        outHandle: finished.outHandle,
        inHandle: finished.inHandle,
      });
    } else if (finished.kind === 'out_handle' || finished.kind === 'in_handle') {
      onUpsertKeyframe({
        trackId: track.id,
        time: finished.time,
        value: finished.value,
        easing: 'cubic_bezier',
        outHandle: finished.outHandle,
        inHandle: finished.inHandle,
      });
    }
  };

  const outHandlePx =
    selectedKf && nextKf
      ? bezierHandleToCanvas(
          selectedKf,
          nextKf,
          activeOutHandle,
          duration,
          track.min,
          track.max,
          vp
        )
      : null;

  const inHandlePx =
    selectedKf && nextKf
      ? bezierHandleToCanvas(
          selectedKf,
          nextKf,
          activeInHandle,
          duration,
          track.min,
          track.max,
          vp
        )
      : null;

  const selectedPx =
    selectedKf
      ? [
          timeToX(selectedKf.time, duration, vp),
          valueToY(
            dragState?.kind === 'keyframe' && dragState.keyIndex === effectiveKeyIndex
              ? dragState.value
              : selectedKf.value,
            track.min,
            track.max,
            vp
          ),
        ]
      : null;

  const nextPx =
    nextKf
      ? [timeToX(nextKf.time, duration, vp), valueToY(nextKf.value, track.min, track.max, vp)]
      : null;

  return (
    <div
      data-testid="timeline-graph-editor"
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      {/* Compact Curve Easing Controls Strip */}
      <div
        className="flex h-7 shrink-0 items-center justify-between gap-2 border-b px-2.5"
        style={{
          backgroundColor: 'var(--dcc-bar)',
          borderColor: 'var(--dcc-border)',
        }}
      >
        <div className="flex items-center gap-1">
          <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
            Curve
          </span>
          {CURVE_EASING_PRESETS.map((preset) => {
            const isSelected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`graph-easing-${preset.id}`}
                disabled={!selectedKf}
                aria-pressed={isSelected}
                onClick={() => applyPreset(preset.id)}
                className="h-5 whitespace-nowrap rounded border px-1.5 text-[10px] font-medium transition-colors disabled:opacity-40"
                style={{
                  backgroundColor: isSelected
                    ? 'color-mix(in srgb, var(--accent-primary) 18%, var(--dcc-panel))'
                    : 'var(--dcc-panel)',
                  borderColor: isSelected ? 'var(--accent-primary)' : 'var(--dcc-border)',
                  color: isSelected ? 'var(--fg-primary)' : 'var(--fg-secondary)',
                }}
              >
                {preset.label}
              </button>
            );
          })}
          {activePresetId === 'custom' && (
            <span className="tabular-nums pl-1 font-mono text-[10px] text-[var(--accent-sunlight)]">
              Custom Bezier
            </span>
          )}
        </div>

        {selectedKf ? (
          <div
            data-testid="graph-selected-key-meta"
            className="tabular-nums flex items-center gap-2 font-mono text-[10px] text-[var(--fg-secondary)]"
          >
            <span>
              t={selectedKf.time.toFixed(2)}s
            </span>
            <span aria-hidden="true">·</span>
            <span>
              val={
                (dragState?.kind === 'keyframe' && dragState.keyIndex === effectiveKeyIndex
                  ? dragState.value
                  : selectedKf.value
                ).toFixed(2)
              }
            </span>
            {nextKf && selectedKf.easing !== 'step' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="hidden xl:inline text-[var(--fg-muted)]">
                  out({activeOutHandle[0].toFixed(2)},{activeOutHandle[1].toFixed(2)}) in(
                  {activeInHandle[0].toFixed(2)},{activeInHandle[1].toFixed(2)})
                </span>
              </>
            )}
          </div>
        ) : (
          <span className="text-[10px] text-[var(--fg-muted)]">Select a keyframe</span>
        )}
      </div>

      {/* Interactive SVG Curve Canvas */}
      <div className="relative min-h-0 flex-1 overflow-hidden px-1 py-0.5">
        <svg
          ref={svgRef}
          data-testid="timeline-graph-svg"
          viewBox={`0 0 ${vp.width} ${vp.height}`}
          preserveAspectRatio="none"
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget) return;
            const [sx] = svgPointFromEvent(e);
            setDragState({ kind: 'scrub' });
            e.currentTarget.setPointerCapture(e.pointerId);
            onScrub(xToTime(sx, duration, vp));
          }}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerCancel={handleSvgPointerUp}
          className="h-full w-full cursor-crosshair touch-none"
        >
          {/* Horizontal Value Gridlines & Axis Labels */}
          {valueTicks.map((val, idx) => {
            const y = valueToY(val, track.min, track.max, vp);
            const isZero = Math.abs(val) < 1e-4;
            return (
              <g key={`val-${idx}`}>
                <line
                  x1={vp.padLeft}
                  x2={vp.width - vp.padRight}
                  y1={y}
                  y2={y}
                  stroke="var(--dcc-border)"
                  strokeWidth={isZero ? 1.2 : 0.75}
                  strokeDasharray={isZero ? undefined : '2 3'}
                />
                <text
                  x={vp.padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  fill="var(--fg-muted)"
                  fontSize="9"
                  fontFamily="var(--font-mono), monospace"
                >
                  {val >= 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Vertical Time Gridlines */}
          {timeTicks.map((t, idx) => {
            const x = timeToX(t, duration, vp);
            return (
              <g key={`time-${idx}`}>
                <line
                  x1={x}
                  x2={x}
                  y1={vp.padTop}
                  y2={vp.height - vp.padBottom}
                  stroke="var(--dcc-border)"
                  strokeWidth={0.65}
                  opacity={0.7}
                />
                <text
                  x={x}
                  y={vp.height - 4}
                  textAnchor={
                    idx === 0 ? 'start' : idx === timeTicks.length - 1 ? 'end' : 'middle'
                  }
                  fill="var(--fg-muted)"
                  fontSize="8.5"
                  fontFamily="var(--font-mono), monospace"
                >
                  {t.toFixed(1)}s
                </text>
              </g>
            );
          })}

          {/* Authoritative Rust-Sampled Curve Path */}
          {curvePath && (
            <path
              data-testid="timeline-graph-curve-path"
              d={curvePath}
              fill="none"
              stroke="var(--accent-primary)"
              strokeWidth={2.2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Live Tangent Preview Curve during Handle Drag */}
          {dragState &&
            (dragState.kind === 'out_handle' || dragState.kind === 'in_handle') &&
            selectedPx &&
            nextPx &&
            outHandlePx &&
            inHandlePx && (
              <path
                d={`M ${selectedPx[0]} ${selectedPx[1]} C ${outHandlePx[0]} ${outHandlePx[1]}, ${inHandlePx[0]} ${inHandlePx[1]}, ${nextPx[0]} ${nextPx[1]}`}
                fill="none"
                stroke="var(--accent-sunlight)"
                strokeWidth={1.6}
                strokeDasharray="4 2"
              />
            )}

          {/* Bezier Tangent Arms & Draggable Handles for Selected Segment */}
          {selectedKf &&
            nextKf &&
            selectedKf.easing !== 'step' &&
            selectedPx &&
            nextPx &&
            outHandlePx &&
            inHandlePx && (
              <g data-testid="timeline-graph-handles">
                <line
                  x1={selectedPx[0]}
                  y1={selectedPx[1]}
                  x2={outHandlePx[0]}
                  y2={outHandlePx[1]}
                  stroke="var(--accent-sunlight)"
                  strokeWidth={1.1}
                  strokeDasharray="3 2"
                />
                <line
                  x1={nextPx[0]}
                  y1={nextPx[1]}
                  x2={inHandlePx[0]}
                  y2={inHandlePx[1]}
                  stroke="var(--accent-lagoon)"
                  strokeWidth={1.1}
                  strokeDasharray="3 2"
                />
                <circle
                  data-testid="graph-handle-out"
                  cx={outHandlePx[0]}
                  cy={outHandlePx[1]}
                  r={4.5}
                  fill="var(--accent-sunlight)"
                  stroke="var(--dcc-panel)"
                  strokeWidth={1.5}
                  className="cursor-grab active:cursor-grabbing"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    svgRef.current?.setPointerCapture(e.pointerId);
                    setDragState({
                      kind: 'out_handle',
                      keyIndex: effectiveKeyIndex,
                      time: selectedKf.time,
                      value: selectedKf.value,
                      outHandle: selectedKf.out_handle,
                      inHandle: selectedKf.in_handle,
                    });
                  }}
                />
                <circle
                  data-testid="graph-handle-in"
                  cx={inHandlePx[0]}
                  cy={inHandlePx[1]}
                  r={4.5}
                  fill="var(--accent-lagoon)"
                  stroke="var(--dcc-panel)"
                  strokeWidth={1.5}
                  className="cursor-grab active:cursor-grabbing"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    svgRef.current?.setPointerCapture(e.pointerId);
                    setDragState({
                      kind: 'in_handle',
                      keyIndex: effectiveKeyIndex,
                      time: selectedKf.time,
                      value: selectedKf.value,
                      outHandle: selectedKf.out_handle,
                      inHandle: selectedKf.in_handle,
                    });
                  }}
                />
              </g>
            )}

          {/* Playhead Vertical Line & Evaluated Sample Dot */}
          <line
            x1={playheadX}
            x2={playheadX}
            y1={vp.padTop}
            y2={vp.height - vp.padBottom}
            stroke="var(--accent-primary)"
            strokeWidth={1.4}
            opacity={0.85}
          />
          <circle
            cx={playheadX}
            cy={currentValueY}
            r={3}
            fill="var(--accent-primary)"
            pointerEvents="none"
          />

          {/* Interactive Keyframe Nodes (Shape encodes easing semantically) */}
          {track.keyframes.map((kf, idx) => {
            const isSelected = idx === effectiveKeyIndex;
            const displayVal =
              dragState?.kind === 'keyframe' && dragState.keyIndex === idx
                ? dragState.value
                : kf.value;
            const cx = timeToX(kf.time, duration, vp);
            const cy = valueToY(displayVal, track.min, track.max, vp);
            const fill = isSelected ? 'var(--accent-primary)' : 'var(--accent-sunlight)';

            const onNodeDown = (e: React.PointerEvent<SVGElement>) => {
              e.stopPropagation();
              setSelectedKeyIndex(idx);
              onScrub(kf.time);
              svgRef.current?.setPointerCapture(e.pointerId);
              setDragState({
                kind: 'keyframe',
                keyIndex: idx,
                time: kf.time,
                value: kf.value,
                easing: kf.easing,
                outHandle: kf.out_handle,
                inHandle: kf.in_handle,
              });
            };

            if (kf.easing === 'step') {
              return (
                <rect
                  key={`kf-${idx}`}
                  data-testid={`graph-key-${idx}`}
                  x={cx - 4.5}
                  y={cy - 4.5}
                  width={9}
                  height={9}
                  fill={fill}
                  stroke="var(--dcc-panel)"
                  strokeWidth={1.5}
                  className="cursor-ns-resize"
                  onPointerDown={onNodeDown}
                />
              );
            }
            if (kf.easing === 'linear') {
              return (
                <circle
                  key={`kf-${idx}`}
                  data-testid={`graph-key-${idx}`}
                  cx={cx}
                  cy={cy}
                  r={4.5}
                  fill={fill}
                  stroke="var(--dcc-panel)"
                  strokeWidth={1.5}
                  className="cursor-ns-resize"
                  onPointerDown={onNodeDown}
                />
              );
            }
            return (
              <polygon
                key={`kf-${idx}`}
                data-testid={`graph-key-${idx}`}
                points={`${cx},${cy - 5.5} ${cx + 5.5},${cy} ${cx},${cy + 5.5} ${cx - 5.5},${cy}`}
                fill={fill}
                stroke="var(--dcc-panel)"
                strokeWidth={1.5}
                className="cursor-ns-resize"
                onPointerDown={onNodeDown}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
}
