# The type check holds today's complaints as a baseline

Where its packages live, and its place as the last check, are superseded by [ADR 0229](0229-the-three-checks-share-one-folder-and-one-package-list.md): the check is in `checks/typecheck/`, its packages in `checks/`. The rest stands.

TypeScript checks the repo's scripts as they are, with nothing renamed, edited or built (PACT-153, step 1). `typecheck/check.mjs` counts its complaints by file and error code and compares them with `typecheck/baseline.json`. Any difference fails, and the check runs last in CI's `gate` job.

## Why

- **Mistakes a check would have caught reached running code:** a removed property still read, a name used outside its block, a property one caller left out.
- **A plain `tsc --noEmit` can't pass today.** It has 244 complaints outside the tests, in 28 files, the installer, the guard and the tools among them. Fixing them all is later work, file by file.

## The decision

- **Counts, and a lower one fails too.** So a fixed complaint can't come back unseen. `--lower` never raises a count; a raise is an edit a reviewer sees.
- **`noImplicitAny` is on, and its own complaints are skipped by code.** Without the option, TypeScript lets any property be read from a plain object in a JavaScript file, so a removed one passed when planted. With it come about 3,400 complaints that a type isn't written down, which is the later steps' work.
- **The packages live in `typecheck/`,** pinned by hash. The root `package.json` is what `npx` reads, and a gate test keeps it free of dependencies.
- **In the `gate` job, last.** That job is already required, so the ruleset doesn't change, and no fetched package is on disk while the dry run and the suite run.

## What it costs

- **npm's registry is now needed for a merge.** When it is down, `gate` fails until it is run again.
- **The repo's first npm packages,** which the threat model's `What you install and CI run` now names.
- **A swap passes:** one complaint fixed and another of the same code added in the same file.
- **New code can't build an object by adding properties to `{}`** without a JSDoc type.

## Not taken

- **Messages in place of counts.** They carry long inferred types that change with unrelated edits.
- **`@ts-check` file by file.** Most files would stay unchecked, and each needs an edit.
- **A check of `gate/tests/`.** It has about 800 complaints more, mostly stand-in objects that leave fields out on purpose, and CI runs those files anyway.
- **A job of its own.** It would need the owner to change the ruleset before it was required.
