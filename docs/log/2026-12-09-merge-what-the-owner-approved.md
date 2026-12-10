# No rule pins a merge

PACT-249. The rules line "Pin a merge to its reviewed head." sent every merge from main and every test-only fix back for re-approval. A merge already needs the owner's code-owner approval, so the line is gone, with no rule in its place: a session judges a merge itself.

- `pact/rules.md` drops the sentence, as does the frozen copy in `gate/tests/fixtures/claude-bytes/rules.md`; `builder/scriptorium.html` is rebuilt.
- `gate/tests/builder-install.test.mjs` now checks that the installed rules no longer hold it.
