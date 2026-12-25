# Scripts are TypeScript that Node runs as it is

PACT-210. The repo's scripts and tests move to TypeScript in a few pull requests, and new ones are written in it. There is no build: Node blanks the types out as it loads a file.

## Decision

- **The ending is `.mts`.** It says "module" by itself. A `.ts` file's meaning depends on the nearest `package.json`, and here Node warns about it on every run.
- **New scripts and tests are `.mts` from the start.** `gates/tests/old-scripts.txt` lists every tracked `.mjs`, `.cjs` and `.js` outside `site/`. A gate test fails on one that is not listed, on a line whose script is gone, and on any other ending the checks do not read, such as `.ts` or `.cts`.
- **A rename changes no code.** A fix goes in a pull request of its own.
- **What installs is plain JavaScript.** The install writes each `.mts` script as `.mjs`, its types blanked out in place and its loads pointed at `.mjs`, and every path under the home folder keeps its name. It refuses, before it writes anything there, when types can't be blanked out, when it sees a load that still names a `.mts`, or when two files would take one name.
- **A test in TypeScript passes the type check, like any script.** No list leaves one out. Strict mode stays off.
- **The test runner refuses a test-like name it does not take,** such as `x.test.ts`. Passed over, the test would vanish and the run would stay green.

## Why

The owner asked for a way to make sure that the files the pact changes move to TypeScript, and said yes to doing it in waves, with a check that refuses new files in the old format.

## What it costs

- **Two endings until the move is done.** The runner, the lint and the type check take both.
- **The list can grow in a pull request.** Only review catches an added line, so the list is read closely.
- **`stripTypeScriptTypes` is experimental in Node.** The install uses it, and doesn't show Node's warning.
- **The install finds loads by their text.** It can miss a load whose path is worked out as it runs, or one through a function under another name. A gate test loads every installed tool, hook and guard script, so CI catches one that fails as the script loads. It doesn't catch one that runs later, or one in the builder kit.

## Not taken

- **`.ts` with `"type": "module"`.** An installed file would take its meaning from whatever `package.json` sits in the owner's home folder.
- **Installing the `.mts` files as they are.** Every installed path, and every rule, hook and agent file that names one, would change, and the guard, which runs before each shell call, would have its types blanked out on every start.
- **A check of new files only.** It has to work out what is new against a base, and doesn't show what is left.
- **Fixing the tests' types as they move.** That was about 2,270 complaints, in the same pull requests as the renames. A list named those tests until PACT-458 fixed them.

## How this was decided

- **2026-12-24.** PACT-451: the script that compared a renamed script with its old version is gone, because it could not follow code from one function into several. Review holds a later rename to this rule.
- **2026-12-24.** PACT-458: every moved test passes the type check, so the list that left them out, and the code that read it, are gone.
- **2026-12-24.** PACT-471: the test lint no longer uses `stripTypeScriptTypes`. It runs on Oxlint, which reads TypeScript itself.
