import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { HayatEngine } from '@hayat2d/sdk';
import { DirectWasmTarget, createHayatMcpServer } from './server';

function parseToolJson(result: Awaited<ReturnType<Client['callTool']>>) {
  const content = result.content as Array<{ type: string; text?: string }>;
  assert.ok(content.length > 0, 'tool returned empty content');
  assert.equal(content[0].type, 'text');
  return JSON.parse(content[0].text ?? '{}');
}

test('Slice 03 #23: Real MCP client lists only safe scoped tools and edits parameter via shared Rust command path', async () => {
  const engine = await HayatEngine.createFixture('deformable-3x3-bend');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 'ephemeral-test-token',
    providedToken: 'ephemeral-test-token',
  });
  const server = createHayatMcpServer(target, { agentLabel: 'Test MCP Agent' });
  const client = new Client({ name: 'hayat2d-test-client', version: '0.1.0' });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    // 1. List tools: strictly scoped, zero shell/filesystem tools
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      'apply_parameter_command',
      'inspect_scene',
      'redo_command',
      'undo_command',
    ]);

    // 2. Inspect scene via real MCP tool
    const inspectRes = await client.callTool({ name: 'inspect_scene', arguments: {} });
    assert.notEqual(inspectRes.isError, true);
    const inspected = parseToolJson(inspectRes);
    assert.equal(inspected.ok, true);
    assert.equal(inspected.snapshot.documentRevision, 1);
    assert.equal(inspected.snapshot.parameters[0].name, 'Bend');
    assert.equal(inspected.snapshot.parameters[0].defaultValue, 0);

    // 3. Apply valid parameter edit through canonical shared command path
    const applyRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'set_parameter_default',
        command_id: 'mcp-edit-001',
        base_revision: 1,
        param_id: 1,
        default_value: 0.75,
      },
    });
    assert.notEqual(applyRes.isError, true);
    const applied = parseToolJson(applyRes);
    assert.equal(applied.ok, true);
    assert.equal(applied.result.revisionAfter, 2);
    assert.equal(applied.result.deduplicated, false);
    assert.equal(applied.result.actor.kind, 'mcp_agent');
    assert.equal(engine.getParameters()[0].defaultValue, 0.75);

    // 4. Retry with same command_id is deduplicated and cannot apply twice
    const retryRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'set_parameter_default',
        command_id: 'mcp-edit-001',
        base_revision: 1,
        param_id: 1,
        default_value: 0.75,
      },
    });
    const retried = parseToolJson(retryRes);
    assert.equal(retried.ok, true);
    assert.equal(retried.result.deduplicated, true);
    assert.equal(engine.getDocumentRevision(), 2);

    // 5. Invalid out-of-range value rejected atomically
    const badRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'set_parameter_default',
        command_id: 'mcp-edit-bad',
        base_revision: 2,
        param_id: 1,
        default_value: 42.0,
      },
    });
    assert.equal(badRes.isError, true);
    const badBody = parseToolJson(badRes);
    assert.equal(badBody.code, 'validation_error');
    assert.equal(engine.getDocumentRevision(), 2);

    // 6. Stale base_revision rejected with RevisionConflict
    const staleRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'set_parameter_default',
        command_id: 'mcp-edit-stale',
        base_revision: 1,
        param_id: 1,
        default_value: -0.25,
      },
    });
    assert.equal(staleRes.isError, true);
    const staleBody = parseToolJson(staleRes);
    assert.equal(staleBody.code, 'revision_conflict');
    assert.equal(staleBody.rejection.expectedRevision, 1);
    assert.equal(staleBody.rejection.actualRevision, 2);

    // 7. Undo via MCP restores 0.0 cleanly
    const undoRes = await client.callTool({
      name: 'undo_command',
      arguments: { command_id: 'mcp-undo-1', base_revision: 2 },
    });
    assert.notEqual(undoRes.isError, true);
    assert.equal(engine.getParameters()[0].defaultValue, 0);
    assert.equal(engine.getDocumentRevision(), 3);

    // 8. Revoking authorization immediately rejects subsequent MCP calls
    target.revoke();
    const afterRevoke = await client.callTool({ name: 'inspect_scene', arguments: {} });
    assert.equal(afterRevoke.isError, true);
    const revokeBody = parseToolJson(afterRevoke);
    assert.equal(revokeBody.code, 'UNAUTHORIZED');
    assert.equal(revokeBody.status, 401);
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});

