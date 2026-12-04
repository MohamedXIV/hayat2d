import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  COMMAND_SCHEMA_VERSION,
  HayatCommandError,
  HayatEngine,
  createCommandId,
  type CommandApplyResult,
  type CommandEnvelope,
  type CommandPayload,
  type CommandRejection,
  type SceneInspectionSnapshot,
} from '@hayat2d/sdk';

export class McpTargetError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly rejection?: CommandRejection;

  constructor(
    code: string,
    message: string,
    statusCode = 400,
    rejection?: CommandRejection
  ) {
    super(message);
    this.name = 'McpTargetError';
    this.code = code;
    this.statusCode = statusCode;
    this.rejection = rejection;
  }
}

/**
 * Narrow transport boundary between the MCP server tools and either:
 * - an active authorized Studio session (HttpStudioBridgeTarget), or
 * - an in-process Rust/WASM HayatEngine (DirectWasmTarget for local tests).
 *
 * Neither target exposes shell execution or arbitrary filesystem access.
 */
export interface HayatMcpTarget {
  inspectScene(): Promise<SceneInspectionSnapshot>;
  applyCommand(envelope: CommandEnvelope): Promise<CommandApplyResult>;
}

/**
 * Direct in-process Rust/WASM target with optional explicit Bearer token guard
 * for deterministic integration testing of #23 without requiring a browser.
 */
export class DirectWasmTarget implements HayatMcpTarget {
  private readonly engine: HayatEngine;
  private readonly expectedToken?: string;
  private readonly providedToken?: string;
  private revoked = false;

  constructor(
    engine: HayatEngine,
    auth?: { expectedToken: string; providedToken: string }
  ) {
    this.engine = engine;
    this.expectedToken = auth?.expectedToken;
    this.providedToken = auth?.providedToken;
  }

  revoke(): void {
    this.revoked = true;
  }

  private assertAuthorized(): void {
    if (this.revoked) {
      throw new McpTargetError(
        'UNAUTHORIZED',
        'Session has been disconnected and its authorization token is revoked.',
        401
      );
    }
    if (this.expectedToken !== undefined && this.providedToken !== this.expectedToken) {
      throw new McpTargetError(
        'UNAUTHORIZED',
        'Unauthorized MCP access: missing or invalid session token.',
        401
      );
    }
  }

  async inspectScene(): Promise<SceneInspectionSnapshot> {
    this.assertAuthorized();
    return this.engine.inspectScene();
  }

  async applyCommand(envelope: CommandEnvelope): Promise<CommandApplyResult> {
    this.assertAuthorized();
    try {
      // Enforce server-assigned MCP actor attribution at the authorized boundary.
      return this.engine.applyCommand({
        ...envelope,
        actor: {
          kind: 'mcp_agent',
          label: envelope.actor.label.trim() || 'MCP Agent',
        },
      });
    } catch (err) {
      if (err instanceof HayatCommandError) {
        throw new McpTargetError(
          err.rejection.code,
          err.rejection.message,
          err.rejection.code === 'revision_conflict' ? 409 : 400,
          err.rejection
        );
      }
      throw new McpTargetError('CORE_ERROR', err instanceof Error ? err.message : String(err), 400);
    }
  }
}

export interface HttpStudioBridgeConfig {
  bridgeBaseUrl: string;
  sessionId: string;
  token: string;
  agentLabel?: string;
}

/**
 * Authorized local HTTP client connecting the MCP server to an active Studio session
 * via ephemeral Bearer session token authentication.
 */
export class HttpStudioBridgeTarget implements HayatMcpTarget {
  private readonly baseUrl: string;
  private readonly sessionId: string;
  private readonly token: string;

  constructor(config: HttpStudioBridgeConfig) {
    const parsed = new URL(config.bridgeBaseUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Bridge URL must use http or https protocol');
    }
    this.baseUrl = config.bridgeBaseUrl.replace(/\/+$/, '');
    this.sessionId = config.sessionId;
    this.token = config.token;
  }

