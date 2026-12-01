# Hayat2D — Slice 02 Local Implementation Handoff

This durable handoff follows [docs/WORKFLOW.md](WORKFLOW.md) because GitHub write access (`gh` CLI, git remote, and issue/PR tokens) is unavailable in this local environment. Sync branches, PRs, and issue status once maintainer GitHub access is available; do not mark issues closed until merged.

## Scope Completed Locally (Slice 02 — First Parameter)

| Issue | Deliverable | Local Status | Primary Paths |
| --- | --- | --- | --- |
| `#19` | Validated pure Rust 1D parameter model (`ParamId`, `InterpolateMode`, `Keyform1D`, `Parameter1D`, `ParameterSnapshot`), deterministic clamping and linear interpolation with degenerate-span guard, transient preview vs persisted default/keyform state with `document_revision`, and analytic `deformable-3x3-bend` fixture (`16` vertices, `18` CCW triangles, rest area `4.0`) | Implemented & verified locally (unmerged) | `crates/hayat-core/src/{ids,error,param,scene,fixtures,lib}.rs` |
| `#20` | `crates/hayat-wasm` parameter evaluation facade (`document_revision`, `parameters_json`, `set_parameter_preview`, `discard_parameter_preview`, `commit_parameter_default`, `commit_parameter_keyform`) and `@hayat2d/sdk` TypeScript wrapper (zero JS math duplication) with Native/WASM parity tests | Implemented & verified locally (unmerged) | `crates/hayat-wasm/src/lib.rs`, `packages/sdk/src/{types,index,sdk.test}.ts`, `packages/sdk/wasm/artifact-meta.json` |
| `#21` | Living Coral Studio Parameter Inspector (`apps/studio`) upgraded to maintainer-approved HeroUI v3 (`@heroui/react@3.2.8`, `@heroui/styles@3.2.8`) themed via Living Coral CSS tokens with real-time 1D slider, synchronized numeric input, authored keyform jump strip, explicit transient vs persisted controls (`Save Default`, `Save Keyform`, `Discard Preview`), and deterministic first-frame wireframe overlay in `@hayat2d/renderer-babylon` | Implemented & verified locally (unmerged) | `apps/studio/src/components/{ParameterInspector,StudioWorkspace}.tsx`, `apps/studio/src/app/{globals.css,layout.tsx}`, `packages/renderer-babylon/src/index.ts`, `docs/{TECH_STACK,DESIGN_LANGUAGE}.md` |

## Stack & Design Decisions Recorded

- **HeroUI v3 Adoption (Maintainer Approved)**: Adopted `@heroui/react@3.2.8` and `@heroui/styles@3.2.8` (with pinned `tailwindcss@4.3.5` and `@tailwindcss/postcss@4.3.5`) mapped natively onto Living Coral Light & Dark semantic CSS tokens (`--background`, `--surface`, `--surface-secondary`, `--segment`, `--field-background`, `--accent`, `--focus`, `--success`, `--warning`, `--danger`) across authentic HeroUI v3 compound components (`Surface`, `Card`, `Tabs` with sliding `Tabs.Indicator`, `ListBox`, `Chip`, `ButtonGroup`, `Slider` + `Marks`, `NumberField`, `Switch`, `Select` + `Popover`, `Accordion`, `Separator`, `Button`).
- **In-Place Mesh & Shader Reuse (Real-GPU WebGL2 Fix)**: Updated `BabylonDrawListRenderer.applyDrawList` to update `VertexBuffer.PositionKind` and material uniforms in-place on existing compiled `ShaderMaterial`s, reuse persistent overlay `ShaderMaterial`s, cache GPU textures across edits, and defer `onCompiled` / `executeWhenReady` re-renders via debounced `requestAnimationFrame` — eliminating mesh disappearance on hardware GPUs with `KHR_parallel_shader_compile`.
- **Inox2D Reference Study**: Reviewed `Inochi2D/inox2d` (`src/params.rs`, `src/math/interp.rs`) for binary-search knot lookup and zero-width interval guarding (`span.abs() <= 1e-7`) to avoid `NaN`s on single-keyform axes, adapted cleanly to Hayat2D's arbitrary `[min, max]` parameter range contract (`docs/ENGINE_CONTRACT.md` v0.1).

## Verified Toolchains & Artifact Hash

- **Rust**: `rustc 1.100.1 (20ddd0171 2026-11-25)`, `cargo 1.100.1`, target `wasm32-unknown-unknown`
- **wasm-bindgen-cli**: `0.2.100` (pinned to match `wasm-bindgen = "=0.2.100"`)
- **Node.js / pnpm**: Node `v22.23.5`, pnpm `10.6.5`
- **Compiled WASM artifact**: `packages/sdk/wasm/hayat_wasm_bg.wasm` (mirrored to `apps/studio/public/wasm/hayat_wasm_bg.wasm`)
  - Size: `226,888` bytes
  - SHA-256: `82744f83d164b78402a92dcaff949716a3db6253362cdd47bb39c8af30319332`

