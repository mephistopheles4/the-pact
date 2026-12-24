# The Windows job's temp folder moves to the checkout's drive

PACT-462. `gate-windows` is the slowest job, and most of its time goes to install and cleaner tests, which write many files in the temp folder. The job never set that folder, so the tests used the runner's default one.

- **The change.** The dry run and the suite point `TEMP` and `TMP` at `$RUNNER_TEMP/pact-temp`, and each prints the folder, so the log shows the drive.
- **Short 8.3 names stay tested.** The default temp folder is handed over by its short name, and the new one is not. The install test that counts leftover folders now gets a temp folder by its short name, and the review test for a `.claude` folder's short name makes its folder on a drive that gives them.
- **The lockdown test** names the new lines word for word, with a planted case that drops one.

## Record

- PACT-462 (Linear): the plan, the timings before and after, and the review rounds.
