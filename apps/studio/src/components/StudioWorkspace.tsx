'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlipHorizontal2,
  Grid2x2,
  Layers,
  Moon,
  RotateCcw,
  Sun,
} from 'lucide-react';
import {
  HayatEngine,
  WASM_ARTIFACT_META,
  type DrawListSnapshot,
  type FixtureName,
} from '@hayat2d/sdk';
import {
  BabylonDrawListRenderer,
  type RendererDiagnostics,
  type ViewportBackdrop,
} from '@hayat2d/renderer-babylon';

interface TransformState {
  tx: number;
  ty: number;
  rotationDeg: number;
  sx: number;
  sy: number;
  opacity: number;
}

interface OverlayPreset {
  id: string;
  label: string;
  wireframe: string;
  vertex: string;
}

const FIXTURE_TABS: { id: FixtureName; label: string }[] = [
  { id: 'asymmetric-quad', label: 'Asymmetric Quad' },
  { id: 'mirrored-quad', label: 'Mirrored Quad' },
  { id: 'alpha-red-over-blue', label: 'Alpha Source-Over' },
  { id: 'linear-white-over-black', label: 'Linear Blend' },
  { id: 'transparent-edge', label: 'Transparent Edge' },
];

const BACKDROP_OPTIONS: { id: ViewportBackdrop; label: string }[] = [
  { id: 'checker-dark', label: 'Checker Dark' },
  { id: 'checker-light', label: 'Checker Light' },
  { id: 'dark-neutral', label: 'Neutral Dark' },
  { id: 'light-neutral', label: 'Neutral Light' },
  { id: 'transparent', label: 'Transparent' },
];

const OVERLAY_PRESETS: OverlayPreset[] = [
  { id: 'lagoon', label: 'Lagoon / Sunlight', wireframe: '#38D9D2', vertex: '#FFD166' },
  { id: 'orchid', label: 'Orchid / Lagoon', wireframe: '#9B72F2', vertex: '#38D9D2' },
  { id: 'coral', label: 'Coral / Azure', wireframe: '#FF6B78', vertex: '#4A9DFF' },
  { id: 'ink', label: 'Ink / Crimson', wireframe: '#16213D', vertex: '#C82D44' },
];

function defaultTransformForFixture(fixture: FixtureName): TransformState {
  if (fixture === 'mirrored-quad') {
    return { tx: 0, ty: 0, rotationDeg: 0, sx: -1, sy: 1, opacity: 1 };
  }
  if (fixture === 'alpha-red-over-blue' || fixture === 'linear-white-over-black') {
    return { tx: 0, ty: 0, rotationDeg: 0, sx: 1, sy: 1, opacity: 0.5 };
  }
  if (fixture === 'half-alpha-red-transparent') {
    return { tx: 0, ty: 0, rotationDeg: 0, sx: 1, sy: 1, opacity: 0.5 };
  }
  return { tx: 0, ty: 0, rotationDeg: 0, sx: 1, sy: 1, opacity: 1 };
}

interface HayatConformanceBridge {
  loadFixture: (fixture: FixtureName) => Promise<void>;
  setBackdrop: (backdrop: ViewportBackdrop) => void;
  setOverlaysVisible: (wireframe: boolean, vertices: boolean) => void;
  getDrawList: () => DrawListSnapshot | null;
  getDiagnostics: () => RendererDiagnostics | null;
  sampleWorldPresentationPixel: (
    worldX: number,
    worldY: number
  ) => [number, number, number, number];
  sampleWorldLinearTargetPixel: (
    worldX: number,
    worldY: number
  ) => {
    linearPremul: [number, number, number, number];
    straightSrgbExport: [number, number, number, number];
  };
}

declare global {
  interface Window {
    __HAYAT_STUDIO__?: HayatConformanceBridge;
  }
}

