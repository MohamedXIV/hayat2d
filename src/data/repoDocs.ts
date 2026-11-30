import readmeMd from '../../README.md?raw';
import visionMd from '../../docs/VISION.md?raw';
import architectureMd from '../../docs/ARCHITECTURE.md?raw';
import engineContractMd from '../../docs/ENGINE_CONTRACT.md?raw';
import roadmapMd from '../../docs/ROADMAP.md?raw';
import featureMatrixMd from '../../docs/FEATURE_MATRIX.md?raw';
import techStackMd from '../../docs/TECH_STACK.md?raw';
import designLanguageMd from '../../docs/DESIGN_LANGUAGE.md?raw';
import testingMd from '../../docs/TESTING.md?raw';
import referencesMd from '../../docs/REFERENCES.md?raw';
import contributingMd from '../../CONTRIBUTING.md?raw';
import securityMd from '../../SECURITY.md?raw';
import paletteJson from '../../docs/design/palette.json';
import bannerUrl from '../../docs/assets/banner.svg';

export interface RepoDoc {
  id: string;
  title: string;
  path: string;
  category: 'Foundation' | 'Engineering' | 'Design' | 'Governance';
  summary: string;
  content: string;
}

export const REPO_BANNER_URL = bannerUrl;
export const LIVING_CORAL_PALETTE = paletteJson;

export const REPO_DOCS: RepoDoc[] = [
  {
    id: 'readme',
    title: 'Overview (README)',
    path: 'README.md',
    category: 'Foundation',
    summary: 'Project status, core workflow pillars, planned toolset, and open-source model.',
    content: readmeMd,
  },
  {
    id: 'vision',
    title: 'Product Vision',
    path: 'docs/VISION.md',
    category: 'Foundation',
    summary: 'Audience, local-first promises, scope boundaries, and success criteria.',
    content: visionMd,
  },
  {
    id: 'architecture',
    title: 'Architecture',
    path: 'docs/ARCHITECTURE.md',
    category: 'Engineering',
    summary: 'Dependency direction, crate and package boundaries, local storage, and MCP execution.',
    content: architectureMd,
  },
  {
    id: 'engine-contract',
    title: 'Engine Contract',
    path: 'docs/ENGINE_CONTRACT.md',
    category: 'Engineering',
    summary: 'Canonical model, host boundary, atomic commands, draw lists, and serialization.',
    content: engineContractMd,
  },
  {
    id: 'roadmap',
    title: 'Roadmap',
    path: 'docs/ROADMAP.md',
    category: 'Foundation',
    summary: 'Vertical slices 00 through 11 with explicit acceptance gates and Slice 01 scope.',
    content: roadmapMd,
  },
  {
    id: 'feature-matrix',
    title: 'Feature Matrix',
    path: 'docs/FEATURE_MATRIX.md',
    category: 'Engineering',
    summary: 'Planned capabilities mapped to architectural layers, slices, and test evidence.',
    content: featureMatrixMd,
  },
  {
    id: 'tech-stack',
    title: 'Technology Stack',
    path: 'docs/TECH_STACK.md',
    category: 'Engineering',
    summary: 'Selected technical directions across Rust, WASM, Studio, renderer, and cloud.',
    content: techStackMd,
  },
  {
    id: 'design-language',
    title: 'Design Language',
    path: 'docs/DESIGN_LANGUAGE.md',
    category: 'Design',
    summary: 'Living Coral visual constitution, semantic tokens, accessibility, and review gate.',
    content: designLanguageMd,
  },
  {
    id: 'testing',
    title: 'Testing & Evidence',
    path: 'docs/TESTING.md',
    category: 'Engineering',
    summary: 'Required proof across Rust, WASM, renderer, Studio, MCP, and cloud layers.',
    content: testingMd,
  },
  {
    id: 'references',
    title: 'References & Licensing',
    path: 'docs/REFERENCES.md',
    category: 'Governance',
    summary: 'Technical references, BSD-2-Clause licensing, and clean-room boundaries.',
    content: referencesMd,
  },
  {
    id: 'contributing',
    title: 'Contributing',
    path: 'CONTRIBUTING.md',
    category: 'Governance',
    summary: 'Vertical-slice workflow, PR expectations, and quality standards.',
    content: contributingMd,
  },
  {
    id: 'security',
    title: 'Security Policy',
    path: 'SECURITY.md',
    category: 'Governance',
    summary: 'Vulnerability reporting and deny-by-default security architecture.',
    content: securityMd,
  },
];

export const RAW_ROADMAP_MD = roadmapMd;
export const RAW_FEATURE_MATRIX_MD = featureMatrixMd;
