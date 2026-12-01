# Slice 04 Handoff — First Puppet (Multi-Part Hierarchy, Native `.hayat` Save/Load & Local Autosave)

> **Date:** 2026-12-01  
> **Status:** Verified locally across Rust core, WASM/SDK, Babylon.js renderer, MCP server, IndexedDB autosave unit tests, and Playwright headless WebGL2 browser verification.

## Delivered Scope

1. **Multi-Part Scene Graph & Living Coral Mascot Puppet (`crates/hayat-core`)**
   - Full parent-child transform composition (`W_child = W_parent × L_child`) with cycle rejection on both reparenting (`ReparentNode`) and document load.
   - Inherited visibility (`effective_visible`) and multiplicative opacity propagation across arbitrary parent-child depth, plus back-to-front `draw_order` sorting.
   - Canonical undoable commands extended with `SetNodeVisibility`, `SetNodeDrawOrder`, `ReparentNode`, `RenameNode`, and `ReplaceTexture` (backed by `Arc<TextureAsset>` for O(1) undo snapshot cloning).
   - Built-in 6-part Living Coral Mascot Puppet (`coral-puppet`: `Torso -> Head -> Hair Crest / Eyes`, `Torso -> Left Arm / Right Arm`) with 6 synthetic anti-aliased SDF straight-alpha RGBA textures and 3 bound 1D parameters (`Hair Sway`, `Blink`, `Breathing`).

2. **Native Versioned `.hayat` v1 Project Format (`crates/hayat-core/src/format.rs`)**
   - Self-contained `HAYAT2D_PROJECT` v1 JSON format storing stable `NodeId`, `MeshId`, `TextureId`, `ParamId`, `document_revision`, and zero-dependency base64 straight-alpha RGBA payloads with `MAX_TEXTURE_DIMENSION = 4096` bounds.
   - Strict structural, mathematical, and topological cycle validation on load; corrupt or unsupported files are rejected atomically without mutating the active scene.

3. **WASM, SDK, Renderer & MCP Integration**
   - `hayat-wasm` and `@hayat2d/sdk` expose `HayatEngine.fromDocumentJson`, `serializeDocumentJson`, and direct binary `Uint8Array` `replaceTextureCommand`.
   - `@hayat2d/renderer-babylon` scopes wireframe and refined vertex handle overlays to `selectedNodeId` so multi-part rigs remain legible.
   - `@hayat2d/mcp` and Studio's `/api/mcp-bridge` accept the new multi-part commands through the same validated Rust execution path without expanding the 4-tool surface.

4. **Studio DCC Workspace & Local-First Autosave (`apps/studio`)**
   - Default scene boots into the 6-part Living Coral Puppet or automatically recovers the latest valid IndexedDB local autosave (with corrupt-record quarantine and inline warning recovery).
   - Top bar includes native `.hayat` **Save** and **Open** controls alongside scene switching and revision tracking.
   - Nested collapsible **Parts** tree sorted front-to-back with `Z:N` badges and canonical undoable visibility toggles.
   - Full **Inspector** editing for Position X/Y, Rotation (degrees ↔ radians), Scale X/Y, World Origin readout, cycle-safe Parent reparenting, Z-Order, Opacity slider, and per-part PNG texture replacement.

## Verification Evidence

- **Rust Core**: `cargo test --workspace` — **14/14 passed** (including `coral_puppet_hierarchy_draw_order_visibility_opacity_and_cycle_rejection` and `native_hayat_format_roundtrip_preserves_stable_ids_and_recovers_from_corrupt_files`).
- **WASM Artifact**: `bash scripts/build-wasm.sh` — built `packages/sdk/wasm/hayat_wasm_bg.wasm` (625,678 bytes, `sha256=e5f825e80ff81446b33043898513e24502a273c0c3d728b4f6d70c0207c54fe8`).
- **TypeScript SDK**: `npm --prefix packages/sdk test` — **8/8 passed**.
- **Babylon.js Renderer**: `npm --prefix packages/renderer-babylon test` — **4/4 passed**.
- **Local MCP Server**: `npm --prefix packages/mcp test` — **4/4 passed** (including multi-part visibility edit, cycle rejection, and real stdio subprocess transport).
- **Studio Local Autosave**: `npx --yes tsx --test apps/studio/src/lib/localAutosave.test.ts` — **3/3 passed**.
- **Browser E2E (`playwright-cli` at 1440×900, WebGL2)**:
  - Verified 6-part Coral Puppet rendering in Dark and Light themes with 0 console errors.
  - Verified selecting `Head` and setting Rotation to `20.0°` rotated `Head`, `Eyes` (`delta = 0.132`), and `Hair Crest` while keeping `Torso` fixed (`delta = 0.000`).
  - Verified hiding `Head` dropped `DrawList` from 6 to 3 items and `Undo` restored all 6 parts.
  - Verified corrupt `.hayat` input displayed `[data-testid="project-io-alert"]` while leaving the active 6-part scene unharmed.
  - Verified IndexedDB autosave persisted `Rev 2` + `20°` Head rotation across a full browser reload with `Recovered autosave` status.

## Recommended Next Slice

- **Slice 05 — Art Import & Auto-Meshing (Epic `#9`)**: Layered PSD / multi-PNG import into native parts, automatic alpha-contour polygon meshing (triangulated inside `hayat-core`), and interactive mesh/vertex handle editing in Studio.
