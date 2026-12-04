# Slice 14 Handoff — Lip-Sync / Audio-Driven Mouth & Live Tracking Input Bridge

> **Completed locally:** 2026-12-03  
> **Scope:** Pure-Rust live tracking & audio lip-sync envelope engine (`crates/hayat-core/src/tracking.rs`), `Mouth Open` 1D parameter (`ParamId(4)`) + 5 built-in `TrackingBinding` presets on Living Coral Puppet, backward-compatible `.hayat` v1 & `HAYAT2D_RUNTIME` v1 persistence, exact 4-tool MCP authoring (`upsert_tracking_binding`, `delete_tracking_binding`), pure-TS WebAudio metric extractor & deterministic Speech Sim synthesizer, Studio Left Dock `Live` tab (`Params | Expr | Live`), and standalone WebGL2 `/player` `Voice` lip-sync toggle (`?demo_voice=1`).

---

## 1. Architecture & Engineering Summary

### Pure-Rust Live Tracking & Lip-Sync Engine (`crates/hayat-core`)
- **`src/tracking.rs`**:
  - Owns 100% of signal conditioning math with zero duplication in TypeScript:
    - `TrackingChannel`: `AudioVolume`, `AudioFormantOpen`, `HeadYaw`, `HeadPitch`, `EyeBlinkLeft`, `EyeBlinkRight`, `MouthSmile`.
    - `TrackingTarget`: `Parameter1D(ParameterId)` or `Parameter2DAxis { param_id, axis }`.
    - `TrackingBinding` (`TrackingBindingId(pub u64)`): configurable `threshold` noise gate, `gamma` response curve, `scale`, `offset`, `attack_sec`, `release_sec`, `clamp_min`/`clamp_max`, and `enabled`.
    - Asymmetric attack/release exponential envelope follower (`1 - exp(-dt / tau)`) with deterministic settling (`is_tracking_settled`).
- **`src/scene.rs` & `src/command.rs`**:
  - Live tracking offsets compose cleanly on top of base + expressions inside `effective_parameter_value`, `effective_parameter_2d_value`, and `sample_driver_value` without feedback cycles, so speech amplitude and live head yaw naturally excite `Hair Inertia Spring` physics.
  - `is_physics_settled()` remains active while tracking envelopes are decaying, preserving 0% idle CPU once settled.
  - Canonical undoable commands `UpsertTrackingBinding` and `DeleteTrackingBinding` validate channel/target/bounds (`UnknownTrackingBinding`, `InvalidTrackingBinding`) and participate in atomic undo/redo snapshots.
- **`src/format.rs` & `src/fixtures.rs`**:
  - Backward-compatible `#[serde(default)] pub tracking_bindings: Vec<TrackingBinding>` on both `HayatProjectFileV1` (`.hayat` v1) and `HayatRuntimeBundleV1` (`HAYAT2D_RUNTIME` v1), plus `tracking_binding_count` in `RuntimeExportStats`.
  - Added `Mouth Open` 1D parameter (`ParamId(4)`, rest delta = `0.0`) on Coral Puppet's `Head` (`NodeId(4)`, preserving all 6 puppet parts and rest geometry) plus 5 built-in tracking bindings: `Voice Lip-Sync (Mouth)`, `Voice Breath Lift`, `Live Head Yaw`, `Live Head Pitch`, and `Live Eye Blink`.

### WASM, SDK & Exact 4-Tool MCP
- **`crates/hayat-wasm/src/lib.rs`**: Exposes `tracking_bindings_json()`, `is_live_tracking_enabled()`, `set_live_tracking_enabled(enabled)`, `push_live_tracking_frame_json(frame_json, dt)`, `clear_live_tracking()`, and `is_tracking_settled()`.
- **Release WASM Artifact**: `1,792,396` bytes (`sha256: bad1e07bd42d7c773ea7151f43e27ca6cef23d4275847ef125f51160d3e8a2c6`), synced identically to `packages/sdk/wasm/hayat_wasm_bg.wasm` and `apps/studio/public/wasm/hayat_wasm_bg.wasm`.
- **`packages/sdk`**: Added typed `TrackingChannel`, `TrackingTarget`, `TrackingBindingSnapshot`, `LiveTrackingFrameInput`, `trackingBindings` in `SceneInspectionSnapshot`, `trackingBindingCount` in `RuntimeExportStats`, and `HayatEngine` runtime methods (`getTrackingBindings`, `isLiveTrackingEnabled`, `setLiveTrackingEnabled`, `pushLiveTrackingFrame`, `clearLiveTracking`, `isTrackingSettled`).
- **`packages/mcp` & `apps/studio/src/lib/mcpBridgeStore.ts`**: Preserved the exact **4-tool** MCP contract (`inspect_scene`, `apply_parameter_command`, `undo_command`, `redo_command`) while adding Zod-validated `upsert_tracking_binding` and `delete_tracking_binding` commands.

