'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Chip, Separator, Tabs } from '@heroui/react';
import {
  AlertTriangle,
  Bot,
  Check,
  Copy,
  Diamond,
  History,
  ImageUp,
  Plug,
  PlugZap,
  PowerOff,
  Redo2,
  RotateCcw,
  Scan,
  SlidersHorizontal,
  Undo2,
  User,
  Wind,
  X,
} from 'lucide-react';
import type {
  CommandHistoryEntry,
  DrawItemSnapshot,
  HistoryStateSnapshot,
  ParameterSnapshot,
  PhysicsRigSnapshot,
  SceneNodeSummary,
  Transform2DInput,
} from '@hayat2d/sdk';
import type {
  McpSessionClientState,
  RejectedCommandNotice,
  RightDockTab,
} from './dccTypes';

interface RightDockPanelProps {
  activeTab: RightDockTab;
  onTabChange: (tab: RightDockTab) => void;
  nodes: SceneNodeSummary[];
  selectedNode: SceneNodeSummary | null;
  selectedDrawItem: DrawItemSnapshot | null;
  selectedParameter: ParameterSnapshot | null;
  onApplyNodeTransform: (nodeId: number, transform: Transform2DInput) => void;
  onSetNodeOpacity: (nodeId: number, opacity: number) => void;
  onSetNodeDrawOrder: (nodeId: number, drawOrder: number) => void;
  onReparentNode: (nodeId: number, parentId: number | null) => void;
  onReplaceNodeTexture: (textureId: number, file: File) => void;
  onAutoMeshNode: (nodeId: number, density: number) => void;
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
  physicsRigs: PhysicsRigSnapshot[];
  physicsEnabled: boolean;
  onTogglePhysicsEnabled: (enabled: boolean) => void;
  onResetPhysics: () => void;
  onUpdatePhysicsRig: (config: {
    rigId: number;
    enabled: boolean;
    stiffness: number;
    damping: number;
    inputGain: number;
    velocityGain: number;
  }) => void;
}

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

