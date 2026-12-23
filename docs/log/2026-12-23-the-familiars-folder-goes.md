# The familiars folder goes

PACT-394. `familiars/` held the agents' contracts until they were retired on 2026-11-03, and only a `.gitkeep` after that. The owner asked whether to delete it, and said yes to taking the installer's and the checks' leftover code with it.

- **The installer** (`gate/install.mjs`, `gate/install-core.mjs`) no longer stages the folder or skips its files in the copy set.
- **Seam A** (`gate/seam-a-core.mjs`) no longer walks it. With one folder left in that loop, the test for which folder a file is in went too, so most of the diff there is indentation.
- **A file put there now** is ignored, where some used to refuse the install: [ADR 0230](../adr/0230-the-familiars-folder-goes.md).
- **Tests.** Five seam A tests, a planted contract in the install smoke test and the helper that wrote it are gone. Two assertions are new: neither the install's filter nor the bootstrap's stages a file under `familiars/`.

## Record

- PACT-394: the spec, its review round, the Test record and the list of what else sits unused.
