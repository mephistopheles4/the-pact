# 2026-12-27: the Software Delivery playbook stops asking for skills sessions don't load (`PACT-499`)

The default playbook marked five skills "used" that sessions rarely loaded. A count over 694 build sessions, 1 to 27 December 2026 (each made at least one commit), gave the share that loaded each one:

| Skill | The playbook said | Loaded in |
| --- | --- | --- |
| `test-driven-development` | used, at every tier | 13% |
| `spec-driven-development` | used, standard and above | 7% |
| `incremental-implementation` | used, standard and above | 5% |
| `grill-with-docs` | used, standard and above | 1% |
| `planning-and-task-breakdown` | used, thorough only | 1% |

For comparison, `pr` was loaded in 61%, and each lens of the QA pair ran in about 70%.

- **Four lines go.** For three, another line already asks for the same thing: "Test-first" at Build, the spec at Design, and the tiers table, which cuts Thorough work into tickets. `incremental-implementation` has no such line: it goes on the count alone.
- **The pointer to `tests.md` stays.** It moves from the `test-driven-development` line to the Build stage's own text, so every build reads it.
- **`grill-with-docs` becomes `grilling`,** offered when the ask leaves choices that only the owner can make. `grill-with-docs` is set so that only a person can start it; an agent can load `grilling`, which it calls.
- **Where it is written.** The preset `level-3-full`, and what is built from it: the default configuration and the Scriptorium page. The other presets are a person's own pick and keep their lines, as do the other two workflows.
- **What the count doesn't show.** No skill was tested for its effect, so this says nothing about whether one helps.

## Record

- Issue: `PACT-499`. The count, how sure it is, and the reviews are comments on it.
