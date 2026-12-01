# Hayat2D Progress Tracker

> **Last updated:** 2026-11-30  
> **Source of truth:** [Master Implementation Plan #2](https://github.com/MohamedXIV/hayat2d/issues/2) and open GitHub issues (`#2` – `#24`).  
> **Status policy:** Because local implementation cannot merge PRs or close remote GitHub issues directly, this tracker strictly separates **Local Status (Verified)** from **GitHub Status (Remote)**. Never close a GitHub issue until its PR is pushed, reviewed, and merged on `main`.

---

## Summary by Vertical Slice

| Slice | Issues | Local Status | GitHub Status | Verification Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **Slice 01 — First Living Mesh** | `#15`, `#16`, `#17`, `#18` | Verified Locally | Open (pending PR merge) | `cargo test`, `@hayat2d/sdk`, `@hayat2d/renderer-babylon`, Playwright WebGL2 conformance (`docs/HANDOFF_S01.md`) |
| **Slice 02 — First Parameter** | `#19`, `#20`, `#21` | Verified Locally | Open (pending PR merge) | 3×3 deformable mesh, 1D keyform evaluation, preview vs persisted commit, GPU in-place buffer fix (`docs/HANDOFF_S02.md`) |
| **Slice 03 — First Agent Edit** | `#22`, `#23`, `#24` | Verified Locally | Open (pending PR merge) | `cargo test` 12/12, `@hayat2d/sdk` 7/7, `@hayat2d/renderer-babylon` 4/4, `@hayat2d/mcp` 3/3 (incl. real stdio transport), live Playwright + real MCP client E2E & DCC Studio redesign (`docs/HANDOFF_S03.md`) |

---

## Master Plan & Epics (Keep Open Until Program Completion)

| Issue | Title | Local Status | GitHub Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `#2` | Master Implementation Plan | Active | Open | Top-level vertical-slice handoff tracker |
| `#3` | [Epic] Canonical Core Engine & Math Foundation | In Progress | Open | S01/S02/S03 `#22` core math, 1D params, canonical commands & undo verified |
| `#4` | [Epic] Native Document Model & Persistence | In Progress | Open | S01/S02/S03 `#22` bounded command history & revisioning verified |
| `#5` | [Epic] AI-Native Agent Surface & Local MCP | In Progress | Open | S03 `#23` & `#24` local `@hayat2d/mcp` & authorized Studio bridge verified |
| `#6` | [Epic] WebGL2 / WebGPU Renderer & Viewport | In Progress | Open | Orthographic WebGL2 Babylon.js renderer with in-place buffers & pan/zoom |
| `#7` | [Epic] Studio Workspace & Living Coral UI | In Progress | Open | Industry-standard docked DCC layout (Live2D/Inochi2D ergonomics + HeroUI v3) |
| `#8` | [Epic] Undo/Redo & Collaborative Semantics | In Progress | Open | Bounded undo/redo, idempotency cache & `RevisionConflict` verified in Rust |
| `#9` | [Epic] PSD / Art Import & Auto-Meshing | Planned | Open | Next major slice candidate |
| `#10` | [Epic] Deformers, Physics & Rigging Graph | Planned | Open | Future slice |
| `#11` | [Epic] Testing, Conformance & Reliability | In Progress | Open | Automated Rust, SDK, Renderer, MCP, and Playwright E2E suites passing |
| `#12` | [Epic] Export, Runtime & Compatibility Adapters | Planned | Open | Future slice |
| `#13` | [Epic] Security, Local-First & Access Boundaries | In Progress | Open | Ephemeral Bearer session tokens, instant revoke, zero shell/fs MCP tools |
| `#14` | [Epic] Documentation, Community & Release | In Progress | Open | Handoffs S01–S03 and Progress Tracker updated |

---

## Vertical Slice Task Ledger (`#15` – `#24`)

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

---

## Maintainer Checklist: Closing Issues on GitHub

After pushing the verified branch and merging its PR into `main`:
1. Close `#15`, `#16`, `#17`, `#18` (Slice 01).
2. Close `#19`, `#20`, `#21` (Slice 02).
3. Close `#22`, `#23`, `#24` (Slice 03).
4. Keep `#2` and Epics `#3`–`#14` open until all remaining slices are completed.
