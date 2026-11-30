# Security policy

Hayat2D is pre-alpha; no supported production release exists yet. Treat early builds as experimental.

Report suspected vulnerabilities privately using [GitHub private vulnerability reporting](https://github.com/MohamedXIV/hayat2d/security/advisories/new) if enabled. If unavailable, request a private contact channel from the maintainers without disclosing exploit details publicly. Include affected revision, reproducible steps and impact; never include real credentials or another user's artwork.

## Design requirements

- Deny by default; every remote read/write is authenticated and project-scoped.
- Derive user and agent identity from verified credentials, not command payloads.
- Remote MCP permissions are revocable, least-privilege and audited. Confirm destructive or irreversible actions separately.
- Keep R2 objects private. Validate signed URL scope, size, content integrity, ownership and finalized revision references.
- Parse untrusted project files with bounded resources and checked lengths. Avoid arbitrary path extraction and external resource fetching.
- Never store credentials in code, browser storage intended for project data, or logs. No privileged backend keys in client bundles.
- Use rate and quota limits, explicit consent for cloud sync, and predictable deletion and export behavior.
- External AI access is opt-in and limited to the user's authorized resources.

Security claims require real tests; this document is a policy, not certification.
