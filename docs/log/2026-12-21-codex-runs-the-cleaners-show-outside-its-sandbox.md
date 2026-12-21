# 2026-12-21: Codex runs the cleaner's show outside its sandbox (`PACT-350`)

The rules tell a session to remove worktrees only through the cleaner, starting with `show`. Inside Codex's sandbox `show` was always unavailable, because the cleaner makes its run folders and writes its show list in the home folder, which the sandbox keeps read-only.

- **The rule.** While the cleaner is on and Codex is installed to, the install writes `~/.codex/rules/pact-cleaner.rules`, which allows `show` alone. `remove` has no rule. The file goes when the cleaner goes off or Codex is taken out.
- **A literal path.** Codex's shell parser (source at `rust-v0.173.0`) reads no word holding `~` or `$`, so a rule written with either never matches a real command. The rule and Codex's rendered rules line name the cleaner by its literal path, as Antigravity's line already did.
- **The way out.** When the cleaner can't make its run folder, a `NEXT:` line says to run the command outside the sandbox.
- **What `show` can start.** Tests on the code as it stood ran three programs a repository's own config named: a filter, a filter in a submodule's config, and `core.sshCommand` on a partial clone's fetch. A check before `git status` was designed and not built: it would hold back every worktree of a repository with its own filter, such as git-crypt's, in every harness, and a process that rewrites the config between the check and `git status` would still get past it.
- **Accepted.** The lead session accepted that path on the owner's earlier yes, and the threat model names it. The lead had asked: "Should I go with option 1 and let the cleaner's show command run outside Codex's sandbox without asking you each time?" The owner answered: "yup go with that". Later, after the lead told them what `show` can run, the owner said: "I don't understand why you're making a big deal out of this."
- **Not tested:** a real Codex session, on any OS. `codex execpolicy check` on codex-cli 0.173.0 allowed `show` and matched nothing for `remove`.

## Record

- Issue: `PACT-350`. Its comments hold the spec, the approval, the two build findings and the spec change that was not built.
