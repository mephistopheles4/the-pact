# A budget cancel on main is filed before its re-run

PACT-355. Since PACT-329, each gate job's `timeout-minutes` is a budget, and a job that slows past it is cancelled. The rule that a cancelled run on `main` is re-run before an install or a rollback reads it was written for concurrency cancels, so a re-run that passed on a faster runner could turn `main` green and hide the slowdown.

- **Telling the cancels apart.** Each cancelled job's annotations say why. A concurrency cancel reads "Canceling since a higher priority waiting request for `gate-<sha>` exists" on main, where the group is the commit; run 50695690182's `gate-windows` job, a pull-request run, showed the same text with its ref. Any other cancel of a job that ran its full `timeout-minutes` is a budget cancel.
- **Recording it.** A budget cancel is filed on the tracker before the re-run, with the run's link, the job, its budget and how long it ran. A green re-run doesn't close that issue; a fix or a measured budget change does.
- **Where it sits.** The rule is in `docs/agents/gate-tests.md`; the header of `.github/workflows/gate.yml` points to it. No check reads it: the re-run is a manual step.

## Record

- PACT-355 (Linear): the issue holds the request, the plan and the Test record.
