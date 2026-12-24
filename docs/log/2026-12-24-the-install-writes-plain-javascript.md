# The install writes plain JavaScript

PACT-210, the fourth pull request of the TypeScript move ([ADR 0234](../adr/0234-scripts-are-typescript-that-node-runs-as-it-is.md)). A shipped script can now be TypeScript in this repo and still install as the `.mjs` file it was.

- **The plain copy.** `gates/plain-copy.mts` takes the staged files and blanks out each `.mts` script's types, so every line stays where it was. It points the loads at `.mjs`. The runner writes the result to a folder of its own beside the stage, and the checks, the renders and the copy step read that one. The stage stays as committed, since the runner and the identity step load their code from it.
- **Three refusals,** each before anything is written under the home folder: `plain-strip`, `plain-load` and `plain-twice`. A `.mts` name in an ordinary string is left alone and installs.
- **Why the loads are rewritten by hand.** The install runs this before the pact's packages are there to import, and none of them that parses JavaScript gives the place of a `createRequire(...)('...')` load.
- **`args` and `program` are the first two scripts to move.** They install as `args.mjs` and `program.mjs`, with the same code.
- **The two rules match either ending:** the cleaner's ask on a forced removal, in the guard's table and in Claude Code's settings, and the guard's rule on signet's setup.

## Record

- PACT-210: the plan, the review and the Test record.
