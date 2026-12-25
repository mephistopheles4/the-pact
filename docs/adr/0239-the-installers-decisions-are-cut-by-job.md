# The installer's decisions are cut by job

PACT-451. `gates/install-core.mts` held every decision the install makes, about 5,000 lines in one file. To change how Codex's config is merged, you had to find it among the hooks, the backups and the settings.

## Decision

- **One module for each job,** beside the core:

  | Module | What it decides |
  | --- | --- |
  | `gates/install-request.mts` | what was asked, and of which commit |
  | `gates/install-renders.mts` | what the renderer reported, and the configuration against the record |
  | `gates/install-files.mts` | which file goes where, and what is kept or deleted |
  | `gates/install-json.mts` | how settings JSON is read and written exactly |
  | `gates/install-settings.mts` | the merge into `settings.json` |
  | `gates/install-hooks.mts` | the pact's hooks and the status line |
  | `gates/install-guard.mts` | the guard's hook in every harness |
  | `gates/install-identity-core.mts` | the agent-identity step |
  | `gates/install-codex.mts` | Codex's files |
  | `gates/install-antigravity.mts` | Antigravity's files |
  | `gates/install-backup.mts` | the backup and its prune |
  | `gates/install-list.mts` | the one list of the files an apply changes, which the backup and the final check read ([ADR 0242](0242-one-list-of-the-files-an-apply-changes.md)) |

- **`gates/install-core.mts` keeps what they share:** the paths, the guard's rules, the refusals and their next steps, printing, and the install record. The size limits and a few settings lists stay with them, though one module uses each. It imports none of the modules, and no two modules import each other, directly or through a third.
- **An importer names the module.** The runner calls `codexPart.X`, so a call says which job it belongs to. The core passes nothing on for a module.
- **The modules make decisions only.** They read and write nothing, and nothing runs when one is imported, as [ADR 0039](0039-the-install-is-a-node-bootstrap-and-a-staged-runner.md) says of the core.
- **The runner is a list of stages.** `main()` in `gates/install-run.mts` only calls them, in order:

  | Stage | What it does |
  | --- | --- |
  | `openRun` | the arguments, the home folder, and where the release comes from |
  | `readSource` | the commit's staged files against its tree, the plain copy, the record, the gate's fingerprints, Node, the packages |
  | `runChecks` | the configuration, the render, what is switched on for which harness, seam A, the overlay, the warnings |
  | `installProject` | a project install, which ends here |
  | `planHome` | what a home install will change, in six parts: files, identity, Antigravity, settings, Codex, hooks; then the list of the files they change |
  | `report` | the plan as text, for a dry run and an apply, the gate block last |
  | `bind` | the review output and the end of a dry run; for an apply, its checks and the backup |
  | `applyHome` | the writes, with the record written after each change it lists |
  | `finish` | the read-back, the prune and the result |

  A stage takes what the ones before it returned and names each value it uses. The order is part of what the install promises: when two things are wrong, the earlier stage's refusal is the one you see, and in a home install no stage before `applyHome` changes an installed file.
- **The builder kit still holds the core alone.** The page's build needs only what the core keeps, so [ADR 0070](0070-the-builder-is-part-of-the-pact.md)'s kit gains no file.
- **A test finds a text in whichever module holds it.** `moduleFiles(..., 'install')` lists every install file, and the check that each refusal names its way out reads that list, so that check reads a new module by itself. Add a new module to `gates/tests/install-modules.mts` and to the file list in `install-smoke.test.mts`.

This amends [ADR 0032](0032-gate-modules-split-into-a-core-and-a-thin-wrapper.md) and [ADR 0039](0039-the-install-is-a-node-bootstrap-and-a-staged-runner.md), which named one file.

## What it costs

- **Long lists of names.** `applyHome` takes over 70 values, because the plan has that many parts. The type check fails on a name no earlier stage returned.
- **More exports.** 29 declarations that were private to the one file are exported now, because another module uses them.

## How this was decided

- **2026-12-24.** PACT-451, in two pull requests: the modules, then the runner's stages.
- **2026-12-25.** PACT-470: `install-list.mts` joins the modules ([ADR 0242](0242-one-list-of-the-files-an-apply-changes.md)).
