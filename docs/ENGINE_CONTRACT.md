# Engine contract

Foundational specification. Coordinate and rendering conventions v0.1 are approved design decisions; exact signatures, ABI/schema versions and executable fixtures are defined in the first executable slice. Do not claim conformance until tested.

## Canonical model

A versioned Hayat document contains stable node, mesh, texture, parameter and resource IDs; a scene hierarchy; authored rest geometry, transforms and bindings; and later deformers, motions and physics definitions. Runtime state and editor metadata are separate. Cycles, dangling references, invalid indices and non-finite values are rejected. IDs cannot silently change during import or save.

## Canonical coordinate and rendering conventions (v0.1)

These are normative design decisions from Slice 01 onward. Implementation conformance is not yet verified. The renderer, host and format adapters must convert at their boundaries, not redefine the core conventions. Any incompatible change requires an explicit contract revision and migration review.

### Geometry and transforms

| Property | Convention |
| --- | --- |
| Core space | Cartesian 2D; +X right, +Y up |
| 3D embedding | Right-handed XY plane, +Z toward the viewer in the reference front view; renderer camera explicitly configured to preserve this view |
| Origin | Stable project origin independent of camera, viewport and imported image bounds; node origins are local |
| Units | One project unit per source pixel by default at import scale 1; no implicit DPI or viewport scaling |
| Winding | Counterclockwise (CCW), viewed from +Z, for nondegenerate authored rest triangles |
| Rotation | Positive counterclockwise; radians in core and SDK, degrees for UI display/input |
| Numeric representation | f32 geometry and transform values initially; explicit finite-value validation and documented comparison tolerances |
| Vector/matrix convention | Column vectors; column-major flat matrix storage at serialization/transport boundaries |
| Local transform | L = T × R × S; rightmost operation acts first; if an explicit pivot p is introduced, L = T(t) × T(p) × R × S × T(-p) |
| Hierarchy | W_child = W_parent × L_child; roots use their local transform |
| Time | Seconds; simulation fixed-step with a configurable, validated positive step; playback time is separate from editor state |
| Parameters | Per-parameter authored ranges/defaults; no globally assumed [-1,1] range |

Image/PSD/DOM coordinates are Y-down. At import, map image pixel-edge coordinates (x,y) to project units using an explicit anchor (ax,ay) in the image: X = (x-ax) × scale, Y = (ay-y) × scale. Record the anchor, layer offsets and positive import scale; preserve relative alignment. Pixel centers are at half-integer positions. Viewport pointer coordinates, device pixel ratio, zoom and pan belong to the viewport adapter; use the inverse of its actual view/projection transform for picking. Do not store screen coordinates in the core.

Signed triangle area in canonical XY determines rest winding. Reject invalid indices and zero-area authored rest triangles using an explicitly documented tolerance appropriate to fixture scale; normalize imported winding when converting a reflected coordinate system. Mirrored or deformed runtime triangles may legitimately reverse winding or collapse. Do not silently reorder runtime indices, reject otherwise valid deformations, or hide flipped faces through culling.

### Texture coordinates and draw order

- Canonical UV (0,0) is the top-left texture edge; U increases right, V increases down. (1,1) is bottom-right. Pixel centers are ((i+0.5)/width, (j+0.5)/height).
- Ordinary image meshes use normalized UVs in [0,1]. Future out-of-range coordinates require explicitly defined sampler/address behavior; no implicit wrapping for ordinary artwork. Use clamp-to-edge initially.
- The renderer adapter owns UV/upload orientation conversion. Verify the actual texture upload path; do not flip both UVs and texture rows. Camera/projection must not mirror the image.
- Draw list order is authoritative, back to front, with deterministic ordering. Use an explicit pass/order mechanism, not Z-buffer sorting of translucent artwork. For initial 2D passes disable depth testing/writing and back-face culling unless an explicitly documented alternative preserves all contract semantics.
- Babylon.js is an adapter, not the source of truth: explicitly configure right-handed scene/view, orthographic projection, unlit materials/shaders, draw order, blending and texture orientation. Disable lighting, tone mapping and unintended postprocessing/color grading for artwork. Implementation-specific settings must be validated against the fixtures, not inferred from defaults.

### Color and alpha pipeline

Source preservation and runtime compositing are distinct. Do not change the artist's stored source pixels merely to satisfy GPU upload requirements.

| Stage | Representation |
| --- | --- |
| Source PNG / decoded artwork | Straight (unassociated) alpha; honor supported embedded RGB color profiles; assume sRGB for untagged RGB artwork under the initial documented import policy |
| Color conversion | Convert source RGB to linear sRGB; alpha is linear coverage and must not receive the RGB transfer function |
| Sampling / runtime texture | Linear RGB premultiplied by alpha before interpolation/filtering; a GPU texture encoding may differ if decoding and filtering demonstrably preserve these semantics |
| Tint / opacity / normal source-over | Linear sRGB working space; premultiplied RGBA at the compositing boundary |
| Offscreen targets / masks | Linear premultiplied RGBA for color buffers; scalar masks are linear coverage, not sRGB color |
| Display / export | Encode RGB to sRGB exactly once at the presentation boundary. PNG export uses straight alpha; unpremultiply in linear space before encoding. Define zero-alpha output RGB (zero for generated composited exports); preserve original source assets separately |

