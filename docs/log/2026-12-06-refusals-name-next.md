# 2026-12-06: every refusal names its way out (`PACT-209`)

The poster refused `as/not-app`, and a quote with no source, without saying what to do instead, and a session lost a round guessing each time. Refusals had been fixed one by one; this makes it a rule and a test that can fail.

- **The rule** (AGENTS.md, "Reviewing a change here"): each refusal a tool, check or hook prints says what failed and then, on a `NEXT:` line, what to do instead. Grimoire and athanor carry the same wording.
- **The poster** gives a NEXT line to `as/not-app`, `as/missing`, `as/differs`, `owner/repo`, `owner/github`, `owner/head`, and app mode's `pin/check` and `app/token` stop.
- **gh-app and signet** keep their first line (`gh-app: <words>`, `signet: <words>`) and print a `NEXT:` line after it on stderr, from a `NEXT` table with one entry per id in `REASONS`.
- **coverage and clef** print a `NEXT:` line after each `REFUSED <word>: <reason>` line, from a `NEXT_FOR` table by word.
- **The install** prints a `NEXT:` line after each `REFUSED:` line: the bootstrap's fixed words at each refusal, and the runner's from `core.nextFor`, by rule, an exact entry or else its family's. A run that began writing names only the owner's step. The bootstrap's `refresh failed:` line is now a `REFUSED:` line with its own `NEXT:`.
- **The test**, `gate/tests/refusal-next.test.mjs`, holds every refusal word in each tool's and the install's code to a NEXT entry, and drives one refusal of each through its real printer. Hooks were already held: every guard row's `why` (PACT-202) and athanor-guard's text.
- **No refusal fires more or less** than before: the change is to the text alone.

## Record

- Issue: `PACT-209`; its spec, amendment, lens reports and Test record are comments on it.
