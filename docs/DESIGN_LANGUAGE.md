# Hayat2D Design Language — Living Coral

**Version 0.1 · Foundational direction**

> Bring your art to life.

Hayat2D means life (حياة). Its visual identity should feel vibrant, creative, optimistic and alive: the diversity of a coral reef rather than a monochromatic technology dashboard. Coral is a source of colors, forms and movement, not an instruction to turn the whole application into an aquarium.

![Hayat2D coral identity — vector interpretation](assets/banner.svg)

The banner above is a lightweight vector interpretation of the approved colorful reef direction. The detailed illustrated concept shown during design review is a separate reference asset; do not treat this vector as a pixel-identical reproduction. The inspirational reef photograph is not a distributable project asset.

## 1. Principles

- **Life through diversity:** warm coral pinks, oranges and gold coexist with aqua, turquoise, blue and violet. No single-hue identity.
- **Organic meets mathematical:** flowing curves, branching silhouettes and soft shapes interact with precise mesh edges, control points, paths and graph geometry.
- **Expressive brand, focused tool:** the public website, onboarding, empty states and documentation may be colorful and illustrative; the Studio should be a calm, professional workspace.
- **Artwork first:** chrome must never compete with the user's illustration. Preserve the source image's color and alpha. Decorative colors never modify exported content.
- **Color communicates:** use accent families consistently for tool categories and meaningful feedback. Never rely on hue alone.
- **Accessible by default:** clarity, contrast, keyboard interaction and reduced motion are part of visual quality.

## 2. Initial palette

These are proposed foundation swatches, not measured samples from a photograph. See the machine-readable [palette](design/palette.json). Exact shades may evolve through accessibility and real UI testing.

| Name | Hex | Intended role |
| --- | --- | --- |
| Deep Ocean | `#0B1534` | Brand dark background, dark theme foundation |
| Reef Blue | `#183A70` | Secondary brand surface / illustration |
| Coral | `#FF6B78` | Primary expressive brand accent |
| Flamingo | `#F44BA3` | Creative emphasis, illustration |
| Sunset | `#FF9955` | Warm secondary accent |
| Sunlight | `#FFD166` | Highlights and keyframe accent candidate |
| Lagoon | `#38D9D2` | Active interaction / focus accent candidate |
| Turquoise | `#14B8A6` | Positive secondary accent, reef illustration |
| Orchid | `#9B72F2` | Deformer/rigging family candidate |
| Azure | `#4A9DFF` | Information and secondary controls candidate |
| Sea Foam | `#F2F7FC` | Light brand background / dark text foreground pairing |
| Ink | `#16213D` | Light-mode foreground |

Use restrained coral-to-sunset or lagoon-to-azure gradients in brand illustration, not as a universal button fill. The accent swatches are not automatic text colors or guaranteed accessible combinations.

## 3. Studio visual system

**The brand is a coral reef. The workspace is the instrument used to create one.**

| Region | Treatment |
| --- | --- |
| Landing, README, onboarding | Rich reef illustrations, warm/cool contrast and generous space |
| Toolbars and menus | Compact, consistent controls; restrained accents for active tools |
| Layer tree and inspector | Neutral surfaces, clear hierarchy, visible selection and nesting |
| Canvas | Neutral adjustable background; optional transparency checkerboard; no mandatory reef wallpaper |
| Mesh and rig overlays | High-visibility lines, handles and selectable contrast; independently adjustable opacity |
| Parameters and timeline | Numeric precision, readable tracks, keyframe shapes and semantic colors |
| Agent activity | Distinct actor labels, operation status, inspectable diffs and undo controls |

Support dark and light themes. Dark chrome may draw on deep ocean neutrals; light chrome uses sea-foam and ink. Use clear panel boundaries, docking/resizing as the editor matures, and keyboard shortcuts with visible focus. No card-heavy dashboard layout for the primary editing workspace. Do not hide disabled or selected states behind subtle color changes.

## 4. Semantic tokens

Map primitive palette values to purpose-specific tokens, rather than scattering hex values throughout components. The initial palette JSON is a reference, not a finished or accessibility-certified CSS theme. Define light/dark mappings at implementation time and verify actual foreground/background pairs.

Recommended families: background, surface, foreground, muted-foreground, border, primary, primary-foreground, focus-ring, selection, mesh-edge, vertex, deformer, keyframe, agent-activity, success, warning, destructive and information.

Brand coral is not automatically destructive red; error and delete states must have distinct semantic styling and text/icons. Agent authorship must be labeled, not merely purple. Overlay colors are separate from UI theme colors so a mesh remains visible on any artwork. Selection uses outline, shape or icon in addition to color.

Use HeroUI v3 (`@heroui/react`, `@heroui/styles`) and Tailwind CSS v4 through Living Coral semantic CSS variables, overriding default radii where needed to preserve precise Studio geometry. Keep visual tokens out of the engine's document model and draw-list mathematics. Do not add a styling framework just for decorative effects.

## 5. Typography, geometry and motion

- Prefer a friendly contemporary sans-serif wordmark; use a highly readable UI sans and tabular figures for measurements. A final typeface is not yet selected. Use properly licensed fonts and a suitable Arabic fallback for future RTL.
- Use organic coral forms in brand illustration, with rounded branches, dotted paths, mesh triangles and nodes as recurring motifs. Product controls remain precise and restrained; use coherent spacing, modest radii and clear alignment.
- Motion should express cause and effect: a tool selection, an applied operation, a changing parameter or an unfolding panel. No continuous ambient motion in the editing workspace by default. Respect reduced-motion preferences and keep animation off the critical editing path.

## 6. Accessibility and interaction contract

Target WCAG 2.2 AA for web UI: normal text contrast at least 4.5:1, large text at least 3:1, and applicable non-text controls/focus indicators at least 3:1. Validate actual theme pairings, including hover, focus, selection, disabled states and overlays; no blanket claim of compliance before testing.

Provide keyboard navigation, labeled controls and numeric alternatives where appropriate for canvas editing. Use shapes, labels and state indicators in addition to hue, and allow overlay contrast customization. Keep errors actionable and visible. Never use flashy motion or color to pressure users toward paid plans.

## 7. Review gate

Before accepting visual/UI changes:

1. Check consistency with the living-coral identity and the distinction between brand and editor.
2. Use semantic tokens instead of arbitrary component colors; test actual contrast.
3. Verify readable controls, artwork fidelity, keyboard focus and reduced-motion behavior.
4. Include screenshots or rendered evidence for implemented interfaces, including relevant light/dark states.
5. Record changes to the design language and palette in the same PR when needed.

This is a living design constitution, not a claim that a design system or Studio has already been implemented. New features should extend it coherently rather than replacing the identity.
