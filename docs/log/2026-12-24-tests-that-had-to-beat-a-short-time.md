# Tests that had to beat a short time

PACT-449. Some gate tests gave the product a short real time and then had to get something done before it ran out, so a runner that stalled failed them. Two of them failed in CI, one of those on `main`.

- **The two idle-time tests of `clef serve` use the file's own test clock.** Only the test uses up the idle time. The one on the keeper line now also shows that an idle check just after ready leaves the server up.
- **The stand-in server's record appears whole.** It is written beside its place and moved in, so a test that sees the file can read it.
- **Reading the rest of the tests once found the same shape in four more places:** the keeper's 5 or 10 s to name its server, `ensure`'s 15 or 20 s to get ready, the search server's 1 s limit, which could pass before git had started, and two `linear-app` tests that read a lease's age on the real clock. Each now runs on a clock the test moves, or has a limit that only ends a hang.
- **The lint does not look for it.** A rule for a short `…Ms` setting with no clock beside it would have reported 26 places in the old `clef-run.test.mts`, of which three could fail a slow run, and missed one of the two idle-time tests, which had a clock that ran in real time. The guide names it as something review reads for.
- **A stalled `apt-get` in CI's Linux job is ended after 45 s and tried once more.** Only the downloads have the limit, since ending an install could leave the package database half done. The job's own budget is unchanged.

## Record

- PACT-449: the runs that failed, the pauses planted before and after, the sweep and the review.
