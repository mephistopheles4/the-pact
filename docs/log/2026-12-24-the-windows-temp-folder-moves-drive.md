# The Windows job's temp folder moves to the checkout's drive

PACT-462. `gate-windows` was the slowest job, and most of its time went to the install tests, which write many files in the temp folder. The job never set that folder, so the tests used the runner's default one.

- **The change.** The dry run and the suite point `TEMP` and `TMP` at `$RUNNER_TEMP/pact-temp`, and each prints the folder, so the log shows the drive.
- **The result.** The job's median went from 23.3 minutes over 16 passed runs, from PR 1073's merge to PR 1082's, to 13.4 over 5 runs of one commit. Main's one run on the same base took 17.4, so the real gain may be smaller. The install tests got faster; the cleaner tests took about as long as before.
- **The split is parked.** Running the suite in two halves on two runners would save little while a pull request also waits for `gate-macos`. The plan is on the ticket, to look at again if the median on main passes 16 minutes.
- **Short 8.3 names stay tested.** The default temp folder is handed over by its short name, and the new one is not. The install test that counts leftover folders now gets a temp folder by its short name, for a dry run and an apply, and the review test for a `.claude` folder's short name makes its folder on a drive that gives them.
- **The lockdown test** names the new lines word for word, with a planted case that drops one.

## Record

- PACT-462 (Linear): the plan, the timings before and after, and the review rounds.