function collectDescendantIds(nodes: SceneNodeSummary[], rootId: number): Set<number> {
  const childrenByParent = new Map<number, number[]>();
  for (const n of nodes) {
    if (n.parentId !== null) {
      const list = childrenByParent.get(n.parentId);
      if (list) list.push(n.nodeId);
      else childrenByParent.set(n.parentId, [n.nodeId]);
    }
  }
  const descendants = new Set<number>([rootId]);
  const stack = [rootId];
  while (stack.length > 0) {
    const curr = stack.pop()!;
    const kids = childrenByParent.get(curr) ?? [];
    for (const kid of kids) {
      if (!descendants.has(kid)) {
        descendants.add(kid);
        stack.push(kid);
      }
    }
  }
  return descendants;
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

function SpringPhysicsRigCard({
  rig,
  onUpdate,
}: {
  rig: PhysicsRigSnapshot;
  onUpdate: (config: {
    rigId: number;
    enabled: boolean;
    stiffness: number;
    damping: number;
    inputGain: number;
    velocityGain: number;
  }) => void;
}) {
  const [stiffness, setStiffness] = useState(rig.stiffness);
  const [damping, setDamping] = useState(rig.damping);
  const [inputGain, setInputGain] = useState(rig.inputGain);
  const [velocityGain, setVelocityGain] = useState(rig.velocityGain);
  const draggingRef = useRef(false);

  useEffect(() => {
    setStiffness(rig.stiffness);
    setDamping(rig.damping);
    setInputGain(rig.inputGain);
    setVelocityGain(rig.velocityGain);
  }, [rig.rigId, rig.stiffness, rig.damping, rig.inputGain, rig.velocityGain]);

  const commit = (overrides?: {
    enabled?: boolean;
    stiffness?: number;
    damping?: number;
    inputGain?: number;
    velocityGain?: number;
  }) => {
    const next = {
      rigId: rig.rigId,
      enabled: overrides?.enabled ?? rig.enabled,
      stiffness: overrides?.stiffness ?? stiffness,
      damping: overrides?.damping ?? damping,
      inputGain: overrides?.inputGain ?? inputGain,
      velocityGain: overrides?.velocityGain ?? velocityGain,
    };
    if (
      next.enabled === rig.enabled &&
      Math.abs(next.stiffness - rig.stiffness) < 1e-4 &&
      Math.abs(next.damping - rig.damping) < 1e-4 &&
      Math.abs(next.inputGain - rig.inputGain) < 1e-4 &&
      Math.abs(next.velocityGain - rig.velocityGain) < 1e-4
    ) {
      return;
    }
    onUpdate(next);
  };

  const outPct = Math.min(50, Math.abs(rig.currentOutput) * 50);

  return (
    <div
      data-testid={`physics-rig-card-${rig.rigId}`}
      className="space-y-2 rounded border p-2.5"
      style={{
        backgroundColor: 'var(--dcc-bar)',
        borderColor: 'var(--dcc-border)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold text-[var(--fg-primary)]">
            {rig.name}
          </div>
          <div className="truncate font-mono text-[10px] text-[var(--fg-muted)]">
            Target: {rig.targetParamName}
          </div>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-medium text-[var(--fg-secondary)]">
          <input
            type="checkbox"
            data-testid={`physics-enabled-${rig.rigId}`}
            checked={rig.enabled}
            onChange={(e) => commit({ enabled: e.target.checked })}
            className="h-3.5 w-3.5 cursor-pointer accent-[var(--accent-lagoon)]"
          />
          Active
        </label>
      </div>

      {/* Live Output Bar */}
      <div className="flex items-center gap-2">
        <div
          className="relative h-2 flex-1 overflow-hidden rounded-sm"
          style={{ backgroundColor: 'var(--dcc-panel-hover)' }}
        >
          <div
            className="absolute inset-y-0 left-1/2 w-px"
            style={{ backgroundColor: 'var(--dcc-border)' }}
          />
          <div
            className="absolute inset-y-0"
            style={{
              left: rig.currentOutput >= 0 ? '50%' : `${50 - outPct}%`,
              width: `${outPct}%`,
              backgroundColor: rig.enabled ? 'var(--accent-lagoon)' : 'var(--fg-muted)',
            }}
          />
        </div>
        <span
          data-testid={`physics-output-${rig.rigId}`}
          className="tabular-nums w-12 text-right font-mono text-[10px] font-medium text-[var(--fg-primary)]"
        >
          {rig.currentOutput >= 0 ? '+' : ''}
          {rig.currentOutput.toFixed(3)}
        </span>
      </div>

      {/* Physics Tuning Sliders */}
      <div className="space-y-1.5 pt-0.5">
        <div>
          <div className="mb-0.5 flex items-center justify-between text-[10px]">
            <label
              htmlFor={`physics-stiffness-${rig.rigId}`}
              className="text-[var(--fg-muted)]"
            >
              Stiffness
            </label>
            <span className="tabular-nums font-mono text-[var(--fg-primary)]">
              {stiffness.toFixed(0)}
            </span>
          </div>
          <input
            id={`physics-stiffness-${rig.rigId}`}
            data-testid={`physics-stiffness-${rig.rigId}`}
            type="range"
            min={5}
            max={150}
            step={1}
            value={stiffness}
            onPointerDown={() => {
              draggingRef.current = true;
            }}
            onChange={(e) => {
              const v = Number(e.target.value);
              setStiffness(v);
              if (!draggingRef.current) commit({ stiffness: v });
            }}
            onPointerUp={(e) => {
              draggingRef.current = false;
              commit({ stiffness: Number(e.currentTarget.value) });
            }}
            onBlur={(e) => {
              if (draggingRef.current) {
                draggingRef.current = false;
                commit({ stiffness: Number(e.currentTarget.value) });
              }
            }}
            className="h-1.5 w-full cursor-pointer accent-[var(--accent-lagoon)]"
          />
        </div>

        <div>
          <div className="mb-0.5 flex items-center justify-between text-[10px]">
            <label htmlFor={`physics-damping-${rig.rigId}`} className="text-[var(--fg-muted)]">
              Damping
            </label>
            <span className="tabular-nums font-mono text-[var(--fg-primary)]">
              {damping.toFixed(1)}
            </span>
          </div>
          <input
            id={`physics-damping-${rig.rigId}`}
            data-testid={`physics-damping-${rig.rigId}`}
            type="range"
            min={1}
            max={25}
            step={0.2}
            value={damping}
            onPointerDown={() => {
              draggingRef.current = true;
            }}
            onChange={(e) => {
              const v = Number(e.target.value);
              setDamping(v);
              if (!draggingRef.current) commit({ damping: v });
            }}
            onPointerUp={(e) => {
              draggingRef.current = false;
              commit({ damping: Number(e.currentTarget.value) });
            }}
            onBlur={(e) => {
              if (draggingRef.current) {
                draggingRef.current = false;
                commit({ damping: Number(e.currentTarget.value) });
              }
            }}
            className="h-1.5 w-full cursor-pointer accent-[var(--accent-lagoon)]"
          />
        </div>

        <div>
          <div className="mb-0.5 flex items-center justify-between text-[10px]">
            <label
              htmlFor={`physics-input-gain-${rig.rigId}`}
              className="text-[var(--fg-muted)]"
            >
              Sway Gain
            </label>
            <span className="tabular-nums font-mono text-[var(--fg-primary)]">
              {inputGain.toFixed(2)}
            </span>
          </div>
          <input
            id={`physics-input-gain-${rig.rigId}`}
            data-testid={`physics-input-gain-${rig.rigId}`}
            type="range"
            min={-1}
            max={1}
            step={0.02}
            value={inputGain}
            onPointerDown={() => {
              draggingRef.current = true;
            }}
            onChange={(e) => {
              const v = Number(e.target.value);
              setInputGain(v);
              if (!draggingRef.current) commit({ inputGain: v });
            }}
            onPointerUp={(e) => {
              draggingRef.current = false;
              commit({ inputGain: Number(e.currentTarget.value) });
            }}
            onBlur={(e) => {
              if (draggingRef.current) {
                draggingRef.current = false;
                commit({ inputGain: Number(e.currentTarget.value) });
              }
            }}
            className="h-1.5 w-full cursor-pointer accent-[var(--accent-lagoon)]"
          />
        </div>

        <div>
          <div className="mb-0.5 flex items-center justify-between text-[10px]">
            <label
              htmlFor={`physics-velocity-gain-${rig.rigId}`}
              className="text-[var(--fg-muted)]"
            >
              Velocity Inertia
            </label>
            <span className="tabular-nums font-mono text-[var(--fg-primary)]">
              {velocityGain.toFixed(2)}
            </span>
          </div>
          <input
            id={`physics-velocity-gain-${rig.rigId}`}
            data-testid={`physics-velocity-gain-${rig.rigId}`}
            type="range"
            min={0}
            max={1.5}
            step={0.02}
            value={velocityGain}
            onPointerDown={() => {
              draggingRef.current = true;
            }}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVelocityGain(v);
              if (!draggingRef.current) commit({ velocityGain: v });
            }}
            onPointerUp={(e) => {
              draggingRef.current = false;
              commit({ velocityGain: Number(e.currentTarget.value) });
            }}
            onBlur={(e) => {
              if (draggingRef.current) {
                draggingRef.current = false;
                commit({ velocityGain: Number(e.currentTarget.value) });
              }
            }}
            className="h-1.5 w-full cursor-pointer accent-[var(--accent-lagoon)]"
          />
        </div>
      </div>
    </div>
  );
}

export function RightDockPanel({
  activeTab,
  onTabChange,
  nodes,
  selectedNode,
  selectedDrawItem,
  selectedParameter,
  onApplyNodeTransform,
  onSetNodeOpacity,
  onSetNodeDrawOrder,
  onReparentNode,
  onReplaceNodeTexture,
  onAutoMeshNode,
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
  physicsRigs,
  physicsEnabled,
  onTogglePhysicsEnabled,
  onResetPhysics,
  onUpdatePhysicsRig,
}: RightDockPanelProps) {
  const [txDraft, setTxDraft] = useState('0.00');
  const [tyDraft, setTyDraft] = useState('0.00');
  const [rotDegDraft, setRotDegDraft] = useState('0.0');
  const [sxDraft, setSxDraft] = useState('1.00');
  const [syDraft, setSyDraft] = useState('1.00');
  const [drawOrderDraft, setDrawOrderDraft] = useState('0');
  const [opacityDraft, setOpacityDraft] = useState(100);
  const [autoMeshDensity, setAutoMeshDensity] = useState(6);
  const opacityDraggingRef = useRef(false);
  const textureInputRef = useRef<HTMLInputElement | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedNode) return;
    setTxDraft(selectedNode.transform.translation[0].toFixed(2));
    setTyDraft(selectedNode.transform.translation[1].toFixed(2));
    setRotDegDraft((selectedNode.transform.rotation * RAD_TO_DEG).toFixed(1));
    setSxDraft(selectedNode.transform.scale[0].toFixed(2));
    setSyDraft(selectedNode.transform.scale[1].toFixed(2));
    setDrawOrderDraft(String(selectedNode.drawOrder));
    setOpacityDraft(Math.round(selectedNode.opacity * 100));
  }, [
    selectedNode?.nodeId,
    selectedNode?.transform.translation[0],
    selectedNode?.transform.translation[1],
    selectedNode?.transform.rotation,
    selectedNode?.transform.scale[0],
    selectedNode?.transform.scale[1],
    selectedNode?.drawOrder,
    selectedNode?.opacity,
  ]);

  const validParentCandidates = useMemo(() => {
    if (!selectedNode) return [];
    const forbidden = collectDescendantIds(nodes, selectedNode.nodeId);
    return nodes.filter((n) => !forbidden.has(n.nodeId));
  }, [nodes, selectedNode]);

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
    const rotDeg = Number.parseFloat(rotDegDraft);
    const sx = Number.parseFloat(sxDraft);
    const sy = Number.parseFloat(syDraft);

    if (
      !Number.isFinite(tx) ||
      !Number.isFinite(ty) ||
      !Number.isFinite(rotDeg) ||
      !Number.isFinite(sx) ||
      !Number.isFinite(sy)
    ) {
      setTxDraft(selectedNode.transform.translation[0].toFixed(2));
      setTyDraft(selectedNode.transform.translation[1].toFixed(2));
      setRotDegDraft((selectedNode.transform.rotation * RAD_TO_DEG).toFixed(1));
      setSxDraft(selectedNode.transform.scale[0].toFixed(2));
      setSyDraft(selectedNode.transform.scale[1].toFixed(2));
      return;
    }

    const rotRad = rotDeg * DEG_TO_RAD;
    if (
      Math.abs(tx - selectedNode.transform.translation[0]) < 1e-5 &&
      Math.abs(ty - selectedNode.transform.translation[1]) < 1e-5 &&
      Math.abs(rotRad - selectedNode.transform.rotation) < 1e-4 &&
      Math.abs(sx - selectedNode.transform.scale[0]) < 1e-5 &&
      Math.abs(sy - selectedNode.transform.scale[1]) < 1e-5
    ) {
      return;
    }

    onApplyNodeTransform(selectedNode.nodeId, {
      translation: [tx, ty],
      rotation: rotRad,
      scale: [sx, sy],
    });
  };

  const commitDrawOrder = () => {
    if (!selectedNode) return;
    const parsed = Number.parseInt(drawOrderDraft, 10);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
      setDrawOrderDraft(String(selectedNode.drawOrder));
      return;
    }
    if (parsed === selectedNode.drawOrder) return;
    onSetNodeDrawOrder(selectedNode.nodeId, parsed);
  };

  const commitOpacity = (percentValue: number) => {
    if (!selectedNode) return;
    const clamped = Math.max(0, Math.min(100, percentValue)) / 100;
    if (Math.abs(clamped - selectedNode.opacity) < 0.005) return;
    onSetNodeOpacity(selectedNode.nodeId, clamped);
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
              {/* Transform Section (Local TRS + World Position Readout) */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                    Transform · {selectedNode.name}
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      onApplyNodeTransform(selectedNode.nodeId, {
                        translation: [0, 0],
                        rotation: 0,
                        scale: [1, 1],
                      })
                    }
                    aria-label="Reset part local transform"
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
                  <div>
                    <label
                      htmlFor="inspector-rot"
                      className="mb-1 block text-[11px] font-medium text-[var(--fg-muted)]"
                    >
                      Rotation (°)
                    </label>
                    <input
                      id="inspector-rot"
                      data-testid="inspector-rot"
                      type="text"
                      inputMode="decimal"
                      value={rotDegDraft}
                      onChange={(e) => setRotDegDraft(e.target.value)}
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
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label
                        htmlFor="inspector-sx"
                        className="mb-1 block text-[11px] font-medium text-[var(--fg-muted)]"
                      >
                        Scale X
                      </label>
                      <input
                        id="inspector-sx"
                        data-testid="inspector-sx"
                        type="text"
                        inputMode="decimal"
                        value={sxDraft}
                        onChange={(e) => setSxDraft(e.target.value)}
                        onBlur={commitTransform}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                        className="tabular-nums h-7 w-full rounded border px-1.5 font-mono text-xs text-[var(--fg-primary)]"
                        style={{
                          backgroundColor: 'var(--field-background)',
                          borderColor: 'var(--field-border)',
                        }}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-sy"
                        className="mb-1 block text-[11px] font-medium text-[var(--fg-muted)]"
                      >
                        Scale Y
                      </label>
                      <input
                        id="inspector-sy"
                        data-testid="inspector-sy"
                        type="text"
                        inputMode="decimal"
                        value={syDraft}
                        onChange={(e) => setSyDraft(e.target.value)}
                        onBlur={commitTransform}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                        className="tabular-nums h-7 w-full rounded border px-1.5 font-mono text-xs text-[var(--fg-primary)]"
                        style={{
                          backgroundColor: 'var(--field-background)',
                          borderColor: 'var(--field-border)',
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div
                  data-testid="inspector-world-pos"
                  className="tabular-nums mt-1.5 flex items-center justify-between font-mono text-[10px] text-[var(--fg-muted)]"
                >
                  <span>World Origin</span>
                  <span>
                    ({selectedNode.worldTranslation[0].toFixed(2)},{' '}
                    {selectedNode.worldTranslation[1].toFixed(2)})
                  </span>
                </div>
              </div>

              <Separator />

              {/* Hierarchy, Z-Order & Opacity */}
              <div className="space-y-2.5">
                <h2 className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                  Hierarchy & Layer
                </h2>

                <div className="grid grid-cols-[1fr_84px] gap-2">
                  <div>
                    <label
                      htmlFor="inspector-parent"
                      className="mb-1 block text-[11px] font-medium text-[var(--fg-muted)]"
                    >
                      Parent Part
                    </label>
                    <select
                      id="inspector-parent"
                      data-testid="inspector-parent"
                      value={selectedNode.parentId === null ? '' : String(selectedNode.parentId)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        onReparentNode(selectedNode.nodeId, raw === '' ? null : Number(raw));
                      }}
                      className="h-7 w-full rounded border px-2 text-xs text-[var(--fg-primary)]"
                      style={{
                        backgroundColor: 'var(--field-background)',
                        borderColor: 'var(--field-border)',
                      }}
                    >
                      <option value="">None (Root)</option>
                      {validParentCandidates.map((candidate) => (
                        <option key={candidate.nodeId} value={String(candidate.nodeId)}>
                          {candidate.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="inspector-draw-order"
                      className="mb-1 block text-[11px] font-medium text-[var(--fg-muted)]"
                    >
                      Z-Order
                    </label>
                    <input
                      id="inspector-draw-order"
                      data-testid="inspector-draw-order"
                      type="number"
                      step={1}
                      value={drawOrderDraft}
                      onChange={(e) => setDrawOrderDraft(e.target.value)}
                      onBlur={commitDrawOrder}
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

                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <label
                      htmlFor="inspector-opacity"
                      className="font-medium text-[var(--fg-muted)]"
                    >
                      Opacity
                    </label>
                    <span className="tabular-nums font-mono text-[var(--fg-primary)]">
                      {opacityDraft}%
                    </span>
                  </div>
                  <input
                    id="inspector-opacity"
                    data-testid="inspector-opacity"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={opacityDraft}
                    onPointerDown={() => {
                      opacityDraggingRef.current = true;
                    }}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setOpacityDraft(next);
                      if (!opacityDraggingRef.current) {
                        commitOpacity(next);
                      }
                    }}
                    onPointerUp={(e) => {
                      opacityDraggingRef.current = false;
                      commitOpacity(Number(e.currentTarget.value));
                    }}
                    onBlur={(e) => {
                      if (opacityDraggingRef.current) {
                        opacityDraggingRef.current = false;
                        commitOpacity(Number(e.currentTarget.value));
                      }
                    }}
                    className="h-1.5 w-full cursor-pointer accent-[var(--accent-primary)]"
                  />
                </div>
              </div>

              <Separator />

              {/* Texture Asset & Replace PNG */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                    Texture Asset
                  </h2>
                  <span
                    data-testid="inspector-texture-meta"
                    className="tabular-nums font-mono text-[10px] text-[var(--fg-muted)]"
                  >
                    Tex #{selectedNode.textureId} · {selectedNode.textureWidth}×
                    {selectedNode.textureHeight}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="inspector-replace-png-btn"
                  onClick={() => textureInputRef.current?.click()}
                  className="flex h-7 w-full items-center justify-center gap-1.5 rounded border px-2 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--dcc-panel-hover)]"
                  style={{
                    backgroundColor: 'var(--dcc-bar)',
                    borderColor: 'var(--dcc-border)',
                  }}
                >
                  <ImageUp className="h-3.5 w-3.5 text-[var(--accent-lagoon)]" aria-hidden="true" />
                  Replace Part Texture (PNG)
                </button>
                <input
                  ref={textureInputRef}
                  type="file"
                  accept="image/png,image/webp,image/*"
                  data-testid="inspector-replace-png-input"
                  aria-label="Upload replacement PNG texture for selected part"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file && selectedNode) {
                      onReplaceNodeTexture(selectedNode.textureId, file);
                    }
                    e.target.value = '';
                  }}
                />
              </div>

              <Separator />

              {/* Mesh Geometry Readout & Alpha-Contour Auto-Mesh */}
              <div className="space-y-2.5">
                <h2 className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                  Mesh Geometry
                </h2>
                <dl className="tabular-nums grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[var(--fg-muted)]">Vertices</dt>
                    <dd
                      data-testid="inspector-vertex-count"
                      className="font-mono font-medium text-[var(--fg-primary)]"
                    >
                      {selectedNode.vertexCount}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--fg-muted)]">Triangles</dt>
                    <dd
                      data-testid="inspector-triangle-count"
                      className="font-mono font-medium text-[var(--fg-primary)]"
                    >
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
                </dl>

                <div
                  className="space-y-2 rounded border p-2"
                  style={{
                    backgroundColor: 'var(--dcc-bar)',
                    borderColor: 'var(--dcc-border)',
                  }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <label
                      htmlFor="inspector-automesh-density"
                      className="font-medium text-[var(--fg-secondary)]"
                    >
                      Auto-Mesh Density
                    </label>
                    <span className="tabular-nums font-mono text-[11px] text-[var(--accent-lagoon)]">
                      {autoMeshDensity}×{autoMeshDensity}
                    </span>
                  </div>
                  <input
                    id="inspector-automesh-density"
                    data-testid="inspector-automesh-density"
                    type="range"
                    min={3}
                    max={10}
                    step={1}
                    value={autoMeshDensity}
                    onChange={(e) => setAutoMeshDensity(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer accent-[var(--accent-lagoon)]"
                  />
                  <button
                    type="button"
                    data-testid="inspector-automesh-btn"
                    onClick={() => onAutoMeshNode(selectedNode.nodeId, autoMeshDensity)}
                    className="flex h-7 w-full items-center justify-center gap-1.5 rounded border px-2 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--dcc-panel-hover)]"
                    style={{
                      backgroundColor:
                        'color-mix(in srgb, var(--accent-lagoon) 14%, var(--dcc-panel))',
                      borderColor: 'var(--accent-lagoon)',
                    }}
                  >
                    <Scan className="h-3.5 w-3.5 text-[var(--accent-lagoon)]" aria-hidden="true" />
                    Auto-Mesh Contour
                  </button>
                </div>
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
              Select a mesh part in the Parts panel to inspect its transform, hierarchy, and texture.
            </p>
          )}

          {/* Spring Physics Secondary Motion Section */}
          {physicsRigs.length > 0 && (
            <div className="mt-3.5 space-y-2.5" data-testid="inspector-physics-section">
              <Separator />
              <div className="flex items-center justify-between gap-2">
                <h2 className="inline-flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                  <Wind className="h-3.5 w-3.5 text-[var(--accent-lagoon)]" aria-hidden="true" />
                  Spring Physics
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="inspector-physics-live-btn"
                    aria-pressed={physicsEnabled}
                    onClick={() => onTogglePhysicsEnabled(!physicsEnabled)}
                    className="rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-colors"
                    style={{
                      backgroundColor: physicsEnabled
                        ? 'color-mix(in srgb, var(--accent-lagoon) 16%, transparent)'
                        : 'var(--dcc-bar)',
                      borderColor: physicsEnabled ? 'var(--accent-lagoon)' : 'var(--dcc-border)',
                      color: physicsEnabled ? 'var(--accent-lagoon)' : 'var(--fg-muted)',
                    }}
                  >
                    {physicsEnabled ? 'Live' : 'Muted'}
                  </button>
                  <button
                    type="button"
                    data-testid="physics-reset-btn"
                    onClick={onResetPhysics}
                    aria-label="Reset spring physics simulation"
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    Reset
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {physicsRigs.map((rig) => (
                  <SpringPhysicsRigCard
                    key={rig.rigId}
                    rig={rig}
                    onUpdate={onUpdatePhysicsRig}
                  />
                ))}
              </div>
            </div>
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
                  backgroundColor:
                    'color-mix(in srgb, var(--semantic-destructive) 12%, var(--dcc-bar))',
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
