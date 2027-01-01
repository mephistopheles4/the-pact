# 2027-01-01: a slow program look-up keeps the usage figures (`PACT-523`)

For its background usage check, the usage hook first looks up which program the running Claude Code session uses. On Windows it starts PowerShell for that. It gave up after 10 seconds, although the whole check has 50.

- **With no other copy of Claude Code to ask,** as with only the desktop app or an editor's extension, the look-up may now take all the time the check has left. Before, such a check ended without figures, and the usage pause went on with old ones, or none, until the next check.
- **With another copy to ask,** it still gives up after 10 seconds and asks that copy.
- **How often it matters:** rarely. In 40 Windows runs in CI, two look-ups together took 0.8 to 1.6 seconds. Once, on a machine that was slow for about 20 seconds, one took over 10, and a test failed.
- **The tests:** the choice is tested with a stand-in for the look-up. One test still asks the real system, since its answer is the point there. It waits up to 30 seconds.

**Rolling back:** revert the merge and install.

## Record

- Issue: `PACT-523`. The measurements and the Test rounds are on it.
