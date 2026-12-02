'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  Grid3x3,
  Image as ImageIcon,
  Package,
  Play,
  X,
} from 'lucide-react';
import type { RuntimeExportStats } from '@hayat2d/sdk';
import {
  buildExportFilename,
  buildPlayerEmbedSnippet,
  buildSpriteAtlasManifest,
  computeExportFrameSchedule,
  computeSpriteSheetLayout,
  formatByteSize,
  saveStudioRuntimeHandoff,
  type HayatSpriteAtlasV1,
} from '../lib/exportPipeline';

export type ExportModalTab = 'png' | 'spritesheet' | 'webm' | 'runtime';

export interface CapturedTransparentFrame {
  width: number;
  height: number;
  straightSrgbRgba: Uint8ClampedArray;
}

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  fixtureName: string;
  hasTimeline: boolean;
  clipName: string;
  clipDurationSec: number;
  runtimeStats: RuntimeExportStats | null;
  onCaptureCurrentPng: () => CapturedTransparentFrame | null;
  onExportSpriteFrames: (
    fps: number,
    onProgress: (done: number, total: number) => void
  ) => Promise<CapturedTransparentFrame[]>;
  onRecordWebmClip: (
    durationSec: number,
    onProgress: (fraction: number) => void
  ) => Promise<Blob>;
  onExportRuntimeBundleJson: () => string | null;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function frameToPngBlob(frame: CapturedTransparentFrame): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const clamped = new Uint8ClampedArray(frame.straightSrgbRgba);
  const imageData = new ImageData(clamped, frame.width, frame.height);
  ctx.putImageData(imageData, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) throw new Error('PNG encoding failed');
  return blob;
}

async function framesToSpriteSheetBlob(
  frames: CapturedTransparentFrame[],
  cellSize: number,
  fps: number,
  durationSec: number
): Promise<{
  blob: Blob;
  layout: ReturnType<typeof computeSpriteSheetLayout>;
}> {
  const layout = computeSpriteSheetLayout({
    frameCount: frames.length,
    frameWidth: cellSize,
    frameHeight: cellSize,
    fps,
    durationSec,
    maxColumns: 8,
  });

  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = layout.sheetWidth;
  sheetCanvas.height = layout.sheetHeight;
  const sheetCtx = sheetCanvas.getContext('2d');
  if (!sheetCtx) throw new Error('Canvas 2D context unavailable');
  sheetCtx.clearRect(0, 0, layout.sheetWidth, layout.sheetHeight);

  const scratch = document.createElement('canvas');
  const scratchCtx = scratch.getContext('2d');
  if (!scratchCtx) throw new Error('Scratch Canvas 2D context unavailable');

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const rect = layout.frames[i];
    if (scratch.width !== frame.width || scratch.height !== frame.height) {
      scratch.width = frame.width;
      scratch.height = frame.height;
    }
    const clamped = new Uint8ClampedArray(frame.straightSrgbRgba);
    scratchCtx.putImageData(new ImageData(clamped, frame.width, frame.height), 0, 0);

    // Center-crop square from viewport frame so character stays nicely centered in each cell
    const srcSide = Math.min(frame.width, frame.height);
    const sx = Math.floor((frame.width - srcSide) / 2);
    const sy = Math.floor((frame.height - srcSide) / 2);
    sheetCtx.drawImage(
      scratch,
      sx,
      sy,
      srcSide,
      srcSide,
      rect.x,
      rect.y,
      rect.width,
      rect.height
    );
  }

  const blob = await new Promise<Blob | null>((resolve) =>
    sheetCanvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) throw new Error('Sprite sheet PNG encoding failed');
  return { blob, layout };
}

