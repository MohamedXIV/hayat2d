'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  Blend,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FolderTree,
  Hexagon,
  ImagePlus,
  Scissors,
} from 'lucide-react';
import type { SceneNodeSummary } from '@hayat2d/sdk';

interface PartsHierarchyPanelProps {
  projectId: string;
  nodes: SceneNodeSummary[];
  selectedNodeId: number | null;
  onSelectNode: (nodeId: number) => void;
  onToggleNodeVisibility: (nodeId: number, nextVisible: boolean) => void;
  onImportPngLayer: (file: File) => void;
}

interface TreeRow {
  node: SceneNodeSummary;
  depth: number;
  hasChildren: boolean;
}

export function PartsHierarchyPanel({
  projectId,
  nodes,
  selectedNodeId,
  onSelectNode,
  onToggleNodeVisibility,
  onImportPngLayer,
}: PartsHierarchyPanelProps) {
  const [rootExpanded, setRootExpanded] = useState(true);
  const [collapsedIds, setCollapsedIds] = useState<Set<number>>(() => new Set());
  const pngInputRef = useRef<HTMLInputElement | null>(null);

  const treeRows = useMemo<TreeRow[]>(() => {
    const byParent = new Map<number | null, SceneNodeSummary[]>();
    const idSet = new Set(nodes.map((n) => n.nodeId));
    for (const node of nodes) {
      const pid = node.parentId !== null && idSet.has(node.parentId) ? node.parentId : null;
      const bucket = byParent.get(pid);
      if (bucket) bucket.push(node);
      else byParent.set(pid, [node]);
    }

    // Sort siblings front-to-back (higher drawOrder first, matching Live2D/Inochi2D layer panels)
    for (const list of byParent.values()) {
      list.sort((a, b) => b.drawOrder - a.drawOrder || a.nodeId - b.nodeId);
    }

    const rows: TreeRow[] = [];
    const visited = new Set<number>();
    const walk = (parentId: number | null, depth: number) => {
      const children = byParent.get(parentId) ?? [];
      for (const child of children) {
        if (visited.has(child.nodeId)) continue;
        visited.add(child.nodeId);
        const grandchildren = byParent.get(child.nodeId) ?? [];
        const hasChildren = grandchildren.length > 0;
        rows.push({ node: child, depth, hasChildren });
        if (hasChildren && !collapsedIds.has(child.nodeId)) {
          walk(child.nodeId, depth + 1);
        }
      }
    };
    walk(null, 0);
    return rows;
  }, [nodes, collapsedIds]);

  const toggleCollapse = (nodeId: number) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  return (
    <section
      aria-label="Parts hierarchy"
      className="flex min-h-[210px] max-h-[46%] flex-col border-b"
      style={{
        borderColor: 'var(--dcc-border)',
        backgroundColor: 'var(--dcc-panel)',
      }}
    >
      <div
        className="flex h-7 shrink-0 items-center justify-between border-b px-2.5 select-none"
        style={{
          backgroundColor: 'var(--dcc-panel-header)',
          borderColor: 'var(--dcc-border)',
        }}
      >
        <span className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
          Parts
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => pngInputRef.current?.click()}
            aria-label="Import PNG as new part layer"
            title="Add auto-meshed PNG part layer"
            data-testid="parts-add-png-btn"
            className="flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
            style={{
              backgroundColor: 'var(--dcc-bar)',
              borderColor: 'var(--dcc-border)',
            }}
          >
            <ImagePlus className="h-2.5 w-2.5 text-[var(--accent-lagoon)]" aria-hidden="true" />
            <span>+ PNG</span>
          </button>
          <input
            ref={pngInputRef}
            type="file"
            accept="image/png,image/webp,image/*"
            data-testid="parts-add-png-input"
            aria-label="Choose PNG image to add as part layer"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onImportPngLayer(file);
              }
              e.target.value = '';
            }}
          />
          <span
            data-testid="parts-count"
            className="tabular-nums font-mono text-[10px] text-[var(--fg-muted)]"
          >
            {nodes.length} {nodes.length === 1 ? 'part' : 'parts'}
          </span>
        </div>
      </div>

      <div className="dcc-scroll flex-1 overflow-y-auto p-1.5">
        {/* Puppet Root */}
        <button
          type="button"
          onClick={() => setRootExpanded((v) => !v)}
          aria-expanded={rootExpanded}
          className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)]"
        >
          {rootExpanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
          )}
          <FolderTree className="h-3.5 w-3.5 shrink-0 text-[var(--accent-lagoon)]" aria-hidden="true" />
          <span className="truncate">{projectId}</span>
        </button>

        {rootExpanded && (
          <ul className="mt-0.5 space-y-0.5 pl-1" role="tree" aria-label="Scene parts">
            {treeRows.map(({ node, depth, hasChildren }) => {
              const isSelected = node.nodeId === selectedNodeId;
              const isHidden = !node.visible;
              const isInheritedHidden = node.visible && !node.effectiveVisible;
              const isCollapsed = collapsedIds.has(node.nodeId);

              return (
                <li
                  key={node.nodeId}
                  role="treeitem"
                  aria-selected={isSelected}
                  data-testid={`part-row-${node.nodeId}`}
                  className="group flex items-center justify-between gap-1 rounded border py-0.5 pr-1 transition-colors"
                  style={{
                    paddingLeft: `${depth * 14 + 4}px`,
                    backgroundColor: isSelected
                      ? 'color-mix(in srgb, var(--accent-primary) 14%, var(--dcc-panel))'
                      : 'transparent',
                    borderColor: isSelected ? 'var(--accent-primary)' : 'transparent',
                  }}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-1">
                    {hasChildren ? (
                      <button
                        type="button"
                        onClick={() => toggleCollapse(node.nodeId)}
                        aria-label={isCollapsed ? `Expand ${node.name}` : `Collapse ${node.name}`}
                        aria-expanded={!isCollapsed}
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3 w-3" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      <span className="inline-block h-4 w-4 shrink-0" aria-hidden="true" />
                    )}

                    <button
                      type="button"
                      onClick={() => onSelectNode(node.nodeId)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    >
                      <Hexagon
                        className="h-3 w-3 shrink-0"
                        style={{
                          color: isSelected
                            ? 'var(--accent-primary)'
                            : hasChildren
                              ? 'var(--accent-lagoon)'
                              : 'var(--accent-orchid)',
                          opacity: node.effectiveVisible ? 1 : 0.45,
                        }}
                        aria-hidden="true"
                      />
                      <span
                        className="truncate text-xs font-medium"
                        style={{
                          color: node.effectiveVisible
                            ? 'var(--fg-primary)'
                            : 'var(--fg-muted)',
                          textDecoration: isHidden ? 'line-through' : 'none',
                        }}
                      >
                        {node.name}
                      </span>
                    </button>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {node.maskMode !== 'none' && node.maskSourceIds.length > 0 && (
                      <span
                        data-testid={`part-mask-badge-${node.nodeId}`}
                        title={
                          node.maskMode === 'mask'
                            ? `Clipped to ${node.maskSourceIds.length} mask source(s)`
                            : `Cutout (dodge) by ${node.maskSourceIds.length} mask source(s)`
                        }
                        className="inline-flex items-center gap-0.5 rounded border px-1 py-px font-mono text-[9px] font-semibold"
                        style={{
                          backgroundColor:
                            node.maskMode === 'mask'
                              ? 'color-mix(in srgb, var(--accent-lagoon) 14%, transparent)'
                              : 'color-mix(in srgb, var(--accent-orchid) 14%, transparent)',
                          borderColor:
                            node.maskMode === 'mask'
                              ? 'var(--accent-lagoon)'
                              : 'var(--accent-orchid)',
                          color:
                            node.maskMode === 'mask'
                              ? 'var(--accent-lagoon)'
                              : 'var(--accent-orchid)',
                        }}
                      >
                        <Scissors className="h-2.5 w-2.5" aria-hidden="true" />
                        {node.maskMode === 'mask' ? 'CLIP' : 'CUT'}
                      </span>
                    )}
                    {node.blendMode !== 'normal' && (
                      <span
                        data-testid={`part-blend-badge-${node.nodeId}`}
                        title={`Blend mode: ${node.blendMode}`}
                        className="inline-flex items-center gap-0.5 rounded border px-1 py-px font-mono text-[9px] font-semibold"
                        style={{
                          backgroundColor:
                            'color-mix(in srgb, var(--accent-sunlight) 14%, transparent)',
                          borderColor: 'var(--accent-sunlight)',
                          color: 'var(--accent-sunlight)',
                        }}
                      >
                        <Blend className="h-2.5 w-2.5" aria-hidden="true" />
                        {node.blendMode === 'multiply'
                          ? 'MUL'
                          : node.blendMode === 'screen'
                            ? 'SCR'
                            : 'ADD'}
                      </span>
                    )}
                    <span
                      className="tabular-nums font-mono text-[10px] text-[var(--fg-muted)]"
                      title={`Draw order ${node.drawOrder} (${node.vertexCount}v)`}
                    >
                      Z:{node.drawOrder}
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleNodeVisibility(node.nodeId, !node.visible)}
                      aria-label={isHidden ? `Show ${node.name}` : `Hide ${node.name}`}
                      aria-pressed={node.visible}
                      title={
                        isHidden
                          ? 'Show part'
                          : isInheritedHidden
                            ? 'Hidden by parent part'
                            : 'Hide part'
                      }
                      className="flex h-5 w-5 items-center justify-center rounded text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
                      style={{
                        opacity: isInheritedHidden ? 0.45 : 1,
                      }}
                    >
                      {isHidden ? (
                        <EyeOff className="h-3 w-3 text-[var(--semantic-warning)]" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3 w-3" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