## Verified Commands & Evidence

1. **Pure Rust Native Unit Tests (`#19`, Slice 01 + Slice 02)**
   - Command: `cargo test --workspace` (run after final Rust edits; no Rust files modified subsequently)
   - Result: `10 passed; 0 failed` (6 Slice 01 tests + 4 Slice 02 parameter validation, interpolation/clamping, preview-vs-persisted revision, and `deformable-3x3-bend` evaluation tests), 0 compiler warnings.
2. **WASM Build, SDK Native/WASM Parity & Renderer Color Pipeline Tests (`#20`)**
   - Command: `pnpm --filter @hayat2d/sdk test && pnpm --filter @hayat2d/renderer-babylon test`
   - Result: `@hayat2d/sdk` `6 passed; 0 failed` (verifies `82744f83d164...` WASM artifact hash, Slice 01 parity, Slice 02 `Bend` endpoints `-1.0`/`0.0`/`+1.0`, midpoint `+0.5` -> `v15 = (1.225, 0.940)`, clamping, `commitParameterKeyform`, `discardParameterPreview`, `commitParameterDefault`, and `NaN`/unknown-param error rejection); `@hayat2d/renderer-babylon` `4 passed; 0 failed`.
3. **Typecheck & Production Build (`#21`)**
   - Command: `pnpm -r typecheck && pnpm run build`
   - Result: All 3 TypeScript packages (`@hayat2d/sdk`, `@hayat2d/renderer-babylon`, `@hayat2d/studio`) pass `tsc --noEmit`; Next.js production build succeeds with 0 errors.
4. **Headless Chromium Browser Verification & Visual Critique (`#21` + Slice 01 Non-Regression)**
   - Environment: Headless Chromium via Playwright CLI (`1440×900`, Software WebGL2 SwiftShader, `RGBA32F` linear premultiplied textures & FBO).
   - Console errors: `0` (4 benign SwiftShader `ReadPixels` performance warnings from test sampling).
   - Verified Slice 02 UI, geometry, and rendered pixel assertions:
     - Neutral `Bend = 0.00`: `Corner v15 = (1.000, 1.000)`, `rev 1`; world sample `(1.20, 0.88)` on `dark-neutral` backdrop reads dark backdrop `(33, 41, 56, 255)` (outside neutral mesh).
     - Click keyform `1.00`: `Corner v15 = (1.450, 0.880)`, state `Preview active`, `rev 1`; world sample `(1.20, 0.88)` transitions to opaque Sunlight yellow `~(255, 209, 102, 255)` proving real rendered WebGL deformation.
     - Enter `0.50` via HeroUI `NumberField`: `Corner v15 = (1.225, 0.940)`, status `Interpolated`.
     - Click `Save Keyform`: `rev 2`, status `At keyform`, new `0.50` keyform button rendered.
     - Click `Discard Preview`: reverts to `0.00`, `Corner v15 = (1.000, 1.000)`, `rev 2` preserved.
     - Click `-1.00` (`Corner v15 = (0.550, 0.880)`) -> click `Save Default`: `rev 3`, state `Persisted`.
     - Visually inspected both Dark and Light theme screenshots with deformed 3×3 mesh, first-frame Lagoon wireframe edges, Sunlight vertex handles, and Living Coral HeroUI v3 Parameter Inspector.
   - Verified Slice 01 non-regression in the same browser run:
     - `asymmetric-quad` TL Coral `~(255, 107, 120, 255)`
     - `linear-white-over-black` center `~(188, 188, 188, 255)`
     - `half-alpha-red-transparent` straight sRGB export from linear FBO `~(255, 0, 0, 128)`

## Known Limitations & Blockers

- **GitHub sync blocked**: No git remote or `gh` credentials in the container; `#15`–`#21` remain open on GitHub until pushed, reviewed, and merged by the maintainer.
- **Software WebGL**: Browser verification ran on SwiftShader Vulkan WebGL2 (`isSoftwareWebGL: true`); hardware GPU validation remains a separate check on a GPU-backed host.
- **1D parameters only**: Multi-axis 2D parameters, deformers, undo/redo command history, and MCP tools are deferred to Slices 03+ per `docs/ROADMAP.md`.

## Next Ready Tasks (Slice 03 — Minimal Shared Command Bus & Local MCP Proof)

Once Slices 01–02 (`#15`–`#21`) are reviewed and merged:
1. **`#22` [S03]** — Establish canonical shared command and undo semantics.
2. **`#23` [S03]** — Implement minimal local MCP transport and tools.
3. **`#24` [S03]** — Prove live MCP editing in Studio end-to-end.
