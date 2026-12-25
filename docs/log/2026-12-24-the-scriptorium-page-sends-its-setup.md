# The Scriptorium page sends its setup to the agent

PACT-154, the pact's half ([ADR 0240](../adr/0240-the-scriptorium-page-sends-its-setup-to-the-agent.md)). Export, Save to a folder and the downloads are gone. One button, Send to your agent, sends the setup to the chat or copies it, and `builder/save.mts` writes it.

- **The merge moved as it was,** to `builder/save-core.mts`, which the page and the script share. The old page's save and the new script were compared once by hand, over 5,292 saves: nine starting folders and eleven changes, alone and in pairs, some with the folder edited in between. The files were the same, the warnings said the same (two now name the Scriptorium page where they said "this page"), and both refused the same 1,915. The old side was a copy of the old save's steps around the old page's own functions.
- **The command file changed.** `/pact:scriptorium` opens the page where a tool can, saves a setup that arrives, and waits for a yes before each agent file and before an install.
- **Each switch on the canvas has its own name.** Many shared one name, "skill on or off", which a screen reader and an agent could not tell apart.
- **The real apps are untried.** The page's link to a chat was tested with a stand-in. Copying needs no other program.

## Record

- PACT-154 (Linear): the plan, the reviews and the Test record.
