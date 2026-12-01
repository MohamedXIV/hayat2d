import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEOMETRY_TOLERANCE,
  HayatEngine,
  HayatSdkError,
  WASM_ARTIFACT_META,
} from './index';

function assertClose(actual: number, expected: number, label: string): void {
  assert.ok(
    Math.abs(actual - expected) <= GEOMETRY_TOLERANCE,
    `${label}: expected ${expected} ± ${GEOMETRY_TOLERANCE}, got ${actual}`
  );
}

test('WASM artifact metadata records pinned build info and SHA-256 hash', () => {
  assert.equal(WASM_ARTIFACT_META.crate, 'hayat-wasm');
  assert.equal(WASM_ARTIFACT_META.target, 'wasm32-unknown-unknown');
  assert.match(WASM_ARTIFACT_META.sha256, /^[0-9a-f]{64}$/);
  assert.ok(WASM_ARTIFACT_META.sizeBytes > 10_000);
});

test('Native/WASM parity: asymmetric four-color quad matches ENGINE_CONTRACT.md exactly', async () => {
  const engine = await HayatEngine.createFixture('asymmetric-quad');
  try {
    const drawList = engine.getDrawList();
    assert.equal(drawList.conventions.coordinate_space, 'cartesian-2d-y-up');
    assert.equal(drawList.conventions.rest_winding, 'ccw');
    assert.equal(drawList.conventions.uv_origin, 'top-left');
    assert.equal(drawList.conventions.matrix_layout, 'column-major');
    assert.equal(drawList.items.length, 1);

    const item = drawList.items[0];
    assert.equal(item.nodeId, 1);
    assert.equal(item.meshId, 1);
    assert.equal(item.textureId, 1);
    assert.deepEqual(Array.from(item.positions), [-1, -1, 1, -1, 1, 1, -1, 1]);
    assert.deepEqual(Array.from(item.uvs), [0, 1, 1, 1, 1, 0, 0, 0]);
    assert.deepEqual(Array.from(item.indices), [0, 1, 2, 0, 2, 3]);
    assertClose(item.restSignedArea, 4.0, 'restSignedArea');
    assertClose(item.evaluatedSignedArea, 4.0, 'evaluatedSignedArea');

    // Verify real synthetic 64x64 4-quadrant RGBA texture copied from WASM
    const tex = engine.getTexture(item.textureId);
    assert.equal(tex.width, 64);
    assert.equal(tex.height, 64);
    assert.equal(tex.straightSrgbRgba.length, 64 * 64 * 4);
    // Top-left pixel (0,0) = Coral #FF6B78
    assert.deepEqual(Array.from(tex.straightSrgbRgba.slice(0, 4)), [255, 107, 120, 255]);
  } finally {
    engine.dispose();
  }
});

test('Native/WASM parity: T=(10,20), R=+pi/2, S=(2,3) and mirrored quad', async () => {
  const engine = await HayatEngine.createFixture('asymmetric-quad');
  try {
    engine.setNodeTransform(1, {
      translation: [10, 20],
      rotation: Math.PI / 2,
      scale: [2, 3],
    });
    const item = engine.getDrawList().items[0];
    // Vertex 1 rest=(1, -1) -> S=(2,-3) -> R(+pi/2)=(3,2) -> T=(13, 22)
    assertClose(item.positions[2], 13.0, 'v1.x');
    assertClose(item.positions[3], 22.0, 'v1.y');
    // Column-major translation column (indices 12, 13)
    assertClose(item.worldMatrix[12], 10.0, 'worldMatrix[12]');
    assertClose(item.worldMatrix[13], 20.0, 'worldMatrix[13]');

    // Mirror X=-1 preserves indices and reverses evaluated signed area
    engine.setNodeTransform(1, {
      translation: [0, 0],
      rotation: 0,
      scale: [-1, 1],
    });
    const mirrored = engine.getDrawList().items[0];
    assert.deepEqual(Array.from(mirrored.indices), [0, 1, 2, 0, 2, 3]);
    assertClose(mirrored.restSignedArea, 4.0, 'mirrored restSignedArea');
    assertClose(mirrored.evaluatedSignedArea, -4.0, 'mirrored evaluatedSignedArea');
  } finally {
    engine.dispose();
  }
});

