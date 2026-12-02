# Slice 09 Handoff — Stencil Clipping Masks & Linear-Space Blend Modes

> **Date:** 2026-12-02  
> **Status:** Verified Locally (pending git push & PR merge on `main`)  
> **Scope:** `hayat-core`, `hayat-wasm`, `@hayat2d/sdk`, `@hayat2d/renderer-babylon`, `@hayat2d/mcp`, `apps/studio` (Studio Inspector, Parts Hierarchy & Live Web Player)

---

## 1. What Was Built

### A. Pure-Rust Engine Core (`crates/hayat-core`)
- **Blend Modes & Stencil Masking Data Model (`draw_list.rs`, `scene.rs`)**:
  - Added `BlendMode` (`Normal`, `Multiply`, `Screen`, `Additive`) and `MaskMode` (`None`, `Mask`, `DodgeMask`) with canonical alpha threshold defaults and bounds (`DEFAULT_MASK_THRESHOLD = 0.5`, `[0.01, 0.99]`).
  - Added `blend_mode`, `mask_mode`, `mask_threshold`, and `mask_source_ids` to `SceneNode`, `SceneNodeSummary`, and `DrawItem`.
  - Added `DrawList.mask_only_items`: automatically evaluates deformed world geometry for hidden (`effective_visible == false`) nodes that are referenced as active stencil mask sources by visible parts so off-screen/hidden stencil geometry drives masks accurately without rendering color pixels.
- **Canonical Commands & Validation (`command.rs`, `error.rs`, `format.rs`)**:
  - Added `SetNodeBlendMode` and `SetNodeMasking` commands wired through the shared Rust command/undo/redo path.
  - Rejects invalid thresholds (`InvalidMaskThreshold`), self-masking (`SelfMasking`), and unknown mask source IDs (`UnknownNode`) during both command execution and `.hayat` / `HAYAT2D_RUNTIME` v1 deserialization.
  - Full backward compatibility for `.hayat` v1 and `HAYAT2D_RUNTIME` v1 documents via `#[serde(default)]`.
- **Fixtures (`fixtures.rs`)**:
  - Updated Living Coral Puppet Node 6 (`Eyes`) to clip against Node 4 (`Head`) (`MaskMode::Mask`, `mask_source_ids: [4]`).
  - Added `"clipping-mask-blend"` conformance fixture (8 nodes: linear-0.5 neutral backdrop `sRGB(188,188,188)`, visible circle mask + clipped Coral stripe, hidden stencil disc in `mask_only_items` + `DodgeMask` Orchid plate, plus Multiply / Screen / Additive optical calibration discs).

### B. WASM Boundary, TypeScript SDK & 4-Tool MCP Server
- **`crates/hayat-wasm` & `packages/sdk`**:
  - Exposed `blend_mode`, `mask_mode`, `mask_threshold`, `mask_source_ids` on node summaries and draw items, plus `mask_only_items` zero-copy geometry accessors (`mask_only_item_count`, `mask_only_item_meta_json`, `copy_mask_only_item_*`).
  - Rebuilt release WASM (`packages/sdk/wasm/hayat_wasm_bg.wasm` + `apps/studio/public/wasm/hayat_wasm_bg.wasm`).
- **`packages/mcp` & Studio Bridge**:
  - Preserved the exact **4-tool** MCP surface (`inspect_scene`, `apply_parameter_command`, `undo_command`, `redo_command`) while extending `apply_parameter_command` and `apps/studio/src/lib/mcpBridgeStore.ts` with `set_node_blend_mode` and `set_node_masking`.

