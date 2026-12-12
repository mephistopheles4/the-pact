# 2026-12-05: the cleaner removes pnpm worktrees and says why git refused (`PACT-170`)

The cleaner kept every finished worktree that ran `pnpm install`, because its links read as "holds a link". In one repository, it also answered "git refused it" with no reason.

- **Package links:** a link below `node_modules` that leads inside the worktree no longer keeps it. `remove` unlinks each one, never what it points to, then removes the worktree. A link that leaves the worktree, a link outside `node_modules`, a link named `.git`, and any link with `--recoverable` still keep it. [Spec 0025](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0025-cleaner-package-links.md), [ADR 0187](../adr/0187-the-cleaner-removes-package-links-and-shows-gits-reason.md).
- **Submodules:** a worktree git won't remove without `--force` because of a submodule is now kept at `show`, with the hand steps printed. That was the "git refused it" case.
- **git's reason:** on a refusal, `remove` prints `git said:` and git's own last line, made safe to show.
- **For the owner:** after the install, run `show` on the stuck pnpm worktrees in the stacks repository. They should get tags. In aymandiab.com, inner-creature-37 should show the submodule keep. Removing it stays your hand step.

**Rolling back:** revert the merge and install. No state is kept, and a worktree it removed is gone either way.

## Record

- Issue: `PACT-170`
- Spec, its review rounds and the Test record: comments on `PACT-170`
