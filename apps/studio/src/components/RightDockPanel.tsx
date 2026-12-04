'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Chip, Separator, Tabs } from '@heroui/react';
import {
  AlertTriangle,
  Blend,
  Bot,
  Check,
  Copy,
  Diamond,
  FlipHorizontal2,
  Grid3x3,
  History,
  ImageUp,
  Plug,
  PlugZap,
  Plus,
  PowerOff,
  Redo2,
  RotateCcw,
  Scan,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  User,
  Wind,
  X,
} from 'lucide-react';
import type {
  BlendMode,
  CommandHistoryEntry,
  DrawItemSnapshot,
  HistoryStateSnapshot,
  MaskMode,
  Parameter2DSnapshot,
  ParameterSnapshot,
  PhysicsRigSnapshot,
  SceneNodeSummary,
  Transform2DInput,
  WarpBindingTarget,
  WarpDeformerSnapshot,
  WarpMirrorAxis,
} from '@hayat2d/sdk';
import type {
  ActiveTool,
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
  onPreviewNodeOpacity: (nodeId: number, opacity: number) => void;
  onClearNodeOpacityPreview: (nodeId: number) => void;
  onSetNodeDrawOrder: (nodeId: number, drawOrder: number) => void;
  onReparentNode: (nodeId: number, parentId: number | null) => void;
  onSetNodeBlendMode: (nodeId: number, blendMode: BlendMode) => void;
  onSetNodeMasking: (
    nodeId: number,
    maskMode: MaskMode,
    maskSourceIds: number[],
    maskThreshold: number
  ) => void;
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
  onPreviewPhysicsRig: (config: {
    rigId: number;
    enabled: boolean;
    stiffness: number;
    damping: number;
    inputGain: number;
    velocityGain: number;
  }) => void;
  onClearPhysicsRigPreview: (rigId: number) => void;
  activeTool: ActiveTool;
  parameters: ParameterSnapshot[];
  parameters2D: Parameter2DSnapshot[];
  warpDeformers: WarpDeformerSnapshot[];
  selectedWarpId: number | null;
  activeWarpBindingTarget: WarpBindingTarget | null;
  onSelectWarp: (deformerId: number) => void;
  onEditWarpCage: (deformerId: number) => void;
  onSelectWarpBindingTarget: (target: WarpBindingTarget | null) => void;
  onBindWarpParameter: (deformerId: number, target: WarpBindingTarget) => void;
  onUnbindWarpParameter: (deformerId: number, target: WarpBindingTarget) => void;
  onSnap2DToKnot: (paramId: number, x: number, y: number) => void;
  onCreateWarpDeformer: (
    name: string,
    parentNodeId: number | null,
    targetNodeIds: number[],
    cols: number,
    rows: number
  ) => void;
  onUpdateWarpDeformerConfig: (config: {
    deformerId: number;
    name?: string;
    enabled?: boolean;
    targetNodeIds?: number[];
  }) => void;
  onResetWarpDeformer: (deformerId: number, bindingTarget?: WarpBindingTarget | null) => void;
  onSynthesizeWarp2DCorners: (deformerId: number, paramId: number) => void;
  onMirrorWarpKeyform: (
    deformerId: number,
    bindingTarget: WarpBindingTarget | null,
    axis: WarpMirrorAxis
  ) => void;
  onDeleteWarpDeformer: (deformerId: number) => void;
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
  onPreview,
  onClearPreview,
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
  onPreview: (config: {
    rigId: number;
    enabled: boolean;
    stiffness: number;
    damping: number;
    inputGain: number;
    velocityGain: number;
  }) => void;
  onClearPreview: (rigId: number) => void;
}) {
  const [stiffness, setStiffness] = useState(rig.stiffness);
  const [damping, setDamping] = useState(rig.damping);
  const [inputGain, setInputGain] = useState(rig.inputGain);
  const [velocityGain, setVelocityGain] = useState(rig.velocityGain);
  const draggingRef = useRef(false);
  const persistedBeforeDragRef = useRef<{
    enabled: boolean;
    stiffness: number;
    damping: number;
    inputGain: number;
    velocityGain: number;
  } | null>(null);

  useEffect(() => {
    if (draggingRef.current) return;
    setStiffness(rig.stiffness);
    setDamping(rig.damping);
    setInputGain(rig.inputGain);
    setVelocityGain(rig.velocityGain);
  }, [rig.rigId, rig.stiffness, rig.damping, rig.inputGain, rig.velocityGain]);

  const buildConfig = (overrides?: {
    enabled?: boolean;
    stiffness?: number;
    damping?: number;
    inputGain?: number;
    velocityGain?: number;
  }) => ({
    rigId: rig.rigId,
    enabled: overrides?.enabled ?? rig.enabled,
    stiffness: overrides?.stiffness ?? stiffness,
    damping: overrides?.damping ?? damping,
    inputGain: overrides?.inputGain ?? inputGain,
    velocityGain: overrides?.velocityGain ?? velocityGain,
  });

  const beginDrag = () => {
    draggingRef.current = true;
    persistedBeforeDragRef.current = {
      enabled: rig.enabled,
      stiffness: rig.stiffness,
      damping: rig.damping,
      inputGain: rig.inputGain,
      velocityGain: rig.velocityGain,
    };
  };

  const commit = (overrides?: {
    enabled?: boolean;
    stiffness?: number;
    damping?: number;
    inputGain?: number;
    velocityGain?: number;
  }) => {
    const next = buildConfig(overrides);
    const baseline = persistedBeforeDragRef.current ?? rig;
    persistedBeforeDragRef.current = null;
    if (
      next.enabled === baseline.enabled &&
      Math.abs(next.stiffness - baseline.stiffness) < 1e-4 &&
      Math.abs(next.damping - baseline.damping) < 1e-4 &&
      Math.abs(next.inputGain - baseline.inputGain) < 1e-4 &&
      Math.abs(next.velocityGain - baseline.velocityGain) < 1e-4
    ) {
      onClearPreview(rig.rigId);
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
            onPointerDown={beginDrag}
            onChange={(e) => {
              const v = Number(e.target.value);
              setStiffness(v);
              if (draggingRef.current) {
                onPreview(buildConfig({ stiffness: v }));
              } else {
                commit({ stiffness: v });
              }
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
            onPointerDown={beginDrag}
            onChange={(e) => {
              const v = Number(e.target.value);
              setDamping(v);
              if (draggingRef.current) {
                onPreview(buildConfig({ damping: v }));
              } else {
                commit({ damping: v });
              }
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
            onPointerDown={beginDrag}
            onChange={(e) => {
              const v = Number(e.target.value);
              setInputGain(v);
              if (draggingRef.current) {
                onPreview(buildConfig({ inputGain: v }));
              } else {
                commit({ inputGain: v });
              }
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
            onPointerDown={beginDrag}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVelocityGain(v);
              if (draggingRef.current) {
                onPreview(buildConfig({ velocityGain: v }));
              } else {
                commit({ velocityGain: v });
              }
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
  onPreviewNodeOpacity,
  onClearNodeOpacityPreview,
  onSetNodeDrawOrder,
  onReparentNode,
  onSetNodeBlendMode,
  onSetNodeMasking,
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
  onPreviewPhysicsRig,
  onClearPhysicsRigPreview,
  activeTool,
  parameters,
  parameters2D,
  warpDeformers,
  selectedWarpId,
  activeWarpBindingTarget,
  onSelectWarp,
  onEditWarpCage,
  onSelectWarpBindingTarget,
  onBindWarpParameter,
  onUnbindWarpParameter,
  onSnap2DToKnot,
  onCreateWarpDeformer,
  onUpdateWarpDeformerConfig,
  onResetWarpDeformer,
  onSynthesizeWarp2DCorners,
  onMirrorWarpKeyform,
  onDeleteWarpDeformer,
}: RightDockPanelProps) {
  const [txDraft, setTxDraft] = useState('0.00');
  const [tyDraft, setTyDraft] = useState('0.00');
  const [rotDegDraft, setRotDegDraft] = useState('0.0');
  const [sxDraft, setSxDraft] = useState('1.00');
  const [syDraft, setSyDraft] = useState('1.00');
  const [drawOrderDraft, setDrawOrderDraft] = useState('0');
  const [opacityDraft, setOpacityDraft] = useState(100);
  const [maskThresholdDraft, setMaskThresholdDraft] = useState(0.5);
  const [autoMeshDensity, setAutoMeshDensity] = useState(6);
  const opacityDraggingRef = useRef(false);
  const maskThresholdDraggingRef = useRef(false);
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
    if (!opacityDraggingRef.current) {
      setOpacityDraft(Math.round(selectedNode.opacity * 100));
    }
    if (!maskThresholdDraggingRef.current) {
      setMaskThresholdDraft(selectedNode.maskThreshold);
    }
  }, [
    selectedNode?.nodeId,
    selectedNode?.transform.translation[0],
    selectedNode?.transform.translation[1],
    selectedNode?.transform.rotation,
    selectedNode?.transform.scale[0],
    selectedNode?.transform.scale[1],
    selectedNode?.drawOrder,
    selectedNode?.opacity,
    selectedNode?.maskThreshold,
  ]);

  const validParentCandidates = useMemo(() => {
    if (!selectedNode) return [];
    const forbidden = collectDescendantIds(nodes, selectedNode.nodeId);
    return nodes.filter((n) => !forbidden.has(n.nodeId));
  }, [nodes, selectedNode]);

  const maskSourceCandidates = useMemo(() => {
    if (!selectedNode) return [];
    return nodes.filter((n) => n.nodeId !== selectedNode.nodeId);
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
    if (Math.abs(clamped - selectedNode.opacity) < 0.005) {
      onClearNodeOpacityPreview(selectedNode.nodeId);
      return;
    }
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
                      const clamped = Math.max(0, Math.min(100, next)) / 100;
                      if (opacityDraggingRef.current) {
                        onPreviewNodeOpacity(selectedNode.nodeId, clamped);
                      } else {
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

              {/* Clipping Masks & Linear Blend Mode (Slice 09) */}
              <div className="space-y-2.5" data-testid="inspector-mask-section">
                <div className="flex items-center justify-between">
                  <h2 className="inline-flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                    <Blend className="h-3.5 w-3.5 text-[var(--accent-lagoon)]" aria-hidden="true" />
                    Clipping & Blend
                  </h2>
                  {selectedNode.maskMode !== 'none' && (
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--accent-lagoon)]">
                      <Scissors className="h-2.5 w-2.5" aria-hidden="true" />
                      {selectedNode.maskMode === 'mask' ? 'Clip' : 'Cutout'} (
                      {selectedNode.maskSourceIds.length})
                    </span>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="inspector-blend-mode"
                    className="mb-1 block text-[11px] font-medium text-[var(--fg-muted)]"
                  >
                    Blend Mode (Linear Space)
                  </label>
                  <select
                    id="inspector-blend-mode"
                    data-testid="inspector-blend-mode"
                    value={selectedNode.blendMode}
                    onChange={(e) => {
                      const next = e.target.value as BlendMode;
                      if (next !== selectedNode.blendMode) {
                        onSetNodeBlendMode(selectedNode.nodeId, next);
                      }
                    }}
                    className="h-7 w-full rounded border px-2 text-xs text-[var(--fg-primary)]"
                    style={{
                      backgroundColor: 'var(--field-background)',
                      borderColor: 'var(--field-border)',
                    }}
                  >
                    <option value="normal">Normal (Source-Over)</option>
                    <option value="multiply">Multiply</option>
                    <option value="screen">Screen</option>
                    <option value="additive">Additive (Glow)</option>
                  </select>
                </div>

                <div>
                  <span className="mb-1 block text-[11px] font-medium text-[var(--fg-muted)]">
                    Stencil Mask Mode
                  </span>
                  <div
                    role="group"
                    aria-label="Stencil mask mode"
                    className="grid grid-cols-3 gap-1"
                  >
                    {(
                      [
                        { id: 'none', label: 'None' },
                        { id: 'mask', label: 'Clip' },
                        { id: 'dodge_mask', label: 'Cutout' },
                      ] as const
                    ).map((opt) => {
                      const active = selectedNode.maskMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`inspector-mask-mode-${opt.id}`}
                          aria-pressed={active}
                          onClick={() => {
                            if (selectedNode.maskMode === opt.id) return;
                            onSetNodeMasking(
                              selectedNode.nodeId,
                              opt.id,
                              selectedNode.maskSourceIds,
                              selectedNode.maskThreshold
                            );
                          }}
                          className="h-7 rounded border px-1.5 text-[11px] font-medium transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'color-mix(in srgb, var(--accent-lagoon) 18%, var(--dcc-bar))'
                              : 'var(--dcc-bar)',
                            borderColor: active ? 'var(--accent-lagoon)' : 'var(--dcc-border)',
                            color: active ? 'var(--fg-primary)' : 'var(--fg-muted)',
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {selectedNode.maskMode !== 'none' && (
                  <div
                    className="space-y-2 rounded border p-2"
                    style={{
                      backgroundColor: 'var(--dcc-bar)',
                      borderColor: 'var(--dcc-border)',
                    }}
                  >
                    <div>
                      <div className="mb-1 flex items-center justify-between text-[11px]">
                        <span className="font-medium text-[var(--fg-secondary)]">Mask Sources</span>
                        <span className="tabular-nums font-mono text-[10px] text-[var(--fg-muted)]">
                          {selectedNode.maskSourceIds.length} active
                        </span>
                      </div>
                      {maskSourceCandidates.length === 0 ? (
                        <p className="text-[10px] text-[var(--fg-muted)]">
                          Add another part to use as a stencil mask source.
                        </p>
                      ) : (
                        <div className="dcc-scroll max-h-28 space-y-1 overflow-y-auto pr-0.5">
                          {maskSourceCandidates.map((candidate) => {
                            const checked = selectedNode.maskSourceIds.includes(candidate.nodeId);
                            return (
                              <label
                                key={candidate.nodeId}
                                className="flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-0.5 text-[11px] transition-colors hover:bg-[var(--dcc-panel-hover)]"
                              >
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <input
                                    type="checkbox"
                                    data-testid={`inspector-mask-source-${candidate.nodeId}`}
                                    checked={checked}
                                    onChange={(e) => {
                                      const nextIds = e.target.checked
                                        ? [...selectedNode.maskSourceIds, candidate.nodeId]
                                        : selectedNode.maskSourceIds.filter(
                                            (id) => id !== candidate.nodeId
                                          );
                                      onSetNodeMasking(
                                        selectedNode.nodeId,
                                        selectedNode.maskMode,
                                        nextIds,
                                        selectedNode.maskThreshold
                                      );
                                    }}
                                    className="h-3.5 w-3.5 cursor-pointer accent-[var(--accent-lagoon)]"
                                  />
                                  <span className="truncate text-[var(--fg-primary)]">
                                    {candidate.name}
                                  </span>
                                </span>
                                {!candidate.visible && (
                                  <span className="shrink-0 font-mono text-[9px] text-[var(--fg-muted)]">
                                    hidden
                                  </span>
                                )}
                              </label>
                            );
                          })}
                        </div>
                      )}
                      {selectedNode.maskSourceIds.length === 0 && (
                        <p className="mt-1 text-[10px] text-[var(--semantic-warning)]">
                          Select one or more source parts above to activate stencil clipping.
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="mb-0.5 flex items-center justify-between text-[10px]">
                        <label
                          htmlFor="inspector-mask-threshold"
                          className="font-medium text-[var(--fg-muted)]"
                        >
                          Alpha Threshold
                        </label>
                        <span className="tabular-nums font-mono text-[var(--fg-primary)]">
                          {maskThresholdDraft.toFixed(2)}
                        </span>
                      </div>
                      <input
                        id="inspector-mask-threshold"
                        data-testid="inspector-mask-threshold"
                        type="range"
                        min={0.05}
                        max={0.95}
                        step={0.05}
                        value={maskThresholdDraft}
                        onPointerDown={() => {
                          maskThresholdDraggingRef.current = true;
                        }}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setMaskThresholdDraft(v);
                          if (!maskThresholdDraggingRef.current) {
                            onSetNodeMasking(
                              selectedNode.nodeId,
                              selectedNode.maskMode,
                              selectedNode.maskSourceIds,
                              v
                            );
                          }
                        }}
                        onPointerUp={(e) => {
                          maskThresholdDraggingRef.current = false;
                          const v = Number(e.currentTarget.value);
                          if (Math.abs(v - selectedNode.maskThreshold) > 1e-4) {
                            onSetNodeMasking(
                              selectedNode.nodeId,
                              selectedNode.maskMode,
                              selectedNode.maskSourceIds,
                              v
                            );
                          }
                        }}
                        onBlur={(e) => {
                          if (maskThresholdDraggingRef.current) {
                            maskThresholdDraggingRef.current = false;
                            const v = Number(e.currentTarget.value);
                            if (Math.abs(v - selectedNode.maskThreshold) > 1e-4) {
                              onSetNodeMasking(
                                selectedNode.nodeId,
                                selectedNode.maskMode,
                                selectedNode.maskSourceIds,
                                v
                              );
                            }
                          }
                        }}
                        className="h-1.5 w-full cursor-pointer accent-[var(--accent-lagoon)]"
                      />
                    </div>
                  </div>
                )}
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

          {/* Warp Deformer Cages Section (Slice 10) */}
          <div className="mt-3.5 space-y-2.5" data-testid="inspector-warp-section">
            <Separator />
            <div className="flex items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[var(--fg-secondary)]">
                <Grid3x3 className="h-3.5 w-3.5 text-[var(--accent-orchid)]" aria-hidden="true" />
                Warp Deformers
              </h2>
              <button
                type="button"
                data-testid="warp-create-btn"
                disabled={nodes.length === 0}
                onClick={() => {
                  const baseNode = selectedNode ?? nodes[0];
                  if (!baseNode) return;
                  const subtree = Array.from(collectDescendantIds(nodes, baseNode.nodeId));
                  const nextIndex = warpDeformers.length + 1;
                  onCreateWarpDeformer(
                    `${baseNode.name} Cage ${nextIndex}`,
                    baseNode.parentId,
                    subtree,
                    3,
                    3
                  );
                }}
                className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-colors hover:bg-[var(--dcc-panel-hover)] disabled:opacity-40"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-orchid) 14%, var(--dcc-bar))',
                  borderColor: 'var(--accent-orchid)',
                  color: 'var(--fg-primary)',
                }}
              >
                <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                New 3×3
              </button>
            </div>

            {warpDeformers.length === 0 ? (
              <p className="text-[11px] text-[var(--fg-muted)]">
                No warp deformer cages yet. Create a 3×3 lattice cage around the selected part to bend multiple layers together.
              </p>
            ) : (
              <div className="space-y-2">
                {warpDeformers.map((deformer) => {
                  const isSelected = selectedWarpId === deformer.deformerId;
                  const isEditingThis = activeTool === 'warp' && isSelected;
                  const parentNode =
                    deformer.parentNodeId !== null
                      ? nodes.find((n) => n.nodeId === deformer.parentNodeId) ?? null
                      : null;
                  return (
                    <div
                      key={deformer.deformerId}
                      data-testid={`warp-deformer-card-${deformer.deformerId}`}
                      className="space-y-2 rounded border p-2.5 transition-colors"
                      style={{
                        backgroundColor: 'var(--dcc-bar)',
                        borderColor: isSelected ? 'var(--accent-orchid)' : 'var(--dcc-border)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectWarp(deformer.deformerId)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate text-xs font-semibold text-[var(--fg-primary)]">
                            {deformer.name}
                          </div>
                          <div className="tabular-nums truncate font-mono text-[10px] text-[var(--fg-muted)]">
                            {deformer.cols}×{deformer.rows} grid · {deformer.targetNodeIds.length}{' '}
                            {deformer.targetNodeIds.length === 1 ? 'part' : 'parts'}
                            {parentNode ? ` · Parent: ${parentNode.name}` : ' · World'}
                          </div>
                        </button>
                        <label className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-[10px] font-medium text-[var(--fg-secondary)]">
                          <input
                            type="checkbox"
                            data-testid={`warp-enabled-${deformer.deformerId}`}
                            checked={deformer.enabled}
                            onChange={(e) =>
                              onUpdateWarpDeformerConfig({
                                deformerId: deformer.deformerId,
                                enabled: e.target.checked,
                              })
                            }
                            className="h-3.5 w-3.5 cursor-pointer accent-[var(--accent-orchid)]"
                          />
                          Active
                        </label>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid={`warp-edit-btn-${deformer.deformerId}`}
                          aria-pressed={isEditingThis}
                          onClick={() => onEditWarpCage(deformer.deformerId)}
                          className="flex h-6 flex-1 items-center justify-center gap-1 rounded border px-2 text-[11px] font-medium transition-colors hover:bg-[var(--dcc-panel-hover)]"
                          style={{
                            backgroundColor: isEditingThis
                              ? 'color-mix(in srgb, var(--accent-orchid) 22%, var(--dcc-panel))'
                              : 'var(--dcc-panel)',
                            borderColor: isEditingThis
                              ? 'var(--accent-orchid)'
                              : 'var(--dcc-border)',
                            color: isEditingThis ? 'var(--fg-primary)' : 'var(--fg-secondary)',
                          }}
                        >
                          <Grid3x3
                            className="h-3 w-3 text-[var(--accent-orchid)]"
                            aria-hidden="true"
                          />
                          {isEditingThis ? 'Editing Cage' : 'Edit Cage (W)'}
                        </button>
                        <button
                          type="button"
                          data-testid={`warp-reset-${deformer.deformerId}`}
                          onClick={() =>
                            onResetWarpDeformer(
                              deformer.deformerId,
                              isSelected ? activeWarpBindingTarget : null
                            )
                          }
                          aria-label={`Reset ${deformer.name}`}
                          title={
                            isSelected && activeWarpBindingTarget
                              ? 'Reset active parameter keyform offsets'
                              : 'Reset base cage handle offsets'
                          }
                          className="flex h-6 items-center gap-1 rounded border px-2 text-[11px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
                          style={{
                            backgroundColor: 'var(--dcc-panel)',
                            borderColor: 'var(--dcc-border)',
                          }}
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          {isSelected && activeWarpBindingTarget ? 'Reset Key' : 'Reset'}
                        </button>
                        <button
                          type="button"
                          data-testid={`warp-delete-${deformer.deformerId}`}
                          onClick={() => onDeleteWarpDeformer(deformer.deformerId)}
                          aria-label={`Delete ${deformer.name}`}
                          title="Delete warp deformer cage"
                          className="flex h-6 w-6 items-center justify-center rounded border text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--semantic-destructive)]"
                          style={{
                            backgroundColor: 'var(--dcc-panel)',
                            borderColor: 'var(--dcc-border)',
                          }}
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>

                      {isSelected && (
                        <div
                          className="space-y-2 border-t pt-2"
                          style={{ borderColor: 'var(--dcc-border)' }}
                          data-testid={`warp-bindings-section-${deformer.deformerId}`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="font-medium text-[var(--fg-secondary)]">
                              Parameter Keyforms
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                data-testid={`warp-mirror-active-${deformer.deformerId}`}
                                title="Mirror active warp keyform horizontally across cage center"
                                onClick={() =>
                                  onMirrorWarpKeyform(
                                    deformer.deformerId,
                                    activeWarpBindingTarget,
                                    'horizontal'
                                  )
                                }
                                className="inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[9px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
                                style={{
                                  backgroundColor: 'var(--dcc-panel)',
                                  borderColor: 'var(--dcc-border)',
                                }}
                              >
                                <FlipHorizontal2 className="h-2.5 w-2.5" aria-hidden="true" />
                                Mirror
                              </button>
                              <span className="tabular-nums font-mono text-[var(--fg-muted)]">
                                {deformer.param2DBindings.length + deformer.param1DBindings.length}{' '}
                                bound
                              </span>
                            </div>
                          </div>

                          {/* Base Pose authoring target */}
                          <button
                            type="button"
                            data-testid="warp-author-base"
                            aria-pressed={activeWarpBindingTarget === null}
                            onClick={() => onSelectWarpBindingTarget(null)}
                            className="flex w-full items-center justify-between gap-2 rounded border px-2 py-1 text-left text-[11px] transition-colors hover:bg-[var(--dcc-panel-hover)]"
                            style={{
                              backgroundColor:
                                activeWarpBindingTarget === null
                                  ? 'color-mix(in srgb, var(--accent-orchid) 18%, var(--dcc-panel))'
                                  : 'var(--dcc-panel)',
                              borderColor:
                                activeWarpBindingTarget === null
                                  ? 'var(--accent-orchid)'
                                  : 'var(--dcc-border)',
                              color:
                                activeWarpBindingTarget === null
                                  ? 'var(--fg-primary)'
                                  : 'var(--fg-secondary)',
                            }}
                          >
                            <span className="flex items-center gap-1.5 font-medium">
                              <span className="rounded bg-[var(--dcc-bar)] px-1 font-mono text-[9px] uppercase text-[var(--fg-muted)]">
                                Base
                              </span>
                              Base Pose
                            </span>
                            <span className="tabular-nums font-mono text-[9px] text-[var(--fg-muted)]">
                              {activeWarpBindingTarget === null ? 'Sculpting' : 'Select'}
                            </span>
                          </button>

                          {/* Bound 2D Parameters */}
                          {deformer.param2DBindings.map((b2) => {
                            const isTarget =
                              activeWarpBindingTarget?.kind === 'param_2d' &&
                              activeWarpBindingTarget.param_id === b2.paramId;
                            const yDescending = [...b2.yKnots].reverse();
                            return (
                              <div
                                key={`p2-${b2.paramId}`}
                                className="space-y-1.5 rounded border p-1.5"
                                style={{
                                  backgroundColor: isTarget
                                    ? 'color-mix(in srgb, var(--accent-orchid) 14%, var(--dcc-panel))'
                                    : 'var(--dcc-panel)',
                                  borderColor: isTarget
                                    ? 'var(--accent-orchid)'
                                    : 'var(--dcc-border)',
                                }}
                              >
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    data-testid={`warp-author-p2-${b2.paramId}`}
                                    aria-pressed={isTarget}
                                    onClick={() =>
                                      onSelectWarpBindingTarget({
                                        kind: 'param_2d',
                                        param_id: b2.paramId,
                                      })
                                    }
                                    className="flex min-w-0 flex-1 items-center justify-between gap-1.5 text-left text-[11px]"
                                  >
                                    <span className="flex min-w-0 items-center gap-1.5">
                                      <span
                                        className="shrink-0 rounded px-1 font-mono text-[9px] font-semibold uppercase"
                                        style={{
                                          backgroundColor:
                                            'color-mix(in srgb, var(--accent-orchid) 22%, var(--dcc-bar))',
                                          color: 'var(--accent-orchid)',
                                        }}
                                      >
                                        2D
                                      </span>
                                      <span className="truncate font-medium text-[var(--fg-primary)]">
                                        {b2.paramName}
                                      </span>
                                    </span>
                                    <span className="tabular-nums shrink-0 font-mono text-[9px] text-[var(--fg-muted)]">
                                      ({b2.effectiveX.toFixed(1)}, {b2.effectiveY.toFixed(1)})
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`warp-unbind-p2-${b2.paramId}`}
                                    aria-label={`Unbind ${b2.paramName}`}
                                    title={`Unbind ${b2.paramName} from ${deformer.name}`}
                                    onClick={() =>
                                      onUnbindWarpParameter(deformer.deformerId, {
                                        kind: 'param_2d',
                                        param_id: b2.paramId,
                                      })
                                    }
                                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--semantic-destructive)]"
                                  >
                                    <X className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                </div>

                                {/* Compact 2D Knot Snap Grid (Y top-to-bottom, X left-to-right) */}
                                <div
                                  className="grid gap-1"
                                  style={{
                                    gridTemplateColumns: `repeat(${Math.max(1, b2.xKnots.length)}, minmax(0, 1fr))`,
                                  }}
                                >
                                  {yDescending.map((ky) =>
                                    b2.xKnots.map((kx) => {
                                      const isCurrentKnot =
                                        b2.onExactKnot &&
                                        Math.abs(b2.nearestKnotX - kx) < 1e-3 &&
                                        Math.abs(b2.nearestKnotY - ky) < 1e-3;
                                      const fmtKnot = (v: number) =>
                                        Number.isInteger(v) ? String(v) : v.toFixed(1);
                                      const label =
                                        kx === 0 && ky === 0
                                          ? '0,0'
                                          : `${kx > 0 ? `+${fmtKnot(kx)}` : fmtKnot(kx)},${ky > 0 ? `+${fmtKnot(ky)}` : fmtKnot(ky)}`;
                                      return (
                                        <button
                                          key={`k-${kx}-${ky}`}
                                          type="button"
                                          data-testid={`warp-snap-p2-${b2.paramId}-${fmtKnot(kx)}-${fmtKnot(ky)}`}
                                          title={`Snap ${b2.paramName} to (${fmtKnot(kx)}, ${fmtKnot(ky)})`}
                                          onClick={() => {
                                            onSelectWarpBindingTarget({
                                              kind: 'param_2d',
                                              param_id: b2.paramId,
                                            });
                                            onSnap2DToKnot(b2.paramId, kx, ky);
                                          }}
                                          className="tabular-nums flex h-5 items-center justify-center rounded border font-mono text-[9px] font-medium transition-colors hover:bg-[var(--dcc-panel-hover)]"
                                          style={{
                                            backgroundColor: isCurrentKnot
                                              ? 'color-mix(in srgb, var(--accent-sunlight) 20%, var(--dcc-bar))'
                                              : 'var(--dcc-bar)',
                                            borderColor: isCurrentKnot
                                              ? 'var(--accent-sunlight)'
                                              : 'var(--dcc-border)',
                                            color: isCurrentKnot
                                              ? 'var(--accent-sunlight)'
                                              : 'var(--fg-secondary)',
                                          }}
                                        >
                                          {label}
                                        </button>
                                      );
                                    })
                                  )}
                                </div>

                                {/* Pro Rigging Actions: Mirror current knot horizontally & Synthesize 4 Corners */}
                                <div className="flex items-center gap-1 pt-0.5">
                                  <button
                                    type="button"
                                    data-testid={`warp-mirror-p2-${b2.paramId}`}
                                    title={`Mirror current ${b2.paramName} knot horizontally to opposite side`}
                                    onClick={() => {
                                      const target: WarpBindingTarget = {
                                        kind: 'param_2d',
                                        param_id: b2.paramId,
                                      };
                                      onSelectWarpBindingTarget(target);
                                      onMirrorWarpKeyform(
                                        deformer.deformerId,
                                        target,
                                        'horizontal'
                                      );
                                    }}
                                    className="flex h-6 flex-1 items-center justify-center gap-1 rounded border px-1.5 text-[10px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
                                    style={{
                                      backgroundColor: 'var(--dcc-bar)',
                                      borderColor: 'var(--dcc-border)',
                                    }}
                                  >
                                    <FlipHorizontal2
                                      className="h-3 w-3 text-[var(--accent-lagoon)]"
                                      aria-hidden="true"
                                    />
                                    Mirror ↔
                                  </button>
                                  {b2.xKnots.length >= 3 && b2.yKnots.length >= 3 && (
                                    <button
                                      type="button"
                                      data-testid={`warp-synth-corners-${b2.paramId}`}
                                      title="Synthesize all 4 diagonal corner keyforms from Left/Right + Up/Down cardinals"
                                      onClick={() => {
                                        onSelectWarpBindingTarget({
                                          kind: 'param_2d',
                                          param_id: b2.paramId,
                                        });
                                        onSynthesizeWarp2DCorners(
                                          deformer.deformerId,
                                          b2.paramId
                                        );
                                      }}
                                      className="flex h-6 flex-[1.35] items-center justify-center gap-1 rounded border px-1.5 text-[10px] font-semibold transition-colors hover:bg-[var(--dcc-panel-hover)]"
                                      style={{
                                        backgroundColor:
                                          'color-mix(in srgb, var(--accent-orchid) 14%, var(--dcc-bar))',
                                        borderColor: 'var(--accent-orchid)',
                                        color: 'var(--fg-primary)',
                                      }}
                                    >
                                      <Sparkles
                                        className="h-3 w-3 text-[var(--accent-orchid)]"
                                        aria-hidden="true"
                                      />
                                      Synthesize 4 Corners
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}

                          {/* Bound 1D Parameters */}
                          {deformer.param1DBindings.map((b1) => {
                            const isTarget =
                              activeWarpBindingTarget?.kind === 'param_1d' &&
                              activeWarpBindingTarget.param_id === b1.paramId;
                            return (
                              <div
                                key={`p1-${b1.paramId}`}
                                className="space-y-1.5 rounded border p-1.5"
                                style={{
                                  backgroundColor: isTarget
                                    ? 'color-mix(in srgb, var(--accent-orchid) 14%, var(--dcc-panel))'
                                    : 'var(--dcc-panel)',
                                  borderColor: isTarget
                                    ? 'var(--accent-orchid)'
                                    : 'var(--dcc-border)',
                                }}
                              >
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    data-testid={`warp-author-p1-${b1.paramId}`}
                                    aria-pressed={isTarget}
                                    onClick={() =>
                                      onSelectWarpBindingTarget({
                                        kind: 'param_1d',
                                        param_id: b1.paramId,
                                      })
                                    }
                                    className="flex min-w-0 flex-1 items-center justify-between gap-1.5 text-left text-[11px]"
                                  >
                                    <span className="flex min-w-0 items-center gap-1.5">
                                      <span
                                        className="shrink-0 rounded px-1 font-mono text-[9px] font-semibold uppercase"
                                        style={{
                                          backgroundColor:
                                            'color-mix(in srgb, var(--accent-lagoon) 20%, var(--dcc-bar))',
                                          color: 'var(--accent-lagoon)',
                                        }}
                                      >
                                        1D
                                      </span>
                                      <span className="truncate font-medium text-[var(--fg-primary)]">
                                        {b1.paramName}
                                      </span>
                                    </span>
                                    <span className="tabular-nums shrink-0 font-mono text-[9px] text-[var(--fg-muted)]">
                                      {b1.effectiveValue.toFixed(2)}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`warp-unbind-p1-${b1.paramId}`}
                                    aria-label={`Unbind ${b1.paramName}`}
                                    title={`Unbind ${b1.paramName} from ${deformer.name}`}
                                    onClick={() =>
                                      onUnbindWarpParameter(deformer.deformerId, {
                                        kind: 'param_1d',
                                        param_id: b1.paramId,
                                      })
                                    }
                                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--semantic-destructive)]"
                                  >
                                    <X className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                </div>

                                <div className="flex flex-wrap gap-1">
                                  {b1.keyValues.map((kv, idx) => {
                                    const isMatched = b1.matchedKeyformIndex === idx;
                                    return (
                                      <button
                                        key={`${b1.paramId}-${kv}`}
                                        type="button"
                                        data-testid={`warp-snap-p1-${b1.paramId}-${idx}`}
                                        onClick={() => {
                                          onSelectWarpBindingTarget({
                                            kind: 'param_1d',
                                            param_id: b1.paramId,
                                          });
                                          onSnapToKeyform(b1.paramId, kv);
                                        }}
                                        className="tabular-nums inline-flex h-5 items-center gap-1 rounded border px-1.5 font-mono text-[9px] font-medium transition-colors hover:bg-[var(--dcc-panel-hover)]"
                                        style={{
                                          backgroundColor: isMatched
                                            ? 'color-mix(in srgb, var(--accent-sunlight) 20%, var(--dcc-bar))'
                                            : 'var(--dcc-bar)',
                                          borderColor: isMatched
                                            ? 'var(--accent-sunlight)'
                                            : 'var(--dcc-border)',
                                          color: isMatched
                                            ? 'var(--accent-sunlight)'
                                            : 'var(--fg-secondary)',
                                        }}
                                      >
                                        <Diamond className="h-2 w-2" aria-hidden="true" />
                                        {kv.toFixed(2)}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}

                          {/* Bind Parameter Dropdown */}
                          {(() => {
                            const bound2DIds = new Set(
                              deformer.param2DBindings.map((b) => b.paramId)
                            );
                            const bound1DIds = new Set(
                              deformer.param1DBindings.map((b) => b.paramId)
                            );
                            const available2D = parameters2D.filter(
                              (p) => !bound2DIds.has(p.paramId)
                            );
                            const available1D = parameters.filter(
                              (p) => !bound1DIds.has(p.paramId)
                            );
                            if (available2D.length === 0 && available1D.length === 0) {
                              return null;
                            }
                            return (
                              <select
                                aria-label={`Bind parameter to ${deformer.name}`}
                                data-testid={`warp-bind-select-${deformer.deformerId}`}
                                value=""
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  if (!raw) return;
                                  const [kind, idStr] = raw.split(':');
                                  const paramId = Number.parseInt(idStr, 10);
                                  if (!Number.isFinite(paramId)) return;
                                  if (kind === 'param_2d' || kind === 'param_1d') {
                                    onBindWarpParameter(deformer.deformerId, {
                                      kind,
                                      param_id: paramId,
                                    });
                                  }
                                }}
                                className="h-6 w-full cursor-pointer rounded border px-1.5 text-[11px] text-[var(--fg-secondary)] focus:border-[var(--accent-orchid)] focus:outline-none"
                                style={{
                                  backgroundColor: 'var(--dcc-panel)',
                                  borderColor: 'var(--dcc-border)',
                                }}
                              >
                                <option value="">+ Bind parameter to cage…</option>
                                {available2D.map((p2) => (
                                  <option key={`p2:${p2.paramId}`} value={`param_2d:${p2.paramId}`}>
                                    [2D] {p2.name}
                                  </option>
                                ))}
                                {available1D.map((p1) => (
                                  <option key={`p1:${p1.paramId}`} value={`param_1d:${p1.paramId}`}>
                                    [1D] {p1.name}
                                  </option>
                                ))}
                              </select>
                            );
                          })()}
                        </div>
                      )}

                      {isSelected && nodes.length > 0 && (
                        <div className="border-t pt-1.5" style={{ borderColor: 'var(--dcc-border)' }}>
                          <div className="mb-1 flex items-center justify-between text-[10px]">
                            <span className="font-medium text-[var(--fg-secondary)]">
                              Bound Parts
                            </span>
                            <span className="tabular-nums font-mono text-[var(--fg-muted)]">
                              {deformer.targetNodeIds.length} bound
                            </span>
                          </div>
                          <div className="dcc-scroll max-h-24 space-y-0.5 overflow-y-auto pr-0.5">
                            {nodes.map((node) => {
                              const bound = deformer.targetNodeIds.includes(node.nodeId);
                              const isLastBound = bound && deformer.targetNodeIds.length <= 1;
                              return (
                                <label
                                  key={node.nodeId}
                                  className="flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-0.5 text-[11px] transition-colors hover:bg-[var(--dcc-panel-hover)]"
                                >
                                  <span className="flex min-w-0 items-center gap-1.5">
                                    <input
                                      type="checkbox"
                                      data-testid={`warp-target-${deformer.deformerId}-${node.nodeId}`}
                                      checked={bound}
                                      disabled={isLastBound}
                                      onChange={(e) => {
                                        const nextTargets = e.target.checked
                                          ? [...deformer.targetNodeIds, node.nodeId]
                                          : deformer.targetNodeIds.filter(
                                              (id) => id !== node.nodeId
                                            );
                                        if (nextTargets.length > 0) {
                                          onUpdateWarpDeformerConfig({
                                            deformerId: deformer.deformerId,
                                            targetNodeIds: nextTargets,
                                          });
                                        }
                                      }}
                                      className="h-3 w-3 cursor-pointer accent-[var(--accent-orchid)] disabled:opacity-40"
                                    />
                                    <span className="truncate text-[var(--fg-primary)]">
                                      {node.name}
                                    </span>
                                  </span>
                                  <span className="tabular-nums shrink-0 font-mono text-[9px] text-[var(--fg-muted)]">
                                    #{node.nodeId}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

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
                    onPreview={onPreviewPhysicsRig}
                    onClearPreview={onClearPhysicsRigPreview}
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
