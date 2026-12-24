# The oldest Node the pact takes is 24.15

PACT-440. Three packages in `pact/deps` move to new major versions: `@inquirer/password` 6.0.0, `which` 7.0.0 and `write-file-atomic` 8.0.0. They support Node 24 only from 24.15, so the pact's floor moves from 24.0 to 24.15.

- **An older Node refuses before any package is installed.** The install, the release command's builder choice and the builder each say which Node this is and to update it. The builder choice used to run npm first.
- **The floor is `NODE_FLOOR` in `gates/shared.mjs`.** `gates/install.mjs` imports only `node:` built-ins, so it holds a copy. A test holds `package.json` to the floor, and runs all three scripts as Node 24.14 to see each refuse with that number.
- **Node 25 still passes the check,** though the three packages leave it out of their supported range. npm only warns about that, unless the owner's npm settings turn on `engine-strict`.
- **The versions were resolved from npm,** and the lockfile came out the same as the one in Dependabot's pull request #968, which this replaces.

## Record

- PACT-440: the plan, what changed in each package, the review and the Test record.
