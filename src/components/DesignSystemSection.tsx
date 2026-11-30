import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  Moon,
  Sun,
  XCircle,
} from 'lucide-react';
import { LIVING_CORAL_PALETTE } from '../data/repoDocs';
import {
  evaluateTokenPairs,
  evaluateWcag,
  type SemanticTokenPair,
} from '../utils/contrast';

interface DesignSystemSectionProps {
  theme: 'dark' | 'light';
  onToggleTheme: (next: 'dark' | 'light') => void;
}

interface SwatchMeta {
  key: keyof typeof LIVING_CORAL_PALETTE.colors;
  name: string;
  role: string;
}

const SWATCH_ROLES: SwatchMeta[] = [
  { key: 'deepOcean', name: 'Deep Ocean', role: 'Brand dark background, dark theme foundation' },
  { key: 'reefBlue', name: 'Reef Blue', role: 'Secondary brand surface / illustration' },
  { key: 'coral', name: 'Coral', role: 'Primary expressive brand accent' },
  { key: 'flamingo', name: 'Flamingo', role: 'Creative emphasis, illustration' },
  { key: 'sunset', name: 'Sunset', role: 'Warm secondary accent' },
  { key: 'sunlight', name: 'Sunlight', role: 'Highlights and keyframe accent candidate' },
  { key: 'lagoon', name: 'Lagoon', role: 'Active interaction / focus accent candidate' },
  { key: 'turquoise', name: 'Turquoise', role: 'Positive secondary accent, reef illustration' },
  { key: 'orchid', name: 'Orchid', role: 'Deformer / rigging family candidate' },
  { key: 'azure', name: 'Azure', role: 'Information and secondary controls candidate' },
  { key: 'seaFoam', name: 'Sea Foam', role: 'Light brand background / dark text foreground' },
  { key: 'ink', name: 'Ink', role: 'Light-mode foreground' },
];

const SEMANTIC_PAIRS_DARK: SemanticTokenPair[] = [
  {
    id: 'd-body',
    label: 'Primary text / Canvas',
    usage: 'Dark workspace body & headings',
    foregroundName: 'Sea Foam',
    foregroundHex: '#F2F7FC',
    backgroundName: 'Deep Ocean',
    backgroundHex: '#0B1534',
    requirement: 'normal',
  },
  {
    id: 'd-muted',
    label: 'Muted text / Surface',
    usage: 'Inspector labels & metadata',
    foregroundName: 'Muted Mist',
    foregroundHex: '#93AED2',
    backgroundName: 'Ocean Surface',
    backgroundHex: '#111F47',
    requirement: 'normal',
  },
  {
    id: 'd-primary-btn',
    label: 'Primary button text',
    usage: 'Coral CTA button label',
    foregroundName: 'Deep Ocean',
    foregroundHex: '#0B1534',
    backgroundName: 'Coral',
    backgroundHex: '#FF6B78',
    requirement: 'normal',
  },
  {
    id: 'd-lagoon',
    label: 'Focus & active accent',
    usage: 'Focus ring & active selection text',
    foregroundName: 'Lagoon',
    foregroundHex: '#38D9D2',
    backgroundName: 'Deep Ocean',
    backgroundHex: '#0B1534',
    requirement: 'normal',
  },
  {
    id: 'd-orchid',
    label: 'Deformer family text',
    usage: 'Rigging inspector labels',
    foregroundName: 'Light Orchid',
    foregroundHex: '#B595F8',
    backgroundName: 'Ocean Surface',
    backgroundHex: '#111F47',
    requirement: 'normal',
  },
];

