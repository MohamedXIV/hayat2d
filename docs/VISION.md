# Product vision

Hayat2D is an independent open-source 2D rigging and animation platform: a creative workspace, a portable runtime and a programmable interface for humans and AI agents.

## Audience and jobs to be done

- Artists turn layered illustrations into expressive characters without learning programming.
- Game and application developers embed those characters through a lightweight runtime SDK.
- Users direct their own external agents to inspect, create, edit, preview and validate rigs in the same workspace.
- Self-hosters and contributors can operate and extend the platform without dependence on the hosted service.

## Product promises

The local editor must not require login, internet or an AI provider for creative work once its resources are available. Users can export their work and use it commercially under applicable licenses. Creative tools, export quality and local projects are not subscription-gated. No mandatory watermarks.

The intended hosted freemium model charges for larger cloud storage and associated resource usage. Free hosted accounts will have bounded quotas. Do not invent pricing or promise unlimited hosted computation. Optional built-in AI may use BYOK or separately metered usage after a security and cost review.

## Scope and non-goals

Hayat2D is not a general-purpose game engine, a literal port of Inochi2D Creator, or a proprietary Cubism file implementation. We build an independent native Rust data model. INP1/INP2 are compatibility formats, not constraints on our model. PSD is artwork interchange, not a rig format.

We study public documentation for feature concepts and properly licensed open-source implementations for technical reference. No dependency on or reuse of inochi-agent-tools code. Its lessons may inform decisions.

## Visual identity

Hayat2D takes inspiration from the color, organic forms, diversity and movement of a coral reef. The brand celebrates life; the studio remains a precise, accessible creative instrument that gives the user's artwork center stage. See the [design constitution](DESIGN_LANGUAGE.md).

## Success

A real illustrated character can be rigged, animated, saved, restored and exported. An authorized agent can apply the same validated commands as a human and the artist sees results and can undo them. Native and WASM evaluation agree within documented numerical tolerances. Cloud outages do not prevent local creation.

See [roadmap](ROADMAP.md) for staged delivery. All product capabilities here are goals, not release claims.
