'use client';

import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FolderTree,
  Hexagon,
} from 'lucide-react';
import type { SceneNodeSummary } from '@hayat2d/sdk';

interface PartsHierarchyPanelProps {
  projectId: string;
  nodes: SceneNodeSummary[];
  selectedNodeId: number | null;
  hiddenNodeIds: ReadonlySet<number>;
  onSelectNode: (nodeId: number) => void;
  onToggleNodeVisibility: (nodeId: number) => void;
}

export function PartsHierarchyPanel({
  projectId,
  nodes,
  selectedNodeId,
  hiddenNodeIds,
  onSelectNode,
  onToggleNodeVisibility,
}: PartsHierarchyPanelProps) {
  const [rootExpanded, setRootExpanded] = useState(true);

  return (
    <section
      aria-label="Parts hierarchy"
      className="flex min-h-[150px] flex-col border-b"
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
        <span className="tabular-nums font-mono text-[10px] text-[var(--fg-muted)]">
          {nodes.length} {nodes.length === 1 ? 'mesh' : 'meshes'}
        </span>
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
          <ul className="mt-0.5 space-y-0.5 pl-1.5" role="tree" aria-label="Scene parts">
            {nodes.map((node) => {
              const isSelected = node.nodeId === selectedNodeId;
              const isHidden = hiddenNodeIds.has(node.nodeId);
              return (
                <li
                  key={node.nodeId}
                  role="treeitem"
                  aria-selected={isSelected}
                  className="group flex items-center justify-between gap-1 rounded border px-1 py-1 transition-colors"
                  style={{
                    backgroundColor: isSelected
                      ? 'color-mix(in srgb, var(--accent-primary) 14%, var(--dcc-panel))'
                      : 'transparent',
                    borderColor: isSelected ? 'var(--accent-primary)' : 'transparent',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onSelectNode(node.nodeId)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <Hexagon
                      className="h-3.5 w-3.5 shrink-0"
                      style={{
                        color: isSelected ? 'var(--accent-primary)' : 'var(--accent-orchid)',
                      }}
                      aria-hidden="true"
                    />
                    <span
                      className="truncate text-xs font-medium"
                      style={{
                        color: isHidden ? 'var(--fg-muted)' : 'var(--fg-primary)',
                        textDecoration: isHidden ? 'line-through' : 'none',
                      }}
                    >
                      {node.name}
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    <span className="tabular-nums font-mono text-[10px] text-[var(--fg-muted)]">
                      {node.vertexCount}v·{node.triangleCount}t
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleNodeVisibility(node.nodeId)}
                      aria-label={isHidden ? `Show ${node.name}` : `Hide ${node.name}`}
                      aria-pressed={!isHidden}
                      title={isHidden ? 'Show part' : 'Hide part'}
                      className="flex h-5 w-5 items-center justify-center rounded text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
                    >
                      {isHidden ? (
                        <EyeOff className="h-3 w-3" aria-hidden="true" />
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
