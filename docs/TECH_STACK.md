# Technology stack

These are selected directions, not installed dependencies. Pin exact compatible versions in lockfiles when implementing the first slice.

| Area | Direction |
| --- | --- |
| Core | Stable Rust, Cargo workspace; glam and serde are initial candidates |
| WASM | wasm-bindgen, wasm32-unknown-unknown; reproducible build script |
| Frontend | Next.js, React, TypeScript, Tailwind CSS v4, HeroUI v3 (`@heroui/react`, `@heroui/styles`) |
| Visual system | Living Coral design language, semantic CSS tokens mapped onto HeroUI v3 variables, light and dark themes; see [design constitution](DESIGN_LANGUAGE.md) |
| Renderer | Babylon.js orthographic, WebGL2 first, independent SDK contract |
| State | Zustand for UI state; canonical engine state stays behind the SDK |
| Persistence | Dexie / IndexedDB, OPFS where supported |
| Backend | Convex, reactive project metadata and command/revision synchronization |
| Auth | Better Auth with Convex, provisional pending OAuth/MCP integration test |
| Object storage | Cloudflare R2, private buckets |
| Deployment | Vercel for the web app |
| External agents | MCP TypeScript SDK; evaluate @convex-dev/mcp for remote OAuth |
| Validation | Rust core validation; Zod at TypeScript boundaries |
| Localization | next-intl; English baseline, architecture ready for RTL |
| Workspaces | pnpm, Cargo, Turborepo when warranted |
| Tests | cargo test, proptest, Vitest, Playwright |
| Later options | Tauri, Mastra / Vercel AI SDK / Convex Agent; none required in MVP |

Rust core must compile without Node, WebGL, Convex, or platform-specific cloud SDKs. Avoid redundant state and wrappers. Document supported browser/toolchain versions after actual tests. WebGPU, alternate renderers, worker execution and internal AI must be introduced only when requirements and evidence justify them.

## Decisions to validate

- Real Babylon draw-list rendering including clipping, blend modes and composites.
- WASM ownership, error and buffer lifetimes across Node and browser.
- Local persistence fallback and storage limits.
- Better Auth and remote MCP OAuth interoperability.
- R2 upload/finalize/sync integrity and cost limits.
- Self-hosting procedure and dependency licensing, including Convex backend terms.
