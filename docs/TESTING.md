# Testing and engineering evidence

## Test layers

| Layer | Required evidence |
| --- | --- |
| Rust | cargo test with unit and integration fixtures, property tests for geometry and parsers where useful |
| Native/WASM | Same authored document and commands; compare numeric outputs with explicit tolerances |
| Formats | Semantic round trips, version migrations, malformed/truncated/oversized inputs |
| SDK | Lifecycle, typed arrays, errors, buffer ownership and disposal |
| Renderer | Browser actual WebGL2 rendering, representative pixel/screenshot comparisons |
| Studio | Playwright interaction tests, save/reload, undo, keyboard workflows |
| MCP | Real client/server transport, validated tools, scoped access, session revocation |
| Cloud | Cross-tenant isolation, storage quota, object ownership, sync conflicts and failure recovery |

For geometric and interpolation tests, use analytic expected outputs and edge cases before using reference comparisons. Compare to the maintained D fork only for supported, known-correct behavior; pre-existing reference bugs must not become requirements. Record fixture provenance and pinned revision. Do not reuse inochi-agent-tools code or tests.

## Reproducibility

Record toolchain versions, dependency lockfiles, commands, test counts, artifact hashes when relevant, and exact source revision. No generated artifact is assumed valid merely because it exists. CI should be introduced once executable tests exist, with bounded jobs and no surprise usage or deployments.

## Performance

Measure native and WASM release builds with representative models. Track frame time, allocations, binary size and transfer overhead. Distinguish CPU software WebGL from real GPU testing. Profile before optimizing. Do not promise identical floating-point bits or a particular FPS without evidence.

## Done means

The intended behavior is implemented, tested through real paths, documented, and failure modes are explicit. Unrun tests are marked unrun. No mocks or stub responses as proof of engine, render, persistence, MCP or deployment success. Test doubles are acceptable for isolated unit tests only, clearly labeled.
