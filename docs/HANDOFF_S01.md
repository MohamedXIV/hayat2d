# Hayat2D — Slice 01 Local Implementation Handoff

This durable handoff follows [docs/WORKFLOW.md](WORKFLOW.md) because GitHub write access (`gh` CLI, git remote, and issue/PR tokens) is unavailable in this local environment. Sync branches, PRs, and issue status once maintainer GitHub access is available; do not mark issues closed until merged.

## Scope Completed Locally (Slice 01 — First Living Mesh)

| Issue | Deliverable | Local Status | Primary Paths |
| --- | --- | --- | --- |
| `#15` | Minimal Rust + pnpm workspace with pinned toolchains, lockfiles, and reproducible scripts | Implemented & verified locally (unmerged) | `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `package.json`, `scripts/build-wasm.sh`, `README.md` |
| `#16` | Validated pure Rust core mesh, transforms (`T × R × S`, `W_child = W_parent × L_child`), and `DrawList` fixtures conforming to `docs/ENGINE_CONTRACT.md` v0.1 | Implemented & verified locally (unmerged) | `crates/hayat-core/src/{ids,error,math,mesh,draw_list,scene,fixtures,lib}.rs` |
| `#17` | `crates/hayat-wasm` facade and `@hayat2d/sdk` TypeScript wrapper with isolated copied typed-array ownership, disposal, invalid-input errors, and Native/WASM parity tests | Implemented & verified locally (unmerged) | `crates/hayat-wasm/src/lib.rs`, `packages/sdk/src/{types,index,sdk.test}.ts`, `packages/sdk/wasm/artifact-meta.json` |
| `#18` | Orthographic WebGL2-first Babylon.js adapter (`@hayat2d/renderer-babylon`) and minimal Living Coral Next.js Studio (`@hayat2d/studio`) with browser pixel conformance suite | Implemented & verified locally (unmerged) | `packages/renderer-babylon/src/{colorPipeline,colorPipeline.test,index}.ts`, `apps/studio/src/components/StudioWorkspace.tsx`, `apps/studio/src/app/globals.css` |

## Verified Toolchains & Artifact Hash

- **Rust**: `rustc 1.100.1 (20ddd0171 2026-11-25)`, `cargo 1.100.1`, target `wasm32-unknown-unknown`
- **wasm-bindgen-cli**: `0.2.100` (pinned to match `wasm-bindgen = "=0.2.100"`)
- **Node.js / pnpm**: Node `v22.23.5`, pnpm `10.6.5`
- **Compiled WASM artifact**: `packages/sdk/wasm/hayat_wasm_bg.wasm` (mirrored to `apps/studio/public/wasm/hayat_wasm_bg.wasm`)
  - Size: `173,421` bytes
  - SHA-256: `ff8c96c2bac9d50edffcc6025d3871407ee19e43d86701d2191cd60054c677b5`

## Verified Commands & Evidence

1. **Pure Rust Native Tests (`#16`)**
   - Command: `cargo test --workspace`
   - Result: `6 passed; 0 failed` (`asymmetric_quad_fixture_matches_contract_exactly`, `positive_rotation_and_trs_order_match_contract`, `parent_child_matrix_composition_matches_contract`, `mirrored_quad_reverses_winding_without_rewriting_indices`, `linear_color_and_alpha_pipeline_matches_contract`, `invalid_inputs_are_rejected_cleanly`), 0 compiler warnings.
2. **WASM Build & Node.js Native/WASM Parity Tests (`#17`)**
   - Command: `pnpm run build:wasm && pnpm --filter @hayat2d/sdk test && pnpm --filter @hayat2d/renderer-babylon test`
   - Result: `@hayat2d/sdk` `5 passed; 0 failed` (instantiates real compiled `.wasm`, asserts `asymmetric-quad`, `T=(10,20), R=+pi/2, S=(2,3)`, mirrored quad, copied buffer isolation, invalid mesh/NaN rejection, and `DISPOSED` error); `@hayat2d/renderer-babylon` `4 passed; 0 failed` (IEC 61966-2-1 midpoint, linear premultiplied float32/half-float upload, straight sRGB export unpremultiply).
3. **Typecheck & Production Build (`#15`, `#18`)**
   - Command: `pnpm -r typecheck && pnpm run build`
   - Result: All 3 TypeScript packages (`@hayat2d/sdk`, `@hayat2d/renderer-babylon`, `@hayat2d/studio`) pass `tsc --noEmit`; Next.js standalone production build succeeds.
4. **Headless Chromium Browser Pixel Conformance (`#18`)**
   - Environment: Headless Chromium via Playwright CLI (`1440×900`).
   - WebGL2 diagnostics: **Software WebGL** (`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`), WebGL2, `RGBA32F` linear premultiplied textures (`invertY = false`), `RGBA32F` linear premultiplied FBO, single-pass IEC 61966-2-1 sRGB presentation shader. (Hardware GPU verification remains a separate check on a GPU-backed host.)
   - Console errors: `0`
   - Verified pixel assertions (overlays hidden during sampling):
     - `asymmetric-quad`: TL `(255,107,120,255)` Coral, TR `(255,209,102,255)` Sunlight, BL `(56,217,210,255)` Lagoon, BR `(155,114,242,255)` Orchid (exact match).
     - `mirrored-quad`: TL `(255,209,102,255)`, TR `(255,107,120,255)`, BL `(155,114,242,255)`, BR `(56,217,210,255)`; `evaluatedSignedArea = -4.0`, indices `[0,1,2,0,2,3]`.
     - `alpha-red-over-blue`: center `(188, 0, 188, 255)` (exact linear premultiplied source-over).
     - `linear-white-over-black`: center `(188, 188, 188, 255)` (exact linear midpoint, not `128`).
     - `transparent-edge`: seam linear FBO `(0.498, 0, 0, 0.498)` -> straight sRGB `(255, 0, 0, 127)` with `G = 0, B = 0` (zero purple fringe on both dark and light neutral backdrops).
     - `half-alpha-red-transparent`: linear FBO `(0.5, 0, 0, 0.5)` -> straight sRGB PNG export `(255, 0, 0, 128)`.
   - Interactive UI checks: `Mirror X` updates runtime signed area to `-4.000`; `Reset Pose` restores `4.000`; Light/Dark themes and non-destructive wireframe/vertex overlays verified visually.

## Known Limitations & Blockers

- **GitHub sync blocked**: No git repository/remote or `gh` credentials in the container; changes exist locally and need a maintainer-reviewed branch/PR (`#15`, `#16`, `#17`, `#18` remain open on GitHub until merged).
- **Software WebGL**: Browser conformance ran on SwiftShader Vulkan WebGL2 (`isSoftwareWebGL: true`); hardware GPU validation should be repeated in CI or on a GPU workstation.
- **No cloud, auth, or future-slice packages**: Intentionally omitted per Slice 01 non-negotiables (`AGENTS.md`, `ROADMAP.md`).

## Next Ready Tasks (Slice 02 — Authorable Artwork & Mesh Editor)

Once Slice 01 (`#15`–`#18`) is reviewed and merged:
1. **`#19` [S02]** — Validated PNG/layered artwork import, document model, and undo/redo command bus in `hayat-core`.
2. **`#20` [S02]** — Interactive mesh triangulation and vertex editing tools via shared command API.
3. **`#21` [S02]** — Local project save/load (IndexedDB/OPFS) and deterministic round-trip tests.