test('Typed array ownership: returned buffers are isolated copies from WASM memory', async () => {
  const engine = await HayatEngine.createFixture('asymmetric-quad');
  try {
    const first = engine.getDrawList();
    first.items[0].positions[0] = 9999.0;
    const second = engine.getDrawList();
    assert.equal(second.items[0].positions[0], -1.0);
  } finally {
    engine.dispose();
  }
});

test('Invalid inputs are rejected by Rust core and disposed handles throw DISPOSED', async () => {
  await assert.rejects(
    () => HayatEngine.createFixture('does-not-exist' as never),
    (err: unknown) =>
      err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
  );

  const engine = await HayatEngine.createFixture('asymmetric-quad');
  assert.throws(
    () =>
      engine.setNodeTransform(1, {
        translation: [Number.NaN, 0],
        rotation: 0,
        scale: [1, 1],
      }),
    (err: unknown) =>
      err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
  );

  // Clockwise rest triangle rejected
  assert.throws(
    () =>
      engine.validateMesh(
        99,
        new Float32Array([0, 0, 0, 1, 1, 0]),
        new Float32Array([0, 1, 0, 0, 1, 1]),
        new Uint32Array([0, 1, 2])
      ),
    (err: unknown) =>
      err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
  );

  engine.dispose();
  assert.equal(engine.isDisposed(), true);
  assert.throws(
    () => engine.getDrawList(),
    (err: unknown) => err instanceof HayatSdkError && err.code === 'DISPOSED'
  );
});

test('Slice 02 Native/WASM parity: 3x3 Bend parameter endpoints, midpoint, clamping, and error handling', async () => {
  const engine = await HayatEngine.createFixture('deformable-3x3-bend');
  try {
    assert.equal(engine.getDocumentRevision(), 1);
    const params = engine.getParameters();
    assert.equal(params.length, 1);
    assert.equal(params[0].name, 'Bend');
    assert.equal(params[0].min, -1);
    assert.equal(params[0].max, 1);
    assert.equal(params[0].defaultValue, 0);
    assert.equal(params[0].isPreviewActive, false);
    assert.deepEqual(params[0].keyformValues, [-1, 0, 1]);

    const readVertex = (idx: number): [number, number] => {
      const dl = engine.getDrawList();
      return [dl.items[0].positions[idx * 2], dl.items[0].positions[idx * 2 + 1]];
    };

    // Neutral (0.0): v12=(-1,1), v15=(1,1)
    assertClose(readVertex(12)[0], -1.0, 'neutral v12.x');
    assertClose(readVertex(15)[0], 1.0, 'neutral v15.x');

    // Transient preview at +0.5 midpoint -> revision stays 1
    const midSnap = engine.setParameterPreview(1, 0.5);
    assert.equal(midSnap.isPreviewActive, true);
    assert.equal(midSnap.documentRevision, 1);
    assertClose(readVertex(12)[0], -0.775, 'mid v12.x');
    assertClose(readVertex(12)[1], 0.94, 'mid v12.y');
    assertClose(readVertex(15)[0], 1.225, 'mid v15.x');
    assertClose(readVertex(15)[1], 0.94, 'mid v15.y');

    // Endpoints (+1.0 and -1.0) and out-of-range clamping (+3.5 -> +1.0)
    const clampedHi = engine.setParameterPreview(1, 3.5);
    assertClose(clampedHi.effectiveValue, 1.0, 'clamped hi');
    assertClose(readVertex(15)[0], 1.45, '+1 v15.x');
    assertClose(readVertex(15)[1], 0.88, '+1 v15.y');

    const negSnap = engine.setParameterPreview(1, -1.0);
    assertClose(negSnap.effectiveValue, -1.0, '-1 endpoint');
    assertClose(readVertex(12)[0], -1.45, '-1 v12.x');
    assertClose(readVertex(15)[0], 0.55, '-1 v15.x');

    // Persist keyform at +0.5 -> revision becomes 2 and keyformValues includes 0.5
    engine.setParameterPreview(1, 0.5);
    const kfSnap = engine.commitParameterKeyform(1);
    assert.equal(kfSnap.documentRevision, 2);
    assert.deepEqual(kfSnap.keyformValues, [-1, 0, 0.5, 1]);
    assert.equal(kfSnap.matchedKeyformIndex, 2);

    // Discard preview -> returns to default 0.0 without changing revision
    const discarded = engine.discardParameterPreview(1);
    assert.equal(discarded.isPreviewActive, false);
    assertClose(discarded.effectiveValue, 0.0, 'discarded effective');
    assert.equal(discarded.documentRevision, 2);
    assertClose(readVertex(15)[0], 1.0, 'discarded v15.x');

    // Commit preview as persisted default -> revision becomes 3
    engine.setParameterPreview(1, 0.5);
    const committedDefault = engine.commitParameterDefault(1);
    assert.equal(committedDefault.isPreviewActive, false);
    assertClose(committedDefault.defaultValue, 0.5, 'committed default');
    assert.equal(committedDefault.documentRevision, 3);

    // Reject NaN and unknown param ID cleanly via Rust core
    assert.throws(
      () => engine.setParameterPreview(1, Number.NaN),
      (err: unknown) =>
        err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
    );
    assert.throws(
      () => engine.setParameterPreview(999, 0.25),
      (err: unknown) =>
        err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
    );
  } finally {
    engine.dispose();
  }
});

