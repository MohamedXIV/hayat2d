# Feature matrix

All rows are planned at foundation stage. References describe concepts to investigate, not existing Hayat2D capability or guarantees of compatibility.

| Capability | Primary layer | Target slice | Evidence |
| --- | --- | --- | --- |
| Scene graph, textured mesh and draw lists | Core / renderer | 01–04 | Native/WASM numeric fixtures and rendered output |
| Parameter 1D / 2D and keyform interpolation | Core | 02 / 05 | Endpoint, midpoint, corners, clamping and sparse cases |
| Warp and rotation deformers | Core | 02 / 05 | Nested transforms and analytic vertex tests |
| Layer tree, inspector and viewport | Studio | 04–05 | Browser edit and selection workflows |
| Shared commands and undo/redo | Core / adapters | 03–05 | Atomic errors, replay, undo, revision conflicts |
| Local MCP | Connect | 03 | Actual client tool call and visible update |
| Native project serialization | Core / formats | 04 | Stable IDs and semantic round trip |
| PNG and PSD layer import, re-import | Formats / Studio | 06–07 | Alpha, ordering, stable bindings and loss diagnostics |
| INP1 / INP2 compatibility | Formats | 06 | Versioned fixtures, round trips where representable |
| Delaunay auto-mesh and manual editing | Geometry / Studio | 07 | Valid topology, alpha boundary cases |
| Brush, symmetry and four-corner synthesis | Core / Studio | 07 | Deterministic geometry and interactive edit tests |
| Additive blend shapes and weight rules | Core | 07 | Combination and limits |
| Masks, inverted masks, multiply/screen color | Core draw list / renderer | 07 | Pixel fixtures, nesting, ordering |
| Offscreen composites | Renderer | 07 | Render-pass fixtures |
| Onion skin, solo, guides, snapshots, random pose | Studio | 07–08 | Non-destructive preview behavior |
| Multi-pendulum physics and baking | Core / Studio | 08 | Fixed-step simulation and baked track comparisons |
| Motion timeline, curve editor and expressions | Core / Studio / SDK | 08 | Keyframes, seek, pause, fade and loop |
| Eye blink, breath, look-at, hit areas and lip-sync | SDK / Core as appropriate | 08 | Procedural tests and real samples |
| ArtPath, form animation and rotation estimation | Research | Later | Feasibility before commitment |
| Image/video export and runtime packaging | Studio / SDK | Later | Real output, size and compatibility checks |
| Accounts, cloud assets, revisions, sync | Cloud | 09 | Tenant separation and offline recovery |
| Remote MCP and live agent editing | Connect / Cloud | 10 | OAuth, permission enforcement and real clients |
| Internal AI agents | Optional future layer | 11+ | Evaluation, consent, cost and privacy controls |

See [references](REFERENCES.md) for the distinction between open-source technical references and proprietary feature documentation. Assign new capabilities to their natural layer, not automatically to Rust.
