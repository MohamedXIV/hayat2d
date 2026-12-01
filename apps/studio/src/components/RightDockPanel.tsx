'use client';

import React, { useEffect, useState } from 'react';
import { Button, Chip, Separator, Tabs } from '@heroui/react';
import {
  AlertTriangle,
  Bot,
  Check,
  Copy,
  Diamond,
  History,
  Plug,
  PlugZap,
  PowerOff,
  Redo2,
  RotateCcw,
  SlidersHorizontal,
  Undo2,
  User,
  X,
} from 'lucide-react';
import type {
  CommandHistoryEntry,
  DrawItemSnapshot,
  HistoryStateSnapshot,
  ParameterSnapshot,
  SceneNodeSummary,
} from '@hayat2d/sdk';
import type {
  McpSessionClientState,
  RejectedCommandNotice,
  RightDockTab,
} from './dccTypes';

interface RightDockPanelProps {
  activeTab: RightDockTab;
  onTabChange: (tab: RightDockTab) => void;
  selectedNode: SceneNodeSummary | null;
  selectedDrawItem: DrawItemSnapshot | null;
  selectedParameter: ParameterSnapshot | null;
  onApplyNodeTransform: (nodeId: number, tx: number, ty: number) => void;
  onSnapToKeyform: (paramId: number, keyValue: number) => void;
  history: HistoryStateSnapshot | null;
  onUndo: () => void;
  onRedo: () => void;
  mcpSession: McpSessionClientState | null;
  mcpBusy: boolean;
  onStartMcpSession: () => void;
  onDisconnectMcpSession: () => void;
  rejectedNotice: RejectedCommandNotice | null;
  onDismissRejectedNotice: () => void;
}

function ActorBadge({ entry }: { entry: CommandHistoryEntry }) {
  const isAgent = entry.actor.kind === 'mcp_agent';
  return (
    <span
      data-testid={`history-actor-${entry.entryId}`}
      className="inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold"
      style={{
        backgroundColor: isAgent
          ? 'color-mix(in srgb, var(--accent-orchid) 16%, transparent)'
          : 'color-mix(in srgb, var(--accent-lagoon) 14%, transparent)',
        borderColor: isAgent ? 'var(--accent-orchid)' : 'var(--accent-lagoon)',
        color: isAgent ? 'var(--accent-orchid)' : 'var(--accent-lagoon)',
      }}
    >
      {isAgent ? (
        <Bot className="h-2.5 w-2.5" aria-hidden="true" />
      ) : (
        <User className="h-2.5 w-2.5" aria-hidden="true" />
      )}
      <span>{isAgent ? 'MCP Agent' : 'Human'}</span>
    </span>
  );
}

