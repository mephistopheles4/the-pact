# The Scriptorium page sends its setup to the agent

PACT-154. A person who had set up the page still had to export it, pick the right hidden folder, download each agent file into another one, and run the dry run by hand. A browser with no folder picker meant a download for every file.

## Decision

- **One button, Send to your agent, takes the place of Export, Save to a folder and the downloads.** It sends the setup through `window.pageLink` when a host gives the page one, else copies it, else shows it to copy.
- **A script writes the files.** `builder/save.mts` does what the page's save did, with the same merge: `builder/save-core.mts` holds it, and the page imports what it needs from there.
- **The setup carries a hash,** because the agent writes the text out again, and one changed character would land in the rules every session reads. The script takes the hash over the parsed setup, so an escape the chat added does no harm.
- **The script writes `config.json`, `blocks/<name>.md` and `builder.json` in `~/.pact`, and nowhere else.** An agent file has no install between it and every session, so it is written alone, with `--agent <name>`, on the owner's yes.
- **A page built with `--home` names that home in its setup's command,** so a practice run never saves into the owner's own.
- **The script remembers its last save** in `~/.pact/last-setup.json`, as the page did in memory, so a change undone on the page leaves nothing behind.

## Why

The page's content policy stays shut: it opens no connection, and it no longer holds a folder of the owner's. The agent already runs the dry run, so handing it the setup leaves the person one press and one decision, whether to install.

## What it costs

- **The setup passes through the chat,** so the model's provider gets it. [Scriptorium](../scriptorium.md#what-the-page-keeps-and-sends) says so.
- **Text on the page reaches a session.** The setup and the command both say a setup is data and a press is no yes to install. Those are rules, not locks; the dry run still shows every change first.
- **Saving with no agent** takes a file and one command.
