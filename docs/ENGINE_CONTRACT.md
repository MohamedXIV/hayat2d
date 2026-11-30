# Engine contract

Provisional specification; define exact signatures, ABI/schema versions and fixtures in the first executable slice. Do not claim conformance until tested.

## Canonical model

A versioned Hayat document contains stable node, mesh, texture, parameter and resource IDs; a scene hierarchy; authored rest geometry, transforms and bindings; and later deformers, motions and physics definitions. Runtime state and editor metadata are separate. Cycles, dangling references, invalid indices and non-finite values are rejected. IDs cannot silently change during import or save.

Specify coordinate axes, origin, units, winding, UV orientation, color space and matrix order with fixtures before renderer implementation. Use consistent numeric types and documented error tolerances. No assumption of bitwise equality across architectures.

## Host boundary

A core instance owns project state and exposes validated commands, immutable snapshots and evaluated draw lists. Explicit create/dispose semantics. No public raw pointers as long-lived references. WASM typed array views may become invalid after memory growth; document whether each buffer is borrowed or copied, and for how long. Avoid transferring vertex data through JSON each frame.

Conceptual operations: create/open document, inspect scene, apply atomic command batch, evaluate parameters, advance fixed-step simulation, obtain draw list, serialize, dispose. Native and WASM share the core, not duplicate algorithms.

## Commands

Each persisted command carries a version, unique ID, project ID, base revision and typed payload; authorization and actor identity are server-derived when connected. Validate finite numeric inputs, IDs, sizes, limits and revision preconditions. Return structured success or error, updated revision and changed entities. Retrying a successful command must not apply it twice. Preview operations do not silently persist changes.

First slice commands may be limited to creating a mesh and setting a parameter. Local and remote adapters must preserve identical semantics.

## Draw list

Renderer-independent ordered draw instructions reference stable resources and include geometry positions, UVs, indices, transform or evaluated coordinate convention, tint, opacity, blend and clipping state. Future composite passes have explicit boundaries, targets and resource lifetimes. Never silently ignore unsupported mask/blend semantics; expose capabilities and diagnostics. Babylon adapter consumes real output without reimplementing deformation.

## Serialization & compatibility

Native format schema and container encoding must be versioned, deterministic where applicable, and designed for migration. Separate editable project data from lean runtime exports. INP1/INP2 import/export map through explicit adapters with a structured report for unsupported or lossy fields; never drop information silently. PSD import handles layered artwork, not arbitrary rig reconstruction. Untrusted binary parsing has checked lengths, bounded allocation and recoverable errors.

## Conformance

Native and WASM must evaluate the same fixture with equivalent geometry and parameter values within defined tolerance. Use analytic expected results as primary correctness evidence and known-correct D reference results only when available. See [testing](TESTING.md).
