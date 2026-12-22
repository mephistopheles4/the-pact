# Antigravity allow rules accept parentheses inside quotes (PACT-372)

Date: 2026-12-22
Environment: Antigravity CLI `agy 1.6.1`, Windows (`command(regex:^...$)` in `~/.gemini/antigravity-cli/settings.json` and `command(unsandboxed(regex:^...$))` in `~/.gemini/config/config.json`).

## Why

- The Antigravity `gh`, `git`, and `poster.mjs` allow rules excluded `(` and `)` everywhere, so a single unchained command such as `gh pr create --title "feat(GRIM-585): show live now line"` still prompted the owner even though it was not chained.
- This loosens an allow rule, which is a spec change under `AGENTS.md`. The owner approved it in chat on 2026-12-22 (`"Fix it"`).

## Change

- `gate/install-core.mjs`: replaced the flat `[^;&|\`$()<>\\r\\n]+` tail in `GRANT_TAIL`, `GRANT_OLD_TAIL`, `GRANT_GIT_TAIL`, and `GRANT_OLD_GIT_TAIL` with a plain LL(1) alternation (`GRANT_ARG_BODY`, no lookahead, compatible with Go's RE2).
  - Accepts `(` and `)` inside matching ASCII `"..."` or `'...'` quotes (including quoted Windows paths such as `"C:\...\pr-body.md"`).
  - Keeps `(` and `)` rejected outside quotes.
  - Keeps `;`, `&`, `|`, `` ` ``, `$`, `<`, `>`, `\r`, and `\n` rejected anywhere, inside quotes too.
  - Rejects escaped quotes (`\"`, `\'`), unclosed quotes, quotes of the other kind inside quotes, and PowerShell curly quotes (`U+2018`–`U+201B`, `U+201C`–`U+201F`, encoded as literal UTF-8 characters so Go RE2 accepts them).
  - Keeps `GRANT_GH_RE`, `GRANT_GIT_RE`, and `GRANT_POSTER_RE` matching the prior rules, so installing replaces the old rules in both `~/.gemini/antigravity-cli/settings.json` and `~/.gemini/config/config.json` with no duplicates, and uninstalling removes the new ones.
- `builder/scriptorium.html`: rebuilt with `node builder/build.mjs`.
- `docs/agent-identity.md`: noted that Antigravity's grants allow parentheses only inside matching straight quotes.
- `gate/tests/install-identity.test.mjs`: added tests covering quoted parentheses, Windows paths, unquoted parentheses, forbidden characters inside quotes, escaped quotes, unclosed quotes, cross-kind quotes, PowerShell curly quotes, old-to-new rule replacement, and uninstall removal across both files.

## Not changed

- The guard hook (`.claude/hooks/guard.mjs` / `pact/tools/guard.mjs`) is unchanged and still refuses chained calls.
