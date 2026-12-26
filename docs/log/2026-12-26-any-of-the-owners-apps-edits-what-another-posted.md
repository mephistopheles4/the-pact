# 2026-12-26: any of the owner's apps edits what another posted (`PACT-493`)

The poster refused an edit of a pull request body because another of the owner's agent apps had opened it, and told the session to ask the owner to edit it by hand. ADR 0244 holds the decision.

- **The poster** (`pact/tools/poster.mts`): with an app pinned, `edit/author` passes an item by any app in `~/.pact/github.json`, matched by login and account id. The read-back expects the item's own author. An item by the owner, by anyone else or by an app that isn't pinned is still refused, and the other checks are unchanged.
- **`NEXT:` lines:** `edit/author`, `edit/unsigned` and `edit/ask item` no longer ask the owner to edit.
- **`pact/posting.md`:** a session puts a missing signature line on an app's post itself, or moves text added by hand below the owner's words, then makes the fix through the poster. The status comment is the one any of the pinned apps wrote.
- **Docs.** `docs/poster.md`, `docs/poster-app.md`, `docs/agents/agent-apps.md`, and ADRs 0120, 0144 and 0177.

## Record

- Issue: `PACT-493`. The spec and the Test round are on it.
