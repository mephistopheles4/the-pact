# review.md holds only how a session talks to its lens reviewers

PACT-335. The owner said the review file "is supposed to be how we communicate between the session and its lens reviewers", and that it had become "scope creep to everything about pull requests". The text was moved word for word: PACT-34 found that rewritten rule files regrow.

- **`pact/review.md`** keeps what a lens is handed, the report template, how the session settles what a lens sends back, and the Lens dispositions. Its first line now says what the file is for. The tree check moved word for word to `pact/tree-check.md`, installed beside it, and review.md keeps one line saying to run it on Codex (decision 541); PACT-344's read-only Codex lens sessions will retire that file and its rule.
- **`pact/posting.md`** is new and installs to `~/.pact/posting.md`, beside the review file. It holds the coverage hint, the review and status comments, Diagrams, and all of Posting. The rules file's pointers to the Posting section, and the line that says what to read before you post, now name it. One sentence of The poster was dropped: the one about how to edit the status comment, which the poster's `edit/unsigned` refusal already enforces.
- **`pact/references/threat-model.md`** holds the threat-model section, now a lens reference that `adversarial-lens` and `data-lens` always get. If it is missing, the security pair stops instead of running without it. The session reads it before it sorts a finding as security.
- **Stacking** moved to `docs/agents/issue-tracker.md` as The commands, because the owner called it a repo convention. The lines that guide already held were dropped. The rest moved: Never bypass a ruleset, and that approval carries to the rebased heads.
- **`AGENTS.md`** gains a line that holds later additions to review.md to the purpose its opening sentence states. Probe 1 now names the posting procedure.

## Record

- PACT-335 (Linear): the spec is the document on the item, and its comments hold the Design rounds and the owner's and oracle's rulings on the table (lead decisions 538 and 539).
