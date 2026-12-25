# The installer's decisions are cut by job

PACT-451, the first of two pull requests ([ADR 0239](../adr/0239-the-installers-decisions-are-cut-by-job.md)). `gates/install-core.mts` is cut into eleven modules, one for each job, and keeps what they share. An install does the same as before.

- **Nothing in a function changed.** `node gates/typecheck/same-code.mts` compared all 498 declarations with the ones before the cut. The only difference is that 29 are now exported.
- **Old and new installs were compared** on Windows, macOS and Linux: the files, the printed text and the order of the writes. The comparison ran in CI for this pull request and was taken out in its last commit. It covers installs that succeed, with stand-ins for the agent-identity step, npm and the Windows folder rights. Their own tests cover those, and the unchanged code and the refusal tests cover an install that refuses.
- **What an install copies differs in five places:** the builder kit's copies of `install-core` and the scripts whose comments changed, the kit's page, comments in three of the guard's files, and the record's list of the installer's own files.

## Record

- PACT-451: the plan, the reviews and the Test record.
