# Signet's name rows pass a command that only mentions the name

PACT-427. Signet's guard rows on a name (the token variables, signet's folders and store items, its setup, the installed key store and its keyring package) refused any command that held the name, a search or a commit message included. They now refuse a command that uses it.

- **The row says how to read a mention.** Nine rows carry a `mention`. Before such a row matches, the guard leaves out the words that only mention the name: a search pattern, quoted text, the words of `git`, `gh` or a command that prints text and, for the code rows, of one that lists or reads files. The rest is matched as before, so a command the guard doesn't know is still refused.
- **Claude Code's deny rules on the names go.** They match text and can't tell a use from a mention. The next install takes the seven patterns, each for `Bash` and `PowerShell`, out of `settings.json` where the pact recorded them. The `pass-cli` and `op` ones stay.
- **What no longer stands.** With the hook not running, Claude Code refuses only the direct `pass-cli` and `op` calls. Four kinds of use pass with the hook running too: a name reached indirectly, through what a search finds, a pipe, a variable, or a file written and run later; text or code handed to a program the guard doesn't know; what `git`, `gh`, `sed` or a search program does with its own words and values; and the body of a heredoc or here-string. The full list is on PACT-427.
- **No two switches share a deny rule now,** so the install's logic for a shared one is gone.

## Record

- PACT-427: the owner's words, the plan, the review rounds and the Test record.
