<div align="center">
  <img src="docs/assets/banner.svg" alt="Hayat2D — Bring your art to life" width="920" />

  <h3>Open-source, AI-native 2D rigging and animation.</h3>
  <p>A browser-first creative studio, a native Rust engine, and a shared interface for artists, developers, and their AI agents.</p>

  <p>
    <img alt="Status: foundation" src="https://img.shields.io/badge/status-foundation-FB7185?style=flat-square" />
    <img alt="License: BSD-2-Clause" src="https://img.shields.io/badge/license-BSD--2--Clause-455a64?style=flat-square" />
    <img alt="Rust" src="https://img.shields.io/badge/core-Rust-F59E42?style=flat-square" />
    <img alt="WebAssembly" src="https://img.shields.io/badge/runtime-WebAssembly-8B5CF6?style=flat-square" />
    <img alt="MCP" src="https://img.shields.io/badge/agents-MCP-14B8A6?style=flat-square" />
  </p>
  <p><a href="docs/VISION.md">Vision</a> · <a href="docs/ARCHITECTURE.md">Architecture</a> · <a href="docs/ROADMAP.md">Roadmap</a> · <a href="docs/FEATURE_MATRIX.md">Features</a> · <a href="docs/DESIGN_LANGUAGE.md">Design language</a> · <a href="CONTRIBUTING.md">Contribute</a></p>
</div>

---

**Hayat (حياة) means life.** Hayat2D aims to turn layered illustrations into expressive, interactive characters — without tying creative freedom to a subscription or a proprietary cloud.

> **Project status: Slices 01 & 02 (First Living Mesh + First Parameter) implemented locally / pre-alpha.** The pure Rust/WASM core (`crates/hayat-core`, `crates/hayat-wasm`), TypeScript SDK (`packages/sdk`), orthographic WebGL2 Babylon.js renderer (`packages/renderer-babylon`), and Living Coral HeroUI v3 Studio (`apps/studio`) are executable locally for Slice 01 conformance fixtures (`#15`–`#18`) and Slice 02 1D parameter deformation (`#19`–`#21`). Shared undo/command bus, MCP, artwork import, rigging tools, physics, and optional cloud sync (Slices 03–11) remain planned.

## One creative workflow, three ways to use it

| | Planned capability |
| --- | --- |
| **Studio** | A browser-based workspace for meshes, deformers, rigging, physics, expressions and animation. |
| **Core & SDK** | A renderer-independent Rust runtime, native and WebAssembly builds, and a TypeScript integration layer for games and applications. |
| **Connect** | Local and remote MCP tools so an authorized external AI agent can inspect, edit and validate the same project as a human. |

## What we believe

- **Local first:** create, save and export without a mandatory account or cloud connection.
- **Open by design:** a permissively licensed codebase, documented formats and a self-hosting path.
- **AI-native, not AI-dependent:** the same validated editing operations serve people and agents; the editor must work without an AI subscription.
- **Pay for infrastructure, not creative freedom:** optional hosted storage and higher cloud resource limits fund the service, not locked rigging tools or watermarked exports.
- **Build real things:** every milestone must demonstrate actual engine behavior, not mock implementations or UI-only simulations.

## The planned toolset

| Area | Direction |
| --- | --- |
| Artwork | PNG layers, PSD import and non-destructive re-import |
| Rigging | Editable meshes, auto-mesh, warp/rotation deformers, 1D/2D parameters and keyforms |
| Deformation | Brushes, mirroring, four-corner synthesis and additive blend shapes |
| Rendering | Masks, inverted masks, multiply/screen tint and offscreen compositing |
| Motion | Timeline, curves, expressions, physics, blinking, look-at and lip-sync |
| Compatibility | INP1/INP2 import and export with explicit loss reporting |
| Integration | Web SDK, renderer adapters, local MCP, remote MCP and optional cloud sync |

See the [feature matrix](docs/FEATURE_MATRIX.md) for scope, ownership and evidence requirements.

## Architecture at a glance

