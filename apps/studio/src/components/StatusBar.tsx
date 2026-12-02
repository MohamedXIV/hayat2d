'use client';

import React from 'react';
import type { HistoryStateSnapshot, SceneNodeSummary } from '@hayat2d/sdk';
import type { AutosaveStatus } from '@/lib/localAutosave';
import type { ActiveTool, McpSessionClientState } from './dccTypes';

interface StatusBarProps {
  activeTool: ActiveTool;
  selectedNode: SceneNodeSummary | null;
  documentRevision: number;
  history: HistoryStateSnapshot | null;
  mcpSession: McpSessionClientState | null;
  autosaveStatus: AutosaveStatus;
  zoomPercent: number;
}

const TOOL_LABELS: Record<ActiveTool, string> = {
  select: 'Select / Transform',
  deform: 'Parameter Deform',
  sculpt: 'Sculpt Vertices (Drag Mesh)',
  warp: 'Warp Cage (Drag Lattice Handles)',
  pan: 'Pan Canvas (Space+Drag)',
};

function formatAutosaveLabel(status: AutosaveStatus): string {
  switch (status.kind) {
    case 'saving':
      return 'Autosaving…';
    case 'saved':
      return 'Saved locally';
    case 'recovered':
      return 'Recovered autosave';
    case 'unavailable':
      return 'Local storage off';
    case 'error':
      return 'Autosave error';
    default:
      return 'Local ready';
  }
}

export function StatusBar({
  activeTool,
  selectedNode,
  documentRevision,
  history,
  mcpSession,
  autosaveStatus,
  zoomPercent,
}: StatusBarProps) {
  const mcpConnected = mcpSession !== null && mcpSession.streamStatus !== 'disconnected';

  return (
    <footer
      className="flex h-6 shrink-0 items-center justify-between border-t px-2.5 text-[11px] select-none"
      style={{
        backgroundColor: 'var(--dcc-bar)',
        borderColor: 'var(--dcc-border)',
        color: 'var(--fg-muted)',
      }}
    >
      <div className="flex min-w-0 items-center gap-3 truncate">
        <span className="font-medium text-[var(--fg-secondary)]">
          Tool: {TOOL_LABELS[activeTool]}
        </span>
        <span className="text-[var(--dcc-border-strong)]" aria-hidden="true">
          |
        </span>
        {selectedNode ? (
          <span className="tabular-nums truncate">
            Part: <strong className="font-medium text-[var(--fg-primary)]">{selectedNode.name}</strong>{' '}
            (Z:{selectedNode.drawOrder} · {selectedNode.vertexCount}v · {selectedNode.triangleCount}t)
          </span>
        ) : (
          <span>No part selected</span>
        )}
      </div>

      <div className="tabular-nums flex shrink-0 items-center gap-3 font-mono">
        <span
          data-testid="statusbar-autosave"
          style={{
            color:
              autosaveStatus.kind === 'error'
                ? 'var(--semantic-warning)'
                : autosaveStatus.kind === 'recovered'
                  ? 'var(--accent-lagoon)'
                  : 'var(--fg-muted)',
          }}
        >
          {formatAutosaveLabel(autosaveStatus)}
        </span>
        <span className="text-[var(--dcc-border-strong)]" aria-hidden="true">
          |
        </span>
        <span>Rev {documentRevision}</span>
        <span>
          Undo {history?.undoCount ?? 0}/{history?.maxUndoDepth ?? 100}
        </span>
        <span
          style={{
            color: mcpConnected ? 'var(--semantic-success)' : 'var(--fg-muted)',
          }}
        >
          {mcpConnected ? 'MCP Connected' : 'MCP Off'}
        </span>
        <span>{zoomPercent}%</span>
      </div>
    </footer>
  );
}