### Studio Live Tab & Web Player Voice Bridge (`apps/studio`)
- **`apps/studio/src/lib/liveTrackingAudio.ts`**:
  - Pure WebAudio RMS volume + speech-band vowel formant openness extractor (`computeAudioLipSyncMetrics`) and deterministic cadence Speech Sim frame synthesizer (`synthesizeSpeechSimFrame`) for automated and mic-free testing.
- **`ParametersDockPanel.tsx` & `StudioWorkspace.tsx`**:
  - Left dock segmented tabs (`PARAMS 5 | EXPR 4 | LIVE 5`) with `Off / Mic / Speech` mode strip, real-time Lip-Sync Bridge level meters (`Audio Input`, `Mouth Open`, `Live Head Yaw`, `Voice Breath Lift`), and canonical undoable TrackingBinding toggle/create/delete controls.
  - Clean WebAudio microphone `MediaStream` / `AudioContext` teardown on mode exit, fixture swap, or component unmount.
- **`EmbeddablePlayer.tsx` (`/player`)**:
  - Added compact `Voice` microphone lip-sync toggle in the player control bar plus `?demo_voice=1` deterministic speech preview mode and `window.__HAYAT_PLAYER__` inspection hooks (`setDemoVoice`, `getMouthOpen`, `getTrackingBindings`).

---

## 2. Verification Evidence

| Suite | Command | Result |
| :--- | :--- | :--- |
| Rust Core Workspace | `cargo test --workspace` | **33 / 33 passed** |
| TypeScript SDK + WASM | `npm --prefix packages/sdk test` | **19 / 19 passed** |
| Babylon.js Renderer | `npm --prefix packages/renderer-babylon test` | **6 / 6 passed** |
| 4-Tool MCP Server | `npm --prefix packages/mcp test` | **13 / 13 passed** |
| Studio Pure Utilities | `npx --yes tsx --test apps/studio/src/lib/liveTrackingAudio.test.ts apps/studio/src/lib/localAutosave.test.ts apps/studio/src/lib/exportPipeline.test.ts` | **8 / 8 passed** |
| **Total Automated Tests** | — | **79 / 79 passed** |

### Real-Browser Playwright Verification (`1440×900`, Chromium, 0 Console Errors, 0 Warnings)
- **Studio (`/?fixture=coral-puppet`)**:
  - Verified left dock renders `PARAMS 5 | EXPR 4 | LIVE 5` cleanly without crowding or overflow.
  - Activated `Speech` mode -> verified live meters (`Audio Input 24%`, `Mouth Open 0.56`, `Live Head Yaw +0.24`, `Voice Breath Lift +0.11`) and Timeline `Physics -0.12` spring excitement.
  - Verified canonical binding enable/disable toggle + `Ctrl+Z` atomic undo restoration.
- **Web Player (`/player?autoplay=0&track=0&demo_voice=1`)**:
  - Verified Coral Puppet animates mouth lip-sync live (`Mouth Open > 0.25`) with the `Voice` button highlighted in Living Coral.
  - Verified zero overlap between the floating Expression Preset Bar and bottom control bar, with 0 console errors.

---

## 3. Suggested Next Vertical Slice (Slice 15)
- **Timeline Graph Editor / Keyframe Curves & Multi-Clip Animation Switching** (Roadmap Row 08/10 — per-keyframe Bezier/step easing handles, multi-clip management in Studio & `/player`, and clip blending/loop transitions inside `hayat-core`).
