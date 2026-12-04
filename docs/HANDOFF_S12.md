# Slice 12 Handoff — Warp Cage Keyform Corner Synthesis, Mirroring & Soft Brush Sculpting

> **Date:** 2026-12-02  
> **Slice Status:** Verified Locally (All Rust, WASM/SDK, Renderer, MCP, Studio pure tests, Next.js build/lint, and Playwright real-browser checks passing)  
> **Depends On:** Slice 11 (`docs/HANDOFF_S11.md`)

---

## 1. Delivered Vertical Slice Summary

Slice 12 delivers **professional 2D rigging workflows** (Roadmap Row 07: *brush/mirror tools, synthesis*) in pure Rust with full WASM/SDK/MCP parity and a clean, non-overlapping Studio interface:

### Pure Rust Core (`crates/hayat-core`)
- **Soft Brush Raised-Cosine Falloff (`src/warp.rs`, `src/scene.rs`)**:
  - Added canonical `soft_brush_weight(dist, radius)` (`0.5 * (1 + cos(π * d / R))`, clamped cleanly to `1.0` at `d <= 0` and `0.0` at `d >= R`).
  - Added backward-compatible `#[serde(default)] brush_radius: f32` to both `SculptMeshVertices` and `SetWarpDeformerHandles`.
  - Shared exact world-distance Soft Brush falloff across both live preview (`set_warp_handle_preview`, `set_sculpt_preview_vertex`, `evaluated_warp_control_points_components`, `evaluate_node_draw_item`) and atomic commits (`set_warp_deformer_handles`, `sculpt_mesh_vertices`) for zero-jump preview/commit parity, including CCW triangle orientation protection on rest-mesh sculpt commits.
- **2D Keyform Corner Synthesis (`src/warp.rs`, `src/command.rs`, `src/scene.rs`)**:
  - Added `WarpParam2DBinding::synthesize_corners` implementing Live2D-class additive bilinear corner synthesis: `corner(ix, iy) = horiz(ix, iy0) + vert(ix0, iy) - center(ix0, iy0)` across all four non-axis quadrants from the neutral center and horizontal/vertical cardinal keyforms.
  - Added canonical atomic undoable command `SynthesizeWarp2DCorners`.
- **Horizontal & Vertical Lattice Keyform Mirroring (`src/warp.rs`, `src/command.rs`, `src/scene.rs`)**:
  - Added `WarpMirrorAxis` (`Horizontal | Vertical`) and `mirror_lattice_offsets(offsets, cols, rows, axis)`, flipping lattice column or row indices and negating the corresponding offset axis (`[-dx, dy]` for Horizontal, `[dx, -dy]` for Vertical).
  - Added canonical atomic undoable command `MirrorWarpKeyform` supporting `Base Pose` (in-place symmetric mirror), 1D keyforms (mirrors current keyform to opposite sign or in-place at neutral), and 2D knot keyforms (mirrors `(x, y)` to `(-x, y)` or `(x, -y)` cleanly).

### WASM Boundary, TypeScript SDK & Exact 4-Tool MCP
- **WASM & `@hayat2d/sdk` (`crates/hayat-wasm`, `packages/sdk`)**:
  - Extended `set_sculpt_preview_vertex` and `set_warp_handle_preview` with optional `brush_radius` (`brushRadius = 0` default in SDK).
  - Exported `WarpMirrorAxis`, `brush_radius?: number`, `synthesize_warp_2d_corners`, and `mirror_warp_keyform` in SDK command types.
  - Rebuilt release WASM (`packages/sdk/wasm/hayat_wasm_bg.wasm` and `apps/studio/public/wasm/hayat_wasm_bg.wasm`, `1,468,236` bytes, `sha256=a419e7fe3d4d8738439abf7c9571eb4994915ceea05cc68bd613bdda692467e9`).
- **`@hayat2d/mcp` (`packages/mcp`) & Studio Bridge (`apps/studio/src/lib/mcpBridgeStore.ts`)**:
  - Preserved the exact **4-tool** MCP surface (`inspect_scene`, `apply_parameter_command`, `undo_command`, `redo_command`).
  - Added `synthesize_warp_2d_corners`, `mirror_warp_keyform`, `brush_radius`, and `mirror_axis` to MCP action schemas and Studio bridge validation.

### Studio Pro Rigging UI (`apps/studio`)
- **Soft Brush HUD & Cursor Ring (`StudioWorkspace.tsx`)**:
  - Added top-left floating `Soft Brush` tool-options HUD (`soft-brush-hud`) active in both **Warp Cage (`W`)** and **Sculpt Vertices (`S`)** modes with toggle (`Off` / `R 1.05` default), smooth slider (`0.00..1.80`, step `0.05`), and `[` / `]` keyboard shortcuts.
  - Added a pointer-events-none world-space dashed SVG brush radius ring (`soft-brush-cursor-ring`) tracking the cursor/active handle while hovering or dragging.
  - Bounded bottom-left mode banners (`max-w-[calc(100%-255px)]`) to guarantee zero overlap with the bottom-right `[Mesh | Verts | Alpha | Fit]` strip at desktop viewports.
- **Inspector Mirror & Corner Synthesis Actions (`RightDockPanel.tsx`)**:
  - Added `Mirror` action button in the Warp Deformer `Parameter Keyforms` header (`warp-mirror-active-{id}`).
  - Added `Mirror ↔` (`warp-mirror-p2-{paramId}`) and `Synthesize 4 Corners` (`warp-synth-corners-{paramId}`) actions on bound 2D parameter cards (`nx >= 3 && ny >= 3`).

---

## 2. Verification Evidence

### Automated Native, WASM & Package Test Suites (69 / 69 Passed)
- `cargo test --workspace`: **29 / 29 passed** (including `warp_corner_synthesis_mirroring_and_soft_brush_math` and `slice12_corner_synthesis_keyform_mirroring_soft_brush_and_undo`).
- `npm --prefix packages/sdk test`: **17 / 17 passed** (real WASM round-trip verifying Soft Brush preview/commit parity, `mirror_warp_keyform`, `synthesize_warp_2d_corners`, and atomic undo).
- `npm --prefix packages/renderer-babylon test`: **6 / 6 passed**.
- `npm --prefix packages/mcp test`: **11 / 11 passed** (exact 4-tool surface verified, including soft brush drag, mirror, corner synthesis, and undo).
- `npx tsx --test apps/studio/src/lib/localAutosave.test.ts apps/studio/src/lib/exportPipeline.test.ts`: **6 / 6 passed**.

### Real-Browser Playwright Verification (`1440×900`, 0 Console Errors)
- Loaded `http://localhost:3000/?fixture=coral-puppet`, activated **Warp Deformer Cage (`W`)**, enabled Soft Brush (`R 1.05`), and verified live dashed world-space brush cursor ring.
- Dragged handle `#7` with real mouse events and confirmed Soft Brush falloff pulled both `#7` and adjacent handles `#6` / `#8` smoothly with exact preview-to-commit parity.
- Clicked `Mirror ↔` from `Right (+1, 0)` and confirmed exact horizontal mirror into `Left (-1, 0)`.
- Clicked `Synthesize 4 Corners` and confirmed automatic bilinear synthesis combining Right + Up into `(+1, +1)`.
- Visual audit caught and fixed bottom-bar HUD overlap by placing `soft-brush-hud` at `top-2.5 left-2.5` and bounding the bottom-left banner; re-verified in Playwright with `hudBannerOverlap: false`, `bannerOverlayOverlap: false`, `hudOverlayOverlap: false`, and `0` console errors.
