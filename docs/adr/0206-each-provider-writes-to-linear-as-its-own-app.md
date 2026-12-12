# Each provider writes to Linear as its own app

PACT-32. This gathers the reasons and the rejected options of spec [0033](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0033-linear-app-identity.md), which the repo no longer holds (PACT-269). How it works today is in [linear-app](../linear-app.md).

## Decision

- **Each provider has its own Linear app,** and its token comes from the client-credentials grant, with the client's secret read through signet.
- **The tool only connects.** What a session reads or writes on Linear is the harness's business.
- **`setup` writes the harness entries, not the install.** A server entry runs a program, and the pact's own check refuses `mcpServers` in what it installs.
- **No guard or deny rule stands before the tool.** Who reaches Linear is controlled in Linear, by the owner's word.

## Why

Comments and issues then show who wrote them. Linear's tokens for the same scopes live side by side, so each mint revokes the one it replaces, and only rotating the client's secret cuts them all off.

## What was weighed

- **The harness's own sign-in window.** Not taken: it authorises as the person who clicks, so every session writes as the owner.
- **A personal API key.** Not taken, for the same reason.
- **The authorization-code flow with `actor=app`.** Not taken: the same identity, plus a browser and a refresh token to keep.
- **Linear's read-only endpoint.** Not taken: sessions must post and move states.
- **Linear's Agents API.** Not taken: it is for agents started inside Linear.
- **Scopes that only create.** Not taken: they can't set an assignee or a state.
- **A token in an environment variable.** Not taken: every program the harness starts would inherit it.
- **Minting by hand in the owner's terminal.** Not taken: sessions would wait on the owner every 30 days.