```mermaid
flowchart TD
    UI[Studio: React and Babylon.js] --> CMD[Shared command API]
    MCP[Connect: MCP] --> CMD
    CMD --> SDK[TypeScript SDK / native adapter]
    SDK --> CORE[Pure Rust Core]
    CORE --> DRAW[Renderer-neutral draw list]
    DRAW --> UI
    CMD --> LOCAL[Local storage: IndexedDB / OPFS]
    CMD --> SYNC[Optional sync]
    SYNC --> DB[Convex: metadata and revisions]
    SYNC --> R2[Cloudflare R2: binary assets]
```

The Rust core owns mathematical evaluation and scene semantics. The renderer consumes draw lists. Cloud services are optional infrastructure, never dependencies of the engine.

## Open source + hosted freemium

| Community (planned) | Hosted cloud (planned) |
| --- | --- |
| Full creative tools and local projects | Optional accounts and limited free storage |
| Local import/export and SDK | Paid larger storage allowances |
| Local MCP and self-hosting | Hosted sync, remote MCP and resource quotas |
| Commercial use under the applicable license | No obligation to use our hosted service |

No final quotas, pricing or release dates have been announced. External agents use their own model access; built-in AI is a future opt-in feature.

## Local Development (Slices 01–02 — Living Mesh & 1D Parameters)

### Pinned Toolchains

- **Rust**: `1.100.1` (`rust-toolchain.toml`, target `wasm32-unknown-unknown`)
- **wasm-bindgen-cli**: `0.2.100` (pinned to match `wasm-bindgen = "=0.2.100"` in `Cargo.toml`)
- **Node.js**: `22.x` with **pnpm** `10.6.5` (`pnpm-lock.yaml`, `Cargo.lock`)

### Workspace Packages (Slices 01–02 Scope Only)

- `crates/hayat-core` — Pure headless Rust math, scene, mesh validation, 1D parameter interpolation/deformation, and canonical `DrawList` evaluator
- `crates/hayat-wasm` — `wasm-bindgen` facade over `hayat-core` (meshes, transforms, transient parameter preview, and persisted default/keyform edits)
- `packages/sdk` (`@hayat2d/sdk`) — Minimal TypeScript host wrapper with explicit buffer copy ownership and disposal semantics
- `packages/renderer-babylon` (`@hayat2d/renderer-babylon`) — Orthographic right-handed WebGL2-first Babylon.js adapter (linear premultiplied textures/FBO, single-pass sRGB presentation, non-destructive mesh overlays)
- `apps/studio` (`@hayat2d/studio`) — Living Coral Next.js + HeroUI v3 Studio workspace with real-time 1D parameter inspector and conformance fixtures

### Reproducible Commands

```bash
# 1. Install TypeScript workspace dependencies
pnpm install

# 2. Run pure Rust core native unit tests (analytic geometry, winding, transforms, invalid inputs)
cargo test --workspace

# 3. Build the WASM artifact and record its SHA-256 metadata
pnpm run build:wasm

# 4. Run Node.js Native/WASM SDK parity tests and color-pipeline unit tests
pnpm --filter @hayat2d/sdk test
pnpm --filter @hayat2d/renderer-babylon test

# 5. Typecheck and build the Studio app
pnpm -r typecheck
pnpm run build

# 6. Start Hayat2D Studio locally on http://localhost:3000
pnpm run dev
```

## Get involved

Start with the [roadmap](docs/ROADMAP.md), [engineering contracts](docs/ENGINE_CONTRACT.md), [Slice 01 handoff](docs/HANDOFF_S01.md), [Slice 02 handoff](docs/HANDOFF_S02.md) and [contribution guide](CONTRIBUTING.md). Coding agents must read [AGENTS.md](AGENTS.md) before changing the project.

Hayat2D is an independent project informed by open Inochi2D technologies and public animation documentation. It is not affiliated with Inochi2D or Live2D. See [reference and licensing policy](docs/REFERENCES.md).

**Your art. Your agents. Your rules.**
