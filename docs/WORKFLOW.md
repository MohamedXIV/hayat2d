# Autonomous implementation workflow

GitHub Issues are the execution queue. [Master Implementation Plan #2](https://github.com/MohamedXIV/hayat2d/issues/2) links the 12 system epics and the detailed initial tasks. [ROADMAP.md](ROADMAP.md) is the authority on slice scope and acceptance gates. The initial issues cover S01–S03; later slices are decomposed only as they become actionable.

## Agent operating loop

1. Read AGENTS.md and foundational docs. Inspect current main, open issues and PRs, and exact relevant revisions. Do not assume an earlier report reflects the current state.
2. Select the earliest unblocked task. Follow explicit "Depends on" issue references, and check actual evidence rather than title alone. Coordinate with existing work; avoid duplicate branches or PRs. Use the same slice branch for tightly dependent work when necessary; never treat an unmerged prerequisite as accepted.
3. Implement real behavior with the smallest coherent scope. Record tests, commands, versions and limitations. Open or update a focused draft PR and reference every relevant issue. Use closing keywords only when the PR actually fulfills that issue.
4. Keep issue bodies, checklists or comments current. Close completed issues only after acceptance criteria are verified and the relevant change has merged. Keep an epic open until all its agreed work is done. Record an explicit blocker and next safe action when needed.
5. Continue with independent ready work, without waiting for a new task prompt. Decompose future slices just in time: write one issue per meaningful deliverable with acceptance criteria, dependencies and relevant epics. Avoid duplicate or speculative tickets.
6. Stop and request a maintainer decision for substantial architecture changes, irreversible operations, paid services, credentials, deployment, permission changes or merges. Do not bypass access controls. Report missing permissions instead of claiming updates.

## Tracking conventions

- Master issue #2 stays open until the roadmap is complete or explicitly superseded.
- Epic issues #3–#14 represent long-lived systems, not sequential phases. An implementation issue can link multiple epics.
- Slices S00–S11 represent milestone targets and follow roadmap dependencies. Issue titles use [S01], etc. and corresponding slice labels when available. Current dependency links/checklists are Markdown, not native GitHub sub-issue or blocked-by edges.
- Labels distinguish type, epic, slice and priority. Color must not be the only cue. Priorities reflect implementation order; future scope remains in the roadmap.
- GitHub Projects/Linear are not required. A board can display the same issues if authorized, but do not duplicate the source of truth.
- If GitHub metadata write access is unavailable, keep a local handoff with completed/uncompleted tasks, exact revision, tests, blockers and next task; synchronize when access is restored. Never expose tokens in reports.

## Native milestone and label metadata

[project-management.json](project-management.json) records the desired 12 native milestone names and Living Coral label palette. The initial issue and label creation was verified; GitHub connector limitations prevented creating native milestones or setting custom label colors. These entries are desired state, not claims of existing GitHub metadata.

An authorized agent may inspect existing labels and milestones using GitHub CLI/API, create missing entries idempotently, apply the specified colors to the project-owned labels, and associate tasks with their verified milestone numbers. Preserve unrelated labels, issues, milestones and existing user project settings. Do not delete anything or create another board. Report actual readback and any permission failures. This optional metadata setup must not block implementation.

## First handoff

Start at #15, then #16–#18 (S01), #19–#21 (S02) and #22–#24 (S03). Subsequent slices follow ROADMAP.md. No cloud resources or internal AI services are needed for these first three slices.
