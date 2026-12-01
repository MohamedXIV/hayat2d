'use client';

import React from 'react';
import type { HistoryStateSnapshot, SceneNodeSummary } from '@hayat2d/sdk';
import type { ActiveTool, McpSessionClientState } from './dccTypes';

interface StatusBarProps {
  activeTool: ActiveTool;
  selectedNode: SceneNodeSummary | null;
  documentRevision: number;
  history: HistoryStateSnapshot | null;
  mcpSession: McpSessionClientState | null;
  zoomPercent: number;
}

const TOOL_LABELS: Record<ActiveTool, string> = {
  select: 'Select / Transform',
  deform: 'Parameter Deform',
  pan: 'Pan Canvas (Space+Drag)',
};

export function StatusBar({
  activeTool,
  selectedNode,
  documentRevision,
  history,
  mcpSession,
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
            ({selectedNode.vertexCount} verts · {selectedNode.triangleCount} tris)
          </span>
        ) : (
          <span>No part selected</span>
        )}
      </div>

      <div className="tabular-nums flex shrink-0 items-center gap-3 font-mono">
        <span>Rust/WASM</span>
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
