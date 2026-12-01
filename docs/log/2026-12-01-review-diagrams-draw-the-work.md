# 2026-12-01: review diagrams draw the work, not the review (`PACT-149`)

Updated `pact/review.md` (`## Diagrams`) so review comments draw what was reviewed or what was found in it, rather than the review process itself:

- **Removed the rounds timeline row:** Cut `| What happened across rounds? | timeline |` from the diagram type table.
- **Scoped diagrams to the work and its findings:** Added the rule that every diagram draws the thing reviewed (how it works, how its state changes, what its data holds) or a finding in it (where it sits, how it fails), and never draws the review itself (its rounds, lenses, counts or dispositions, which the title line, signal table and count line already carry).
- **Aligned the heading-sentence rule:** Updated the heading prompt so the sentence names something about the work to decide or trust the result, never about the review.
- **Regenerated outputs:** Rebuilt `builder/scriptorium.html` and `cloud-sessions/` (`pact cloud copy 8d30db192e0d`); `builder/default-config/` and `docs/toc.mjs --check` needed no edits, and `docs/rule-reasons.md` needed no row because `pact/review.md` is not the rules file. After merge, install from the dry run and paste the updated `cloud-sessions/cloud-setup-wrapper.sh` into the cloud environment's setup field.

**Rolling back:** revert the merge, rerun `node builder/build.mjs` and `node cloud-sessions/gen.mjs`, reinstall from the dry run, and paste the reverted wrapper into the cloud environment's setup field.

## Record

- Issue: `PACT-149`
- Plan & Checkpoints: `66434fb8` (Test round and status comments logged on `PACT-149`)
