# Architecture

Status: foundational design; implementation pending. Changes to boundaries require a documented decision and review.

## Dependency direction

```mermaid
flowchart TD
    ST[Studio] --> CM[Command adapters]
    MC[MCP server] --> CM
    AI[Future internal agents] --> CM
    CM --> SDK[SDK / execution adapters]
    SDK --> WASM[WASM bindings]
    SDK --> NATIVE[Native host or CLI]
    WASM --> CORE[Rust core]
    NATIVE --> CORE
    FORM[Format adapters] --> CORE
    CORE --> DL[Draw-list contract]
    DL --> REN[Babylon renderer]
    ST --> REN
    CM --> STORE[Persistence and revision adapters]
    STORE --> LOCAL[IndexedDB / OPFS]
    STORE --> CLOUD[Convex and R2]
```

## Responsibility and intended workspace

| Boundary | Responsibility |
| --- | --- |
| crates/hayat-core | Scene model, stable IDs, geometry, interpolation, deformation, animation, physics, validation, renderer-neutral evaluation. No browser, network or backend dependencies. |
| crates/hayat-wasm | Thin wasm-bindgen facade, buffer ownership and typed array transfer. |
| crates/hayat-formats | Native versioned document codec and isolated compatibility adapters; no vendor format assumptions inside the core. |
| packages/sdk | TypeScript API, runtime lifecycle, public types and engine host abstraction. |
| packages/renderer-babylon | WebGL2-first draw-list consumer, textures, render passes and picking. |
| packages/commands | Command schema/transport, history integration and SDK dispatch; never a duplicate mathematical engine. |
| packages/mcp-server | Tool schemas, authentication adapter, scoped sessions and command dispatch; no raw database or shell access for users. |
| packages/storage | Persistence and sync adapters; no engine logic. |
| apps/studio | Next.js editor, viewport, inspector, keyboard interactions and UI state. |
| convex/ | Auth integration, project metadata, entitlements, revision log and reactive sync. |

Create modules only as a vertical slice needs them. Use Cargo and pnpm workspaces; Turborepo only when useful.

## Document, evaluation and editing

Separate serializable authoring data from transient runtime state (evaluated meshes, playback clocks, physics state and preview selection). Core validates edits before mutation; all clients use one canonical execution path. Stable IDs survive renames and round trips. Document revisions are monotonic; commands include a base revision and unique idempotency ID. Define explicit conflict and undo semantics, not last-write-wins for destructive edits.

An edit transaction is atomic from the caller's perspective. An invalid command leaves document state unchanged. Undo uses validated inverse commands or a bounded snapshot strategy; a new edit after undo has defined redo semantics. Parameter scrubbing and animation playback stay transient until the user intentionally commits edits.

## Local and cloud

Local mode requires no account. IndexedDB stores document metadata, OPFS may store large assets, with fallback and quota/error handling. Autosave must be recoverable and explicit exports protect against browser eviction. Use Web Workers when profiling or responsiveness requires it.

Cloud sync is optional. Convex holds project metadata, revision pointers, command batches, permissions and presence. Private R2 objects hold textures, PSD sources, snapshots and exported binaries. Use authorized short-lived upload/download URLs and verify size, integrity and ownership before finalization. No public bucket or client-side credentials. Reconcile failed uploads, orphan objects and deleted revisions. Do not stream every pointer movement or frame to the database.

## MCP and execution modes

Local MCP runs with explicit project access through a native/Node host or a deliberately authorized editor bridge. It cannot magically access a browser's private IndexedDB. Remote MCP uses authenticated, project-scoped HTTP access, revocable grants and audited calls. Test OAuth client interoperability; offer scoped CLI credentials where appropriate. Browser-live commands require an active sync session or cloud project. Offline agent execution requires a separate headless worker, not an assumed Vercel background process.

The same command implementation backs Studio, local/remote MCP and future built-in agents. Read, edit and destructive/export/share permissions are distinct; irreversible operations require explicit confirmation. Validate all untrusted inputs, including imported files and agent requests.

## Deployment

Vercel hosts the initial web app, Convex handles backend/realtime and R2 stores binaries. Commercial hosted operation must use appropriate provider plans; free tiers are not a business guarantee. No credentials or production resources are required for local core tests. Self-hosting documentation and alternative deployment options are required before claiming self-host readiness.

See [engine contract](ENGINE_CONTRACT.md), [testing](TESTING.md) and [security policy](../SECURITY.md).
