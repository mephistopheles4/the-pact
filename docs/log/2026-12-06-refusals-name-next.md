# 2026-12-06: every refusal names its way out (`PACT-209`)

The poster refused `as/not-app` without saying what to do instead, and a session lost a round guessing. (The other refusal reported that day, a quote with no source, already printed its `NEXT:` line.) Refusals had been fixed one by one; this makes it a rule and a test that can fail.

- **The rule** (AGENTS.md, "Reviewing a change here"): each refusal a tool, script or hook prints says what failed and then, on a `NEXT:` line, what to do instead. Grimoire and athanor carry the same wording.
- **The poster** gives a NEXT line to `as/not-app`, `as/missing`, `as/differs`, `owner/repo`, `owner/github`, `owner/head`, and app mode's `pin/check` and `app/token` stop.
- **gh-app and signet** keep their first line (`gh-app: <words>`, `signet: <words>`) and print a `NEXT:` line after it on stderr, from a `NEXT` table with one entry per id in `REASONS`.
- **coverage and clef** print a `NEXT:` line after each `REFUSED <word>: <reason>` line, from a `NEXT_FOR` table by word.
- **The install** prints a `NEXT:` line after each `REFUSED:` line: the bootstrap's fixed words at each refusal, and the runner's from `core.nextFor`, by rule, an exact entry or else its family's. A run that began writing names only the owner's step. The bootstrap's `refresh failed:` line is now a `REFUSED:` line with its own `NEXT:`.
- **The test**, `gate/tests/refusal-next.test.mjs`, holds every refusal word in each tool's and the install's code to a NEXT entry, and drives one refusal of each through its real printer. Hooks were already held: every guard row's `why` (PACT-202) and athanor-guard's text.
- **The release bootstrap, the builder and the test runner** print a `NEXT:` line after each refusal too (`bin/pact.mjs`, `builder/build.mjs`, `gate/tests/run.mjs`), each from a `NEXT_FOR` table.
- **No refusal fires more or less** than before: the change is to the text alone, but for the bootstrap's refresh line, which now reads as a refusal.

## Record

- Issue: `PACT-209`; its spec, amendment, lens reports and Test record are comments on it.
