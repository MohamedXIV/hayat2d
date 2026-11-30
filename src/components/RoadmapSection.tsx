import React, { useMemo, useState } from 'react';
import { Search, RotateCcw } from 'lucide-react';
import { RAW_FEATURE_MATRIX_MD, RAW_ROADMAP_MD } from '../data/repoDocs';
import {
  filterFeatures,
  parseFeatureMatrix,
  parseRoadmapSlices,
} from '../utils/docsParser';

const LAYER_FILTERS = [
  'All',
  'Core',
  'Renderer',
  'Studio',
  'Connect',
  'Formats',
  'SDK',
  'Cloud',
];

export const RoadmapSection: React.FC = () => {
  const slices = useMemo(() => parseRoadmapSlices(RAW_ROADMAP_MD), []);
  const features = useMemo(() => parseFeatureMatrix(RAW_FEATURE_MATRIX_MD), []);

  const [selectedLayer, setSelectedLayer] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const filteredFeatures = useMemo(
    () => filterFeatures(features, selectedLayer, searchQuery),
    [features, selectedLayer, searchQuery]
  );

  const hasActiveFilter = selectedLayer !== 'All' || searchQuery.trim() !== '';

  return (
    <div className="space-y-14 pt-8 pb-20 sm:pt-10">
      {/* Header */}
      <div className="border-b border-[var(--border-subtle)] pb-6">
        <div className="text-xs font-medium text-[var(--fg-muted)]">
          Source: docs/ROADMAP.md · docs/FEATURE_MATRIX.md · Status: Planned (Slice 00 foundation)
        </div>
        <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-[var(--fg-primary)]">
          Vertical-Slice Roadmap &amp; Feature Matrix
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--fg-secondary)]">
          Each slice must deliver usable behavior across its architectural
          boundaries with real numeric, visual, or protocol tests. Slice 00
          establishes contracts; Slices 01 through 11 are planned work items.
        </p>
      </div>

      {/* Vertical Slices Table */}
      <section aria-labelledby="slices-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="slices-heading"
            className="font-display text-xl font-bold text-[var(--fg-primary)]"
          >
            Vertical slices (00–11)
          </h2>
          <span className="font-mono text-xs text-[var(--fg-muted)] tabular-nums">
            {slices.length} slices defined
          </span>
        </div>

        <div className="mt-4 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]/60 text-xs font-semibold text-[var(--fg-secondary)]">
                <th scope="col" className="px-4 py-3 w-48">
                  Slice
                </th>
                <th scope="col" className="px-4 py-3">
                  Deliverable
                </th>
                <th scope="col" className="px-4 py-3">
                  Acceptance gate
                </th>
                <th scope="col" className="px-4 py-3 w-28 text-right">
                  Stage
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {slices.map((slice) => {
                const isFoundation = slice.number === '00';
                return (
                  <tr
                    key={slice.number}
                    className="transition-colors hover:bg-[var(--bg-surface-muted)]/40"
                  >
                    <td className="px-4 py-3.5 align-top font-medium text-[var(--fg-primary)]">
                      <span className="mr-2 font-mono text-xs text-[var(--accent-lagoon)] tabular-nums">
                        {slice.number}
                      </span>
                      {slice.name}
                    </td>
                    <td className="px-4 py-3.5 align-top text-[var(--fg-secondary)]">
                      {slice.deliverable}
                    </td>
                    <td className="px-4 py-3.5 align-top text-[var(--fg-muted)]">
                      {slice.acceptanceGate}
                    </td>
                    <td className="px-4 py-3.5 align-top text-right font-mono text-xs tabular-nums">
                      <span
                        className={
                          isFoundation
                            ? 'font-semibold text-[var(--accent-lagoon)]'
                            : 'text-[var(--fg-muted)]'
                        }
                      >
                        {isFoundation ? 'Current' : 'Planned'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Feature Matrix Explorer */}
      <section aria-labelledby="matrix-heading" className="border-t border-[var(--border-subtle)] pt-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2
              id="matrix-heading"
              className="font-display text-xl font-bold text-[var(--fg-primary)]"
            >
              Planned feature matrix
            </h2>
            <p className="mt-1 text-sm text-[var(--fg-secondary)]">
              Filter capabilities by architectural layer or search across slices
              and evidence gates.
            </p>
          </div>
          <p
            data-testid="feature-count"
            className="font-mono text-xs text-[var(--fg-muted)] tabular-nums"
          >
            Showing {filteredFeatures.length} of {features.length} planned
            capabilities
          </p>
        </div>

        {/* Filter Controls */}
        <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="group"
            aria-label="Filter features by layer"
            className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
          >
            {LAYER_FILTERS.map((layer) => {
              const active = selectedLayer === layer;
              return (
                <button
                  key={layer}
                  type="button"
                  onClick={() => setSelectedLayer(layer)}
                  aria-pressed={active}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                      : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {layer}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-72">
              <label htmlFor="feature-search" className="sr-only">
                Search planned capabilities
              </label>
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]"
                aria-hidden="true"
              />
              <input
                id="feature-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search capabilities, slices, evidence..."
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 pr-3 pl-9 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] focus:border-[var(--focus-ring)] focus:outline-none"
              />
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSelectedLayer('All');
                  setSearchQuery('');
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--fg-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--fg-primary)] whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Results Table or Empty State */}
        {filteredFeatures.length === 0 ? (
          <div className="mt-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center">
            <p className="font-display text-base font-semibold text-[var(--fg-primary)]">
              No planned capabilities match this filter
            </p>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">
              Try clearing your search query or switching back to all
              architectural layers.
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedLayer('All');
                setSearchQuery('');
              }}
              className="mt-4 rounded-md bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]/60 text-xs font-semibold text-[var(--fg-secondary)]">
                  <th scope="col" className="px-4 py-3">
                    Capability
                  </th>
                  <th scope="col" className="px-4 py-3 w-48">
                    Primary layer
                  </th>
                  <th scope="col" className="px-4 py-3 w-28">
                    Target slice
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Required evidence
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredFeatures.map((row) => (
                  <tr
                    key={row.capability}
                    className="transition-colors hover:bg-[var(--bg-surface-muted)]/40"
                  >
                    <td className="px-4 py-3 align-top font-medium text-[var(--fg-primary)]">
                      {row.capability}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-[var(--fg-secondary)]">
                      {row.primaryLayer}
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-xs text-[var(--accent-lagoon)] tabular-nums">
                      {row.targetSlice}
                    </td>
                    <td className="px-4 py-3 align-top text-xs leading-relaxed text-[var(--fg-muted)]">
                      {row.evidence}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
