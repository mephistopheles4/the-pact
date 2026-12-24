# A refusal your own file caused names that file

PACT-387. The install told people to check out another commit when the mistake was in their own configuration. Its next step now names their file.

- **Failures are sorted by the file the `FAIL` line names,** not by the rule's id: `~/.pact/config.json`, its block files, or a project's `.claude/pact-config.json`. The pact's own default configuration fails under the same `config-` ids, and it keeps the "own parts disagree" advice.
- **A wrong app entry** points at `harnesses` in `~/.pact/config.json`. The same fault in the pact's own `known.json` refuses as `harness-known`, which keeps the shared advice.
- **"The install's own parts disagree" is a list of rule names** in `gates/install-core.mjs`, where it was the default of 19 families. A new rule there has no next step until someone picks one, and `refusal-next.test.mjs` fails until then. The rules a person's own files or folders can break got advice of their own: `render-block`, `rules-cap`, `dest-twice`, `dest-skip` and `project-check`, and a new `dest-link` for a linked folder in the home.
- **The guard's advice changes for one case.** When `GH_APP_AUTH_CONFIG` is all that is wrong in Antigravity, the variable came from the program that started it, and the next step says to start Antigravity on its own. What the guard blocks is the same.

## Record

- PACT-387: the spec, the review round and the Test record.
