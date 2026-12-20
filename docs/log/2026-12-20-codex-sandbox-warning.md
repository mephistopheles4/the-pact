# The dry run warns where Codex's sandbox can't start

PACT-353, ticket T2 of PACT-344. A Codex lens now runs as its own `codex exec --sandbox read-only`, which the owner approves each time. On Ubuntu 24.04 and later, unprivileged user namespaces are restricted by default, and Codex's sandbox can't start there unless the system `bwrap` has an AppArmor profile (PACT-344's CI probes P9 and P10).

- **The warning.** With Codex taken, on Linux, the dry run reads `kernel.apparmor_restrict_unprivileged_userns`. If it is 1 and no `bwrap` profile is loaded or in `/etc/apparmor.d/`, the dry run warns and names the three `sudo` commands that give `bwrap` its profile. The install runs none of them, and the warning says never to turn the restriction off.
- **Unreadable is not loaded.** The kernel's profile list is root-only on most hosts. When it can't be read, the profile file in `/etc/apparmor.d/` stands in.
- **Left to T3.** The profile names (`bwrap`, `unpriv_bwrap`, `bwrap-userns-restrict`) are taken from memory, and T3's Linux probe confirms them. Retiring `~/.pact/tree-check.md` moves to T3, with the tree check's deletion, since the repo still ships the file until then.
- **Not built.** The allow rule `pact-lens.rules`, since the owner chose a prompt each time (decision 618).
