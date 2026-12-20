# augur finds repeated mistake classes at Maintain

PACT-343. The owner asked for a command of our own, placed the way banish is (a default command, in the workflow table and in Scriptorium), after PACT-342's trial of pstack's `correct` over this repo.

- **The command.** `pact/commands/augur.md` reads the last month of commits, reverts, review comments and the project's tracker, groups repeated mistakes into classes (a class counts once it has happened twice), picks for each the highest level that would make it impossible, with docs last, and says why no higher level works. It changes and commits nothing. It lists subtractions first, files at most two Plan items as the Posting section says, and lists the rest for the owner.
- **From `correct`.** It keeps the meaning of pstack's `correct` (a class counts once it has happened twice; levels from architecture to docs last; why no higher level works), in the pact's own words, with a one-line credit and no licence text (decision 533). Its "Fix and prove" commits and its rule table are left out.
- **Locked, and a default.** It keeps `disable-model-invocation: true`, so only the owner can start it on every harness (Codex through its policy file, Antigravity through the switch in its skill); it installs by default and `commandsOff: ["augur"]` turns it off.
- **The Maintain step.** The four presets with a Maintain stage offer `/pact:augur` after a change ships; the default configuration and the Scriptorium page carry it.
- **Threat model.** A line under `A session takes checkpoints alone` says augur reads text others wrote, as evidence only.
- **Your configuration.** A preset change does not reach `~/.pact/builder.json`: add the augur step to Maintain in Scriptorium.

## Record

- PACT-343 (Linear): the spec is the document on the issue; the lead approved it as decision 528.
- PACT-343, comment "Design: spec round 1 (spec pair), and Build done: draft PR #933" (8869a312), with the spec pair's reports word for word.
- PACT-343, comment "Test round 1 on dcce8d42, fixes on 047a3434 (final)" (575699d8), with the QA and standards pairs' reports word for word and CI run 50648107185.
- PACT-342 (Linear): the trial report and its addendum, the evidence for the design.