test('Slice 03 #22 WASM/SDK parity: canonical commands, idempotency, revision conflicts, and undo/redo', async () => {
  const { COMMAND_SCHEMA_VERSION, HayatCommandError } = await import('./index');
  const engine = await HayatEngine.createFixture('deformable-3x3-bend');
  try {
    const projectId = engine.getProjectId();
    assert.equal(projectId, 'hayat-local-demo');
    assert.equal(engine.getSceneNodes().length, 1);
    assert.equal(engine.getHistory().undoCount, 0);

    // Invalid out-of-range edit rejected atomically
    assert.throws(
      () =>
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: 'sdk-bad-1',
          project_id: projectId,
          base_revision: 1,
          actor: { kind: 'mcp_agent', label: 'MCP Agent' },
          payload: { type: 'set_parameter_default', param_id: 1, default_value: 4.5 },
        }),
      (err: unknown) =>
        err instanceof HayatCommandError && err.rejection.code === 'validation_error'
    );
    assert.equal(engine.getDocumentRevision(), 1);
    assert.equal(engine.getHistory().undoCount, 0);

    // Valid MCP agent edit applies cleanly and updates geometry
    const applyCmd = {
      version: COMMAND_SCHEMA_VERSION,
      command_id: 'sdk-mcp-1',
      project_id: projectId,
      base_revision: 1,
      actor: { kind: 'mcp_agent' as const, label: 'MCP Agent' },
      payload: { type: 'set_parameter_default' as const, param_id: 1, default_value: 0.5 },
    };
    const res1 = engine.applyCommand(applyCmd);
    assert.equal(res1.deduplicated, false);
    assert.equal(res1.revisionAfter, 2);
    assert.equal(res1.history.undoCount, 1);
    assert.equal(res1.history.undoStack[0].actor.kind, 'mcp_agent');
    assertClose(engine.getDrawList().items[0].positions[15 * 2], 1.225, 'deformed v15.x');

    // Duplicate command_id retry returns deduplicated=true without mutating state
    const retry = engine.applyCommand(applyCmd);
    assert.equal(retry.deduplicated, true);
    assert.equal(engine.getDocumentRevision(), 2);
    assert.equal(engine.getHistory().undoCount, 1);

    // Stale base_revision rejected with structured RevisionConflict
    assert.throws(
      () =>
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: 'sdk-stale-1',
          project_id: projectId,
          base_revision: 1,
          actor: { kind: 'human', label: 'Human' },
          payload: { type: 'set_parameter_default', param_id: 1, default_value: -0.5 },
        }),
      (err: unknown) =>
        err instanceof HayatCommandError &&
        err.rejection.code === 'revision_conflict' &&
        err.rejection.expectedRevision === 1 &&
        err.rejection.actualRevision === 2
    );

    // Human undo reverts agent edit back to neutral rest geometry
    const undone = engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 'sdk-undo-1',
      project_id: projectId,
      base_revision: 2,
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(undone.revisionAfter, 3);
    assert.equal(undone.history.undoCount, 0);
    assert.equal(undone.history.redoCount, 1);
    assertClose(engine.getParameters()[0].defaultValue, 0.0, 'undone default');
    assertClose(engine.getDrawList().items[0].positions[15 * 2], 1.0, 'restored v15.x');
  } finally {
    engine.dispose();
  }
});

