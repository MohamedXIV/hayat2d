# Slice 07 Handoff — Deterministic Spring Physics & Keyframe Animation Timeline

> **Date:** 2026-12-01  
> **Scope:** Epic `#10` (Physics & Rigging Graph) & Epic `#12` (Runtime Animation), plus `#3`, `#4`, `#5`, `#7`, `#8`  
> **Local Status:** Verified Locally (pending git push & PR merge on `main`)

---

## Summary of Changes

### 1. Pure-Rust Deterministic Spring Physics & Keyframe Timeline (`crates/hayat-core`)
- **`crates/hayat-core/src/physics.rs`**: Added `PhysicsDriverSource` (`param_2d_x`, `param_2d_y`, `param_1d`), `SpringPhysicsRig` with strict validation, and `SpringRuntimeState` driven by deterministic semi-implicit Euler substepping (`PHYSICS_MAX_SUBSTEP_DT = 1/120`, `PHYSICS_MAX_STEP_DT = 0.1`, `PHYSICS_SETTLE_EPSILON = 5e-4`).
- **`crates/hayat-core/src/timeline.rs`**: Added `TimelineEasing` (`linear`, `ease_in_out`), `TimelineTarget` (`param_1d`, `param_2d_x`, `param_2d_y`), `TimelineKeyframe`, `TimelineTrack` (sorted validation, binary/bracketed evaluation, `upsert_keyframe`, `delete_keyframe`), and `AnimationClip` with loop wrapping/clamping.
- **`crates/hayat-core/src/scene.rs`, `ids.rs`, `error.rs`, `command.rs`, `format.rs`**:
  - Added `PhysicsRigId`, `ClipId`, and backward-compatible `#[serde(default)] physics_rigs` + `#[serde(default)] animation_clips` on `HayatProjectFileV1`.
  - Unified transient runtime evaluation (`step_simulation`, `scrub_timeline`, `clear_timeline_playback`, `reset_physics`, `set_physics_enabled`, `is_physics_settled`) so playback and spring simulation never mutate `document_revision` or pollute Undo history.
  - Added canonical undoable commands: `SetPhysicsRigConfig`, `UpsertTimelineKeyframe`, and `DeleteTimelineKeyframe`.
- **`crates/hayat-core/src/fixtures.rs`**: Equipped `coral_puppet_fixture()` with **Hair Inertia Spring** (`PhysicsRigId(1)`, `Head Angle X -> Hair Sway`) and the looping 4.0s @ 30fps **Idle Look & Blink** clip (`ClipId(1)`, 4 tracks: `Head Angle X`, `Head Angle Y`, `Blink`, `Breathing`).

### 2. WASM Boundary, TypeScript SDK & Exact 4-Tool MCP Surface
- **`crates/hayat-wasm/src/lib.rs`**: Exported `physics_rigs_json`, `timeline_json`, `is_physics_settled`, `set_physics_enabled`, `step_simulation`, `scrub_timeline`, `clear_timeline_playback`, and `reset_physics`.
- **`packages/sdk/src/types.ts`, `index.ts`**: Added strongly typed physics/timeline snapshots, `HayatEngine` simulation methods, and `physicsRigs` + `timeline` fields on `inspectScene()`.
- **`packages/mcp/src/server.ts` & `apps/studio/src/lib/mcpBridgeStore.ts`**: Extended `apply_parameter_command` and bridge Zod schema with `set_physics_rig_config`, `upsert_timeline_keyframe`, and `delete_timeline_keyframe` while preserving the exact 4-tool MCP surface.

### 3. Studio DCC UI (`apps/studio`)
- **`apps/studio/src/components/TimelineDockPanel.tsx`**: Built collapsible bottom Animation Timeline dock with Play/Pause/Stop transport, tabular monospace timecode, interactive scrubbable ruler, 4 multi-track keyframe lanes with diamond markers, `Key`/`Del` authoring buttons, and live Spring Physics toggle + bipolar output meter.
- **`apps/studio/src/components/RightDockPanel.tsx`**: Added **Spring Physics** tuning card inside the Inspector tab (Active checkbox, live bipolar output meter, Reset button, Stiffness, Damping, Sway Gain, and Velocity Inertia sliders committing through `set_physics_rig_config`).
- **`apps/studio/src/components/StudioWorkspace.tsx`**: Wired an auto-sleeping `requestAnimationFrame` simulation loop that runs strictly while Timeline is playing or `!engine.isPhysicsSettled()`, throttles React UI sync to ~18Hz, and forces an immediate final sync on pause/settle so headless Chromium / SwiftShader stays fast and deterministic.

---

## Verification Evidence

### Automated Unit & Integration Suites
- **Rust core (`cargo test --workspace`)**: **20 / 20 passed** (`0.23s`), including `slice07_spring_physics_secondary_motion_settles_clamps_and_roundtrips_hayat` and `slice07_timeline_playback_keyframe_authoring_undo_and_physics_coupling`.
- **WASM build (`bash scripts/build-wasm.sh`)**: Built `packages/sdk/wasm/hayat_wasm_bg.wasm` (`1,069,213` bytes, `sha256=f1373f9f7417d3419d55a261cb44ab7dd50381efd4ae2f95ef38fd5f067b9364`).
- **SDK (`npm --prefix packages/sdk test`)**: **11 / 11 passed**.
- **Renderer (`npm --prefix packages/renderer-babylon test`)**: **4 / 4 passed**.
- **MCP (`npm --prefix packages/mcp test`)**: **7 / 7 passed** (verified exact 4-tool surface, physics tuning, keyframe authoring/deletion, and undo via shared Rust engine).
- **Studio Autosave (`npx --yes tsx --test apps/studio/src/lib/localAutosave.test.ts`)**: **3 / 3 passed**.

### Browser Verification (Headless Chromium WebGL2, 1440×900)
- Verified **0 console errors / 0 warnings**.
- Confirmed `Idle Look & Blink` loads with 4 tracks and `Hair Inertia Spring` rig.
- Confirmed Play -> Pause advances timecode (`0.00s` -> `0.92s`), animates Head Angle XY, Blink, and Breathing on the Babylon.js WebGL2 canvas, drives non-zero live Hair Sway secondary motion (`+0.17`..`+0.29`), and leaves `documentRevision` untouched (`Rev 1`).
- Confirmed scrubbing to `2.50s` + clicking `Key` adds a keyframe (`5 -> 6`, `Rev 2`) and `Ctrl+Z` cleanly undoes it (`6 -> 5`, `Rev 3`).
- Confirmed Inspector Spring Physics checkbox commits `set_physics_rig_config` into Undo history, Timeline collapses/expands cleanly (`32px` <-> `182px`), and both Dark and Light themes render with crisp single-line header alignment (`timecodeHeight: 22.5px`, `keyBtnHeight: 24px`).

---

## Suggested Next Slice (Slice 08)
- **Runtime Export & Embeddable Web Player** (Epic `#12`): Export rigged Coral Puppet animations from the Studio to transparent **PNG Sequence / WebM Video** and a lightweight **Runtime Bundle / Embeddable `.hayat` Web Player** powered directly by the pure-Rust WASM core + Babylon.js renderer.
