import React from 'react';
import { ArrowRight, Moon, Sun } from 'lucide-react';
import { REPO_BANNER_URL } from '../data/repoDocs';
import type { NavSection } from './TopNav';

interface OverviewSectionProps {
  theme: 'dark' | 'light';
  onToggleTheme: (next: 'dark' | 'light') => void;
  onNavigate: (section: NavSection, docId?: string) => void;
}

const WORKFLOW_PILLARS = [
  {
    index: '01',
    name: 'Studio',
    layer: 'apps/studio · Next.js + Babylon.js',
    description:
      'A browser-first creative workspace for meshes, deformers, rigging, physics, expressions, and animation — calm chrome that keeps artwork center stage.',
    docId: 'design-language',
    docLabel: 'Design constitution',
  },
  {
    index: '02',
    name: 'Core & SDK',
    layer: 'crates/hayat-core · Pure Rust + WASM',
    description:
      'A headless, renderer-independent Rust runtime producing deterministic draw lists, compiled to native and WebAssembly with a TypeScript SDK.',
    docId: 'engine-contract',
    docLabel: 'Engine contract',
  },
  {
    index: '03',
    name: 'Connect',
    layer: 'packages/mcp-server · Local & Remote MCP',
    description:
      'Shared validated command execution so an authorized external AI agent can inspect, edit, and validate the same project as a human with full undo support.',
    docId: 'architecture',
    docLabel: 'Architecture spec',
  },
];

const CORE_BELIEFS = [
  {
    title: 'Local first',
    body: 'Create, save, and export without a mandatory account, internet connection, or cloud subscription once local resources are available.',
  },
  {
    title: 'Open by design',
    body: 'BSD-2-Clause licensed codebase, documented native formats independent of vendor lock-in, and an explicit self-hosting path.',
  },
  {
    title: 'AI-native, not AI-dependent',
    body: 'Humans and authorized agents share the exact same validated command pipeline; the editor works completely without an AI subscription.',
  },
  {
    title: 'Pay for infrastructure, not creative freedom',
    body: 'Optional hosted storage and cloud sync quotas fund hosted operation — never locked rigging tools or watermarked exports.',
  },
  {
    title: 'Build real things',
    body: 'Every vertical slice must prove real engine, renderer, or protocol behavior through verifiable tests rather than mock simulations.',
  },
  {
    title: 'Explicit compatibility boundaries',
    body: 'INP1/INP2 and PSD adapters live outside the core model and report unsupported or lossy fields explicitly instead of dropping data silently.',
  },
];

const ARCHITECTURE_LAYERS = [
  {
    tier: 'Clients',
    nodes: ['Studio (React + Babylon.js)', 'Connect (Local & Remote MCP)'],
    detail: 'Human UI and authorized agents submit identical typed commands.',
  },
  {
    tier: 'Command & SDK Boundary',
    nodes: ['Shared Command API', 'TypeScript SDK / Native Adapter'],
    detail: 'Atomic transactions, revision preconditions, idempotency, and undo semantics.',
  },
  {
    tier: 'Canonical Engine',
    nodes: ['Pure Rust Core (Native & WASM)', 'Format Adapters (Native, PSD, INP)'],
    detail: 'Owns scene graph, interpolation, deformation, physics, and validation.',
  },
  {
    tier: 'Output & Persistence',
    nodes: ['Renderer-Neutral Draw List', 'Local IndexedDB / OPFS', 'Optional Convex + R2'],
    detail: 'WebGL2 renderer consumes draw lists without duplicating math; cloud sync is optional.',
  },
];