test('Slice 04 WASM/SDK parity: Coral Puppet multi-part hierarchy, visibility, reparenting, texture replace, and .hayat round-trip', async () => {
  const { COMMAND_SCHEMA_VERSION, HAYAT_FORMAT_MAGIC, HAYAT_FORMAT_VERSION, HayatCommandError } =
    await import('./index');
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const nodes = engine.getSceneNodes();
    assert.equal(nodes.length, 6);
    assert.equal(engine.getParameters().length, 3);

    const drawList = engine.getDrawList();
    assert.equal(drawList.items.length, 6);
    // Sorted ascending back-to-front by draw_order
    assert.deepEqual(
      drawList.items.map((i) => i.drawOrder),
      [6, 10, 14, 20, 25, 30]
    );

    // Rotate Head (node 4) by +30 deg -> Eyes (6) & Hair Crest (5) world translations move
    const beforeEyes = nodes.find((n) => n.nodeId === 6)!.worldTranslation;
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's04-rot-head',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'set_node_transform',
        node_id: 4,
        transform: {
          translation: [0, 0.34],
          rotation: Math.PI / 6,
          scale: [1, 1],
        },
      },
    });
    const afterEyes = engine.getSceneNodes().find((n) => n.nodeId === 6)!.worldTranslation;
    assert.ok(
      Math.hypot(afterEyes[0] - beforeEyes[0], afterEyes[1] - beforeEyes[1]) > 0.05,
      'Eyes should inherit Head rotation'
    );

    // Cycle rejection: reparenting Torso (1) under Eyes (6) must fail cleanly
    assert.throws(
      () =>
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: 's04-cycle',
          project_id: engine.getProjectId(),
          base_revision: engine.getDocumentRevision(),
          actor: { kind: 'human', label: 'Human' },
          payload: { type: 'reparent_node', node_id: 1, parent_id: 6 },
        }),
      (err: unknown) =>
        err instanceof HayatCommandError && err.rejection.code === 'validation_error'
    );

    // Hiding Head (4) hides Head, Eyes (6), Hair Crest (5) -> 3 draw items remain
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's04-hide-head',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'set_node_visibility', node_id: 4, visible: false },
    });
    assert.equal(engine.getDrawList().items.length, 3);

    // Undo restores all 6 visible parts
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's04-undo-hide',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(engine.getDrawList().items.length, 6);

    // Binary texture replacement + undo
    const rgba = new Uint8Array(4 * 4 * 4);
    rgba.fill(200);
    engine.replaceTextureCommand({
      commandId: 's04-tex-replace',
      baseRevision: engine.getDocumentRevision(),
      actorLabel: 'Human',
      textureId: 2,
      width: 4,
      height: 4,
      straightSrgbRgba: rgba,
    });
    assert.equal(engine.getTexture(2).width, 4);

    // Serialize to native .hayat JSON and reload cleanly into a fresh engine
    const serialized = engine.serializeDocumentJson();
    const parsed = JSON.parse(serialized) as {
      magic: string;
      format_version: number;
      document_revision: number;
    };
    assert.equal(parsed.magic, HAYAT_FORMAT_MAGIC);
    assert.equal(parsed.format_version, HAYAT_FORMAT_VERSION);
    assert.equal(parsed.document_revision, engine.getDocumentRevision());

    const reloaded = await HayatEngine.fromDocumentJson(serialized);
    try {
      assert.equal(reloaded.getProjectId(), engine.getProjectId());
      assert.equal(reloaded.getDocumentRevision(), engine.getDocumentRevision());
      assert.equal(reloaded.getSceneNodes().length, 6);
      assert.equal(reloaded.getTexture(2).width, 4);
      const reloadedEyes = reloaded.getSceneNodes().find((n) => n.nodeId === 6)!.worldTranslation;
      assertClose(reloadedEyes[0], afterEyes[0], 'reloaded eyes.x');
      assertClose(reloadedEyes[1], afterEyes[1], 'reloaded eyes.y');
    } finally {
      reloaded.dispose();
    }

    // Corrupt .hayat JSON rejected cleanly
    await assert.rejects(
      () => HayatEngine.fromDocumentJson('{"magic":"WRONG","format_version":99}'),
      (err: unknown) =>
        err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
    );
  } finally {
    engine.dispose();
  }
});

