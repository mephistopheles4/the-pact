# Scriptorium opens first

PACT-504. The owner wanted the Scriptorium page to be the front page of the setup, with the chat about the page. Only typing `/pact:scriptorium` started it, so a session asked about the setup answered in chat, and even the command opened the page at its sixth step. Now a person who asks in their own words to see or change their setup gets the page first.

- **The lock came off.** `scriptorium` leaves `disable-model-invocation` off, as `banish` and `augur` do, and its description says when to start it. No rule was added to the rules file. The description, 342 characters, is in every session's context.
- **A fresh page each time.** The last saved page can hold old settings, and sending from it would put them back. A render took about 2 seconds on the machine that built this.
- **Looking is the whole job when that is all the person wants.** The lists, checks and save start when they want to change something.
- **A chat answer goes into the file the page is built from,** and the page is built again. The page's own code did not change.
- **Without Grimoire, the system's opener opens the page.** Before, the chat gave only the path.
- **Not proved:** that a model starts the command from a person's own words. No eval ran. The probes in `harnesses/verified.json` show only that each app lists an unlocked command to its model, on Windows.

**Rolling back:** revert the merge and reinstall from the dry run.

## Record

- PACT-504: the spec, its approval and the Test record.