For normalized straight linear RGB C and coverage a, premultiplied color P = C × a. For normal source-over with source (Ps, as) and destination (Pd, ad):

- Pout = Ps + Pd × (1 − as)
- aout = as + ad × (1 − as)

Apply opacity or coverage to both premultiplied RGB and alpha. Apply RGB tint in linear space; specify tint alpha separately as coverage. Do not apply the sRGB transfer function to alpha. Use sufficient intermediate precision to meet documented visual tolerances. Avoid double premultiplication, double unpremultiplication, double gamma conversion and gamma-encoded framebuffer blending.

The renderer must document actual upload, shader, blend, render-target and presentation representations. Browser canvas alpha compositing may require a distinct presentation conversion to satisfy the canvas alpha mode; validate against both opaque and transparent backgrounds. Do not assume an sRGB texture flag or a Babylon blend-mode constant alone establishes this pipeline. Exact texture formats, shader implementation and framebuffer strategy are implementation choices subject to conformance.

For future Multiply, Screen, inverted masks and composite passes, specify the actual blend equations, working space, coverage and offscreen boundaries before implementation. Imported rigs/artwork may rely on different blend-space conventions; report incompatibilities explicitly and add compatibility modes only when supported by evidence. Do not promise PSD/INP or Cubism appearance parity.

### Required initial conformance fixtures

Use original synthetic artwork, not unlicensed third-party images. The numerical and pixel expectations below are independent of Babylon.js. Fixture files and runnable tests belong to the actual implementation PR.

| Fixture | Expected behavior | Initial owner |
| --- | --- | --- |
| Asymmetric four-color quad | Positions BL=(-1,-1), BR=(1,-1), TR=(1,1), TL=(-1,1); UVs BL=(0,1), BR=(1,1), TR=(1,0), TL=(0,0); indices [0,1,2,0,2,3]. Visible top-left coral, top-right yellow, bottom-left aqua, bottom-right violet. Exact indices/UVs and positive signed rest areas; sample interior quadrant pixels away from edges. | #16, #17, #18 |
| Positive rotation | +pi/2 maps (1,0) to (0,1) within tolerance; T=(10,20), R=+pi/2, S=(2,3) maps (1,0) to (10,22). | #16 |
| Parent-child order | Parent T=(10,20), R=+pi/2, S=(2,3); child T=(1,0), identity rotation/scale. Child origin maps to (10,22). If hierarchy is not yet implemented, test matrix composition independently now and add integration coverage with the first puppet. | #16 |
| Mirrored quad | Scale X by -1: signed winding reverses but both triangles remain visible, with expected horizontally mirrored colors. No runtime index rewriting. | #16, #18 |
| Normal alpha source-over | Half-alpha red over opaque blue gives linear RGB (0.5,0,0.5), alpha 1; expected encoded sRGB approximately (188,0,188). Over transparent destination yields linear premultiplied (0.5,0,0), alpha 0.5; straight PNG export approximately (255,0,0,128). | #18 |
| Linear color blending | Half-alpha white over opaque black gives linear RGB (0.5,0.5,0.5), encoded sRGB approximately (188,188,188), not (128,128,128). | #18 |
| Transparent-edge filtering | Interpolate equally between opaque red and transparent blue in linear premultiplied space; resulting straight color remains red with half coverage, not purple. Render against light and dark backgrounds and test no unwanted color fringe. | #18 |
| Native/WASM parity | Same mesh fixture and supported transforms produce equal IDs/indices and numerically equivalent positions/UVs within documented tolerances. No JS duplicate evaluator. | #16, #17 |

For initial small analytical geometry fixtures, use a documented absolute tolerance of 1e-5 project units for computed values; exact equality for IDs/indices. For ideal flat 8-bit browser pixel fixtures, begin with ±2 code values per channel (account for source quantization, sampling and capture path). Compare interior samples, specify framebuffer/capture color space and verify actual alpha with readback where supported; screenshots of opaque backgrounds cannot prove transparent output. Any tolerance adjustment must be justified by measured precision, not used to hide incorrect orientation or blending.

Slice 01 must prove the actual core/WASM/browser path and normal compositing conventions. Do not implement the entire future hierarchy, masking, animation, physics, color-profile importer or advanced blend-mode system just to satisfy these contracts. Where a later feature is not yet present, test the relevant primitive now and track the integration fixture in its owning slice. Record unsupported cases honestly.

No assumption of bitwise equality across architectures.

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