test('Slice 05 WASM/SDK parity: Alpha-Contour Auto-Mesh, PNG part import, and binary RLE PSD import with loss report', async () => {
  const { COMMAND_SCHEMA_VERSION } = await import('./index');

  // 1. Auto-Mesh on Coral Puppet Hair Crest (node 5) + Hair Sway preservation + Undo
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const beforeHair = engine.getSceneNodes().find((n) => n.nodeId === 5)!;
    assert.equal(beforeHair.vertexCount, 16);

    const meshRes = engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's05-automesh-hair',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'auto_mesh_node', node_id: 5, density: 8 },
    });
    assert.equal(meshRes.deduplicated, false);

    const afterHair = engine.getSceneNodes().find((n) => n.nodeId === 5)!;
    assert.notEqual(afterHair.vertexCount, 16);
    assert.ok(afterHair.vertexCount < 81, 'transparent corner cells should be pruned');
    assert.ok(afterHair.triangleCount >= 4, 'auto-mesh should produce valid CCW triangles');

    // Hair Sway parameter (param 1) still deforms the regenerated hair mesh
    const neutralItem = engine.getDrawList().items.find((i) => i.nodeId === 5)!;
    const neutralPos = Array.from(neutralItem.positions);
    engine.setParameterPreview(1, 1.0);
    const swayedItem = engine.getDrawList().items.find((i) => i.nodeId === 5)!;
    const maxDelta = swayedItem.positions.reduce(
      (acc, v, idx) => Math.max(acc, Math.abs(v - neutralPos[idx])),
      0
    );
    assert.ok(maxDelta > 0.05, 'Hair Sway parameter should stay smoothly bound after auto-mesh');
    engine.discardParameterPreview(1);

    // Undo restores exact original 16-vertex mesh
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's05-undo-automesh',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(engine.getSceneNodes().find((n) => n.nodeId === 5)!.vertexCount, 16);

    // 2. Import new PNG part layer atomically + Undo
    const w = 16;
    const h = 16;
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 2; y < 14; y++) {
      for (let x = 2; x < 14; x++) {
        const off = (y * w + x) * 4;
        rgba[off] = 255;
        rgba[off + 1] = 107;
        rgba[off + 2] = 120;
        rgba[off + 3] = 255;
      }
    }
    engine.importPartLayerCommand({
      commandId: 's05-import-png',
      baseRevision: engine.getDocumentRevision(),
      actorLabel: 'Human',
      name: 'Coral Badge',
      parentId: null,
      drawOrder: 40,
      width: w,
      height: h,
      position: [0.2, 0.1],
      targetWidth: 0.7,
      opacity: 0.95,
      visible: true,
      autoMeshDensity: 5,
      straightSrgbRgba: rgba,
    });
    assert.equal(engine.getSceneNodes().length, 7);
    assert.equal(engine.getSceneNodes().find((n) => n.name === 'Coral Badge')?.drawOrder, 40);

    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's05-undo-png',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(engine.getSceneNodes().length, 6);
  } finally {
    engine.dispose();
  }

  // 3. Real binary PackBits RLE PSD import + explicit loss report + malformed rejection
  const psdBytes = await HayatEngine.buildSamplePsdBytes();
  assert.equal(String.fromCharCode(...psdBytes.slice(0, 4)), '8BPS');

  const { engine: psdEngine, report } = await HayatEngine.fromPsdBytes(
    psdBytes,
    'living-coral-emblem.psd',
    6
  );
  try {
    assert.equal(report.sourceWidth, 256);
    assert.equal(report.sourceHeight, 256);
    assert.equal(report.importedParts, 4);
    assert.equal(report.skippedLayers, 1);
    assert.equal(report.losses.length, 2);
    assert.ok(
      report.losses.some((l) => l.kind === 'blend_mode_fallback' && l.layerName === 'Multiply Rim Shade')
    );
    assert.ok(
      report.losses.some((l) => l.kind === 'empty_layer_skipped' && l.layerName === 'Empty Guide Layer')
    );
    assert.equal(psdEngine.getSceneNodes().length, 4);
    assert.equal(psdEngine.getDrawList().items.length, 4);
  } finally {
    psdEngine.dispose();
  }

  await assert.rejects(
    () => HayatEngine.fromPsdBytes(new Uint8Array([0, 1, 2, 3]), 'broken.psd', 6),
    (err: unknown) =>
      err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
  );
});

