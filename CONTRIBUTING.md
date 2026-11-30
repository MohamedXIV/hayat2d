# Contributing to Hayat2D

Welcome! Hayat2D is at the foundation stage. The [roadmap](docs/ROADMAP.md) defines the order of work; the [architecture](docs/ARCHITECTURE.md) and [engine contract](docs/ENGINE_CONTRACT.md) explain boundaries.

Open an issue for significant changes before implementing them. Focus on one vertical slice, create a branch, and submit a PR with acceptance criteria, real verification and limitations. Keep unrelated fixes separate. Respect other contributors and critique technical work rather than people.

## Development

The executable workspace is not yet present. Setup and test commands will be documented alongside Slice 01; do not expect a working install today. Use the versions pinned by the eventual workspace rather than global assumptions.

## Quality

Rust owns the engine behavior. TypeScript adapters expose it without duplicating algorithms. Prefer cohesive modules, meaningful names, explicit units and data-driven settings. Document public contracts and test mathematical edge cases. New dependencies need license and maintenance review. Contributions may use AI assistance, but the contributor is responsible for accuracy, provenance and tests. See [AGENTS.md](AGENTS.md).

By submitting a contribution you represent that you have the right to contribute it under the repository's applicable license. Do not submit private assets, keys or proprietary implementation code.

For security issues, follow [SECURITY.md](SECURITY.md) rather than opening public vulnerability reports.
