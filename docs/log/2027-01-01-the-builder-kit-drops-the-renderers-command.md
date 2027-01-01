# 2027-01-01: the builder kit drops the renderer's command (`PACT-517`)

The builder behind `/scriptorium` used to start the renderer as a program. It now calls the renderer's check in its own process, so the installed kit held a file nothing runs.

- **The kit** no longer holds `gates/render.mjs`. The next install deletes it from `~/.pact/builder/`, as it does any kit file that no longer ships. The install never ran that copy: it calls the renderer's check in its own process.
- **What a person sees** does not change: `/scriptorium` gives the same page and the same refusals.
- **A new test** fails if the writer that replaces the installed files stops flushing them to disk first. Without the flush, a power cut just after an install could leave a file empty. Until now only the backup's flush had a test.
- **Left as it was:** the install tests still flush. In CI on Windows, flushing takes 8 of the 271 seconds of `guard-install.test.mts`, counted in the test's own process, so skipping it there would save little.

**Rolling back:** revert the merge and install.

## Record

- Issue: `PACT-517`, which stays open. The decisions, the Test rounds and the measurements are on it.
