# 2026-12-04: project setup is offered once (`PACT-162`, second of four)

In a git repository with no threat model and no "Business drivers", the first session a person starts says in one line that `/pact:inscribe` sets a project up. It first adds `offered <repository>` to `~/.pact/projects.txt`, and any line for the repository there silences the offer.

- **Where the text lives:** the paragraph is a template in `gate/render-core.mjs`, and `pact/rules.md` holds an empty part for it, as for the pact tools. Any configuration fills the part, the pact's default one included. The cloud copy renders with none, so it never carries the offer.
- **Off:** `"setup-offer": false` in `settings`, the switch under "Project setup" in Scriptorium's Settings, or `inscribe` in `commandsOff`. A project's configuration can't set it.
- **First install:** an apply with no earlier install record names the command just before its result line.
- **Length:** the paragraph is much shorter than the spec's draft, to keep each app's rules under the 14,000 bytes the gate's tests hold them to; Antigravity's are the longest, at 13,996. It names `/pact:inscribe` only, so Codex and Antigravity users read `pact-inscribe` from their own command list. A shorter wording that said "then say in one line" was tried and dropped: two of three first sessions wrote the line and gave no offer.
- **Live runs:** Claude Code, Codex and Antigravity each made the offer in a first session, then stayed silent in a second session, a new worktree and a clone with the other address form. In Claude Code there was also no offer with a threat model, after `never`, or from a subagent.

**Rolling back:** take `setup-offer` out of `~/.pact/config.json` first, since an older pact refuses it. Then revert the merge, rerun `node builder/default-config.mjs`, `node builder/build.mjs` and `node cloud-sessions/gen.mjs`, and reinstall from the dry run. `~/.pact/projects.txt` stays, and is yours to delete.

## Record

- Issue: `PACT-162`
- Spec: [0023](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0023-project-setup-and-guard-audit.md)
- The live runs and the Test round: comments on `PACT-162`
