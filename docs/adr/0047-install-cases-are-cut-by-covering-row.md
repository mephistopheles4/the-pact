# Install cases are cut by covering row, with no permanent compare

An end-to-end install case is cut only when an in-process row already checks the decision it makes. A row is one bad case in a plain `test()` loop ([ADR 0092](0092-gate-bad-cases-are-plain-test-loops.md)). The cut is proved once, in the change that makes it, by naming the covering row on the issue. No list of cases is kept, and nothing compares the suite before and after.

- **A case may be cut** when a row in `install-core.test.mts`, or in another file that never installs, checks the same decision by its rule id, or by the same pure function's output. The issue names, for each property, the row and the cases it covers.
- **A row may be added** where the decision is already a pure function in one of the installer's modules (`gates/install-*.mts`): one line in its rows, or one assertion. Where it is not, the case stays.
- **A case stays** when:
  - only a whole run can decide it: argument handling as the shell hands it over, staging, the bootstrap, the runner's process, apply-time hashing, links, and git or Node kept out of a folder;
  - it is a happy path;
  - it is the last case that drives one of the install runner's checks to refuse. A row proves the decision, not that `gates/install-run.mts` still calls it, so each call site keeps one case that shows the call is there.
- **A case that checks a refused install wrote nothing** has no rule of its own. It is cut like any other, when a row checks its decision.

## Why

- **A covering row gives the assurance once.** Naming the row for each cut case, at the time of the cut, shows nothing was lost without a list that must be kept for good. The compare that came before cost a line of bookkeeping and a run for every moved case, and caught one thing in its life.
- **A row cannot see wiring.** Cutting every end-to-end case behind one check would let a deleted call to that check pass every test. One kept case per call site closes that.

## Limit

A row says which rule refused, never what reached the disk. Only a whole run shows that a refused install left the home folder, a project or a review folder unchanged, so a cut that takes the last such case loses that check.

## How this was decided

- **2026-10-10** in mephistopheles4/the-pact#189, spec revision 3, S7, signed off by the owner, and built in #210. The owner set a target of 20 to 30 cases left, as an aim and not a done-criterion. The first cut took 43 of 262, and 219 stayed: 128 checked that a refused install wrote nothing, and most of the rest were only a whole run's to decide. The review put back two of the 45 first cut: one for a check the bootstrap makes itself, which no row reaches, and the one that shows the dry run saying the gate changed.
- **2026-11-26.** PACT-114: the owner dropped the rule that a case showing a refused install wrote nothing is never cut.
- **2026-12-23.** PACT-406 rewrote the page to say what holds.
- **2026-12-24.** PACT-451: the install's decisions are in several modules ([ADR 0239](0239-the-installers-decisions-are-cut-by-job.md)).