test('Slice 03 #23: Unauthorized MCP token is rejected before inspecting or mutating state', async () => {
  const engine = await HayatEngine.createFixture('deformable-3x3-bend');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 'valid-secret-token',
    providedToken: 'wrong-token',
  });
  const server = createHayatMcpServer(target);
  const client = new Client({ name: 'unauthorized-client', version: '0.1.0' });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const res = await client.callTool({ name: 'inspect_scene', arguments: {} });
    assert.equal(res.isError, true);
    const body = parseToolJson(res);
    assert.equal(body.code, 'UNAUTHORIZED');
    assert.equal(body.status, 401);
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});

test('Slice 03 #23: Real stdio subprocess MCP transport round-trip', async () => {
  const transport = new StdioClientTransport({
    command: 'npx',
    args: ['tsx', 'src/cli.ts'],
    cwd: process.cwd(),
    env: {
      ...process.env,
      HAYAT_MCP_DIRECT_FIXTURE: 'deformable-3x3-bend',
    },
  });
  const client = new Client({ name: 'stdio-client', version: '0.1.0' });

  try {
    await client.connect(transport);
    const listed = await client.listTools();
    assert.equal(listed.tools.length, 4);

    const inspectRes = await client.callTool({ name: 'inspect_scene', arguments: {} });
    const inspected = parseToolJson(inspectRes);
    assert.equal(inspected.ok, true);
    assert.equal(inspected.snapshot.parameters[0].name, 'Bend');
  } finally {
    await client.close();
  }
});

test('Slice 04: MCP agent edits Coral Puppet visibility and receives structured error on cycle reparent', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 'puppet-token',
    providedToken: 'puppet-token',
  });
  const server = createHayatMcpServer(target, { agentLabel: 'Puppet MCP Agent' });
  const client = new Client({ name: 'puppet-mcp-client', version: '0.1.0' });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const hideRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'set_node_visibility',
        command_id: 'mcp-hide-head',
        base_revision: 1,
        node_id: 4,
        visible: false,
      },
    });
    assert.notEqual(hideRes.isError, true);
    assert.equal(engine.getDrawList().items.length, 3);

    const cycleRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'reparent_node',
        command_id: 'mcp-cycle-reject',
        base_revision: 2,
        node_id: 1,
        parent_id: 6,
      },
    });
    assert.equal(cycleRes.isError, true);
    const cycleBody = parseToolJson(cycleRes);
    assert.equal(cycleBody.code, 'validation_error');
    assert.equal(engine.getDocumentRevision(), 2);

    const undoRes = await client.callTool({
      name: 'undo_command',
      arguments: { command_id: 'mcp-undo-hide', base_revision: 2 },
    });
    assert.notEqual(undoRes.isError, true);
    assert.equal(engine.getDrawList().items.length, 6);
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});

