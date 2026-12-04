'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CircleDot,
  Crosshair,
  Grid2x2,
  Layers,
  Maximize2,
  Square,
  X,
} from 'lucide-react';
import {
  COMMAND_SCHEMA_VERSION,
  HayatCommandError,
  HayatEngine,
  WASM_ARTIFACT_META,
  createCommandId,
  type BlendMode,
  type CommandEnvelope,
  type CommandPayload,
  type DrawListSnapshot,
  type ExpressionParam1DEntry,
  type ExpressionParam2DEntry,
  type ExpressionSnapshot,
  type FixtureName,
  type HistoryStateSnapshot,
  type MaskMode,
  type Parameter2DSnapshot,
  type ParameterSnapshot,
  type PhysicsRigSnapshot,
  type PsdImportReport,
  type RuntimeExportStats,
  type SceneNodeSummary,
  type TimelineEasing,
  type TimelineSnapshot,
  type TrackingBindingSnapshot,
  type TrackingChannel,
  type TrackingTarget,
  type Transform2DInput,
  type WarpBindingTarget,
  type WarpDeformerSnapshot,
  type WarpMirrorAxis,
} from '@hayat2d/sdk';
import {
  BabylonDrawListRenderer,
  type RendererDiagnostics,
  type ViewportBackdrop,
} from '@hayat2d/renderer-babylon';
import {
  buildAutosaveRecord,
  buildProjectExportFilename,
  clearLocalAutosave,
  loadLocalAutosave,
  saveLocalAutosave,
  validateHayatEnvelopeHeader,
  type AutosaveStatus,
} from '@/lib/localAutosave';
import { computeExportFrameSchedule } from '@/lib/exportPipeline';
import { decodeImageFileToStraightRgba } from '@/lib/pngDecoder';
import {
  startMicrophoneAnalyser,
  synthesizeSpeechTestFrame,
  type LiveInputMode,
  type MicrophoneAnalyserHandle,
} from '@/lib/liveTrackingAudio';
import { ExportModal, type CapturedTransparentFrame } from './ExportModal';
import { StudioTopBar } from './StudioTopBar';
import { ToolRail } from './ToolRail';
import { PartsHierarchyPanel } from './PartsHierarchyPanel';
import { ParametersDockPanel } from './ParametersDockPanel';
import { RightDockPanel } from './RightDockPanel';
import { TimelineDockPanel } from './TimelineDockPanel';
import { StatusBar } from './StatusBar';
import {
  STUDIO_FIXTURES,
  type ActiveTool,
  type McpSessionClientState,
  type RejectedCommandNotice,
  type RightDockTab,
} from './dccTypes';

declare global {
  interface Window {
    __HAYAT_STUDIO__?: {
      getDiagnostics: () => RendererDiagnostics | null;
      getOverlaySlotStats: () => {
        allocations: number;
        wireframeVisible: boolean;
        verticesVisible: boolean;
        activeVertexVisible: boolean;
        warpCageVisible: boolean;
        warpHandlesVisible: boolean;
      } | null;
      getDrawList: () => DrawListSnapshot | null;
      getSceneNodes: () => SceneNodeSummary[];
      getParameters: () => ParameterSnapshot[];
      getParameters2D: () => Parameter2DSnapshot[];
      getPhysicsRigs: () => PhysicsRigSnapshot[];
      getWarpDeformers: () => WarpDeformerSnapshot[];
      getExpressions: () => ExpressionSnapshot[];
      getTrackingBindings: () => TrackingBindingSnapshot[];
      getTimeline: () => TimelineSnapshot | null;
      getHistory: () => HistoryStateSnapshot | null;
      getDocumentRevision: () => number;
      getWasmMeta: () => typeof WASM_ARTIFACT_META;
      getMcpSession: () => { sessionId: string; token: string; bridgeUrl: string } | null;
      setParameter2DPreview: (paramId: number, x: number, y: number) => Parameter2DSnapshot | null;
      setLiveInputMode: (mode: LiveInputMode) => Promise<void>;
      stepSimulation: (dtSeconds: number, advanceTimeline?: boolean) => void;
      scrubTimeline: (timeSeconds: number) => TimelineSnapshot | null;
      setActiveClip: (clipId: number, crossfadeSec?: number) => TimelineSnapshot | null;
      setPlaying: (playing: boolean) => void;
      sculptVertex: (
        nodeId: number,
        vertexIndex: number,
        worldX: number,
        worldY: number,
        paramId?: number | null,
        brushRadius?: number
      ) => void;
      warpHandle: (
        deformerId: number,
        handleIndex: number,
        worldX: number,
        worldY: number,
        bindingTarget?: WarpBindingTarget | null,
        brushRadius?: number
      ) => void;
      setFixture: (name: Exclude<FixtureName, 'loaded-project'>) => Promise<void>;
      setBackdrop: (backdrop: ViewportBackdrop) => void;
      serializeDocumentJson: () => string | null;
      exportRuntimeBundleJson: () => string | null;
      getRuntimeExportStats: () => RuntimeExportStats | null;
      loadDocumentJson: (rawJson: string) => Promise<{ ok: boolean; error?: string }>;
      importPsdBytes: (
        bytes: Uint8Array | number[],
        fileName?: string,
        density?: number
      ) => Promise<{ ok: boolean; report?: PsdImportReport; error?: string }>;
      importSamplePsd: () => Promise<{ ok: boolean; report?: PsdImportReport; error?: string }>;
      getLastImportReport: () => PsdImportReport | null;
      autoMeshNode: (nodeId: number, density?: number) => void;
      clearLocalAutosave: () => Promise<void>;
      flushAutosave: () => Promise<boolean>;
      worldToCanvasPixel: (x: number, y: number) => { x: number; y: number } | null;
      readPresentationPixel: (x: number, y: number) => [number, number, number, number] | null;
      readLinearTargetPixel: (
        x: number,
        y: number
      ) => {
        linearPremul: [number, number, number, number];
        straightSrgbExport: [number, number, number, number];
      } | null;
    };
  }
}

const DEFAULT_HALF_HEIGHT = 1.65;
const DEFAULT_FIXTURE: Exclude<FixtureName, 'loaded-project'> = 'coral-puppet';
const AUTOSAVE_DEBOUNCE_MS = 450;

const KNOWN_FIXTURE_IDS = new Set<string>(STUDIO_FIXTURES.map((f) => f.id));

function inferFixtureFromProjectId(projectId: string): FixtureName {
  if (projectId === 'hayat-coral-puppet') return 'coral-puppet';
  if (projectId === 'hayat-clipping-mask-blend') return 'clipping-mask-blend';
  return 'loaded-project';
}

