# 2027-01-01: the athanor hook refuses with Docker down (`PACT-516`)

Docker stopped, and the athanor hook let a whole check run on the owner's machine. [ADR 0245](../adr/0245-with-docker-down-no-whole-suite-runs-on-the-machine.md) holds the decision.

- **The hook** (`pact/hooks/athanor.mts`) refuses a held call whether or not Docker answers. With Docker down it gives the command that starts it on that system. A reason then frees one test file only.
- **Any common test runner** is held, not only `node --test`: vitest, jest, mocha, `playwright test`, pytest, `bun test` and `deno test`, straight or from a `package.json` script. With no file named it is a whole suite, unless the command changes folder first.
- **The rules line** gives the same start commands, and says the same: start Docker, tell the lead or the owner if that fails, and leave whole suites to CI.
- **This repo** no longer runs `fast` or `full` on the host when athanor can't run.
- **Not seen live:** the new refusals in an installed Claude Code, Codex or Antigravity. The tests run the hook with each app's input.

**Rolling back:** untick athanor and install, or revert the merge and install.

## Record

- Issue: `PACT-516`. The spec and the Test round are on it.