const SEMANTIC_PAIRS_LIGHT: SemanticTokenPair[] = [
  {
    id: 'l-body',
    label: 'Primary text / Canvas',
    usage: 'Light workspace body & headings',
    foregroundName: 'Ink',
    foregroundHex: '#16213D',
    backgroundName: 'Sea Foam',
    backgroundHex: '#F2F7FC',
    requirement: 'normal',
  },
  {
    id: 'l-muted',
    label: 'Muted text / Surface',
    usage: 'Inspector labels & metadata',
    foregroundName: 'Muted Ink',
    foregroundHex: '#506180',
    backgroundName: 'White Surface',
    backgroundHex: '#FFFFFF',
    requirement: 'normal',
  },
  {
    id: 'l-primary-btn',
    label: 'Primary button text',
    usage: 'Accessible Crimson Coral CTA',
    foregroundName: 'White',
    foregroundHex: '#FFFFFF',
    backgroundName: 'Accessible Coral',
    backgroundHex: '#C82D44',
    requirement: 'normal',
  },
  {
    id: 'l-lagoon',
    label: 'Active accent text',
    usage: 'Light-mode active indicator',
    foregroundName: 'Deep Lagoon',
    foregroundHex: '#0C7C75',
    backgroundName: 'Sea Foam',
    backgroundHex: '#F2F7FC',
    requirement: 'normal',
  },
  {
    id: 'l-orchid',
    label: 'Deformer family text',
    usage: 'Rigging inspector labels',
    foregroundName: 'Deep Orchid',
    foregroundHex: '#693EC4',
    backgroundName: 'White Surface',
    backgroundHex: '#FFFFFF',
    requirement: 'normal',
  },
];

const CHECKER_OPTIONS = [
  ...SWATCH_ROLES.map((item) => ({
    label: `${item.name} (${LIVING_CORAL_PALETTE.colors[item.key]})`,
    hex: LIVING_CORAL_PALETTE.colors[item.key],
    name: item.name,
  })),
  { label: 'White Surface (#FFFFFF)', hex: '#FFFFFF', name: 'White Surface' },
  { label: 'Ocean Surface (#111F47)', hex: '#111F47', name: 'Ocean Surface' },
  { label: 'Accessible Coral (#C82D44)', hex: '#C82D44', name: 'Accessible Coral' },
  { label: 'Deep Lagoon (#0C7C75)', hex: '#0C7C75', name: 'Deep Lagoon' },
];

type CanvasBackdrop = 'dark-neutral' | 'light-neutral' | 'checker-dark' | 'checker-light';
type OverlayPaletteKey = 'lagoon' | 'sunlight' | 'orchid' | 'coral';

const OVERLAY_PALETTES: Record<
  OverlayPaletteKey,
  { label: string; edge: string; vertex: string; deformer: string; selection: string }
> = {
  lagoon: {
    label: 'Lagoon / Sunlight',
    edge: '#38D9D2',
    vertex: '#F2F7FC',
    deformer: '#FFD166',
    selection: '#FF6B78',
  },
  sunlight: {
    label: 'Sunlight / Azure',
    edge: '#FFD166',
    vertex: '#0B1534',
    deformer: '#4A9DFF',
    selection: '#38D9D2',
  },
  orchid: {
    label: 'Orchid / Lagoon',
    edge: '#9B72F2',
    vertex: '#F2F7FC',
    deformer: '#38D9D2',
    selection: '#FFD166',
  },
  coral: {
    label: 'Coral / Ink',
    edge: '#C82D44',
    vertex: '#FFFFFF',
    deformer: '#1864C7',
    selection: '#0C7C75',
  },
};