test('Slice 05: MCP agent triggers auto_mesh_node cleanly via 4-tool surface and supports undo', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 'automesh-token',
    providedToken: 'automesh-token',
  });
  const server = createHayatMcpServer(target, { agentLabel: 'AutoMesh MCP Agent' });
  const client = new Client({ name: 'automesh-mcp-client', version: '0.1.0' });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const listed = await client.listTools();
    assert.equal(listed.tools.length, 4);

    assert.equal(engine.getSceneNodes().find((n) => n.nodeId === 5)!.vertexCount, 16);

    const autoMeshRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'auto_mesh_node',
        command_id: 'mcp-automesh-5',
        base_revision: 1,
        node_id: 5,
        density: 7,
      },
    });
    assert.notEqual(autoMeshRes.isError, true);
    const updatedCount = engine.getSceneNodes().find((n) => n.nodeId === 5)!.vertexCount;
    assert.notEqual(updatedCount, 16);
    assert.ok(updatedCount < 64);

    const undoRes = await client.callTool({
      name: 'undo_command',
      arguments: { command_id: 'mcp-undo-automesh', base_revision: 2 },
    });
    assert.notEqual(undoRes.isError, true);
    assert.equal(engine.getSceneNodes().find((n) => n.nodeId === 5)!.vertexCount, 16);
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});

test('Slice 06: MCP agent drives 2D Head Angle XY and direct vertex sculpting via exact 4-tool surface + undo', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 's06-token',
    providedToken: 's06-token',
  });
  const server = createHayatMcpServer(target, { agentLabel: 'Sculpt MCP Agent' });
  const client = new Client({ name: 's06-mcp-client', version: '0.1.0' });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const listed = await client.listTools();
    assert.equal(listed.tools.length, 4);

    // 1. Inspect shows parameters2D
    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_scene', arguments: {} })
    );
    assert.equal(inspected.snapshot.parameters2D.length, 1);
    assert.equal(inspected.snapshot.parameters2D[0].name, 'Head Angle XY');

    // 2. Drive 2D parameter Head Angle XY via apply_parameter_command
    const set2dRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'set_parameter_2d_default',
        command_id: 'mcp-2d-head-1',
        base_revision: 1,
        param_id: 1,
        default_x: 0.6,
        default_y: -0.4,
      },
    });
    assert.notEqual(set2dRes.isError, true);
    assert.ok(Math.abs(engine.getParameters2D()[0].defaultX - 0.6) < 1e-4);
    assert.ok(Math.abs(engine.getParameters2D()[0].defaultY + 0.4) < 1e-4);

    // 3. Sculpt a rest vertex on Left Arm (node 2) via apply_parameter_command
    const arm0 = engine.getDrawList().items.find((i) => i.nodeId === 2)!;
    const targetPos: [number, number] = [arm0.positions[0] - 0.05, arm0.positions[1] - 0.04];
    const sculptRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'sculpt_mesh_vertices',
        command_id: 'mcp-sculpt-arm-1',
        base_revision: 2,
        node_id: 2,
        param_id: null,
        edits: [{ vertex_index: 0, world_position: targetPos }],
      },
    });
    assert.notEqual(sculptRes.isError, true);
    const arm1 = engine.getDrawList().items.find((i) => i.nodeId === 2)!;
    assert.ok(Math.abs(arm1.positions[0] - targetPos[0]) < 1e-4);

    // 4. Undo sculpt cleanly
    const undoRes = await client.callTool({
      name: 'undo_command',
      arguments: { command_id: 'mcp-undo-sculpt', base_revision: 3 },
    });
    assert.notEqual(undoRes.isError, true);
    const armRestored = engine.getDrawList().items.find((i) => i.nodeId === 2)!;
    assert.ok(Math.abs(armRestored.positions[0] - arm0.positions[0]) < 1e-4);
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});

