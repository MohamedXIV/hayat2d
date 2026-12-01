# Hayat2D Progress Tracker

> **Last updated:** 2026-12-01  
> **Source of truth:** [Master Implementation Plan #2](https://github.com/MohamedXIV/hayat2d/issues/2) and open GitHub issues (`#2` – `#24`, plus Slice 04).  
> **Status policy:** Because local implementation cannot merge PRs or close remote GitHub issues directly, this tracker strictly separates **Local Status (Verified)** from **GitHub Status (Remote)**. Never close a GitHub issue until its PR is pushed, reviewed, and merged on `main`.

---

## Summary by Vertical Slice

| Slice | Issues | Local Status | GitHub Status | Verification Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **Slice 01 — First Living Mesh** | `#15`, `#16`, `#17`, `#18` | Verified Locally | Open (pending PR merge) | `cargo test`, `@hayat2d/sdk`, `@hayat2d/renderer-babylon`, Playwright WebGL2 conformance (`docs/HANDOFF_S01.md`) |
| **Slice 02 — First Parameter** | `#19`, `#20`, `#21` | Verified Locally | Open (pending PR merge) | 3×3 deformable mesh, 1D keyform evaluation, preview vs persisted commit, GPU in-place buffer fix (`docs/HANDOFF_S02.md`) |
| **Slice 03 — First Agent Edit** | `#22`, `#23`, `#24` | Verified Locally | Open (pending PR merge) | `cargo test`, `@hayat2d/sdk`, `@hayat2d/renderer-babylon`, `@hayat2d/mcp` (incl. real stdio transport), live Playwright + MCP E2E & DCC Studio (`docs/HANDOFF_S03.md`) |
| **Slice 04 — First Puppet** | Epic `#3`, `#4`, `#6`, `#7`, `#8` (S04) | Verified Locally | Pending GitHub issue creation / PR merge | `cargo test` 14/14, `@hayat2d/sdk` 8/8, `@hayat2d/renderer-babylon` 4/4, `@hayat2d/mcp` 4/4, `localAutosave` 3/3, 6-part Living Coral Puppet hierarchy + `.hayat` v1 save/load + IndexedDB autosave recovery verified in Playwright (`docs/HANDOFF_S04.md`) |
| **Slice 05 — Art Import & Auto-Meshing** | Epic `#9`, `#3`, `#5`, `#7`, `#8` (S05) | Verified Locally | Pending GitHub issue creation / PR merge | `cargo test` 16/16, `@hayat2d/sdk` 9/9, `@hayat2d/renderer-babylon` 4/4, `@hayat2d/mcp` 5/5, `localAutosave` 3/3, binary PackBits RLE `8BPS` PSD import + explicit compatibility loss report + PNG layer import + Rust alpha-contour auto-mesher + undo verified in Playwright Dark & Light themes (`docs/HANDOFF_S05.md`) |
| **Slice 06 — 2D Parameters, Deformers & Vertex Sculpting** | Epic `#10`, `#3`, `#4`, `#5`, `#6`, `#7`, `#8` (S06) | Verified Locally | Pending GitHub issue creation / PR merge | `cargo test` 18/18, `@hayat2d/sdk` 10/10, `@hayat2d/renderer-babylon` 4/4, `@hayat2d/mcp` 6/6, `localAutosave` 3/3, bilinear 2D `Head Angle XY` pad (2.5D head/eyes parallax + hair warp), direct canvas vertex sculpting (keyform + CCW-validated rest mesh) & undo verified in Playwright Dark & Light themes (`docs/HANDOFF_S06.md`) |
| **Slice 07 — Deterministic Spring Physics & Keyframe Timeline** | Epic `#10`, `#12`, `#3`, `#4`, `#5`, `#7`, `#8` (S07) | Verified Locally | Pending GitHub issue creation / PR merge | `cargo test` 20/20, `@hayat2d/sdk` 11/11, `@hayat2d/renderer-babylon` 4/4, `@hayat2d/mcp` 7/7, `localAutosave` 3/3, pure-Rust semi-implicit Euler spring physics (`Hair Inertia Spring`), multi-track `Idle Look & Blink` timeline playback/scrubbing/keyframe authoring + undo, auto-sleeping rAF loop & Light/Dark Playwright verification (`docs/HANDOFF_S07.md`) |

---

## Master Plan & Epics (Keep Open Until Program Completion)

| Issue | Title | Local Status | GitHub Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `#2` | Master Implementation Plan | Active | Open | Top-level vertical-slice handoff tracker |
| `#3` | [Epic] Canonical Core Engine & Math Foundation | In Progress | Open | S01–S07 core math, multi-part scene graph, cycle rejection, 1D & 2D bilinear parameters, transform/rotation deformers, alpha-contour auto-mesher, inverse-matrix vertex sculpting, deterministic spring physics ODE substepping & keyframe timeline evaluation verified |
| `#4` | [Epic] Native Document Model & Persistence | In Progress | Open | S04–S07 native `.hayat` v1 format (`HAYAT2D_PROJECT`) with backward-compatible `parameters_2d`, `physics_rigs` & `animation_clips`, stable IDs, atomic undo snapshots, corrupt-file recovery, and IndexedDB autosave verified |
| `#5` | [Epic] AI-Native Agent Surface & Local MCP | In Progress | Open | S03–S07 local `@hayat2d/mcp` preserves exact 4-tool surface while adding `set_physics_rig_config`, `upsert_timeline_keyframe`, `delete_timeline_keyframe`, 2D params, sculpting, auto-mesh & hierarchy commands over authorized Studio bridge |
| `#6` | [Epic] WebGL2 / WebGPU Renderer & Viewport | In Progress | Open | Orthographic WebGL2 Babylon.js renderer with `canvasPixelToWorld`/`canvasOffsetToWorld` unprojection, highlighted active sculpt vertex handle, index-topology & UV refresh on auto-mesh, selected-part overlays, pan/zoom & auto-sleeping simulation loop |
| `#7` | [Epic] Studio Workspace & Living Coral UI | In Progress | Open | Docked DCC workspace with collapsible Animation Timeline Dock (playback, scrubbing, keyframe diamonds, live physics meter), Inspector Spring Physics tuning card, 2D Bilinear Rigging Pad, Sculpt Vertices (`S`), `.psd`/`.png` Import & Light/Dark themes |
| `#8` | [Epic] Undo/Redo & Collaborative Semantics | In Progress | Open | Bounded undo/redo (including physics rig tuning, timeline keyframe upsert/delete, 2D parameter defaults, sculpted keyforms/rest meshes, regenerated meshes & `Arc<TextureAsset>` replacements), idempotency cache & `RevisionConflict` verified in Rust |
| `#9` | [Epic] PSD / Art Import & Auto-Meshing | In Progress | Open | S05–S06 pure-Rust binary `8BPS` PSD v1 parser (Raw + PackBits RLE, explicit loss reports), PNG part import & alpha-contour auto-mesher with 1D + 2D mesh-binding UV remapping verified locally |
| `#10` | [Epic] Deformers, Physics & Rigging Graph | In Progress | Open | S06–S07 2D bilinear parameters, simultaneous transform/rotation + mesh deformers, direct canvas vertex sculpting, and deterministic Rust spring/pendulum physics (`Hair Inertia Spring`) verified locally |
| `#11` | [Epic] Testing, Conformance & Reliability | In Progress | Open | Automated Rust (20), SDK (11), Renderer (4), MCP (7), Studio Autosave (3), and Playwright WebGL2 E2E suites passing |
| `#12` | [Epic] Export, Runtime & Compatibility Adapters | In Progress | Open | S07 keyframe animation timeline (`Idle Look & Blink` clip, Linear & EaseInOut interpolation) verified locally; runtime export (GIF/MP4/WebM/PNG sequence & embeddable web player) planned next |
| `#13` | [Epic] Security, Local-First & Access Boundaries | In Progress | Open | Local-first IndexedDB persistence, bounded PSD/PNG decoding, ephemeral Bearer MCP tokens, zero shell/fs MCP tools |
| `#14` | [Epic] Documentation, Community & Release | In Progress | Open | Handoffs S01–S07 and Progress Tracker updated |

---

## Vertical Slice Task Ledger (`#15` – S07)

| Issue | Slice | Title | Depends On | Local Status | GitHub Status | Ready to Close After Merge? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `#15` | S01 | Bootstrap Hayat2D Rust/WASM and TypeScript monorepo workspace | — | Verified | Open | Yes |
| `#16` | S01 | Define canonical 2D geometry, coordinate, color and draw-list core (`hayat-core`) | `#15` | Verified | Open | Yes |
| `#17` | S01 | Expose thin WASM boundary and typed TypeScript SDK (`hayat-wasm`, `@hayat2d/sdk`) | `#16` | Verified | Open | Yes |
| `#18` | S01 | Build orthographic WebGL2 Babylon.js renderer and minimal Studio viewport | `#17` | Verified | Open | Yes |
| `#19` | S02 | Implement 1D parameter and keyform evaluation in Rust core | `#16` | Verified | Open | Yes |
| `#20` | S02 | Expose 1D parameter evaluation, preview and persistence across WASM and SDK | `#17`, `#19` | Verified | Open | Yes |
| `#21` | S02 | Add 1D parameter slider editing and live mesh deformation in Studio | `#18`, `#20` | Verified | Open | Yes |
| `#22` | S03 | Establish canonical shared command and undo semantics | `#21` | Verified | Open | Yes |
| `#23` | S03 | Implement minimal local MCP transport and tools | `#22` | Verified | Open | Yes |
| `#24` | S03 | Prove live MCP editing in Studio end-to-end | `#23` | Verified | Open | Yes |
| `S04-A` | S04 | Multi-part parent-child hierarchy, visibility/opacity inheritance, cycle rejection & 6-part Coral Puppet (`hayat-core`) | `#22` | Verified | Local (pending issue) | Yes (once opened & merged) |
| `S04-B` | S04 | Native versioned `.hayat` v1 save/load format with stable IDs & corrupt-file recovery (`hayat-core`, `hayat-wasm`, `@hayat2d/sdk`) | `S04-A` | Verified | Local (pending issue) | Yes (once opened & merged) |
| `S04-C` | S04 | Studio nested Parts tree, full Part Inspector (TRS/Parent/Z/Opacity/PNG replace), `.hayat` I/O & IndexedDB autosave recovery | `S04-B` | Verified | Local (pending issue) | Yes (once opened & merged) |
| `S05-A` | S05 | Pure-Rust alpha-contour auto-mesher with UV-preserving parameter delta remapping & atomic mesh undo (`hayat-core`) | `S04-A` | Verified | Local (pending issue) | Yes (once opened & merged) |
| `S05-B` | S05 | Pure-Rust binary Adobe PSD v1 (`8BPS`) parser (Raw + PackBits RLE) with explicit compatibility loss reports & PNG part import (`hayat-core`, `hayat-wasm`, `@hayat2d/sdk`, `@hayat2d/mcp`) | `S05-A` | Verified | Local (pending issue) | Yes (once opened & merged) |
| `S05-C` | S05 | Studio `.psd`/`.png` Import, built-in Sample PSD demo, `+ PNG` layer append, Inspector Auto-Mesh controls & dismissible PSD Loss Report | `S05-B` | Verified | Local (pending issue) | Yes (once opened & merged) |
| `S06-A` | S06 | Pure-Rust 2D bilinear parameter engine (`Parameter2D`), multi-part transform/rotation + mesh deformers, UV auto-mesh remapping & backward-compatible `.hayat` v1 persistence (`hayat-core`) | `S05-A` | Verified | Local (pending issue) | Yes (once opened & merged) |
| `S06-B` | S06 | Pure-Rust direct canvas vertex picking, transient sculpt preview & canonical inverse-matrix `SculptMeshVertices` (keyform + CCW-validated rest mesh) across WASM, SDK, Renderer & 4-tool MCP | `S06-A` | Verified | Local (pending issue) | Yes (once opened & merged) |
| `S06-C` | S06 | Studio interactive 2D Bilinear Rigging Pad (`Head Angle XY`), Sculpt Vertices (`S`) direct canvas drag tool with active vertex highlight & Light/Dark Playwright verification | `S06-B` | Verified | Local (pending issue) | Yes (once opened & merged) |
| `S07-A` | S07 | Pure-Rust deterministic spring/pendulum physics (`SpringPhysicsRig`, semi-implicit Euler substepping) & multi-track keyframe animation timeline (`AnimationClip`, Linear/EaseInOut) with backward-compatible `.hayat` v1 persistence (`hayat-core`) | `S06-A` | Verified | Local (pending issue) | Yes (once opened & merged) |
| `S07-B` | S07 | WASM bindings, typed SDK methods, Studio MCP bridge schema & exact 4-tool MCP support for `set_physics_rig_config`, `upsert_timeline_keyframe` & `delete_timeline_keyframe` | `S07-A` | Verified | Local (pending issue) | Yes (once opened & merged) |
| `S07-C` | S07 | Studio collapsible Animation Timeline Dock (Play/Pause/Stop, scrubbable ruler, keyframe authoring, live physics meter), Inspector Spring Physics card, auto-sleeping rAF loop & Light/Dark Playwright verification | `S07-B` | Verified | Local (pending issue) | Yes (once opened & merged) |

---

## Maintainer Checklist: Closing Issues on GitHub

After pushing the verified branch and merging its PR into `main`:
1. Close `#15`, `#16`, `#17`, `#18` (Slice 01).
2. Close `#19`, `#20`, `#21` (Slice 02).
3. Close `#22`, `#23`, `#24` (Slice 03).
4. Record or close Slice 04, Slice 05, Slice 06 & Slice 07 tracking issues if created on GitHub.
5. Keep `#2` and Epics `#3`–`#14` open until all remaining slices are completed.
