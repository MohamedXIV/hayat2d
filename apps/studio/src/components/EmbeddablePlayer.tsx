'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Eye,
  FolderOpen,
  Pause,
  Play,
  RotateCcw,
  Wind,
} from 'lucide-react';
import { HayatEngine, type FixtureName } from '@hayat2d/sdk';
import { BabylonDrawListRenderer, type ViewportBackdrop } from '@hayat2d/renderer-babylon';
import { loadStudioRuntimeHandoff } from '../lib/exportPipeline';

declare global {
  interface Window {
    __HAYAT_PLAYER__?: {
      getProjectId: () => string | null;
      getPartCount: () => number;
      getTimelineTime: () => number;
      isPlaying: () => boolean;
      isCursorTracking: () => boolean;
      getHeadAngleXY: () => [number, number] | null;
      getHairPhysicsOutput: () => number;
      setCursorTarget: (nx: number, ny: number) => void;
    };
  }
}

type PlayerBackdropChoice = 'transparent' | 'dark' | 'light';

function toRendererBackdrop(choice: PlayerBackdropChoice): ViewportBackdrop {
  if (choice === 'light') return 'light-neutral';
  if (choice === 'dark') return 'dark-neutral';
  return 'transparent';
}

export function EmbeddablePlayer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<BabylonDrawListRenderer | null>(null);
  const engineRef = useRef<HayatEngine | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isEmbed, setIsEmbed] = useState(false);
  const [projectId, setProjectId] = useState<string>('loading…');
  const [partCount, setPartCount] = useState(0);
  const [hasTimeline, setHasTimeline] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const isPlayingRef = useRef(true);
  const [cursorTrack, setCursorTrack] = useState(true);
  const cursorTrackRef = useRef(true);
  const [physicsEnabled, setPhysicsEnabled] = useState(true);
  const [backdrop, setBackdrop] = useState<PlayerBackdropChoice>('dark');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const targetGazeRef = useRef<[number, number]>([0, 0]);
  const smoothGazeRef = useRef<[number, number]>([0, 0]);
  const hasPointerTargetRef = useRef(false);

  const uploadAndApply = useCallback((engine: HayatEngine, renderer: BabylonDrawListRenderer) => {
    const drawList = engine.getDrawList();
    renderer.clearTextures();
    const allItems = [...drawList.items, ...(drawList.maskOnlyItems ?? [])];
    for (const item of allItems) {
      if (!renderer.hasTexture(item.textureId)) {
        renderer.uploadTexture(engine.getTexture(item.textureId));
      }
    }
    renderer.applyDrawList(drawList);
    setProjectId(engine.getProjectId());
    setPartCount(drawList.items.length);
    setHasTimeline(Boolean(engine.getTimeline()));
  }, []);

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastTimeRef.current = null;
  }, []);

  const startLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    const tick = (now: number) => {
      rafRef.current = null;
      const engine = engineRef.current;
      const renderer = rendererRef.current;
      if (!engine || engine.isDisposed() || !renderer) return;

      const dt =
        lastTimeRef.current === null
          ? 1 / 60
          : Math.min(0.05, Math.max(0.001, (now - lastTimeRef.current) / 1000));
      lastTimeRef.current = now;

      const playing = isPlayingRef.current && Boolean(engine.getTimeline());
      const tracking = cursorTrackRef.current && hasPointerTargetRef.current;

      if (tracking && !playing && engine.getParameters2D().length > 0) {
        const alpha = 1 - Math.exp(-12 * dt);
        smoothGazeRef.current[0] += (targetGazeRef.current[0] - smoothGazeRef.current[0]) * alpha;
        smoothGazeRef.current[1] += (targetGazeRef.current[1] - smoothGazeRef.current[1]) * alpha;
        const p2d = engine.getParameters2D()[0];
        engine.setParameter2DPreview(
          p2d.paramId,
          smoothGazeRef.current[0],
          smoothGazeRef.current[1]
        );
      }

      if (playing || tracking || !engine.isPhysicsSettled()) {
        engine.stepSimulation(dt, playing);
        renderer.applyDrawList(engine.getDrawList());
        rafRef.current = requestAnimationFrame(tick);
      } else {
        lastTimeRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const mountEngine = useCallback(
    (nextEngine: HayatEngine) => {
      const prev = engineRef.current;
      engineRef.current = nextEngine;
      if (prev && !prev.isDisposed()) prev.dispose();

      nextEngine.setPhysicsEnabled(physicsEnabled);
      const renderer = rendererRef.current;
      if (renderer) {
        renderer.resetView(1.55);
        uploadAndApply(nextEngine, renderer);
      }
      startLoop();
    },
    [physicsEnabled, uploadAndApply, startLoop]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const params = new URLSearchParams(window.location.search);
    const embedMode = params.get('embed') === '1';
    const autoplayParam = params.get('autoplay');
    const trackParam = params.get('track');
    const backdropParam = params.get('backdrop');

    setIsEmbed(embedMode);
    const initialPlay = autoplayParam !== '0';
    isPlayingRef.current = initialPlay;
    setIsPlaying(initialPlay);

    const initialTrack = trackParam !== '0';
    cursorTrackRef.current = initialTrack;
    setCursorTrack(initialTrack);

    const initialBackdrop: PlayerBackdropChoice =
      backdropParam === 'transparent' || backdropParam === 'light' || backdropParam === 'dark'
        ? backdropParam
        : embedMode
          ? 'transparent'
          : 'dark';
    setBackdrop(initialBackdrop);

    const renderer = new BabylonDrawListRenderer(canvas);
    renderer.setBackdrop(toRendererBackdrop(initialBackdrop));
    renderer.resetView(1.55);
    renderer.setOverlayOptions({ showWireframe: false, showVertices: false });
    rendererRef.current = renderer;

    const resizeObserver = new ResizeObserver(() => renderer.resize());
    resizeObserver.observe(canvas);

    let cancelled = false;
    const init = async () => {
      try {
        const source = params.get('source');
        const fixtureParam = (params.get('fixture') as Exclude<FixtureName, 'loaded-project'>) || 'coral-puppet';
        let loaded: HayatEngine | null = null;

        if (source === 'studio') {
          const handoffJson = await loadStudioRuntimeHandoff();
          if (handoffJson) {
            try {
              loaded = await HayatEngine.fromRuntimeBundleJson(handoffJson);
            } catch {
              loaded = null;
            }
          }
        }
        if (!loaded) {
          loaded = await HayatEngine.createFixture(fixtureParam);
        }
        if (cancelled) {
          loaded.dispose();
          return;
        }
        mountEngine(loaded);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : String(err));
        }
      }
    };
    void init();

    return () => {
      cancelled = true;
      stopLoop();
      resizeObserver.disconnect();
      if (engineRef.current && !engineRef.current.isDisposed()) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
      renderer.dispose();
      rendererRef.current = null;
    };
    // Mount once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    rendererRef.current?.setBackdrop(toRendererBackdrop(backdrop));
  }, [backdrop]);

  useEffect(() => {
    window.__HAYAT_PLAYER__ = {
      getProjectId: () => engineRef.current?.getProjectId() ?? null,
      getPartCount: () => engineRef.current?.getDrawList().items.length ?? 0,
      getTimelineTime: () => engineRef.current?.getTimeline()?.currentTime ?? 0,
      isPlaying: () => isPlayingRef.current,
      isCursorTracking: () => cursorTrackRef.current,
      getHeadAngleXY: () => {
        const p2d = engineRef.current?.getParameters2D()[0];
        return p2d ? [p2d.effectiveX, p2d.effectiveY] : null;
      },
      getHairPhysicsOutput: () => engineRef.current?.getPhysicsRigs()[0]?.currentOutput ?? 0,
      setCursorTarget: (nx: number, ny: number) => {
        const clampedX = Math.max(-1, Math.min(1, nx));
        const clampedY = Math.max(-1, Math.min(1, ny));
        isPlayingRef.current = false;
        setIsPlaying(false);
        cursorTrackRef.current = true;
        setCursorTrack(true);
        hasPointerTargetRef.current = true;
        targetGazeRef.current = [clampedX, clampedY];
        smoothGazeRef.current = [clampedX, clampedY];
        const engine = engineRef.current;
        const renderer = rendererRef.current;
        if (engine && !engine.isDisposed()) {
          const p2d = engine.getParameters2D()[0];
          if (p2d) {
            engine.clearTimelinePlayback();
            engine.setParameter2DPreview(p2d.paramId, clampedX, clampedY);
            engine.stepSimulation(0.04, false);
            renderer?.applyDrawList(engine.getDrawList());
          }
        }
        startLoop();
      },
    };
    return () => {
      delete window.__HAYAT_PLAYER__;
    };
  }, [startLoop]);

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!cursorTrackRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((e.clientY - rect.top) / rect.height) * 2;
    hasPointerTargetRef.current = true;
    targetGazeRef.current = [Math.max(-1, Math.min(1, nx)), Math.max(-1, Math.min(1, ny))];
    if (isPlayingRef.current) {
      // Smoothly pause timeline when user actively moves cursor to interact with character
      isPlayingRef.current = false;
      setIsPlaying(false);
      engineRef.current?.clearTimelinePlayback();
    }
    startLoop();
  };

  const handlePointerLeave = () => {
    if (!cursorTrackRef.current) return;
    targetGazeRef.current = [0, 0];
    startLoop();
  };

  const handleTogglePlay = () => {
    const next = !isPlayingRef.current;
    isPlayingRef.current = next;
    setIsPlaying(next);
    if (next) {
      hasPointerTargetRef.current = false;
      startLoop();
    }
  };

  const handleResetPose = () => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return;
    hasPointerTargetRef.current = false;
    targetGazeRef.current = [0, 0];
    smoothGazeRef.current = [0, 0];
    engine.clearTimelinePlayback();
    for (const p2d of engine.getParameters2D()) {
      engine.discardParameter2DPreview(p2d.paramId);
    }
    engine.resetPhysics();
    rendererRef.current?.applyDrawList(engine.getDrawList());
  };

  const handleTogglePhysics = () => {
    const next = !physicsEnabled;
    setPhysicsEnabled(next);
    const engine = engineRef.current;
    if (engine && !engine.isDisposed()) {
      engine.setPhysicsEnabled(next);
      rendererRef.current?.applyDrawList(engine.getDrawList());
      if (next) startLoop();
    }
  };

  const handleLoadBundleFile = async (file: File) => {
    setErrorMsg(null);
    try {
      const text = await file.text();
      let engine: HayatEngine;
      const parsed = JSON.parse(text) as { magic?: string };
      if (parsed.magic === 'HAYAT2D_RUNTIME') {
        engine = await HayatEngine.fromRuntimeBundleJson(text);
      } else {
        engine = await HayatEngine.fromDocumentJson(text);
      }
      mountEngine(engine);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div
      data-testid="hayat-web-player"
      className="relative flex h-screen w-screen flex-col overflow-hidden"
      style={{
        backgroundColor:
          backdrop === 'transparent'
            ? 'transparent'
            : backdrop === 'light'
              ? '#D7E0EB'
              : '#0D1321',
        color: backdrop === 'light' ? '#131A2A' : '#E8EEF8',
      }}
    >
      {/* Top minimal chrome (hidden in ?embed=1 mode) */}
      {!isEmbed && (
        <header
          className="flex h-11 shrink-0 items-center justify-between border-b px-3"
          style={{
            backgroundColor: 'rgba(13, 19, 33, 0.92)',
            borderColor: 'rgba(148, 163, 184, 0.2)',
            color: '#E8EEF8',
          }}
        >
          <div className="flex items-center gap-2.5">
            <Link
              href="/"
              data-testid="player-back-studio-link"
              className="inline-flex h-7 items-center gap-1.5 rounded border px-2 text-xs font-medium text-[#E8EEF8] transition-colors hover:bg-white/10"
              style={{ borderColor: 'rgba(148, 163, 184, 0.28)' }}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Studio
            </Link>
            <span className="font-display text-xs font-bold tracking-tight text-[#FF6B78]">
              Hayat2D Web Player
            </span>
            <span
              data-testid="player-project-id"
              className="font-mono text-[11px] text-[#94A3B8]"
            >
              {projectId} · {partCount} parts
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              data-testid="player-load-bundle-btn"
              className="inline-flex h-7 items-center gap-1 rounded border px-2 text-xs font-medium text-[#E8EEF8] transition-colors hover:bg-white/10"
              style={{ borderColor: 'rgba(148, 163, 184, 0.28)' }}
            >
              <FolderOpen className="h-3.5 w-3.5 text-[#38D9D0]" aria-hidden="true" />
              Load Bundle
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.hayat"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleLoadBundleFile(file);
                e.target.value = '';
              }}
            />
          </div>
        </header>
      )}

      {/* Main full-bleed interactive WebGL2 canvas */}
      <main
        className="relative min-h-0 flex-1"
        style={
          !isEmbed && backdrop === 'transparent'
            ? {
                backgroundImage:
                  'repeating-conic-gradient(rgba(148,163,184,0.14) 0% 25%, rgba(148,163,184,0.04) 0% 50%)',
                backgroundSize: '20px 20px',
              }
            : undefined
        }
      >
        <canvas
          ref={canvasRef}
          data-testid="player-canvas"
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          className="block h-full w-full cursor-crosshair"
        />

        {errorMsg && (
          <div
            role="alert"
            className="absolute inset-x-4 top-4 rounded border border-red-400/60 bg-red-950/90 px-3 py-2 text-xs text-red-100"
          >
            {errorMsg}
          </div>
        )}

        {/* Compact floating player control bar */}
        <div
          className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-md border px-2 py-1.5 shadow-lg backdrop-blur-md"
          style={{
            backgroundColor: 'rgba(13, 19, 33, 0.86)',
            borderColor: 'rgba(148, 163, 184, 0.25)',
            color: '#E8EEF8',
          }}
        >
          {hasTimeline && (
            <button
              type="button"
              onClick={handleTogglePlay}
              data-testid="player-play-btn"
              aria-pressed={isPlaying}
              className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-semibold transition-colors"
              style={{
                backgroundColor: isPlaying ? '#FF6B78' : 'rgba(255,255,255,0.08)',
                color: '#FFFFFF',
              }}
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Play
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const next = !cursorTrackRef.current;
              cursorTrackRef.current = next;
              setCursorTrack(next);
            }}
            data-testid="player-track-btn"
            aria-pressed={cursorTrack}
            className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium transition-colors"
            style={{
              backgroundColor: cursorTrack ? 'rgba(56, 217, 208, 0.2)' : 'transparent',
              color: cursorTrack ? '#38D9D0' : '#94A3B8',
            }}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Cursor Track
          </button>

          <button
            type="button"
            onClick={handleTogglePhysics}
            data-testid="player-physics-btn"
            aria-pressed={physicsEnabled}
            className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium transition-colors"
            style={{
              backgroundColor: physicsEnabled ? 'rgba(56, 217, 208, 0.2)' : 'transparent',
              color: physicsEnabled ? '#38D9D0' : '#94A3B8',
            }}
          >
            <Wind className="h-3.5 w-3.5" aria-hidden="true" />
            Physics
          </button>

          <button
            type="button"
            onClick={handleResetPose}
            data-testid="player-reset-btn"
            aria-label="Reset pose"
            className="inline-flex h-7 w-7 items-center justify-center rounded text-[#94A3B8] transition-colors hover:bg-white/10 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <div className="mx-0.5 h-4 w-px bg-white/15" aria-hidden="true" />

          {(['transparent', 'dark', 'light'] as const).map((bg) => (
            <button
              key={bg}
              type="button"
              onClick={() => setBackdrop(bg)}
              data-testid={`player-bg-${bg}`}
              className="rounded px-1.5 py-1 text-[10px] font-medium capitalize transition-colors"
              style={{
                backgroundColor: backdrop === bg ? 'rgba(255,255,255,0.16)' : 'transparent',
                color: backdrop === bg ? '#FFFFFF' : '#94A3B8',
              }}
            >
              {bg === 'transparent' ? 'Alpha' : bg}
            </button>
          ))}
        </div>
      </main>
    </div>
  );
}
