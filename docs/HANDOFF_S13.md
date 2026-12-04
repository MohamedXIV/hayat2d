# Slice 13 Handoff — Expression Presets, Blend Shapes & Smooth Expression Mixing

> **Completed locally:** 2026-12-02  
> **Scope:** Pure-Rust Expression & Blend-Shape Mixing Engine (`Add`, `Multiply`, `Override`) with cubic Hermite smoothstep fading (`fade_in_sec` / `fade_out_sec`), zero-cycle physics driver coupling, backward-compatible `.hayat` v1 & `HAYAT2D_RUNTIME` v1 persistence, exact 4-tool MCP authoring, Studio Expressions Deck (with Capture Pose, live Mix sliders, and undo/redo), and standalone WebGL2 `/player` Expression Bar.

---

## 1. Architecture & Engineering Summary

### Pure-Rust Engine (`crates/hayat-core`)
- **`src/expression.rs`**:
  - `ExpressionBlendMode` (`Add | Multiply | Override`) with deterministic composition order: `Add` offsets summed first, `Multiply` factors applied second (interpolated cleanly between `1.0` and target multiplier by expression weight), and `Override` lerped toward the target value.
  - `ExpressionParam1DEntry`, `ExpressionParam2DEntry`, `ExpressionNodeOpacityEntry`, and `Expression` with stable `ExpressionId(pub u64)` (`src/ids.rs`).
  - `ExpressionRuntimeState` tracks `current_weight`, `target_weight`, and cubic Hermite smoothstep interpolation (`3t² − 2t³`) across `fade_in_sec` and `fade_out_sec` with deterministic `step_fade(dt)`.
- **`src/scene.rs`**:
  - Expression mixing runs inside `effective_parameter_value`, `effective_parameter_2d_value`, `compute_effective_opacity`, and `sample_driver_value` (reading `base + expressions` without physics feedback loops, so triggering expressions like `Happy` or `Shy` naturally excites `Hair Inertia Spring` secondary motion).
  - `is_physics_settled()` stays unsettled while any expression is actively fading so both Studio and `/player` auto-sleeping `requestAnimationFrame` loops animate smoothly and return to 0% idle CPU once settled.
  - Canonical commands `CreateExpression`, `UpdateExpression`, and `DeleteExpression` (`src/command.rs`) validate targets, execute atomically with full undo/redo snapshots, and reject unknown parameters/nodes/expressions (`UnknownExpression`, `InvalidExpression`).
- **`src/format.rs` & `src/fixtures.rs`**:
  - Backward-compatible `#[serde(default)] pub expressions: Vec<Expression>` on both `HayatProjectFileV1` (`.hayat` v1) and `HayatRuntimeBundleV1` (`HAYAT2D_RUNTIME` v1), plus `expression_count` in `RuntimeExportStats`.
  - Pre-authored 4 expressions on **Living Coral Puppet** (`Happy`, `Surprised`, `Shy`, `Sleepy`), all at weight `0.0` at rest so existing baselines remain unchanged until triggered.

### WASM, SDK & Exact 4-Tool MCP
- **`crates/hayat-wasm/src/lib.rs`**: Exposes `expressions_json()`, `set_expression_weight(id, weight, instant)`, `trigger_expression(id, exclusive, instant)`, `clear_expressions(instant)`, and `are_expressions_settled()`.
- **Release WASM Artifact**: `1,625,190` bytes (`sha256: 3c91707d183d294381002b41053a5082565cce2f238b24d86fffda799813c308`), synced identically to `packages/sdk/wasm/hayat_wasm_bg.wasm` and `apps/studio/public/wasm/hayat_wasm_bg.wasm`.
- **`packages/sdk`**: Added typed `ExpressionSnapshot`, `ExpressionBlendMode`, `ExpressionParam1DEntry`, `ExpressionParam2DEntry`, `ExpressionNodeOpacityEntry`, `expressions` in `SceneInspectionSnapshot`, `expressionCount` in `RuntimeExportStats`, and `HayatEngine` runtime methods (`getExpressions`, `setExpressionWeight`, `triggerExpression`, `clearExpressions`, `areExpressionsSettled`).
- **`packages/mcp` & `apps/studio/src/lib/mcpBridgeStore.ts`**: Preserved the exact **4-tool** MCP contract (`inspect_scene`, `apply_parameter_command`, `undo_command`, `redo_command`) while adding Zod-validated `create_expression`, `update_expression`, and `delete_expression` commands.

