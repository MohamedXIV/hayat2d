# Slice 05 Handoff — Art Import (PSD / PNG) & Alpha-Contour Auto-Meshing

> **Status:** Verified Locally (pending PR push & merge on `main`)  
> **Scope:** Epic `#9` (PSD / Art Import & Auto-Meshing) integrated across `hayat-core`, `hayat-wasm`, `@hayat2d/sdk`, `@hayat2d/renderer-babylon`, `@hayat2d/mcp`, and `apps/studio`.

## Verified Capabilities

1. **Pure-Rust Alpha-Contour Auto-Mesher (`crates/hayat-core/src/automesher.rs`)**
   - Prunes fully transparent outer cells against a configurable alpha threshold and pixel padding while preserving canonical CCW triangulation and exact UV-to-world bounds across repeated re-meshing.
   - Remaps bound 1D parameter keyforms (`Hair Sway`, `Blink`, `Breathing`) onto regenerated meshes using inverse-distance weighting (`p=3`) in canonical UV space so existing deformations keep working immediately.
   - Wired through canonical `CommandPayload::AutoMeshNode` with full atomic rollback and undo/redo via `PersistedSnapshot.meshes`.

2. **Pure-Rust Zero-Dependency Adobe PSD v1 (`8BPS`) Importer (`crates/hayat-core/src/psd.rs`)**
   - Parses real binary 8-bit RGB/RGBA PSD files supporting Raw (`0`) and PackBits RLE (`1`) channel compression, Pascal and Unicode (`luni`) layer names, opacity, visibility, and canvas-relative layer placement.
   - Auto-meshes every opaque layer into a native Hayat2D part and emits a structured `PsdImportReport` listing every explicit compatibility loss (e.g., `blend_mode_fallback`, `empty_layer_skipped`, `channel_depth_fallback`).
   - Rejects malformed or unsupported PSD files cleanly (`CoreError::InvalidPsd`) without mutating active Studio state.
   - Ships a built-in binary PackBits RLE sample PSD generator (`build_sample_psd_bytes` / `living-coral-emblem.psd`, 256×256px, 4 opaque layers + 1 empty guide layer + Multiply blend mode) for deterministic testing and instant demos.

3. **PNG Part Layer Import & 4-Tool MCP Parity**
   - Added atomic, undoable `CommandPayload::ImportPartLayer` (`engine.importPartLayerCommand(...)`) passing raw straight-alpha sRGB RGBA bytes directly across WASM to append new auto-meshed PNG layers.
   - Extended `@hayat2d/mcp`'s `apply_parameter_command` and Studio MCP bridge with `auto_mesh_node` while strictly preserving the 4-tool safe surface.
   - Hardened `BabylonDrawListRenderer` to check index topology equality and refresh UVs in-place when meshes are regenerated.

4. **Studio DCC UI (`apps/studio`)**
   - Top bar `Import` (`.psd` / `.png`) and `Sample PSD` controls.
   - Parts panel `+ PNG` quick layer import button.
   - Inspector **Alpha-Contour Auto-Mesh** density slider (`3×3` – `10×10`) and **Auto-Mesh Contour** trigger.
   - Dismissible viewport **PSD Import Report** overlay displaying canvas dimensions, imported/skipped counts, and explicit compatibility losses in both Dark and Light Living Coral themes.

## Verification Evidence

- **Rust workspace:** `cargo test --workspace` — **16/16 passed** (including `slice05_auto_mesher_prunes_empty_alpha_preserves_parameter_and_is_undoable` and `slice05_binary_psd_import_decodes_rle_layers_reports_losses_and_rejects_malformed`).
- **WASM build:** `bash scripts/build-wasm.sh` — `packages/sdk/wasm/hayat_wasm_bg.wasm` (710,378 bytes, `sha256=63ac62e2d3e672b9def9a1747c00bb0d82660e1aed0d45d1600970b234bd1d34`).
- **TypeScript unit suites:**
  - `@hayat2d/sdk`: **9/9 passed**
  - `@hayat2d/renderer-babylon`: **4/4 passed**
  - `@hayat2d/mcp`: **5/5 passed**
  - `apps/studio/src/lib/localAutosave.test.ts`: **3/3 passed**
- **Browser WebGL2 E2E (Playwright, 1440×900, Dark & Light themes, 0 console errors):**
  - Coral Puppet `Hair Crest` auto-meshed at `8×8` (`16v` → `59v / 88t`), deformed cleanly via `Hair Sway` (`maxDelta=0.2593`), and restored to `16v` via Undo.
  - Sample binary PackBits RLE PSD imported 4 parts (`Navy Crest Base`, `Coral Core`, `Multiply Rim Shade`, `Lagoon Star`) and surfaced both explicit compatibility losses (`blend_mode_fallback`, `empty_layer_skipped`).
  - Re-meshing imported `Navy Crest Base` at `9×9` pruned circular corners (`49v` → `96v / 154t`) cleanly in Light theme.
  - Malformed PSD bytes rejected cleanly with inline alert while leaving the 4-part scene intact.

## Current Limitations & Next Slice Candidates

- PSD importer currently targets PSD v1 (`8BPS`) 8-bit RGB/RGBA with Raw/RLE compression; PSB (large document), 16/32-bit, CMYK, layer masks, vector shapes, and non-normal native blend shaders are explicitly reported as losses or rejected cleanly rather than silently misrendered.
- **Next Recommended Slice — Slice 06 (Deformers, 2D Parameters & Rigging Graph, Epic `#10`):** 2D parameter pads (X/Y bilinear blending, e.g. Head Angle X/Y), direct canvas vertex/mesh drag editing, and warp/rotation deformers.
