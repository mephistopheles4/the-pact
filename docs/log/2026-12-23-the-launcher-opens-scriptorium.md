# The launcher opens Scriptorium

PACT-396. The `npx` launcher's Scriptorium choice (`--builder`, or 2 at the menu) always refused: the builder needs the pact's npm packages, and a fresh clone holds none.

- **The clone does the work.** The launcher now runs `gate/launch-builder.mjs` in its clone. That installs the packages into the clone's `pact/deps` and runs the builder. A later release can change it with no new npm publish.
- **From npm's cache only,** unless the person passes `--fetch`, as in the dry run. A cache that lacks a package refuses and names the flag.
- **One package step.** The install's checks on the packages moved unchanged from `gate/install-run.mjs` to `installPackages` in `gate/install-io.mjs`, and both use it.
- **An older release** holds no such file, so the launcher refuses it and names a later release or `--default`.
- **Tests.** One runs the real builder through the launcher, from a fresh clone. Another shows that an empty cache refuses and fetches nothing. The launcher's test for a builder file of the person's own moved into the first.

## Record

- PACT-396: the cause, the fix and the Test record.
