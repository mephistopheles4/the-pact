# Antigravity's guard hook denies without Node on macOS and Linux

PACT-416. Antigravity runs a call when its hook fails, and has no setting that blocks it: its docs say a user's or a workspace's hook fails open, and only one an organization requires fails closed. On Windows the pact's launcher already denied a missing `node` and a crash. macOS and Linux now do too.

- **The hook command answers for itself.** Antigravity runs it through `sh` there. The command holds the wrapper's answer until `node` ends well, and otherwise prints a `deny` that says to install Node or put it on the PATH. There is no launcher file.
- **What stays open.** A hook that runs past its 15 seconds, or that Antigravity can't start at all, still lets the call run, on any OS.
- **Not tried:** a real Antigravity hook on macOS or Linux. The tests run the exact command through `/bin/sh` on both.
- **The next install replaces the old entry** in place, and a rollback puts it back.

## Record

- PACT-416: what Antigravity can do, the plan, the review rounds and the Test record.
