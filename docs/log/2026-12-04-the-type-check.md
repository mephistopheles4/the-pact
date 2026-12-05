# 2026-12-04: CI checks the scripts' types (`PACT-153`, step 1)

A pull request that adds a type mistake to a script outside the tests now fails CI's `gate` job. No script was renamed or edited, and nothing installed changes.

- **The check:** `typecheck/check.mjs` runs TypeScript from the root `tsconfig.json` and compares its complaints with `typecheck/baseline.json`, 244 in 28 files. The decision and its costs are in [ADR 0184](../adr/0184-the-type-check-holds-todays-complaints-as-a-baseline.md).
- **The gate:** `gate.yml`'s `gate` job gains two last steps, and `gate/tests/workflow.test.mjs` holds their lines and place.
- **What the trial changed:** planted mistakes showed that TypeScript's gentle level lets a removed property be read from a plain object. `noImplicitAny` closes that, with its complaints about missing types skipped.
- **For the owner:** the threat model's `What you install and CI run` now names the type checker's npm packages. Two are pinned, TypeScript and Node's types, and each brings one more; TypeScript itself is a prebuilt program that runs with the owner's rights when a session runs the check. It stands as open until the owner answers.

**Rolling back:** revert the merge. No install or ruleset step is involved.

## Record

- Issue: `PACT-153`
- Spec, its review round and the Test record: comments on `PACT-153`
