# 2026-12-24: Antigravity's read-only agents search through the pact's own server (`PACT-368`)

Antigravity's command line gives a subagent no tool to list or search files. It takes the names `find_by_name`, `grep_search` and `read_url_content` in an agent's file and gives the agent nothing for them, so `scout` and seven lenses could read only files they could name.

- **The change.** Each of those eight agents' files now starts `~/.pact/tools/search-mcp.mjs` as an MCP server of its own, `pact-search`, with two tools, `grep` and `glob`. git does the searching. They keep `inheritMcp: false` and get no shell.
- **`behaviour-lens` doesn't get it.** The approved spec gave it the server too. On agy 1.6.3 an agent with servers of its own and no `inheritMcp` line loses the session's, which its browser checks need. It searches from its shell instead. The lead chose this over an exception in the install's check (decision 1321).
- **A smaller package.** The spec named `@modelcontextprotocol/sdk`, which brings 91 packages, a web server among them. The publisher's current line splits it: `@modelcontextprotocol/server` brings four, itself included (decision 1330).
- **Folders asked for at each call.** Asked right after a start, Antigravity sometimes names no open folder yet: two of seven answers were empty.
- **No link is followed.** The spec took it that git skips links. On Windows, git follows a folder junction, and it returned a file from outside the folder searched. So a path is checked by its text before it is read, and a path or a result reached through a link is left out. git lists the files outside a repository too, in place of the spec's Node glob, so `.gitignore` holds there.
- **git's own program.** On Windows, the `git` on `PATH` can be a launcher. Stopping it left the git it had started running, so the server starts the one in the folder `git --exec-path` names.

## Probes

agy 1.6.3 on Windows 11, headless (`agy -p`) on `gemini-4-hydrogen-low`, each case in a fresh throwaway home (`USERPROFILE` and `HOME`) and a scratch git repo. No credential was copied. Each home held a second MCP server in the session's own configuration, to see which agents reach it.

| Agent | Runs | Tools it listed | Result |
| --- | --- | --- | --- |
| `scout`'s old tools line, before the change | 1 | `read_file`, `send_message`, `list_resources`, `read_resource`, `manage_task` | No search |
| A stand-in, `mcpServers` with no `inheritMcp` line | 2 | The first five and `call_mcp_tool` | Its own server only; the session's was gone |
| `scout` and `data-lens`, as rendered | 1 each | The same six | Found a known word and listed files, with no prompt; the session's server was refused |
| `adversarial-lens`, as rendered | 1 | The same six and `search_web` | The same |
| `behaviour-lens`, as rendered | 1 | The same six and `run_command` | Found the word from its shell, and called the session's server |

## Not checked

- agy on macOS and Linux. The server's own tests run on all three systems in CI.
- Antigravity's app and editor. The agents' files now say `read_file`, the name the command line gives, in place of the documented `view_file`.
- The five other lenses, live. Their files are rendered by the same code, and a test holds each one's tools and server.

## Record

- Issue: `PACT-368`. Its comments hold the spec's approval and the changes to it.
