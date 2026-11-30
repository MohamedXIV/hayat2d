# Roadmap — vertical slices

Status: planned. No implementation is claimed by this document. Each slice must produce usable behavior across the relevant boundaries and verifiable tests. No dates promised.

| Slice | Deliverable | Acceptance gate |
| --- | --- | --- |
| 00 Foundation | Vision, architecture, engineering contracts and contribution policies | Review scope, license and boundaries; first work item actionable |
| 01 First living mesh | Rust core + WASM + SDK + Babylon viewport | Real textured mesh generated in Rust, native and browser tests, visible render |
| 02 First parameter | 1D interpolation, basic deformer, parameter UI | Numeric fixture at endpoints and midpoint, real render changes |
| 03 First agent edit | Shared command path, local MCP and editor bridge | Real MCP client edits parameter, editor sees update, invalid input rejected, undo |
| 04 First puppet | Scene graph, multiple parts, textures, native save/load | Stable IDs, round-trip and recovery tests, local autosave |
| 05 Rigging foundation | 2D parameters, keyforms, warp/rotation deformation and mesh editing | Numerical and visual fixtures, command history and conflict behavior |
| 06 Compatibility | PSD and INP1/INP2 adapters | Representative fixtures, malformed input handling, explicit loss reports |
| 07 Professional rigging | Auto mesh, brush/mirror tools, synthesis, blend shapes, masks and compositing | Each feature ships with numeric, visual and agent tool tests as applicable |
| 08 Motion and runtime | Timeline, curves, expressions, physics and procedural motion | Deterministic stepping, playback control, native/WASM parity |
| 09 Cloud foundation | Convex, auth, R2 and project sync | Ownership, quota, signed URL, conflict and offline recovery tests |
| 10 Remote Connect | User-facing MCP authentication and live sessions | Real client interoperability, revocation, scoped writes, audit, undo |
| 11 Ecosystem | Runtime packaging, other renderer adapters, self-host docs, optional internal agents | Documented examples, licensing, performance and actual deployment validation |

The initial work is deliberately smaller than a complete MVP. Slices 07–11 will be decomposed as their prerequisites become real. Local MCP is early to validate the shared operation model; remote MCP comes after security and cloud foundations.

## Slice 01 scope

Create only the Cargo core and WASM crates, necessary SDK/renderer packages and minimum Studio workspace. Define a single textured quad or small mesh fixture with stable indices and UVs, clear coordinate conventions and actual draw-list output. Compile native and WASM from the same source. Show it in a minimal Babylon orthographic viewport. Test numerical data and a browser pixel or screenshot assertion. Include commands and versions to reproduce builds. No account, database, payment, PSD parsing or full editor yet.

## Release rule

A checkbox, exported symbol or screenshot alone is not proof of working functionality. Require meaningful assertions, exact revision and documented limitations. Do not claim compatibility, self-host readiness or commercial release until evidence supports it.
