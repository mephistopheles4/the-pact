# The site's tests run in CI

PACT-488. The site's unit tests ran only when someone typed `npm test`. CI's `gate` job now runs them in a step of its own, after the table-of-contents check.

- **Nothing is installed for them.** Only the visit counter's test needed a package, because the function it tests sat in the file that starts the tracker. That function now has its own file, `site/src/scripts/payload.mts`, which imports nothing.
- **No test file is a failure.** Node's test runner passes when it finds none, so the step would have stayed green with every test file gone. It now looks for one first and fails without it. It doesn't notice one file missing among others: a list to compare with would need an edit for every new test.
- **The allow-list** in `gates/tests/workflow.test.mts` holds the step's text and place. Its new bad case is a workflow without that check.
- **The review caught** that a file with brackets, a space or an accent in its name was skipped, with the step still green. The test runner now finds the files by a pattern of its own.

## Record

- PACT-488: the plan, the review and the Test record.
