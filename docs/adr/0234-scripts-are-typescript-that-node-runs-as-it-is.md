# Scripts are TypeScript that Node runs as it is

PACT-210. The repo's scripts and tests move to TypeScript in a few pull requests, and new ones are written in it. There is no build: Node blanks the types out as it loads a file.

## Decision

- **The ending is `.mts`.** It says "module" by itself. A `.ts` file's meaning depends on the nearest `package.json`, and here Node warns about it on every run.
- **New scripts and tests are `.mts` from the start.** `gates/tests/old-scripts.txt` lists every tracked `.mjs`, `.cjs` and `.js` outside `site/`. A gate test fails on one that is not listed, on a line whose script is gone, and on any other ending the checks do not read, such as `.ts` or `.cts`.
- **A rename changes no code.** `gates/typecheck/same-code.mts` compares each renamed script with its version at the merge base. A fix goes in a pull request of its own.
- **A test that moves keeps the type complaints it had.** `gates/typecheck/unchecked-tests.txt` names it until they are fixed. A shipped script never goes on that list, and strict mode stays off.
- **The test runner refuses a test-like name it does not take,** such as `x.test.ts`. Passed over, the test would vanish and the run would stay green.

## Why

The owner asked for a way to make sure that the files the pact changes move to TypeScript, and said yes to doing it in waves, with a check that refuses new files in the old format.

## What it costs

- **Two endings until the move is done.** The runner, the lint and the type check take both.
- **The list can grow in a pull request.** Only review catches an added line, so the list is read closely.
- **`stripTypeScriptTypes` is experimental in Node.** The test lint uses it, and prints Node's warning.

## Not taken

- **`.ts` with `"type": "module"`.** An installed file would take its meaning from whatever `package.json` sits in the owner's home folder.
- **A check of new files only.** It has to work out what is new against a base, and doesn't show what is left.
- **Fixing the tests' types as they move.** That is about 2,270 complaints, in the same pull requests as the renames.