export function ExportModal({
  isOpen,
  onClose,
  projectId,
  fixtureName,
  hasTimeline,
  clipName,
  clipDurationSec,
  runtimeStats,
  onCaptureCurrentPng,
  onExportSpriteFrames,
  onRecordWebmClip,
  onExportRuntimeBundleJson,
}: ExportModalProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<ExportModalTab>('png');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // PNG Frame state
  const [pngBusy, setPngBusy] = useState(false);
  const [pngPreviewUrl, setPngPreviewUrl] = useState<string | null>(null);
  const [pngMeta, setPngMeta] = useState<{ width: number; height: number; bytes: number } | null>(
    null
  );
  const pngBlobRef = useRef<Blob | null>(null);

  // Sprite Sheet state
  const [sheetFps, setSheetFps] = useState(6);
  const [sheetCellSize, setSheetCellSize] = useState(256);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetProgress, setSheetProgress] = useState<{ done: number; total: number } | null>(null);
  const [sheetPreviewUrl, setSheetPreviewUrl] = useState<string | null>(null);
  const [sheetAtlas, setSheetAtlas] = useState<HayatSpriteAtlasV1 | null>(null);
  const [sheetBytes, setSheetBytes] = useState<number>(0);
  const sheetBlobRef = useRef<Blob | null>(null);

  // WebM Video state
  const [webmBusy, setWebmBusy] = useState(false);
  const [webmProgress, setWebmProgress] = useState(0);
  const [webmUrl, setWebmUrl] = useState<string | null>(null);
  const [webmBytes, setWebmBytes] = useState(0);
  const webmBlobRef = useRef<Blob | null>(null);

  // Runtime & Web Player state
  const [runtimeBundleSize, setRuntimeBundleSize] = useState<number | null>(null);
  const [embedBackdrop, setEmbedBackdrop] = useState<'transparent' | 'dark' | 'light'>(
    'transparent'
  );
  const [embedAutoplay, setEmbedAutoplay] = useState(true);
  const [embedInteractive, setEmbedInteractive] = useState(true);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [launchingPlayer, setLaunchingPlayer] = useState(false);

  // Clean up object URLs on unmount or close
  useEffect(() => {
    return () => {
      if (pngPreviewUrl) URL.revokeObjectURL(pngPreviewUrl);
      if (sheetPreviewUrl) URL.revokeObjectURL(sheetPreviewUrl);
      if (webmUrl) URL.revokeObjectURL(webmUrl);
    };
  }, [pngPreviewUrl, sheetPreviewUrl, webmUrl]);

  // Compute runtime bundle byte size when switching to Runtime tab
  useEffect(() => {
    if (!isOpen || activeTab !== 'runtime') return;
    const json = onExportRuntimeBundleJson();
    setRuntimeBundleSize(json ? new Blob([json]).size : null);
  }, [isOpen, activeTab, onExportRuntimeBundleJson]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const scheduledFramesCount = useMemo(
    () =>
      computeExportFrameSchedule({
        durationSec: hasTimeline ? clipDurationSec : 1.0,
        fps: sheetFps,
        maxFrames: 48,
      }).length,
    [hasTimeline, clipDurationSec, sheetFps]
  );

  const embedSnippet = useMemo(() => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
    return buildPlayerEmbedSnippet({
      origin,
      fixtureOrSource: fixtureName === 'loaded-project' ? 'studio' : fixtureName,
      width: 480,
      height: 480,
      autoplay: embedAutoplay,
      interactive: embedInteractive,
      backdrop: embedBackdrop,
    });
  }, [fixtureName, embedAutoplay, embedInteractive, embedBackdrop]);

  if (!isOpen) return null;

  const handleRenderPng = async () => {
    setErrorMsg(null);
    setPngBusy(true);
    try {
      const frame = onCaptureCurrentPng();
      if (!frame) throw new Error('Viewport renderer is not ready yet.');
      const blob = await frameToPngBlob(frame);
      if (pngPreviewUrl) URL.revokeObjectURL(pngPreviewUrl);
      pngBlobRef.current = blob;
      setPngPreviewUrl(URL.createObjectURL(blob));
      setPngMeta({ width: frame.width, height: frame.height, bytes: blob.size });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPngBusy(false);
    }
  };

  const handleGenerateSpriteSheet = async () => {
    setErrorMsg(null);
    setSheetBusy(true);
    setSheetProgress({ done: 0, total: scheduledFramesCount });
    try {
      const frames = await onExportSpriteFrames(sheetFps, (done, total) => {
        setSheetProgress({ done, total });
      });
      if (frames.length === 0) throw new Error('No frames were captured.');
      const duration = hasTimeline ? clipDurationSec : 1.0;
      const { blob, layout } = await framesToSpriteSheetBlob(
        frames,
        sheetCellSize,
        sheetFps,
        duration
      );
      const atlas = buildSpriteAtlasManifest({
        projectId,
        clipName: hasTimeline ? clipName : 'Static Pose',
        fps: sheetFps,
        durationSec: duration,
        layout,
      });
      if (sheetPreviewUrl) URL.revokeObjectURL(sheetPreviewUrl);
      sheetBlobRef.current = blob;
      setSheetPreviewUrl(URL.createObjectURL(blob));
      setSheetAtlas(atlas);
      setSheetBytes(blob.size);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSheetBusy(false);
      setSheetProgress(null);
    }
  };

  const handleRecordWebm = async () => {
    setErrorMsg(null);
    setWebmBusy(true);
    setWebmProgress(0);
    try {
      const duration = hasTimeline ? Math.min(clipDurationSec, 6.0) : 2.0;
      const blob = await onRecordWebmClip(duration, (f) => setWebmProgress(f));
      if (webmUrl) URL.revokeObjectURL(webmUrl);
      webmBlobRef.current = blob;
      setWebmUrl(URL.createObjectURL(blob));
      setWebmBytes(blob.size);
      setWebmProgress(1);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setWebmBusy(false);
    }
  };

  const handleDownloadRuntimeBundle = () => {
    setErrorMsg(null);
    const json = onExportRuntimeBundleJson();
    if (!json) {
      setErrorMsg('Engine is not initialized yet.');
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    setRuntimeBundleSize(blob.size);
    triggerBlobDownload(blob, buildExportFilename(projectId, 'runtime', 'hayat-runtime.json'));
  };

  const handleLaunchWebPlayer = async () => {
    setErrorMsg(null);
    setLaunchingPlayer(true);
    try {
      const json = onExportRuntimeBundleJson();
      if (!json) throw new Error('Engine is not initialized yet.');
      await saveStudioRuntimeHandoff(json);
      const qs = new URLSearchParams({
        source: 'studio',
        autoplay: embedAutoplay ? '1' : '0',
        track: embedInteractive ? '1' : '0',
        backdrop: embedBackdrop,
      });
      onClose();
      router.push(`/player?${qs.toString()}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLaunchingPlayer(false);
    }
  };

  const handleCopyEmbed = async () => {
    try {
      await navigator.clipboard.writeText(embedSnippet);
      setCopiedEmbed(true);
      setTimeout(() => setCopiedEmbed(false), 1500);
    } catch {
      // Clipboard may be restricted in headless contexts
    }
  };

  const tabs: Array<{ id: ExportModalTab; label: string; icon: React.ReactNode }> = [
    { id: 'png', label: 'PNG Frame', icon: <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" /> },
    {
      id: 'spritesheet',
      label: 'Sprite Sheet',
      icon: <Grid3x3 className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    { id: 'webm', label: 'WebM Video', icon: <Film className="h-3.5 w-3.5" aria-hidden="true" /> },
    {
      id: 'runtime',
      label: 'Web Player',
      icon: <Package className="h-3.5 w-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      data-testid="export-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-[740px] flex-col overflow-hidden rounded-lg border shadow-2xl"
        style={{
          backgroundColor: 'var(--dcc-panel)',
          borderColor: 'var(--dcc-border-strong)',
        }}
      >
        {/* Modal Header */}
        <div
          className="flex items-center justify-between border-b px-4 py-2.5"
          style={{
            backgroundColor: 'var(--dcc-bar)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          <div>
            <h2
              id="export-modal-title"
              className="font-display text-sm font-bold text-[var(--fg-primary)]"
            >
              Export &amp; Runtime Packaging
            </h2>
            <p className="text-[11px] text-[var(--fg-muted)]">
              Halo-free linear-FBO PNG/Sprite Sheet, WebM clip &amp; live WASM Web Player
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            data-testid="export-modal-close"
            className="flex h-7 w-7 items-center justify-center rounded border text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
            style={{
              backgroundColor: 'var(--dcc-panel)',
              borderColor: 'var(--dcc-border)',
            }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div
          role="tablist"
          aria-label="Export format tabs"
          className="grid grid-cols-4 gap-1 border-b p-2"
          style={{
            backgroundColor: 'var(--dcc-panel-header)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={selected}
                data-testid={`export-tab-${tab.id}`}
                onClick={() => {
                  setErrorMsg(null);
                  setActiveTab(tab.id);
                }}
                className="flex h-8 items-center justify-center gap-1.5 rounded border text-xs font-medium transition-colors"
                style={{
                  backgroundColor: selected
                    ? 'color-mix(in srgb, var(--accent-primary) 16%, var(--dcc-panel))'
                    : 'var(--dcc-bar)',
                  borderColor: selected ? 'var(--accent-primary)' : 'var(--dcc-border)',
                  color: selected ? 'var(--fg-primary)' : 'var(--fg-secondary)',
                }}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Error banner */}
        {errorMsg && (
          <div
            role="alert"
            className="mx-4 mt-3 rounded border px-3 py-2 text-xs"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--semantic-danger) 14%, var(--dcc-panel))',
              borderColor: 'var(--semantic-danger)',
              color: 'var(--fg-primary)',
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* Tab Body */}
        <div className="dcc-scroll min-h-0 flex-1 overflow-y-auto p-4">
          {/* TAB 1: TRANSPARENT PNG FRAME */}
          {activeTab === 'png' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_240px]">
              <div
                className="flex min-h-[260px] items-center justify-center overflow-hidden rounded border p-3"
                style={{
                  borderColor: 'var(--dcc-border)',
                  backgroundImage:
                    'repeating-conic-gradient(rgba(128,140,168,0.16) 0% 25%, rgba(128,140,168,0.06) 0% 50%)',
                  backgroundSize: '16px 16px',
                }}
              >
                {pngPreviewUrl ? (
                  <img
                    src={pngPreviewUrl}
                    alt="Transparent PNG export preview"
                    data-testid="export-png-preview"
                    className="max-h-[240px] max-w-full object-contain"
                  />
                ) : (
                  <p className="text-center text-xs text-[var(--fg-muted)]">
                    Click <strong>Render Transparent PNG</strong> to capture the offscreen linear
                    FBO directly with straight alpha and zero dark edge haloes.
                  </p>
                )}
              </div>

              <div className="flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">
                    Frame Output
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--fg-muted)]">
                    Reads the linear premultiplied WebGL2 framebuffer without editor overlays or
                    checkerboard, then unpremultiplies to straight 8-bit sRGB RGBA.
                  </p>
                  {pngMeta && (
                    <dl
                      data-testid="export-png-meta"
                      className="tabular-nums space-y-1 rounded border p-2.5 font-mono text-[11px]"
                      style={{
                        backgroundColor: 'var(--dcc-bar)',
                        borderColor: 'var(--dcc-border)',
                      }}
                    >
                      <div className="flex justify-between">
                        <dt className="text-[var(--fg-muted)]">Resolution</dt>
                        <dd className="text-[var(--fg-primary)]">
                          {pngMeta.width}×{pngMeta.height}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[var(--fg-muted)]">File Size</dt>
                        <dd className="text-[var(--accent-lagoon)]">
                          {formatByteSize(pngMeta.bytes)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[var(--fg-muted)]">Alpha Mode</dt>
                        <dd className="text-[var(--fg-primary)]">Straight sRGB</dd>
                      </div>
                    </dl>
                  )}
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={pngBusy}
                    onClick={() => void handleRenderPng()}
                    data-testid="export-render-png-btn"
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded border text-xs font-semibold text-white transition-opacity disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      borderColor: 'var(--accent-primary)',
                    }}
                  >
                    <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    {pngBusy ? 'Capturing FBO…' : 'Render Transparent PNG'}
                  </button>
                  <button
                    type="button"
                    disabled={!pngBlobRef.current}
                    onClick={() => {
                      if (pngBlobRef.current) {
                        triggerBlobDownload(
                          pngBlobRef.current,
                          buildExportFilename(projectId, 'frame', 'png')
                        );
                      }
                    }}
                    data-testid="export-download-png-btn"
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded border text-xs font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--dcc-panel-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                    style={{
                      backgroundColor: 'var(--dcc-bar)',
                      borderColor: 'var(--dcc-border)',
                    }}
                  >
                    <Download className="h-3.5 w-3.5 text-[var(--accent-lagoon)]" aria-hidden="true" />
                    Download .png
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: SPRITE SHEET + ATLAS JSON */}
          {activeTab === 'spritesheet' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_240px]">
              <div
                className="flex min-h-[260px] flex-col items-center justify-center overflow-hidden rounded border p-3"
                style={{
                  borderColor: 'var(--dcc-border)',
                  backgroundImage:
                    'repeating-conic-gradient(rgba(128,140,168,0.16) 0% 25%, rgba(128,140,168,0.06) 0% 50%)',
                  backgroundSize: '16px 16px',
                }}
              >
                {sheetPreviewUrl ? (
                  <img
                    src={sheetPreviewUrl}
                    alt="Transparent sprite sheet preview"
                    data-testid="export-spritesheet-preview"
                    className="max-h-[240px] max-w-full object-contain"
                  />
                ) : (
                  <p className="max-w-[280px] text-center text-xs text-[var(--fg-muted)]">
                    Steps the Rust/WASM timeline and spring physics deterministically across{' '}
                    <strong>{scheduledFramesCount} frames</strong> to pack a transparent PNG sprite
                    sheet + JSON atlas.
                  </p>
                )}
              </div>

              <div className="flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">
                    Clip: {hasTimeline ? clipName : 'Current Pose'}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="export-sheet-fps"
                        className="mb-1 block text-[11px] text-[var(--fg-muted)]"
                      >
                        Sample FPS
                      </label>
                      <select
                        id="export-sheet-fps"
                        data-testid="export-sheet-fps"
                        value={sheetFps}
                        onChange={(e) => setSheetFps(Number(e.target.value))}
                        className="h-7 w-full rounded border px-2 font-mono text-xs text-[var(--fg-primary)]"
                        style={{
                          backgroundColor: 'var(--field-background)',
                          borderColor: 'var(--field-border)',
                        }}
                      >
                        <option value={4}>4 fps</option>
                        <option value={6}>6 fps</option>
                        <option value={8}>8 fps</option>
                        <option value={12}>12 fps</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="export-sheet-cell"
                        className="mb-1 block text-[11px] text-[var(--fg-muted)]"
                      >
                        Cell Size
                      </label>
                      <select
                        id="export-sheet-cell"
                        data-testid="export-sheet-cell"
                        value={sheetCellSize}
                        onChange={(e) => setSheetCellSize(Number(e.target.value))}
                        className="h-7 w-full rounded border px-2 font-mono text-xs text-[var(--fg-primary)]"
                        style={{
                          backgroundColor: 'var(--field-background)',
                          borderColor: 'var(--field-border)',
                        }}
                      >
                        <option value={128}>128×128</option>
                        <option value={256}>256×256</option>
                        <option value={384}>384×384</option>
                      </select>
                    </div>
                  </div>

                  {sheetProgress && (
                    <div className="space-y-1">
                      <div className="flex justify-between font-mono text-[10px] text-[var(--fg-secondary)]">
                        <span>Stepping Rust/WASM…</span>
                        <span>
                          {sheetProgress.done}/{sheetProgress.total}
                        </span>
                      </div>
                      <div
                        className="h-1.5 overflow-hidden rounded"
                        style={{ backgroundColor: 'var(--dcc-bar)' }}
                      >
                        <div
                          className="h-full transition-all"
                          style={{
                            width: `${Math.round((sheetProgress.done / Math.max(1, sheetProgress.total)) * 100)}%`,
                            backgroundColor: 'var(--accent-lagoon)',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {sheetAtlas && (
                    <dl
                      data-testid="export-spritesheet-meta"
                      className="tabular-nums space-y-1 rounded border p-2.5 font-mono text-[11px]"
                      style={{
                        backgroundColor: 'var(--dcc-bar)',
                        borderColor: 'var(--dcc-border)',
                      }}
                    >
                      <div className="flex justify-between">
                        <dt className="text-[var(--fg-muted)]">Grid</dt>
                        <dd className="text-[var(--fg-primary)]">
                          {sheetAtlas.frames.length}f ({sheetAtlas.columns}×{sheetAtlas.rows})
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[var(--fg-muted)]">Sheet Size</dt>
                        <dd className="text-[var(--fg-primary)]">
                          {sheetAtlas.sheetWidth}×{sheetAtlas.sheetHeight}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[var(--fg-muted)]">PNG Size</dt>
                        <dd className="text-[var(--accent-lagoon)]">
                          {formatByteSize(sheetBytes)}
                        </dd>
                      </div>
                    </dl>
                  )}
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={sheetBusy}
                    onClick={() => void handleGenerateSpriteSheet()}
                    data-testid="export-generate-spritesheet-btn"
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded border text-xs font-semibold text-white transition-opacity disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      borderColor: 'var(--accent-primary)',
                    }}
                  >
                    <Grid3x3 className="h-3.5 w-3.5" aria-hidden="true" />
                    {sheetBusy ? 'Packing Sprite Sheet…' : 'Generate Sprite Sheet'}
                  </button>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={!sheetBlobRef.current}
                      onClick={() => {
                        if (sheetBlobRef.current) {
                          triggerBlobDownload(
                            sheetBlobRef.current,
                            buildExportFilename(projectId, 'spritesheet', 'png')
                          );
                        }
                      }}
                      data-testid="export-download-spritesheet-btn"
                      className="flex h-7 items-center justify-center gap-1 rounded border text-[11px] font-medium text-[var(--fg-primary)] hover:bg-[var(--dcc-panel-hover)] disabled:opacity-40"
                      style={{
                        backgroundColor: 'var(--dcc-bar)',
                        borderColor: 'var(--dcc-border)',
                      }}
                    >
                      <Download className="h-3 w-3 text-[var(--accent-lagoon)]" aria-hidden="true" />
                      .png
                    </button>
                    <button
                      type="button"
                      disabled={!sheetAtlas}
                      onClick={() => {
                        if (sheetAtlas) {
                          const blob = new Blob([JSON.stringify(sheetAtlas, null, 2)], {
                            type: 'application/json',
                          });
                          triggerBlobDownload(
                            blob,
                            buildExportFilename(projectId, 'spritesheet', 'atlas.json')
                          );
                        }
                      }}
                      data-testid="export-download-atlas-btn"
                      className="flex h-7 items-center justify-center gap-1 rounded border text-[11px] font-medium text-[var(--fg-primary)] hover:bg-[var(--dcc-panel-hover)] disabled:opacity-40"
                      style={{
                        backgroundColor: 'var(--dcc-bar)',
                        borderColor: 'var(--dcc-border)',
                      }}
                    >
                      <Download className="h-3 w-3 text-[var(--accent-sunlight)]" aria-hidden="true" />
                      .atlas.json
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: WEBM VIDEO RECORDING */}
          {activeTab === 'webm' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_240px]">
              <div
                className="flex min-h-[260px] items-center justify-center overflow-hidden rounded border p-3"
                style={{
                  backgroundColor: 'var(--dcc-bar)',
                  borderColor: 'var(--dcc-border)',
                }}
              >
                {webmUrl ? (
                  <video
                    src={webmUrl}
                    controls
                    loop
                    autoPlay
                    muted
                    data-testid="export-webm-preview"
                    className="max-h-[240px] max-w-full rounded"
                  />
                ) : (
                  <p className="max-w-[280px] text-center text-xs text-[var(--fg-muted)]">
                    Records a live WebM video loop directly from the WebGL2 Babylon.js viewport
                    while running the Rust timeline and spring physics simulation.
                  </p>
                )}
              </div>

              <div className="flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">
                    WebM Clip Capture
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--fg-muted)]">
                    Duration:{' '}
                    <span className="font-mono text-[var(--fg-primary)]">
                      {(hasTimeline ? Math.min(clipDurationSec, 6.0) : 2.0).toFixed(1)}s
                    </span>{' '}
                    via browser <code className="font-mono">MediaRecorder</code>.
                  </p>

                  {webmBusy && (
                    <div className="space-y-1">
                      <div className="flex justify-between font-mono text-[10px] text-[var(--fg-secondary)]">
                        <span>Recording…</span>
                        <span>{Math.round(webmProgress * 100)}%</span>
                      </div>
                      <div
                        className="h-1.5 overflow-hidden rounded"
                        style={{ backgroundColor: 'var(--dcc-bar)' }}
                      >
                        <div
                          className="h-full transition-all"
                          style={{
                            width: `${Math.round(webmProgress * 100)}%`,
                            backgroundColor: 'var(--accent-primary)',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {webmUrl && (
                    <div
                      data-testid="export-webm-meta"
                      className="rounded border p-2.5 font-mono text-[11px] text-[var(--accent-lagoon)]"
                      style={{
                        backgroundColor: 'var(--dcc-bar)',
                        borderColor: 'var(--dcc-border)',
                      }}
                    >
                      Encoded WebM · {formatByteSize(webmBytes)}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={webmBusy}
                    onClick={() => void handleRecordWebm()}
                    data-testid="export-record-webm-btn"
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded border text-xs font-semibold text-white transition-opacity disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      borderColor: 'var(--accent-primary)',
                    }}
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    {webmBusy ? 'Recording Clip…' : 'Record WebM Clip'}
                  </button>
                  <button
                    type="button"
                    disabled={!webmBlobRef.current}
                    onClick={() => {
                      if (webmBlobRef.current) {
                        triggerBlobDownload(
                          webmBlobRef.current,
                          buildExportFilename(projectId, 'animation', 'webm')
                        );
                      }
                    }}
                    data-testid="export-download-webm-btn"
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded border text-xs font-medium text-[var(--fg-primary)] hover:bg-[var(--dcc-panel-hover)] disabled:opacity-40"
                    style={{
                      backgroundColor: 'var(--dcc-bar)',
                      borderColor: 'var(--dcc-border)',
                    }}
                  >
                    <Download className="h-3.5 w-3.5 text-[var(--accent-lagoon)]" aria-hidden="true" />
                    Download .webm
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: RUNTIME BUNDLE & EMBEDDABLE WEB PLAYER */}
          {activeTab === 'runtime' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {/* Rust Runtime Manifest Summary */}
                <div
                  className="space-y-2 rounded border p-3"
                  style={{
                    backgroundColor: 'var(--dcc-bar)',
                    borderColor: 'var(--dcc-border)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                      HAYAT2D_RUNTIME v1
                    </span>
                    {runtimeBundleSize !== null && (
                      <span
                        data-testid="export-runtime-size"
                        className="tabular-nums font-mono text-[11px] font-semibold text-[var(--accent-lagoon)]"
                      >
                        {formatByteSize(runtimeBundleSize)}
                      </span>
                    )}
                  </div>
                  {runtimeStats && (
                    <dl
                      data-testid="export-runtime-stats"
                      className="tabular-nums grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px]"
                    >
                      <div className="flex justify-between">
                        <dt className="text-[var(--fg-muted)]">Parts</dt>
                        <dd className="text-[var(--fg-primary)]">{runtimeStats.partCount}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[var(--fg-muted)]">Textures</dt>
                        <dd className="text-[var(--fg-primary)]">{runtimeStats.textureCount}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[var(--fg-muted)]">Vertices</dt>
                        <dd className="text-[var(--fg-primary)]">{runtimeStats.vertexCount}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[var(--fg-muted)]">Triangles</dt>
                        <dd className="text-[var(--fg-primary)]">{runtimeStats.triangleCount}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[var(--fg-muted)]">Params (1D/2D)</dt>
                        <dd className="text-[var(--fg-primary)]">
                          {runtimeStats.parameter1DCount}/{runtimeStats.parameter2DCount}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[var(--fg-muted)]">Physics / Clips</dt>
                        <dd className="text-[var(--fg-primary)]">
                          {runtimeStats.physicsRigCount}/{runtimeStats.clipCount}
                        </dd>
                      </div>
                    </dl>
                  )}
                  <p className="text-[11px] text-[var(--fg-muted)]">
                    Strips editor undo history, previews, and unreferenced assets for lightweight
                    web playback powered by the exact same Rust/WASM core.
                  </p>
                </div>

                {/* Live Web Player Options */}
                <div
                  className="flex flex-col justify-between space-y-2.5 rounded border p-3"
                  style={{
                    backgroundColor: 'var(--dcc-bar)',
                    borderColor: 'var(--dcc-border)',
                  }}
                >
                  <div className="space-y-2">
                    <span className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                      Live Interactive Player
                    </span>
                    <div className="flex flex-wrap gap-3 text-xs text-[var(--fg-primary)]">
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={embedAutoplay}
                          onChange={(e) => setEmbedAutoplay(e.target.checked)}
                          className="h-3.5 w-3.5 accent-[var(--accent-lagoon)]"
                        />
                        Autoplay clip
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={embedInteractive}
                          onChange={(e) => setEmbedInteractive(e.target.checked)}
                          className="h-3.5 w-3.5 accent-[var(--accent-lagoon)]"
                        />
                        Cursor Look-At
                      </label>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {(['transparent', 'dark', 'light'] as const).map((bg) => (
                        <button
                          key={bg}
                          type="button"
                          onClick={() => setEmbedBackdrop(bg)}
                          className="flex-1 rounded border py-1 text-[11px] font-medium capitalize transition-colors"
                          style={{
                            backgroundColor:
                              embedBackdrop === bg
                                ? 'color-mix(in srgb, var(--accent-lagoon) 18%, var(--dcc-panel))'
                                : 'var(--dcc-panel)',
                            borderColor:
                              embedBackdrop === bg ? 'var(--accent-lagoon)' : 'var(--dcc-border)',
                            color:
                              embedBackdrop === bg
                                ? 'var(--fg-primary)'
                                : 'var(--fg-secondary)',
                          }}
                        >
                          {bg}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleDownloadRuntimeBundle}
                      data-testid="export-download-runtime-btn"
                      className="flex h-8 items-center justify-center gap-1.5 rounded border text-xs font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--dcc-panel-hover)]"
                      style={{
                        backgroundColor: 'var(--dcc-panel)',
                        borderColor: 'var(--dcc-border)',
                      }}
                    >
                      <Download className="h-3.5 w-3.5 text-[var(--accent-lagoon)]" aria-hidden="true" />
                      Download Bundle
                    </button>
                    <button
                      type="button"
                      disabled={launchingPlayer}
                      onClick={() => void handleLaunchWebPlayer()}
                      data-testid="export-launch-player-btn"
                      className="flex h-8 items-center justify-center gap-1.5 rounded border text-xs font-semibold text-white transition-opacity disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--accent-primary)',
                        borderColor: 'var(--accent-primary)',
                      }}
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      {launchingPlayer ? 'Opening…' : 'Open Web Player'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Copyable Embed Iframe Snippet */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">
                    Embeddable HTML Snippet
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyEmbed()}
                    data-testid="export-copy-embed-btn"
                    className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                    style={{
                      backgroundColor: 'var(--dcc-bar)',
                      borderColor: 'var(--dcc-border)',
                    }}
                  >
                    {copiedEmbed ? (
                      <>
                        <Check className="h-3 w-3 text-[var(--semantic-success)]" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copy iframe
                      </>
                    )}
                  </button>
                </div>
                <pre
                  data-testid="export-embed-snippet"
                  className="whitespace-pre-wrap break-all rounded border p-2.5 font-mono text-[11px] leading-relaxed text-[var(--fg-primary)]"
                  style={{
                    backgroundColor: 'var(--dcc-bar)',
                    borderColor: 'var(--dcc-border)',
                  }}
                >
                  {embedSnippet}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
