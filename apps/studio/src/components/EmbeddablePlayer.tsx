'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Eye,
  Film,
  FolderOpen,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Wind,
} from 'lucide-react';
import {
  HayatEngine,
  type AnimationClipSummary,
  type ExpressionSnapshot,
  type FixtureName,
  type TrackingBindingSnapshot,
} from '@hayat2d/sdk';
import { BabylonDrawListRenderer, type ViewportBackdrop } from '@hayat2d/renderer-babylon';
import { loadStudioRuntimeHandoff } from '../lib/exportPipeline';
import {
  startMicrophoneAnalyser,
  synthesizeSpeechTestFrame,
  type LiveInputMode,
  type MicrophoneAnalyserHandle,
} from '../lib/liveTrackingAudio';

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
      getMouthOpen: () => number;
      getTrackingBindings: () => TrackingBindingSnapshot[];
      getExpressions: () => ExpressionSnapshot[];
      triggerExpression: (expressionId: number | null) => void;
      getClips: () => AnimationClipSummary[];
      setActiveClip: (clipId: number, crossfadeSec?: number) => void;
      setDemoVoice: (enabled: boolean) => void;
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
  const [clips, setClips] = useState<AnimationClipSummary[]>([]);
  const [activeClipId, setActiveClipId] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const isPlayingRef = useRef(true);
  const [cursorTrack, setCursorTrack] = useState(true);
  const cursorTrackRef = useRef(true);
  const [physicsEnabled, setPhysicsEnabled] = useState(true);
  const [voiceMode, setVoiceMode] = useState<LiveInputMode>('off');
  const voiceModeRef = useRef<LiveInputMode>('off');
  const voiceStartRef = useRef<number>(0);
  const micHandleRef = useRef<MicrophoneAnalyserHandle | null>(null);
  const [expressions, setExpressions] = useState<ExpressionSnapshot[]>([]);
  const [backdrop, setBackdrop] = useState<PlayerBackdropChoice>('dark');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const lastExprUiSyncRef = useRef(0);

  const targetGazeRef = useRef<[number, number]>([0, 0]);
  const smoothGazeRef = useRef<[number, number]>([0, 0]);
  const hasPointerTargetRef = useRef(false);

  const stopMic = useCallback(() => {
    if (micHandleRef.current) {
      micHandleRef.current.stop();
      micHandleRef.current = null;
    }
  }, []);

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
    const tl = engine.getTimeline();
    setHasTimeline(Boolean(tl));
    setClips(tl?.clips ?? []);
    setActiveClipId(tl?.clipId ?? null);
    setExpressions(engine.getExpressions());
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
      const liveVoice = voiceModeRef.current !== 'off';

      if (voiceModeRef.current === 'sim') {
        const elapsedSec = Math.max(0, (now - voiceStartRef.current) / 1000) + 0.14;
        engine.pushLiveTrackingFrame(synthesizeSpeechTestFrame(elapsedSec));
      } else if (voiceModeRef.current === 'mic' && micHandleRef.current) {
        const metrics = micHandleRef.current.sample();
        engine.pushLiveTrackingFrame({
          audio_volume: metrics.volume,
          audio_vowel_open: metrics.vowelOpen,
        });
      }

      if (tracking && !playing && !liveVoice && engine.getParameters2D().length > 0) {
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

      if (playing || tracking || liveVoice || !engine.isPhysicsSettled()) {
        engine.stepSimulation(dt, playing);
        renderer.applyDrawList(engine.getDrawList());
        const stillRunning = playing || tracking || liveVoice || !engine.isPhysicsSettled();
        if (!stillRunning || now - lastExprUiSyncRef.current >= 65) {
          lastExprUiSyncRef.current = now;
          setExpressions(engine.getExpressions());
        }
        if (stillRunning) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          lastTimeRef.current = null;
        }
      } else {
        setExpressions(engine.getExpressions());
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
    const demoVoiceParam = params.get('demo_voice') === '1';

    setIsEmbed(embedMode);
    const initialPlay = autoplayParam !== '0';
    isPlayingRef.current = initialPlay;
    setIsPlaying(initialPlay);

    const initialTrack = trackParam !== '0';
    cursorTrackRef.current = initialTrack;
    setCursorTrack(initialTrack);

    if (demoVoiceParam) {
      voiceStartRef.current = performance.now();
      voiceModeRef.current = 'sim';
      setVoiceMode('sim');
    }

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
        const clipParam = params.get('clip');
        if (clipParam) {
          const parsedClipId = Number.parseInt(clipParam, 10);
          const availableClips = loaded.getTimeline()?.clips ?? [];
          if (
            Number.isFinite(parsedClipId) &&
            availableClips.some((c) => c.clipId === parsedClipId)
          ) {
            loaded.setActiveClip(parsedClipId, 0);
          }
        }
        if (demoVoiceParam) {
          loaded.pushLiveTrackingFrame(synthesizeSpeechTestFrame(0.14));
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
      voiceModeRef.current = 'off';
      stopMic();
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
      getMouthOpen: () => {
        const params = engineRef.current?.getParameters() ?? [];
        const mouth = params.find((p) => p.name.toLowerCase().includes('mouth'));
        return mouth ? mouth.effectiveValue : 0;
      },
      getTrackingBindings: () => engineRef.current?.getTrackingBindings() ?? [],
      getExpressions: () => engineRef.current?.getExpressions() ?? [],
      triggerExpression: (expressionId: number | null) => {
        const engine = engineRef.current;
        if (!engine || engine.isDisposed()) return;
        if (expressionId === null) {
          engine.clearExpressions(false);
        } else {
          engine.triggerExpression(expressionId, true, false);
        }
        setExpressions(engine.getExpressions());
        startLoop();
      },
      getClips: () => engineRef.current?.getTimeline()?.clips ?? [],
      setActiveClip: (clipId: number, crossfadeSec = 0.25) => {
        const engine = engineRef.current;
        if (!engine || engine.isDisposed()) return;
        const tl = engine.setActiveClip(clipId, crossfadeSec);
        setClips(tl?.clips ?? []);
        setActiveClipId(tl?.clipId ?? clipId);
        hasPointerTargetRef.current = false;
        isPlayingRef.current = true;
        setIsPlaying(true);
        startLoop();
      },
      setDemoVoice: (enabled: boolean) => {
        const engine = engineRef.current;
        stopMic();
        if (enabled) {
          voiceStartRef.current = performance.now();
          voiceModeRef.current = 'sim';
          setVoiceMode('sim');
          if (engine && !engine.isDisposed()) {
            engine.pushLiveTrackingFrame(synthesizeSpeechTestFrame(0.14));
          }
        } else {
          voiceModeRef.current = 'off';
          setVoiceMode('off');
          if (engine && !engine.isDisposed()) {
            engine.setLiveTrackingEnabled(false);
          }
        }
        startLoop();
      },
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
  }, [startLoop, stopMic]);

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

  const handleSelectClip = (clipId: number) => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return;
    const tl = engine.setActiveClip(clipId, 0.25);
    setClips(tl?.clips ?? []);
    setActiveClipId(tl?.clipId ?? clipId);
    hasPointerTargetRef.current = false;
    isPlayingRef.current = true;
    setIsPlaying(true);
    startLoop();
  };

  const handleTriggerExpression = (expressionId: number | null) => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return;
    if (expressionId === null) {
      engine.clearExpressions(false);
    } else {
      const current = engine.getExpressions().find((e) => e.expressionId === expressionId);
      if (current && current.targetWeight > 0.5) {
        engine.setExpressionWeight(expressionId, 0, false);
      } else {
        engine.triggerExpression(expressionId, true, false);
      }
    }
    setExpressions(engine.getExpressions());
    startLoop();
  };

  const handleResetPose = () => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return;
    hasPointerTargetRef.current = false;
    targetGazeRef.current = [0, 0];
    smoothGazeRef.current = [0, 0];
    voiceModeRef.current = 'off';
    setVoiceMode('off');
    stopMic();
    engine.clearTimelinePlayback();
    engine.clearExpressions(true);
    engine.clearLiveTracking();
    for (const p2d of engine.getParameters2D()) {
      engine.discardParameter2DPreview(p2d.paramId);
    }
    engine.resetPhysics();
    setExpressions(engine.getExpressions());
    rendererRef.current?.applyDrawList(engine.getDrawList());
  };

  const handleToggleVoice = async () => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return;
    setErrorMsg(null);
    if (voiceModeRef.current !== 'off') {
      stopMic();
      voiceModeRef.current = 'off';
      setVoiceMode('off');
      engine.setLiveTrackingEnabled(false);
      startLoop();
      return;
    }
    try {
      const handle = await startMicrophoneAnalyser();
      micHandleRef.current = handle;
      voiceStartRef.current = performance.now();
      voiceModeRef.current = 'mic';
      setVoiceMode('mic');
      const initial = handle.sample();
      engine.pushLiveTrackingFrame({
        audio_volume: initial.volume,
        audio_vowel_open: initial.vowelOpen,
      });
      startLoop();
    } catch (err) {
      stopMic();
      voiceModeRef.current = 'off';
      setVoiceMode('off');
      setErrorMsg(
        err instanceof Error ? err.message : 'Microphone permission denied or unavailable.'
      );
    }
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

        {/* Compact floating Expression Preset Bar (positioned cleanly above control bar) */}
        {expressions.length > 0 && (
          <div
            data-testid="player-expression-bar"
            className="absolute bottom-16 left-1/2 flex max-w-[92vw] -translate-x-1/2 items-center gap-1 overflow-x-auto whitespace-nowrap rounded-md border px-2 py-1 shadow-lg backdrop-blur-md"
            style={{
              backgroundColor: 'rgba(13, 19, 33, 0.86)',
              borderColor: 'rgba(148, 163, 184, 0.25)',
              color: '#E8EEF8',
            }}
          >
            <Sparkles className="mr-0.5 h-3.5 w-3.5 shrink-0 text-[#FF6B78]" aria-hidden="true" />
            <button
              type="button"
              data-testid="player-expr-neutral"
              onClick={() => handleTriggerExpression(null)}
              aria-pressed={expressions.every((e) => e.targetWeight < 0.5)}
              className="h-6 shrink-0 rounded px-2 text-[11px] font-medium transition-colors"
              style={{
                backgroundColor: expressions.every((e) => e.targetWeight < 0.5)
                  ? 'rgba(255, 255, 255, 0.16)'
                  : 'transparent',
                color: expressions.every((e) => e.targetWeight < 0.5) ? '#FFFFFF' : '#94A3B8',
              }}
            >
              Neutral
            </button>
            {expressions.map((expr) => {
              const isActive = expr.targetWeight > 0.5;
              const pct = Math.round(expr.currentWeight * 100);
              return (
                <button
                  key={expr.expressionId}
                  type="button"
                  data-testid={`player-expr-${expr.expressionId}`}
                  aria-pressed={isActive}
                  onClick={() => handleTriggerExpression(expr.expressionId)}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded px-2 text-[11px] font-semibold transition-colors"
                  style={{
                    backgroundColor: isActive ? '#FF6B78' : 'rgba(255, 255, 255, 0.06)',
                    color: isActive ? '#FFFFFF' : '#CBD5E1',
                  }}
                >
                  <span>{expr.name}</span>
                  {pct > 0 && pct < 100 && (
                    <span className="tabular-nums font-mono text-[10px] opacity-85">{pct}%</span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Compact floating player control bar */}
        <div
          data-testid="player-control-bar"
          className="absolute bottom-3 left-1/2 flex max-w-[96vw] -translate-x-1/2 items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded-md border px-2 py-1.5 shadow-lg backdrop-blur-md"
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
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded px-2 text-xs font-semibold transition-colors"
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

          {clips.length > 1 && (
            <div
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded border px-1.5"
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                borderColor: 'rgba(148, 163, 184, 0.25)',
              }}
            >
              <Film className="h-3.5 w-3.5 shrink-0 text-[#FF6B78]" aria-hidden="true" />
              <select
                data-testid="player-clip-select"
                aria-label="Select animation clip"
                value={activeClipId ?? clips[0]?.clipId ?? ''}
                onChange={(e) => {
                  const id = Number.parseInt(e.target.value, 10);
                  if (Number.isFinite(id)) handleSelectClip(id);
                }}
                className="max-w-[160px] truncate bg-transparent text-xs font-medium text-[#E8EEF8] outline-none"
              >
                {clips.map((clip) => (
                  <option
                    key={clip.clipId}
                    value={clip.clipId}
                    style={{ backgroundColor: '#0D1321', color: '#E8EEF8' }}
                  >
                    {clip.name}
                  </option>
                ))}
              </select>
            </div>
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
            onClick={() => void handleToggleVoice()}
            data-testid="player-mic-btn"
            aria-pressed={voiceMode !== 'off'}
            className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-semibold transition-colors"
            style={{
              backgroundColor: voiceMode !== 'off' ? '#FF6B78' : 'transparent',
              color: voiceMode !== 'off' ? '#FFFFFF' : '#94A3B8',
            }}
          >
            {voiceMode !== 'off' ? (
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Voice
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
