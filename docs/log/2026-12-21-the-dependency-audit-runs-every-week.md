# The dependency audit runs every week and tells the owner

PACT-363. The audit ran only on a push or a pull request, so an advisory published in a quiet week stayed unseen until the next change.

- **`audit-weekly.yml` runs once a week on `main`,** and by hand. It runs the steps of `gate.yml`'s `audit` job and nothing else of the gate.
- **A failed run opens an issue assigned to the owner.** GitHub sends a scheduled run's failure notice to the account that wrote the workflow, which here is the agent app's bot. The scheduled `clef-pins` run of 2026-12-21 has that bot as its actor.
- **The issue only links the run.** The repo is public, so it names no package or advisory. While one is open, a later failed run opens no second one.
- **One job holds `issues: write`,** and it checks nothing out. The workflow check holds the whole file to one exact value.

`clef-pins.yml` has the same gap in its failure notice, and this change leaves it.

## Record

- PACT-363: the spec, the checkpoints and the Test record.