test('Slice 07: MCP agent tunes spring physics and authors/deletes timeline keyframes via exact 4-tool surface + undo', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 's07-token',
    providedToken: 's07-token',
  });
  const server = createHayatMcpServer(target, { agentLabel: 'Physics Timeline Agent' });
  const client = new Client({ name: 's07-mcp-client', version: '0.1.0' });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const listed = await client.listTools();
    assert.equal(listed.tools.length, 4);

    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_scene', arguments: {} })
    );
    assert.equal(inspected.snapshot.physicsRigs.length, 1);
    assert.equal(inspected.snapshot.timeline.name, 'Idle Look & Blink');

    // Tune physics rig via apply_parameter_command
    const tuneRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'set_physics_rig_config',
        command_id: 'mcp-s07-phys',
        base_revision: 1,
        rig_id: 1,
        enabled: true,
        stiffness: 68,
        damping: 7.5,
        input_gain: 0.3,
        velocity_gain: 0.42,
      },
    });
    assert.notEqual(tuneRes.isError, true);
    assert.ok(Math.abs(engine.getPhysicsRigs()[0].stiffness - 68) < 1e-4);

    // Upsert timeline keyframe via apply_parameter_command
    const beforeKf = engine.getTimeline()!.tracks.find((t) => t.id === 'head_x')!.keyframes.length;
    const kfRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'upsert_timeline_keyframe',
        command_id: 'mcp-s07-kf',
        base_revision: 2,
        clip_id: 1,
        track_id: 'head_x',
        time: 2.5,
        value: 0.9,
        easing: 'ease_in_out',
      },
    });
    assert.notEqual(kfRes.isError, true);
    assert.equal(
      engine.getTimeline()!.tracks.find((t) => t.id === 'head_x')!.keyframes.length,
      beforeKf + 1
    );

    // Undo removes keyframe cleanly
    const undoRes = await client.callTool({
      name: 'undo_command',
      arguments: { command_id: 'mcp-s07-undo', base_revision: 3 },
    });
    assert.notEqual(undoRes.isError, true);
    assert.equal(
      engine.getTimeline()!.tracks.find((t) => t.id === 'head_x')!.keyframes.length,
      beforeKf
    );
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});

test('Slice 09: MCP agent sets blend mode & clipping mask via exact 4-tool surface, rejects self-masking, and supports undo', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 's09-token',
    providedToken: 's09-token',
  });
  const server = createHayatMcpServer(target, { agentLabel: 'Masking MCP Agent' });
  const client = new Client({ name: 's09-mcp-client', version: '0.1.0' });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const listed = await client.listTools();
    assert.equal(listed.tools.length, 4);

    // Inspect exposes Eyes (node 6) clipped to Head (node 4) by default
    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_scene', arguments: {} })
    );
    const eyes = inspected.snapshot.nodes.find((n: { nodeId: number }) => n.nodeId === 6);
    assert.equal(eyes.maskMode, 'mask');
    assert.deepEqual(eyes.maskSourceIds, [4]);

    // Set blend mode on Hair Crest (node 5) to screen
    const blendRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'set_node_blend_mode',
        command_id: 'mcp-s09-blend',
        base_revision: 1,
        node_id: 5,
        blend_mode: 'screen',
      },
    });
    assert.notEqual(blendRes.isError, true);
    assert.equal(engine.getSceneNodes().find((n) => n.nodeId === 5)!.blendMode, 'screen');

    // Set clipping mask on Hair Crest (node 5) to dodge_mask against Head (node 4)
    const maskRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'set_node_masking',
        command_id: 'mcp-s09-mask',
        base_revision: 2,
        node_id: 5,
        mask_mode: 'dodge_mask',
        mask_threshold: 0.45,
        mask_source_ids: [4],
      },
    });
    assert.notEqual(maskRes.isError, true);
    assert.equal(engine.getSceneNodes().find((n) => n.nodeId === 5)!.maskMode, 'dodge_mask');

    // Self-masking rejected atomically
    const badRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'set_node_masking',
        command_id: 'mcp-s09-bad-self',
        base_revision: 3,
        node_id: 5,
        mask_mode: 'mask',
        mask_threshold: 0.5,
        mask_source_ids: [5],
      },
    });
    assert.equal(badRes.isError, true);
    assert.equal(parseToolJson(badRes).code, 'validation_error');

    // Undo restores Hair Crest mask_mode to none
    const undoRes = await client.callTool({
      name: 'undo_command',
      arguments: { command_id: 'mcp-s09-undo', base_revision: 3 },
    });
    assert.notEqual(undoRes.isError, true);
    assert.equal(engine.getSceneNodes().find((n) => n.nodeId === 5)!.maskMode, 'none');
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});

