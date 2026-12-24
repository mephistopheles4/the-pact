# The guard and the hooks move to TypeScript

PACT-210's seventh step ([ADR 0234](../adr/0234-scripts-are-typescript-that-node-runs-as-it-is.md)), with PACT-419 and PACT-456, as one pull request.

- **The last nine scripts under `pact/` are `.mts`:** the shared guard, its three wrappers and two shared modules, and the hooks' three scripts. It is a rename with types. They install under the same `.mjs` names, with the same code.
- **The builder page still holds plain JavaScript.** Its bundler takes the types out of a `.mts` file. The builder only had to name the guard's two shared modules by the ending they have where it runs: `.mts` in a clone, `.mjs` in the installed kit.
- **A test loads the installed guard and hooks,** and runs each wrapper on a call, as it already did for the tools.
- **The install tries the new guard before it writes anything (PACT-419).** The dry run and the apply run it once from the temp folder, on `ls`, with the rules this install would write. A guard that breaks, gives no answer or blocks the command refuses as `guard-trial`. The trial's table names no provider, because with one named the guard reads the identity files, and the install writes those later.
- **The guard has its own copy of the TOML parser (PACT-456).** With Codex's agent identity set up, the install also writes `~/.pact/guard/toml.cjs`, `smol-toml`'s one file, from the packages it has just checked. The guard uses it only while the packages or their loader won't load, such as when `~/.pact/deps/node_modules` is missing, so a Codex session can run the install that puts the packages back. What it refuses is the same. The message for packages that can't be moved no longer sends a Codex session elsewhere (PACT-455 added that).
- **Not taken:** letting the install's own commands through by name while the packages are missing. That would be a list to keep up, and a command the guard doesn't check.

## Record

- PACT-210, PACT-419 and PACT-456: the plan, the approach, the review and the Test record.