export const OverviewSection: React.FC<OverviewSectionProps> = ({
  theme,
  onToggleTheme,
  onNavigate,
}) => {
  return (
    <div className="space-y-16 pb-20">
      {/* Expressive Brand Hero */}
      <section aria-labelledby="hero-heading" className="pt-8 sm:pt-12">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-[var(--fg-muted)]">
            <span>Status: Foundation / pre-alpha</span>
            <span aria-hidden="true">·</span>
            <span>License: BSD-2-Clause</span>
            <span aria-hidden="true">·</span>
            <span>Target Core: Rust &amp; WebAssembly</span>
          </div>

          <div
            role="group"
            aria-label="Theme selection"
            className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
          >
            <button
              type="button"
              onClick={() => onToggleTheme('dark')}
              aria-pressed={theme === 'dark'}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                theme === 'dark'
                  ? 'bg-[var(--bg-surface-muted)] text-[var(--fg-primary)]'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              Dark
            </button>
            <button
              type="button"
              onClick={() => onToggleTheme('light')}
              aria-pressed={theme === 'light'}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                theme === 'light'
                  ? 'bg-[var(--bg-surface-muted)] text-[var(--fg-primary)]'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              Light
            </button>
          </div>
        </div>

        {/* Full uncropped official 3:1 coral reef banner */}
        <figure className="mt-6 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[#0B1534]">
          <img
            src={REPO_BANNER_URL}
            alt="Hayat2D coral identity — warm and cool coral branches, a rigging mesh, control nodes, and movement curves on a deep ocean background"
            referrerPolicy="no-referrer"
            className="block w-full h-auto"
          />
        </figure>

        {/* Non-redundant 2-column foundation summary strip */}
        <div className="mt-8 grid items-stretch gap-8 lg:grid-cols-12">
          <div className="flex flex-col justify-between lg:col-span-7">
            <div>
              <h1
                id="hero-heading"
                className="font-display text-2xl font-extrabold tracking-tight text-[var(--fg-primary)] sm:text-3xl [text-wrap:balance]"
              >
                Foundation &amp; architecture workspace for Hayat2D.
              </h1>
              <p className="mt-3 text-base leading-relaxed text-[var(--fg-secondary)]">
                <strong className="font-semibold text-[var(--fg-primary)]">
                  Hayat (حياة) means life.
                </strong>{' '}
                Hayat2D turns layered illustrations into expressive, interactive
                characters without tying creative freedom to a subscription or a
                proprietary cloud.
              </p>
              <p className="mt-2.5 text-sm leading-relaxed text-[var(--fg-muted)]">
                This repository currently defines Slice 00 (foundation). Explore
                the vertical-slice roadmap, validate Living Coral WCAG 2.2 AA
                contrast tokens, and browse all 12 source specifications below.
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('roadmap')}
                className="inline-flex items-center gap-2 rounded-md bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] whitespace-nowrap cursor-pointer"
              >
                Explore Roadmap
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('design')}
                className="inline-flex items-center gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-surface-muted)] whitespace-nowrap cursor-pointer"
              >
                Living Coral Contrast Lab
              </button>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-5">
            <div className="text-xs font-semibold text-[var(--fg-muted)]">
              Repository snapshot
            </div>
            <dl className="mt-3 divide-y divide-[var(--border-subtle)] text-sm">
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="text-[var(--fg-muted)]">Current slice</dt>
                <dd className="font-mono text-xs font-semibold text-[var(--accent-lagoon)] tabular-nums">
                  00 · Foundation
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="text-[var(--fg-muted)]">Next milestone</dt>
                <dd className="text-right font-medium text-[var(--fg-primary)]">
                  01 · First living mesh
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="text-[var(--fg-muted)]">Planned slices</dt>
                <dd className="font-mono text-xs text-[var(--fg-primary)] tabular-nums">
                  12 vertical slices
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="text-[var(--fg-muted)]">Design palette</dt>
                <dd className="font-mono text-xs text-[var(--fg-primary)] tabular-nums">
                  12 swatches (v0.1)
                </dd>
              </div>
            </dl>
            <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
              <button
                type="button"
                onClick={() => onNavigate('docs', 'readme')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-azure)] hover:underline cursor-pointer"
              >
                Read README.md and 11 specs
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Three Workflow Pillars */}
      <section aria-labelledby="pillars-heading" className="border-t border-[var(--border-subtle)] pt-12">
        <div className="max-w-2xl">
          <h2
            id="pillars-heading"
            className="font-display text-2xl font-bold tracking-tight text-[var(--fg-primary)]"
          >
            One creative workflow, three ways to use it
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--fg-secondary)]">
            Every surface connects to the same headless Rust core so human
            edits, game runtimes, and external MCP agents stay consistent.
          </p>
        </div>

        <div className="mt-8 grid gap-8 md:grid-cols-3">
          {WORKFLOW_PILLARS.map((pillar) => (
            <div
              key={pillar.name}
              className="flex flex-col justify-between border-t border-[var(--border-subtle)] pt-5"
            >
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-lg font-bold text-[var(--fg-primary)]">
                    <span className="mr-2 font-mono text-xs font-medium text-[var(--accent-lagoon)] tabular-nums">
                      {pillar.index}.
                    </span>
                    {pillar.name}
                  </h3>
                </div>
                <p className="mt-1 font-mono text-xs text-[var(--fg-muted)]">
                  {pillar.layer}
                </p>
                <p className="mt-3 text-sm leading-relaxed text-[var(--fg-secondary)]">
                  {pillar.description}
                </p>
              </div>

              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => onNavigate('docs', pillar.docId)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-azure)] hover:underline cursor-pointer"
                >
                  Read {pillar.docLabel}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Architecture Dependency Flow */}
      <section aria-labelledby="arch-heading" className="border-t border-[var(--border-subtle)] pt-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h2
              id="arch-heading"
              className="font-display text-2xl font-bold tracking-tight text-[var(--fg-primary)]"
            >
              Architecture dependency direction
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--fg-secondary)]">
              The Rust core owns mathematical evaluation and scene semantics.
              Renderers consume draw lists without reimplementing deformation,
              and cloud services remain optional infrastructure.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('docs', 'architecture')}
            className="text-xs font-semibold text-[var(--accent-azure)] hover:underline whitespace-nowrap cursor-pointer"
          >
            Full docs/ARCHITECTURE.md →
          </button>
        </div>

        <div className="mt-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="divide-y divide-[var(--border-subtle)]">
            {ARCHITECTURE_LAYERS.map((layer, idx) => (
              <div
                key={layer.tier}
                className="grid gap-4 p-5 md:grid-cols-12 md:items-center"
              >
                <div className="md:col-span-3">
                  <span className="font-mono text-xs text-[var(--fg-muted)] tabular-nums">
                    0{idx + 1} · Layer
                  </span>
                  <h3 className="mt-0.5 font-display text-sm font-bold text-[var(--fg-primary)]">
                    {layer.tier}
                  </h3>
                </div>
                <div className="md:col-span-5">
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm font-medium text-[var(--fg-primary)]">
                    {layer.nodes.map((node, nodeIdx) => (
                      <span key={node} className="inline-flex items-center gap-2">
                        {nodeIdx > 0 && (
                          <span aria-hidden="true" className="text-[var(--fg-muted)]">
                            /
                          </span>
                        )}
                        <span>{node}</span>
                      </span>
                    ))}
                  </div>
                </div>
                <div className="text-xs leading-relaxed text-[var(--fg-muted)] md:col-span-4">
                  {layer.detail}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Core Beliefs */}
      <section aria-labelledby="beliefs-heading" className="border-t border-[var(--border-subtle)] pt-12">
        <div className="max-w-2xl">
          <h2
            id="beliefs-heading"
            className="font-display text-2xl font-bold tracking-tight text-[var(--fg-primary)]"
          >
            Engineering &amp; product principles
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--fg-secondary)]">
            Non-negotiable boundaries captured in{' '}
            <code className="font-mono text-xs text-[var(--fg-primary)]">README.md</code>,{' '}
            <code className="font-mono text-xs text-[var(--fg-primary)]">docs/VISION.md</code>,
            and{' '}
            <code className="font-mono text-xs text-[var(--fg-primary)]">AGENTS.md</code>.
          </p>
        </div>

        <div className="mt-8 grid gap-x-10 gap-y-7 md:grid-cols-2 lg:grid-cols-3">
          {CORE_BELIEFS.map((belief) => (
            <div key={belief.title}>
              <h3 className="font-display text-base font-bold text-[var(--fg-primary)]">
                {belief.title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--fg-secondary)]">
                {belief.body}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