test('Slice 10: MCP agent warps, resets, creates, and undoes Warp Deformer cages via exact 4-tool surface', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 's10-token',
    providedToken: 's10-token',
  });
  const server = createHayatMcpServer(target, { agentLabel: 'Warp Cage MCP Agent' });
  const client = new Client({ name: 's10-mcp-client', version: '0.1.0' });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const listed = await client.listTools();
    assert.equal(listed.tools.length, 4);

    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_scene', arguments: {} })
    );
    assert.equal(inspected.snapshot.warpDeformers.length, 1);
    const h7 = inspected.snapshot.warpDeformers[0].evaluatedPointsWorld[7] as [number, number];

    const warpRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'set_warp_deformer_handles',
        command_id: 'mcp-s10-warp',
        base_revision: 1,
        deformer_id: 1,
        warp_edits: [{ handle_index: 7, world_position: [h7[0] + 0.25, h7[1] + 0.18] }],
      },
    });
    assert.notEqual(warpRes.isError, true);
    assert.ok(Math.abs(engine.getWarpDeformers()[0].baseOffsets[7][0] - 0.25) < 1e-4);

    const resetRes = await client.callTool({
      name: 'apply_parameter_command',
      arguments: {
        action: 'reset_warp_deformer',
        command_id: 'mcp-s10-reset',
        base_revision: 2,
        deformer_id: 1,
      },
    });
    assert.notEqual(resetRes.isError, true);
    assert.ok(Math.abs(engine.getWarpDeformers()[0].baseOffsets[7][0]) < 1e-5);

    const undoRes = await client.callTool({
      name: 'undo_command',
      arguments: { command_id: 'mcp-s10-undo', base_revision: 3 },
    });
    assert.notEqual(undoRes.isError, true);
    assert.ok(Math.abs(engine.getWarpDeformers()[0].baseOffsets[7][0] - 0.25) < 1e-4);
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});

test('Slice 11: 4-tool MCP server binds/unbinds warp deformer parameters, authors keyforms, and undoes cleanly', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 's11-token',
    providedToken: 's11-token',
  });
  const server = createHayatMcpServer(target, { agentLabel: 'Warp Binding MCP Agent' });
  const client = new Client({ name: 's11-mcp-client', version: '0.1.0' });
  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const tools = await client.listTools();
    assert.equal(tools.tools.length, 4, 'MCP surface must remain strictly 4 tools');

    const initial = parseToolJson(await client.callTool({ name: 'inspect_scene', arguments: {} })) as {
      ok: boolean;
      snapshot: {
        documentRevision: number;
        warpDeformers: Array<{
          deformerId: number;
          evaluatedPointsWorld: [number, number][];
          param1DBindings: Array<{ paramId: number }>;
          param2DBindings: Array<{ paramId: number }>;
        }>;
      };
    };
    assert.equal(initial.ok, true);
    assert.equal(initial.snapshot.warpDeformers[0].param1DBindings.length, 1);
    assert.equal(initial.snapshot.warpDeformers[0].param2DBindings.length, 1);

    // 1. Bind Hair Sway (param_id 1) via apply_parameter_command
    const bindRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'bind_warp_deformer_parameter',
          base_revision: initial.snapshot.documentRevision,
          deformer_id: 1,
          binding_target: { kind: 'param_1d', param_id: 1 },
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number } };
    assert.equal(bindRes.ok, true);

    // 2. Sculpt handle #7 into Breathing (param_id 3) keyform via binding_target
    const h7 = initial.snapshot.warpDeformers[0].evaluatedPointsWorld[7];
    const sculptRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'set_warp_deformer_handles',
          base_revision: bindRes.result.revisionAfter,
          deformer_id: 1,
          binding_target: { kind: 'param_1d', param_id: 3 },
          warp_edits: [{ handle_index: 7, world_position: [h7[0] + 0.05, h7[1] + 0.06] }],
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number } };
    assert.equal(sculptRes.ok, true);

    // 3. Reset that specific binding keyform
    const resetRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'reset_warp_deformer',
          base_revision: sculptRes.result.revisionAfter,
          deformer_id: 1,
          binding_target: { kind: 'param_1d', param_id: 3 },
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number } };
    assert.equal(resetRes.ok, true);

    // 4. Unbind Hair Sway & Undo
    const unbindRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'unbind_warp_deformer_parameter',
          base_revision: resetRes.result.revisionAfter,
          deformer_id: 1,
          binding_target: { kind: 'param_1d', param_id: 1 },
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number } };
    assert.equal(unbindRes.ok, true);

    const afterUnbind = parseToolJson(
      await client.callTool({ name: 'inspect_scene', arguments: {} })
    ) as { snapshot: { warpDeformers: Array<{ param1DBindings: Array<{ paramId: number }> }> } };
    assert.equal(afterUnbind.snapshot.warpDeformers[0].param1DBindings.length, 1);

    const undoRes = parseToolJson(
      await client.callTool({
        name: 'undo_command',
        arguments: { base_revision: unbindRes.result.revisionAfter },
      })
    ) as { ok: boolean };
    assert.equal(undoRes.ok, true);

    const afterUndo = parseToolJson(
      await client.callTool({ name: 'inspect_scene', arguments: {} })
    ) as { snapshot: { warpDeformers: Array<{ param1DBindings: Array<{ paramId: number }> }> } };
    assert.equal(afterUndo.snapshot.warpDeformers[0].param1DBindings.length, 2);
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});

