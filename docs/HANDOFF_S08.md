# Slice 08 Handoff — Runtime Export, Transparent PNG / Sprite Sheet / WebM Video & Embeddable Live Web Player

> **Slice:** `Slice 08` (Epic `#12` Export, Runtime & Compatibility Adapters; `#3`, `#4`, `#6`, `#7`, `#11`)  
> **Local Status:** Verified Locally  
> **GitHub Status:** Pending PR merge  
> **Date:** 2026-12-01  

---

## 1. Delivered Scope

### A. Pure-Rust `HAYAT2D_RUNTIME` v1 Bundle Format (`crates/hayat-core`, `crates/hayat-wasm`, `packages/sdk`)
- Added `HAYAT_RUNTIME_MAGIC = "HAYAT2D_RUNTIME"` and `HAYAT_RUNTIME_VERSION = 1` in `crates/hayat-core/src/format.rs`.
- Implemented `CoreDocument::runtime_export_stats()`, `CoreDocument::to_runtime_bundle()`, `CoreDocument::to_runtime_bundle_json()`, and `CoreDocument::from_runtime_bundle_json()`:
  - Strips editor undo/redo history, transient slider/sculpt previews, and unreferenced orphan textures/meshes (reporting `pruned_textures` and `pruned_meshes`).
  - Preserves all parts, hierarchy, meshes, textures, 1D/2D parameters, spring physics rigs, and keyframe animation clips for deterministic web runtime hydration.
- Exposed `from_runtime_bundle_json`, `export_runtime_bundle_json`, and `runtime_export_stats_json` across `crates/hayat-wasm` and `@hayat2d/sdk` (`HayatEngine.fromRuntimeBundleJson`, `engine.exportRuntimeBundleJson`, `engine.getRuntimeExportStats`).

### B. Halo-Free Offscreen Linear-FBO Full-Frame Capture (`packages/renderer-babylon`)
- Added pure `convertLinearPremulBufferToTopLeftStraightSrgb(bottomUpSrc, width, height, isFloat)` in `packages/renderer-babylon/src/colorPipeline.ts`, flipping WebGL bottom-up rows to top-left and unpremultiplying linear RGBA into straight 8-bit sRGB RGBA with zero dark edge haloes.
- Added `BabylonDrawListRenderer.captureLinearRgbaFrame()` reading the offscreen linear-premultiplied FBO directly — completely free of checkerboard backdrops and editor wireframe/vertex overlays.

### C. Studio Export Pipeline & Embeddable Live Web Player (`apps/studio`)
- Created pure, unit-tested export helpers in `apps/studio/src/lib/exportPipeline.ts` (`computeExportFrameSchedule`, `computeSpriteSheetLayout`, `buildSpriteAtlasManifest`, `buildExportFilename`, `formatByteSize`, `buildPlayerEmbedSnippet`, and IndexedDB `saveStudioRuntimeHandoff` / `loadStudioRuntimeHandoff`).
- Added the `Export` button in `StudioTopBar` and the 4-tab `ExportModal` (`PNG Frame`, `Sprite Sheet`, `WebM Video`, `Web Player`):
  - **PNG Frame**: Captures the offscreen linear FBO to a straight-alpha transparent `.png` preview and download.
  - **Sprite Sheet**: Clones a temporary headless `HayatEngine.fromRuntimeBundleJson(...)` (zero mutation to live Studio playhead, previews, or `documentRevision`), deterministically steps timeline + spring physics across scheduled frames, and packs a transparent `.png` sprite sheet + `.atlas.json` manifest.
  - **WebM Video**: Hides editor wireframe/vertex overlays during capture, drives a cloned Rust/WASM simulation through `canvas.captureStream(30)` + `MediaRecorder` (`video/webm;codecs=vp9` with fallback), previews via `<video controls>`, and exports `.webm`.
  - **Web Player**: Displays `HAYAT2D_RUNTIME v1` bundle statistics and byte size, downloads `.hayat-runtime.json`, copies a clean wrapped `<iframe>` embed snippet, and launches `/player?source=studio` via IndexedDB handoff.
- Added standalone & frameless embeddable (`/player?embed=1`) live WebGL2 player (`apps/studio/src/components/EmbeddablePlayer.tsx`, `apps/studio/src/app/player/page.tsx`) powered by the exact same Rust/WASM core and Babylon.js renderer with interactive Cursor Look-At (`Head Angle XY` + `Hair Inertia Spring`), Play/Pause, Physics toggle, Reset pose, Alpha/Dark/Light backdrop switcher, and `.hayat-runtime.json`/`.hayat` bundle loader.

---

## 2. Verified Test & Build Evidence

- **WASM Artifact (`packages/sdk/wasm/hayat_wasm_bg.wasm`)**:
  - `sizeBytes`: `1,143,259`
  - `sha256`: `5264eae178dbd1c8d6cb3e4e441e0dab064f088a87fdbcd58c122d6c6f8cb16e`
  - Built with `rustc 1.100.1` and `wasm-bindgen 0.2.100`
- **Automated Suites**:
  - `cargo test --workspace`: **22 passed, 0 failed**
  - `npm --prefix packages/sdk test`: **13 passed, 0 failed**
  - `npm --prefix packages/renderer-babylon test`: **5 passed, 0 failed**
  - `npm --prefix packages/mcp test`: **7 passed, 0 failed** (exact 4-tool MCP surface preserved)
  - `npx --yes tsx --test apps/studio/src/lib/localAutosave.test.ts apps/studio/src/lib/exportPipeline.test.ts`: **6 passed, 0 failed**
- **Browser Verification (Playwright Chromium, `1440×900`, 0 console errors)**:
  - `PNG Frame`: Rendered `812×654` (`101.2 KB`, Straight sRGB) halo-free transparent PNG without wireframe/vertex overlays.
  - `Sprite Sheet`: Packed 16 frames (`4×4`, `512×512`, `102.0 KB`) of `Idle Look & Blink` with `documentRevision` remaining `1` (non-destructive).
  - `WebM Video`: Recorded and encoded real `MediaRecorder` WebM clip (`11.0 KB`) overlay-free with active `<video>` preview and download.
  - `Web Player` & `?embed=1`: Launched `/player?source=studio&autoplay=1&track=1&backdrop=transparent`, verified 6-part Coral Puppet rendering over transparent Alpha backdrop, drove Cursor Look-At `(0.85, 0.45)` with live `Head Angle XY` and `Hair Inertia Spring` response, and verified frameless `?embed=1` mode (`0` header elements).

---

## 3. Recommended Next Slice (Slice 09)

- **Compatibility Adapters & Advanced Rigging Polish** (Epic `#12` / `#10`):
  - Read-only Inochi2D `.inp` compatibility importer in Rust (`hayat-core`) with explicit loss report (matching the PSD loss-report pattern).
  - Or Texture Masking / Clipping Groups (e.g., Eye Iris clipped cleanly to Sclera mask) in Rust DrawList + Babylon.js stencil pass.
