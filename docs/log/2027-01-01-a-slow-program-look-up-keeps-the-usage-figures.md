# 2027-01-01: a slow program look-up keeps the usage figures (`PACT-523`)

For its background usage check, the usage hook first looks up which program the running Claude Code session uses. On Windows it starts PowerShell for that. It gave up after 10 seconds, although the whole check has 50.

- **With no other copy of Claude Code to ask,** as with only the desktop app or an editor's extension, the look-up may now take all the time the check has left. Before, such a check ended without figures, and the usage pause went on with old ones, or none, until the next check.
- **Nothing waits for it.** The check runs in the background, so no tool call gets slower. The figures come at most about 50 seconds after the check starts.
- **With another copy to ask,** it still gives up after 10 seconds and asks that copy.
- **How often it matters:** rarely. In 40 Windows runs in CI, two look-ups together took 0.8 to 1.6 seconds. Once, on a machine that was slow for about 20 seconds, one took over 10, and a test failed.
- **The tests:** the choice is tested with a stand-in for the look-up, in a file that starts no program. One test on each system still asks the real one, to show that its answer can be read: on Windows as part of a whole check, which waits up to 30 seconds. On Windows, no test now covers the id of a process that doesn't exist.

**Rolling back:** revert the merge and install.

## Record

- Issue: `PACT-523`. The measurements and the Test rounds are on it.
