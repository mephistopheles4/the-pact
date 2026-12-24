# A session can run the install with agent identity on

PACT-452. A session told the owner that a pact install needed their terminal and their login. It didn't: the bootstrap takes the session's placeholder `gh` login out before the identity step, so `gh` finds the owner's own. The text had misled the session, and only the text changes.

- **The dry run** says that the apply uses your own `gh` login, and that it finds that login when an agent session runs it.
- **`identity-read`,** the refusal for a lookup that fails, now says that a session can fix the cause and apply again, and that only a missing sign-in needs the owner.
- **The guides** say that a session can run the apply, and that a Codex or an Antigravity session runs it outside its sandbox.
- **The lookup stays.** Reading through the app, or skipping the lookup when nothing changed, would have weakened a check to fix a failure that doesn't happen.
- **Not seen yet:** an apply started from a Codex or an Antigravity session, or from any session on macOS or Linux.

## Record

- PACT-452: the finding, the spec, the lead's approval and the Test record.
