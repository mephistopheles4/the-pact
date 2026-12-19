# Argument parsing goes through node:util parseArgs

PACT-289, row 3 of the PACT-288 scan. Nine tools walked their command lines by hand. Six of them now read their words through one shared reader, `pact/tools/args.mjs`, which wraps `node:util` `parseArgs`: the cleaner, the poster, the test runner, signet, linear-app and coverage. No dependency is added.

- **Each tool behaves as before** (the lead's decision 142, on the owner's word). It accepts the same command lines, with the same results, and keeps its refusals and `NEXT:` lines. The reader hands back an option only as `--name` in its own word. A `=` form, a short option, a switch given a value (`--apply=false`) and `--` come back as plain words, which each tool refuses as it did, except where a tool takes them: the runner's `=` form, and the words after `signet run`'s `--`.
- **`args.mjs` is a module, not a tool,** like `keystore.mjs`. `PACT_MODULES` installs it with the five tools that load it, and the test runner loads it from the repo. Turning the last of those tools off deletes it with them.
- **Three keep their own loop,** because each is copied without `pact/tools/`. The npm package ships the release bootstrap, `bin/pact.mjs`, as one file. `gate/install-core.mjs` goes into the builder kit, `~/.pact/builder/`. The install loads `gate/seam-a-core.mjs` from the commit it installs.
- **Lines.** The scan estimated about 180 lines removed. Each tool's own rules make up most of its parser, and they stay. The PR body gives the net count.

**Rolling back:** revert the merge commit. An install then removes `args.mjs` with the tools.

## Record

- PACT-289: the item, its spec document, the lead's decisions 122, 141 and 142, the status comments and the Test records.