export function StudioWorkspace() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<BabylonDrawListRenderer | null>(null);
  const engineRef = useRef<HayatEngine | null>(null);
  const mcpSessionRef = useRef<McpSessionClientState | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panDragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const sculptDragRef = useRef<{
    active: boolean;
    nodeId: number;
    vertexIndex: number;
    paramId: number | null;
    lastWorld: [number, number] | null;
  }>({
    active: false,
    nodeId: 0,
    vertexIndex: 0,
    paramId: null,
    lastWorld: null,
  });
  const warpDragRef = useRef<{
    active: boolean;
    deformerId: number;
    handleIndex: number;
    lastWorld: [number, number] | null;
  }>({
    active: false,
    deformerId: 0,
    handleIndex: 0,
    lastWorld: null,
  });
  const activeWarpOverlayRef = useRef<{
    deformerId: number;
    activeHandleIndex: number | null;
    theme: 'dark' | 'light';
  } | null>(null);
  const spacePressedRef = useRef(false);
  const isPlayingRef = useRef(false);
  const simRafRef = useRef<number | null>(null);
  const simLastTimeRef = useRef<number | null>(null);
  const simLastUiSyncRef = useRef(0);
  const liveInputModeRef = useRef<LiveInputMode>('off');
  const liveStartTimeRef = useRef<number>(0);
  const micHandleRef = useRef<MicrophoneAnalyserHandle | null>(null);

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [fixture, setFixture] = useState<FixtureName>(DEFAULT_FIXTURE);
  const [activeTool, setActiveTool] = useState<ActiveTool>('deform');
  const [rightTab, setRightTab] = useState<RightDockTab>('inspector');

  const [projectId, setProjectId] = useState('hayat-coral-puppet');
  const [documentRevision, setDocumentRevision] = useState(1);
  const [nodes, setNodes] = useState<SceneNodeSummary[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(1);
  const [parameters, setParameters] = useState<ParameterSnapshot[]>([]);
  const [parameters2D, setParameters2D] = useState<Parameter2DSnapshot[]>([]);
  const [physicsRigs, setPhysicsRigs] = useState<PhysicsRigSnapshot[]>([]);
  const [warpDeformers, setWarpDeformers] = useState<WarpDeformerSnapshot[]>([]);
  const [expressions, setExpressions] = useState<ExpressionSnapshot[]>([]);
  const [trackingBindings, setTrackingBindings] = useState<TrackingBindingSnapshot[]>([]);
  const [liveInputMode, setLiveInputMode] = useState<LiveInputMode>('off');
  const [liveMicError, setLiveMicError] = useState<string | null>(null);
  const [selectedWarpId, setSelectedWarpId] = useState<number | null>(null);
  const [activeWarpBindingTarget, setActiveWarpBindingTarget] =
    useState<WarpBindingTarget | null>(null);
  const [hoveredWarpHandleIndex, setHoveredWarpHandleIndex] = useState<number | null>(null);
  const [timeline, setTimeline] = useState<TimelineSnapshot | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [physicsEnabled, setPhysicsEnabled] = useState(true);
  const [timelineOpen, setTimelineOpen] = useState(true);
  const [selectedTrackId, setSelectedTrackId] = useState<string>('head_x');
  const [selectedParamId, setSelectedParamId] = useState<number | null>(1);
  const [hoveredVertexIndex, setHoveredVertexIndex] = useState<number | null>(null);
  const [softBrushRadius, setSoftBrushRadius] = useState<number>(0);
  const [brushCursor, setBrushCursor] = useState<{
    x: number;
    y: number;
    radiusPx: number;
  } | null>(null);
  const [history, setHistory] = useState<HistoryStateSnapshot | null>(null);
  const [drawList, setDrawList] = useState<DrawListSnapshot | null>(null);

  const [showWireframe, setShowWireframe] = useState(true);
  const [showVertices, setShowVertices] = useState(true);
  const [useCheckerboard, setUseCheckerboard] = useState(true);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [initError, setInitError] = useState<string | null>(null);
  const [projectAlert, setProjectAlert] = useState<string | null>(null);
  const [psdImportReport, setPsdImportReport] = useState<PsdImportReport | null>(null);
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>({
    kind: 'idle',
    savedAt: null,
  });

  const [mcpSession, setMcpSession] = useState<McpSessionClientState | null>(null);
  const [mcpBusy, setMcpBusy] = useState(false);
  const [rejectedNotice, setRejectedNotice] = useState<RejectedCommandNotice | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [runtimeStats, setRuntimeStats] = useState<RuntimeExportStats | null>(null);
  const noticeSeqRef = useRef(1);

  useEffect(() => {
    mcpSessionRef.current = mcpSession;
  }, [mcpSession]);

  // Apply Living Coral Light/Dark theme class and sync viewport backdrop
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    root.classList.add(theme);
    root.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const backdrop: ViewportBackdrop = useCheckerboard
      ? theme === 'dark'
        ? 'checker-dark'
        : 'checker-light'
      : theme === 'dark'
        ? 'dark-neutral'
        : 'light-neutral';
    renderer.setBackdrop(backdrop);
  }, [theme, useCheckerboard]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.nodeId === selectedNodeId) ?? nodes[0] ?? null,
    [nodes, selectedNodeId]
  );

  const selectedDrawItem = useMemo(
    () =>
      drawList?.items.find((i) => i.nodeId === selectedNode?.nodeId) ??
      drawList?.items[0] ??
      null,
    [drawList, selectedNode]
  );

  const selectedParameter = useMemo(
    () => parameters.find((p) => p.paramId === selectedParamId) ?? parameters[0] ?? null,
    [parameters, selectedParamId]
  );

  const selectedWarpDeformer = useMemo(
    () =>
      warpDeformers.find((w) => w.deformerId === selectedWarpId) ?? warpDeformers[0] ?? null,
    [warpDeformers, selectedWarpId]
  );

  // Ensure activeWarpBindingTarget always refers to a parameter currently bound on the selected cage
  const resolvedWarpBindingTarget = useMemo<WarpBindingTarget | null>(() => {
    if (!selectedWarpDeformer || !activeWarpBindingTarget) return null;
    if (activeWarpBindingTarget.kind === 'param_2d') {
      return selectedWarpDeformer.param2DBindings.some(
        (b) => b.paramId === activeWarpBindingTarget.param_id
      )
        ? activeWarpBindingTarget
        : null;
    }
    return selectedWarpDeformer.param1DBindings.some(
      (b) => b.paramId === activeWarpBindingTarget.param_id
    )
      ? activeWarpBindingTarget
      : null;
  }, [selectedWarpDeformer, activeWarpBindingTarget]);

  const activeWarpAuthoringLabel = useMemo(() => {
    if (!selectedWarpDeformer || !resolvedWarpBindingTarget) {
      return 'Base Pose';
    }
    if (resolvedWarpBindingTarget.kind === 'param_2d') {
      const b2 = selectedWarpDeformer.param2DBindings.find(
        (b) => b.paramId === resolvedWarpBindingTarget.param_id
      );
      if (!b2) return 'Base Pose';
      const poseStr = `(${b2.effectiveX.toFixed(1)}, ${b2.effectiveY.toFixed(1)})`;
      return b2.onExactKnot
        ? `${b2.paramName} ${poseStr}`
        : `${b2.paramName} ${poseStr} → knot (${b2.nearestKnotX}, ${b2.nearestKnotY})`;
    }
    const b1 = selectedWarpDeformer.param1DBindings.find(
      (b) => b.paramId === resolvedWarpBindingTarget.param_id
    );
    if (!b1) return 'Base Pose';
    return `${b1.paramName} (${b1.effectiveValue.toFixed(2)})`;
  }, [selectedWarpDeformer, resolvedWarpBindingTarget]);

  // Target 1D parameter for direct vertex sculpting on the selected part (or null -> rest mesh sculpt)
  const activeSculptParam = useMemo(() => {
    if (!selectedNode) return null;
    if (selectedParameter && selectedParameter.nodeId === selectedNode.nodeId) {
      return selectedParameter;
    }
    return parameters.find((p) => p.nodeId === selectedNode.nodeId) ?? null;
  }, [selectedNode, selectedParameter, parameters]);

  const handleSelectTool = useCallback((nextTool: ActiveTool) => {
    setActiveTool(nextTool);
    if (nextTool === 'sculpt') {
      setShowWireframe(true);
      setShowVertices(true);
    } else {
      setHoveredVertexIndex(null);
    }
    if (nextTool !== 'warp') {
      setHoveredWarpHandleIndex(null);
    }
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setOverlayOptions({
      showWireframe,
      showVertices,
      selectedNodeId: selectedNode?.nodeId ?? null,
      activeVertexIndex: activeTool === 'sculpt' ? hoveredVertexIndex : null,
      activeVertexColorHex: theme === 'dark' ? '#FF6B78' : '#E11D48',
      opacity: 0.85,
      wireframeColorHex: theme === 'dark' ? '#38D9D2' : '#0B7F77',
      vertexColorHex: theme === 'dark' ? '#FFD166' : '#D97706',
    });
  }, [showWireframe, showVertices, theme, selectedNode?.nodeId, activeTool, hoveredVertexIndex]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (activeTool === 'warp' && selectedWarpDeformer) {
      activeWarpOverlayRef.current = {
        deformerId: selectedWarpDeformer.deformerId,
        activeHandleIndex: hoveredWarpHandleIndex,
        theme,
      };
      renderer.setWarpCageOverlay({
        cols: selectedWarpDeformer.cols,
        rows: selectedWarpDeformer.rows,
        pointsWorld: selectedWarpDeformer.evaluatedPointsWorld,
        activeHandleIndex: hoveredWarpHandleIndex,
        lineColorHex: theme === 'dark' ? '#9B72F2' : '#7C3AED',
        handleColorHex: theme === 'dark' ? '#C4A5FF' : '#6D28D9',
        activeHandleColorHex: theme === 'dark' ? '#FF6B78' : '#E11D48',
        opacity: selectedWarpDeformer.enabled ? 0.94 : 0.45,
      });
    } else {
      activeWarpOverlayRef.current = null;
      renderer.setWarpCageOverlay(null);
    }
  }, [activeTool, selectedWarpDeformer, hoveredWarpHandleIndex, theme]);

  const flushAutosaveNow = useCallback(async (): Promise<boolean> => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return false;
    try {
      setAutosaveStatus((prev) => ({ kind: 'saving', savedAt: prev.savedAt }));
      const hayatJson = engine.serializeDocumentJson();
      const record = buildAutosaveRecord({
        projectId: engine.getProjectId(),
        documentRevision: engine.getDocumentRevision(),
        hayatJson,
      });
      const res = await saveLocalAutosave(record);
      if (res.ok) {
        setAutosaveStatus({ kind: 'saved', savedAt: record.savedAt });
        return true;
      }
      setAutosaveStatus({ kind: 'error', savedAt: null, detail: res.error });
      return false;
    } catch (err) {
      setAutosaveStatus({
        kind: 'error',
        savedAt: null,
        detail: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  }, []);

  const scheduleAutosave = useCallback(() => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
    }
    setAutosaveStatus((prev) => ({ kind: 'saving', savedAt: prev.savedAt }));
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null;
      void flushAutosaveNow();
    }, AUTOSAVE_DEBOUNCE_MS);
  }, [flushAutosaveNow]);

  const syncBridgeSnapshot = useCallback(
    async (ack?: {
      requestId: string;
      outcome: { ok: boolean; result?: unknown; rejection?: unknown };
    }) => {
      const session = mcpSessionRef.current;
      const engine = engineRef.current;
      if (!session || !engine || engine.isDisposed()) return;
      try {
        await fetch('/api/mcp-bridge/state', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-session-id': session.sessionId,
            'x-studio-secret': session.studioSecret,
          },
          body: JSON.stringify({
            snapshot: engine.inspectScene(),
            ack,
          }),
        });
      } catch {
        // Ignore transient sync failures when session is tearing down
      }
    },
    []
  );

  const stopSimulationLoop = useCallback(() => {
    if (simRafRef.current !== null) {
      cancelAnimationFrame(simRafRef.current);
      simRafRef.current = null;
    }
    simLastTimeRef.current = null;
  }, []);

  // Auto-sleeping rAF loop: runs while timeline is playing, live tracking is active, or physics/envelopes are unsettled
  const wakeSimulationLoop = useCallback(() => {
    if (simRafRef.current !== null) return;
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return;
    if (!isPlayingRef.current && liveInputModeRef.current === 'off' && engine.isPhysicsSettled()) {
      return;
    }

    const tick = (now: number) => {
      simRafRef.current = null;
      const eng = engineRef.current;
      const renderer = rendererRef.current;
      if (!eng || !renderer || eng.isDisposed()) {
        simLastTimeRef.current = null;
        return;
      }

      const dt =
        simLastTimeRef.current === null
          ? 1 / 60
          : Math.min(0.05, Math.max(0.001, (now - simLastTimeRef.current) / 1000));
      simLastTimeRef.current = now;

      const mode = liveInputModeRef.current;
      if (mode === 'sim') {
        const elapsedSec = Math.max(0, (now - liveStartTimeRef.current) / 1000) + 0.12;
        eng.pushLiveTrackingFrame(synthesizeSpeechTestFrame(elapsedSec));
      } else if (mode === 'mic' && micHandleRef.current) {
        const metrics = micHandleRef.current.sample();
        eng.pushLiveTrackingFrame({
          audio_volume: metrics.volume,
          audio_vowel_open: metrics.vowelOpen,
        });
      }

      const playing = isPlayingRef.current;
      eng.stepSimulation(dt, playing);
      renderer.applyDrawList(eng.getDrawList());

      const warpOverlay = activeWarpOverlayRef.current;
      if (warpOverlay) {
        const liveCage = eng
          .getWarpDeformers()
          .find((w) => w.deformerId === warpOverlay.deformerId);
        if (liveCage) {
          renderer.setWarpCageOverlay({
            cols: liveCage.cols,
            rows: liveCage.rows,
            pointsWorld: liveCage.evaluatedPointsWorld,
            activeHandleIndex: warpOverlay.activeHandleIndex,
            lineColorHex: warpOverlay.theme === 'dark' ? '#9B72F2' : '#7C3AED',
            handleColorHex: warpOverlay.theme === 'dark' ? '#C4A5FF' : '#6D28D9',
            activeHandleColorHex: warpOverlay.theme === 'dark' ? '#FF6B78' : '#E11D48',
            opacity: liveCage.enabled ? 0.94 : 0.45,
          });
        }
      }

      const keepRunning = playing || liveInputModeRef.current !== 'off' || !eng.isPhysicsSettled();
      if (!keepRunning || now - simLastUiSyncRef.current >= 55) {
        simLastUiSyncRef.current = now;
        setTimeline(eng.getTimeline());
        setPhysicsRigs(eng.getPhysicsRigs());
        setWarpDeformers(eng.getWarpDeformers());
        setExpressions(eng.getExpressions());
        setTrackingBindings(eng.getTrackingBindings());
        setParameters(eng.getParameters());
        setParameters2D(eng.getParameters2D());
      }

      if (keepRunning) {
        simRafRef.current = requestAnimationFrame(tick);
      } else {
        simLastTimeRef.current = null;
      }
    };

    simLastTimeRef.current = null;
    simRafRef.current = requestAnimationFrame(tick);
  }, []);

  const syncFromEngine = useCallback((forceTextureUpload = false) => {
    const engine = engineRef.current;
    const renderer = rendererRef.current;
    if (!engine || !renderer || engine.isDisposed()) return;

    const dl = engine.getDrawList();

    const uploadedIds = new Set<number>();
    const allDrawItems = [...dl.items, ...(dl.maskOnlyItems ?? [])];
    for (const item of allDrawItems) {
      if (!uploadedIds.has(item.textureId)) {
        if (forceTextureUpload || !renderer.hasTexture(item.textureId)) {
          renderer.uploadTexture(engine.getTexture(item.textureId));
        }
        uploadedIds.add(item.textureId);
      }
    }

    renderer.applyDrawList(dl);

    const nextNodes = engine.getSceneNodes();
    const nextParams = engine.getParameters();
    const nextParams2D = engine.getParameters2D();
    const nextPhysics = engine.getPhysicsRigs();
    const nextWarps = engine.getWarpDeformers();
    const nextExpressions = engine.getExpressions();
    const nextTrackingBindings = engine.getTrackingBindings();
    const nextTimeline = engine.getTimeline();
    const nextHistory = engine.getHistory();
    const nextRuntimeStats = engine.getRuntimeExportStats();

    setProjectId(engine.getProjectId());
    setDocumentRevision(engine.getDocumentRevision());
    setNodes(nextNodes);
    setParameters(nextParams);
    setParameters2D(nextParams2D);
    setPhysicsRigs(nextPhysics);
    setWarpDeformers(nextWarps);
    setExpressions(nextExpressions);
    setTrackingBindings(nextTrackingBindings);
    setTimeline(nextTimeline);
    setHistory(nextHistory);
    setRuntimeStats(nextRuntimeStats);
    setDrawList(dl);

    setSelectedNodeId((prev) =>
      nextNodes.some((n) => n.nodeId === prev) ? prev : (nextNodes[0]?.nodeId ?? null)
    );
    setSelectedParamId((prev) =>
      nextParams.some((p) => p.paramId === prev) ? prev : (nextParams[0]?.paramId ?? null)
    );
    setSelectedWarpId((prev) =>
      nextWarps.some((w) => w.deformerId === prev) ? prev : (nextWarps[0]?.deformerId ?? null)
    );
    if (nextTimeline && nextTimeline.tracks.length > 0) {
      setSelectedTrackId((prev) =>
        nextTimeline.tracks.some((t) => t.id === prev) ? prev : nextTimeline.tracks[0].id
      );
    }
  }, []);

  const stopMicrophoneCapture = useCallback(() => {
    if (micHandleRef.current) {
      micHandleRef.current.stop();
      micHandleRef.current = null;
    }
  }, []);

  const mountNewEngine = useCallback(
    (
      nextEngine: HayatEngine,
      nextFixture: FixtureName,
      options?: { persistAutosave?: boolean }
    ) => {
      isPlayingRef.current = false;
      setIsPlaying(false);
      liveInputModeRef.current = 'off';
      setLiveInputMode('off');
      setLiveMicError(null);
      stopMicrophoneCapture();
      stopSimulationLoop();

      const prevEngine = engineRef.current;
      engineRef.current = nextEngine;
      if (prevEngine) prevEngine.dispose();

      setPhysicsEnabled(true);
      setFixture(nextFixture);
      setRejectedNotice(null);
      setInitError(null);

      if (rendererRef.current) {
        rendererRef.current.clearTextures();
        rendererRef.current.resetView(DEFAULT_HALF_HEIGHT);
        setZoomPercent(100);
      }

      syncFromEngine(true);
      void syncBridgeSnapshot();
      if (options?.persistAutosave) {
        scheduleAutosave();
      }
    },
    [stopMicrophoneCapture, stopSimulationLoop, syncFromEngine, syncBridgeSnapshot, scheduleAutosave]
  );

  const loadFixture = useCallback(
    async (
      nextFixture: Exclude<FixtureName, 'loaded-project'>,
      options?: { clearAutosave?: boolean }
    ) => {
      try {
        if (autosaveTimerRef.current) {
          clearTimeout(autosaveTimerRef.current);
          autosaveTimerRef.current = null;
        }
        if (options?.clearAutosave) {
          await clearLocalAutosave();
          setAutosaveStatus({ kind: 'idle', savedAt: null });
        }
        const nextEngine = await HayatEngine.createFixture(nextFixture);
        setProjectAlert(null);
        setPsdImportReport(null);
        mountNewEngine(nextEngine, nextFixture, { persistAutosave: false });
      } catch (err) {
        setInitError(err instanceof Error ? err.message : String(err));
      }
    },
    [mountNewEngine]
  );

  const loadDocumentJson = useCallback(
    async (rawJson: string): Promise<{ ok: boolean; error?: string }> => {
      const header = validateHayatEnvelopeHeader(rawJson);
      if (!header.ok) {
        setProjectAlert(`Could not open project: ${header.reason}`);
        return { ok: false, error: header.reason };
      }
      try {
        const nextEngine = await HayatEngine.fromDocumentJson(rawJson);
        setProjectAlert(null);
        setPsdImportReport(null);
        mountNewEngine(nextEngine, 'loaded-project', { persistAutosave: true });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setProjectAlert(`Could not open project: ${msg}`);
        return { ok: false, error: msg };
      }
    },
    [mountNewEngine]
  );

  const importPsdBytes = useCallback(
    async (
      bytes: Uint8Array | number[],
      fileName = 'imported.psd',
      density = 6
    ): Promise<{ ok: boolean; report?: PsdImportReport; error?: string }> => {
      try {
        const rawBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        const { engine: nextEngine, report } = await HayatEngine.fromPsdBytes(
          rawBytes,
          fileName,
          density
        );
        setProjectAlert(null);
        setPsdImportReport(report);
        mountNewEngine(nextEngine, 'loaded-project', { persistAutosave: true });
        return { ok: true, report };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setProjectAlert(`Could not import PSD '${fileName}': ${msg}`);
        return { ok: false, error: msg };
      }
    },
    [mountNewEngine]
  );

  const handleImportSamplePsd = useCallback(async () => {
    try {
      const bytes = await HayatEngine.buildSamplePsdBytes();
      return await importPsdBytes(bytes, 'living-coral-emblem.psd', 6);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setProjectAlert(`Could not generate sample PSD: ${msg}`);
      return { ok: false, error: msg };
    }
  }, [importPsdBytes]);

  const executeHumanCommand = useCallback(
    (payload: CommandPayload) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      try {
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: createCommandId('human'),
          project_id: engine.getProjectId(),
          base_revision: engine.getDocumentRevision(),
          actor: { kind: 'human', label: 'Human' },
          payload,
        });
        setRejectedNotice(null);
        // Undo/redo can restore replaced textures so force texture check on undo/redo
        const needsTexRefresh = payload.type === 'undo' || payload.type === 'redo';
        syncFromEngine(needsTexRefresh);
        void syncBridgeSnapshot();
        scheduleAutosave();
      } catch (err) {
        if (err instanceof HayatCommandError) {
          setRejectedNotice({
            id: noticeSeqRef.current++,
            source: 'human',
            rejection: err.rejection,
            timestamp: new Date().toISOString(),
          });
        }
      }
    },
    [syncFromEngine, syncBridgeSnapshot, scheduleAutosave]
  );

  // Execute incoming authorized MCP command via the EXACT SAME Rust/WASM engine path
  const executeRelayedMcpCommand = useCallback(
    async (requestId: string, envelope: CommandEnvelope) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      try {
        const result = engine.applyCommand({
          ...envelope,
          actor: {
            kind: 'mcp_agent',
            label: envelope.actor.label || 'MCP Agent',
          },
        });
        setRejectedNotice(null);
        const needsTexRefresh =
          envelope.payload.type === 'undo' || envelope.payload.type === 'redo';
        syncFromEngine(needsTexRefresh);
        scheduleAutosave();
        await syncBridgeSnapshot({
          requestId,
          outcome: { ok: true, result },
        });
      } catch (err) {
        const rejection =
          err instanceof HayatCommandError
            ? err.rejection
            : {
                code: 'validation_error' as const,
                message: err instanceof Error ? err.message : String(err),
                expectedRevision: null,
                actualRevision: null,
              };
        setRejectedNotice({
          id: noticeSeqRef.current++,
          source: 'mcp_agent',
          rejection,
          timestamp: new Date().toISOString(),
        });
        await syncBridgeSnapshot({
          requestId,
          outcome: { ok: false, rejection },
        });
      }
    },
    [syncFromEngine, syncBridgeSnapshot, scheduleAutosave]
  );

  // Mount Babylon.js WebGL2 renderer once and bootstrap from URL fixture or local autosave
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new BabylonDrawListRenderer(canvas);
    rendererRef.current = renderer;

    const resizeObserver = new ResizeObserver(() => {
      renderer.resize();
    });
    resizeObserver.observe(canvas);

    let cancelled = false;
    const bootstrapWorkspace = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const requestedFixture = params.get('fixture');
        if (requestedFixture && KNOWN_FIXTURE_IDS.has(requestedFixture)) {
          await loadFixture(requestedFixture as Exclude<FixtureName, 'loaded-project'>);
          return;
        }

        const saved = await loadLocalAutosave();
        if (cancelled) return;

        if (saved.status === 'valid') {
          try {
            const recoveredEngine = await HayatEngine.fromDocumentJson(saved.record.hayatJson);
            if (cancelled) {
              recoveredEngine.dispose();
              return;
            }
            mountNewEngine(
              recoveredEngine,
              inferFixtureFromProjectId(recoveredEngine.getProjectId()),
              { persistAutosave: false }
            );
            setAutosaveStatus({ kind: 'recovered', savedAt: saved.record.savedAt });
            return;
          } catch (err) {
            await clearLocalAutosave();
            if (cancelled) return;
            const reason = err instanceof Error ? err.message : String(err);
            await loadFixture(DEFAULT_FIXTURE);
            setProjectAlert(
              `Corrupt local autosave could not be loaded (${reason}). Cleared autosave and restored Coral Puppet.`
            );
            return;
          }
        }

        if (saved.status === 'corrupt') {
          await clearLocalAutosave();
          if (cancelled) return;
          await loadFixture(DEFAULT_FIXTURE);
          setProjectAlert(
            `Corrupt local autosave detected (${saved.reason}). Cleared autosave and restored Coral Puppet.`
          );
          return;
        }

        if (saved.status === 'unavailable') {
          setAutosaveStatus({ kind: 'unavailable', savedAt: null });
        }

        await loadFixture(DEFAULT_FIXTURE);
      } catch (err) {
        if (!cancelled) {
          setInitError(err instanceof Error ? err.message : String(err));
        }
      }
    };

    void bootstrapWorkspace();

    return () => {
      cancelled = true;
      isPlayingRef.current = false;
      liveInputModeRef.current = 'off';
      stopMicrophoneCapture();
      stopSimulationLoop();
      resizeObserver.disconnect();
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
      renderer.dispose();
      rendererRef.current = null;
    };
    // Mount WebGL2 renderer strictly once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Slice 14: Lip-Sync & Live Tracking Input Bridge mode handler
  const handleSetLiveInputMode = useCallback(
    async (nextMode: LiveInputMode) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      setLiveMicError(null);
      stopMicrophoneCapture();

      if (nextMode === 'off') {
        liveInputModeRef.current = 'off';
        setLiveInputMode('off');
        engine.setLiveTrackingEnabled(false);
        syncFromEngine(false);
        wakeSimulationLoop();
        return;
      }

      if (nextMode === 'sim') {
        liveStartTimeRef.current = performance.now();
        liveInputModeRef.current = 'sim';
        setLiveInputMode('sim');
        engine.pushLiveTrackingFrame(synthesizeSpeechTestFrame(0.12));
        syncFromEngine(false);
        wakeSimulationLoop();
        return;
      }

      try {
        const handle = await startMicrophoneAnalyser();
        micHandleRef.current = handle;
        liveStartTimeRef.current = performance.now();
        liveInputModeRef.current = 'mic';
        setLiveInputMode('mic');
        const initial = handle.sample();
        engine.pushLiveTrackingFrame({
          audio_volume: initial.volume,
          audio_vowel_open: initial.vowelOpen,
        });
        syncFromEngine(false);
        wakeSimulationLoop();
      } catch (err) {
        liveInputModeRef.current = 'off';
        setLiveInputMode('off');
        setLiveMicError(
          err instanceof Error ? err.message : 'Microphone permission denied or unavailable.'
        );
      }
    },
    [stopMicrophoneCapture, syncFromEngine, wakeSimulationLoop]
  );

  // Expose read-only & deterministic test inspection hooks
  useEffect(() => {
    window.__HAYAT_STUDIO__ = {
      getDiagnostics: () => rendererRef.current?.getDiagnostics() ?? null,
      getOverlaySlotStats: () => rendererRef.current?.getOverlaySlotStats() ?? null,
      getDrawList: () => engineRef.current?.getDrawList() ?? null,
      getSceneNodes: () => engineRef.current?.getSceneNodes() ?? [],
      getParameters: () => engineRef.current?.getParameters() ?? [],
      getParameters2D: () => engineRef.current?.getParameters2D() ?? [],
      getPhysicsRigs: () => engineRef.current?.getPhysicsRigs() ?? [],
      getWarpDeformers: () => engineRef.current?.getWarpDeformers() ?? [],
      getExpressions: () => engineRef.current?.getExpressions() ?? [],
      getTrackingBindings: () => engineRef.current?.getTrackingBindings() ?? [],
      getTimeline: () => engineRef.current?.getTimeline() ?? null,
      getHistory: () => engineRef.current?.getHistory() ?? null,
      getDocumentRevision: () => engineRef.current?.getDocumentRevision() ?? 0,
      getWasmMeta: () => WASM_ARTIFACT_META,
      getMcpSession: () =>
        mcpSessionRef.current
          ? {
              sessionId: mcpSessionRef.current.sessionId,
              token: mcpSessionRef.current.token,
              bridgeUrl: mcpSessionRef.current.bridgeUrl,
            }
          : null,
      setParameter2DPreview: (paramId: number, x: number, y: number) => {
        const engine = engineRef.current;
        if (!engine || engine.isDisposed()) return null;
        const snap = engine.setParameter2DPreview(paramId, x, y);
        syncFromEngine(false);
        wakeSimulationLoop();
        return snap;
      },
      setLiveInputMode: async (mode: LiveInputMode) => {
        await handleSetLiveInputMode(mode);
      },
      stepSimulation: (dtSeconds: number, advanceTimeline = true) => {
        const engine = engineRef.current;
        if (!engine || engine.isDisposed()) return;
        engine.stepSimulation(dtSeconds, advanceTimeline);
        syncFromEngine(false);
      },
      scrubTimeline: (timeSeconds: number) => {
        const engine = engineRef.current;
        if (!engine || engine.isDisposed()) return null;
        isPlayingRef.current = false;
        setIsPlaying(false);
        const snap = engine.scrubTimeline(timeSeconds);
        syncFromEngine(false);
        return snap;
      },
      setActiveClip: (clipId: number, crossfadeSec = 0) => {
        const engine = engineRef.current;
        if (!engine || engine.isDisposed()) return null;
        const snap = engine.setActiveClip(clipId, crossfadeSec);
        syncFromEngine(false);
        wakeSimulationLoop();
        return snap;
      },
      setPlaying: (playing: boolean) => {
        isPlayingRef.current = playing;
        setIsPlaying(playing);
        if (playing) {
          wakeSimulationLoop();
        } else {
          syncFromEngine(false);
          wakeSimulationLoop();
        }
      },
      sculptVertex: (
        nodeId: number,
        vertexIndex: number,
        worldX: number,
        worldY: number,
        paramId: number | null = null,
        brushRadius = 0
      ) => {
        executeHumanCommand({
          type: 'sculpt_mesh_vertices',
          node_id: nodeId,
          param_id: paramId,
          edits: [{ vertex_index: vertexIndex, world_position: [worldX, worldY] }],
          brush_radius: brushRadius,
        });
      },
      warpHandle: (
        deformerId: number,
        handleIndex: number,
        worldX: number,
        worldY: number,
        bindingTarget?: WarpBindingTarget | null,
        brushRadius = 0
      ) => {
        executeHumanCommand({
          type: 'set_warp_deformer_handles',
          deformer_id: deformerId,
          edits: [{ handle_index: handleIndex, world_position: [worldX, worldY] }],
          binding_target: bindingTarget ?? null,
          brush_radius: brushRadius,
        });
      },
      setFixture: (name) => loadFixture(name, { clearAutosave: true }),
      setBackdrop: (backdrop: ViewportBackdrop) => {
        rendererRef.current?.setBackdrop(backdrop);
      },
      serializeDocumentJson: () => engineRef.current?.serializeDocumentJson() ?? null,
      exportRuntimeBundleJson: () => engineRef.current?.exportRuntimeBundleJson() ?? null,
      getRuntimeExportStats: () => engineRef.current?.getRuntimeExportStats() ?? null,
      loadDocumentJson,
      importPsdBytes,
      importSamplePsd: handleImportSamplePsd,
      getLastImportReport: () => engineRef.current?.getLastImportReport() ?? null,
      autoMeshNode: (nodeId: number, density = 6) => {
        executeHumanCommand({ type: 'auto_mesh_node', node_id: nodeId, density });
      },
      clearLocalAutosave,
      flushAutosave: flushAutosaveNow,
      worldToCanvasPixel: (x: number, y: number) =>
        rendererRef.current?.worldToCanvasPixel(x, y) ?? null,
      readPresentationPixel: (x: number, y: number) =>
        rendererRef.current?.readPresentationPixel(x, y) ?? null,
      readLinearTargetPixel: (x: number, y: number) =>
        rendererRef.current?.readLinearTargetPixel(x, y) ?? null,
    };
    return () => {
      delete window.__HAYAT_STUDIO__;
    };
  }, [
    loadFixture,
    loadDocumentJson,
    importPsdBytes,
    handleImportSamplePsd,
    executeHumanCommand,
    flushAutosaveNow,
    syncFromEngine,
    wakeSimulationLoop,
    handleSetLiveInputMode,
  ]);

  // Global DCC keyboard shortcuts (Undo, Redo, Tools, Fit, Space-Pan)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        ((target.tagName === 'INPUT' &&
          !['range', 'checkbox', 'radio', 'button'].includes(
            (target as HTMLInputElement).type.toLowerCase()
          )) ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (!isEditable) {
          e.preventDefault();
          if (e.shiftKey) {
            executeHumanCommand({ type: 'redo' });
          } else {
            executeHumanCommand({ type: 'undo' });
          }
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (!isEditable) {
          e.preventDefault();
          executeHumanCommand({ type: 'redo' });
        }
        return;
      }

      if (isEditable) return;

      if (e.code === 'Space') {
        spacePressedRef.current = true;
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'v') handleSelectTool('select');
      else if (key === 'p') handleSelectTool('deform');
      else if (key === 's') handleSelectTool('sculpt');
      else if (key === 'w') handleSelectTool('warp');
      else if (key === 'h') handleSelectTool('pan');
      else if (key === 'm') setShowWireframe((v) => !v);
      else if (key === 'k') setShowVertices((v) => !v);
      else if (e.key === '[') {
        setSoftBrushRadius((r) => Math.max(0, Math.round((r - 0.05) * 100) / 100));
      } else if (e.key === ']') {
        setSoftBrushRadius((r) => Math.min(1.8, Math.round((r + 0.05) * 100) / 100));
      } else if (key === 'f') {
        rendererRef.current?.resetView(DEFAULT_HALF_HEIGHT);
        setZoomPercent(100);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spacePressedRef.current = false;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [executeHumanCommand, handleSelectTool]);

  // Parameter preview handlers (transient, never increment revision)
  const handlePreviewChange = useCallback(
    (paramId: number, value: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      engine.setParameterPreview(paramId, value);
      syncFromEngine(false);
      wakeSimulationLoop();
    },
    [syncFromEngine, wakeSimulationLoop]
  );

  const handleDiscardPreview = useCallback(
    (paramId: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      engine.discardParameterPreview(paramId);
      syncFromEngine(false);
      wakeSimulationLoop();
    },
    [syncFromEngine, wakeSimulationLoop]
  );

  // Canonical persisted edits via Rust shared command engine
  const handleCommitDefault = useCallback(
    (paramId: number) => {
      executeHumanCommand({ type: 'commit_parameter_default', param_id: paramId });
    },
    [executeHumanCommand]
  );

  const handleCommitKeyform = useCallback(
    (paramId: number) => {
      executeHumanCommand({ type: 'commit_parameter_keyform', param_id: paramId });
    },
    [executeHumanCommand]
  );

  // 2D Bilinear Parameter preview & commit handlers
  const handlePreview2DChange = useCallback(
    (paramId: number, x: number, y: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      engine.setParameter2DPreview(paramId, x, y);
      syncFromEngine(false);
      wakeSimulationLoop();
    },
    [syncFromEngine, wakeSimulationLoop]
  );

  const handleDiscard2DPreview = useCallback(
    (paramId: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      engine.discardParameter2DPreview(paramId);
      syncFromEngine(false);
      wakeSimulationLoop();
    },
    [syncFromEngine, wakeSimulationLoop]
  );

  const handleCommit2DDefault = useCallback(
    (paramId: number) => {
      executeHumanCommand({ type: 'commit_parameter_2d_default', param_id: paramId });
    },
    [executeHumanCommand]
  );

  // Slice 13: Expressions & Blend Shapes handlers
  const collectCurrentPoseExpressionEntries = useCallback((): {
    param1DEntries: ExpressionParam1DEntry[];
    param2DEntries: ExpressionParam2DEntry[];
  } => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) {
      return { param1DEntries: [], param2DEntries: [] };
    }
    const round3 = (n: number) => Math.round(n * 1000) / 1000;
    const params1D = engine.getParameters();
    const params2D = engine.getParameters2D();

    const param1DEntries: ExpressionParam1DEntry[] = [];
    for (const p of params1D) {
      const delta = round3(p.effectiveValue - p.defaultValue);
      if (Math.abs(delta) > 0.005) {
        param1DEntries.push({
          param_id: p.paramId,
          value: delta,
          blend_mode: 'add',
        });
      }
    }

    const param2DEntries: ExpressionParam2DEntry[] = [];
    for (const p2d of params2D) {
      const dx = round3(p2d.effectiveX - p2d.defaultX);
      const dy = round3(p2d.effectiveY - p2d.defaultY);
      if (Math.hypot(dx, dy) > 0.005) {
        param2DEntries.push({
          param_id: p2d.paramId,
          x: dx,
          y: dy,
          blend_mode: 'add',
        });
      }
    }

    // If captured at neutral rest pose, attach a zero-delta anchor entry on the primary parameter
    if (param1DEntries.length === 0 && param2DEntries.length === 0) {
      if (params2D.length > 0) {
        param2DEntries.push({
          param_id: params2D[0].paramId,
          x: 0,
          y: 0,
          blend_mode: 'add',
        });
      } else if (params1D.length > 0) {
        param1DEntries.push({
          param_id: params1D[0].paramId,
          value: 0,
          blend_mode: 'add',
        });
      }
    }

    return { param1DEntries, param2DEntries };
  }, []);

  const handleTriggerExpression = useCallback(
    (expressionId: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      const current = engine.getExpressions().find((e) => e.expressionId === expressionId);
      if (current && current.targetWeight > 0.5) {
        engine.setExpressionWeight(expressionId, 0, false);
      } else {
        engine.triggerExpression(expressionId, true, false);
      }
      syncFromEngine(false);
      wakeSimulationLoop();
    },
    [syncFromEngine, wakeSimulationLoop]
  );

  const handleSetExpressionWeight = useCallback(
    (expressionId: number, weight: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      engine.setExpressionWeight(expressionId, weight, true);
      syncFromEngine(false);
      wakeSimulationLoop();
    },
    [syncFromEngine, wakeSimulationLoop]
  );

  const handleClearExpressions = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return;
    engine.clearExpressions(false);
    syncFromEngine(false);
    wakeSimulationLoop();
  }, [syncFromEngine, wakeSimulationLoop]);

  const handleCaptureExpression = useCallback(
    (name: string, fadeSec: number) => {
      const { param1DEntries, param2DEntries } = collectCurrentPoseExpressionEntries();
      executeHumanCommand({
        type: 'create_expression',
        name,
        fade_in_sec: fadeSec,
        fade_out_sec: fadeSec,
        param_1d_entries: param1DEntries,
        param_2d_entries: param2DEntries,
        node_opacity_entries: [],
      });
    },
    [collectCurrentPoseExpressionEntries, executeHumanCommand]
  );

  const handleUpdateExpressionFromPose = useCallback(
    (expression: ExpressionSnapshot) => {
      const { param1DEntries, param2DEntries } = collectCurrentPoseExpressionEntries();
      executeHumanCommand({
        type: 'update_expression',
        expression_id: expression.expressionId,
        name: expression.name,
        fade_in_sec: expression.fadeInSec,
        fade_out_sec: expression.fadeOutSec,
        param_1d_entries: param1DEntries,
        param_2d_entries: param2DEntries,
        node_opacity_entries: expression.nodeOpacityEntries,
      });
    },
    [collectCurrentPoseExpressionEntries, executeHumanCommand]
  );

  const handleDeleteExpression = useCallback(
    (expressionId: number) => {
      executeHumanCommand({
        type: 'delete_expression',
        expression_id: expressionId,
      });
    },
    [executeHumanCommand]
  );

  // Slice 14: Canonical Live Tracking Binding command handlers
  const handleToggleTrackingBinding = useCallback(
    (binding: TrackingBindingSnapshot) => {
      executeHumanCommand({
        type: 'upsert_tracking_binding',
        binding_id: binding.bindingId,
        name: binding.name,
        enabled: !binding.enabled,
        channel: binding.channel,
        target: binding.target,
        input_min: binding.inputMin,
        input_max: binding.inputMax,
        output_min: binding.outputMin,
        output_max: binding.outputMax,
        attack_sec: binding.attackSec,
        release_sec: binding.releaseSec,
        curve: binding.curve,
        blend_mode: binding.blendMode,
      });
    },
    [executeHumanCommand]
  );

  const handleCreateTrackingBinding = useCallback(
    (input: {
      name: string;
      channel: TrackingChannel;
      target: TrackingTarget;
      outputMax: number;
    }) => {
      const isSigned = input.channel === 'head_yaw' || input.channel === 'head_pitch';
      executeHumanCommand({
        type: 'upsert_tracking_binding',
        name: input.name,
        enabled: true,
        channel: input.channel,
        target: input.target,
        input_min: isSigned ? -1.0 : 0.04,
        input_max: isSigned ? 1.0 : 0.7,
        output_min: isSigned ? -input.outputMax : 0.0,
        output_max: input.outputMax,
        attack_sec: 0.035,
        release_sec: 0.12,
        curve: 1.0,
        blend_mode: 'add',
      });
    },
    [executeHumanCommand]
  );

  const handleDeleteTrackingBinding = useCallback(
    (bindingId: number) => {
      executeHumanCommand({
        type: 'delete_tracking_binding',
        binding_id: bindingId,
      });
    },
    [executeHumanCommand]
  );

  // Animation Timeline & Spring Physics handlers
  const handleTogglePlay = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return;
    const nextPlaying = !isPlayingRef.current;
    isPlayingRef.current = nextPlaying;
    setIsPlaying(nextPlaying);
    if (nextPlaying) {
      wakeSimulationLoop();
    } else {
      syncFromEngine(false);
      wakeSimulationLoop();
    }
  }, [syncFromEngine, wakeSimulationLoop]);

  const handleStopTimeline = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return;
    isPlayingRef.current = false;
    setIsPlaying(false);
    stopSimulationLoop();
    engine.clearTimelinePlayback();
    engine.resetPhysics();
    syncFromEngine(false);
  }, [stopSimulationLoop, syncFromEngine]);

  const handleScrubTimeline = useCallback(
    (timeSeconds: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      isPlayingRef.current = false;
      setIsPlaying(false);
      engine.scrubTimeline(timeSeconds);
      syncFromEngine(false);
      wakeSimulationLoop();
    },
    [syncFromEngine, wakeSimulationLoop]
  );

  const handleAddTimelineKeyframe = useCallback(
    (trackId: string) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      const tl = engine.getTimeline();
      if (!tl) return;
      const track = tl.tracks.find((t) => t.id === trackId);
      if (!track) return;
      const roundedTime = Math.round(tl.currentTime * 1000) / 1000;
      executeHumanCommand({
        type: 'upsert_timeline_keyframe',
        clip_id: tl.clipId,
        track_id: track.id,
        time: roundedTime,
        value: track.currentValue,
        easing: 'ease_in_out',
      });
    },
    [executeHumanCommand]
  );

  const handleDeleteTimelineKeyframe = useCallback(
    (trackId: string, timeSeconds: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      const tl = engine.getTimeline();
      if (!tl) return;
      executeHumanCommand({
        type: 'delete_timeline_keyframe',
        clip_id: tl.clipId,
        track_id: trackId,
        time: timeSeconds,
      });
    },
    [executeHumanCommand]
  );

  const handleSelectClip = useCallback(
    (clipId: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      engine.setActiveClip(clipId, isPlayingRef.current ? 0.25 : 0);
      syncFromEngine(false);
      wakeSimulationLoop();
    },
    [syncFromEngine, wakeSimulationLoop]
  );

  const handleUpsertTimelineKeyframe = useCallback(
    (args: {
      trackId: string;
      time: number;
      value: number;
      easing: TimelineEasing;
      outHandle?: [number, number];
      inHandle?: [number, number];
    }) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      const tl = engine.getTimeline();
      if (!tl) return;
      executeHumanCommand({
        type: 'upsert_timeline_keyframe',
        clip_id: tl.clipId,
        track_id: args.trackId,
        time: Math.round(args.time * 1000) / 1000,
        value: args.value,
        easing: args.easing,
        out_handle: args.outHandle,
        in_handle: args.inHandle,
      });
    },
    [executeHumanCommand]
  );

  const handleCreateAnimationClip = useCallback(
    (args: { name: string; duration: number; fps: number; looping: boolean }) => {
      executeHumanCommand({
        type: 'create_animation_clip',
        name: args.name,
        duration: args.duration,
        fps: args.fps,
        looping: args.looping,
      });
    },
    [executeHumanCommand]
  );

  const handleUpdateAnimationClip = useCallback(
    (args: { clipId: number; name: string; duration: number; fps: number; looping: boolean }) => {
      executeHumanCommand({
        type: 'update_animation_clip',
        clip_id: args.clipId,
        name: args.name,
        duration: args.duration,
        fps: args.fps,
        looping: args.looping,
      });
    },
    [executeHumanCommand]
  );

  const handleDeleteAnimationClip = useCallback(
    (clipId: number) => {
      executeHumanCommand({
        type: 'delete_animation_clip',
        clip_id: clipId,
      });
    },
    [executeHumanCommand]
  );

  const handleTogglePhysicsEnabled = useCallback(
    (enabled: boolean) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      setPhysicsEnabled(enabled);
      engine.setPhysicsEnabled(enabled);
      syncFromEngine(false);
      if (enabled) {
        wakeSimulationLoop();
      }
    },
    [syncFromEngine, wakeSimulationLoop]
  );

  const handleResetPhysics = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return;
    engine.resetPhysics();
    syncFromEngine(false);
  }, [syncFromEngine]);

  const handleUpdatePhysicsRig = useCallback(
    (config: {
      rigId: number;
      enabled: boolean;
      stiffness: number;
      damping: number;
      inputGain: number;
      velocityGain: number;
    }) => {
      executeHumanCommand({
        type: 'set_physics_rig_config',
        rig_id: config.rigId,
        enabled: config.enabled,
        stiffness: config.stiffness,
        damping: config.damping,
        input_gain: config.inputGain,
        velocity_gain: config.velocityGain,
      });
      wakeSimulationLoop();
    },
    [executeHumanCommand, wakeSimulationLoop]
  );

  const handlePreviewPhysicsRig = useCallback(
    (config: {
      rigId: number;
      enabled: boolean;
      stiffness: number;
      damping: number;
      inputGain: number;
      velocityGain: number;
    }) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      engine.setPhysicsRigPreview(config);
      syncFromEngine(false);
      wakeSimulationLoop();
    },
    [syncFromEngine, wakeSimulationLoop]
  );

  const handleClearPhysicsRigPreview = useCallback(
    (rigId: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      engine.clearPhysicsRigPreview(rigId);
      syncFromEngine(false);
    },
    [syncFromEngine]
  );

  const handleApplyNodeTransform = useCallback(
    (nodeId: number, transform: Transform2DInput) => {
      executeHumanCommand({
        type: 'set_node_transform',
        node_id: nodeId,
        transform,
      });
    },
    [executeHumanCommand]
  );

  const handleSetNodeOpacity = useCallback(
    (nodeId: number, opacity: number) => {
      executeHumanCommand({
        type: 'set_node_opacity',
        node_id: nodeId,
        opacity,
      });
    },
    [executeHumanCommand]
  );

  const handlePreviewNodeOpacity = useCallback(
    (nodeId: number, opacity: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      engine.setNodeOpacityPreview(nodeId, opacity);
      syncFromEngine(false);
    },
    [syncFromEngine]
  );

  const handleClearNodeOpacityPreview = useCallback(
    (nodeId: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      engine.clearNodeOpacityPreview(nodeId);
      syncFromEngine(false);
    },
    [syncFromEngine]
  );

  const handleSetNodeDrawOrder = useCallback(
    (nodeId: number, drawOrder: number) => {
      executeHumanCommand({
        type: 'set_node_draw_order',
        node_id: nodeId,
        draw_order: drawOrder,
      });
    },
    [executeHumanCommand]
  );

  const handleReparentNode = useCallback(
    (nodeId: number, parentId: number | null) => {
      executeHumanCommand({
        type: 'reparent_node',
        node_id: nodeId,
        parent_id: parentId,
      });
    },
    [executeHumanCommand]
  );

  const handleToggleNodeVisibility = useCallback(
    (nodeId: number, nextVisible: boolean) => {
      executeHumanCommand({
        type: 'set_node_visibility',
        node_id: nodeId,
        visible: nextVisible,
      });
    },
    [executeHumanCommand]
  );

  const handleSetNodeBlendMode = useCallback(
    (nodeId: number, blendMode: BlendMode) => {
      executeHumanCommand({
        type: 'set_node_blend_mode',
        node_id: nodeId,
        blend_mode: blendMode,
      });
    },
    [executeHumanCommand]
  );

  const handleSetNodeMasking = useCallback(
    (nodeId: number, maskMode: MaskMode, maskSourceIds: number[], maskThreshold: number) => {
      executeHumanCommand({
        type: 'set_node_masking',
        node_id: nodeId,
        mask_mode: maskMode,
        mask_source_ids: maskSourceIds,
        mask_threshold: maskThreshold,
      });
    },
    [executeHumanCommand]
  );

  const handleAutoMeshNode = useCallback(
    (nodeId: number, density: number) => {
      executeHumanCommand({
        type: 'auto_mesh_node',
        node_id: nodeId,
        density,
      });
    },
    [executeHumanCommand]
  );

  // Warp Deformer Cage command handlers (Slice 10)
  const handleEditWarpCage = useCallback(
    (deformerId: number) => {
      setSelectedWarpId(deformerId);
      handleSelectTool('warp');
    },
    [handleSelectTool]
  );

  const handleCreateWarpDeformer = useCallback(
    (
      name: string,
      parentNodeId: number | null,
      targetNodeIds: number[],
      cols: number,
      rows: number
    ) => {
      const engine = engineRef.current;
      const prevIds = new Set((engine?.getWarpDeformers() ?? []).map((w) => w.deformerId));
      executeHumanCommand({
        type: 'create_warp_deformer',
        name,
        parent_node_id: parentNodeId,
        target_node_ids: targetNodeIds,
        cols,
        rows,
      });
      const updated = engineRef.current?.getWarpDeformers() ?? [];
      const created = updated.find((w) => !prevIds.has(w.deformerId));
      if (created) {
        setSelectedWarpId(created.deformerId);
        handleSelectTool('warp');
      }
    },
    [executeHumanCommand, handleSelectTool]
  );

  const handleUpdateWarpDeformerConfig = useCallback(
    (config: {
      deformerId: number;
      name?: string;
      enabled?: boolean;
      targetNodeIds?: number[];
    }) => {
      const current = engineRef.current
        ?.getWarpDeformers()
        .find((w) => w.deformerId === config.deformerId);
      if (!current) return;
      executeHumanCommand({
        type: 'set_warp_deformer_config',
        deformer_id: config.deformerId,
        enabled: config.enabled ?? current.enabled,
        target_node_ids: config.targetNodeIds ?? current.targetNodeIds,
      });
    },
    [executeHumanCommand]
  );

  const handleResetWarpDeformer = useCallback(
    (deformerId: number, bindingTarget?: WarpBindingTarget | null) => {
      executeHumanCommand({
        type: 'reset_warp_deformer',
        deformer_id: deformerId,
        binding_target: bindingTarget ?? null,
      });
    },
    [executeHumanCommand]
  );

  const handleBindWarpParameter = useCallback(
    (deformerId: number, target: WarpBindingTarget) => {
      executeHumanCommand({
        type: 'bind_warp_deformer_parameter',
        deformer_id: deformerId,
        target,
      });
      setActiveWarpBindingTarget(target);
    },
    [executeHumanCommand]
  );

  const handleUnbindWarpParameter = useCallback(
    (deformerId: number, target: WarpBindingTarget) => {
      executeHumanCommand({
        type: 'unbind_warp_deformer_parameter',
        deformer_id: deformerId,
        target,
      });
      setActiveWarpBindingTarget((prev) =>
        prev && prev.kind === target.kind && prev.param_id === target.param_id ? null : prev
      );
    },
    [executeHumanCommand]
  );

  const handleSynthesizeWarp2DCorners = useCallback(
    (deformerId: number, paramId: number) => {
      executeHumanCommand({
        type: 'synthesize_warp_2d_corners',
        deformer_id: deformerId,
        param_id: paramId,
      });
    },
    [executeHumanCommand]
  );

  const handleMirrorWarpKeyform = useCallback(
    (deformerId: number, bindingTarget: WarpBindingTarget | null, axis: WarpMirrorAxis) => {
      executeHumanCommand({
        type: 'mirror_warp_keyform',
        deformer_id: deformerId,
        binding_target: bindingTarget,
        axis,
      });
    },
    [executeHumanCommand]
  );

  const handleDeleteWarpDeformer = useCallback(
    (deformerId: number) => {
      executeHumanCommand({
        type: 'delete_warp_deformer',
        deformer_id: deformerId,
      });
    },
    [executeHumanCommand]
  );

  const handleImportPngLayer = useCallback(
    async (file: File) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      try {
        const decoded = await decodeImageFileToStraightRgba(file);
        const existing = engine.getSceneNodes();
        const maxDrawOrder = existing.reduce((acc, n) => Math.max(acc, n.drawOrder), 0);
        const baseName = file.name.replace(/\.[^.]+$/, '').trim() || 'Imported Part';
        engine.importPartLayerCommand({
          commandId: createCommandId('human-import'),
          baseRevision: engine.getDocumentRevision(),
          actorLabel: 'Human',
          name: baseName,
          parentId: null,
          drawOrder: maxDrawOrder + 10,
          width: decoded.width,
          height: decoded.height,
          position: [0, 0],
          targetWidth: 0.9,
          opacity: 1.0,
          visible: true,
          autoMeshDensity: 6,
          straightSrgbRgba: decoded.straightSrgbRgba,
        });
        const updatedNodes = engine.getSceneNodes();
        const newestNode = updatedNodes[updatedNodes.length - 1];
        setProjectAlert(null);
        setRejectedNotice(null);
        syncFromEngine(true);
        if (newestNode) {
          setSelectedNodeId(newestNode.nodeId);
        }
        void syncBridgeSnapshot();
        scheduleAutosave();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setProjectAlert(`Could not import PNG '${file.name}': ${msg}`);
      }
    },
    [syncFromEngine, syncBridgeSnapshot, scheduleAutosave]
  );

  const handleImportArtFile = useCallback(
    async (file: File) => {
      if (file.name.toLowerCase().endsWith('.psd')) {
        try {
          const buf = await file.arrayBuffer();
          await importPsdBytes(new Uint8Array(buf), file.name, 6);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setProjectAlert(`Could not read PSD '${file.name}': ${msg}`);
        }
        return;
      }
      await handleImportPngLayer(file);
    },
    [importPsdBytes, handleImportPngLayer]
  );

  const handleReplaceNodeTexture = useCallback(
    async (textureId: number, file: File) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      try {
        const decoded = await decodeImageFileToStraightRgba(file);
        engine.replaceTextureCommand({
          commandId: createCommandId('human'),
          baseRevision: engine.getDocumentRevision(),
          actorLabel: 'Human',
          textureId,
          width: decoded.width,
          height: decoded.height,
          straightSrgbRgba: decoded.straightSrgbRgba,
        });
        setProjectAlert(null);
        setRejectedNotice(null);
        syncFromEngine(true);
        void syncBridgeSnapshot();
        scheduleAutosave();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setProjectAlert(`Could not replace texture: ${msg}`);
      }
    },
    [syncFromEngine, syncBridgeSnapshot, scheduleAutosave]
  );

  const handleSaveProject = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return;
    try {
      const json = engine.serializeDocumentJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = buildProjectExportFilename(engine.getProjectId());
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setProjectAlert(null);
    } catch (err) {
      setProjectAlert(
        `Could not export .hayat project: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }, []);

  const handleOpenProjectFile = useCallback(
    async (file: File) => {
      try {
        const rawText = await file.text();
        await loadDocumentJson(rawText);
      } catch (err) {
        setProjectAlert(
          `Could not read file '${file.name}': ${err instanceof Error ? err.message : String(err)}`
        );
      }
    },
    [loadDocumentJson]
  );

  // Slice 08: Halo-free linear FBO PNG capture, non-destructive sprite sheet & WebM export, and runtime bundle
  const handleCaptureCurrentPng = useCallback((): CapturedTransparentFrame | null => {
    const renderer = rendererRef.current;
    if (!renderer) return null;
    return renderer.captureLinearRgbaFrame();
  }, []);

  const handleExportRuntimeBundleJson = useCallback((): string | null => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed()) return null;
    return engine.exportRuntimeBundleJson();
  }, []);

  const handleExportSpriteFrames = useCallback(
    async (
      fps: number,
      onProgress: (done: number, total: number) => void
    ): Promise<CapturedTransparentFrame[]> => {
      const liveEngine = engineRef.current;
      const renderer = rendererRef.current;
      if (!liveEngine || liveEngine.isDisposed() || !renderer) {
        throw new Error('Viewport engine is not initialized yet.');
      }

      const wasPlaying = isPlayingRef.current;
      isPlayingRef.current = false;
      stopSimulationLoop();

      const bundleJson = liveEngine.exportRuntimeBundleJson();
      const tempEngine = await HayatEngine.fromRuntimeBundleJson(bundleJson);

      try {
        const tempTimeline = tempEngine.getTimeline();
        const durationSec = tempTimeline ? tempTimeline.duration : 1.0;
        const schedule = computeExportFrameSchedule({
          durationSec,
          fps,
          maxFrames: 48,
        });

        tempEngine.setPhysicsEnabled(true);
        tempEngine.resetPhysics();
        if (tempTimeline) {
          tempEngine.scrubTimeline(0);
        }

        const frames: CapturedTransparentFrame[] = [];
        for (let i = 0; i < schedule.length; i++) {
          const step = schedule[i];
          if (step.dtSec > 0) {
            tempEngine.stepSimulation(step.dtSec, Boolean(tempTimeline));
          }
          renderer.applyDrawList(tempEngine.getDrawList());
          frames.push(renderer.captureLinearRgbaFrame());
          onProgress(i + 1, schedule.length);
          if (i % 4 === 3) {
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
        }
        return frames;
      } finally {
        tempEngine.dispose();
        if (!liveEngine.isDisposed()) {
          renderer.applyDrawList(liveEngine.getDrawList());
        }
        if (wasPlaying) {
          isPlayingRef.current = true;
          wakeSimulationLoop();
        }
      }
    },
    [stopSimulationLoop, wakeSimulationLoop]
  );

  const handleRecordWebmClip = useCallback(
    async (durationSec: number, onProgress: (fraction: number) => void): Promise<Blob> => {
      const canvas = canvasRef.current;
      const liveEngine = engineRef.current;
      const renderer = rendererRef.current;
      if (!canvas || !liveEngine || liveEngine.isDisposed() || !renderer) {
        throw new Error('Viewport engine is not initialized yet.');
      }
      if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
        throw new Error('WebM MediaRecorder capture is not supported in this browser.');
      }

      const wasPlaying = isPlayingRef.current;
      isPlayingRef.current = false;
      stopSimulationLoop();

      const bundleJson = liveEngine.exportRuntimeBundleJson();
      const tempEngine = await HayatEngine.fromRuntimeBundleJson(bundleJson);

      // Hide wireframe/vertex/warp-cage overlays while recording clean animation clip
      renderer.setWarpCageOverlay(null);
      renderer.setOverlayOptions({
        showWireframe: false,
        showVertices: false,
        selectedNodeId: null,
        activeVertexIndex: null,
        activeVertexColorHex: theme === 'dark' ? '#FF6B78' : '#E11D48',
        opacity: 0.85,
        wireframeColorHex: theme === 'dark' ? '#38D9D2' : '#0B7F77',
        vertexColorHex: theme === 'dark' ? '#FFD166' : '#D97706',
      });

      const mimeCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      const mimeType =
        mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? 'video/webm';

      try {
        const tempTimeline = tempEngine.getTimeline();
        tempEngine.setPhysicsEnabled(true);
        tempEngine.resetPhysics();
        if (tempTimeline) {
          tempEngine.scrubTimeline(0);
        }
        renderer.applyDrawList(tempEngine.getDrawList());

        const stream = canvas.captureStream(30);
        const recorder = new MediaRecorder(stream, { mimeType });
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };

        const stoppedPromise = new Promise<Blob>((resolve, reject) => {
          recorder.onstop = () => {
            resolve(new Blob(chunks, { type: mimeType }));
          };
          recorder.onerror = () => {
            reject(new Error('MediaRecorder encountered an encoding error.'));
          };
        });

        recorder.start(100);
        const startTime = performance.now();
        let lastTime = startTime;
        const targetMs = Math.max(400, durationSec * 1000);

        await new Promise<void>((resolve) => {
          const stepFrame = (now: number) => {
            const elapsedMs = now - startTime;
            const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
            lastTime = now;
            tempEngine.stepSimulation(dt, Boolean(tempTimeline));
            renderer.applyDrawList(tempEngine.getDrawList());
            onProgress(Math.min(1, elapsedMs / targetMs));
            if (elapsedMs >= targetMs) {
              resolve();
              return;
            }
            requestAnimationFrame(stepFrame);
          };
          requestAnimationFrame(stepFrame);
        });

        recorder.stop();
        stream.getTracks().forEach((t) => t.stop());
        return await stoppedPromise;
      } finally {
        tempEngine.dispose();
        renderer.setOverlayOptions({
          showWireframe,
          showVertices,
          selectedNodeId: selectedNode?.nodeId ?? null,
          activeVertexIndex: activeTool === 'sculpt' ? hoveredVertexIndex : null,
          activeVertexColorHex: theme === 'dark' ? '#FF6B78' : '#E11D48',
          opacity: 0.85,
          wireframeColorHex: theme === 'dark' ? '#38D9D2' : '#0B7F77',
          vertexColorHex: theme === 'dark' ? '#FFD166' : '#D97706',
        });
        if (activeTool === 'warp' && selectedWarpDeformer) {
          renderer.setWarpCageOverlay({
            cols: selectedWarpDeformer.cols,
            rows: selectedWarpDeformer.rows,
            pointsWorld: selectedWarpDeformer.evaluatedPointsWorld,
            activeHandleIndex: hoveredWarpHandleIndex,
            lineColorHex: theme === 'dark' ? '#9B72F2' : '#7C3AED',
            handleColorHex: theme === 'dark' ? '#C4A5FF' : '#6D28D9',
            activeHandleColorHex: theme === 'dark' ? '#FF6B78' : '#E11D48',
            opacity: selectedWarpDeformer.enabled ? 0.94 : 0.45,
          });
        }
        if (!liveEngine.isDisposed()) {
          renderer.applyDrawList(liveEngine.getDrawList());
        }
        if (wasPlaying) {
          isPlayingRef.current = true;
          wakeSimulationLoop();
        }
      }
    },
    [
      stopSimulationLoop,
      wakeSimulationLoop,
      showWireframe,
      showVertices,
      selectedNode?.nodeId,
      selectedWarpDeformer,
      activeTool,
      hoveredVertexIndex,
      hoveredWarpHandleIndex,
      theme,
    ]
  );

  // Local MCP Bridge Session Start & Disconnect
  const handleStartMcpSession = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine || engine.isDisposed() || mcpBusy) return;
    setMcpBusy(true);
    try {
      const res = await fetch('/api/mcp-bridge/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ snapshot: engine.inspectScene() }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        sessionId: string;
        token: string;
        studioSecret: string;
        bridgeUrl: string;
        createdAt: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error('Failed to start local MCP bridge session');
      }

      const nextSession: McpSessionClientState = {
        sessionId: data.sessionId,
        token: data.token,
        studioSecret: data.studioSecret,
        bridgeUrl: data.bridgeUrl,
        createdAt: data.createdAt,
        streamStatus: 'connecting',
      };
      mcpSessionRef.current = nextSession;
      setMcpSession(nextSession);
      setRightTab('history');

      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }

      const sseUrl = `/api/mcp-bridge/events?sessionId=${encodeURIComponent(
        data.sessionId
      )}&studioSecret=${encodeURIComponent(data.studioSecret)}`;
      const es = new EventSource(sseUrl);
      eventSourceRef.current = es;

      es.addEventListener('connected', () => {
        setMcpSession((prev) => (prev ? { ...prev, streamStatus: 'connected' } : null));
      });

      es.addEventListener('command', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as {
            requestId: string;
            envelope: CommandEnvelope;
          };
          void executeRelayedMcpCommand(payload.requestId, payload.envelope);
        } catch {
          // ignore malformed SSE packet
        }
      });

      es.addEventListener('disconnected', () => {
        es.close();
        eventSourceRef.current = null;
        mcpSessionRef.current = null;
        setMcpSession(null);
      });
    } catch (err) {
      setRejectedNotice({
        id: noticeSeqRef.current++,
        source: 'mcp_agent',
        rejection: {
          code: 'validation_error',
          message: err instanceof Error ? err.message : 'Unable to start MCP session',
          expectedRevision: null,
          actualRevision: null,
        },
        timestamp: new Date().toISOString(),
      });
    } finally {
      setMcpBusy(false);
    }
  }, [mcpBusy, executeRelayedMcpCommand]);

  const handleDisconnectMcpSession = useCallback(async () => {
    const session = mcpSessionRef.current;
    if (!session || mcpBusy) return;
    setMcpBusy(true);
    try {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      await fetch(
        `/api/mcp-bridge/session?sessionId=${encodeURIComponent(session.sessionId)}`,
        {
          method: 'DELETE',
          headers: { 'x-studio-secret': session.studioSecret },
        }
      );
    } finally {
      mcpSessionRef.current = null;
      setMcpSession(null);
      setMcpBusy(false);
    }
  }, [mcpBusy]);

  // Viewport Pan & Wheel Zoom
  const handleResetView = useCallback(() => {
    rendererRef.current?.resetView(DEFAULT_HALF_HEIGHT);
    setZoomPercent(100);
  }, []);

  const handleCanvasWheel = useCallback((e: React.WheelEvent<HTMLCanvasElement>) => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const factor = e.deltaY > 0 ? 1.12 : 0.89;
    const nextHalfHeight = Math.max(0.35, Math.min(8.0, renderer.getViewHalfHeight() * factor));
    renderer.setViewHalfHeight(nextHalfHeight);
    setZoomPercent(Math.round((DEFAULT_HALF_HEIGHT / nextHalfHeight) * 100));
  }, []);

  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (activeTool === 'pan' || e.button === 1 || spacePressedRef.current) {
        panDragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }

      if (activeTool === 'sculpt' && e.button === 0 && selectedNode) {
        const renderer = rendererRef.current;
        const engine = engineRef.current;
        if (!renderer || !engine || engine.isDisposed()) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const world = renderer.canvasOffsetToWorld(e.clientX - rect.left, e.clientY - rect.top);
        if (!world) return;
        const pickRadius = renderer.getViewHalfHeight() * 0.085;
        const picked = engine.pickVertexAtWorld(
          selectedNode.nodeId,
          world.x,
          world.y,
          pickRadius
        );
        if (picked !== null) {
          sculptDragRef.current = {
            active: true,
            nodeId: selectedNode.nodeId,
            vertexIndex: picked,
            paramId: activeSculptParam?.paramId ?? null,
            lastWorld: [world.x, world.y],
          };
          setHoveredVertexIndex(picked);
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        return;
      }

      if (activeTool === 'warp' && e.button === 0 && selectedWarpDeformer) {
        const renderer = rendererRef.current;
        const engine = engineRef.current;
        if (!renderer || !engine || engine.isDisposed()) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const world = renderer.canvasOffsetToWorld(e.clientX - rect.left, e.clientY - rect.top);
        if (!world) return;
        const pickRadius = renderer.getViewHalfHeight() * 0.105;
        const picked = engine.pickWarpHandleAtWorld(
          selectedWarpDeformer.deformerId,
          world.x,
          world.y,
          pickRadius
        );
        if (picked !== null) {
          warpDragRef.current = {
            active: true,
            deformerId: selectedWarpDeformer.deformerId,
            handleIndex: picked,
            lastWorld: [world.x, world.y],
          };
          setHoveredWarpHandleIndex(picked);
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      }
    },
    [activeTool, selectedNode, activeSculptParam, selectedWarpDeformer]
  );

  const handleCanvasPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (panDragRef.current.active) {
        const dx = e.clientX - panDragRef.current.lastX;
        const dy = e.clientY - panDragRef.current.lastY;
        panDragRef.current.lastX = e.clientX;
        panDragRef.current.lastY = e.clientY;
        rendererRef.current?.panByScreenDelta(dx, dy);
        return;
      }

      const renderer = rendererRef.current;
      const engine = engineRef.current;
      if (!renderer || !engine || engine.isDisposed()) return;

      const rect = e.currentTarget.getBoundingClientRect();
      const offsetX = e.clientX - rect.left;
      const offsetY = e.clientY - rect.top;
      if ((activeTool === 'warp' || activeTool === 'sculpt') && softBrushRadius > 1e-4) {
        const halfH = Math.max(1e-4, renderer.getViewHalfHeight());
        const radiusPx = (softBrushRadius / (2 * halfH)) * rect.height;
        setBrushCursor({ x: offsetX, y: offsetY, radiusPx });
      } else {
        setBrushCursor((prev) => (prev === null ? prev : null));
      }

      if (warpDragRef.current.active) {
        const world = renderer.canvasOffsetToWorld(offsetX, offsetY);
        if (!world) return;
        const { deformerId, handleIndex } = warpDragRef.current;
        warpDragRef.current.lastWorld = [world.x, world.y];
        engine.setWarpHandlePreview(deformerId, handleIndex, world.x, world.y, softBrushRadius);
        renderer.applyDrawList(engine.getDrawList());
        const liveCage = engine.getWarpDeformers().find((w) => w.deformerId === deformerId);
        if (liveCage) {
          renderer.setWarpCageOverlay({
            cols: liveCage.cols,
            rows: liveCage.rows,
            pointsWorld: liveCage.evaluatedPointsWorld,
            activeHandleIndex: handleIndex,
            lineColorHex: theme === 'dark' ? '#9B72F2' : '#7C3AED',
            handleColorHex: theme === 'dark' ? '#C4A5FF' : '#6D28D9',
            activeHandleColorHex: theme === 'dark' ? '#FF6B78' : '#E11D48',
            opacity: liveCage.enabled ? 0.94 : 0.45,
          });
        }
        return;
      }

      if (sculptDragRef.current.active) {
        const world = renderer.canvasOffsetToWorld(offsetX, offsetY);
        if (!world) return;
        const { nodeId, vertexIndex } = sculptDragRef.current;
        sculptDragRef.current.lastWorld = [world.x, world.y];
        engine.setSculptPreviewVertex(nodeId, vertexIndex, world.x, world.y, softBrushRadius);
        renderer.applyDrawList(engine.getDrawList());
        return;
      }

      if (activeTool === 'warp' && selectedWarpDeformer) {
        const world = renderer.canvasOffsetToWorld(offsetX, offsetY);
        if (!world) return;
        const pickRadius = renderer.getViewHalfHeight() * 0.095;
        const picked = engine.pickWarpHandleAtWorld(
          selectedWarpDeformer.deformerId,
          world.x,
          world.y,
          pickRadius
        );
        setHoveredWarpHandleIndex((prev) => (prev === picked ? prev : picked));
        return;
      }

      if (activeTool === 'sculpt' && selectedNode) {
        const world = renderer.canvasOffsetToWorld(offsetX, offsetY);
        if (!world) return;
        const pickRadius = renderer.getViewHalfHeight() * 0.075;
        const picked = engine.pickVertexAtWorld(
          selectedNode.nodeId,
          world.x,
          world.y,
          pickRadius
        );
        setHoveredVertexIndex((prev) => (prev === picked ? prev : picked));
      }
    },
    [activeTool, selectedNode, selectedWarpDeformer, softBrushRadius, theme]
  );

  const handleCanvasPointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (panDragRef.current.active) {
        panDragRef.current.active = false;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore if not captured
        }
        return;
      }

      if (warpDragRef.current.active) {
        const { deformerId, handleIndex, lastWorld } = warpDragRef.current;
        warpDragRef.current.active = false;
        warpDragRef.current.lastWorld = null;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore if not captured
        }
        const engine = engineRef.current;
        if (engine && !engine.isDisposed()) {
          engine.clearWarpPreview();
          if (e.type !== 'pointercancel' && lastWorld) {
            executeHumanCommand({
              type: 'set_warp_deformer_handles',
              deformer_id: deformerId,
              edits: [{ handle_index: handleIndex, world_position: lastWorld }],
              binding_target: resolvedWarpBindingTarget,
              brush_radius: softBrushRadius,
            });
          } else {
            syncFromEngine(false);
          }
        }
        return;
      }

      if (sculptDragRef.current.active) {
        const { nodeId, vertexIndex, paramId, lastWorld } = sculptDragRef.current;
        sculptDragRef.current.active = false;
        sculptDragRef.current.lastWorld = null;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore if not captured
        }
        const engine = engineRef.current;
        if (engine && !engine.isDisposed()) {
          engine.clearSculptPreview();
          if (lastWorld) {
            executeHumanCommand({
              type: 'sculpt_mesh_vertices',
              node_id: nodeId,
              param_id: paramId,
              edits: [{ vertex_index: vertexIndex, world_position: lastWorld }],
              brush_radius: softBrushRadius,
            });
          } else {
            syncFromEngine(false);
          }
        }
      }
    },
    [executeHumanCommand, resolvedWarpBindingTarget, softBrushRadius, syncFromEngine]
  );

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--dcc-bar)' }}
      data-testid="hayat-studio-shell"
    >
      {/* Top 40px DCC Command Bar */}
      <StudioTopBar
        fixture={fixture}
        projectId={projectId}
        onSelectFixture={(next) => void loadFixture(next, { clearAutosave: true })}
        onSaveProject={handleSaveProject}
        onOpenProjectFile={(file) => void handleOpenProjectFile(file)}
        onImportArtFile={(file) => void handleImportArtFile(file)}
        onImportSamplePsd={() => void handleImportSamplePsd()}
        onOpenExport={() => setExportOpen(true)}
        documentRevision={documentRevision}
        history={history}
        onUndo={() => executeHumanCommand({ type: 'undo' })}
        onRedo={() => executeHumanCommand({ type: 'redo' })}
        zoomPercent={zoomPercent}
        onResetView={handleResetView}
        mcpSession={mcpSession}
        onOpenMcpPanel={() => setRightTab('history')}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      {/* Main Docked Workspace Grid: Rail + Left Dock + Center Viewport + Right Dock */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ToolRail
          activeTool={activeTool}
          onSelectTool={handleSelectTool}
          showWireframe={showWireframe}
          onToggleWireframe={() => setShowWireframe((v) => !v)}
          showVertices={showVertices}
          onToggleVertices={() => setShowVertices((v) => !v)}
          onResetView={handleResetView}
        />

        {/* Left 272px Dock: Parts Hierarchy (top) + Live2D-style Parameters (bottom) */}
        <aside
          aria-label="Parts and Parameters dock"
          className="flex w-[272px] shrink-0 flex-col border-r"
          style={{
            backgroundColor: 'var(--dcc-panel)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          <PartsHierarchyPanel
            projectId={projectId}
            nodes={nodes}
            selectedNodeId={selectedNode?.nodeId ?? null}
            onSelectNode={setSelectedNodeId}
            onToggleNodeVisibility={handleToggleNodeVisibility}
            onImportPngLayer={(file) => void handleImportPngLayer(file)}
          />
          <ParametersDockPanel
            parameters={parameters}
            parameters2D={parameters2D}
            expressions={expressions}
            trackingBindings={trackingBindings}
            liveInputMode={liveInputMode}
            liveMicError={liveMicError}
            selectedParamId={selectedParameter?.paramId ?? null}
            onSelectParam={setSelectedParamId}
            onPreviewChange={handlePreviewChange}
            onDiscardPreview={handleDiscardPreview}
            onCommitDefault={handleCommitDefault}
            onCommitKeyform={handleCommitKeyform}
            onPreview2DChange={handlePreview2DChange}
            onDiscard2DPreview={handleDiscard2DPreview}
            onCommit2DDefault={handleCommit2DDefault}
            onTriggerExpression={handleTriggerExpression}
            onSetExpressionWeight={handleSetExpressionWeight}
            onClearExpressions={handleClearExpressions}
            onCaptureExpression={handleCaptureExpression}
            onUpdateExpressionFromPose={handleUpdateExpressionFromPose}
            onDeleteExpression={handleDeleteExpression}
            onSetLiveInputMode={(mode) => void handleSetLiveInputMode(mode)}
            onToggleTrackingBinding={handleToggleTrackingBinding}
            onCreateTrackingBinding={handleCreateTrackingBinding}
            onDeleteTrackingBinding={handleDeleteTrackingBinding}
          />
        </aside>

        {/* Center Column: WebGL2 Viewport + Collapsible Animation Timeline Dock */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <main
            aria-label="Rigging viewport"
            className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden"
            style={{ backgroundColor: 'var(--dcc-canvas-frame)' }}
          >
          <canvas
            ref={canvasRef}
            data-testid="hayat-viewport-canvas"
            onWheel={handleCanvasWheel}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            onPointerLeave={() => setBrushCursor(null)}
            onDoubleClick={handleResetView}
            className="h-full w-full block touch-none"
            style={{
              cursor:
                activeTool === 'pan'
                  ? 'grab'
                  : activeTool === 'sculpt'
                    ? hoveredVertexIndex !== null
                      ? 'move'
                      : 'crosshair'
                    : activeTool === 'warp'
                      ? hoveredWarpHandleIndex !== null
                        ? 'move'
                        : 'crosshair'
                      : 'default',
            }}
          />

          {/* Soft Brush world-space radius cursor indicator (pointer-events-none) */}
          {brushCursor && softBrushRadius > 1e-4 && (activeTool === 'warp' || activeTool === 'sculpt') && (
            <svg
              aria-hidden="true"
              data-testid="soft-brush-cursor-ring"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <circle
                cx={brushCursor.x}
                cy={brushCursor.y}
                r={Math.max(8, brushCursor.radiusPx)}
                fill="none"
                stroke={
                  activeTool === 'warp'
                    ? 'var(--accent-orchid)'
                    : 'var(--accent-primary)'
                }
                strokeWidth="1.25"
                strokeDasharray="4 3"
                opacity="0.72"
              />
            </svg>
          )}

          {initError && (
            <div
              role="alert"
              className="absolute inset-x-6 top-4 rounded border px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--dcc-panel)',
                borderColor: 'var(--semantic-destructive)',
                color: 'var(--semantic-destructive)',
              }}
            >
              Engine error: {initError}
            </div>
          )}

          {projectAlert && (
            <div
              role="alert"
              data-testid="project-io-alert"
              className="absolute inset-x-6 top-4 z-20 flex items-center justify-between gap-2 rounded border px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--dcc-panel)',
                borderColor: 'var(--semantic-warning)',
                color: 'var(--fg-primary)',
              }}
            >
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle
                  className="h-3.5 w-3.5 shrink-0 text-[var(--semantic-warning)]"
                  aria-hidden="true"
                />
                {projectAlert}
              </span>
              <button
                type="button"
                onClick={() => setProjectAlert(null)}
                aria-label="Dismiss project notice"
                className="text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {psdImportReport && (
            <section
              aria-label="PSD compatibility import report"
              data-testid="psd-import-report"
              className="absolute left-3 top-3 z-10 w-[340px] max-w-[calc(100%-24px)] rounded border p-2.5 text-xs shadow-lg backdrop-blur-sm"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--dcc-panel) 94%, transparent)',
                borderColor:
                  psdImportReport.losses.length > 0
                    ? 'var(--semantic-warning)'
                    : 'var(--accent-lagoon)',
              }}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Layers
                    className="h-3.5 w-3.5 shrink-0 text-[var(--accent-lagoon)]"
                    aria-hidden="true"
                  />
                  <h2 className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-primary)]">
                    PSD Import Report
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setPsdImportReport(null)}
                  aria-label="Dismiss PSD import report"
                  className="rounded p-0.5 text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="tabular-nums mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-[var(--fg-secondary)]">
                <span>
                  Canvas {psdImportReport.sourceWidth}×{psdImportReport.sourceHeight}px
                </span>
                <span>{psdImportReport.importedParts} imported</span>
                <span>{psdImportReport.skippedLayers} skipped</span>
              </div>

              {psdImportReport.losses.length === 0 ? (
                <p className="text-[11px] text-[var(--semantic-success)]">
                  Lossless layer import — no compatibility fallbacks required.
                </p>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--semantic-warning)]">
                    <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>
                      {psdImportReport.losses.length} Compatibility{' '}
                      {psdImportReport.losses.length === 1 ? 'Loss' : 'Losses'} Reported
                    </span>
                  </div>
                  <ul className="dcc-scroll max-h-32 space-y-1 overflow-y-auto pr-0.5">
                    {psdImportReport.losses.map((loss, idx) => (
                      <li
                        key={`${loss.layerName}-${loss.kind}-${idx}`}
                        data-testid={`psd-loss-item-${idx}`}
                        className="rounded border px-2 py-1 text-[11px] leading-snug"
                        style={{
                          backgroundColor: 'var(--dcc-bar)',
                          borderColor: 'var(--dcc-border)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold text-[var(--fg-primary)]">
                            {loss.layerName}
                          </span>
                          <span className="shrink-0 font-mono text-[9px] text-[var(--semantic-warning)]">
                            {loss.kind}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[10px] text-[var(--fg-muted)]">{loss.detail}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* Tool Options Bar: Soft Brush Controls (top-left of viewport when Sculpt or Warp tool is active) */}
          {((activeTool === 'sculpt' && selectedNode) ||
            (activeTool === 'warp' && selectedWarpDeformer)) && (
            <div
              data-testid="soft-brush-hud"
              className="absolute left-2.5 top-2.5 z-10 flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] backdrop-blur-sm"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--dcc-bar) 90%, transparent)',
                borderColor:
                  softBrushRadius > 1e-4
                    ? activeTool === 'warp'
                      ? 'var(--accent-orchid)'
                      : 'var(--accent-primary)'
                    : 'var(--dcc-border)',
                color: 'var(--fg-primary)',
              }}
            >
              <button
                type="button"
                data-testid="soft-brush-toggle"
                aria-pressed={softBrushRadius > 1e-4}
                title="Toggle Soft Brush falloff ([ / ] to resize)"
                onClick={() => setSoftBrushRadius((r) => (r > 1e-4 ? 0 : 1.05))}
                className="inline-flex h-5 items-center gap-1 rounded px-1 font-medium transition-colors hover:bg-[var(--dcc-panel-hover)]"
                style={{
                  color:
                    softBrushRadius > 1e-4
                      ? activeTool === 'warp'
                        ? 'var(--accent-orchid)'
                        : 'var(--accent-primary)'
                      : 'var(--fg-secondary)',
                }}
              >
                <CircleDot className="h-3 w-3" aria-hidden="true" />
                <span>Soft Brush</span>
              </button>
              <input
                type="range"
                aria-label="Soft Brush Radius"
                data-testid="soft-brush-radius"
                min={0}
                max={1.8}
                step={0.05}
                value={softBrushRadius}
                onChange={(e) => setSoftBrushRadius(Number(e.target.value))}
                className="h-1.5 w-20 cursor-pointer accent-[var(--accent-orchid)]"
              />
              <span
                data-testid="soft-brush-value"
                className="tabular-nums w-11 text-right font-mono text-[10px] text-[var(--fg-muted)]"
              >
                {softBrushRadius > 1e-4 ? `R ${softBrushRadius.toFixed(2)}` : 'Single'}
              </span>
            </div>
          )}

          {/* Quiet Sculpt / Warp Mode Banner (bottom-left, bounded away from bottom-right micro-strip) */}
          {activeTool === 'sculpt' && selectedNode && (
            <div
              data-testid="sculpt-mode-banner"
              className="pointer-events-none absolute left-2.5 bottom-2.5 flex max-w-[calc(100%-255px)] items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-medium backdrop-blur-sm"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--dcc-bar) 88%, transparent)',
                borderColor: 'var(--accent-primary)',
                color: 'var(--fg-primary)',
              }}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: 'var(--accent-primary)' }}
                aria-hidden="true"
              />
              <span className="truncate">
                Sculpt: <strong>{selectedNode.name}</strong> ·{' '}
                {activeSculptParam
                  ? `Keyform (${activeSculptParam.name} @ ${activeSculptParam.effectiveValue.toFixed(2)})`
                  : 'Rest Mesh'}
              </span>
            </div>
          )}

          {activeTool === 'warp' && selectedWarpDeformer && (
            <div
              data-testid="warp-mode-banner"
              className="pointer-events-none absolute left-2.5 bottom-2.5 flex max-w-[calc(100%-255px)] items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-medium backdrop-blur-sm"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--dcc-bar) 88%, transparent)',
                borderColor: 'var(--accent-orchid)',
                color: 'var(--fg-primary)',
              }}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: 'var(--accent-orchid)' }}
                aria-hidden="true"
              />
              <span className="truncate">
                Warp: <strong>{selectedWarpDeformer.name}</strong> ·{' '}
                <strong>{activeWarpAuthoringLabel}</strong>
              </span>
            </div>
          )}

          {/* Minimal Bottom-Right Corner Viewport Overlay Micro-Strip */}
          <div
            className="absolute right-2.5 bottom-2.5 flex items-center gap-1 rounded border p-0.5 backdrop-blur-sm"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--dcc-bar) 84%, transparent)',
              borderColor: 'var(--dcc-border)',
            }}
          >
            <button
              type="button"
              onClick={() => setShowWireframe((v) => !v)}
              aria-label="Toggle wireframe overlay"
              aria-pressed={showWireframe}
              title="Wireframe (M)"
              className="flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium transition-colors"
              style={{
                backgroundColor: showWireframe ? 'var(--dcc-panel-hover)' : 'transparent',
                color: showWireframe ? 'var(--accent-lagoon)' : 'var(--fg-muted)',
              }}
            >
              <Grid2x2 className="h-3 w-3" aria-hidden="true" />
              <span>Mesh</span>
            </button>
            <button
              type="button"
              onClick={() => setShowVertices((v) => !v)}
              aria-label="Toggle vertex overlay"
              aria-pressed={showVertices}
              title="Vertices (K)"
              className="flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium transition-colors"
              style={{
                backgroundColor: showVertices ? 'var(--dcc-panel-hover)' : 'transparent',
                color: showVertices ? 'var(--accent-sunlight)' : 'var(--fg-muted)',
              }}
            >
              <Crosshair className="h-3 w-3" aria-hidden="true" />
              <span>Verts</span>
            </button>
            <button
              type="button"
              onClick={() => setUseCheckerboard((v) => !v)}
              aria-label="Toggle transparency checkerboard"
              aria-pressed={useCheckerboard}
              title="Transparency Checkerboard"
              className="flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium transition-colors"
              style={{
                backgroundColor: useCheckerboard ? 'var(--dcc-panel-hover)' : 'transparent',
                color: useCheckerboard ? 'var(--fg-primary)' : 'var(--fg-muted)',
              }}
            >
              <Square className="h-3 w-3" aria-hidden="true" />
              <span>Alpha</span>
            </button>
            <button
              type="button"
              onClick={handleResetView}
              aria-label="Fit artwork in viewport"
              title="Fit View (F)"
              className="flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
            >
              <Maximize2 className="h-3 w-3" aria-hidden="true" />
              <span>Fit</span>
            </button>
          </div>
          </main>

          <TimelineDockPanel
            timeline={timeline}
            physicsRigs={physicsRigs}
            isPlaying={isPlaying}
            isOpen={timelineOpen}
            selectedTrackId={selectedTrackId}
            physicsEnabled={physicsEnabled}
            onToggleOpen={() => setTimelineOpen((open) => !open)}
            onSelectTrack={setSelectedTrackId}
            onSelectClip={handleSelectClip}
            onTogglePlay={handleTogglePlay}
            onStop={handleStopTimeline}
            onScrub={handleScrubTimeline}
            onAddKeyframe={handleAddTimelineKeyframe}
            onUpsertKeyframe={handleUpsertTimelineKeyframe}
            onDeleteKeyframe={handleDeleteTimelineKeyframe}
            onCreateClip={handleCreateAnimationClip}
            onUpdateClip={handleUpdateAnimationClip}
            onDeleteClip={handleDeleteAnimationClip}
            onTogglePhysicsEnabled={handleTogglePhysicsEnabled}
          />
        </div>

        {/* Right 312px Dock: Inspector + Activity/Undo & Local MCP Bridge */}
        <RightDockPanel
          activeTab={rightTab}
          onTabChange={setRightTab}
          nodes={nodes}
          selectedNode={selectedNode}
          selectedDrawItem={selectedDrawItem}
          selectedParameter={selectedParameter}
          onApplyNodeTransform={handleApplyNodeTransform}
          onSetNodeOpacity={handleSetNodeOpacity}
          onPreviewNodeOpacity={handlePreviewNodeOpacity}
          onClearNodeOpacityPreview={handleClearNodeOpacityPreview}
          onSetNodeDrawOrder={handleSetNodeDrawOrder}
          onReparentNode={handleReparentNode}
          onSetNodeBlendMode={handleSetNodeBlendMode}
          onSetNodeMasking={handleSetNodeMasking}
          onReplaceNodeTexture={(texId, file) => void handleReplaceNodeTexture(texId, file)}
          onAutoMeshNode={handleAutoMeshNode}
          onSnapToKeyform={handlePreviewChange}
          history={history}
          onUndo={() => executeHumanCommand({ type: 'undo' })}
          onRedo={() => executeHumanCommand({ type: 'redo' })}
          mcpSession={mcpSession}
          mcpBusy={mcpBusy}
          onStartMcpSession={() => void handleStartMcpSession()}
          onDisconnectMcpSession={() => void handleDisconnectMcpSession()}
          rejectedNotice={rejectedNotice}
          onDismissRejectedNotice={() => setRejectedNotice(null)}
          physicsRigs={physicsRigs}
          physicsEnabled={physicsEnabled}
          onTogglePhysicsEnabled={handleTogglePhysicsEnabled}
          onResetPhysics={handleResetPhysics}
          onUpdatePhysicsRig={handleUpdatePhysicsRig}
          onPreviewPhysicsRig={handlePreviewPhysicsRig}
          onClearPhysicsRigPreview={handleClearPhysicsRigPreview}
          activeTool={activeTool}
          parameters={parameters}
          parameters2D={parameters2D}
          warpDeformers={warpDeformers}
          selectedWarpId={selectedWarpDeformer?.deformerId ?? null}
          activeWarpBindingTarget={resolvedWarpBindingTarget}
          onSelectWarp={setSelectedWarpId}
          onEditWarpCage={handleEditWarpCage}
          onSelectWarpBindingTarget={setActiveWarpBindingTarget}
          onBindWarpParameter={handleBindWarpParameter}
          onUnbindWarpParameter={handleUnbindWarpParameter}
          onSnap2DToKnot={handlePreview2DChange}
          onCreateWarpDeformer={handleCreateWarpDeformer}
          onUpdateWarpDeformerConfig={handleUpdateWarpDeformerConfig}
          onResetWarpDeformer={handleResetWarpDeformer}
          onSynthesizeWarp2DCorners={handleSynthesizeWarp2DCorners}
          onMirrorWarpKeyform={handleMirrorWarpKeyform}
          onDeleteWarpDeformer={handleDeleteWarpDeformer}
        />
      </div>

      {/* Bottom 24px DCC Status Bar */}
      <StatusBar
        activeTool={activeTool}
        selectedNode={selectedNode}
        documentRevision={documentRevision}
        history={history}
        mcpSession={mcpSession}
        autosaveStatus={autosaveStatus}
        zoomPercent={zoomPercent}
      />

      {/* Slice 08: Export & Live Web Player Packaging Dialog */}
      <ExportModal
        isOpen={exportOpen}
        onClose={() => setExportOpen(false)}
        projectId={projectId}
        fixtureName={fixture}
        hasTimeline={timeline !== null}
        clipName={timeline?.name ?? 'Static Pose'}
        clipDurationSec={timeline?.duration ?? 2.0}
        runtimeStats={runtimeStats}
        onCaptureCurrentPng={handleCaptureCurrentPng}
        onExportSpriteFrames={handleExportSpriteFrames}
        onRecordWebmClip={handleRecordWebmClip}
        onExportRuntimeBundleJson={handleExportRuntimeBundleJson}
      />
    </div>
  );
}
