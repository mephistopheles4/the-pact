# The key store's real tests start their own keyring

PACT-506. Main's Linux job failed one key store test with `store/locked`. The keyring program that the job started for the whole suite had died during the test's clean-up, and D-Bus put a new, locked one in its place.

- **The change.** On Linux that test now starts a D-Bus and a keyring of its own, as the other real key store test already did. If its keyring dies, the test fails and says how it ended. An error in the test's body shows even when the clean-up fails too.
- **The shared keyring goes.** No test uses it any more, so the `gate` job runs the suite without it. The job still installs `gnome-keyring` and `secret-tool`, and still sets `PACT_KEYRING_TESTS=1`, which turns both tests on.
- **Not known:** why the shared keyring died. About 3,900 rounds in a container never made it happen.

## Record

- PACT-506 (Linear): the cause, the round counts, the runs that show the new messages, and the review rounds.
