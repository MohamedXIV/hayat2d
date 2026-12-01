# Slice 03 Handoff — First Agent Edit (`#22`, `#23`, `#24`) & DCC Studio Redesign

## Scope Completed Locally

1. **`#22` Canonical shared command and undo semantics (`crates/hayat-core`, `crates/hayat-wasm`, `packages/sdk`)**:
   - Added versioned `CommandEnvelope` (`version: 1`, `command_id`, `project_id`, `base_revision`, `actor: Human | McpAgent`, typed `CommandPayload`).
   - Implemented atomic `CoreDocument::apply_command` with strict validation, idempotency deduplication (`deduplicated: true` without re-applying), optimistic concurrency (`RevisionConflict` reporting expected vs actual revision), and a bounded Undo/Redo stack (`max_undo_depth = 100`) with redo truncation on new edits after undo.
   - Exposed `project_id`, `scene_nodes_json`, `history_json`, and `apply_command_json` across `hayat-wasm` and `@hayat2d/sdk`.
   - Rebuilt `hayat_wasm_bg.wasm` (`428332` bytes, SHA-256 `7ddfb3a0fc0c90eb9e9ed09bcab55e9b5759b204326b853ad7d937b5824d51ba`).

2. **`#23` Minimal local MCP transport and tools (`packages/mcp`)**:
   - Built `@hayat2d/mcp` on the official `@modelcontextprotocol/sdk` (`McpServer`, `StdioServerTransport`) with Zod schema validation.
   - Exposed strictly 4 scoped tools (`inspect_scene`, `apply_parameter_command`, `undo_command`, `redo_command`) routed exclusively through Hayat2D's canonical command contract. Zero shell or arbitrary filesystem tools exist.

3. **`#24` Live MCP editing in Studio end-to-end & DCC Studio Redesign (`apps/studio`, `packages/renderer-babylon`)**:
   - Added an in-memory ephemeral Bearer-token local Studio bridge (`/api/mcp-bridge/session`, `/events` SSE, `/state`, `/inspect`, `/command`) with server-assigned `mcp_agent` actor attribution and instant revocation on Disconnect.
   - Added orthographic viewport pan/zoom/reset controls to `BabylonDrawListRenderer`.
   - Redesigned `apps/studio` into a full-viewport docked 2D rigging DCC shell (Live2D Cubism / Inochi Creator ergonomics + Living Coral Light/Dark tokens + HeroUI v3): 40px top command bar, 44px tool rail, Parts Hierarchy tree, Live2D-style Parameters dock with clickable Keyform Diamonds, unobstructed WebGL2 viewport, tabbed Inspector + Activity/Undo & MCP Bridge right dock, and 24px status bar.

## Verification Evidence

- `cargo test --workspace`: **12 passed, 0 failed** (including idempotency, `RevisionConflict`, atomic rejection, undo/redo, and bounded undo stack eviction).
- `npm --prefix packages/sdk test`: **7 passed, 0 failed** (WASM/SDK parity for `#16`–`#22`).
- `npm --prefix packages/renderer-babylon test`: **4 passed, 0 failed**.
- `npm --prefix packages/mcp test`: **3 passed, 0 failed** (real `@modelcontextprotocol/sdk` `Client` over `InMemoryTransport` and `StdioClientTransport` subprocess, verifying scoped tool list, shared command mutation, deduplication, `validation_error`, `revision_conflict`, undo, and `401 UNAUTHORIZED` rejection).
- **Live Browser + Real MCP Client E2E (`#24`)** in headless Chromium (`playwright-cli`, `Errors: 0, Warnings: 0`):
  - Started ephemeral MCP session in Studio -> invoked real `@modelcontextprotocol/sdk` stdio client (`packages/mcp/src/studio-e2e-client.ts`) `inspect_scene` and `apply_parameter_command(Bend=0.75)` -> observed real WASM mesh deformation (`v15.x = 1.3375`, `Rev 2`) and explicit `MCP Agent` attribution in History panel.
  - Sent invalid value (`9.9`) -> rejected atomically (`validation_error`, `Rev` remained `2`) with inline Studio alert.
  - Clicked **Undo** in Studio -> reverted `MCP Agent` edit back to `0.00` (`v15.x = 1.00`, `Rev 3`, `redoCount = 1`).
  - Clicked **Disconnect** in Studio -> subsequent MCP client call rejected with `401 UNAUTHORIZED`.
  - Visually verified Dark & Light DCC themes at `1440×900`.

## Local MCP Usage & Known Limits

1. Start Hayat2D Studio (`npm run dev`), open the **Activity & MCP** tab, and click **Start MCP Session**.
2. Copy the CLI environment command (contains `HAYAT_STUDIO_BRIDGE_URL`, `HAYAT_MCP_SESSION_ID`, and the ephemeral `HAYAT_MCP_TOKEN`) and connect any local stdio MCP client to `npm --prefix packages/mcp start`.
3. Click **Disconnect** at any time to immediately revoke the token.

**Limits (intentional for Slice 03):**
- Local-only single-process in-memory bridge; sessions reset when the Studio server restarts or the tab closes.
- No remote OAuth, cloud sync, or multi-user conflict resolution yet (planned for later slices).
