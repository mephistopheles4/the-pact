# Antigravity allow rules accept parentheses inside quotes (PACT-372)

Date: 2026-12-22
Environment: Antigravity CLI `agy 1.6.1`, Windows (`command(regex:^...$)` in `~/.gemini/antigravity-cli/settings.json` and `command(unsandboxed(regex:^...$))` in `~/.gemini/config/config.json`).

## Why

- The Antigravity `gh`, `git`, and `poster.mjs` allow rules excluded `(` and `)` everywhere, so a single unchained command such as `gh pr create --title "feat(GRIM-585): show live now line"` still prompted the owner even though it was not chained.
- This loosens an allow rule, which is a spec change under `AGENTS.md`. The owner approved it in chat on 2026-12-22 (`"Fix it"`).

## Change

- `gate/install-core.mjs`: replaced the flat `[^;&|\`$()<>\\r\\n]+` tail in `GRANT_TAIL`, `GRANT_OLD_TAIL`, `GRANT_GIT_TAIL`, and `GRANT_OLD_GIT_TAIL` with a plain alternation (`GRANT_TAIL_BODY = (?:[^;&|\`$()<>\\r\\n]+|GRANT_ARG_BODY)`, no lookahead, compatible with Go's RE2).
  - Keeps the flat no-parenthesis branch so every command accepted before continues to match without prompting (such as `--title "fix: don't prompt"`, `--title "it’s fine"`, and `--title "say \"hi\""`).
  - Accepts `(` and `)` inside matching ASCII `"..."` or `'...'` quotes (including quoted Windows paths such as `"C:\...\pr-body.md"`).
  - Allows the other quote kind as plain text inside a quoted argument (straight or curly single quotes inside `"..."`, straight or curly double quotes inside `'...'`), so `"fix(X): don't prompt"` matches.
  - Keeps `(` and `)` rejected outside quotes.
  - Keeps `;`, `&`, `|`, `` ` ``, `$`, `<`, `>`, `\r`, and `\n` rejected anywhere, inside quotes too.
  - Rejects, when parentheses are present, escaped quotes of the enclosing kind (`\"` in `"..."`, `\'` in `'...'`), unclosed quotes, and PowerShell curly quotes of the enclosing kind (`U+201C`–`U+201F` in `"..."`, `U+2018`–`U+201B` in `'...'`, and any curly quote outside quotes; encoded as literal UTF-8 characters so Go RE2 accepts them).
  - Keeps `GRANT_GH_RE`, `GRANT_GIT_RE`, and `GRANT_POSTER_RE` matching the prior rules, so installing replaces the old rules in both `~/.gemini/antigravity-cli/settings.json` and `~/.gemini/config/config.json` with no duplicates, and uninstalling removes the new ones.
- `builder/scriptorium.html`: rebuilt with `node builder/build.mjs`.
- `docs/agent-identity.md`: noted that Antigravity's grants keep prior no-parenthesis commands and allow parentheses only inside matching straight quotes.
- `gate/tests/install-identity.test.mjs`: added tests covering prior no-parenthesis titles, quoted parentheses (including single quotes inside double quotes and double quotes inside single quotes), Windows paths, unquoted parentheses, forbidden characters inside quotes, escaped quotes, unclosed quotes, PowerShell curly quotes of the enclosing kind, old-to-new rule replacement, and uninstall removal across both files.

## Not changed

- The guard hook (`.claude/hooks/guard.mjs` / `pact/tools/guard.mjs`) is unchanged and still refuses chained calls.
