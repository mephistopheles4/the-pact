# The site's tests run in CI

PACT-488. The site's unit tests ran only when someone typed `npm test`. CI's `gate` job now runs them in a step of its own, after the table-of-contents check.

- **Nothing is installed for them.** Only the visit counter's test needed a package, because the function it tests sat in the file that starts the tracker. That function now has its own file, `site/src/scripts/payload.mts`, which imports nothing.
- **No test file is a failure.** Node's test runner passes when it finds none, so a moved file would have passed unseen. The step lists the site's test files first, and stops when the list is empty.
- **The allow-list** in `gates/tests/workflow.test.mts` holds the step's text and place. Its new bad case is a workflow without that stop.

## Record

- PACT-488: the plan, the review and the Test record.
