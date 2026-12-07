# 2026-12-07: linear-app can be turned on (`PACT-224`)

`linear-app` (spec 0033) was in the pact, but the tools list refused it until its deny rules shipped. The owner withdrew those rules (d742), so the install now takes it without them. This is ticket T3 of spec 0033, claim C7.

- **No deny rules or guard rows.** The owner's words (d742), relayed by the lead: "why? what does that stop other than refreshing login? access is controlled on linear. if I don't want a human user to have access I remove them there". A session may run any of linear-app's modes, `setup` and `mint` included. Spec 0033's S7.2, S8.8 and C6 are withdrawn.
- **The dry run.** The tools block lists `linear-app` with its WARN line. It also warns when `linear-app` is on and `signet` is off.
- **Scriptorium.** The page has a row for `linear-app`. It adds no part to the rules file.
- **The threat model, as the owner narrowed it (d734).** The owner's words: "All of its job is to just connect to Linear using an identity." So the threat model gains only the tool's own entries:
  - Linear as an external provider under Scope;
  - what leaves the machine;
  - its controls and where they don't hold (the proxy gap is PACT-194's);
  - the app's identity and secret;
  - its tokens at rest.

  Nothing is added under `Who counts as you` or `Text steers a session`. Spec 0033's S7.3 and S12 record the answer.
- **Docs.** A new `docs/linear-app.md`, on AGENTS.md's list. `issue-tracker.md`'s Linear section now says each provider posts through its own connector, and it names no token variable. `reference.md` lists the tool.

## Record

- Issue: `PACT-224`, a sub-issue of `PACT-32`. The lens reports are comments on it.
- Pull request: #813, after #810 (T2) and #809 (T1).
- Real runs (C1, C2, and C3's harness-log check) wait for the owner to apply the install on Windows.