### Studio Expressions Deck & Web Player Bar (`apps/studio`)
- **`ParametersDockPanel.tsx` & `StudioWorkspace.tsx`**:
  - Segmented `Params` / `Expr` tab switcher in the left dock header with Living Coral active underline and tabular counts.
  - Expressions Deck with `+ Capture Pose` inline creation form, `Neutral` reset button, per-expression trigger toggles with explicit `ON`/`OFF · pct%` readouts, real-time 60fps `Mix` blend-shape weight sliders, `Update from current pose` and `Delete` actions, and both `Ctrl+Shift+Z` and `Ctrl+Y` redo support.
- **`EmbeddablePlayer.tsx` (`/player`)**:
  - Floating single-row Expression Preset Bar positioned 10px cleanly above the bottom player control bar (`Neutral`, `Happy`, `Surprised`, `Shy`, `Sleepy`), driving smoothstep fades and Hair Inertia spring physics at runtime.

---

## 2. Verification Evidence

| Suite | Command | Result |
| :--- | :--- | :--- |
| Rust Core Workspace | `cargo test --workspace` | **31 / 31 passed** |
| TypeScript SDK + WASM | `npm --prefix packages/sdk test` | **18 / 18 passed** |
| Babylon.js Renderer | `npm --prefix packages/renderer-babylon test` | **6 / 6 passed** |
| 4-Tool MCP Server | `npm --prefix packages/mcp test` | **12 / 12 passed** |
| Studio Pure Utilities | `npx --yes tsx --test apps/studio/src/lib/localAutosave.test.ts apps/studio/src/lib/exportPipeline.test.ts` | **6 / 6 passed** |
| **Total Automated Tests** | — | **73 / 73 passed** |

### Real-Browser Playwright Verification (`1440×900`, Chromium, 0 Console Errors)
- **Studio (`/?fixture=coral-puppet`)**:
  - Verified 4 built-in expressions (`Happy`, `Surprised`, `Shy`, `Sleepy`) load cleanly in the `EXPR` tab.
  - Triggered `Happy` -> smoothstep fade animated live to `100%`, shifting `Head Angle XY` to `(+0.24, +0.36)`, `Blink` to `+0.42`, `Breathing` to `+0.65`, and exciting Hair Inertia physics (`+0.07`).
  - Captured custom pose `Sparkle` via `+ Capture Pose` (count 4 -> 5), verified atomic `Ctrl+Z` Undo (5 -> 4).
  - Visually inspected full Studio screenshot: zero clipping, crisp Living Coral tokens, tabular numerals, explicit `ON`/`OFF` states.
- **Web Player (`/player?autoplay=0&track=0`)**:
  - Verified floating Expression Bar renders cleanly above the player control bar (`gapPx: 10`, `overlap: false`).
  - Triggered `Shy` -> faded cleanly to weight `1.0`, shifting `Head Angle XY` to `(-0.64, -0.44)` with smooth hair inertia.
  - Visually inspected full `/player` screenshot: balanced layout, 0 console errors.

---

## 3. Suggested Next Vertical Slice (Slice 14)
- **Lip-Sync / Audio-Driven Mouth & Live Webcam/Tracking Input Bridge** (Roadmap Row 08/09 — real-time microphone/audio amplitude or phoneme-to-parameter driver and optional live tracking input hookup into the pure-Rust parameter/expression pipeline).
