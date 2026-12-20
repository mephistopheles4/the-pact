# Helpers onto standard packages

PACT-293, from the owner's PACT-288 scan. Program lookup, the auth locks and the replacing writes move onto `which`, `cross-spawn`, `proper-lockfile` and `write-file-atomic`, pinned in `pact/deps`. Each helper kept says which rule the package breaks, what the rule catches on a trusted machine, and what breaks without it. A probe test, run on all three CI OSes, measured each of those rules against each package.

- **Program lookup** is `pact/tools/program.mjs`. It hands `which` only PATH's absolute entries, and keeps only a match inside one of them. On Windows `which` looks in the current folder first, and it takes a relative entry as given. `cross-spawn` runs the absolute path, so npm's `.cmd` runs through cmd.exe with its arguments escaped. Linear-app's `npmShim` and its `program/cmd` refusal go, and so does the cleaner's. A fake program in a test must now be an executable file.
- **Replacing writes** go through `write-file-atomic`: the install's `writeReplacing`, both tools' `writeText`, linear-app's Antigravity config and install-identity's whole-file writes. The agent gitconfig keeps its staged write, because git reads the helpers back from it before it is placed.
- **The install's `temp-left` refusal goes.** A hard kill during a write can now leave a full copy of the file as `<target>.<n>`, at the target's mode, beside the target's real path. Nothing reports or removes it.
- **A link at a written file is written through** to its target, so a dotfiles link stays a link.
- **Kept:**
  - The bootstrap's `findGit`: it runs before `pact/deps` exists.
  - `writeContained`: the package writes through a link a cloned repo commits.
  - The three directory walks: recursive `readdirSync` descends links and runs on through a loop, and `globSync` reads an unreadable folder as empty.

## Record

- PACT-293: the measurements (`092d5e0a`), the security pair's spec round (`99fd6569`, `b6d1f815`, `d1640e4b`), and the Test record.
