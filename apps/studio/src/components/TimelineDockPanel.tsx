'use client';

import React, { useCallback, useMemo, useRef } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Diamond,
  Film,
  Pause,
  Play,
  Plus,
  Repeat,
  Square,
  Trash2,
  Wind,
} from 'lucide-react';
import type { PhysicsRigSnapshot, TimelineSnapshot } from '@hayat2d/sdk';

interface TimelineDockPanelProps {
  timeline: TimelineSnapshot | null;
  physicsRigs: PhysicsRigSnapshot[];
  isPlaying: boolean;
  isOpen: boolean;
  selectedTrackId: string;
  physicsEnabled: boolean;
  onToggleOpen: () => void;
  onSelectTrack: (trackId: string) => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onScrub: (timeSeconds: number) => void;
  onAddKeyframe: (trackId: string) => void;
  onDeleteKeyframe: (trackId: string, timeSeconds: number) => void;
  onTogglePhysicsEnabled: (enabled: boolean) => void;
}

const KEY_MATCH_EPSILON = 0.06;

export function TimelineDockPanel({
  timeline,
  physicsRigs,
  isPlaying,
  isOpen,
  selectedTrackId,
  physicsEnabled,
  onToggleOpen,
  onSelectTrack,
  onTogglePlay,
  onStop,
  onScrub,
  onAddKeyframe,
  onDeleteKeyframe,
  onTogglePhysicsEnabled,
}: TimelineDockPanelProps) {
  const rulerRef = useRef<HTMLDivElement | null>(null);
  const scrubbingRef = useRef(false);

  const duration = timeline && timeline.duration > 0 ? timeline.duration : 4;
  const currentTime = timeline?.currentTime ?? 0;
  const playheadPercent = Math.max(0, Math.min(100, (currentTime / duration) * 100));

  const activeTrack = useMemo(() => {
    if (!timeline || timeline.tracks.length === 0) return null;
    return (
      timeline.tracks.find((track) => track.id === selectedTrackId) ??
      timeline.tracks[0] ??
      null
    );
  }, [timeline, selectedTrackId]);

  const matchedKeyframe = useMemo(() => {
    if (!activeTrack) return null;
    return (
      activeTrack.keyframes.find((kf) => Math.abs(kf.time - currentTime) <= KEY_MATCH_EPSILON) ??
      null
    );
  }, [activeTrack, currentTime]);

  const primaryPhysicsRig = physicsRigs[0] ?? null;
  const physicsOutput = primaryPhysicsRig?.currentOutput ?? 0;
  const physicsBarHalfPct = Math.min(50, Math.abs(physicsOutput) * 50);

  const ticks = useMemo(() => {
    const count = Math.max(2, Math.min(12, Math.round(duration) + 1));
    const list: number[] = [];
    for (let i = 0; i < count; i += 1) {
      list.push((duration * i) / (count - 1));
    }
    return list;
  }, [duration]);

  const scrubFromClientX = useCallback(
    (clientX: number, targetEl: HTMLElement) => {
      const rect = targetEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const snapped = Math.round(ratio * duration * 100) / 100;
      onScrub(snapped);
    },
    [duration, onScrub]
  );

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!timeline) return;
    scrubbingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubFromClientX(e.clientX, e.currentTarget);
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current || !timeline) return;
    scrubFromClientX(e.clientX, e.currentTarget);
  };

  const handleRulerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if capture was already released
    }
  };

  return (
    <section
      aria-label="Animation timeline dock"
      data-testid="timeline-dock"
      className="flex shrink-0 flex-col border-t select-none"
      style={{
        height: isOpen ? 182 : 32,
        backgroundColor: 'var(--dcc-panel)',
        borderColor: 'var(--dcc-border)',
      }}
    >
      {/* Compact 32px Transport & Header Bar */}
      <div
        className="flex h-8 shrink-0 items-center justify-between gap-1.5 overflow-hidden border-b px-2"
        style={{
          backgroundColor: 'var(--dcc-panel-header)',
          borderColor: 'var(--dcc-border)',
        }}
      >
        {/* Left: Collapse Toggle + Clip Meta */}
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            data-testid="timeline-toggle-btn"
            aria-expanded={isOpen}
            aria-label={isOpen ? 'Collapse animation timeline' : 'Expand animation timeline'}
            onClick={onToggleOpen}
            className="inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
          >
            {isOpen ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <Film className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>Timeline</span>
          </button>

          {timeline ? (
            <div className="flex min-w-0 items-center gap-1 text-[11px]">
              <span
                data-testid="timeline-clip-name"
                className="truncate font-medium text-[var(--fg-primary)]"
              >
                {timeline.name}
              </span>
              <span className="tabular-nums hidden shrink-0 font-mono text-[10px] text-[var(--fg-muted)] xl:inline">
                {timeline.fps.toFixed(0)}fps
              </span>
              {timeline.looping && (
                <Repeat
                  className="h-3 w-3 shrink-0 text-[var(--accent-lagoon)]"
                  aria-label="Looping clip"
                />
              )}
            </div>
          ) : (
            <span className="truncate text-[11px] text-[var(--fg-muted)]">No animation clip</span>
          )}
        </div>

        {/* Center: Transport & Keyframe Controls */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid="timeline-play-btn"
            disabled={!timeline}
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause timeline playback' : 'Play timeline playback'}
            aria-pressed={isPlaying}
            className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded border px-2 text-[11px] font-semibold transition-colors disabled:opacity-45"
            style={{
              backgroundColor: isPlaying
                ? 'var(--accent-primary)'
                : 'color-mix(in srgb, var(--accent-primary) 16%, var(--dcc-bar))',
              borderColor: 'var(--accent-primary)',
              color: isPlaying ? '#FFFFFF' : 'var(--fg-primary)',
            }}
          >
            {isPlaying ? (
              <>
                <Pause className="h-3 w-3" aria-hidden="true" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3" aria-hidden="true" />
                <span>Play</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="timeline-stop-btn"
            disabled={!timeline}
            onClick={onStop}
            aria-label="Stop and reset timeline"
            title="Stop & Reset to 0.00s"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)] disabled:opacity-45"
            style={{
              backgroundColor: 'var(--dcc-bar)',
              borderColor: 'var(--dcc-border)',
            }}
          >
            <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
          </button>

          <span
            data-testid="timeline-timecode"
            className="tabular-nums shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--fg-primary)]"
            style={{
              backgroundColor: 'var(--dcc-bar)',
              borderColor: 'var(--dcc-border)',
            }}
          >
            {currentTime.toFixed(2)}s / {duration.toFixed(2)}s
          </span>

          <div className="mx-0.5 h-3.5 w-px shrink-0 bg-[var(--dcc-border)]" aria-hidden="true" />

          <button
            type="button"
            data-testid="timeline-add-key-btn"
            disabled={!activeTrack}
            onClick={() => activeTrack && onAddKeyframe(activeTrack.id)}
            title={
              matchedKeyframe
                ? 'Update keyframe value at current time'
                : 'Insert keyframe at current time'
            }
            aria-label={
              activeTrack
                ? `Add or update keyframe on ${activeTrack.label}`
                : 'Add keyframe'
            }
            className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded border px-2 text-[11px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--dcc-panel-hover)] disabled:opacity-45"
            style={{
              backgroundColor: matchedKeyframe
                ? 'color-mix(in srgb, var(--accent-sunlight) 16%, var(--dcc-bar))'
                : 'var(--dcc-bar)',
              borderColor: matchedKeyframe ? 'var(--accent-sunlight)' : 'var(--dcc-border)',
            }}
          >
            {matchedKeyframe ? (
              <Diamond
                className="h-2.5 w-2.5 fill-current text-[var(--accent-sunlight)]"
                aria-hidden="true"
              />
            ) : (
              <Plus className="h-3 w-3 text-[var(--accent-sunlight)]" aria-hidden="true" />
            )}
            <span>Key</span>
          </button>

          <button
            type="button"
            data-testid="timeline-del-key-btn"
            disabled={!activeTrack || !matchedKeyframe}
            onClick={() =>
              activeTrack &&
              matchedKeyframe &&
              onDeleteKeyframe(activeTrack.id, matchedKeyframe.time)
            }
            aria-label={
              activeTrack
                ? `Delete keyframe on ${activeTrack.label}`
                : 'Delete keyframe'
            }
            className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--semantic-destructive)] disabled:opacity-35"
            style={{
              backgroundColor: 'var(--dcc-bar)',
              borderColor: 'var(--dcc-border)',
            }}
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
            <span className="hidden xl:inline">Del</span>
          </button>
        </div>

        {/* Right: Live Spring Physics Status & Output Meter */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            data-testid="timeline-physics-toggle"
            aria-pressed={physicsEnabled}
            aria-label="Toggle live spring physics"
            onClick={() => onTogglePhysicsEnabled(!physicsEnabled)}
            className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 text-[11px] font-medium transition-colors"
            style={{
              backgroundColor: physicsEnabled
                ? 'color-mix(in srgb, var(--accent-lagoon) 16%, var(--dcc-bar))'
                : 'var(--dcc-bar)',
              borderColor: physicsEnabled ? 'var(--accent-lagoon)' : 'var(--dcc-border)',
              color: physicsEnabled ? 'var(--accent-lagoon)' : 'var(--fg-muted)',
            }}
          >
            <Wind className="h-3 w-3" aria-hidden="true" />
            <span>Physics</span>
          </button>

          {primaryPhysicsRig && (
            <div
              data-testid="timeline-physics-meter"
              title={`${primaryPhysicsRig.name}: ${physicsOutput.toFixed(3)}`}
              className="hidden shrink-0 items-center gap-1.5 rounded border px-1.5 py-0.5 lg:flex"
              style={{
                backgroundColor: 'var(--dcc-bar)',
                borderColor: 'var(--dcc-border)',
              }}
            >
              <div
                className="relative h-2 w-12 overflow-hidden rounded-sm"
                style={{ backgroundColor: 'var(--dcc-panel-hover)' }}
              >
                <div
                  className="absolute inset-y-0 left-1/2 w-px"
                  style={{ backgroundColor: 'var(--dcc-border)' }}
                />
                <div
                  className="absolute inset-y-0"
                  style={{
                    left: physicsOutput >= 0 ? '50%' : `${50 - physicsBarHalfPct}%`,
                    width: `${physicsBarHalfPct}%`,
                    backgroundColor: 'var(--accent-lagoon)',
                  }}
                />
              </div>
              <span className="tabular-nums w-9 text-right font-mono text-[10px] text-[var(--fg-secondary)]">
                {physicsOutput >= 0 ? '+' : ''}
                {physicsOutput.toFixed(2)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Expanded Tracks & Scrubbable Dope Sheet */}
      {isOpen && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {!timeline || timeline.tracks.length === 0 ? (
            <div className="flex flex-1 items-center justify-center text-xs text-[var(--fg-muted)]">
              This project has no animation timeline tracks. Load Coral Puppet to preview Idle Look
              &amp; Blink.
            </div>
          ) : (
            <>
              {/* Ruler Row */}
              <div
                className="flex h-6 shrink-0 border-b"
                style={{
                  backgroundColor: 'var(--dcc-bar)',
                  borderColor: 'var(--dcc-border)',
                }}
              >
                <div
                  className="flex w-[184px] shrink-0 items-center justify-between border-r px-2.5 text-[10px] font-bold uppercase tracking-wider text-[var(--fg-muted)]"
                  style={{ borderColor: 'var(--dcc-border)' }}
                >
                  <span>Tracks ({timeline.tracks.length})</span>
                  <span>Value</span>
                </div>
                <div className="flex-1 px-2.5">
                  <div
                    ref={rulerRef}
                    data-testid="timeline-ruler"
                    onPointerDown={handleRulerPointerDown}
                    onPointerMove={handleRulerPointerMove}
                    onPointerUp={handleRulerPointerUp}
                    onPointerCancel={handleRulerPointerUp}
                    className="relative h-full w-full cursor-ew-resize touch-none"
                  >
                    {ticks.map((tick, idx) => {
                      const leftPct = (tick / duration) * 100;
                      return (
                        <div
                          key={`${tick}-${idx}`}
                          className="pointer-events-none absolute inset-y-0 flex flex-col justify-between"
                          style={{
                            left: `${leftPct}%`,
                            transform:
                              idx === 0
                                ? 'translateX(0)'
                                : idx === ticks.length - 1
                                  ? 'translateX(-100%)'
                                  : 'translateX(-50%)',
                          }}
                        >
                          <span className="tabular-nums pt-0.5 font-mono text-[9px] text-[var(--fg-muted)]">
                            {tick.toFixed(1)}s
                          </span>
                          <span
                            className="mx-auto h-1.5 w-px"
                            style={{ backgroundColor: 'var(--dcc-border)' }}
                          />
                        </div>
                      );
                    })}

                    {/* Playhead Cap */}
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 z-10 w-0.5"
                      style={{
                        left: `${playheadPercent}%`,
                        backgroundColor: 'var(--accent-primary)',
                      }}
                    >
                      <div
                        className="h-2 w-2 -translate-x-[3px] rotate-45"
                        style={{ backgroundColor: 'var(--accent-primary)' }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Track Rows */}
              <div className="dcc-scroll min-h-0 flex-1 overflow-y-auto">
                {timeline.tracks.map((track) => {
                  const isSelected = activeTrack?.id === track.id;
                  return (
                    <div
                      key={track.id}
                      data-testid={`timeline-track-row-${track.id}`}
                      className="flex h-[30px] border-b"
                      style={{
                        borderColor: 'var(--dcc-border)',
                        backgroundColor: isSelected
                          ? 'color-mix(in srgb, var(--accent-primary) 7%, var(--dcc-panel))'
                          : 'transparent',
                      }}
                    >
                      {/* Left Track Selector & Current Value */}
                      <button
                        type="button"
                        data-testid={`timeline-track-btn-${track.id}`}
                        onClick={() => onSelectTrack(track.id)}
                        className="flex w-[184px] shrink-0 items-center justify-between gap-2 border-r px-2.5 text-left text-[11px] transition-colors hover:bg-[var(--dcc-panel-hover)]"
                        style={{
                          borderColor: 'var(--dcc-border)',
                          boxShadow: isSelected
                            ? 'inset 2px 0 0 0 var(--accent-primary)'
                            : 'none',
                        }}
                      >
                        <span
                          className="truncate font-medium"
                          style={{
                            color: isSelected ? 'var(--fg-primary)' : 'var(--fg-secondary)',
                          }}
                        >
                          {track.label}
                        </span>
                        <span
                          data-testid={`timeline-track-value-${track.id}`}
                          className="tabular-nums shrink-0 font-mono text-[10px] text-[var(--fg-muted)]"
                        >
                          {track.currentValue >= 0 ? '+' : ''}
                          {track.currentValue.toFixed(2)}
                        </span>
                      </button>

                      {/* Right Keyframe Lane */}
                      <div className="flex-1 px-2.5">
                        <div
                          className="relative h-full w-full cursor-pointer"
                          onClick={(e) => {
                            onSelectTrack(track.id);
                            scrubFromClientX(e.clientX, e.currentTarget);
                          }}
                        >
                          {/* Horizontal Track Center Line */}
                          <div
                            className="pointer-events-none absolute inset-x-0 top-1/2 h-px"
                            style={{ backgroundColor: 'var(--dcc-border)' }}
                          />

                          {/* Keyframe Diamonds */}
                          {track.keyframes.map((kf, idx) => {
                            const leftPct = Math.max(0, Math.min(100, (kf.time / duration) * 100));
                            const isAtPlayhead =
                              Math.abs(kf.time - currentTime) <= KEY_MATCH_EPSILON;
                            return (
                              <button
                                key={`${track.id}-${kf.time}-${idx}`}
                                type="button"
                                data-testid={`timeline-key-${track.id}-${idx}`}
                                aria-label={`Jump to ${track.label} keyframe at ${kf.time.toFixed(2)}s (value ${kf.value.toFixed(2)})`}
                                title={`${track.label} @ ${kf.time.toFixed(2)}s = ${kf.value.toFixed(2)} (${kf.easing})`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectTrack(track.id);
                                  onScrub(kf.time);
                                }}
                                className="absolute top-1/2 z-10 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded transition-transform hover:scale-125"
                                style={{ left: `${leftPct}%` }}
                              >
                                <Diamond
                                  className="h-3 w-3"
                                  style={{
                                    color: isAtPlayhead
                                      ? 'var(--accent-primary)'
                                      : 'var(--accent-sunlight)',
                                    fill: isAtPlayhead
                                      ? 'var(--accent-primary)'
                                      : 'color-mix(in srgb, var(--accent-sunlight) 40%, var(--dcc-panel))',
                                  }}
                                  aria-hidden="true"
                                />
                              </button>
                            );
                          })}

                          {/* Playhead Vertical Line */}
                          <div
                            className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5"
                            style={{
                              left: `${playheadPercent}%`,
                              backgroundColor: 'var(--accent-primary)',
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