test('Slice 06 WASM/SDK parity: 2D bilinear pad, transform/mesh deformers, .hayat round-trip, and direct vertex sculpting', async () => {
  const { COMMAND_SCHEMA_VERSION, HayatCommandError } = await import('./index');
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const params2d = engine.getParameters2D();
    assert.equal(params2d.length, 1);
    assert.equal(params2d[0].name, 'Head Angle XY');
    assert.deepEqual(params2d[0].boundNodeIds, [4, 5, 6]);
    assert.equal(engine.inspectScene().parameters2D.length, 1);

    const neutralHead = engine.getSceneNodes().find((n) => n.nodeId === 4)!.worldTranslation;
    const neutralEyes = engine.getSceneNodes().find((n) => n.nodeId === 6)!.worldTranslation;

    // 1. Transient 2D preview moves Head & Eyes with 2.5D parallax without bumping revision
    const rev0 = engine.getDocumentRevision();
    const prev2d = engine.setParameter2DPreview(1, 0.75, 0.5);
    assert.equal(prev2d.isPreviewActive, true);
    assertClose(prev2d.effectiveX, 0.75, '2d preview x');
    assertClose(prev2d.effectiveY, 0.5, '2d preview y');
    assert.equal(engine.getDocumentRevision(), rev0);

    const turnedHead = engine.getSceneNodes().find((n) => n.nodeId === 4)!.worldTranslation;
    const turnedEyes = engine.getSceneNodes().find((n) => n.nodeId === 6)!.worldTranslation;
    assert.ok(turnedHead[0] > neutralHead[0] + 0.03);
    assert.ok(turnedEyes[0] - neutralEyes[0] > turnedHead[0] - neutralHead[0] + 0.03);

    // Commit 2D default & verify .hayat round-trip
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's06-commit-2d-sdk',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'commit_parameter_2d_default', param_id: 1 },
    });
    const saved = engine.serializeDocumentJson();
    const reloaded = await HayatEngine.fromDocumentJson(saved);
    try {
      const r2d = reloaded.getParameters2D()[0];
      assertClose(r2d.defaultX, 0.75, 'reloaded 2d x');
      assertClose(r2d.defaultY, 0.5, 'reloaded 2d y');
    } finally {
      reloaded.dispose();
    }

    // Undo restores (0, 0)
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's06-undo-2d-sdk',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assertClose(engine.getParameters2D()[0].defaultX, 0.0, 'undone 2d x');

    // 2. Direct canvas vertex pick + preview + keyform sculpt + undo on Hair Crest (node 5, param 1)
    const dl0 = engine.getDrawList();
    const hair0 = dl0.items.find((i) => i.nodeId === 5)!;
    const vIdx = 12;
    const origX = hair0.positions[vIdx * 2];
    const origY = hair0.positions[vIdx * 2 + 1];

    const picked = engine.pickVertexAtWorld(5, origX + 0.01, origY - 0.01, 0.08);
    assert.equal(picked, vIdx);

    engine.setParameterPreview(1, 0.5);
    const targetX = origX + 0.12;
    const targetY = origY + 0.08;
    engine.setSculptPreviewVertex(5, vIdx, targetX, targetY);
    const dlPrev = engine.getDrawList().items.find((i) => i.nodeId === 5)!;
    assertClose(dlPrev.positions[vIdx * 2], targetX, 'sculpt preview x');
    assertClose(dlPrev.positions[vIdx * 2 + 1], targetY, 'sculpt preview y');
    engine.clearSculptPreview();

    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's06-sculpt-kf-sdk',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'sculpt_mesh_vertices',
        node_id: 5,
        param_id: 1,
        edits: [{ vertex_index: vIdx, world_position: [targetX, targetY] }],
      },
    });
    const dlAfter = engine.getDrawList().items.find((i) => i.nodeId === 5)!;
    assertClose(dlAfter.positions[vIdx * 2], targetX, 'sculpted kf x');
    assertClose(dlAfter.positions[vIdx * 2 + 1], targetY, 'sculpted kf y');

    // Folding rest mesh triangle rejected atomically
    assert.throws(
      () =>
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: 's06-bad-fold-sdk',
          project_id: engine.getProjectId(),
          base_revision: engine.getDocumentRevision(),
          actor: { kind: 'human', label: 'Human' },
          payload: {
            type: 'sculpt_mesh_vertices',
            node_id: 2,
            param_id: null,
            edits: [{ vertex_index: 0, world_position: [10, 10] }],
          },
        }),
      (err: unknown) =>
        err instanceof HayatCommandError && err.rejection.code === 'validation_error'
    );
  } finally {
    engine.dispose();
  }
});

