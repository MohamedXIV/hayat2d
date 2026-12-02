'use client';

import React, { useRef } from 'react';
import {
  Download,
  FileUp,
  FolderOpen,
  Layers,
  Maximize2,
  Moon,
  Package,
  Plug,
  PlugZap,
  Redo2,
  Sun,
  Undo2,
} from 'lucide-react';
import type { FixtureName, HistoryStateSnapshot } from '@hayat2d/sdk';
import { STUDIO_FIXTURES, type McpSessionClientState } from './dccTypes';

interface StudioTopBarProps {
  fixture: FixtureName;
  projectId: string;
  onSelectFixture: (fixture: Exclude<FixtureName, 'loaded-project'>) => void;
  onSaveProject: () => void;
  onOpenProjectFile: (file: File) => void;
  onImportArtFile: (file: File) => void;
  onImportSamplePsd: () => void;
  onOpenExport: () => void;
  documentRevision: number;
  history: HistoryStateSnapshot | null;
  onUndo: () => void;
  onRedo: () => void;
  zoomPercent: number;
  onResetView: () => void;
  mcpSession: McpSessionClientState | null;
  onOpenMcpPanel: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

export function StudioTopBar({
  fixture,
  projectId,
  onSelectFixture,
  onSaveProject,
  onOpenProjectFile,
  onImportArtFile,
  onImportSamplePsd,
  onOpenExport,
  documentRevision,
  history,
  onUndo,
  onRedo,
  zoomPercent,
  onResetView,
  mcpSession,
  onOpenMcpPanel,
  theme,
  onToggleTheme,
}: StudioTopBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const artInputRef = useRef<HTMLInputElement | null>(null);
  const canUndo = history?.canUndo ?? false;
  const canRedo = history?.canRedo ?? false;
  const mcpConnected = mcpSession !== null && mcpSession.streamStatus !== 'disconnected';

  return (
    <header
      className="flex h-10 shrink-0 items-center justify-between border-b px-2.5 select-none"
      style={{
        backgroundColor: 'var(--dcc-bar)',
        borderColor: 'var(--dcc-border)',
      }}
    >
      {/* Left: Brand emblem + Scene selector + Native Save/Open + PSD/PNG Import + Revision */}
      <div className="flex min-w-0 items-center gap-1.5">
        <div className="flex items-center gap-1.5 pr-1">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <path
              d="M12 2.5C14.8 6.1 19.5 7.4 19.5 12.6C19.5 16.9 16.2 20.5 12 20.5C7.8 20.5 4.5 16.9 4.5 12.6C4.5 7.4 9.2 6.1 12 2.5Z"
              fill="var(--accent-primary)"
              fillOpacity="0.92"
            />
            <path
              d="M12 7.2L15.4 13.5L12 17.5L8.6 13.5L12 7.2Z"
              stroke="var(--accent-lagoon)"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
          <span className="font-display text-xs font-bold tracking-tight text-[var(--fg-primary)]">
            Hayat2D
          </span>
        </div>

        <span className="text-[var(--dcc-border-strong)]" aria-hidden="true">
          /
        </span>

        <label className="sr-only" htmlFor="studio-scene-select">
          Active scene fixture
        </label>
        <select
          id="studio-scene-select"
          aria-label="Active scene fixture"
          value={fixture}
          onChange={(e) => {
            const val = e.target.value as FixtureName;
            if (val !== 'loaded-project') {
              onSelectFixture(val);
            }
          }}
          className="h-7 max-w-[196px] truncate rounded border px-2 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--dcc-border-strong)]"
          style={{
            backgroundColor: 'var(--dcc-panel)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          {fixture === 'loaded-project' && (
            <option value="loaded-project">Loaded: {projectId}</option>
          )}
          {STUDIO_FIXTURES.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>

        {/* Native .hayat Save / Open */}
        <div
          className="flex items-center overflow-hidden rounded border"
          style={{
            backgroundColor: 'var(--dcc-panel)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          <button
            type="button"
            onClick={onSaveProject}
            aria-label="Save .hayat project file"
            title="Export native .hayat project"
            data-testid="topbar-save-project-btn"
            className="flex h-7 items-center gap-1 px-2 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--dcc-panel-hover)]"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent-lagoon)]" aria-hidden="true" />
            <span className="hidden lg:inline">Save</span>
          </button>
          <div className="h-4 w-px bg-[var(--dcc-border)]" aria-hidden="true" />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Open .hayat project file"
            title="Open native .hayat project"
            data-testid="topbar-open-project-btn"
            className="flex h-7 items-center gap-1 px-2 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--dcc-panel-hover)]"
          >
            <FolderOpen className="h-3.5 w-3.5 text-[var(--accent-sunlight)]" aria-hidden="true" />
            <span className="hidden lg:inline">Open</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".hayat,application/json"
            data-testid="open-project-file-input"
            aria-label="Choose .hayat file to open"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onOpenProjectFile(file);
              }
              e.target.value = '';
            }}
          />
        </div>

