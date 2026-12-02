import type { CommandRejection, FixtureName } from '@hayat2d/sdk';

export type ActiveTool = 'select' | 'deform' | 'sculpt' | 'warp' | 'pan';

export type RightDockTab = 'inspector' | 'history';

export interface McpSessionClientState {
  sessionId: string;
  token: string;
  studioSecret: string;
  bridgeUrl: string;
  createdAt: string;
  streamStatus: 'connecting' | 'connected' | 'disconnected';
}

export interface RejectedCommandNotice {
  id: number;
  source: 'human' | 'mcp_agent';
  rejection: CommandRejection;
  timestamp: string;
}

export const STUDIO_FIXTURES: Array<{
  id: Exclude<FixtureName, 'loaded-project'>;
  label: string;
  shortLabel: string;
}> = [
  {
    id: 'coral-puppet',
    label: 'Living Coral Puppet (6 Parts)',
    shortLabel: 'Coral Puppet',
  },
  {
    id: 'clipping-mask-blend',
    label: 'Clipping Masks & Blend Modes (S09)',
    shortLabel: 'Masks & Blends',
  },
  {
    id: 'deformable-3x3-bend',
    label: 'Coral Banner 3×3 (Bend 1D)',
    shortLabel: 'Coral Banner 3×3',
  },
  {
    id: 'asymmetric-quad',
    label: 'Asymmetric 4-Color Quad',
    shortLabel: 'Asymmetric Quad',
  },
  {
    id: 'mirrored-quad',
    label: 'Mirrored Winding Quad',
    shortLabel: 'Mirrored Quad',
  },
  {
    id: 'alpha-red-over-blue',
    label: 'Linear Alpha: 50% Red / Blue',
    shortLabel: 'Alpha Red/Blue',
  },
  {
    id: 'linear-white-over-black',
    label: 'Linear Alpha: 50% White / Black',
    shortLabel: 'Linear White/Black',
  },
  {
    id: 'half-alpha-red-transparent',
    label: 'Half-Alpha Red (PNG Export)',
    shortLabel: 'Half-Alpha Red',
  },
  {
    id: 'transparent-edge',
    label: 'Transparent Edge Filtering',
    shortLabel: 'Transparent Edge',
  },
];
