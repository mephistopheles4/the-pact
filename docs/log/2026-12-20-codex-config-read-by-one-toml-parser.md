# Codex's config.toml is read by one TOML parser

PACT-321, the first ticket cut from PACT-315's spec. Two hand-written readers parsed Codex's `~/.codex/config.toml`: the guard's state check and the install's planner. They read some files differently (PACT-266). Both now read it through one TOML 1.0 parser, `toml-eslint-parser` 1.0.3, pinned in `pact/deps`.

- **What now reads the same in both:** a key spelled with an escape, a multi-line string (a `"""` holding something shaped like a table is a string, and no longer makes the guard refuse the file), a multi-line `include_only`, and a `]` in a comment. Case twins and the other PACT-266 items stay on PACT-266.
- **Values come from the pact's own walk of the parser's syntax tree,** never from the parser's own value builder, which writes into `Object.prototype` on a `__proto__` key. A `__proto__`, `constructor` or `prototype` key at any depth refuses the file: the guard counts it as lost, a project config counts as setting the environment, and the install refuses `codex-env-reserved-key`.
- **A file the parser refuses** is lost in the guard and `codex-env-unreadable` in the install, as before. The parser's message never reaches a reason, since it can quote a value.
- **A project's `.codex/config.toml`** is parsed up to 64 KiB, and counts as setting the shell's environment when any key segment at any depth, escapes decoded, names the policy, the login shell or a reserved key. Text that only mentions those names in a value or a comment no longer counts.
- **The parser loads only for a Codex call** and for the install's Codex plan. The guard loads the pact's loader lazily, so Claude Code's and Antigravity's calls need neither. Without the packages, a Codex call is denied with the loader's NEXT line, and the install refuses `codex-env-deps`. With identity off and nothing recorded, the plan reads nothing.
- **Against Codex's own reader,** Rust's `toml` 0.9.11, the two parsers gave the same values and refusals on 49 of 50 cases. The 50th is a multi-line string's CRLF, which this parser reads as LF and Rust keeps, as TOML allows either; no compared value can hold a line break, and the install edits by lines. Rust accepts a leading byte-order mark, which both readers strip first. Codex reads TOML 1.1, so a file only 1.1 accepts is refused here, which fails closed. The threat model records both.
- **A carriage return with no line feed** is a line end to this parser, while TOML and Codex's reader refuse the file. Both readers refuse such text before parsing, and the guard now refuses bytes that aren't UTF-8, as the install already did, so neither can read a table Codex wouldn't.
- **Two verdicts moved by design:** an `include_only` holding a bare word is not TOML, so the install now refuses it as unreadable rather than as an include list it can't read; and with identity off and nothing recorded, the install no longer refuses a config.toml it can't read, since it has nothing to take out of it.

## Record

- PACT-321: the S9 checks before build, the lead's decision 412 on the CRLF difference, and the Test record.
- PACT-315: the spec, V4, approved under decision 399.
