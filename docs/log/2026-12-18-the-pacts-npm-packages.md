# The pact's npm packages

PACT-296, the first ticket of PACT-290. Until now the pact ran on Node's built-ins alone. It now carries npm packages, starting with `yaml` for seam A.

- **One manifest:** `pact/deps/package.json` with exact versions and `package-lock.json` pinning each package by sha512 to npm's registry. The root `package.json` stays without dependencies, because `npx` would install them with scripts on and no lockfile. `gate/deps.mjs` holds the lockfile's rules: npm's registry, its own name and version, a sha512 hash, and no install script, link, git or file entry. The install also refuses a native `.node` binary. WebAssembly is allowed.
- **The install:** Node's own npm, found beside the Node that runs, runs `npm ci --ignore-scripts --no-bin-links` with an allow-listed environment. The dry run installs into its stage from npm's cache only, so it sends nothing off the machine unless the owner adds `--fetch`. The apply installs into `~/.pact/deps/.deps-next`, offline, checks the tree against the one the checks ran on, and swaps it in. The record keeps the lockfile's and the tree's hashes, and a tree that differs is installed again. The backups don't hold the packages.
- **Loading:** `createRequire` rooted at `pact/deps/package.json`, and nothing more. Seam A types plain values with `yaml` under YAML 1.2's core schema and 1.1's. A corpus test holds it to every value the old hand-written rules refused.
- **The gate's tests** need the tree. The runner refuses without it. The athanor image warms npm's cache from a copy of the lockfile, and `pact-with-deps` installs offline before each run. CI installs it in each gate job before the dry run.
- **The audit gate,** at the owner's ask: CI's `audit` job runs `npm audit` over every tracked lockfile and fails on a high or critical advisory. Exceptions live in `pact/deps/audit-ignore.json` and expire within 30 days. The site's four moderate `css-what` advisories are fixed by an override to 8.1.0. Making `audit` a required check is the owner's ruleset setting.
- **Dependabot** proposes `pact/deps` updates weekly, with a 14-day cooldown.

**Rolling back:** an older installer leaves `~/.pact/deps`; delete it by hand, as [install.md](../install.md#roll-back-to-an-older-version) says.

## Record

- PACT-290: the spec document (Version 5), the spec and security pairs' records, and the lead's approvals.
- PACT-296: this ticket and its Test record.
