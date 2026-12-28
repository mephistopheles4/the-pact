# Athanor is a pact tool

PACT-497. The owner asked for athanor as a tool the pact installs like its others, but published on npm. Ticking `athanor` now installs a launcher and one line in the rules file, so a session queues a repo's tests in Docker and several sessions at once don't crash the machine.

- **One more locked package.** Athanor 0.6.0 joins `pact/deps`, with the same lock, hash and signature check as the rest. It skips the 7-day wait, at the owner's word, because the owner publishes it: that gives up a week to notice a bad release if the npm account were taken over. Every other package still waits. Everyone who installs the pact gets its files, about 330 KB with no dependencies, and the next install needs `--fetch` once. Unticked, nothing loads or names them. Fetching it only when ticked needs a second lock, which is kept for the first tool from someone else.
- **The launcher starts it by path,** because the package exports its library and not its program. An athanor the person already has is left alone.
- **Too slow or too big stays in athanor.** Only Docker off and exit 125 send a run to the machine. Repeating an oversized run there is the crash this prevents.
- **It is no protection.** A repo's settings can give its container anything `docker run` can, folders of the machine and full rights over it included, and the container has the network. The dry run and the threat model say so, and no check follows from it.

**Rolling back:** untick it and install, then revert the merge.

## Record

- PACT-497: the spec, its approval, the builder's notes and the Test record.
