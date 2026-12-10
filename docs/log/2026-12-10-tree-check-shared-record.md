# The tree check stops counting other work trees' git activity

**2026-12-10.** PACT-256, from the guard audit (GRIM-401, item 5). The owner approved the plan through the lead. It loosens a control (spec 0007 S2 item 77).

## What changed

- `pact/review.md`'s tree check hashed the shared git folder's config, refs, packed refs and stash log into its whole record. With members in parallel worktrees of one checkout, another member's push, new branch or upstream setting made a pass inconclusive though the member's own tree was untouched, and leads were overriding the check.
- From the shared git folder, the whole record now keeps the hooks, `info`, this work tree's branch tip and `branch.<name>.*` config, and each config key that makes git run a program (`core.hooksPath`, `core.fsmonitor`, `core.sshCommand`, `filter.*`, `diff.*.textconv`, `merge.*.driver`, `alias.*`, `include*`, and the pager, editor, credential, gpg, difftool, mergetool and remote upload/receive-pack keys).
- The rest goes in a `shared record` line, printed before the whole record. A difference there alone is reported in one line, and the pass stands.

## Left open

- A lens that makes or moves another branch, or a tag, is seen only in the shared record.
- A config key that runs a program but is not on the list is seen only in the shared record.
