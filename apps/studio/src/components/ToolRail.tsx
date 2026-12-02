'use client';

import React from 'react';
import {
  Crosshair,
  Grid2x2,
  Grid3x3,
  Hand,
  Maximize2,
  MousePointer2,
  PenTool,
  SlidersHorizontal,
} from 'lucide-react';
import type { ActiveTool } from './dccTypes';

interface ToolRailProps {
  activeTool: ActiveTool;
  onSelectTool: (tool: ActiveTool) => void;
  showWireframe: boolean;
  onToggleWireframe: () => void;
  showVertices: boolean;
  onToggleVertices: () => void;
  onResetView: () => void;
}

export function ToolRail({
  activeTool,
  onSelectTool,
  showWireframe,
  onToggleWireframe,
  showVertices,
  onToggleVertices,
  onResetView,
}: ToolRailProps) {
  const tools: Array<{
    id: ActiveTool;
    label: string;
    shortcut: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'select',
      label: 'Select / Transform',
      shortcut: 'V',
      icon: <MousePointer2 className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'deform',
      label: 'Parameter Deform',
      shortcut: 'P',
      icon: <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'sculpt',
      label: 'Sculpt Vertices',
      shortcut: 'S',
      icon: <PenTool className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'warp',
      label: 'Warp Deformer Cage',
      shortcut: 'W',
      icon: <Grid3x3 className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'pan',
      label: 'Pan Viewport',
      shortcut: 'H',
      icon: <Hand className="h-4 w-4" aria-hidden="true" />,
    },
  ];

  return (
    <nav
      aria-label="Rigging tools"
      className="flex w-11 shrink-0 flex-col items-center gap-1 border-r py-2 select-none"
      style={{
        backgroundColor: 'var(--dcc-bar)',
        borderColor: 'var(--dcc-border)',
      }}
    >
      {tools.map((tool) => {
        const isActive = activeTool === tool.id;
        return (
          <button
            key={tool.id}
            type="button"
            data-testid={`tool-${tool.id}-btn`}
            onClick={() => onSelectTool(tool.id)}
            aria-label={`${tool.label} (${tool.shortcut})`}
            aria-pressed={isActive}
            title={`${tool.label} (${tool.shortcut})`}
            className="relative flex h-8 w-8 items-center justify-center rounded transition-colors"
            style={{
              backgroundColor: isActive ? 'var(--dcc-panel-hover)' : 'transparent',
              color: isActive ? 'var(--fg-primary)' : 'var(--fg-muted)',
            }}
          >
            {isActive && (
              <span
                className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r"
                style={{ backgroundColor: 'var(--accent-primary)' }}
                aria-hidden="true"
              />
            )}
            {tool.icon}
          </button>
        );
      })}

      <div
        className="my-1.5 h-px w-6"
        style={{ backgroundColor: 'var(--dcc-border)' }}
        aria-hidden="true"
      />

      <button
        type="button"
        onClick={onToggleWireframe}
        aria-label="Toggle mesh wireframe overlay (M)"
        aria-pressed={showWireframe}
        title="Mesh Wireframe (M)"
        className="flex h-8 w-8 items-center justify-center rounded transition-colors"
        style={{
          backgroundColor: showWireframe
            ? 'color-mix(in srgb, var(--accent-lagoon) 18%, transparent)'
            : 'transparent',
          color: showWireframe ? 'var(--accent-lagoon)' : 'var(--fg-muted)',
        }}
      >
        <Grid2x2 className="h-4 w-4" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onToggleVertices}
        aria-label="Toggle mesh vertex handles (K)"
        aria-pressed={showVertices}
        title="Vertex Handles (K)"
        className="flex h-8 w-8 items-center justify-center rounded transition-colors"
        style={{
          backgroundColor: showVertices
            ? 'color-mix(in srgb, var(--accent-sunlight) 18%, transparent)'
            : 'transparent',
          color: showVertices ? 'var(--accent-sunlight)' : 'var(--fg-muted)',
        }}
      >
        <Crosshair className="h-4 w-4" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onResetView}
        aria-label="Reset camera view (F)"
        title="Fit Canvas (F)"
        className="mt-auto flex h-8 w-8 items-center justify-center rounded text-[var(--fg-muted)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
      >
        <Maximize2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </nav>
  );
}