### C. Orthographic WebGL2 Renderer (`packages/renderer-babylon`)
- **Linear Premultiplied Blend Factors (`colorPipeline.ts`)**:
  - Added `getLinearPremulBlendFactors(mode)` and CPU reference `blendLinearPremul(mode, src, dst)`:
    - `normal`: `(ONE, ONE_MINUS_SRC_ALPHA)`
    - `multiply`: `(DST_COLOR, ONE_MINUS_SRC_ALPHA)` — preserves transparent quad borders with zero dark-box artifacts (avoiding Babylon's `ALPHA_MULTIPLY` `DST_COLOR, ZERO` trap).
    - `screen`: `(ONE, ONE_MINUS_SRC_COLOR)` (RGB), `(ONE, ONE_MINUS_SRC_ALPHA)` (Alpha)
    - `additive`: `(ONE, ONE)` (RGB), `(ONE, ONE_MINUS_SRC_ALPHA)` (Alpha)
- **WebGL2 Stencil FBO Pipeline (`index.ts`)**:
  - Enabled `stencil: true` on WebGL2 engine context and attached `DEPTH24_STENCIL8` (`generateDepthBuffer: true, generateStencilBuffer: true`) to the floating-point linear `RenderTargetTexture`.
  - Added persistent `hayatMaskWrite` shader (alpha-threshold discard, `colorMask(false,false,false,false)`, `STENCIL_TEST` write `1`), reusable in-place `maskOnlyEntries` pool (zero-flicker topology reuse), and `rtt.customRenderFunction` executing strict Rust DrawList order with per-item stencil masking (`EQUAL 1` for `Mask`, `EQUAL 0` for `DodgeMask`) and exact linear premultiplied blend factors.

### D. Living Coral DCC Studio & Live Web Player (`apps/studio`)
- **Parts Hierarchy (`PartsHierarchyPanel.tsx`)**: Added accessible non-color-only icon+label badges (`CLIP`, `CUT`, `MUL`, `SCR`, `ADD`) alongside draw order.
- **Inspector (`RightDockPanel.tsx`, `StudioWorkspace.tsx`)**: Added **Clipping & Blend** card with Linear Blend Mode select, Stencil Mask Mode (`None` / `Clip` / `Cutout`), Mask Sources checklist (including hidden stencil indicators), and Alpha Threshold slider (`0.05`–`0.95`), all routed through canonical undoable commands and persisted via autosave / `.hayat` / `HAYAT2D_RUNTIME` export.
- **Texture Sync (`StudioWorkspace.tsx`, `EmbeddablePlayer.tsx`)**: Uploads textures for both `drawList.items` and `drawList.maskOnlyItems` so hidden stencil masks render identically in Studio, transparent PNG/Sprite exports, and `/player`.

---

## 2. Verification Evidence

### Automated Unit & Integration Suites
- `cargo test --workspace`: **23/23 passed** (including `slice09_clipping_masks_and_blend_modes_commands_undo_and_roundtrip`).
- `npm --prefix packages/sdk test`: **14/14 passed** (WASM/SDK parity for masking, hidden `maskOnlyItems`, blend modes, undo & round-trip).
- `npm --prefix packages/renderer-babylon test`: **6/6 passed** (linear premultiplied Multiply/Screen/Additive optical math + transparent border preservation).
- `npm --prefix packages/mcp test`: **8/8 passed** (MCP 4-tool blend/mask editing, self-masking rejection, undo).
- `npx --yes tsx --test apps/studio/src/lib/localAutosave.test.ts apps/studio/src/lib/exportPipeline.test.ts`: **6/6 passed**.

### Real-Browser Playwright WebGL2 Verification (`1440×900`, `RGBA32F` FBO, 0 console errors)
- **`?fixture=clipping-mask-blend`** — All 9 optical pixel readbacks matched expected sRGB values with **0/255 error** in both presentation framebuffer and linear FBO export:
  - Neutral backdrop `(0, 0)`: `[188, 188, 188]` (expected `[188, 188, 188]`)
  - Clipped Coral Stripe inside disc `(-0.45, 0.46)`: `[255, 107, 120]`
  - Clipped Coral Stripe outside disc `(-0.80, 0.46)`: `[188, 188, 188]`
  - DodgeMask Orchid Plate center punched by hidden stencil `(0.45, 0.46)`: `[188, 188, 188]`
  - DodgeMask Orchid Plate ring `(0.20, 0.46)`: `[155, 114, 242]`
  - Multiply Red disc `(-0.58, -0.45)`: `[188, 0, 0]`
  - Multiply Red transparent quad corner `(-0.82, -0.20)`: `[188, 188, 188]` (zero dark-box halo)
  - Screen Lagoon disc `(0.0, -0.45)`: `[188, 225, 225]`
  - Additive Sunlit disc `(0.58, -0.45)`: `[255, 255, 188]`
- **`?fixture=coral-puppet`**: Verified Eyes clipped to Head (`CLIP` badge + Inspector state), switched blend mode to `Additive` (`ADD` badge, Rev 1 -> 2), undid back to `normal`, toggled mask mode `None` and undid back to `Clip`.
- **`/player?fixture=clipping-mask-blend&backdrop=dark`**: Verified standalone Web Player renders all 7 visible items + 1 hidden stencil mask source with 0 console errors.

---

## 3. Known Limitations & Next Slice Candidates
- Stencil masks currently operate on binary alpha-threshold coverage (`uMaskThreshold`); soft/feathered alpha-channel masks (requiring an auxiliary offscreen mask FBO) remain a future enhancement.
- Nested recursive mask chains (where a mask source is itself masked by another node) are not evaluated recursively in this slice; each mask source stamps its own alpha-thresholded geometry directly.
- Recommended next slices: **Slice 10 — Mesh Deformer Cages (Warp Deformer / Lattice Hierarchy)** or **Slice 10 — PSD Blending & Clipping-Mask Import Preservation** (importing PSD blend modes & clipping groups directly into Hayat2D's new Slice 09 fields instead of logging compatibility losses).