export function RightDockPanel({
  activeTab,
  onTabChange,
  selectedNode,
  selectedDrawItem,
  selectedParameter,
  onApplyNodeTransform,
  onSnapToKeyform,
  history,
  onUndo,
  onRedo,
  mcpSession,
  mcpBusy,
  onStartMcpSession,
  onDisconnectMcpSession,
  rejectedNotice,
  onDismissRejectedNotice,
}: RightDockPanelProps) {
  const [txDraft, setTxDraft] = useState('0.00');
  const [tyDraft, setTyDraft] = useState('0.00');
  const [copiedField, setCopiedField] = useState<string | null>(null);

  useEffect(() => {
    if (selectedNode) {
      setTxDraft(selectedNode.transform.translation[0].toFixed(2));
      setTyDraft(selectedNode.transform.translation[1].toFixed(2));
    }
  }, [
    selectedNode?.nodeId,
    selectedNode?.transform.translation[0],
    selectedNode?.transform.translation[1],
  ]);

  const handleCopy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      // Clipboard may be restricted in headless contexts
    }
  };

  const commitTransform = () => {
    if (!selectedNode) return;
    const tx = Number.parseFloat(txDraft);
    const ty = Number.parseFloat(tyDraft);
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
      setTxDraft(selectedNode.transform.translation[0].toFixed(2));
      setTyDraft(selectedNode.transform.translation[1].toFixed(2));
      return;
    }
    if (
      Math.abs(tx - selectedNode.transform.translation[0]) < 1e-5 &&
      Math.abs(ty - selectedNode.transform.translation[1]) < 1e-5
    ) {
      return;
    }
    onApplyNodeTransform(selectedNode.nodeId, tx, ty);
  };

  const undoEntriesNewestFirst = history ? [...history.undoStack].reverse() : [];
  const redoEntriesTopFirst = history ? [...history.redoStack].reverse() : [];
  const mcpConnected = mcpSession !== null && mcpSession.streamStatus !== 'disconnected';

  const cliSnippet = mcpSession
    ? `HAYAT_STUDIO_BRIDGE_URL="${mcpSession.bridgeUrl}" HAYAT_MCP_SESSION_ID="${mcpSession.sessionId}" HAYAT_MCP_TOKEN="${mcpSession.token}" npm --prefix packages/mcp start`
    : '';

  return (
    <aside
      aria-label="Inspector and Activity panel"
      className="flex w-[312px] shrink-0 flex-col border-l"
      style={{
        backgroundColor: 'var(--dcc-panel)',
        borderColor: 'var(--dcc-border)',
      }}
    >
      <Tabs
        selectedKey={activeTab}
        onSelectionChange={(key) => onTabChange(String(key) as RightDockTab)}
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <Tabs.ListContainer
          className="shrink-0 border-b px-2 py-1"
          style={{
            backgroundColor: 'var(--dcc-panel-header)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          <Tabs.List aria-label="Right dock views" className="w-full rounded-md">
            <Tabs.Tab id="inspector" className="flex-1 rounded-md text-xs font-medium">
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                Inspector
              </span>
              <Tabs.Indicator className="rounded-md" />
            </Tabs.Tab>
            <Tabs.Tab id="history" className="flex-1 rounded-md text-xs font-medium">
              <span className="inline-flex items-center gap-1.5">
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                Activity & MCP
                {history && history.undoCount > 0 && (
                  <span className="tabular-nums rounded bg-[var(--dcc-bar)] px-1 font-mono text-[10px]">
                    {history.undoCount}
                  </span>
                )}
              </span>
              <Tabs.Indicator className="rounded-md" />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>

        {/* TAB 1: INSPECTOR */}
        <Tabs.Panel id="inspector" className="dcc-scroll min-h-0 flex-1 overflow-y-auto p-3">
          {selectedNode ? (
            <div className="space-y-3.5">
              {/* Transform Section */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                    Transform
                  </h2>
                  <button
                    type="button"
                    onClick={() => onApplyNodeTransform(selectedNode.nodeId, 0, 0)}
                    aria-label="Reset part transform to origin"
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    Reset
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="inspector-tx"
                      className="mb-1 block text-[11px] font-medium text-[var(--fg-muted)]"
                    >
                      Position X
                    </label>
                    <input
                      id="inspector-tx"
                      data-testid="inspector-tx"
                      type="text"
                      inputMode="decimal"
                      value={txDraft}
                      onChange={(e) => setTxDraft(e.target.value)}
                      onBlur={commitTransform}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      className="tabular-nums h-7 w-full rounded border px-2 font-mono text-xs text-[var(--fg-primary)]"
                      style={{
                        backgroundColor: 'var(--field-background)',
                        borderColor: 'var(--field-border)',
                      }}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="inspector-ty"
                      className="mb-1 block text-[11px] font-medium text-[var(--fg-muted)]"
                    >
                      Position Y
                    </label>
                    <input
                      id="inspector-ty"
                      data-testid="inspector-ty"
                      type="text"
                      inputMode="decimal"
                      value={tyDraft}
                      onChange={(e) => setTyDraft(e.target.value)}
                      onBlur={commitTransform}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      className="tabular-nums h-7 w-full rounded border px-2 font-mono text-xs text-[var(--fg-primary)]"
                      style={{
                        backgroundColor: 'var(--field-background)',
                        borderColor: 'var(--field-border)',
                      }}
                    />
                  </div>
                </div>
              </div>

              <Separator />

              {/* Mesh Geometry Readout */}
              <div>
                <h2 className="font-display mb-2 text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                  Mesh Geometry
                </h2>
                <dl className="tabular-nums grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[var(--fg-muted)]">Vertices</dt>
                    <dd className="font-mono font-medium text-[var(--fg-primary)]">
                      {selectedNode.vertexCount}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--fg-muted)]">Triangles</dt>
                    <dd className="font-mono font-medium text-[var(--fg-primary)]">
                      {selectedNode.triangleCount}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--fg-muted)]">Rest Area</dt>
                    <dd className="font-mono font-medium text-[var(--fg-primary)]">
                      {selectedDrawItem ? selectedDrawItem.restSignedArea.toFixed(2) : '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--fg-muted)]">Eval Area</dt>
                    <dd className="font-mono font-medium text-[var(--fg-primary)]">
                      {selectedDrawItem ? selectedDrawItem.evaluatedSignedArea.toFixed(2) : '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--fg-muted)]">Draw Order</dt>
                    <dd className="font-mono font-medium text-[var(--fg-primary)]">
                      {selectedNode.drawOrder}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--fg-muted)]">Opacity</dt>
                    <dd className="font-mono font-medium text-[var(--fg-primary)]">
                      {Math.round(selectedNode.opacity * 100)}%
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Active Parameter Keyforms */}
              {selectedParameter && (
                <>
                  <Separator />
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <h2 className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                        Keyforms · {selectedParameter.name}
                      </h2>
                      <span className="tabular-nums font-mono text-[10px] text-[var(--fg-muted)]">
                        [{selectedParameter.min.toFixed(1)}, {selectedParameter.max.toFixed(1)}]
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {selectedParameter.keyformValues.map((kv, idx) => {
                        const isMatched = selectedParameter.matchedKeyformIndex === idx;
                        return (
                          <button
                            key={`${kv}-${idx}`}
                            type="button"
                            onClick={() => onSnapToKeyform(selectedParameter.paramId, kv)}
                            className="tabular-nums inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-medium transition-colors"
                            style={{
                              backgroundColor: isMatched
                                ? 'color-mix(in srgb, var(--accent-sunlight) 18%, var(--dcc-bar))'
                                : 'var(--dcc-bar)',
                              borderColor: isMatched
                                ? 'var(--accent-sunlight)'
                                : 'var(--dcc-border)',
                              color: isMatched
                                ? 'var(--accent-sunlight)'
                                : 'var(--fg-secondary)',
                            }}
                          >
                            <Diamond className="h-2.5 w-2.5" aria-hidden="true" />
                            {kv.toFixed(2)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : (
            <p className="text-xs text-[var(--fg-muted)]">
              Select a mesh part in the Parts panel to inspect its transform and geometry.
            </p>
          )}
        </Tabs.Panel>

        {/* TAB 2: ACTIVITY, UNDO & LOCAL MCP BRIDGE */}
        <Tabs.Panel id="history" className="dcc-scroll min-h-0 flex-1 overflow-y-auto p-3">
          <div className="space-y-3.5">
            {/* Local MCP Bridge Control Section */}
            <div
              className="rounded border p-2.5"
              style={{
                backgroundColor: 'var(--dcc-bar)',
                borderColor: mcpConnected ? 'var(--semantic-success)' : 'var(--dcc-border)',
              }}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                  Local MCP Bridge
                </span>
                <Chip
                  size="sm"
                  color={mcpConnected ? 'success' : 'default'}
                  variant="soft"
                  data-testid="mcp-status-chip"
                >
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold">
                    {mcpConnected ? (
                      <PlugZap className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Plug className="h-3 w-3" aria-hidden="true" />
                    )}
                    {mcpConnected ? 'Connected' : 'Disconnected'}
                  </span>
                </Chip>
              </div>

              {!mcpSession ? (
                <div className="space-y-2">
                  <p className="text-[11px] leading-relaxed text-[var(--fg-muted)]">
                    Authorize a local MCP client with an ephemeral session token. No shell or
                    filesystem tools are exposed.
                  </p>
                  <Button
                    size="sm"
                    variant="primary"
                    isDisabled={mcpBusy}
                    onPress={onStartMcpSession}
                    data-testid="start-mcp-session-btn"
                    className="h-7 w-full rounded-md text-xs font-semibold"
                  >
                    <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
                    Start MCP Session
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-[var(--fg-muted)]">
                      <span>Session ID</span>
                      <button
                        type="button"
                        onClick={() => handleCopy('session', mcpSession.sessionId)}
                        className="inline-flex items-center gap-1 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                      >
                        {copiedField === 'session' ? (
                          <Check className="h-2.5 w-2.5" aria-hidden="true" />
                        ) : (
                          <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                        )}
                        {copiedField === 'session' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <code
                      data-testid="mcp-session-id"
                      className="block truncate rounded border px-2 py-1 font-mono text-[10px] text-[var(--fg-primary)]"
                      style={{
                        backgroundColor: 'var(--dcc-panel)',
                        borderColor: 'var(--dcc-border)',
                      }}
                    >
                      {mcpSession.sessionId}
                    </code>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-[var(--fg-muted)]">
                      <span>Ephemeral Bearer Token</span>
                      <button
                        type="button"
                        onClick={() => handleCopy('token', mcpSession.token)}
                        className="inline-flex items-center gap-1 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                      >
                        {copiedField === 'token' ? (
                          <Check className="h-2.5 w-2.5" aria-hidden="true" />
                        ) : (
                          <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                        )}
                        {copiedField === 'token' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <code
                      data-testid="mcp-session-token"
                      className="block truncate rounded border px-2 py-1 font-mono text-[10px] text-[var(--accent-lagoon)]"
                      style={{
                        backgroundColor: 'var(--dcc-panel)',
                        borderColor: 'var(--dcc-border)',
                      }}
                    >
                      {mcpSession.token}
                    </code>
                  </div>

                  <div className="flex items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => handleCopy('cli', cliSnippet)}
                      className="flex h-7 flex-1 items-center justify-center gap-1 rounded border px-2 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
                      style={{
                        backgroundColor: 'var(--dcc-panel)',
                        borderColor: 'var(--dcc-border)',
                      }}
                    >
                      {copiedField === 'cli' ? (
                        <Check className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      )}
                      {copiedField === 'cli' ? 'Copied Cmd' : 'Copy CLI Env'}
                    </button>

                    <Button
                      size="sm"
                      variant="danger"
                      isDisabled={mcpBusy}
                      onPress={onDisconnectMcpSession}
                      data-testid="disconnect-mcp-session-btn"
                      className="h-7 rounded-md px-2.5 text-[11px] font-semibold"
                    >
                      <PowerOff className="h-3 w-3" aria-hidden="true" />
                      Disconnect
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Structured Rejected Command Notice */}
            {rejectedNotice && (
              <div
                role="alert"
                data-testid="rejected-command-alert"
                className="rounded border p-2 text-xs"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--semantic-destructive) 12%, var(--dcc-bar))',
                  borderColor: 'var(--semantic-destructive)',
                }}
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--semantic-destructive)]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Command Rejected ({rejectedNotice.rejection.code})
                  </span>
                  <button
                    type="button"
                    onClick={onDismissRejectedNotice}
                    aria-label="Dismiss rejected command alert"
                    className="text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <p className="text-[11px] leading-snug text-[var(--fg-secondary)]">
                  {rejectedNotice.rejection.message}
                </p>
              </div>
            )}

            <Separator />

            {/* Command History & Bounded Undo/Redo Stack */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                  Command History
                </h2>
                <span
                  data-testid="history-depth"
                  className="tabular-nums font-mono text-[10px] text-[var(--fg-muted)]"
                >
                  {history?.undoCount ?? 0} / {history?.maxUndoDepth ?? 100}
                </span>
              </div>

              <div className="mb-2.5 flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={!history?.canUndo}
                  onPress={onUndo}
                  data-testid="panel-undo-btn"
                  className="h-7 flex-1 rounded-md text-xs font-medium"
                >
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Undo
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={!history?.canRedo}
                  onPress={onRedo}
                  data-testid="panel-redo-btn"
                  className="h-7 flex-1 rounded-md text-xs font-medium"
                >
                  <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Redo
                </Button>
              </div>

              {undoEntriesNewestFirst.length === 0 && redoEntriesTopFirst.length === 0 ? (
                <div
                  className="rounded border border-dashed p-3 text-center text-[11px] text-[var(--fg-muted)]"
                  style={{ borderColor: 'var(--dcc-border)' }}
                >
                  No committed commands yet. Human edits and authorized MCP agent commands will
                  appear here with actor attribution and undo support.
                </div>
              ) : (
                <ul
                  data-testid="command-history-list"
                  className="space-y-1.5"
                  aria-label="Committed command history"
                >
                  {undoEntriesNewestFirst.map((entry, idx) => (
                    <li
                      key={entry.entryId}
                      className="rounded border p-2"
                      style={{
                        backgroundColor:
                          idx === 0
                            ? 'color-mix(in srgb, var(--dcc-panel-hover) 55%, var(--dcc-bar))'
                            : 'var(--dcc-bar)',
                        borderColor:
                          idx === 0 ? 'var(--dcc-border-strong)' : 'var(--dcc-border)',
                      }}
                    >
                      <div className="mb-1 flex items-center justify-between gap-1.5">
                        <ActorBadge entry={entry} />
                        <span className="tabular-nums font-mono text-[10px] text-[var(--fg-muted)]">
                          Rev {entry.revisionBefore}→{entry.revisionAfter}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-[var(--fg-primary)]">
                        {entry.summary}
                      </p>
                    </li>
                  ))}

                  {redoEntriesTopFirst.map((entry) => (
                    <li
                      key={`redo-${entry.entryId}`}
                      className="rounded border border-dashed p-2 opacity-65"
                      style={{
                        backgroundColor: 'var(--dcc-bar)',
                        borderColor: 'var(--dcc-border)',
                      }}
                    >
                      <div className="mb-1 flex items-center justify-between gap-1.5">
                        <ActorBadge entry={entry} />
                        <span className="font-mono text-[10px] uppercase text-[var(--fg-muted)]">
                          Undone
                        </span>
                      </div>
                      <p className="text-xs text-[var(--fg-secondary)] line-through">
                        {entry.summary}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Tabs.Panel>
      </Tabs>
    </aside>
  );
}
