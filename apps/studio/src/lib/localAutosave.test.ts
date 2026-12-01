import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTOSAVE_PRIMARY_KEY,
  AUTOSAVE_SCHEMA_VERSION,
  buildAutosaveRecord,
  buildProjectExportFilename,
  inspectAutosaveRecord,
  validateHayatEnvelopeHeader,
} from './localAutosave';

test('validateHayatEnvelopeHeader accepts valid .hayat v1 header and rejects corrupt payloads', () => {
  const valid = JSON.stringify({
    magic: 'HAYAT2D_PROJECT',
    format_version: 1,
    project_id: 'hayat-coral-puppet',
    document_revision: 4,
    textures: [],
    meshes: [],
    nodes: [],
    parameters: [],
  });
  const ok = validateHayatEnvelopeHeader(valid);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.projectId, 'hayat-coral-puppet');
    assert.equal(ok.documentRevision, 4);
  }

  const badJson = validateHayatEnvelopeHeader('{broken');
  assert.equal(badJson.ok, false);

  const wrongMagic = validateHayatEnvelopeHeader(
    JSON.stringify({ magic: 'OTHER', format_version: 1, project_id: 'a', document_revision: 1 })
  );
  assert.equal(wrongMagic.ok, false);

  const wrongVersion = validateHayatEnvelopeHeader(
    JSON.stringify({
      magic: 'HAYAT2D_PROJECT',
      format_version: 2,
      project_id: 'a',
      document_revision: 1,
    })
  );
  assert.equal(wrongVersion.ok, false);
});

test('buildAutosaveRecord and inspectAutosaveRecord support clean recovery and corruption detection', () => {
  const validJson = JSON.stringify({
    magic: 'HAYAT2D_PROJECT',
    format_version: 1,
    project_id: 'hayat-coral-puppet',
    document_revision: 7,
  });
  const rec = buildAutosaveRecord({
    projectId: 'hayat-coral-puppet',
    documentRevision: 7,
    hayatJson: validJson,
    now: new Date('2026-12-01T12:00:00.000Z'),
  });
  assert.equal(rec.key, AUTOSAVE_PRIMARY_KEY);
  assert.equal(rec.schemaVersion, AUTOSAVE_SCHEMA_VERSION);
  assert.equal(rec.savedAt, '2026-12-01T12:00:00.000Z');

  const inspected = inspectAutosaveRecord(rec);
  assert.equal(inspected.status, 'valid');
  if (inspected.status === 'valid') {
    assert.equal(inspected.record.documentRevision, 7);
    assert.equal(inspected.record.projectId, 'hayat-coral-puppet');
  }

  assert.equal(inspectAutosaveRecord(null).status, 'empty');
  assert.equal(
    inspectAutosaveRecord({ schemaVersion: 99, hayatJson: validJson }).status,
    'corrupt'
  );
  assert.equal(
    inspectAutosaveRecord({ schemaVersion: 1, hayatJson: '{corrupted' }).status,
    'corrupt'
  );
});

test('buildProjectExportFilename sanitizes project IDs into clean .hayat filenames', () => {
  assert.equal(buildProjectExportFilename('hayat-coral-puppet'), 'hayat-coral-puppet.hayat');
  assert.equal(buildProjectExportFilename('My Rig / v2!'), 'my-rig-v2.hayat');
  assert.equal(buildProjectExportFilename('   '), 'hayat-project.hayat');
});