        {/* Art Import (.psd / .png) & Sample PSD */}
        <div
          className="flex items-center overflow-hidden rounded border"
          style={{
            backgroundColor: 'var(--dcc-panel)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          <button
            type="button"
            onClick={() => artInputRef.current?.click()}
            aria-label="Import PSD or PNG artwork"
            title="Import multi-layer .psd or single .png part"
            data-testid="topbar-import-btn"
            className="flex h-7 items-center gap-1 px-2 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--dcc-panel-hover)]"
          >
            <FileUp className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
            <span className="hidden md:inline">Import</span>
          </button>
          <div className="h-4 w-px bg-[var(--dcc-border)]" aria-hidden="true" />
          <button
            type="button"
            onClick={onImportSamplePsd}
            aria-label="Load sample binary PSD"
            title="Import built-in multi-layer RLE binary PSD demo with loss report"
            data-testid="topbar-sample-psd-btn"
            className="flex h-7 items-center gap-1 px-2 text-xs font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
          >
            <Layers className="h-3.5 w-3.5 text-[var(--accent-orchid)]" aria-hidden="true" />
            <span className="hidden xl:inline">Sample PSD</span>
          </button>
          <input
            ref={artInputRef}
            type="file"
            accept=".psd,image/png,image/webp"
            data-testid="import-art-file-input"
            aria-label="Choose PSD or PNG artwork to import"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onImportArtFile(file);
              }
              e.target.value = '';
            }}
          />
        </div>

        <span
          data-testid="topbar-revision"
          className="tabular-nums rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--fg-secondary)]"
          style={{
            backgroundColor: 'var(--dcc-panel)',
            borderColor: 'var(--dcc-border)',
          }}
          title="Persisted document revision"
        >
          Rev {documentRevision}
        </span>
      </div>

      {/* Center: Quick Undo / Redo + Camera Zoom Fit */}
      <div className="flex items-center gap-1">
        <div
          className="flex items-center overflow-hidden rounded border"
          style={{
            backgroundColor: 'var(--dcc-panel)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo last command"
            title="Undo (Ctrl/Cmd+Z)"
            className="flex h-7 items-center gap-1 px-2 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--dcc-panel-hover)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Undo</span>
          </button>
          <div className="h-4 w-px bg-[var(--dcc-border)]" aria-hidden="true" />
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo last undone command"
            title="Redo (Ctrl/Cmd+Shift+Z)"
            className="flex h-7 items-center gap-1 px-2 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--dcc-panel-hover)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Redo</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onResetView}
          aria-label="Fit canvas to viewport"
          title="Fit View (F)"
          className="tabular-nums flex h-7 items-center gap-1 rounded border px-2 font-mono text-[11px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
          style={{
            backgroundColor: 'var(--dcc-panel)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          <Maximize2 className="h-3 w-3" aria-hidden="true" />
          <span>{zoomPercent}%</span>
        </button>
      </div>

      {/* Right: Export & Web Player + MCP Bridge status button + Theme switch */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenExport}
          aria-label="Open Export and Web Player dialog"
          title="Export transparent PNG, sprite sheet, WebM clip, or live Web Player"
          data-testid="topbar-export-btn"
          className="flex h-7 items-center gap-1.5 rounded border px-2.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-opacity hover:opacity-90"
          style={{
            backgroundColor: 'var(--accent-primary)',
            borderColor: 'var(--accent-primary)',
          }}
        >
          <Package className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Export</span>
        </button>

        <button
          type="button"
          onClick={onOpenMcpPanel}
          aria-label={mcpConnected ? 'MCP Bridge Connected — manage session' : 'MCP Bridge Disconnected — start session'}
          data-testid="topbar-mcp-button"
          className="flex h-7 items-center gap-1.5 rounded border px-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
          style={{
            backgroundColor: mcpConnected
              ? 'color-mix(in srgb, var(--semantic-success) 16%, var(--dcc-panel))'
              : 'var(--dcc-panel)',
            borderColor: mcpConnected ? 'var(--semantic-success)' : 'var(--dcc-border)',
            color: mcpConnected ? 'var(--semantic-success)' : 'var(--fg-secondary)',
          }}
        >
          {mcpConnected ? (
            <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Plug className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{mcpConnected ? 'MCP: Connected' : 'MCP: Off'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          className="flex h-7 w-7 items-center justify-center rounded border text-[var(--fg-secondary)] transition-colors hover:bg-[var(--dcc-panel-hover)] hover:text-[var(--fg-primary)]"
          style={{
            backgroundColor: 'var(--dcc-panel)',
            borderColor: 'var(--dcc-border)',
          }}
        >
          {theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Moon className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
}
