# The table of contents script gets its own packages

PACT-457. `docs/toc.mjs` loaded its five npm packages from `pact/deps`, so a repo that copied the script had to copy the pact's whole list, 96 packages in all. The owner saw that list arrive in another repo and said it made no sense.

- **The script has a folder.** `docs/toc/` holds the script, its settings, and a package list with only what it loads: five packages, 48 with what they pull in.
- **Node finds the packages.** The script names no folder. A repo with a lockfile at its root adds the five to its own dev packages. One without copies the small list.
- **`pact/deps` is smaller.** The four packages only this script used are gone, which takes the lockfile from 96 packages to 83. No version changed. The next install puts the smaller folder in place.
- **CI covers the new list.** Each gate job installs it before the suite, the audit reads its lockfile, the `gate` job checks its signatures, and Dependabot updates it.
- **Not taken: one built file with the packages inside.** It needs no install in the other repos, but it is over 7,500 lines to review in each copy, and their audits can't see what is in it.
- **An accepted risk moves.** The threat model now lists what the search server trusts in a project's own git folder as accepted (PACT-426).

## Record

- PACT-457: the design, the review and the Test record.
- PACT-426: the owner's decision.
