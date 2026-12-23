# The familiars folder goes

PACT-394. Amends [ADR 0135](0135-each-lens-is-its-question-and-report-shape.md), which kept `familiars/` with its `.gitkeep` and rejected removing it "for now".

## Decision

- **The folder is deleted,** with its handling in the installer and in seam A, and the tests that existed only for it.
- **A file put under `familiars/` is ignored.** The install doesn't stage it, seam A doesn't read it, and it never reaches a home folder. It is treated like a file under `docs/`.
- **Nothing refuses the name.** A check for a folder nothing reads would keep the code this removes.

## Why

The folder held the agents' contracts until ADR 0135 retired them, and has been empty since 2026-11-03. The owner, on 2026-12-23: "The familiars folder in the pact has been empty for a while, should we just completely delete it?", and, once told the leftover code would go with it, "Yeah, go ahead and start it, please".

ADR 0135 held back because this loosens seam A's checks. It does: seam A refused a subfolder there, or a file that was not a contract, a practice test or `.gitkeep`, and the install refused an unsafe path or a file mode other than 100644. Those checks protected no installed file. The copy set never took anything from `familiars/`, so what they refused could not have been installed.

## What it costs

- An agent file put in `familiars/` by mistake no longer stops the install. It is left out without a message.
- A clone that keeps its own untracked files in `familiars/` still has the folder after an update, and the dry run counts them among the uncommitted paths.

Installs and rollbacks are otherwise unchanged. No home folder or install record ever named the folder, and an older commit's installer reads that commit's own copy of it.