test('Slice 12: 4-tool MCP server performs soft-brush warp, horizontal mirror, 2D corner synthesis, and undo cleanly', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 's12-token',
    providedToken: 's12-token',
  });
  const server = createHayatMcpServer(target, { agentLabel: 'Pro Rigging MCP Agent' });
  const client = new Client({ name: 's12-mcp-client', version: '0.1.0' });
  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const tools = await client.listTools();
    assert.equal(tools.tools.length, 4, 'MCP surface must remain strictly 4 tools');

    // Preview Head Angle XY (+1, 0) to sculpt Right pose with Soft Brush
    engine.setParameter2DPreview(1, 1.0, 0.0);
    const snap0 = engine.getWarpDeformers()[0];
    const h7 = snap0.evaluatedPointsWorld[7];
    const h6Before = snap0.evaluatedPointsWorld[6][0];

    const softWarp = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'set_warp_deformer_handles',
          base_revision: engine.getDocumentRevision(),
          deformer_id: 1,
          binding_target: { kind: 'param_2d', param_id: 1 },
          brush_radius: 1.15,
          warp_edits: [{ handle_index: 7, world_position: [h7[0] + 0.22, h7[1] + 0.1] }],
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number; summary: string } };
    assert.equal(softWarp.ok, true);
    assert.match(softWarp.result.summary, /Soft-warp/);
    assert.ok(
      engine.getWarpDeformers()[0].evaluatedPointsWorld[6][0] > h6Before + 0.01,
      'soft brush via MCP must smoothly pull adjacent handle #6'
    );

    const mirrorRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'mirror_warp_keyform',
          base_revision: softWarp.result.revisionAfter,
          deformer_id: 1,
          binding_target: { kind: 'param_2d', param_id: 1 },
          mirror_axis: 'horizontal',
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number } };
    assert.equal(mirrorRes.ok, true);

    const synthRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'synthesize_warp_2d_corners',
          base_revision: mirrorRes.result.revisionAfter,
          deformer_id: 1,
          param_id: 1,
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number; summary: string } };
    assert.equal(synthRes.ok, true);
    assert.match(synthRes.result.summary, /Synthesize 4 corner/);

    const undoRes = parseToolJson(
      await client.callTool({
        name: 'undo_command',
        arguments: { base_revision: synthRes.result.revisionAfter },
      })
    ) as { ok: boolean };
    assert.equal(undoRes.ok, true);
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});

