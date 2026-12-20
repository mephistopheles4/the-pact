# 2026-12-20: Antigravity lenses lose MCP (PACT-348)

PACT-340's probe (`docs/log/2026-12-20-antigravity-limits-re-verified.md`,
row agy-tool-limits; agy 1.6.1, Windows, a throwaway home and a local MCP server)
found that an Antigravity agent file's `tools:` list does not remove
`call_mcp_tool`, `list_resources`, `read_resource`, `send_message` or
`manage_task`; `tools: []` leaves them too. Through `call_mcp_tool` a lens with
data-lens's tool list wrote a file. `inheritMcp: false` removed `call_mcp_tool`,
and the write failed; `excludeDefaultComponents: true` changed nothing.
Whether `inheritMcp: false` also removes `list_resources` and `read_resource`
was not checked, and the control was seen on Windows and the CLI alone.

The change:

- `gate/harness-render.mjs` adds `inheritMcp: false` to the frontmatter of every
  Antigravity agent but behaviour-lens, whose browser checks run through MCP
  (PACT-282). scout, read-only by design, loses it too (lead's decision 569).
- `gate/tests/harness-render.test.mjs` checks each real agent: every one but
  behaviour-lens carries the line, behaviour-lens does not. With the
  line's render turned off, that test and the exact data-lens render fail.
- The threat model's lens-reach entry, `harnesses/verified.json`'s
  `antigravity.tool-limits` and install.md's "What Antigravity doesn't do"
  say the control holds (done on top of PACT-340's #939, which rewrites them).

Spec change (lead's decision 579, flagged for the owner): seam A refused
every bare YAML boolean, so `gate/seam-a-core.mjs` now takes exactly
`inheritMcp: false` in `rendered/<harness>/agents/*.md`. Any harness folder is
allowed, because a harness the owner describes in the antigravity-md format
renders under its own id (adversarial-lens F1). A quoted "false" was never
probed, and Antigravity might read it as true. A seam A test shows the
exception passes there, and that any other bare boolean, key or spacing, and
the line in a source agent, still fail. With the exception widened to every
file, the test failed.

Other harnesses: a Claude Code agent with a `tools:` allowlist gets no MCP tool
it doesn't list, so each lens but behaviour-lens (which inherits through
`disallowedTools`) has none. Codex is PACT-344's.
