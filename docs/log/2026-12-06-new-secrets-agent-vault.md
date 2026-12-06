# 2026-12-06: a new secret goes into the agents' Proton Pass vault (`PACT-200`)

"Secrets through signet" said how a session reaches a secret the owner already keeps, and nothing about one the task needs that the owner has not saved yet.

- **The signet rule** (`gate/render-core.mjs`, rendered when the signet tool is on) gains one sentence: ask the owner to save the new secret in Proton Pass, in the vault kept for agents only, and reach it by its Proton Pass reference through signet's `run`. The vault is not named; the owner gave no name.
- **`docs/rule-reasons.md`** says the gap it covers. `builder/scriptorium.html` is rebuilt; `builder/default-config/` is unchanged, since signet is opt-in.

## Record

- Issue: `PACT-200`; its Test record is a comment on it.
