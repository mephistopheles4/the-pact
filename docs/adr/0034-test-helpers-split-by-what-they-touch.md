# Test helpers split by what they touch

The gate's tests share their helpers through modules in `gates/tests/`, each named for what it touches, and not through one `helpers.mjs`. The runner's `changed` tier picks a test that names a changed path in its own text or in any helper it imports ([ADR 0030](0030-the-gate-suite-runs-through-one-runner-in-named-tiers.md)), so a helper that reads the agent files ties every test that imports it to every agent file.

- **`text.mts`** touches nothing: the gate's paths, built from its own location; text built in memory; and readers of a module's output.
- **`tree.mts`** touches files a test names itself: a temp folder, a tree written into it, a file read back.
- **`gate-files.mts`** reads the gate's own files, plants into a module's text and copies the gate.
- **`payload.mts`** reads the repo's payload, agents included.
- **`gate-run.mts`** runs gate modules, in this process or as a child.
- **`install-harness.mts`** runs the install.

Other helpers serve one subject each, such as `compact-harness.mts`.

- **Each test imports only what it uses,** and a test that doesn't read the agents should not import `payload.mts`.
- **No I/O at import.** Importing a helper touches no file and starts no process. The agent list, and the harness's `git` lookup, happen on first use.

## Why

- **The runner matches path names per module, not per export.** It can't tell which helpers a test uses. So whether a test is tied to the agents follows from which modules it imports. The split follows what each helper reads, so that tie is exact.
- **Agent files are edited often.** With one `helpers.mjs`, a change to one agent file picked 45 of 48 test files, all nine install files among them (#151).
- **The run, not the pick, is what costs.** `changed` runs the fast tier beside its picks, so for an agent-file change only the install-tier picks change the wall time.
- **Lazy, not eager.** A helper read at import is paid by every test that imports it.

## Considered and rejected

- **Teaching the runner which exports a test uses.** A per-export rule is a new classifier that could under-pick. Narrower modules give the same result with the rule unchanged.

## Known limits

- **The rule is still a superset.** A test that only names an agents folder in its own text is picked too, though it reads no agent file. So is one that reaches `payload.mts` for something else, as `settings-install.test.mts` does through `settings-rules.mts`.
- **Nothing holds the split.** No test checks the picks for an agent-file change, or that a helper does nothing at import. Review does.

## How this was decided

- **#140 and #151** split the helpers, the second on the owner's choice.
- **2026-12-23.** PACT-408 rewrote the page to say what holds. The router that gave a staged tree's agents their routes, the install's guard on routing refusals, and the two tests that pinned the picks and the imports are gone.
