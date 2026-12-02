# Hayat2D Slice 10 Handoff — Hierarchical Warp Deformer Cages (Live2D-Style Lattice Deformers)

> **Date:** 2026-12-02  
> **Scope:** Pure-Rust piecewise-bilinear Warp Deformer lattice cage engine (`hayat-core`), WASM/SDK/4-tool MCP wiring (`hayat-wasm`, `@hayat2d/sdk`, `@hayat2d/mcp`), zero-flicker persistent WebGL2 Warp Cage overlay slots (`@hayat2d/renderer-babylon`), and Studio **Warp Cage (`W`)** interactive handle dragging + Inspector management UI (`apps/studio`).

---

## 1. What Was Built

### Pure-Rust Warp Deformer Engine (`crates/hayat-core`)
- **`src/warp.rs`**: Added `WarpDeformer`, `WarpHandleEdit`, and `WarpDeformerSnapshot` supporting `2×2` through `8×8` lattice cages (default `3×3`, 9 control points) defined in optional parent-node local space (`parent_node_id: Option<NodeId>`).
- **Piecewise Bilinear Lattice Math (`warp_point`)**: Evaluates smooth interior bilinear interpolation across lattice cells with smooth unclamped linear extrapolation for vertices outside the rest cage bounds, strictly in Rust with zero duplicated math in TypeScript.
- **Hierarchical Scene Integration (`src/scene.rs`)**:
  - Evaluates enabled warp cages over their bound `target_node_ids` after per-part mesh/parameter deformation and parent transform composition, transforming vertices into the cage's parent space, applying piecewise-bilinear lattice offsets, and mapping back to world space.
  - Supports transient 60fps handle preview (`set_warp_handle_preview`, `clear_warp_preview`) without bumping `document_revision`, world-space handle picking (`pick_warp_handle_at_world`), and 5 canonical atomic undoable commands (`CreateWarpDeformer`, `SetWarpDeformerHandles`, `SetWarpDeformerConfig`, `ResetWarpDeformer`, `DeleteWarpDeformer`).
- **Format & Fixture Parity (`src/format.rs`, `src/fixtures.rs`)**:
  - Backward-compatible `#[serde(default)] warp_deformers` on both `.hayat` v1 (`HayatProjectFileV1`) and `HAYAT2D_RUNTIME` v1 (`HayatRuntimeBundleV1`), plus `warp_deformer_count` on `RuntimeExportStats`.
  - Default **`Head & Hair Warp Cage`** (`3×3`, parented to `Torso`, wrapping `Head`, `Hair Crest`, and `Eyes`) included on `coral_puppet_fixture()`.

### WASM Boundary, TypeScript SDK & Exact 4-Tool MCP
- **`crates/hayat-wasm` & `packages/sdk`**: Exposed `getWarpDeformers()`, `pickWarpHandleAtWorld(...)`, `setWarpHandlePreview(...)`, `clearWarpPreview()`, and included `warpDeformers` in `inspectScene()` and `warpDeformerCount` in `getRuntimeExportStats()`.
- **`packages/mcp` & Studio MCP Bridge**: Extended `apply_parameter_command` (preserving the exact 4-tool surface) and `BridgeCommandPayloadSchema` with `create_warp_deformer`, `set_warp_deformer_handles` (using `warp_edits`), `set_warp_deformer_config`, `reset_warp_deformer`, and `delete_warp_deformer`.

### Zero-Flicker WebGL2 Warp Cage Overlay (`packages/renderer-babylon`)
- Exported `WarpCageOverlayOptions` and added `setWarpCageOverlay(...)` backed by 3 pre-compiled `hayatOverlay` shader materials and 3 persistent GPU overlay slots (`warpCageLinesSlot` at `z = 0.30`, `warpCageHandlesSlot` at `z = 0.34`, `activeWarpHandleSlot` at `z = 0.38`) updated in-place via `updateVerticesData(..., false, false)` with zero buffer reallocations during handle drags.
- Automatically rescales handle quads in `setViewHalfHeight(...)` and `resetView(...)` and reports `warpCageVisible` / `warpHandlesVisible` in `getOverlaySlotStats()`.