test('Slice 13: 4-tool MCP server inspects, creates, updates, deletes, and undoes named Expressions', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 's13-token',
    providedToken: 's13-token',
  });
  const server = createHayatMcpServer(target, { agentLabel: 'Expression MCP Agent' });
  const client = new Client({ name: 's13-mcp-client', version: '0.1.0' });
  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const tools = await client.listTools();
    assert.equal(tools.tools.length, 4, 'MCP surface must remain strictly 4 tools');

    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_scene', arguments: {} })
    ) as {
      ok: boolean;
      snapshot: { documentRevision: number; expressions: Array<{ expressionId: number; name: string }> };
    };
    assert.equal(inspected.ok, true);
    assert.equal(inspected.snapshot.expressions.length, 4);

    const createRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'create_expression',
          base_revision: inspected.snapshot.documentRevision,
          name: 'Focused',
          fade_in_sec: 0.2,
          fade_out_sec: 0.2,
          param_1d_entries: [{ param_id: 2, value: 0.15, blend_mode: 'add' }],
          param_2d_entries: [{ param_id: 1, x: 0.3, y: 0.1, blend_mode: 'add' }],
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number; summary: string } };
    assert.equal(createRes.ok, true);
    assert.match(createRes.result.summary, /Focused/);
    assert.equal(engine.getExpressions().length, 5);

    const updateRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'update_expression',
          base_revision: createRes.result.revisionAfter,
          expression_id: 5,
          name: 'Hyper Focused',
          fade_in_sec: 0.15,
          fade_out_sec: 0.2,
          param_1d_entries: [{ param_id: 2, value: 0.25, blend_mode: 'override' }],
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number } };
    assert.equal(updateRes.ok, true);
    assert.equal(engine.getExpressions().find((e) => e.expressionId === 5)!.name, 'Hyper Focused');

    const delRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'delete_expression',
          base_revision: updateRes.result.revisionAfter,
          expression_id: 5,
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number } };
    assert.equal(delRes.ok, true);
    assert.equal(engine.getExpressions().length, 4);

    const undoRes = parseToolJson(
      await client.callTool({
        name: 'undo_command',
        arguments: { base_revision: delRes.result.revisionAfter },
      })
    ) as { ok: boolean };
    assert.equal(undoRes.ok, true);
    assert.equal(engine.getExpressions().length, 5);
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});

test('Slice 14: 4-tool MCP server inspects, upserts, deletes, and undoes live tracking & lip-sync bindings', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 's14-token',
    providedToken: 's14-token',
  });
  const server = createHayatMcpServer(target, { agentLabel: 'Tracking MCP Agent' });
  const client = new Client({ name: 's14-mcp-client', version: '0.1.0' });
  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const tools = await client.listTools();
    assert.equal(tools.tools.length, 4, 'MCP surface must remain strictly 4 tools');

    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_scene', arguments: {} })
    ) as {
      ok: boolean;
      snapshot: {
        documentRevision: number;
        trackingBindings: Array<{ bindingId: number; name: string; enabled: boolean }>;
      };
    };
    assert.equal(inspected.ok, true);
    assert.equal(inspected.snapshot.trackingBindings.length, 5);

    const createRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'upsert_tracking_binding',
          base_revision: inspected.snapshot.documentRevision,
          name: 'Smile Cheek Lift',
          enabled: true,
          channel: 'smile',
          tracking_target: { kind: 'param_1d', param_id: 3 },
          input_min: 0.05,
          input_max: 0.9,
          output_min: 0.0,
          output_max: 0.35,
          attack_sec: 0.05,
          release_sec: 0.15,
          curve: 1.0,
          tracking_blend_mode: 'add',
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number; summary: string } };
    assert.equal(createRes.ok, true);
    assert.match(createRes.result.summary, /Smile Cheek Lift/);
    assert.equal(engine.getTrackingBindings().length, 6);

    const disableRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'upsert_tracking_binding',
          base_revision: createRes.result.revisionAfter,
          binding_id: 6,
          name: 'Smile Cheek Lift',
          enabled: false,
          channel: 'smile',
          tracking_target: { kind: 'param_1d', param_id: 3 },
          input_min: 0.05,
          input_max: 0.9,
          output_min: 0.0,
          output_max: 0.35,
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number } };
    assert.equal(disableRes.ok, true);
    assert.equal(engine.getTrackingBindings().find((b) => b.bindingId === 6)!.enabled, false);

    const delRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'delete_tracking_binding',
          base_revision: disableRes.result.revisionAfter,
          binding_id: 6,
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number } };
    assert.equal(delRes.ok, true);
    assert.equal(engine.getTrackingBindings().length, 5);

    const undoRes = parseToolJson(
      await client.callTool({
        name: 'undo_command',
        arguments: { base_revision: delRes.result.revisionAfter },
      })
    ) as { ok: boolean };
    assert.equal(undoRes.ok, true);
    assert.equal(engine.getTrackingBindings().length, 6);
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});