  private headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      authorization: `Bearer ${this.token}`,
      'x-session-id': this.sessionId,
    };
  }

  async inspectScene(): Promise<SceneInspectionSnapshot> {
    const res = await fetch(`${this.baseUrl}/inspect`, {
      method: 'GET',
      headers: this.headers(),
    });
    const body = (await res.json()) as {
      ok?: boolean;
      snapshot?: SceneInspectionSnapshot;
      error?: { code?: string; message?: string };
    };
    if (!res.ok || !body.ok || !body.snapshot) {
      throw new McpTargetError(
        body.error?.code ?? 'BRIDGE_ERROR',
        body.error?.message ?? `Studio bridge inspect failed with HTTP ${res.status}`,
        res.status
      );
    }
    return body.snapshot;
  }

  async applyCommand(envelope: CommandEnvelope): Promise<CommandApplyResult> {
    const res = await fetch(`${this.baseUrl}/command`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(envelope),
    });
    const body = (await res.json()) as {
      ok?: boolean;
      result?: CommandApplyResult;
      rejection?: CommandRejection;
      error?: { code?: string; message?: string };
    };
    if (!res.ok || !body.ok || !body.result) {
      const rejection = body.rejection;
      throw new McpTargetError(
        rejection?.code ?? body.error?.code ?? 'COMMAND_REJECTED',
        rejection?.message ??
          body.error?.message ??
          `Studio bridge command failed with HTTP ${res.status}`,
        res.status,
        rejection
      );
    }
    return body.result;
  }
}

const FiniteNumberSchema = z.number().refine((v) => Number.isFinite(v), {
  message: 'must be a finite number',
});

function formatToolError(err: unknown) {
  if (err instanceof McpTargetError) {
    return {
      isError: true as const,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              ok: false,
              code: err.code,
              status: err.statusCode,
              message: err.message,
              rejection: err.rejection ?? null,
            },
            null,
            2
          ),
        },
      ],
    };
  }
  return {
    isError: true as const,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            ok: false,
            code: 'INTERNAL_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
          null,
          2
        ),
      },
    ],
  };
}

export interface CreateHayatMcpServerOptions {
  agentLabel?: string;
}

/**
 * Constructs a minimal, strictly scoped Hayat2D MCP server using the official
 * `@modelcontextprotocol/sdk`. All document mutations flow exclusively through
 * Hayat2D's canonical versioned CommandEnvelope contract.
 */
