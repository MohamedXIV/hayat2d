# Instructions for coding agents

Read README.md, docs/VISION.md, docs/ARCHITECTURE.md, docs/ENGINE_CONTRACT.md, docs/ROADMAP.md and docs/TESTING.md before writing code. Work on one vertical slice at a time.

For any UI, branding, visualization or interaction work, read [docs/DESIGN_LANGUAGE.md](docs/DESIGN_LANGUAGE.md) and its [initial palette](docs/design/palette.json). Preserve the distinction between expressive brand artwork and a precise, calm editing workspace.

## Non-negotiables

- Pure Rust engine from the first implementation commit; no production D dependency. Inochi2D and Inox2D are references, not mandatory architecture.
- Do not import or reuse any inochi-agent-tools code or tests.
- Native data model independent of INP. Compatibility adapters must report losses.
- Core is headless and renderer/backend independent. No duplicated deformation or animation logic in TypeScript.
- Human UI and MCP share validated commands; no direct agent database mutations or unrestricted shell tools.
- Local creation works without account, AI or cloud. Convex and R2 are optional.
- Never substitute mock rendering, fake engine APIs or simulated results for real integration evidence.
- Use semantic design tokens and accessible interaction states; do not invent an unrelated theme, use color alone to communicate state, or introduce decorative gradients into every editor panel.
- Prefer data-driven, cohesive modules. Avoid magic constants, monoliths, trivial file fragmentation and speculative infrastructure.
- Do not introduce new dependencies, architectural rewrites or paid services without justification. Pin versions and commit lockfiles.
- Never expose credentials, upload private artwork, grant broad access or deploy without explicit authorization. Never push to main, merge or delete resources without maintainer approval.

## Autonomous project management

Use [Master Implementation Plan #2](https://github.com/MohamedXIV/hayat2d/issues/2), the [workflow](docs/WORKFLOW.md) and the roadmap as your durable handoff. GitHub Issues are the work queue; a GitHub Project board is optional. Start with the earliest dependency-ready task and continue independently within the agreed scope. Do not wait for a fresh prompt for each implementation task. Inspect actual repository/issue/PR state before selecting work. Keep work on focused branches and open linked draft PRs. Never merge or mark an issue complete based only on a local run: verify acceptance criteria and the accepted merge. If a dependency is in the same unmerged slice branch, continue locally and keep its issue open. Escalate genuine blockers, significant architecture changes, paid resources, deployment, permission changes or destructive actions. Follow the workflow when issue write access is unavailable.

## Working loop

1. Read issue and current code; confirm baseline and acceptance criteria.
2. Make the smallest coherent change with real fixtures and tests.
3. Run the relevant native/WASM/TypeScript/browser tests; record exact commands and outputs.
4. Update docs and feature status only for verified behavior.
5. Open a focused PR with changes, evidence, limitations and architectural decisions.

Do not claim tests ran unless they actually ran. Report failures and pre-existing issues separately. No broad refactors unrelated to the slice. Avoid generating empty packages just to match a future directory tree.
