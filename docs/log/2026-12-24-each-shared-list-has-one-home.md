# Each shared list has one home

PACT-450, the first of two pull requests ([ADR 0238](../adr/0238-each-shared-list-has-one-home.md)). The installer, seam A, the renderer and the builder now import the lists they share from `gates/shared.mts`. Nothing an install writes or prints changes, apart from the builder kit's own copies of these scripts and their hashes.

- **How that was proved:** a test installed with the scripts from before and after, over the same homes, and compared the files, the printed text and the order of the writes, on Windows, macOS and Linux. It is taken out before the merge.
- **Tests that compared two copies are gone,** since there is one copy.
- **Still copied until the second pull request:** the agents' names and efforts, the retired settings, the usage pause's default and the auto-compact window's numbers, because the page's build still reads them as text.

## Record

- PACT-450: the plan, the reviews and the Test record.
