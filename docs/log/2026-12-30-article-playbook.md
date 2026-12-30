# 2026-12-30: the Article playbook ships by default (`PACT-513`)

The pact ships a fourth playbook, Article, for an article, essay or longer blog post under its writer's name. Social posts, sales pages and documentation stay out of it.

- **The playbook:** `pact/workflows/article.md` has five stages: Listen, Outline, Draft, React and Publish. Writing starts from the writer's sources. Once they have read a full draft, a comment is a correction, and restarts nothing unless the point itself has changed. An article waits for the writer's yes before it goes live, and so does each cut from a piece that exists.
- **The layout file:** `pact/references/article-layout.md` holds what is needed only when a part isn't working: openings, sections, pictures, pull quotes, endings, and the sources behind each rule.
- **The builder:** a playbook may hold `notes`, Markdown that compiles below its stage table. A person's own playbook can use it too. The other three playbooks compile as before.
- **The check:** a builder file or preset that lists its playbooks and leaves out a shipped one gets a finding, never a refusal.
- **Skills:** the playbook names Compound Writing, Impeccable, `humanizer` and `seo-audit` as optional. Without them, the agent does the step by hand. Compound Writing has no licence file, so none of its text is copied.
- **The table of contents:** the check that long reference docs carry one leaves out `pact/workflows/`, since a session reads a playbook whole ([ADR 0168](../adr/0168-long-docs-carry-a-generated-table-of-contents.md)).
- **The trade-off:** a short playbook over a complete one, because it is read at every article. The rest is in the layout file.
- **The evidence:** a draft was used on two articles by one writer, and corrected by what that showed. No third article was tried before it shipped.
- **Who gets it:** every install, on every app. One whose configuration replaces the `workflow` part gets both files, and no row until the owner adds it.

**Rolling back:** take Article's entry, and any `notes`, out of `builder.json` and your own presets, as [the install guide](../install.md#roll-back-to-an-older-version) says. Then revert the merge and install again. The install backs up and removes both files.

## Record

- Issue: `PACT-513`, with the spec, its review round and the approval
