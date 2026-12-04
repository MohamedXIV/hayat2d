'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  BookmarkPlus,
  Check,
  Diamond,
  Mic,
  MicOff,
  Move,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ExpressionSnapshot,
  Parameter2DSnapshot,
  ParameterSnapshot,
  TrackingBindingSnapshot,
  TrackingChannel,
  TrackingTarget,
} from '@hayat2d/sdk';
import type { LiveInputMode } from '@/lib/liveTrackingAudio';

interface ParametersDockPanelProps {
  parameters: ParameterSnapshot[];
  parameters2D: Parameter2DSnapshot[];
  expressions: ExpressionSnapshot[];
  trackingBindings: TrackingBindingSnapshot[];
  liveInputMode: LiveInputMode;
  liveMicError: string | null;
  selectedParamId: number | null;
  onSelectParam: (paramId: number) => void;
  onPreviewChange: (paramId: number, value: number) => void;
  onDiscardPreview: (paramId: number) => void;
  onCommitDefault: (paramId: number) => void;
  onCommitKeyform: (paramId: number) => void;
  onPreview2DChange: (paramId: number, x: number, y: number) => void;
  onDiscard2DPreview: (paramId: number) => void;
  onCommit2DDefault: (paramId: number) => void;
  onTriggerExpression: (expressionId: number) => void;
  onSetExpressionWeight: (expressionId: number, weight: number) => void;
  onClearExpressions: () => void;
  onCaptureExpression: (name: string, fadeSec: number) => void;
  onUpdateExpressionFromPose: (expression: ExpressionSnapshot) => void;
  onDeleteExpression: (expressionId: number) => void;
  onSetLiveInputMode: (mode: LiveInputMode) => void;
  onToggleTrackingBinding: (binding: TrackingBindingSnapshot) => void;
  onCreateTrackingBinding: (input: {
    name: string;
    channel: TrackingChannel;
    target: TrackingTarget;
    outputMax: number;
  }) => void;
  onDeleteTrackingBinding: (bindingId: number) => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function toPercent(value: number, min: number, max: number): number {
  if (max <= min) return 0;
  return ((clamp(value, min, max) - min) / (max - min)) * 100;
}

interface ParameterTrackRowProps {
  param: ParameterSnapshot;
  isSelected: boolean;
  onSelect: () => void;
  onPreviewChange: (value: number) => void;
  onDiscardPreview: () => void;
  onCommitDefault: () => void;
  onCommitKeyform: () => void;
}

function ParameterTrackRow({
  param,
  isSelected,
  onSelect,
  onPreviewChange,
  onDiscardPreview,
  onCommitDefault,
  onCommitKeyform,
}: ParameterTrackRowProps) {
  const [draftText, setDraftText] = useState(param.effectiveValue.toFixed(2));

  useEffect(() => {
    setDraftText(param.effectiveValue.toFixed(2));
  }, [param.effectiveValue]);

  const effectivePct = toPercent(param.effectiveValue, param.min, param.max);
  const defaultPct = toPercent(param.defaultValue, param.min, param.max);
  const fillLeft = Math.min(defaultPct, effectivePct);
  const fillWidth = Math.abs(effectivePct - defaultPct);

  const commitDraftText = () => {
    const parsed = Number.parseFloat(draftText);
    if (Number.isFinite(parsed)) {
      onPreviewChange(clamp(parsed, param.min, param.max));
    } else {
      setDraftText(param.effectiveValue.toFixed(2));
    }
  };

  return (
    <div
      onClick={onSelect}
      className="rounded border p-2 transition-colors"
      style={{
        backgroundColor: isSelected
          ? 'color-mix(in srgb, var(--dcc-panel-hover) 65%, var(--dcc-panel))'
          : 'var(--dcc-panel)',
        borderColor: isSelected ? 'var(--dcc-border-strong)' : 'var(--dcc-border)',
      }}
    >
      {/* Top Row: Parameter name + state pill + numeric input + reset */}
      <div className="mb-1.5 flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-xs font-semibold text-[var(--fg-primary)]">
            {param.name}
          </span>
          <span
            data-testid={`param-state-${param.paramId}`}
            className="inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium"
            style={{
              backgroundColor: param.isPreviewActive
                ? 'color-mix(in srgb, var(--semantic-warning) 14%, transparent)'
                : 'color-mix(in srgb, var(--semantic-success) 12%, transparent)',
              borderColor: param.isPreviewActive
                ? 'var(--semantic-warning)'
                : 'var(--semantic-success)',
              color: param.isPreviewActive
                ? 'var(--semantic-warning)'
                : 'var(--semantic-success)',
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor: param.isPreviewActive
                  ? 'var(--semantic-warning)'
                  : 'var(--semantic-success)',
              }}
              aria-hidden="true"
            />
            {param.isPreviewActive ? 'Preview' : 'Saved'}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <label className="sr-only" htmlFor={`param-num-${param.paramId}`}>
            {param.name} numeric value
          </label>
          <input
            id={`param-num-${param.paramId}`}
            data-testid={`param-number-${param.paramId}`}
            type="text"
            inputMode="decimal"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onBlur={commitDraftText}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            className="tabular-nums h-6 w-14 rounded border px-1.5 text-right font-mono text-[11px] font-medium text-[var(--fg-primary)]"
            style={{
              backgroundColor: 'var(--field-background)',
              borderColor: 'var(--field-border)',
            }}
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDiscardPreview();
            }}
            disabled={!param.isPreviewActive}
            aria-label={`Reset ${param.name} preview to default`}
            title={`Reset to default (${param.defaultValue.toFixed(2)})`}
            className="flex h-6 w-6 items-center justify-center rounded border text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)] disabled:cursor-not-allowed disabled:opacity-35"
            style={{
              backgroundColor: 'var(--dcc-bar)',
              borderColor: 'var(--dcc-border)',
            }}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Live2D Cubism-style Keyform Diamond Marker Strip + Scrubbable Track */}
      <div className="my-1.5 select-none">
        {/* Dedicated clickable Keyform Diamond strip above the slider rail */}
        <div className="relative h-4">
          {param.keyformValues.map((kv, idx) => {
            const pct = toPercent(kv, param.min, param.max);
            const isMatched = param.matchedKeyformIndex === idx;
            return (
              <button
                key={`${kv}-${idx}`}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPreviewChange(kv);
                }}
                aria-label={`Snap ${param.name} to keyform ${kv.toFixed(2)}`}
                title={`Keyform ${kv.toFixed(2)} (click to snap)`}
                className="absolute top-1/2 flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded transition-transform hover:scale-125"
                style={{ left: `${pct}%` }}
              >
                <Diamond
                  className="h-2.5 w-2.5"
                  fill={isMatched ? 'var(--accent-sunlight)' : 'var(--accent-lagoon)'}
                  stroke="var(--dcc-bar)"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>

        {/* Scrubbable Track Rail */}
        <div className="relative h-5">
          {/* Base Track Rail */}
          <div
            className="pointer-events-none absolute top-1/2 right-0 left-0 h-1.5 -translate-y-1/2 rounded-full border"
            style={{
              backgroundColor: 'var(--dcc-bar)',
              borderColor: 'var(--dcc-border)',
            }}
          />

          {/* Active delta bar between defaultValue and effectiveValue */}
          <div
            className="pointer-events-none absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full"
            style={{
              left: `${fillLeft}%`,
              width: `${Math.max(fillWidth, 0.5)}%`,
              backgroundColor: param.isPreviewActive
                ? 'var(--accent-primary)'
                : 'var(--accent-lagoon)',
            }}
          />

          {/* Persisted Default Tick */}
          <div
            className="pointer-events-none absolute top-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded"
            style={{
              left: `${defaultPct}%`,
              backgroundColor: 'var(--fg-muted)',
            }}
            title={`Persisted default: ${param.defaultValue.toFixed(2)}`}
          />

          {/* Accessible Range Scrubber */}
          <input
            type="range"
            aria-label={`${param.name} parameter slider`}
            data-testid={`param-slider-${param.paramId}`}
            min={param.min}
            max={param.max}
            step={0.01}
            value={param.effectiveValue}
            onChange={(e) => onPreviewChange(Number.parseFloat(e.target.value))}
            className="dcc-param-range relative z-10 h-5 w-full"
          />
        </div>
      </div>

      {/* Min / Default / Max scale labels */}
      <div className="tabular-nums mb-2 flex items-center justify-between font-mono text-[10px] text-[var(--fg-muted)]">
        <span>{param.min.toFixed(1)}</span>
        <span>Def {param.defaultValue.toFixed(2)}</span>
        <span>{param.max.toFixed(1)}</span>
      </div>

      {/* Canonical Commit Action Strip */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCommitDefault();
          }}
          disabled={!param.isPreviewActive}
          data-testid={`param-commit-default-${param.paramId}`}
          className="flex h-6 flex-1 items-center justify-center gap-1 rounded border px-1.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40"
          style={{
            backgroundColor: param.isPreviewActive
              ? 'var(--accent-primary)'
              : 'var(--dcc-bar)',
            borderColor: param.isPreviewActive
              ? 'var(--accent-primary)'
              : 'var(--dcc-border)',
            color: param.isPreviewActive
              ? 'var(--accent-primary-fg)'
              : 'var(--fg-muted)',
          }}
        >
          <Check className="h-3 w-3" aria-hidden="true" />
          <span>Set Default</span>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCommitKeyform();
          }}
          data-testid={`param-commit-keyform-${param.paramId}`}
          className="flex h-6 flex-1 items-center justify-center gap-1 rounded border px-1.5 text-[11px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--dcc-panel-hover)]"
          style={{
            backgroundColor: 'var(--dcc-bar)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          <BookmarkPlus className="h-3 w-3 text-[var(--accent-sunlight)]" aria-hidden="true" />
          <span>Save Key</span>
        </button>

        {param.isPreviewActive && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDiscardPreview();
            }}
            aria-label={`Discard ${param.name} preview`}
            title="Discard Preview"
            className="flex h-6 w-6 items-center justify-center rounded border text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
            style={{
              backgroundColor: 'var(--dcc-bar)',
              borderColor: 'var(--dcc-border)',
            }}
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

interface Parameter2DPadCardProps {
  param: Parameter2DSnapshot;
  onPreviewChange: (x: number, y: number) => void;
  onDiscardPreview: () => void;
  onCommitDefault: () => void;
}

function Parameter2DPadCard({
  param,
  onPreviewChange,
  onDiscardPreview,
  onCommitDefault,
}: Parameter2DPadCardProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const emitFromClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const el = padRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const u = clamp((clientX - rect.left) / rect.width, 0, 1);
      // Canonical Y-up: top of pad = maxY (+1), bottom = minY (-1)
      const v = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
      const nextX = param.minX + u * (param.maxX - param.minX);
      const nextY = param.minY + v * (param.maxY - param.minY);
      onPreviewChange(Number(nextX.toFixed(3)), Number(nextY.toFixed(3)));
    },
    [param.minX, param.maxX, param.minY, param.maxY, onPreviewChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    emitFromClientPoint(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    emitFromClientPoint(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if not captured
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = 0.1;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onPreviewChange(clamp(param.effectiveX + step, param.minX, param.maxX), param.effectiveY);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onPreviewChange(clamp(param.effectiveX - step, param.minX, param.maxX), param.effectiveY);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      onPreviewChange(param.effectiveX, clamp(param.effectiveY + step, param.minY, param.maxY));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      onPreviewChange(param.effectiveX, clamp(param.effectiveY - step, param.minY, param.maxY));
    }
  };

  const puckLeftPct = toPercent(param.effectiveX, param.minX, param.maxX);
  const puckTopPct = 100 - toPercent(param.effectiveY, param.minY, param.maxY);
  const defLeftPct = toPercent(param.defaultX, param.minX, param.maxX);
  const defTopPct = 100 - toPercent(param.defaultY, param.minY, param.maxY);

  return (
    <div
      data-testid={`param2d-card-${param.paramId}`}
      className="rounded border p-2 transition-colors"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--dcc-panel-hover) 40%, var(--dcc-panel))',
        borderColor: param.isPreviewActive ? 'var(--accent-primary)' : 'var(--dcc-border-strong)',
      }}
    >
      {/* Header Row */}
      <div className="mb-1.5 flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Move className="h-3 w-3 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
          <span className="truncate text-xs font-semibold text-[var(--fg-primary)]">
            {param.name}
          </span>
          <span
            data-testid={`param2d-state-${param.paramId}`}
            className="inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium"
            style={{
              backgroundColor: param.isPreviewActive
                ? 'color-mix(in srgb, var(--semantic-warning) 14%, transparent)'
                : 'color-mix(in srgb, var(--semantic-success) 12%, transparent)',
              borderColor: param.isPreviewActive
                ? 'var(--semantic-warning)'
                : 'var(--semantic-success)',
              color: param.isPreviewActive
                ? 'var(--semantic-warning)'
                : 'var(--semantic-success)',
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor: param.isPreviewActive
                  ? 'var(--semantic-warning)'
                  : 'var(--semantic-success)',
              }}
              aria-hidden="true"
            />
            {param.isPreviewActive ? 'Preview' : 'Saved'}
          </span>
        </div>

        <button
          type="button"
          onClick={onDiscardPreview}
          disabled={!param.isPreviewActive}
          aria-label={`Reset ${param.name} preview to default`}
          title={`Reset to default (${param.defaultX.toFixed(2)}, ${param.defaultY.toFixed(2)})`}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded border text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)] disabled:cursor-not-allowed disabled:opacity-35"
          style={{
            backgroundColor: 'var(--dcc-bar)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>

      {/* Interactive Bilinear 2D Rigging Pad */}
      <div
        role="slider"
        tabIndex={0}
        aria-label={`${param.name} 2D rigging pad`}
        aria-valuetext={`X ${param.effectiveX.toFixed(2)}, Y ${param.effectiveY.toFixed(2)}`}
        data-testid={`param2d-pad-${param.paramId}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={() => onPreviewChange(0, 0)}
        onKeyDown={handleKeyDown}
        className="relative mb-2 h-32 w-full cursor-crosshair touch-none select-none rounded border p-2.5"
        style={{
          backgroundColor: 'var(--dcc-bar)',
          borderColor: 'var(--dcc-border-strong)',
        }}
      >
        <div ref={padRef} className="relative h-full w-full">
          {/* Crosshair Center Axes */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2"
            style={{ backgroundColor: 'var(--dcc-border-strong)' }}
          />
          <div
            className="pointer-events-none absolute right-0 left-0 top-1/2 h-px -translate-y-1/2"
            style={{ backgroundColor: 'var(--dcc-border-strong)' }}
          />

          {/* Bilinear Knot Grid Dots (e.g. 3x3 = 9 knots) */}
          {param.yKnots.map((ky) =>
            param.xKnots.map((kx) => {
              const leftPct = toPercent(kx, param.minX, param.maxX);
              const topPct = 100 - toPercent(ky, param.minY, param.maxY);
              const isNear =
                Math.abs(param.effectiveX - kx) < 0.08 && Math.abs(param.effectiveY - ky) < 0.08;
              return (
                <span
                  key={`${kx}:${ky}`}
                  className="pointer-events-none absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rotate-45"
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    backgroundColor: isNear ? 'var(--accent-sunlight)' : 'var(--accent-lagoon)',
                    opacity: isNear ? 1 : 0.72,
                  }}
                />
              );
            })
          )}

          {/* Persisted Default Reticle */}
          <span
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border"
            style={{
              left: `${defLeftPct}%`,
              top: `${defTopPct}%`,
              borderColor: 'var(--fg-muted)',
            }}
          />

          {/* Active Draggable Coral Puck */}
          <span
            className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow-sm"
            style={{
              left: `${puckLeftPct}%`,
              top: `${puckTopPct}%`,
              backgroundColor: param.isPreviewActive
                ? 'var(--accent-primary)'
                : 'var(--accent-lagoon)',
              borderColor: 'var(--dcc-bar)',
              boxShadow: param.isPreviewActive
                ? '0 0 0 2px color-mix(in srgb, var(--accent-primary) 40%, transparent)'
                : 'none',
            }}
          />
        </div>

        {/* Subtle axis corner labels */}
        <span className="pointer-events-none absolute top-1 left-2 font-mono text-[9px] text-[var(--fg-muted)]">
          +{param.yName}
        </span>
        <span className="pointer-events-none absolute right-2 bottom-0.5 font-mono text-[9px] text-[var(--fg-muted)]">
          +{param.xName}
        </span>
      </div>

      {/* Live X/Y Coordinates + Commit Strip */}
      <div
        data-testid={`param2d-readout-${param.paramId}`}
        className="tabular-nums mb-1.5 flex items-center justify-between font-mono text-[10px] text-[var(--fg-secondary)]"
      >
        <span>
          X: <strong className="text-[var(--fg-primary)]">{param.effectiveX.toFixed(2)}</strong>
        </span>
        <span>
          Y: <strong className="text-[var(--fg-primary)]">{param.effectiveY.toFixed(2)}</strong>
        </span>
        <span className="text-[var(--fg-muted)]">{param.boundNodeIds.length} parts</span>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onCommitDefault}
          disabled={!param.isPreviewActive}
          data-testid={`param2d-set-default-${param.paramId}`}
          className="flex h-6 flex-1 items-center justify-center gap-1 rounded border px-1.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40"
          style={{
            backgroundColor: param.isPreviewActive
              ? 'var(--accent-primary)'
              : 'var(--dcc-bar)',
            borderColor: param.isPreviewActive
              ? 'var(--accent-primary)'
              : 'var(--dcc-border)',
            color: param.isPreviewActive
              ? 'var(--accent-primary-fg)'
              : 'var(--fg-muted)',
          }}
        >
          <Check className="h-3 w-3" aria-hidden="true" />
          <span>Set Default</span>
        </button>

        {param.isPreviewActive && (
          <button
            type="button"
            onClick={onDiscardPreview}
            aria-label={`Discard ${param.name} 2D preview`}
            title="Discard Preview"
            className="flex h-6 w-6 items-center justify-center rounded border text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
            style={{
              backgroundColor: 'var(--dcc-bar)',
              borderColor: 'var(--dcc-border)',
            }}
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

interface ExpressionDeckRowProps {
  expression: ExpressionSnapshot;
  onTrigger: () => void;
  onSetWeight: (weight: number) => void;
  onUpdateFromPose: () => void;
  onDelete: () => void;
}

function ExpressionDeckRow({
  expression,
  onTrigger,
  onSetWeight,
  onUpdateFromPose,
  onDelete,
}: ExpressionDeckRowProps) {
  const isTargetOn = expression.targetWeight > 0.5;
  const pct = Math.round(expression.currentWeight * 100);
  const entryCount =
    expression.param1DEntries.length +
    expression.param2DEntries.length +
    expression.nodeOpacityEntries.length;

  return (
    <div
      data-testid={`expr-row-${expression.expressionId}`}
      className="rounded border p-2 transition-colors"
      style={{
        backgroundColor: isTargetOn
          ? 'color-mix(in srgb, var(--accent-primary) 10%, var(--dcc-panel))'
          : 'var(--dcc-panel)',
        borderColor: isTargetOn ? 'var(--accent-primary)' : 'var(--dcc-border)',
      }}
    >
      {/* Top row: Trigger button + live weight + pose update / delete actions */}
      <div className="mb-1.5 flex items-center justify-between gap-1.5">
        <button
          type="button"
          data-testid={`expr-trigger-${expression.expressionId}`}
          aria-pressed={isTargetOn}
          onClick={onTrigger}
          className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded border px-2 py-1 text-left transition-colors"
          style={{
            backgroundColor: isTargetOn ? 'var(--accent-primary)' : 'var(--dcc-bar)',
            borderColor: isTargetOn ? 'var(--accent-primary)' : 'var(--dcc-border)',
            color: isTargetOn ? '#FFFFFF' : 'var(--fg-primary)',
          }}
        >
          <span className="truncate text-xs font-semibold">{expression.name}</span>
          <span className="tabular-nums shrink-0 font-mono text-[10px] font-semibold">
            {isTargetOn ? 'ON' : 'OFF'} · {pct}%
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid={`expr-update-${expression.expressionId}`}
            onClick={onUpdateFromPose}
            aria-label={`Update ${expression.name} from current pose`}
            title="Overwrite preset with current pose"
            className="flex h-6 w-6 items-center justify-center rounded border text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
            style={{
              backgroundColor: 'var(--dcc-bar)',
              borderColor: 'var(--dcc-border)',
            }}
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid={`expr-delete-${expression.expressionId}`}
            onClick={onDelete}
            aria-label={`Delete ${expression.name} expression`}
            title="Delete expression"
            className="flex h-6 w-6 items-center justify-center rounded border text-[var(--fg-muted)] transition-colors hover:border-[var(--semantic-danger)] hover:text-[var(--semantic-danger)]"
            style={{
              backgroundColor: 'var(--dcc-bar)',
              borderColor: 'var(--dcc-border)',
            }}
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Live Blend-Shape Weight Slider */}
      <div className="mb-1 flex items-center gap-2">
        <label
          htmlFor={`expr-weight-${expression.expressionId}`}
          className="text-[10px] font-medium text-[var(--fg-muted)]"
        >
          Mix
        </label>
        <input
          id={`expr-weight-${expression.expressionId}`}
          data-testid={`expr-slider-${expression.expressionId}`}
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={expression.currentWeight}
          onChange={(e) => onSetWeight(Number.parseFloat(e.target.value))}
          aria-label={`${expression.name} blend weight`}
          className="h-1.5 flex-1 cursor-pointer accent-[var(--accent-primary)]"
        />
      </div>

      {/* Clean unboxed metadata summary */}
      <div className="tabular-nums flex items-center justify-between font-mono text-[10px] text-[var(--fg-muted)]">
        <span>
          {entryCount} {entryCount === 1 ? 'target' : 'targets'} ·{' '}
          {expression.fadeInSec.toFixed(2)}s fade
        </span>
        {expression.isActive && Math.abs(expression.currentWeight - expression.targetWeight) > 0.01 && (
          <span className="text-[var(--accent-lagoon)]">fading</span>
        )}
      </div>
    </div>
  );
}

const TRACKING_CHANNEL_LABELS: Record<TrackingChannel, string> = {
  audio_volume: 'Audio Vol',
  audio_vowel_open: 'Vowel Open',
  head_yaw: 'Head Yaw',
  head_pitch: 'Head Pitch',
  eye_blink_left: 'Blink L',
  eye_blink_right: 'Blink R',
  eye_blink_average: 'Eye Blink',
  smile: 'Smile',
};

function describeTrackingTarget(
  target: TrackingTarget,
  parameters: ParameterSnapshot[],
  parameters2D: Parameter2DSnapshot[]
): string {
  if (target.kind === 'param_1d') {
    const p = parameters.find((item) => item.paramId === target.param_id);
    return p ? p.name : `Param #${target.param_id}`;
  }
  const p2 = parameters2D.find((item) => item.paramId === target.param_id);
  const axis = target.kind === 'param_2d_x' ? 'X' : 'Y';
  return p2 ? `${p2.name} ${axis}` : `2D #${target.param_id} ${axis}`;
}

interface TrackingBindingRowProps {
  binding: TrackingBindingSnapshot;
  targetLabel: string;
  onToggleEnabled: () => void;
  onDelete: () => void;
}

function TrackingBindingRow({
  binding,
  targetLabel,
  onToggleEnabled,
  onDelete,
}: TrackingBindingRowProps) {
  const maxSpan = Math.max(0.01, Math.abs(binding.outputMax), Math.abs(binding.outputMin));
  const outputPct = Math.min(100, (Math.abs(binding.smoothedOutput) / maxSpan) * 100);

  return (
    <div
      data-testid={`tracking-binding-${binding.bindingId}`}
      className="rounded border p-2 transition-colors"
      style={{
        backgroundColor: binding.enabled ? 'var(--dcc-panel)' : 'var(--dcc-bar)',
        borderColor:
          binding.enabled && Math.abs(binding.smoothedOutput) > 0.02
            ? 'var(--dcc-border-strong)'
            : 'var(--dcc-border)',
        opacity: binding.enabled ? 1 : 0.72,
      }}
    >
      <div className="mb-1 flex items-center justify-between gap-1.5">
        <button
          type="button"
          data-testid={`tracking-binding-toggle-${binding.bindingId}`}
          aria-pressed={binding.enabled}
          onClick={onToggleEnabled}
          className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded border px-1.5 py-0.5 text-left transition-colors hover:bg-[var(--dcc-panel-hover)]"
          style={{
            backgroundColor: binding.enabled
              ? 'color-mix(in srgb, var(--accent-lagoon) 12%, var(--dcc-bar))'
              : 'var(--dcc-bar)',
            borderColor: binding.enabled ? 'var(--accent-lagoon)' : 'var(--dcc-border)',
          }}
        >
          <span className="truncate text-[11px] font-semibold text-[var(--fg-primary)]">
            {binding.name}
          </span>
          <span
            className="tabular-nums shrink-0 font-mono text-[10px] font-semibold"
            style={{
              color: binding.enabled ? 'var(--accent-lagoon)' : 'var(--fg-muted)',
            }}
          >
            {binding.enabled ? 'ON' : 'OFF'}
          </span>
        </button>

        <button
          type="button"
          data-testid={`tracking-binding-delete-${binding.bindingId}`}
          onClick={onDelete}
          aria-label={`Delete ${binding.name} binding`}
          title="Delete binding"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded border text-[var(--fg-muted)] transition-colors hover:border-[var(--semantic-danger)] hover:text-[var(--semantic-danger)]"
          style={{
            backgroundColor: 'var(--dcc-bar)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          <Trash2 className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>

      <div className="tabular-nums mb-1 flex items-center justify-between gap-1 font-mono text-[10px] text-[var(--fg-muted)]">
        <span className="truncate">
          {TRACKING_CHANNEL_LABELS[binding.channel]} → {targetLabel}
        </span>
        <span className="shrink-0 font-semibold text-[var(--fg-secondary)]">
          {binding.smoothedOutput >= 0 ? '+' : ''}
          {binding.smoothedOutput.toFixed(2)}
        </span>
      </div>

      {/* Hairline smoothed envelope meter */}
      <div
        className="h-1 w-full overflow-hidden rounded-full"
        style={{ backgroundColor: 'var(--dcc-bar)' }}
      >
        <div
          className="h-full rounded-full transition-[width] duration-75"
          style={{
            width: `${outputPct.toFixed(1)}%`,
            backgroundColor: binding.enabled ? 'var(--accent-lagoon)' : 'var(--fg-muted)',
          }}
        />
      </div>
    </div>
  );
}

export function ParametersDockPanel({
  parameters,
  parameters2D,
  expressions,
  trackingBindings,
  liveInputMode,
  liveMicError,
  selectedParamId,
  onSelectParam,
  onPreviewChange,
  onDiscardPreview,
  onCommitDefault,
  onCommitKeyform,
  onPreview2DChange,
  onDiscard2DPreview,
  onCommit2DDefault,
  onTriggerExpression,
  onSetExpressionWeight,
  onClearExpressions,
  onCaptureExpression,
  onUpdateExpressionFromPose,
  onDeleteExpression,
  onSetLiveInputMode,
  onToggleTrackingBinding,
  onCreateTrackingBinding,
  onDeleteTrackingBinding,
}: ParametersDockPanelProps) {
  const [activeTab, setActiveTab] = useState<'parameters' | 'expressions' | 'live'>('parameters');
  const [captureOpen, setCaptureOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftFadeSec, setDraftFadeSec] = useState('0.25');

  // Inline Add Tracking Binding form state
  const [addBindingOpen, setAddBindingOpen] = useState(false);
  const [bindingName, setBindingName] = useState('');
  const [bindingChannel, setBindingChannel] = useState<TrackingChannel>('audio_vowel_open');
  const [bindingTargetKey, setBindingTargetKey] = useState<string>('');
  const [bindingOutputMax, setBindingOutputMax] = useState('0.60');

  const totalCount = parameters2D.length + parameters.length;
  const hasAnyActiveExpression = expressions.some(
    (e) => e.currentWeight > 0.001 || e.targetWeight > 0.001
  );

  // Live Rust-computed audio volume & Mouth Open readouts for the Live meter card
  const primaryAudioBinding =
    trackingBindings.find(
      (b) => b.channel === 'audio_volume' || b.channel === 'audio_vowel_open'
    ) ?? null;
  const mouthParam =
    parameters.find((p) => p.name.toLowerCase().includes('mouth')) ?? parameters[0] ?? null;
  const audioLevelPct = clamp((primaryAudioBinding?.rawInput ?? 0) * 100, 0, 100);
  const mouthLevelPct = mouthParam
    ? toPercent(mouthParam.effectiveValue, mouthParam.min, mouthParam.max)
    : clamp((primaryAudioBinding?.smoothedOutput ?? 0) * 100, 0, 100);

  const defaultTargetKey =
    parameters.length > 0
      ? `param_1d:${parameters[parameters.length - 1].paramId}`
      : parameters2D.length > 0
        ? `param_2d_x:${parameters2D[0].paramId}`
        : '';

  const effectiveTargetKey = bindingTargetKey || defaultTargetKey;

  const handleSaveCapture = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) return;
    const parsedFade = Number.parseFloat(draftFadeSec);
    const fadeSec = Number.isFinite(parsedFade) ? clamp(parsedFade, 0, 5) : 0.25;
    onCaptureExpression(trimmed, fadeSec);
    setDraftName('');
    setCaptureOpen(false);
  };

  const handleCreateBindingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = bindingName.trim();
    if (!trimmed || !effectiveTargetKey) return;
    const [kind, idStr] = effectiveTargetKey.split(':');
    const paramId = Number.parseInt(idStr, 10);
    if (!Number.isFinite(paramId) || paramId <= 0) return;
    const target: TrackingTarget =
      kind === 'param_2d_x'
        ? { kind: 'param_2d_x', param_id: paramId }
        : kind === 'param_2d_y'
          ? { kind: 'param_2d_y', param_id: paramId }
          : { kind: 'param_1d', param_id: paramId };
    const parsedMax = Number.parseFloat(bindingOutputMax);
    const outputMax = Number.isFinite(parsedMax) ? clamp(parsedMax, -2, 2) : 0.6;
    onCreateTrackingBinding({
      name: trimmed,
      channel: bindingChannel,
      target,
      outputMax,
    });
    setBindingName('');
    setAddBindingOpen(false);
  };

  return (
    <section
      aria-label="Parameters, Expressions, and Live Tracking dock"
      className="flex min-h-0 flex-1 flex-col"
      style={{ backgroundColor: 'var(--dcc-panel)' }}
    >
      {/* Segmented Header Tabs: Params | Expr | Live */}
      <div
        className="flex h-7 shrink-0 items-stretch border-b select-none"
        style={{
          backgroundColor: 'var(--dcc-panel-header)',
          borderColor: 'var(--dcc-border)',
        }}
      >
        <button
          type="button"
          data-testid="dock-tab-parameters"
          aria-pressed={activeTab === 'parameters'}
          onClick={() => setActiveTab('parameters')}
          className="flex flex-1 items-center justify-center gap-1 border-b-2 px-1.5 text-[10px] font-bold uppercase tracking-wider transition-colors"
          style={{
            borderBottomColor:
              activeTab === 'parameters' ? 'var(--accent-primary)' : 'transparent',
            color: activeTab === 'parameters' ? 'var(--fg-primary)' : 'var(--fg-muted)',
          }}
        >
          <span>Params</span>
          <span className="tabular-nums font-mono text-[10px] opacity-80">{totalCount}</span>
        </button>

        <button
          type="button"
          data-testid="dock-tab-expressions"
          aria-pressed={activeTab === 'expressions'}
          onClick={() => setActiveTab('expressions')}
          className="flex flex-1 items-center justify-center gap-1 border-b-2 px-1.5 text-[10px] font-bold uppercase tracking-wider transition-colors"
          style={{
            borderBottomColor:
              activeTab === 'expressions' ? 'var(--accent-primary)' : 'transparent',
            color: activeTab === 'expressions' ? 'var(--fg-primary)' : 'var(--fg-muted)',
          }}
        >
          <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Expr</span>
          <span className="tabular-nums font-mono text-[10px] opacity-80">
            {expressions.length}
          </span>
        </button>

        <button
          type="button"
          data-testid="dock-tab-live"
          aria-pressed={activeTab === 'live'}
          onClick={() => setActiveTab('live')}
          className="flex flex-1 items-center justify-center gap-1 border-b-2 px-1.5 text-[10px] font-bold uppercase tracking-wider transition-colors"
          style={{
            borderBottomColor: activeTab === 'live' ? 'var(--accent-primary)' : 'transparent',
            color: activeTab === 'live' ? 'var(--fg-primary)' : 'var(--fg-muted)',
          }}
        >
          <Radio
            className="h-3 w-3 shrink-0"
            style={{
              color: liveInputMode !== 'off' ? 'var(--accent-primary)' : undefined,
            }}
            aria-hidden="true"
          />
          <span>Live</span>
          <span className="tabular-nums font-mono text-[10px] opacity-80">
            {trackingBindings.length}
          </span>
        </button>
      </div>

      {activeTab === 'parameters' ? (
        <div className="dcc-scroll flex-1 space-y-2 overflow-y-auto p-2">
          {totalCount === 0 ? (
            <div
              className="rounded border border-dashed p-3 text-center text-xs text-[var(--fg-muted)]"
              style={{ borderColor: 'var(--dcc-border)' }}
            >
              No parameters authored on this scene yet. Switch to{' '}
              <strong className="text-[var(--fg-secondary)]">Living Coral Puppet</strong> to test
              live 2D Head Angle XY, Hair Sway, Blink, Breathing &amp; Mouth Open keyforms.
            </div>
          ) : (
            <>
              {parameters2D.map((param2d) => (
                <Parameter2DPadCard
                  key={`2d-${param2d.paramId}`}
                  param={param2d}
                  onPreviewChange={(x, y) => onPreview2DChange(param2d.paramId, x, y)}
                  onDiscardPreview={() => onDiscard2DPreview(param2d.paramId)}
                  onCommitDefault={() => onCommit2DDefault(param2d.paramId)}
                />
              ))}
              {parameters.map((param) => (
                <ParameterTrackRow
                  key={param.paramId}
                  param={param}
                  isSelected={param.paramId === selectedParamId}
                  onSelect={() => onSelectParam(param.paramId)}
                  onPreviewChange={(val) => onPreviewChange(param.paramId, val)}
                  onDiscardPreview={() => onDiscardPreview(param.paramId)}
                  onCommitDefault={() => onCommitDefault(param.paramId)}
                  onCommitKeyform={() => onCommitKeyform(param.paramId)}
                />
              ))}
            </>
          )}
        </div>
      ) : activeTab === 'expressions' ? (
        <div className="dcc-scroll flex-1 space-y-2 overflow-y-auto p-2">
          {/* Expressions Deck Utility Bar */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="expr-capture-toggle"
              onClick={() => setCaptureOpen((v) => !v)}
              className="flex h-7 flex-1 items-center justify-center gap-1 rounded border px-2 text-[11px] font-semibold transition-colors"
              style={{
                backgroundColor: captureOpen ? 'var(--accent-primary)' : 'var(--dcc-bar)',
                borderColor: captureOpen ? 'var(--accent-primary)' : 'var(--dcc-border)',
                color: captureOpen ? '#FFFFFF' : 'var(--fg-primary)',
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Capture Pose</span>
            </button>

            <button
              type="button"
              data-testid="expr-clear-all"
              onClick={onClearExpressions}
              disabled={!hasAnyActiveExpression}
              className="flex h-7 items-center gap-1 rounded border px-2 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)] disabled:cursor-not-allowed disabled:opacity-40"
              style={{
                backgroundColor: 'var(--dcc-bar)',
                borderColor: 'var(--dcc-border)',
              }}
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Neutral</span>
            </button>
          </div>

          {/* Inline Capture Pose Form */}
          {captureOpen && (
            <form
              data-testid="expr-capture-form"
              onSubmit={handleSaveCapture}
              className="space-y-2 rounded border p-2"
              style={{
                backgroundColor: 'var(--dcc-bar)',
                borderColor: 'var(--dcc-border-strong)',
              }}
            >
              <div className="space-y-1">
                <label
                  htmlFor="expr-name-input"
                  className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]"
                >
                  Expression Name
                </label>
                <input
                  id="expr-name-input"
                  data-testid="expr-name-input"
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="e.g. Sparkle"
                  autoFocus
                  className="h-7 w-full rounded border px-2 text-xs text-[var(--fg-primary)]"
                  style={{
                    backgroundColor: 'var(--field-background)',
                    borderColor: 'var(--field-border)',
                  }}
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="expr-fade-input"
                  className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]"
                >
                  Fade (sec)
                </label>
                <input
                  id="expr-fade-input"
                  data-testid="expr-fade-input"
                  type="number"
                  min={0}
                  max={5}
                  step={0.05}
                  value={draftFadeSec}
                  onChange={(e) => setDraftFadeSec(e.target.value)}
                  className="tabular-nums h-6 w-16 rounded border px-1.5 text-right font-mono text-[11px] text-[var(--fg-primary)]"
                  style={{
                    backgroundColor: 'var(--field-background)',
                    borderColor: 'var(--field-border)',
                  }}
                />
              </div>

              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setCaptureOpen(false)}
                  className="h-6 rounded border px-2 text-[11px] text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)]"
                  style={{ borderColor: 'var(--dcc-border)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="expr-capture-save"
                  disabled={!draftName.trim()}
                  className="h-6 rounded px-2.5 text-[11px] font-semibold text-white transition-opacity disabled:opacity-40"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  Save
                </button>
              </div>
            </form>
          )}

          {/* Expression Presets List */}
          {expressions.length === 0 ? (
            <div
              className="rounded border border-dashed p-3 text-center text-xs text-[var(--fg-muted)]"
              style={{ borderColor: 'var(--dcc-border)' }}
            >
              No expressions yet. Pose the character and click{' '}
              <strong className="text-[var(--fg-secondary)]">Capture Pose</strong> to save a
              reusable blend-shape expression.
            </div>
          ) : (
            expressions.map((expr) => (
              <ExpressionDeckRow
                key={expr.expressionId}
                expression={expr}
                onTrigger={() => onTriggerExpression(expr.expressionId)}
                onSetWeight={(weight) => onSetExpressionWeight(expr.expressionId, weight)}
                onUpdateFromPose={() => onUpdateExpressionFromPose(expr)}
                onDelete={() => onDeleteExpression(expr.expressionId)}
              />
            ))
          )}
        </div>
      ) : (
        <div className="dcc-scroll flex-1 space-y-2 overflow-y-auto p-2">
          {/* Input Source Strip: Off | Mic Live | Speech Sim */}
          <div
            className="grid grid-cols-3 gap-1 rounded border p-1"
            style={{
              backgroundColor: 'var(--dcc-bar)',
              borderColor: 'var(--dcc-border)',
            }}
          >
            <button
              type="button"
              data-testid="live-mode-off"
              aria-pressed={liveInputMode === 'off'}
              onClick={() => onSetLiveInputMode('off')}
              className="flex h-7 items-center justify-center gap-1 rounded text-[11px] font-semibold transition-colors"
              style={{
                backgroundColor:
                  liveInputMode === 'off' ? 'var(--dcc-panel-hover)' : 'transparent',
                color: liveInputMode === 'off' ? 'var(--fg-primary)' : 'var(--fg-muted)',
              }}
            >
              <MicOff className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Off</span>
            </button>

            <button
              type="button"
              data-testid="live-mode-mic"
              aria-pressed={liveInputMode === 'mic'}
              onClick={() => onSetLiveInputMode('mic')}
              className="flex h-7 items-center justify-center gap-1 rounded text-[11px] font-semibold transition-colors"
              style={{
                backgroundColor:
                  liveInputMode === 'mic' ? 'var(--accent-primary)' : 'transparent',
                color: liveInputMode === 'mic' ? '#FFFFFF' : 'var(--fg-secondary)',
              }}
            >
              <Mic className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Mic</span>
            </button>

            <button
              type="button"
              data-testid="live-mode-sim"
              aria-pressed={liveInputMode === 'sim'}
              onClick={() => onSetLiveInputMode('sim')}
              className="flex h-7 items-center justify-center gap-1 rounded text-[11px] font-semibold transition-colors"
              style={{
                backgroundColor:
                  liveInputMode === 'sim' ? 'var(--accent-primary)' : 'transparent',
                color: liveInputMode === 'sim' ? '#FFFFFF' : 'var(--fg-secondary)',
              }}
            >
              <AudioLines className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Speech</span>
            </button>
          </div>

          {liveMicError && (
            <div
              role="alert"
              data-testid="live-mic-error"
              className="rounded border px-2 py-1.5 text-[11px] text-[var(--semantic-danger)]"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--semantic-danger) 10%, var(--dcc-bar))',
                borderColor: 'var(--semantic-danger)',
              }}
            >
              {liveMicError}
            </div>
          )}

          {/* Real-Time Rust-Evaluated Lip-Sync Level Meter */}
          <div
            data-testid="live-meter-card"
            className="space-y-1.5 rounded border p-2"
            style={{
              backgroundColor: 'var(--dcc-bar)',
              borderColor:
                liveInputMode !== 'off' ? 'var(--dcc-border-strong)' : 'var(--dcc-border)',
            }}
          >
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
              <span>Lip-Sync Bridge</span>
              <span
                data-testid="live-status-label"
                className="font-mono"
                style={{
                  color: liveInputMode !== 'off' ? 'var(--accent-primary)' : 'var(--fg-muted)',
                }}
              >
                {liveInputMode === 'mic'
                  ? 'MIC LIVE'
                  : liveInputMode === 'sim'
                    ? 'SPEECH SIM'
                    : 'IDLE'}
              </span>
            </div>

            <div className="space-y-1">
              <div className="tabular-nums flex items-center justify-between font-mono text-[10px] text-[var(--fg-secondary)]">
                <span>Audio Input</span>
                <span data-testid="live-audio-readout">{Math.round(audioLevelPct)}%</span>
              </div>
              <div
                className="h-1.5 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--dcc-panel)' }}
              >
                <div
                  className="h-full rounded-full transition-[width] duration-75"
                  style={{
                    width: `${audioLevelPct.toFixed(1)}%`,
                    backgroundColor: 'var(--accent-lagoon)',
                  }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="tabular-nums flex items-center justify-between font-mono text-[10px] text-[var(--fg-secondary)]">
                <span>{mouthParam ? mouthParam.name : 'Mouth Open'}</span>
                <span data-testid="live-mouth-readout">
                  {mouthParam ? mouthParam.effectiveValue.toFixed(2) : '0.00'}
                </span>
              </div>
              <div
                className="h-1.5 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--dcc-panel)' }}
              >
                <div
                  className="h-full rounded-full transition-[width] duration-75"
                  style={{
                    width: `${mouthLevelPct.toFixed(1)}%`,
                    backgroundColor: 'var(--accent-primary)',
                  }}
                />
              </div>
            </div>
          </div>

          {/* Bindings Action Row */}
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
              Channel Bindings
            </span>
            <button
              type="button"
              data-testid="live-add-binding-toggle"
              onClick={() => setAddBindingOpen((v) => !v)}
              className="flex h-6 items-center gap-1 rounded border px-2 text-[10px] font-semibold transition-colors"
              style={{
                backgroundColor: addBindingOpen ? 'var(--accent-primary)' : 'var(--dcc-bar)',
                borderColor: addBindingOpen ? 'var(--accent-primary)' : 'var(--dcc-border)',
                color: addBindingOpen ? '#FFFFFF' : 'var(--fg-primary)',
              }}
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              <span>Add Binding</span>
            </button>
          </div>

          {/* Inline Add Binding Form */}
          {addBindingOpen && (
            <form
              data-testid="live-add-binding-form"
              onSubmit={handleCreateBindingSubmit}
              className="space-y-2 rounded border p-2"
              style={{
                backgroundColor: 'var(--dcc-bar)',
                borderColor: 'var(--dcc-border-strong)',
              }}
            >
              <div className="space-y-1">
                <label
                  htmlFor="binding-name-input"
                  className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]"
                >
                  Binding Name
                </label>
                <input
                  id="binding-name-input"
                  data-testid="binding-name-input"
                  type="text"
                  value={bindingName}
                  onChange={(e) => setBindingName(e.target.value)}
                  placeholder="e.g. Vowel Jaw Accent"
                  autoFocus
                  className="h-7 w-full rounded border px-2 text-xs text-[var(--fg-primary)]"
                  style={{
                    backgroundColor: 'var(--field-background)',
                    borderColor: 'var(--field-border)',
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <div className="space-y-1">
                  <label
                    htmlFor="binding-channel-select"
                    className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]"
                  >
                    Channel
                  </label>
                  <select
                    id="binding-channel-select"
                    data-testid="binding-channel-select"
                    value={bindingChannel}
                    onChange={(e) => setBindingChannel(e.target.value as TrackingChannel)}
                    className="h-6 w-full rounded border px-1 text-[11px] text-[var(--fg-primary)]"
                    style={{
                      backgroundColor: 'var(--field-background)',
                      borderColor: 'var(--field-border)',
                    }}
                  >
                    {(Object.keys(TRACKING_CHANNEL_LABELS) as TrackingChannel[]).map((ch) => (
                      <option key={ch} value={ch}>
                        {TRACKING_CHANNEL_LABELS[ch]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="binding-target-select"
                    className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]"
                  >
                    Target
                  </label>
                  <select
                    id="binding-target-select"
                    data-testid="binding-target-select"
                    value={effectiveTargetKey}
                    onChange={(e) => setBindingTargetKey(e.target.value)}
                    className="h-6 w-full rounded border px-1 text-[11px] text-[var(--fg-primary)]"
                    style={{
                      backgroundColor: 'var(--field-background)',
                      borderColor: 'var(--field-border)',
                    }}
                  >
                    {parameters.map((p) => (
                      <option key={`1d-${p.paramId}`} value={`param_1d:${p.paramId}`}>
                        {p.name}
                      </option>
                    ))}
                    {parameters2D.map((p2) => (
                      <React.Fragment key={`2d-${p2.paramId}`}>
                        <option value={`param_2d_x:${p2.paramId}`}>{p2.name} X</option>
                        <option value={`param_2d_y:${p2.paramId}`}>{p2.name} Y</option>
                      </React.Fragment>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="binding-gain-input"
                  className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]"
                >
                  Max Output
                </label>
                <input
                  id="binding-gain-input"
                  type="number"
                  min={-2}
                  max={2}
                  step={0.05}
                  value={bindingOutputMax}
                  onChange={(e) => setBindingOutputMax(e.target.value)}
                  className="tabular-nums h-6 w-16 rounded border px-1.5 text-right font-mono text-[11px] text-[var(--fg-primary)]"
                  style={{
                    backgroundColor: 'var(--field-background)',
                    borderColor: 'var(--field-border)',
                  }}
                />
              </div>

              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setAddBindingOpen(false)}
                  className="h-6 rounded border px-2 text-[11px] text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)]"
                  style={{ borderColor: 'var(--dcc-border)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="binding-save-btn"
                  disabled={!bindingName.trim() || !effectiveTargetKey}
                  className="h-6 rounded px-2.5 text-[11px] font-semibold text-white transition-opacity disabled:opacity-40"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  Save
                </button>
              </div>
            </form>
          )}

          {/* Tracking Bindings List */}
          {trackingBindings.length === 0 ? (
            <div
              className="rounded border border-dashed p-3 text-center text-xs text-[var(--fg-muted)]"
              style={{ borderColor: 'var(--dcc-border)' }}
            >
              No live tracking bindings on this scene. Click{' '}
              <strong className="text-[var(--fg-secondary)]">Add Binding</strong> to route audio or
              tracking channels to rig parameters.
            </div>
          ) : (
            trackingBindings.map((binding) => (
              <TrackingBindingRow
                key={binding.bindingId}
                binding={binding}
                targetLabel={describeTrackingTarget(binding.target, parameters, parameters2D)}
                onToggleEnabled={() => onToggleTrackingBinding(binding)}
                onDelete={() => onDeleteTrackingBinding(binding.bindingId)}
              />
            ))
          )}
        </div>
      )}
    </section>
  );
}