export function createHayatMcpServer(
  target: HayatMcpTarget,
  options: CreateHayatMcpServerOptions = {}
): McpServer {
  const agentLabel = (options.agentLabel ?? 'MCP Agent').trim() || 'MCP Agent';

  const server = new McpServer({
    name: 'hayat2d-local-mcp',
    version: '0.1.0',
  });

  // 1. Read-only scene, mesh, parameter, and history inspection
  server.tool(
    'inspect_scene',
    'Inspect the active Hayat2D project, document revision, scene mesh nodes, 1D parameters, keyforms, and undo/redo history.',
    {},
    async () => {
      try {
        const snapshot = await target.inspectScene();
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ ok: true, snapshot }, null, 2),
            },
          ],
        };
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 2. Canonical shared parameter & scene-graph command tool
  server.tool(
    'apply_parameter_command',
    'Apply a validated canonical command to the active Hayat2D document (1D/2D parameters, keyforms, spring physics tuning, timeline keyframes, vertex sculpting, warp deformer cages, auto-meshing, or part transform, opacity, visibility, draw order, blend mode, clipping masks, reparenting, rename) with optimistic base_revision and idempotent command_id.',
    {
      action: z.enum([
        'set_parameter_default',
        'commit_parameter_keyform',
        'set_parameter_2d_default',
        'sculpt_mesh_vertices',
        'set_physics_rig_config',
        'upsert_timeline_keyframe',
        'delete_timeline_keyframe',
        'create_animation_clip',
        'update_animation_clip',
        'delete_animation_clip',
        'set_node_transform',
        'set_node_opacity',
        'set_node_visibility',
        'set_node_draw_order',
        'set_node_blend_mode',
        'set_node_masking',
        'reparent_node',
        'rename_node',
        'auto_mesh_node',
        'create_warp_deformer',
        'set_warp_deformer_handles',
        'set_warp_deformer_config',
        'reset_warp_deformer',
        'bind_warp_deformer_parameter',
        'unbind_warp_deformer_parameter',
        'synthesize_warp_2d_corners',
        'mirror_warp_keyform',
        'delete_warp_deformer',
        'create_expression',
        'update_expression',
        'delete_expression',
        'upsert_tracking_binding',
        'delete_tracking_binding',
      ]),
      command_id: z.string().min(1).max(128).optional(),
      base_revision: z.number().int().min(1),
      param_id: z.number().int().positive().nullable().optional(),
      default_value: FiniteNumberSchema.optional(),
      default_x: FiniteNumberSchema.optional(),
      default_y: FiniteNumberSchema.optional(),
      rig_id: z.number().int().positive().optional(),
      enabled: z.boolean().optional(),
      stiffness: FiniteNumberSchema.optional(),
      damping: FiniteNumberSchema.optional(),
      input_gain: FiniteNumberSchema.optional(),
      velocity_gain: FiniteNumberSchema.optional(),
      clip_id: z.number().int().positive().optional(),
      track_id: z.string().min(1).max(64).optional(),
      time: FiniteNumberSchema.optional(),
      value: FiniteNumberSchema.optional(),
      easing: z.enum(['linear', 'ease_in_out', 'step', 'cubic_bezier']).optional(),
      out_handle: z.tuple([FiniteNumberSchema, FiniteNumberSchema]).optional(),
      in_handle: z.tuple([FiniteNumberSchema, FiniteNumberSchema]).optional(),
      duration: FiniteNumberSchema.min(0.1).max(600).optional(),
      fps: FiniteNumberSchema.min(1).max(120).optional(),
      looping: z.boolean().optional(),
      edits: z
        .array(
          z.object({
            vertex_index: z.number().int().min(0),
            world_position: z.tuple([FiniteNumberSchema, FiniteNumberSchema]),
          })
        )
        .min(1)
        .optional(),
      deformer_id: z.number().int().positive().optional(),
      parent_node_id: z.number().int().positive().nullable().optional(),
      target_node_ids: z.array(z.number().int().positive()).optional(),
      cols: z.number().int().min(2).max(8).optional(),
      rows: z.number().int().min(2).max(8).optional(),
      bounds: z
        .tuple([FiniteNumberSchema, FiniteNumberSchema, FiniteNumberSchema, FiniteNumberSchema])
        .nullable()
        .optional(),
      warp_edits: z
        .array(
          z.object({
            handle_index: z.number().int().min(0),
            world_position: z.tuple([FiniteNumberSchema, FiniteNumberSchema]),
          })
        )
        .min(1)
        .optional(),
      binding_target: z
        .object({
          kind: z.enum(['param_1d', 'param_2d']),
          param_id: z.number().int().positive(),
        })
        .nullable()
        .optional(),
      brush_radius: FiniteNumberSchema.min(0).optional(),
      mirror_axis: z.enum(['horizontal', 'vertical']).optional(),
      node_id: z.number().int().positive().optional(),
      parent_id: z.number().int().positive().nullable().optional(),
      opacity: FiniteNumberSchema.optional(),
      visible: z.boolean().optional(),
      draw_order: z.number().int().optional(),
      blend_mode: z.enum(['normal', 'multiply', 'screen', 'additive']).optional(),
      mask_mode: z.enum(['none', 'mask', 'dodge_mask']).optional(),
      mask_threshold: FiniteNumberSchema.optional(),
      mask_source_ids: z.array(z.number().int().positive()).optional(),
      name: z.string().min(1).max(64).optional(),
      density: z.number().int().min(2).max(12).optional(),
      alpha_threshold: z.number().int().min(0).max(255).optional(),
      padding_px: z.number().int().min(0).max(32).optional(),
      translation_x: FiniteNumberSchema.optional(),
      translation_y: FiniteNumberSchema.optional(),
      rotation_rad: FiniteNumberSchema.optional(),
      scale_x: FiniteNumberSchema.optional(),
      scale_y: FiniteNumberSchema.optional(),
      expression_id: z.number().int().positive().optional(),
      fade_in_sec: FiniteNumberSchema.min(0).max(5).optional(),
      fade_out_sec: FiniteNumberSchema.min(0).max(5).optional(),
      param_1d_entries: z
        .array(
          z.object({
            param_id: z.number().int().positive(),
            value: FiniteNumberSchema,
            blend_mode: z.enum(['add', 'multiply', 'override']).default('add'),
          })
        )
        .optional(),
      param_2d_entries: z
        .array(
          z.object({
            param_id: z.number().int().positive(),
            x: FiniteNumberSchema,
            y: FiniteNumberSchema,
            blend_mode: z.enum(['add', 'multiply', 'override']).default('add'),
          })
        )
        .optional(),
      node_opacity_entries: z
        .array(
          z.object({
            node_id: z.number().int().positive(),
            opacity: FiniteNumberSchema.min(-1).max(1),
            blend_mode: z.enum(['add', 'multiply', 'override']).default('override'),
          })
        )
        .optional(),
      binding_id: z.number().int().positive().nullable().optional(),
      channel: z
        .enum([
          'audio_volume',
          'audio_vowel_open',
          'head_yaw',
          'head_pitch',
          'eye_blink_left',
          'eye_blink_right',
          'eye_blink_average',
          'smile',
        ])
        .optional(),
      tracking_target: z
        .object({
          kind: z.enum(['param_1d', 'param_2d_x', 'param_2d_y']),
          param_id: z.number().int().positive(),
        })
        .optional(),
      input_min: FiniteNumberSchema.optional(),
      input_max: FiniteNumberSchema.optional(),
      output_min: FiniteNumberSchema.optional(),
      output_max: FiniteNumberSchema.optional(),
      attack_sec: FiniteNumberSchema.min(0).max(3).optional(),
      release_sec: FiniteNumberSchema.min(0).max(3).optional(),
      curve: FiniteNumberSchema.min(0.2).max(4).optional(),
      tracking_blend_mode: z.enum(['add', 'multiply', 'override']).optional(),
    },
    async (args) => {
      try {
        const snapshot = await target.inspectScene();
        let payload: CommandPayload;

        if (args.action === 'set_parameter_default') {
          if (args.param_id == null || args.default_value === undefined) {
            throw new McpTargetError(
              'validation_error',
              'set_parameter_default requires param_id and finite default_value',
              400
            );
          }
          payload = {
            type: 'set_parameter_default',
            param_id: args.param_id,
            default_value: args.default_value,
          };
        } else if (args.action === 'commit_parameter_keyform') {
          if (args.param_id == null) {
            throw new McpTargetError(
              'validation_error',
              'commit_parameter_keyform requires param_id',
              400
            );
          }
          payload = {
            type: 'commit_parameter_keyform',
            param_id: args.param_id,
          };
        } else if (args.action === 'set_parameter_2d_default') {
          if (
            args.param_id == null ||
            args.default_x === undefined ||
            args.default_y === undefined
          ) {
            throw new McpTargetError(
              'validation_error',
              'set_parameter_2d_default requires param_id, finite default_x, and finite default_y',
              400
            );
          }
          payload = {
            type: 'set_parameter_2d_default',
            param_id: args.param_id,
            default_x: args.default_x,
            default_y: args.default_y,
          };
        } else if (args.action === 'sculpt_mesh_vertices') {
          if (args.node_id === undefined || !args.edits || args.edits.length === 0) {
            throw new McpTargetError(
              'validation_error',
              'sculpt_mesh_vertices requires node_id and at least one vertex edit',
              400
            );
          }
          payload = {
            type: 'sculpt_mesh_vertices',
            node_id: args.node_id,
            param_id: args.param_id ?? null,
            edits: args.edits,
            brush_radius: args.brush_radius ?? 0,
          };
        } else if (args.action === 'set_physics_rig_config') {
          if (
            args.rig_id === undefined ||
            args.enabled === undefined ||
            args.stiffness === undefined ||
            args.damping === undefined ||
            args.input_gain === undefined ||
            args.velocity_gain === undefined
          ) {
            throw new McpTargetError(
              'validation_error',
              'set_physics_rig_config requires rig_id, enabled, stiffness, damping, input_gain, and velocity_gain',
              400
            );
          }
          payload = {
            type: 'set_physics_rig_config',
            rig_id: args.rig_id,
            enabled: args.enabled,
            stiffness: args.stiffness,
            damping: args.damping,
            input_gain: args.input_gain,
            velocity_gain: args.velocity_gain,
          };
        } else if (args.action === 'upsert_timeline_keyframe') {
          if (
            args.clip_id === undefined ||
            args.track_id === undefined ||
            args.time === undefined ||
            args.value === undefined
          ) {
            throw new McpTargetError(
              'validation_error',
              'upsert_timeline_keyframe requires clip_id, track_id, time, and value',
              400
            );
          }
          payload = {
            type: 'upsert_timeline_keyframe',
            clip_id: args.clip_id,
            track_id: args.track_id,
            time: args.time,
            value: args.value,
            easing: args.easing ?? 'ease_in_out',
            ...(args.out_handle ? { out_handle: args.out_handle } : {}),
            ...(args.in_handle ? { in_handle: args.in_handle } : {}),
          };
        } else if (args.action === 'delete_timeline_keyframe') {
          if (
            args.clip_id === undefined ||
            args.track_id === undefined ||
            args.time === undefined
          ) {
            throw new McpTargetError(
              'validation_error',
              'delete_timeline_keyframe requires clip_id, track_id, and time',
              400
            );
          }
          payload = {
            type: 'delete_timeline_keyframe',
            clip_id: args.clip_id,
            track_id: args.track_id,
            time: args.time,
          };
        } else if (args.action === 'create_animation_clip') {
          if (args.name === undefined || args.duration === undefined) {
            throw new McpTargetError(
              'validation_error',
              'create_animation_clip requires name and duration',
              400
            );
          }
          payload = {
            type: 'create_animation_clip',
            name: args.name,
            duration: args.duration,
            fps: args.fps ?? 30,
            looping: args.looping ?? true,
          };
        } else if (args.action === 'update_animation_clip') {
          if (args.clip_id === undefined || args.name === undefined || args.duration === undefined) {
            throw new McpTargetError(
              'validation_error',
              'update_animation_clip requires clip_id, name, and duration',
              400
            );
          }
          payload = {
            type: 'update_animation_clip',
            clip_id: args.clip_id,
            name: args.name,
            duration: args.duration,
            fps: args.fps ?? 30,
            looping: args.looping ?? true,
          };
        } else if (args.action === 'delete_animation_clip') {
          if (args.clip_id === undefined) {
            throw new McpTargetError(
              'validation_error',
              'delete_animation_clip requires clip_id',
              400
            );
          }
          payload = {
            type: 'delete_animation_clip',
            clip_id: args.clip_id,
          };
        } else if (args.action === 'set_node_opacity') {
          if (args.node_id === undefined || args.opacity === undefined) {
            throw new McpTargetError(
              'validation_error',
              'set_node_opacity requires node_id and finite opacity',
              400
            );
          }
          payload = {
            type: 'set_node_opacity',
            node_id: args.node_id,
            opacity: args.opacity,
          };
        } else if (args.action === 'set_node_visibility') {
          if (args.node_id === undefined || args.visible === undefined) {
            throw new McpTargetError(
              'validation_error',
              'set_node_visibility requires node_id and boolean visible',
              400
            );
          }
          payload = {
            type: 'set_node_visibility',
            node_id: args.node_id,
            visible: args.visible,
          };
        } else if (args.action === 'set_node_draw_order') {
          if (args.node_id === undefined || args.draw_order === undefined) {
            throw new McpTargetError(
              'validation_error',
              'set_node_draw_order requires node_id and integer draw_order',
              400
            );
          }
          payload = {
            type: 'set_node_draw_order',
            node_id: args.node_id,
            draw_order: args.draw_order,
          };
        } else if (args.action === 'set_node_blend_mode') {
          if (args.node_id === undefined || args.blend_mode === undefined) {
            throw new McpTargetError(
              'validation_error',
              'set_node_blend_mode requires node_id and blend_mode',
              400
            );
          }
          payload = {
            type: 'set_node_blend_mode',
            node_id: args.node_id,
            blend_mode: args.blend_mode,
          };
        } else if (args.action === 'set_node_masking') {
          if (args.node_id === undefined || args.mask_mode === undefined) {
            throw new McpTargetError(
              'validation_error',
              'set_node_masking requires node_id and mask_mode',
              400
            );
          }
          payload = {
            type: 'set_node_masking',
            node_id: args.node_id,
            mask_mode: args.mask_mode,
            mask_threshold: args.mask_threshold ?? 0.5,
            mask_source_ids: args.mask_source_ids ?? [],
          };
        } else if (args.action === 'reparent_node') {
          if (args.node_id === undefined) {
            throw new McpTargetError(
              'validation_error',
              'reparent_node requires node_id',
              400
            );
          }
          payload = {
            type: 'reparent_node',
            node_id: args.node_id,
            parent_id: args.parent_id ?? null,
          };
        } else if (args.action === 'rename_node') {
          if (args.node_id === undefined || args.name === undefined) {
            throw new McpTargetError(
              'validation_error',
              'rename_node requires node_id and name',
              400
            );
          }
          payload = {
            type: 'rename_node',
            node_id: args.node_id,
            name: args.name,
          };
        } else if (args.action === 'auto_mesh_node') {
          if (args.node_id === undefined) {
            throw new McpTargetError(
              'validation_error',
              'auto_mesh_node requires node_id',
              400
            );
          }
          payload = {
            type: 'auto_mesh_node',
            node_id: args.node_id,
            density: args.density ?? 6,
            alpha_threshold: args.alpha_threshold ?? 12,
            padding_px: args.padding_px ?? 3,
          };
        } else if (args.action === 'create_warp_deformer') {
          if (!args.name || !args.target_node_ids) {
            throw new McpTargetError(
              'validation_error',
              'create_warp_deformer requires name and target_node_ids',
              400
            );
          }
          payload = {
            type: 'create_warp_deformer',
            name: args.name,
            parent_node_id: args.parent_node_id ?? null,
            target_node_ids: args.target_node_ids,
            cols: args.cols ?? 3,
            rows: args.rows ?? 3,
            bounds: args.bounds ?? null,
          };
        } else if (args.action === 'set_warp_deformer_handles') {
          if (args.deformer_id === undefined || !args.warp_edits || args.warp_edits.length === 0) {
            throw new McpTargetError(
              'validation_error',
              'set_warp_deformer_handles requires deformer_id and at least one warp_edits entry',
              400
            );
          }
          payload = {
            type: 'set_warp_deformer_handles',
            deformer_id: args.deformer_id,
            edits: args.warp_edits,
            binding_target: args.binding_target ?? null,
            brush_radius: args.brush_radius ?? 0,
          };
        } else if (args.action === 'set_warp_deformer_config') {
          if (
            args.deformer_id === undefined ||
            args.enabled === undefined ||
            !args.target_node_ids
          ) {
            throw new McpTargetError(
              'validation_error',
              'set_warp_deformer_config requires deformer_id, enabled, and target_node_ids',
              400
            );
          }
          payload = {
            type: 'set_warp_deformer_config',
            deformer_id: args.deformer_id,
            enabled: args.enabled,
            target_node_ids: args.target_node_ids,
          };
        } else if (args.action === 'reset_warp_deformer') {
          if (args.deformer_id === undefined) {
            throw new McpTargetError(
              'validation_error',
              'reset_warp_deformer requires deformer_id',
              400
            );
          }
          payload = {
            type: 'reset_warp_deformer',
            deformer_id: args.deformer_id,
            binding_target: args.binding_target ?? null,
          };
        } else if (args.action === 'bind_warp_deformer_parameter') {
          if (args.deformer_id === undefined || !args.binding_target) {
            throw new McpTargetError(
              'validation_error',
              'bind_warp_deformer_parameter requires deformer_id and binding_target',
              400
            );
          }
          payload = {
            type: 'bind_warp_deformer_parameter',
            deformer_id: args.deformer_id,
            target: args.binding_target,
          };
        } else if (args.action === 'unbind_warp_deformer_parameter') {
          if (args.deformer_id === undefined || !args.binding_target) {
            throw new McpTargetError(
              'validation_error',
              'unbind_warp_deformer_parameter requires deformer_id and binding_target',
              400
            );
          }
          payload = {
            type: 'unbind_warp_deformer_parameter',
            deformer_id: args.deformer_id,
            target: args.binding_target,
          };
        } else if (args.action === 'synthesize_warp_2d_corners') {
          if (args.deformer_id === undefined || args.param_id == null) {
            throw new McpTargetError(
              'validation_error',
              'synthesize_warp_2d_corners requires deformer_id and param_id',
              400
            );
          }
          payload = {
            type: 'synthesize_warp_2d_corners',
            deformer_id: args.deformer_id,
            param_id: args.param_id,
          };
        } else if (args.action === 'mirror_warp_keyform') {
          if (args.deformer_id === undefined) {
            throw new McpTargetError(
              'validation_error',
              'mirror_warp_keyform requires deformer_id',
              400
            );
          }
          payload = {
            type: 'mirror_warp_keyform',
            deformer_id: args.deformer_id,
            binding_target: args.binding_target ?? null,
            axis: args.mirror_axis ?? 'horizontal',
          };
        } else if (args.action === 'delete_warp_deformer') {
          if (args.deformer_id === undefined) {
            throw new McpTargetError(
              'validation_error',
              'delete_warp_deformer requires deformer_id',
              400
            );
          }
          payload = {
            type: 'delete_warp_deformer',
            deformer_id: args.deformer_id,
          };
        } else if (args.action === 'create_expression') {
          if (!args.name) {
            throw new McpTargetError(
              'validation_error',
              'create_expression requires name',
              400
            );
          }
          payload = {
            type: 'create_expression',
            name: args.name,
            fade_in_sec: args.fade_in_sec ?? 0.25,
            fade_out_sec: args.fade_out_sec ?? 0.25,
            param_1d_entries: args.param_1d_entries ?? [],
            param_2d_entries: args.param_2d_entries ?? [],
            node_opacity_entries: args.node_opacity_entries ?? [],
          };
        } else if (args.action === 'update_expression') {
          if (args.expression_id === undefined || !args.name) {
            throw new McpTargetError(
              'validation_error',
              'update_expression requires expression_id and name',
              400
            );
          }
          payload = {
            type: 'update_expression',
            expression_id: args.expression_id,
            name: args.name,
            fade_in_sec: args.fade_in_sec ?? 0.25,
            fade_out_sec: args.fade_out_sec ?? 0.25,
            param_1d_entries: args.param_1d_entries ?? [],
            param_2d_entries: args.param_2d_entries ?? [],
            node_opacity_entries: args.node_opacity_entries ?? [],
          };
        } else if (args.action === 'delete_expression') {
          if (args.expression_id === undefined) {
            throw new McpTargetError(
              'validation_error',
              'delete_expression requires expression_id',
              400
            );
          }
          payload = {
            type: 'delete_expression',
            expression_id: args.expression_id,
          };
        } else if (args.action === 'upsert_tracking_binding') {
          if (
            !args.name ||
            !args.channel ||
            !args.tracking_target ||
            args.input_min === undefined ||
            args.input_max === undefined ||
            args.output_min === undefined ||
            args.output_max === undefined
          ) {
            throw new McpTargetError(
              'validation_error',
              'upsert_tracking_binding requires name, channel, tracking_target, input_min, input_max, output_min, and output_max',
              400
            );
          }
          payload = {
            type: 'upsert_tracking_binding',
            binding_id: args.binding_id ?? null,
            name: args.name,
            enabled: args.enabled ?? true,
            channel: args.channel,
            target: args.tracking_target,
            input_min: args.input_min,
            input_max: args.input_max,
            output_min: args.output_min,
            output_max: args.output_max,
            attack_sec: args.attack_sec ?? 0.04,
            release_sec: args.release_sec ?? 0.12,
            curve: args.curve ?? 1.0,
            blend_mode: args.tracking_blend_mode ?? 'add',
          };
        } else if (args.action === 'delete_tracking_binding') {
          if (args.binding_id == null) {
            throw new McpTargetError(
              'validation_error',
              'delete_tracking_binding requires binding_id',
              400
            );
          }
          payload = {
            type: 'delete_tracking_binding',
            binding_id: args.binding_id,
          };
        } else {
          if (args.node_id === undefined) {
            throw new McpTargetError(
              'validation_error',
              'set_node_transform requires node_id',
              400
            );
          }
          payload = {
            type: 'set_node_transform',
            node_id: args.node_id,
            transform: {
              translation: [args.translation_x ?? 0, args.translation_y ?? 0],
              rotation: args.rotation_rad ?? 0,
              scale: [args.scale_x ?? 1, args.scale_y ?? 1],
            },
          };
        }

        const envelope: CommandEnvelope = {
          version: COMMAND_SCHEMA_VERSION,
          command_id: args.command_id ?? createCommandId('mcp'),
          project_id: snapshot.projectId,
          base_revision: args.base_revision,
          actor: { kind: 'mcp_agent', label: agentLabel },
          payload,
        };

        const result = await target.applyCommand(envelope);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ ok: true, result }, null, 2),
            },
          ],
        };
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 3. Canonical shared Undo command
  server.tool(
    'undo_command',
    'Undo the most recent committed command in the active Hayat2D document.',
    {
      command_id: z.string().min(1).max(128).optional(),
      base_revision: z.number().int().min(1),
    },
    async (args) => {
      try {
        const snapshot = await target.inspectScene();
        const result = await target.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: args.command_id ?? createCommandId('mcp-undo'),
          project_id: snapshot.projectId,
          base_revision: args.base_revision,
          actor: { kind: 'mcp_agent', label: agentLabel },
          payload: { type: 'undo' },
        });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ ok: true, result }, null, 2),
            },
          ],
        };
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 4. Canonical shared Redo command
  server.tool(
    'redo_command',
    'Redo the most recently undone command in the active Hayat2D document.',
    {
      command_id: z.string().min(1).max(128).optional(),
      base_revision: z.number().int().min(1),
    },
    async (args) => {
      try {
        const snapshot = await target.inspectScene();
        const result = await target.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: args.command_id ?? createCommandId('mcp-redo'),
          project_id: snapshot.projectId,
          base_revision: args.base_revision,
          actor: { kind: 'mcp_agent', label: agentLabel },
          payload: { type: 'redo' },
        });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ ok: true, result }, null, 2),
            },
          ],
        };
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  return server;
}
