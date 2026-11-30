import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseRoadmapSlices,
  parseFeatureMatrix,
  filterFeatures,
  parseMarkdownBlocks,
} from './docsParser';

const roadmapMd = fs.readFileSync(
  path.resolve(process.cwd(), 'docs/ROADMAP.md'),
  'utf-8'
);
const featureMatrixMd = fs.readFileSync(
  path.resolve(process.cwd(), 'docs/FEATURE_MATRIX.md'),
  'utf-8'
);
const engineContractMd = fs.readFileSync(
  path.resolve(process.cwd(), 'docs/ENGINE_CONTRACT.md'),
  'utf-8'
);

test('parseRoadmapSlices parses all 12 vertical slices from real docs/ROADMAP.md', () => {
  const slices = parseRoadmapSlices(roadmapMd);
  assert.equal(slices.length, 12);
  assert.equal(slices[0].number, '00');
  assert.equal(slices[0].name, 'Foundation');
  assert.equal(slices[1].number, '01');
  assert.equal(slices[1].name, 'First living mesh');
  assert.equal(slices[11].number, '11');
  assert.equal(slices[11].name, 'Ecosystem');
});

test('parseFeatureMatrix parses real docs/FEATURE_MATRIX.md and extracts layers', () => {
  const rows = parseFeatureMatrix(featureMatrixMd);
  assert.equal(rows.length, 23);
  assert.equal(rows[0].capability, 'Scene graph, textured mesh and draw lists');
  assert.deepEqual(rows[0].layers, ['Core', 'Renderer']);
});

test('filterFeatures filters by layer and search query accurately', () => {
  const rows = parseFeatureMatrix(featureMatrixMd);
  const coreOnly = filterFeatures(rows, 'Core', '');
  assert.ok(coreOnly.length > 5 && coreOnly.length < rows.length);
  assert.ok(coreOnly.every((r) => r.layers.includes('Core')));

  const mcpSearch = filterFeatures(rows, 'All', 'MCP');
  assert.equal(mcpSearch.length, 2);

  const emptySearch = filterFeatures(rows, 'Cloud', 'nonexistent-xyz');
  assert.equal(emptySearch.length, 0);
});

test('parseMarkdownBlocks structures headings, paragraphs, and tables from docs/ENGINE_CONTRACT.md', () => {
  const blocks = parseMarkdownBlocks(engineContractMd);
  const headings = blocks.filter((b) => b.type === 'heading');
  assert.ok(headings.length >= 6);
  assert.equal(headings[0].text, 'Engine contract');
});
