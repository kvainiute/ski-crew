# Decision log

Short entries: what was decided, why, and the alternatives considered.

## 2026-12-16: Monorepo with server, iOS app and tools

- **What:** one repository holding `server/`, `ios/`, `tools/` and `docs/`.
- **Why:** the WebSocket protocol is shared between the Swift and TypeScript sides, so keeping `docs/protocol.md` next to both makes drift visible in a single diff.
- **Alternatives:** separate repos per component (protocol changes split across repositories and PRs).