### Studio Warp Cage (`W`) Tool & Inspector UI (`apps/studio`)
- **ToolRail & Keyboard**: Added **Warp Deformer Cage (`W`)** tool (`Grid3x3` icon, `data-testid="tool-warp-btn"`) with StatusBar readout and quiet Orchid bottom-left `warp-mode-banner`.
- **Direct 60fps Canvas Handle Dragging**: Hover picking highlights active lattice handles in Living Coral (`#FF6B78`); dragging streams live `setWarpHandlePreview` + in-place `setWarpCageOverlay` updates without bumping revision, committing an atomic undoable `set_warp_deformer_handles` command on pointer release.
- **Inspector Warp Deformers Card**: Lists cages with grid dimensions, parent/part counts, `Active` toggle, **Edit Cage (`W`)**, **Reset**, **Delete**, **`+ New 3×3`** creation around the selected part subtree, and a **Bound Parts** checklist.

---

## 2. Verification Evidence

- **Rust Workspace (`cargo test --workspace`)**: 25/25 passing (including `warp_deformer_identity_interior_corner_and_extrapolation` and `slice10_warp_deformer_cages_multi_part_warp_undo_and_roundtrip`).
- **WASM Build (`bash scripts/build-wasm.sh`)**: Clean release WASM build synced to `packages/sdk/wasm` and `apps/studio/public/wasm`.
- **TypeScript SDK (`npm --prefix packages/sdk test`)**: 15/15 passing (including Slice 10 handle picking, transient preview, multi-part warp, runtime bundle round-trip, and undo).
- **Renderer (`npm --prefix packages/renderer-babylon test`)**: 6/6 passing.
- **MCP Server (`npm --prefix packages/mcp test`)**: 9/9 passing (exact 4-tool surface verified for warp, reset, create, and undo).
- **Studio Pure Tests (`localAutosave.test.ts`, `exportPipeline.test.ts`)**: 6/6 passing.
- **Playwright Live WebGL2 E2E (`1440×900`, 0 console/page errors)**:
  - Verified Orchid 3×3 Warp Cage renders cleanly over Coral Puppet when `Warp Cage (W)` is active (`warpCageVisible: true`, `warpHandlesVisible: true`).
  - Verified real mouse drags on handle `#7` and handle `#4` deform `Head`, `Hair Crest`, and `Eyes` cohesively while keeping `Eyes` clipped inside `Head`, `Torso` strictly stationary (`0.0000` shift), `documentRevision` unchanged mid-drag and incremented atomically on release, and zero extra GPU slot reallocations during drag.
  - Verified Reset -> `Ctrl+Z` Undo -> Create New 3×3 Cage -> Delete Cage and `/player?source=studio` clean load with 0 console errors.

---

## 3. Limitations & Next Slice Candidates

- **Keyform-Bound Warp Cages**: Currently Warp Deformer handle offsets are base pose offsets (persisted in `.hayat` v1 and `HAYAT2D_RUNTIME` v1 and inheriting parent transforms). Binding warp cage control-point grids directly to 1D/2D Parameter keyforms (Live2D-style parameter-driven warp deformers) is a natural follow-up slice.
- **Suggested Next Slices**:
  1. **Slice 11 — Parameter-Driven Warp Deformers & Mesh/Cage Keyform Authoring** (bind Warp Deformer lattices directly to 1D/2D Parameters like `Head Angle XY` and `Breathing`, with keyform snapping & interpolation).
  2. **Slice 12 — Bone / Rotation Deformer Chains & IK Handles** (parent-child articulated bone chains with visual bone gizmos and optional 2-bone IK for limbs/hair).
