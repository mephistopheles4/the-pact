# The rules file drops the setup offer and two repeated sentences

PACT-375, first pull request. The lead showed the owner four spots in the rules file that repeat or explain the pact itself, and the owner chose to cut all four. This change cuts three; the tier table's Plan and Build columns wait, because Brigade reads them.

- `pact/rules.md`: the `setup-offer` part is gone, and "Pick a playbook" ends at the inline stage table. The Scriptorium pointer and the line saying which sections hold in every workflow are out.
- `gate/render-core.mjs`, `gate/install-core.mjs`: `setup-offer` joins `checkpoint-stops` as a retired setting, so a saved configuration that holds it installs with a WARN in its own words. The install's closing line no longer depends on it.
- `builder/`: the Project setup switch is gone from Settings. A builder file's note names only the retired settings that file sets.
- `pact/commands/inscribe.md`: setup no longer writes `~/.pact/projects.txt`. A file already there stays.
- Checked before the shared-rules line left: the three shipped playbooks open with it, and so does every playbook Scriptorium compiles.
- [ADR 0223](../adr/0223-the-pact-no-longer-offers-project-setup.md) supersedes ADR 0210.

## Record

- Issue: PACT-375, with the owner's words and the review records.