export const StudioWorkspace: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<HayatEngine | null>(null);
  const rendererRef = useRef<BabylonDrawListRenderer | null>(null);

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [fixture, setFixture] = useState<FixtureName>('asymmetric-quad');
  const [drawList, setDrawList] = useState<DrawListSnapshot | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<number>(1);
  const [transform, setTransform] = useState<TransformState>(
    defaultTransformForFixture('asymmetric-quad')
  );
  const [diagnostics, setDiagnostics] = useState<RendererDiagnostics | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);

  const [backdrop, setBackdrop] = useState<ViewportBackdrop>('checker-dark');
  const [showWireframe, setShowWireframe] = useState<boolean>(true);
  const [showVertices, setShowVertices] = useState<boolean>(true);
  const [overlayPresetId, setOverlayPresetId] = useState<string>('lagoon');
  const [overlayOpacity, setOverlayOpacity] = useState<number>(85);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const syncRendererFromEngine = useCallback((engine: HayatEngine) => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const dl = engine.getDrawList();
    const seenTextures = new Set<number>();
    for (const item of dl.items) {
      if (!seenTextures.has(item.textureId)) {
        seenTextures.add(item.textureId);
        renderer.uploadTexture(engine.getTexture(item.textureId));
      }
    }
    renderer.applyDrawList(dl);
    setDrawList(dl);
  }, []);

  const loadFixture = useCallback(
    async (nextFixture: FixtureName) => {
      setErrorMessage(null);
      try {
        const nextEngine = await HayatEngine.createFixture(
          nextFixture,
          '/wasm/hayat_wasm_bg.wasm'
        );
        const prev = engineRef.current;
        engineRef.current = nextEngine;
        if (prev) prev.dispose();

        const dl = nextEngine.getDrawList();
        const activeItem = dl.items[dl.items.length - 1];
        setFixture(nextFixture);
        setSelectedNodeId(activeItem?.nodeId ?? 1);
        setTransform(defaultTransformForFixture(nextFixture));
        syncRendererFromEngine(nextEngine);
        setIsReady(true);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : String(err));
      }
    },
    [syncRendererFromEngine]
  );

  // Mount Babylon WebGL2 renderer and initial Rust/WASM fixture once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new BabylonDrawListRenderer(canvas);
    rendererRef.current = renderer;
    renderer.resize();
    setDiagnostics(renderer.getDiagnostics());

    const handleResize = () => renderer.resize();
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(canvas);
    window.addEventListener('resize', handleResize);

    void loadFixture('asymmetric-quad');

    window.__HAYAT_STUDIO__ = {
      loadFixture: async (name: FixtureName) => {
        await loadFixture(name);
      },
      setBackdrop: (b: ViewportBackdrop) => {
        setBackdrop(b);
        rendererRef.current?.setBackdrop(b);
      },
      setOverlaysVisible: (wireframe: boolean, vertices: boolean) => {
        setShowWireframe(wireframe);
        setShowVertices(vertices);
        rendererRef.current?.setOverlayOptions({
          showWireframe: wireframe,
          showVertices: vertices,
        });
      },
      getDrawList: () => engineRef.current?.getDrawList() ?? null,
      getDiagnostics: () => rendererRef.current?.getDiagnostics() ?? null,
      sampleWorldPresentationPixel: (wx: number, wy: number) => {
        const r = rendererRef.current;
        if (!r) throw new Error('Renderer not initialized');
        const pt = r.worldToCanvasPixel(wx, wy);
        return r.readPresentationPixel(pt.x, pt.y);
      },
      sampleWorldLinearTargetPixel: (wx: number, wy: number) => {
        const r = rendererRef.current;
        if (!r) throw new Error('Renderer not initialized');
        const pt = r.worldToCanvasPixel(wx, wy);
        return r.readLinearTargetPixel(pt.x, pt.y);
      },
    };

    return () => {
      delete window.__HAYAT_STUDIO__;
      window.removeEventListener('resize', handleResize);
      resizeObserver.disconnect();
      engineRef.current?.dispose();
      engineRef.current = null;
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [loadFixture]);

  // Sync backdrop & overlay state to Babylon renderer
  useEffect(() => {
    rendererRef.current?.setBackdrop(backdrop);
  }, [backdrop]);

  useEffect(() => {
    const preset =
      OVERLAY_PRESETS.find((p) => p.id === overlayPresetId) ?? OVERLAY_PRESETS[0];
    rendererRef.current?.setOverlayOptions({
      showWireframe,
      showVertices,
      opacity: overlayOpacity / 100,
      wireframeColorHex: preset.wireframe,
      vertexColorHex: preset.vertex,
    });
  }, [showWireframe, showVertices, overlayPresetId, overlayOpacity]);

  const applyTransformUpdate = useCallback(
    (next: TransformState) => {
      setTransform(next);
      const engine = engineRef.current;
      if (!engine || engine.isDisposed()) return;
      try {
        setErrorMessage(null);
        engine.setNodeTransform(selectedNodeId, {
          translation: [next.tx, next.ty],
          rotation: (next.rotationDeg * Math.PI) / 180,
          scale: [next.sx, next.sy],
        });
        engine.setNodeOpacity(selectedNodeId, next.opacity);
        syncRendererFromEngine(engine);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : String(err));
      }
    },
    [selectedNodeId, syncRendererFromEngine]
  );

  const handleReset = useCallback(() => {
    applyTransformUpdate(defaultTransformForFixture(fixture));
  }, [applyTransformUpdate, fixture]);

  const activeItem =
    drawList?.items.find((item) => item.nodeId === selectedNodeId) ??
    drawList?.items[0] ??
    null;

  return (
    <div
      data-studio-ready={isReady ? 'true' : 'false'}
      className="flex h-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--fg-primary)]"
    >
      {/* Top Studio Bar: strict 3-zone contract */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-8 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4">
        {/* Zone 1: Single wordmark */}
        <span className="font-display text-base font-extrabold tracking-tight text-[var(--fg-primary)] whitespace-nowrap shrink-0">
          Hayat<span className="text-[var(--accent-primary)]">2D</span>
        </span>

        {/* Zone 2: Fixture selector tabs */}
        <nav
          aria-label="Slice 01 conformance fixtures"
          className="flex items-center gap-1 overflow-x-auto"
        >
          {FIXTURE_TABS.map((tab) => {
            const active = fixture === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => void loadFixture(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-surface-muted)] text-[var(--fg-primary)] font-semibold'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset Pose
        </button>
      </header>

      {/* Main 3-Pane Studio Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Panel: Scene Hierarchy & Draw List */}
        <aside
          aria-label="Scene hierarchy and engine diagnostics"
          className="hidden w-64 shrink-0 flex-col justify-between overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 lg:flex"
        >
          <div className="space-y-5">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--fg-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  Draw List (Back → Front)
                </span>
                <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                  {drawList?.items.length ?? 0}
                </span>
              </div>

              <ul className="mt-2.5 space-y-1">
                {drawList?.items.map((item) => {
                  const selected = item.nodeId === selectedNodeId;
                  const isMirrored = item.evaluatedSignedArea < 0;
                  return (
                    <li key={item.nodeId}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedNodeId(item.nodeId);
                          setTransform((prev) => ({
                            ...prev,
                            opacity: item.opacity,
                          }));
                        }}
                        aria-pressed={selected}
                        className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                          selected
                            ? 'border-[var(--accent-lagoon)] bg-[var(--bg-surface-muted)] text-[var(--fg-primary)]'
                            : 'border-transparent hover:bg-[var(--bg-surface-muted)]/50 text-[var(--fg-secondary)]'
                        }`}
                      >
                        <div className="truncate text-xs font-semibold text-[var(--fg-primary)]">
                          {item.nodeName}
                        </div>
                        <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                          <span>
                            node:{item.nodeId} · mesh:{item.meshId}
                          </span>
                          <span>{isMirrored ? 'Mirrored CW' : 'CCW'}</span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {activeItem && (
              <div className="border-t border-[var(--border-subtle)] pt-4">
                <div className="text-xs font-semibold text-[var(--fg-secondary)]">
                  Evaluated Mesh Metrics
                </div>
                <dl className="mt-2 space-y-1.5 font-mono text-[11px] tabular-nums">
                  <div className="flex justify-between">
                    <dt className="text-[var(--fg-muted)]">Vertices / Tris</dt>
                    <dd className="text-[var(--fg-primary)]">
                      {activeItem.vertexCount} / {activeItem.indexCount / 3}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--fg-muted)]">Rest area</dt>
                    <dd className="text-[var(--fg-primary)]">
                      {activeItem.restSignedArea.toFixed(3)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--fg-muted)]">Runtime area</dt>
                    <dd
                      data-testid="evaluated-signed-area"
                      className={
                        activeItem.evaluatedSignedArea < 0
                          ? 'text-[var(--accent-sunlight)] font-semibold'
                          : 'text-[var(--accent-lagoon)] font-semibold'
                      }
                    >
                      {activeItem.evaluatedSignedArea.toFixed(3)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--fg-muted)]">Indices</dt>
                    <dd className="text-[var(--fg-primary)]">
                      [{Array.from(activeItem.indices).join(',')}]
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>

          {/* Rust/WASM & WebGL2 Contract Summary */}
          <div className="mt-6 border-t border-[var(--border-subtle)] pt-3.5 text-[11px]">
            <div className="font-semibold text-[var(--fg-secondary)]">
              Runtime &amp; Adapter
            </div>
            <dl className="mt-2 space-y-1 font-mono text-[var(--fg-muted)] tabular-nums">
              <div className="flex justify-between gap-2">
                <dt>Core WASM</dt>
                <dd className="truncate text-[var(--fg-primary)]" title={WASM_ARTIFACT_META.sha256}>
                  {WASM_ARTIFACT_META.sha256.slice(0, 12)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>WebGL</dt>
                <dd className="text-[var(--fg-primary)]">
                  v{diagnostics?.webGLVersion ?? 2} · {diagnostics?.fboFormat ?? '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Texture</dt>
                <dd className="text-[var(--fg-primary)]">
                  {diagnostics?.textureFormat ?? '—'} premul
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Device</dt>
                <dd className="truncate text-[var(--fg-primary)]" title={diagnostics?.rendererString}>
                  {diagnostics?.isSoftwareWebGL ? 'Software WebGL' : 'Hardware GPU'}
                </dd>
              </div>
            </dl>
          </div>
        </aside>

        {/* Center Viewport: Babylon.js Orthographic Canvas */}
        <main className="relative flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
          {errorMessage && (
            <div
              role="alert"
              className="border-b border-[var(--semantic-destructive)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-medium text-[var(--semantic-destructive)]"
            >
              Core error: {errorMessage}
            </div>
          )}

          <div className="relative min-h-0 flex-1">
            <canvas
              ref={canvasRef}
              data-testid="babylon-canvas"
              className="block h-full w-full outline-none"
            />
          </div>

          {/* Bottom Viewport Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2">
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Canvas backdrop">
              {BACKDROP_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setBackdrop(opt.id)}
                  aria-pressed={backdrop === opt.id}
                  className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    backdrop === opt.id
                      ? 'bg-[var(--bg-surface-muted)] text-[var(--fg-primary)] font-semibold'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowWireframe((v) => !v)}
                aria-pressed={showWireframe}
                className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  showWireframe
                    ? 'border-[var(--accent-lagoon)] bg-[var(--bg-surface-muted)] text-[var(--fg-primary)]'
                    : 'border-[var(--border-subtle)] text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <Grid2x2 className="h-3.5 w-3.5" aria-hidden="true" />
                Wireframe
              </button>

              <button
                type="button"
                onClick={() => setShowVertices((v) => !v)}
                aria-pressed={showVertices}
                className={`rounded border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  showVertices
                    ? 'border-[var(--accent-lagoon)] bg-[var(--bg-surface-muted)] text-[var(--fg-primary)]'
                    : 'border-[var(--border-subtle)] text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                }`}
              >
                Vertices
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextTheme = theme === 'dark' ? 'light' : 'dark';
                  setTheme(nextTheme);
                  setBackdrop((prev) => {
                    if (nextTheme === 'light' && prev === 'checker-dark') return 'checker-light';
                    if (nextTheme === 'dark' && prev === 'checker-light') return 'checker-dark';
                    return prev;
                  });
                }}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
                className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--fg-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--fg-primary)] whitespace-nowrap cursor-pointer"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                    Light
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                    Dark
                  </>
                )}
              </button>
            </div>
          </div>
        </main>

        {/* Right Panel: Node Transform & Overlay Inspector */}
        <aside
          aria-label="Node transform and overlay inspector"
          className="hidden w-72 shrink-0 flex-col gap-5 overflow-y-auto border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 md:flex"
        >
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xs font-bold text-[var(--fg-primary)]">
                Canonical Transform (T × R × S)
              </h2>
              <button
                type="button"
                onClick={() =>
                  applyTransformUpdate({ ...transform, sx: -transform.sx })
                }
                className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--fg-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--fg-primary)] whitespace-nowrap cursor-pointer"
              >
                <FlipHorizontal2 className="h-3 w-3" aria-hidden="true" />
                Mirror X
              </button>
            </div>
            <p className="mt-1 text-[11px] text-[var(--fg-muted)]">
              Evaluated in pure Rust/WASM (+X right, +Y up, CCW radians).
            </p>

            <div className="mt-3.5 space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="tx-input"
                    className="block text-[11px] font-medium text-[var(--fg-secondary)]"
                  >
                    Translate X
                  </label>
                  <input
                    id="tx-input"
                    type="number"
                    step={0.1}
                    value={transform.tx}
                    onChange={(e) =>
                      applyTransformUpdate({
                        ...transform,
                        tx: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 font-mono text-xs text-[var(--fg-primary)] tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ty-input"
                    className="block text-[11px] font-medium text-[var(--fg-secondary)]"
                  >
                    Translate Y
                  </label>
                  <input
                    id="ty-input"
                    type="number"
                    step={0.1}
                    value={transform.ty}
                    onChange={(e) =>
                      applyTransformUpdate({
                        ...transform,
                        ty: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 font-mono text-xs text-[var(--fg-primary)] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px]">
                  <label
                    htmlFor="rot-slider"
                    className="font-medium text-[var(--fg-secondary)]"
                  >
                    Rotation (CCW deg)
                  </label>
                  <span className="font-mono text-[var(--fg-primary)] tabular-nums">
                    {transform.rotationDeg}°
                  </span>
                </div>
                <input
                  id="rot-slider"
                  type="range"
                  min={-180}
                  max={180}
                  step={5}
                  value={transform.rotationDeg}
                  onChange={(e) =>
                    applyTransformUpdate({
                      ...transform,
                      rotationDeg: Number(e.target.value),
                    })
                  }
                  className="mt-1.5 w-full accent-[var(--accent-primary)] cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="sx-input"
                    className="block text-[11px] font-medium text-[var(--fg-secondary)]"
                  >
                    Scale X
                  </label>
                  <input
                    id="sx-input"
                    type="number"
                    step={0.1}
                    value={transform.sx}
                    onChange={(e) =>
                      applyTransformUpdate({
                        ...transform,
                        sx: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 font-mono text-xs text-[var(--fg-primary)] tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="sy-input"
                    className="block text-[11px] font-medium text-[var(--fg-secondary)]"
                  >
                    Scale Y
                  </label>
                  <input
                    id="sy-input"
                    type="number"
                    step={0.1}
                    value={transform.sy}
                    onChange={(e) =>
                      applyTransformUpdate({
                        ...transform,
                        sy: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 font-mono text-xs text-[var(--fg-primary)] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px]">
                  <label
                    htmlFor="opacity-slider"
                    className="font-medium text-[var(--fg-secondary)]"
                  >
                    Linear Opacity
                  </label>
                  <span className="font-mono text-[var(--fg-primary)] tabular-nums">
                    {Math.round(transform.opacity * 100)}%
                  </span>
                </div>
                <input
                  id="opacity-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(transform.opacity * 100)}
                  onChange={(e) =>
                    applyTransformUpdate({
                      ...transform,
                      opacity: Number(e.target.value) / 100,
                    })
                  }
                  className="mt-1.5 w-full accent-[var(--accent-primary)] cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Independent Overlay Controls */}
          <div className="border-t border-[var(--border-subtle)] pt-4">
            <h2 className="font-display text-xs font-bold text-[var(--fg-primary)]">
              Mesh Overlay (Non-Destructive)
            </h2>
            <p className="mt-1 text-[11px] text-[var(--fg-muted)]">
              Rendered after artwork presentation; never affects exported pixels.
            </p>

            <div className="mt-3 space-y-3">
              <div>
                <label
                  htmlFor="overlay-preset-select"
                  className="block text-[11px] font-medium text-[var(--fg-secondary)]"
                >
                  Overlay palette
                </label>
                <select
                  id="overlay-preset-select"
                  value={overlayPresetId}
                  onChange={(e) => setOverlayPresetId(e.target.value)}
                  className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs text-[var(--fg-primary)]"
                >
                  {OVERLAY_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex justify-between text-[11px]">
                  <label
                    htmlFor="overlay-opacity-input"
                    className="font-medium text-[var(--fg-secondary)]"
                  >
                    Overlay opacity
                  </label>
                  <span className="font-mono text-[var(--fg-primary)] tabular-nums">
                    {overlayOpacity}%
                  </span>
                </div>
                <input
                  id="overlay-opacity-input"
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={overlayOpacity}
                  onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                  className="mt-1.5 w-full accent-[var(--accent-primary)] cursor-pointer"
                />
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
