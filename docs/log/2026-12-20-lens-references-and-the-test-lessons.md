# Lenses get reference files, and the test lessons are the first

PACT-331, ticket T1 of PACT-330. Lenses drew only on what the model already knew, and the test lessons grimoire learned over about 25 flaky-test tickets (GRIM-527) lived only in grimoire.

- **References.** `pact/references/<topic>.md` installs to `~/.pact/references/<topic>.md`, dry-run listed, recorded and backed up as playbooks are. A topic is named as a playbook's id is, and the folder holds at most 24 files; seam A fails a nested path (`reference-path`), a bad or reserved name (`reference-file-name`) and a 25th file (`reference-count`), and the install refuses on its verdict with its `NEXT:` line. A live file the record does not list refuses, as under `.pact/workflows/`. References are not in the builder kit.
- **Each reference opens with its source:** an outside standard, or the tickets of failures that happened here, never a checklist written from memory, which PACT-76 found carries the model's own bias.
- **Handing them.** `pact/review.md`'s Running a lens copies into a lens's inputs each reference its file lists under `References`, and each the project's Review rules name for it, as at the base. The lens reads one only when its condition fits and names which it read. A reference adds questions and never clears a finding.
- **`tests.md`** holds GRIM-527's lessons on timing and clocks, processes and platforms, concurrency, dodged guards and test design, and the ordered alternatives to a sleep, language-neutral, each with its ticket ids where the source names them; grimoire's file and helper names are left out.
- **integrity-lens** lists `tests.md` and reports a test that can flake: one that races a clock or does real work a fake should do.
- **The Build stage's test-first step** reads `at every tier; read ~/.pact/references/tests.md before writing a test` in the five presets that hold one (`level-3-matt-pocock` names it `tdd`), so the default configuration and the Scriptorium page carry it. The shipped `pact/workflows/software-delivery.md` has no skills column, so it is unchanged; the installed playbook is rendered from the default configuration.
- **Not here:** the rules file, banish and reader-lens (T2), and the threat-modelling references (T3).

## Record

- PACT-331 (Linear): the build and Test records are comments on the issue; the spec is the document on PACT-330.