export const DesignSystemSection: React.FC<DesignSystemSectionProps> = ({
  theme,
  onToggleTheme,
}) => {
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [fgHex, setFgHex] = useState<string>('#F2F7FC');
  const [bgHex, setBgHex] = useState<string>('#0B1534');

  // Overlay sandbox controls
  const [backdrop, setBackdrop] = useState<CanvasBackdrop>('checker-dark');
  const [overlayKey, setOverlayKey] = useState<OverlayPaletteKey>('lagoon');
  const [overlayOpacity, setOverlayOpacity] = useState<number>(85);
  const [showMesh, setShowMesh] = useState<boolean>(true);
  const [showVertices, setShowVertices] = useState<boolean>(true);
  const [showDeformer, setShowDeformer] = useState<boolean>(true);
  const [selectedNodeId, setSelectedNodeId] = useState<'center' | 'crown' | 'base'>('center');

  const activeAuditPairs = useMemo(
    () =>
      evaluateTokenPairs(
        theme === 'dark' ? SEMANTIC_PAIRS_DARK : SEMANTIC_PAIRS_LIGHT
      ),
    [theme]
  );

  const customEval = useMemo(() => evaluateWcag(fgHex, bgHex), [fgHex, bgHex]);
  const overlayColors = OVERLAY_PALETTES[overlayKey];

  const handleCopyHex = async (hex: string) => {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(hex);
      }
      setCopiedHex(hex);
      window.setTimeout(() => {
        setCopiedHex((prev) => (prev === hex ? null : prev));
      }, 1500);
    } catch {
      setCopiedHex(hex);
    }
  };

  const canvasClass =
    backdrop === 'dark-neutral'
      ? 'bg-[#161B26]'
      : backdrop === 'light-neutral'
        ? 'bg-[#EDF2F7]'
        : backdrop === 'checker-dark'
          ? 'canvas-checkerboard-dark'
          : 'canvas-checkerboard-light';

  const selectedCoords =
    selectedNodeId === 'center'
      ? { x: 245, y: 175, label: 'Node: Coral Trunk Pivot' }
      : selectedNodeId === 'crown'
        ? { x: 268, y: 112, label: 'Node: Upper Branch Tip' }
        : { x: 218, y: 248, label: 'Node: Reef Anchor Base' };

  return (
    <div className="space-y-16 pt-8 pb-20 sm:pt-10">
      {/* Header + Theme Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="max-w-2xl">
          <div className="text-xs font-medium text-[var(--fg-muted)]">
            Source: docs/DESIGN_LANGUAGE.md · docs/design/palette.json (v
            {LIVING_CORAL_PALETTE.version})
          </div>
          <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-[var(--fg-primary)]">
            Living Coral Design System &amp; Contrast Lab
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--fg-secondary)]">
            The brand is a coral reef; the workspace is the instrument used to
            create one. Validate real WCAG 2.2 AA contrast pairings and inspect
            overlay legibility across neutral and checkerboard canvases.
          </p>
        </div>

        <div
          role="group"
          aria-label="Preview application theme"
          className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
        >
          <button
            type="button"
            onClick={() => onToggleTheme('dark')}
            aria-pressed={theme === 'dark'}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              theme === 'dark'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            Dark (Deep Ocean)
          </button>
          <button
            type="button"
            onClick={() => onToggleTheme('light')}
            aria-pressed={theme === 'light'}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              theme === 'light'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <Sun className="h-3.5 w-3.5" aria-hidden="true" />
            Light (Sea Foam)
          </button>
        </div>
      </div>

      {/* Provisional Palette Swatches */}
      <section aria-labelledby="palette-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="palette-heading"
            className="font-display text-xl font-bold text-[var(--fg-primary)]"
          >
            Foundation swatches ({SWATCH_ROLES.length})
          </h2>
          <p className="text-xs text-[var(--fg-muted)]">
            Loaded directly from{' '}
            <code className="font-mono">docs/design/palette.json</code>
          </p>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SWATCH_ROLES.map((swatch) => {
            const hex = LIVING_CORAL_PALETTE.colors[swatch.key];
            const isCopied = copiedHex === hex;
            return (
              <div
                key={swatch.key}
                className="flex flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
              >
                <div
                  className="h-16 w-full border-b border-[var(--border-subtle)]"
                  style={{ backgroundColor: hex }}
                  aria-hidden="true"
                />
                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-bold text-[var(--fg-primary)]">
                        {swatch.name}
                      </h3>
                      <button
                        type="button"
                        onClick={() => handleCopyHex(hex)}
                        aria-label={`Copy hex ${hex} for ${swatch.name}`}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-xs text-[var(--fg-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--fg-primary)] tabular-nums cursor-pointer"
                      >
                        {isCopied ? (
                          <>
                            <Check className="h-3 w-3 text-[var(--semantic-success)]" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            {hex}
                            <Copy className="h-3 w-3 opacity-70" aria-hidden="true" />
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--fg-muted)]">
                      {swatch.role}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Live WCAG 2.2 AA Audit + Interactive Pairing Checker */}
      <section
        aria-labelledby="wcag-heading"
        className="border-t border-[var(--border-subtle)] pt-12"
      >
        <div className="max-w-3xl">
          <h2
            id="wcag-heading"
            className="font-display text-xl font-bold text-[var(--fg-primary)]"
          >
            WCAG 2.2 AA semantic contrast verification
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--fg-secondary)]">
            Computed live using W3C relative luminance. Notice why brand Coral (
            <code className="font-mono text-xs">#FF6B78</code>) works on Deep
            Ocean dark surfaces but maps to Accessible Coral (
            <code className="font-mono text-xs">#C82D44</code>) for light-theme
            controls.
          </p>
        </div>

        <div className="mt-6 grid gap-8 lg:grid-cols-12">
          {/* Active Theme Semantic Audit Table */}
          <div className="lg:col-span-7">
            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]/60 text-xs font-semibold text-[var(--fg-secondary)]">
                    <th scope="col" className="px-4 py-3">
                      {theme === 'dark' ? 'Dark' : 'Light'} semantic pairing
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Sample
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Ratio
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {activeAuditPairs.map((pair) => (
                    <tr key={pair.id}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[var(--fg-primary)]">
                          {pair.label}
                        </div>
                        <div className="font-mono text-xs text-[var(--fg-muted)] tabular-nums">
                          {pair.foregroundHex} on {pair.backgroundHex}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className="inline-block rounded border border-black/10 px-2.5 py-1 text-xs font-semibold"
                          style={{
                            color: pair.foregroundHex,
                            backgroundColor: pair.backgroundHex,
                          }}
                        >
                          Aa 123
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[var(--fg-primary)] tabular-nums">
                        {pair.evaluation.formattedRatio}
                      </td>
                      <td className="px-4 py-3 text-right text-xs font-semibold whitespace-nowrap">
                        {pair.passesRequirement ? (
                          <span className="inline-flex items-center gap-1 text-[var(--semantic-success)]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Pass · {pair.evaluation.gradeLabel}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[var(--semantic-destructive)]">
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            Fail · {pair.evaluation.gradeLabel}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Interactive Custom Pairing Checker */}
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-[var(--fg-primary)]">
                Interactive pairing checker
              </h3>
              <button
                type="button"
                onClick={() => {
                  setFgHex(bgHex);
                  setBgHex(fgHex);
                }}
                aria-label="Swap colors"
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--fg-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                Swap
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="wcag-fg-select"
                  className="block text-xs font-medium text-[var(--fg-secondary)]"
                >
                  Foreground color
                </label>
                <select
                  id="wcag-fg-select"
                  value={fgHex}
                  onChange={(e) => setFgHex(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs text-[var(--fg-primary)]"
                >
                  {CHECKER_OPTIONS.map((opt) => (
                    <option key={`fg-${opt.hex}`} value={opt.hex}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="wcag-bg-select"
                  className="block text-xs font-medium text-[var(--fg-secondary)]"
                >
                  Background color
                </label>
                <select
                  id="wcag-bg-select"
                  value={bgHex}
                  onChange={(e) => setBgHex(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs text-[var(--fg-primary)]"
                >
                  {CHECKER_OPTIONS.map((opt) => (
                    <option key={`bg-${opt.hex}`} value={opt.hex}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Live Preview Box */}
            <div
              className="mt-4 rounded-md border border-[var(--border-subtle)] p-4"
              style={{ backgroundColor: bgHex, color: fgHex }}
            >
              <div className="font-display text-lg font-bold">
                Bring your art to life.
              </div>
              <p className="mt-1 text-xs leading-relaxed">
                Normal body text (12px–16px) requires at least 4.50:1 contrast
                for WCAG 2.2 AA compliance.
              </p>
            </div>

            {/* Verdict Row */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
              <div>
                <div className="text-xs text-[var(--fg-muted)]">Contrast ratio</div>
                <div
                  data-testid="custom-contrast-ratio"
                  className="font-mono text-xl font-bold text-[var(--fg-primary)] tabular-nums"
                >
                  {customEval.formattedRatio}
                </div>
              </div>

              <div className="space-y-1 text-right text-xs font-medium">
                <div
                  className={
                    customEval.aaNormal
                      ? 'text-[var(--semantic-success)]'
                      : 'text-[var(--semantic-destructive)]'
                  }
                >
                  Normal text (4.5:1): {customEval.aaNormal ? 'Pass' : 'Fail'}
                </div>
                <div
                  className={
                    customEval.aaLarge
                      ? 'text-[var(--semantic-success)]'
                      : 'text-[var(--semantic-destructive)]'
                  }
                >
                  Large / UI (3.0:1): {customEval.aaLarge ? 'Pass' : 'Fail'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Studio Overlay Contrast Sandbox */}
      <section
        aria-labelledby="sandbox-heading"
        className="border-t border-[var(--border-subtle)] pt-12"
      >
        <div className="max-w-3xl">
          <div className="text-xs font-medium text-[var(--fg-muted)]">
            Visual token &amp; overlay contrast sandbox · Static SVG preview (not
            a Rust/WASM runtime)
          </div>
          <h2
            id="sandbox-heading"
            className="mt-1 font-display text-xl font-bold text-[var(--fg-primary)]"
          >
            Studio mesh &amp; rig overlay legibility test
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--fg-secondary)]">
            Per <code className="font-mono text-xs">docs/DESIGN_LANGUAGE.md</code>{' '}
            §3, overlay colors stay independent of UI chrome so mesh edges,
            control vertices, and selection shapes remain clear on any artwork
            or canvas backdrop.
          </p>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          {/* Controls Panel */}
          <div className="space-y-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-4">
            <div>
              <span className="block text-xs font-semibold text-[var(--fg-primary)]">
                Canvas backdrop
              </span>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['checker-dark', 'Checker Dark'],
                    ['checker-light', 'Checker Light'],
                    ['dark-neutral', 'Neutral Dark'],
                    ['light-neutral', 'Neutral Light'],
                  ] as [CanvasBackdrop, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setBackdrop(id)}
                    aria-pressed={backdrop === id}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      backdrop === id
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="overlay-palette-select"
                className="block text-xs font-semibold text-[var(--fg-primary)]"
              >
                Overlay accent preset
              </label>
              <select
                id="overlay-palette-select"
                value={overlayKey}
                onChange={(e) => setOverlayKey(e.target.value as OverlayPaletteKey)}
                className="mt-1.5 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs text-[var(--fg-primary)]"
              >
                {Object.entries(OVERLAY_PALETTES).map(([key, val]) => (
                  <option key={key} value={key}>
                    {val.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="overlay-opacity-slider"
                  className="font-semibold text-[var(--fg-primary)]"
                >
                  Overlay opacity
                </label>
                <span className="font-mono text-[var(--fg-muted)] tabular-nums">
                  {overlayOpacity}%
                </span>
              </div>
              <input
                id="overlay-opacity-slider"
                type="range"
                min={20}
                max={100}
                step={5}
                value={overlayOpacity}
                onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                className="mt-2 w-full accent-[var(--accent-primary)] cursor-pointer"
              />
            </div>

            <fieldset className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
              <legend className="text-xs font-semibold text-[var(--fg-primary)]">
                Visible overlay layers
              </legend>
              <label className="flex items-center gap-2 text-xs text-[var(--fg-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showMesh}
                  onChange={(e) => setShowMesh(e.target.checked)}
                  className="accent-[var(--accent-primary)]"
                />
                Mesh triangulation edges
              </label>
              <label className="flex items-center gap-2 text-xs text-[var(--fg-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showVertices}
                  onChange={(e) => setShowVertices(e.target.checked)}
                  className="accent-[var(--accent-primary)]"
                />
                Control vertices (outline + fill)
              </label>
              <label className="flex items-center gap-2 text-xs text-[var(--fg-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showDeformer}
                  onChange={(e) => setShowDeformer(e.target.checked)}
                  className="accent-[var(--accent-primary)]"
                />
                Dashed warp deformer cage
              </label>
            </fieldset>

            <div className="border-t border-[var(--border-subtle)] pt-4">
              <span className="block text-xs font-semibold text-[var(--fg-primary)]">
                Selected node (shape + outline)
              </span>
              <div className="mt-2 flex gap-1.5">
                {(
                  [
                    ['crown', 'Crown'],
                    ['center', 'Trunk'],
                    ['base', 'Base'],
                  ] as ['crown' | 'center' | 'base', string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSelectedNodeId(id)}
                    aria-pressed={selectedNodeId === id}
                    className={`flex-1 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      selectedNodeId === id
                        ? 'border-[var(--accent-primary)] bg-[var(--bg-surface-muted)] text-[var(--fg-primary)]'
                        : 'border-[var(--border-subtle)] text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Neutral Viewport Stage */}
          <div className="flex flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-8">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5 text-xs">
              <span className="font-medium text-[var(--fg-primary)]">
                {selectedCoords.label}
              </span>
              <span className="font-mono text-[var(--fg-muted)] tabular-nums">
                Opacity {overlayOpacity}% · Backdrop: {backdrop}
              </span>
            </div>

            <div
              data-testid="overlay-sandbox-canvas"
              className={`relative flex min-h-[340px] flex-1 items-center justify-center p-6 ${canvasClass}`}
            >
              <svg
                viewBox="0 0 480 340"
                role="img"
                aria-label="Sample coral illustration with adjustable rigging mesh, vertices, and deformer overlay"
                className="h-full max-h-[320px] w-full max-w-[460px]"
              >
                <defs>
                  <linearGradient id="sandbox-coral-fill" x1="0" y1="1" x2="1" y2="0">
                    <stop offset="0%" stopColor="#F44BA3" />
                    <stop offset="50%" stopColor="#FF6B78" />
                    <stop offset="100%" stopColor="#FFD166" />
                  </linearGradient>
                </defs>

                {/* Sample Coral Artwork */}
                <path
                  d="M190 296 Q168 248 184 186 Q155 164 138 134 Q126 112 140 100 Q154 92 168 118 L200 146 Q204 98 190 70 Q186 52 200 46 Q216 42 224 72 L238 120 Q258 88 264 48 Q268 28 286 36 Q298 42 294 68 L274 140 Q312 124 334 94 Q348 76 360 88 Q370 100 356 122 L304 176 Q342 172 374 148 Q390 138 398 150 Q408 164 386 182 L316 218 Q294 258 302 296 Z"
                  fill="url(#sandbox-coral-fill)"
                  stroke="#16213D"
                  strokeOpacity="0.22"
                  strokeWidth="1.5"
                />

                {/* Overlay Layer */}
                <g style={{ opacity: overlayOpacity / 100 }}>
                  {showDeformer && (
                    <polygon
                      points="126,34 406,44 388,302 152,302"
                      fill="none"
                      stroke={overlayColors.deformer}
                      strokeWidth="2"
                      strokeDasharray="7 5"
                    />
                  )}

                  {showMesh && (
                    <g
                      stroke={overlayColors.edge}
                      strokeWidth="1.5"
                      fill="none"
                    >
                      <path d="M140 100 L200 146 L200 46 L238 120 L286 36 L274 140 L360 88 L304 176 L398 150 L316 218 L302 296 L218 248 L190 296 L184 186 L200 146" />
                      <path d="M184 186 L245 175 L200 146 M238 120 L245 175 L274 140 M245 175 L304 176 M245 175 L316 218 M245 175 L218 248 M218 248 L302 296" />
                    </g>
                  )}

                  {showVertices && (
                    <g stroke={overlayColors.edge} strokeWidth="2" fill={overlayColors.vertex}>
                      <circle cx="200" cy="146" r="4.5" />
                      <circle cx="238" cy="120" r="4.5" />
                      <circle cx="274" cy="140" r="4.5" />
                      <circle cx="304" cy="176" r="4.5" />
                      <circle cx="184" cy="186" r="4.5" />
                      <circle cx="245" cy="175" r="5.5" />
                      <circle cx="316" cy="218" r="4.5" />
                      <circle cx="218" cy="248" r="5" />
                      <circle cx="268" cy="112" r="4.5" />
                    </g>
                  )}

                  {/* Selected Node: Distinct diamond + double ring (shape + outline, not hue alone) */}
                  <g transform={`translate(${selectedCoords.x}, ${selectedCoords.y})`}>
                    <circle
                      r="14"
                      fill="none"
                      stroke={overlayColors.selection}
                      strokeWidth="2.2"
                      strokeDasharray="4 3"
                    />
                    <rect
                      x="-6"
                      y="-6"
                      width="12"
                      height="12"
                      transform="rotate(45)"
                      fill={overlayColors.selection}
                      stroke={overlayColors.vertex}
                      strokeWidth="2"
                    />
                  </g>
                </g>
              </svg>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
