# A gate test names what it backs and earns its place

Each test a change adds or edits says what it backs, and is worth the cost of keeping. The full rules are in [gate tests](../agents/gate-tests.md#writing-a-gate-test). In short:

- **A test names what it backs:** a claim of its issue, or an invariant already written down, such as a gate rule id, an ADR's number, a threat-model class or a rule of this repo by its heading. One that names nothing gives a reason or is cut.
- **Test what fails silently.** A path outside the gate's checks that already fails loudly, with an error the owner sees and can recover from, needs no test. A gate check's bad case is different: a check that vanishes passes everything in silence.
- **Minus-one.** A test is a cut candidate when another test already catches the broken versions it catches, on the same function and class of input ([ADR 0084](0084-integrity-lens-points-both-ways.md)). A cut is made only in a file the change is already editing, and names its covering test, which `integrity-lens` probes at Test.
- **Size to review cost.** The pull request body's second line is `Tests: +<added> −<cut>`.
- **Never a cut candidate:** an install case, which [ADR 0047](0047-install-cases-are-cut-by-covering-row.md) governs, and a test that guards the settings guard. When it is unclear, the test is on this list.

## Why

`integrity-lens` asked whether a test can fail. Nothing asked whether it was worth keeping, so the only pressure on the suite was upward, and every test is something the owner has to trust and maintain.

A backing comment never writes a file path or a script name, because the runner reads each test file's text, comments included, when it picks what to run.

## What was weighed

- **A test that enforces the naming.** Not taken: it would parse every test and force a retrofit of the whole suite, which is the growth this pushes against. Review checks the rule.
- **A sweep of the tests already there.** Not part of the rule, which looks only at tests a change adds or edits. The owner has asked for a sweep twice since, each as work of its own (see below).

## How this was decided

- **2026-10-10** on #215, with the owner's sign-off that no issue to prune the suite be filed.
- **2026-10-12.** The owner closed #240 as moot. It held the follow-ups: a measure of the rule over the next five pull requests, a tool that breaks code on purpose, to see that a covering test catches it, and forms of the rule for the pact's own text. None was built.
- **2026-10-19.** #272 swept the suite once and cut two tests ([ADR 0093](0093-installs-back-up-what-they-replace.md)).
- **2026-11-26.** PACT-114 cut about 1,000 tests: guards against the owner's own agents and the test machinery, checks on wording and word counts, and planted cases for the workflow files.
- **2026-12-23.** PACT-406 rewrote the page to say what holds.
