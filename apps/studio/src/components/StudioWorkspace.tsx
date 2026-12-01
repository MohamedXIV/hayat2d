'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Grid2x2,
  Maximize2,
  Square,
} from 'lucide-react';
import {
  COMMAND_SCHEMA_VERSION,
  HayatCommandError,
  HayatEngine,
  WASM_ARTIFACT_META,
  createCommandId,
  type CommandEnvelope,
  type CommandPayload,
  type DrawListSnapshot,
  type FixtureName,
  type HistoryStateSnapshot,
  type ParameterSnapshot,
  type SceneNodeSummary,
} from '@hayat2d/sdk';
import {
  BabylonDrawListRenderer,
  type RendererDiagnostics,
  type ViewportBackdrop,
} from '@hayat2d/renderer-babylon';
import { StudioTopBar } from './StudioTopBar';
import { ToolRail } from './ToolRail';
import { PartsHierarchyPanel } from './PartsHierarchyPanel';
import { ParametersDockPanel } from './ParametersDockPanel';
import { RightDockPanel } from './RightDockPanel';
import { StatusBar } from './StatusBar';
import type {
  ActiveTool,
  McpSessionClientState,
  RejectedCommandNotice,
  RightDockTab,
} from './dccTypes';

declare global {
  interface Window {
    __HAYAT_STUDIO__?: {
      getDiagnostics: () => RendererDiagnostics | null;
      getDrawList: () => DrawListSnapshot | null;
      getParameters: () => ParameterSnapshot[];
      getHistory: () => HistoryStateSnapshot | null;
      getDocumentRevision: () => number;
      getWasmMeta: () => typeof WASM_ARTIFACT_META;
      getMcpSession: () => { sessionId: string; token: string; bridgeUrl: string } | null;
      setFixture: (name: FixtureName) => Promise<void>;
      setBackdrop: (backdrop: ViewportBackdrop) => void;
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

export function StudioWorkspace() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<BabylonDrawListRenderer | null>(null);
  const engineRef = useRef<HayatEngine | null>(null);
  const mcpSessionRef = useRef<McpSessionClientState | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const panDragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const spacePressedRef = useRef(false);

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [fixture, setFixture] = useState<FixtureName>('deformable-3x3-bend');
  const [activeTool, setActiveTool] = useState<ActiveTool>('deform');
  const [rightTab, setRightTab] = useState<RightDockTab>('inspector');

  const [projectId, setProjectId] = useState('hayat-local-demo');
  const [documentRevision, setDocumentRevision] = useState(1);
  const [nodes, setNodes] = useState<SceneNodeSummary[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(1);
  const [hiddenNodeIds, setHiddenNodeIds] = useState<Set<number>>(() => new Set());
  const [parameters, setParameters] = useState<ParameterSnapshot[]>([]);
  const [selectedParamId, setSelectedParamId] = useState<number | null>(1);
  const [history, setHistory] = useState<HistoryStateSnapshot | null>(null);
  const [drawList, setDrawList] = useState<DrawListSnapshot | null>(null);

  const [showWireframe, setShowWireframe] = useState(true);
  const [showVertices, setShowVertices] = useState(true);
  const [useCheckerboard, setUseCheckerboard] = useState(true);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [initError, setInitError] = useState<string | null>(null);

  const [mcpSession, setMcpSession] = useState<McpSessionClientState | null>(null);
  const [mcpBusy, setMcpBusy] = useState(false);
  const [rejectedNotice, setRejectedNotice] = useState<RejectedCommandNotice | null>(null);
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

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setOverlayOptions({
      showWireframe,
      showVertices,
      opacity: 0.85,
      wireframeColorHex: theme === 'dark' ? '#38D9D2' : '#0B7F77',
      vertexColorHex: theme === 'dark' ? '#FFD166' : '#D4334A',
    });
  }, [showWireframe, showVertices, theme]);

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

  const syncFromEngine = useCallback(
    (forceTextureUpload = false, hiddenOverride?: ReadonlySet<number>) => {
      const engine = engineRef.current;
      const renderer = rendererRef.current;
      if (!engine || !renderer || engine.isDisposed()) return;

      const dl = engine.getDrawList();
      const hidden = hiddenOverride ?? hiddenNodeIds;
      const visibleDrawList: DrawListSnapshot = {
        conventions: dl.conventions,
        items: dl.items.filter((item) => !hidden.has(item.nodeId)),
      };

      const uploadedIds = new Set<number>();
      for (const item of visibleDrawList.items) {
        if (!uploadedIds.has(item.textureId)) {
          if (forceTextureUpload || !renderer.hasTexture(item.textureId)) {
            renderer.uploadTexture(engine.getTexture(item.textureId));
          }
          uploadedIds.add(item.textureId);
        }
      }

      renderer.applyDrawList(visibleDrawList);

      const nextNodes = engine.getSceneNodes();
      const nextParams = engine.getParameters();
      const nextHistory = engine.getHistory();

      setProjectId(engine.getProjectId());
      setDocumentRevision(engine.getDocumentRevision());
      setNodes(nextNodes);
      setParameters(nextParams);
      setHistory(nextHistory);
      setDrawList(dl);

      setSelectedNodeId((prev) =>
        nextNodes.some((n) => n.nodeId === prev) ? prev : (nextNodes[0]?.nodeId ?? null)
      );
      setSelectedParamId((prev) =>
        nextParams.some((p) => p.paramId === prev) ? prev : (nextParams[0]?.paramId ?? null)
      );
    },
    [hiddenNodeIds]
  );

  const loadFixture = useCallback(
    async (nextFixture: FixtureName) => {
      try {
        setInitError(null);
        const nextEngine = await HayatEngine.createFixture(nextFixture);
        const prevEngine = engineRef.current;
        engineRef.current = nextEngine;
        if (prevEngine) prevEngine.dispose();

        const nextHidden = new Set<number>();
        setHiddenNodeIds(nextHidden);
        setFixture(nextFixture);
        setRejectedNotice(null);

        if (rendererRef.current) {
          rendererRef.current.clearTextures();
          rendererRef.current.resetView(DEFAULT_HALF_HEIGHT);
          setZoomPercent(100);
        }

        syncFromEngine(true, nextHidden);
        void syncBridgeSnapshot();
      } catch (err) {
        setInitError(err instanceof Error ? err.message : String(err));
      }
    },
    [syncFromEngine, syncBridgeSnapshot]
  );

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
        syncFromEngine(false);
        void syncBridgeSnapshot();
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
    [syncFromEngine, syncBridgeSnapshot]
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
        syncFromEngine(false);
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
    [syncFromEngine, syncBridgeSnapshot]
  );

  // Mount Babylon.js WebGL2 renderer once and load initial fixture
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new BabylonDrawListRenderer(canvas);
    rendererRef.current = renderer;

    const resizeObserver = new ResizeObserver(() => {
      renderer.resize();
    });
    resizeObserver.observe(canvas);

    void loadFixture('deformable-3x3-bend');

    return () => {
      resizeObserver.disconnect();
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

  // Expose read-only inspection hooks for deterministic verification
  useEffect(() => {
    window.__HAYAT_STUDIO__ = {
      getDiagnostics: () => rendererRef.current?.getDiagnostics() ?? null,
      getDrawList: () => engineRef.current?.getDrawList() ?? null,
      getParameters: () => engineRef.current?.getParameters() ?? [],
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
      setFixture: loadFixture,
      setBackdrop: (backdrop: ViewportBackdrop) => {
        rendererRef.current?.setBackdrop(backdrop);
      },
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
  }, [loadFixture]);

  // Global DCC keyboard shortcuts (Undo, Redo, Tools, Fit, Space-Pan)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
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

      if (isEditable) return;

      if (e.code === 'Space') {
        spacePressedRef.current = true;
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'v') setActiveTool('select');
      else if (key === 'p') setActiveTool('deform');
      else if (key === 'h') setActiveTool('pan');
      else if (key === 'm') setShowWireframe((v) => !v);
      else if (key === 'k') setShowVertices((v) => !v);
      else if (key === 'f') {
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
  }, [executeHumanCommand]);

  // Parameter preview handlers (transient, never increment revision)
  const handlePreviewChange = useCallback(
    (paramId: number, value: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      engine.setParameterPreview(paramId, value);
      syncFromEngine(false);
    },
    [syncFromEngine]
  );

  const handleDiscardPreview = useCallback(
    (paramId: number) => {
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      engine.discardParameterPreview(paramId);
      syncFromEngine(false);
    },
    [syncFromEngine]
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

  const handleApplyNodeTransform = useCallback(
    (nodeId: number, tx: number, ty: number) => {
      const node = nodes.find((n) => n.nodeId === nodeId);
      executeHumanCommand({
        type: 'set_node_transform',
        node_id: nodeId,
        transform: {
          translation: [tx, ty],
          rotation: node?.transform.rotation ?? 0,
          scale: node?.transform.scale ?? [1, 1],
        },
      });
    },
    [nodes, executeHumanCommand]
  );

  const handleToggleNodeVisibility = useCallback(
    (nodeId: number) => {
      setHiddenNodeIds((prev) => {
        const next = new Set(prev);
        if (next.has(nodeId)) next.delete(nodeId);
        else next.add(nodeId);
        syncFromEngine(false, next);
        return next;
      });
    },
    [syncFromEngine]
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
      }
    },
    [activeTool]
  );

  const handleCanvasPointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!panDragRef.current.active) return;
    const dx = e.clientX - panDragRef.current.lastX;
    const dy = e.clientY - panDragRef.current.lastY;
    panDragRef.current.lastX = e.clientX;
    panDragRef.current.lastY = e.clientY;
    rendererRef.current?.panByScreenDelta(dx, dy);
  }, []);

  const handleCanvasPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panDragRef.current.active) {
      panDragRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if not captured
      }
    }
  }, []);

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

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--dcc-bar)' }}
      data-testid="hayat-studio-shell"
    >
      {/* Top 40px DCC Command Bar */}
      <StudioTopBar
        fixture={fixture}
        onSelectFixture={(next) => void loadFixture(next)}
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
          onSelectTool={setActiveTool}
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
            hiddenNodeIds={hiddenNodeIds}
            onSelectNode={setSelectedNodeId}
            onToggleNodeVisibility={handleToggleNodeVisibility}
          />
          <ParametersDockPanel
            parameters={parameters}
            selectedParamId={selectedParameter?.paramId ?? null}
            onSelectParam={setSelectedParamId}
            onPreviewChange={handlePreviewChange}
            onDiscardPreview={handleDiscardPreview}
            onCommitDefault={handleCommitDefault}
            onCommitKeyform={handleCommitKeyform}
          />
        </aside>

        {/* Center Expansive WebGL2 Canvas Viewport */}
        <main
          aria-label="Rigging viewport"
          className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden"
          style={{ backgroundColor: 'var(--dcc-canvas-frame)' }}
        >
          <canvas
            ref={canvasRef}
            data-testid="hayat-viewport-canvas"
            onWheel={handleCanvasWheel}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onDoubleClick={handleResetView}
            className="h-full w-full block touch-none"
            style={{
              cursor: activeTool === 'pan' ? 'grab' : 'default',
            }}
          />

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

          {/* Minimal Bottom-Right Corner Viewport Overlay Micro-Strip (unobtrusive) */}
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

        {/* Right 312px Dock: Inspector + Activity/Undo & Local MCP Bridge */}
        <RightDockPanel
          activeTab={rightTab}
          onTabChange={setRightTab}
          selectedNode={selectedNode}
          selectedDrawItem={selectedDrawItem}
          selectedParameter={selectedParameter}
          onApplyNodeTransform={handleApplyNodeTransform}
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
        />
      </div>

      {/* Bottom 24px DCC Status Bar */}
      <StatusBar
        activeTool={activeTool}
        selectedNode={selectedNode}
        documentRevision={documentRevision}
        history={history}
        mcpSession={mcpSession}
        zoomPercent={zoomPercent}
      />
    </div>
  );
}
