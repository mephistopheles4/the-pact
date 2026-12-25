# The install runner is a list of stages

PACT-451, the second of two pull requests ([ADR 0239](../adr/0239-the-installers-decisions-are-cut-by-job.md)). `main()` in `gates/install-run.mts` was one function of about 1,080 lines. It is now a list of calls to named stages, each under 200 lines, in the order the code ran before. An install does the same as before.

- **The lines moved as they were.** What is new is each stage's list of what it takes and returns. Seven values the writes keep up to date are now one object, `disk`, which the record is written from.
- **Old and new installs were compared** on Windows, macOS and Linux: the files, the printed text and the order of the writes, with no difference allowed. The comparison ran in CI for this pull request and was taken out in its last commit. It used stand-ins for the agent-identity step, npm and the Windows folder rights.
- **Two faults at once** gave the same refusal as before, for each pair of neighbouring stages that can refuse and that a test can set up.
- **`gates/typecheck/same-code.mts` is gone,** with its test. It compared a script that moved to TypeScript with its old version, and could not follow code from one function into several.

## Record

- PACT-451: the plan, the reviews and the Test record.
