# The pact is not designed around mise

No pact rule rests on mise any more and no doc recommends it, and the threat model no longer claims that an install's apply waits for the owner's word. [ADR 0199](../adr/0199-the-pact-is-not-designed-around-mise.md) holds the owner's words, the decision and what stays.

- `pact/rules.md`: the Easy asks rule's "never easy" list drops `mise trust`. An install's apply stays on it.
- `docs/threat-model.md`: an apply is a checkpoint and never an easy ask. The claims that it, or `mise trust`, waits for the owner's word are gone from the rules the boundaries rest on and from the class "A session takes checkpoints alone", which `docs/threat-entries.json` follows. So are the lines that leaned on the owner approving an apply.
- `CONTEXT.md`, `docs/rule-reasons.md`, `docs/install.md` and `docs/coverage.md` drop the word, and `docs/agents/gate-tests.md` drops the install command.
- `pact/commands/help.md` and the website's page on your own pact say a workflow edit takes effect after an install's dry run and apply, with no go-ahead named.
- The guard, the athanor hook and the tests are unchanged.

The mismatch came from spec 0014, which recorded it as open for the owner. It was found again while auditing the old specs (PACT-269).

**Rolling back:** revert the merge commit, then dry run and apply; on drift or the behind warning, stop and ask.

## Record

- The pull request that carries this log: its body, and the Test round comment with both lens reports. No issue was filed for it.
- PACT-269: the audit of the old specs that found the mismatch.