test('Slice 15: 4-tool MCP server authors CubicBezier keyframe handles and creates, updates, deletes, and undoes animation clips', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const target = new DirectWasmTarget(engine, {
    expectedToken: 's15-token',
    providedToken: 's15-token',
  });
  const server = createHayatMcpServer(target, { agentLabel: 'Timeline MCP Agent' });
  const client = new Client({ name: 's15-mcp-client', version: '0.1.0' });
  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const tools = await client.listTools();
    assert.equal(tools.tools.length, 4, 'MCP surface must remain strictly 4 tools');

    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_scene', arguments: {} })
    ) as {
      ok: boolean;
      snapshot: {
        documentRevision: number;
        timeline: { clipId: number; clips: Array<{ clipId: number; name: string }> };
      };
    };
    assert.equal(inspected.ok, true);
    assert.equal(inspected.snapshot.timeline.clips.length, 3);

    const createRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'create_animation_clip',
          base_revision: inspected.snapshot.documentRevision,
          name: 'Agent Emote',
          duration: 2.4,
          fps: 30,
          looping: true,
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number; summary: string } };
    assert.equal(createRes.ok, true);
    assert.match(createRes.result.summary, /Agent Emote/);
    assert.equal(engine.getTimeline()!.clips.length, 4);

    const bezierRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'upsert_timeline_keyframe',
          base_revision: createRes.result.revisionAfter,
          clip_id: 4,
          track_id: 'p2d_1_x',
          time: 1.2,
          value: 0.78,
          easing: 'cubic_bezier',
          out_handle: [0.3, 1.4],
          in_handle: [0.7, 1.0],
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number } };
    assert.equal(bezierRes.ok, true);

    const updRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'update_animation_clip',
          base_revision: bezierRes.result.revisionAfter,
          clip_id: 4,
          name: 'Agent Emote Fast',
          duration: 3.2,
          fps: 60,
          looping: false,
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number } };
    assert.equal(updRes.ok, true);
    assert.equal(engine.getTimeline()!.name, 'Agent Emote Fast');

    const delRes = parseToolJson(
      await client.callTool({
        name: 'apply_parameter_command',
        arguments: {
          action: 'delete_animation_clip',
          base_revision: updRes.result.revisionAfter,
          clip_id: 4,
        },
      })
    ) as { ok: boolean; result: { revisionAfter: number } };
    assert.equal(delRes.ok, true);
    assert.equal(engine.getTimeline()!.clips.length, 3);

    const undoRes = parseToolJson(
      await client.callTool({
        name: 'undo_command',
        arguments: { base_revision: delRes.result.revisionAfter },
      })
    ) as { ok: boolean };
    assert.equal(undoRes.ok, true);
    assert.equal(engine.getTimeline()!.clips.length, 4);
  } finally {
    await client.close();
    await server.close();
    engine.dispose();
  }
});