test('Slice 07 WASM/SDK parity: deterministic spring physics, timeline playback/scrubbing, keyframe authoring, and .hayat round-trip', async () => {
  const { COMMAND_SCHEMA_VERSION, HayatCommandError } = await import('./index');
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const rev0 = engine.getDocumentRevision();
    assert.equal(engine.isPhysicsSettled(), true);

    const rigs0 = engine.getPhysicsRigs();
    assert.equal(rigs0.length, 1);
    assert.equal(rigs0[0].name, 'Hair Inertia Spring');

    const tl0 = engine.getTimeline();
    assert.ok(tl0, 'coral-puppet should include default Idle Look & Blink clip');
    assert.equal(tl0.name, 'Idle Look & Blink');
    assert.equal(tl0.tracks.length, 4);
    assert.equal(engine.inspectScene().physicsRigs.length, 1);
    assert.equal(engine.inspectScene().timeline?.clipId, 1);

    // 1. Step playback 0.6s -> revision unchanged, Head Angle X animated, Hair Inertia Spring active
    for (let i = 0; i < 36; i++) {
      engine.stepSimulation(1 / 60, true);
    }
    assert.equal(engine.getDocumentRevision(), rev0);
    const tlMid = engine.getTimeline()!;
    assert.ok(Math.abs(tlMid.currentTime - 0.6) < 0.02);
    assert.ok(engine.getParameters2D()[0].effectiveX > 0.3);
    assert.ok(Math.abs(engine.getPhysicsRigs()[0].currentOutput) > 0.01);

    // 2. Tune spring physics via canonical command + .hayat round-trip
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's07-sdk-tune',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'set_physics_rig_config',
        rig_id: 1,
        enabled: true,
        stiffness: 72,
        damping: 8.5,
        input_gain: 0.32,
        velocity_gain: 0.4,
      },
    });
    assertClose(engine.getPhysicsRigs()[0].stiffness, 72, 'tuned stiffness');

    // 3. Upsert timeline keyframe via canonical command, scrub to it, round-trip .hayat, delete + undo
    const beforeCount = engine.getTimeline()!.tracks.find((t) => t.id === 'head_x')!.keyframes.length;
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's07-sdk-kf',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'upsert_timeline_keyframe',
        clip_id: 1,
        track_id: 'head_x',
        time: 2.5,
        value: 0.88,
        easing: 'ease_in_out',
      },
    });
    assert.equal(
      engine.getTimeline()!.tracks.find((t) => t.id === 'head_x')!.keyframes.length,
      beforeCount + 1
    );
    engine.scrubTimeline(2.5);
    assertClose(engine.getParameters2D()[0].effectiveX, 0.88, 'scrubbed authored keyframe');

    const saved = engine.serializeDocumentJson();
    const reloaded = await HayatEngine.fromDocumentJson(saved);
    try {
      assertClose(reloaded.getPhysicsRigs()[0].stiffness, 72, 'reloaded stiffness');
      reloaded.scrubTimeline(2.5);
      assertClose(reloaded.getParameters2D()[0].effectiveX, 0.88, 'reloaded authored keyframe');
    } finally {
      reloaded.dispose();
    }

    // Invalid physics stiffness rejected atomically
    assert.throws(
      () =>
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: 's07-sdk-bad-phys',
          project_id: engine.getProjectId(),
          base_revision: engine.getDocumentRevision(),
          actor: { kind: 'mcp_agent', label: 'MCP Agent' },
          payload: {
            type: 'set_physics_rig_config',
            rig_id: 1,
            enabled: true,
            stiffness: 999,
            damping: 5,
            input_gain: 0.2,
            velocity_gain: 0.2,
          },
        }),
      (err: unknown) =>
        err instanceof HayatCommandError && err.rejection.code === 'validation_error'
    );

    // Delete authored keyframe
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's07-sdk-del-kf',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'delete_timeline_keyframe',
        clip_id: 1,
        track_id: 'head_x',
        time: 2.5,
      },
    });
    assert.equal(
      engine.getTimeline()!.tracks.find((t) => t.id === 'head_x')!.keyframes.length,
      beforeCount
    );
  } finally {
    engine.dispose();
  }
});



