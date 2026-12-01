'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Diamond,
  Move,
  RotateCcw,
  X,
} from 'lucide-react';
import type { Parameter2DSnapshot, ParameterSnapshot } from '@hayat2d/sdk';

interface ParametersDockPanelProps {
  parameters: ParameterSnapshot[];
  parameters2D: Parameter2DSnapshot[];
  selectedParamId: number | null;
  onSelectParam: (paramId: number) => void;
  onPreviewChange: (paramId: number, value: number) => void;
  onDiscardPreview: (paramId: number) => void;
  onCommitDefault: (paramId: number) => void;
  onCommitKeyform: (paramId: number) => void;
  onPreview2DChange: (paramId: number, x: number, y: number) => void;
  onDiscard2DPreview: (paramId: number) => void;
  onCommit2DDefault: (paramId: number) => void;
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

export function ParametersDockPanel({
  parameters,
  parameters2D,
  selectedParamId,
  onSelectParam,
  onPreviewChange,
  onDiscardPreview,
  onCommitDefault,
  onCommitKeyform,
  onPreview2DChange,
  onDiscard2DPreview,
  onCommit2DDefault,
}: ParametersDockPanelProps) {
  const totalCount = parameters2D.length + parameters.length;

  return (
    <section
      aria-label="Parameters dock"
      className="flex min-h-0 flex-1 flex-col"
      style={{ backgroundColor: 'var(--dcc-panel)' }}
    >
      <div
        className="flex h-7 shrink-0 items-center justify-between border-b px-2.5 select-none"
        style={{
          backgroundColor: 'var(--dcc-panel-header)',
          borderColor: 'var(--dcc-border)',
        }}
      >
        <span className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
          Parameters
        </span>
        <span className="tabular-nums font-mono text-[10px] text-[var(--fg-muted)]">
          {totalCount} {totalCount === 1 ? 'param' : 'params'}
        </span>
      </div>

      <div className="dcc-scroll flex-1 space-y-2 overflow-y-auto p-2">
        {totalCount === 0 ? (
          <div
            className="rounded border border-dashed p-3 text-center text-xs text-[var(--fg-muted)]"
            style={{ borderColor: 'var(--dcc-border)' }}
          >
            No parameters authored on this scene yet. Switch to{' '}
            <strong className="text-[var(--fg-secondary)]">Living Coral Puppet</strong> to test
            live 2D Head Angle XY, Hair Sway, Blink &amp; Breathing keyforms.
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
    </section>
  );
}
