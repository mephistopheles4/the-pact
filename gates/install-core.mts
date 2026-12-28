// The install's decisions (#153, S3): pure functions over values, with no I/O,
// tested in-process by the tables in gates/tests/. The runner
// (gates/install-run.mts) reads and writes; every choice it makes about what
// it read is one of these. Each is in the module of its job, install-*.mts
// beside this one, and this one holds what every job uses: the paths, the
// guard's rules, the refusals and their next steps, printing, and the install
// record. Each refusal is a Refusal with one rule id, a
// string literal where it is made, so a table row can name it. Where a check compares
// paths, it does so without regard to case, except the hook key (#482), which
// folds case on Windows only.
//
// Nothing here runs on import. Imports shared.mts and
// ../pact/guard/github-commands.mts only, and none of the modules beside it:
// the builder kit holds this file and not those.

import { GH_FORM } from '../pact/guard/github-commands.mts';
import { AUTO_COMPACT_MAX, AUTO_COMPACT_MIN, AUTO_COMPACT_STEP, HARNESS_ID_RE } from './shared.mts';

// The old builder agents, which a first install deletes (#262). Not shared.mts's RETIRED_AGENTS.
export const RETIRED = Object.freeze(['agents/builder.md', 'agents/spec-builder.md', 'agents/security-builder.md']);
export const TOOLS_DEST = '.pact/tools/';
export const SEARCH_DEST = `${TOOLS_DEST}search-mcp.mjs`;
// The pact's npm packages (PACT-290): pact/deps/<manifest> to .pact/deps/<manifest>, and npm's node_modules beside them.
export const DEPS_DEST = '.pact/deps/';
export const DEPS_LOADER_REL = 'pact/deps-load.mjs';
export const DEPS_LOADER_DEST = '.pact/deps-load.mjs';
export const HOOKS_DEST = '.pact/hooks/';
export const WORKFLOWS_DEST = '.pact/workflows/';
// Lens references (PACT-330).
export const REFERENCES_DEST = '.pact/references/';
export const HANDOFF_SCRIPT_REL = `${HOOKS_DEST}compact-handoff.mjs`;
/** The script every hook entry starts (PACT-361). */
export const RUN_SCRIPT_REL = `${HOOKS_DEST}run.mjs`;
export const RUN_SCRIPT_TOKEN = '__PACT_RUN_SCRIPT__';
export const HOOK_NODE_TOKEN = '__PACT_NODE__';
export const HOOK_WINDOW_TOKEN = '__PACT_WINDOW__';
// What each tool does, said in its dry run WARN line after where it installs.
export const TOOL_WARNS = Object.freeze({
  poster: " and posts and edits on GitHub as your gh account. Permission rules on gh commands don't see its calls, and its scan is a backstop, not a guarantee.",
  cleaner: ' and removes worktrees and local branches in the repository it runs in, and stops a finished background session in a worktree it removes. Its deny rules on raw removal commands are a speed bump, not a gate.',
  clef: ' and, when you run its setup, downloads a llama.cpp server build (about 12–38 MB) and a Clef model (about 6.7 GB, or about 19.5 GB for the full variant) from GitHub and Hugging Face, then runs them on this machine, listening on 127.0.0.1 only.',
  signet: " and runs Proton Pass's CLI or 1Password's for each provider, as you set each one up, with that provider's token in the platform's secret store, or a file you chose on Linux; it fetches secrets into one command at a time. With Proton Pass, each use's reason and the items it used go there. With 1Password, the service-account token goes to each `op` call, where a command run through signet can read it, and the reason stays in signet's local log. Its deny rules on direct pass-cli and op use are a speed bump, not a gate.",
  'linear-app': " and holds each provider's Linear token in the platform's secret store, or a file you chose on Linux, with references to the Linear client in the provider's password manager; it mints through signet, and sends the mint, the revoke of any token it replaces or refuses, and each Linear connector call to Linear. It needs signet.",
  athanor: " and starts athanor, from the pact's own packages, which runs a repo's tests in Docker. The containers come from the repo's own Dockerfile, with the network and whatever the repo's athanor settings give them, which can include folders of this machine, environment values and open ports. It needs Docker.",
});
// The pact's guard rules as data. Claude Code's permission rules
// below are made from this table, and so is rules.json, which the shared guard
// reads in a harness with a hook. Each rule: an id, a decision, the switch it
// hangs on, and either the command words it matches, `*` standing for one or
// more words, or the parts a command's text holds in order. Each carries a
// `why` (PACT-202): fixed text, why it blocks and what to run instead, which
// the guard's hooks show after the rule's id. Claude Code with only the
// cleaner on has no hook, and its permission rules show Claude Code's own
// text. A why names no path value or secret.
type GuardRule = { id: string, decision: string, switch: string, why: string, words?: readonly string[], contains?: readonly string[], gitConfig?: readonly string[], envSet?: readonly string[], program?: string, anyCase?: boolean, wordEnd?: boolean, flagCluster?: boolean, mention?: string };
const rule = (id, decision, on, key, list, why): GuardRule => Object.freeze({ id, decision, switch: on, [key]: Object.freeze(list), why });
const deny = (id, on, words, why) => rule(id, 'deny', on, 'words', words.split(' '), why);
/**
 * A deny on a name (PACT-427): the guard leaves out the words that only mention it, read by `mention`'s kind, before it
 * matches. Claude Code's permission rules match text and can't, so the hook alone holds these rows.
 */
const named = (id: string, mention: 'variable' | 'folder' | 'name' | 'code', on: string, list: string[], why: string): GuardRule => Object.freeze({ ...rule(id, 'deny', on, 'contains', list, why), mention });
// The whys a family of rows shares.
const WHY_WORKTREE = 'A worktree is removed only through the cleaner, which checks it first and stops a finished session in it. Run node "$HOME/.pact/tools/cleaner.mjs" show, then remove --yes with the tags it printed.';
const WHY_BRANCH = 'A local branch is deleted only through the cleaner, which checks it first. Run node "$HOME/.pact/tools/cleaner.mjs" show, then remove --yes with the tags it printed.';
const WHY_PASS_CLI = 'A session reaches Proton Pass only through signet, which runs pass-cli as the agent identity. Run node "$HOME/.pact/tools/signet.mjs" help, then use its run.';
const WHY_OP = 'A session reaches 1Password only through signet, which runs op as the agent\'s service account. Run node "$HOME/.pact/tools/signet.mjs" help, then use its run.';
const WHY_SIGNET_STORE = 'Signet\'s folders and store entries hold its tokens and pin, which a session never reads or changes. Use node "$HOME/.pact/tools/signet.mjs" status --provider <provider>, or its help.';
const WHY_OVERRIDE = '--override removes a worktree the cleaner\'s checks would keep, so the owner decides. Without it, run node "$HOME/.pact/tools/cleaner.mjs" show, then remove --yes with the tags it printed.';
const WHY_SIGNET_SETUP = 'Signet\'s setup is the owner\'s to run in their own terminal. Ask the owner to run it; node "$HOME/.pact/tools/signet.mjs" help lists what a session may run.';
const START_AGY = ' To start Antigravity, clear GH_APP_AUTH_CONFIG alone, in a Bash shell: env -u GH_APP_AUTH_CONFIG agy <args>.';
const WHY_GH_AUTH = `gh auth would change or print gh's login and take gh off the app. NEXT: run gh as ${GH_FORM}.`;
const WHY_GH_EXTENSION = 'gh extension install, upgrade and remove change the gh-app-auth install the pact pins. NEXT: leave gh\'s extensions to the owner; the install keeps gh-app-auth pinned.';
const WHY_GH_ALIAS = 'A gh alias runs any command under a gh name, past the rows that read gh. NEXT: run the command itself; gh\'s aliases are the owner\'s.';
export const GUARD_RULES: readonly GuardRule[] = Object.freeze([
  deny('worktree-remove', 'cleaner', 'git worktree remove', WHY_WORKTREE),
  deny('worktree-remove-after-options', 'cleaner', 'git * worktree remove', WHY_WORKTREE),
  deny('branch-d', 'cleaner', 'git branch -d', WHY_BRANCH),
  deny('branch-d-after-options', 'cleaner', 'git * branch -d', WHY_BRANCH),
  deny('branch-force-d', 'cleaner', 'git branch -D', WHY_BRANCH),
  deny('branch-force-d-after-options', 'cleaner', 'git * branch -D', WHY_BRANCH),
  deny('branch-delete', 'cleaner', 'git branch --delete', WHY_BRANCH),
  deny('branch-delete-after-options', 'cleaner', 'git * branch --delete', WHY_BRANCH),
  // One contains pattern with a gap on every side, since quotes, `env -u NODE_OPTIONS`, `node.exe`, `& node` and
  // `$env:` prefixes all sit around the path; for an ask rule a match it shouldn't make only prompts.
  // The tool has either ending: the installed one is .mjs, and a clone's may be .mts (PACT-210).
  rule('cleaner-override', 'ask', 'cleaner', 'contains', ['cleaner.mjs', 'remove', '--override'], WHY_OVERRIDE),
  rule('cleaner-override-mts', 'ask', 'cleaner', 'contains', ['cleaner.mts', 'remove', '--override'], WHY_OVERRIDE),
  // signet's, against a steered session and a session's mistake: a session runs pass-cli only through
  // signet, never sets or prints the agent token's variable or opens signet's folders, and never runs setup, the owner's to run in their
  // own terminal. A speed bump: a quoted program name, a nested shell, an editor tool or an unguarded harness goes around
  // them (ADR 0175). The guard reads `pass-cli.exe` as the program pass-cli; the .exe rule is for Claude Code's rules.
  deny('pass-cli', 'signet', 'pass-cli', WHY_PASS_CLI),
  deny('pass-cli-exe', 'signet', 'pass-cli.exe', WHY_PASS_CLI),
  named('signet-token', 'variable', 'signet', ['PROTON_PASS_PERSONAL_ACCESS_TOKEN'],
    'A session never sets or prints the agent token\'s variable: signet puts the token into pass-cli itself. Use signet\'s run; node "$HOME/.pact/tools/signet.mjs" help says how.'),
  // 1Password's, the same speed bump against the same attackers, on the signet switch whatever
  // managers the providers use: with no provider on 1Password they deny an op call signet never makes. The guard reads `op.exe` as op.
  deny('op', 'signet', 'op', WHY_OP),
  deny('op-exe', 'signet', 'op.exe', WHY_OP),
  named('signet-op-token', 'variable', 'signet', ['OP_SERVICE_ACCOUNT_TOKEN'], WHY_OP),
  named('signet-folder', 'folder', 'signet', ['the-pact-signet'], WHY_SIGNET_STORE),
  // The store's own item names, the-pact/signet/<p>/token and what an older signet saved: the Keychain and Credential Manager hold no folder.
  named('signet-store', 'name', 'signet', ['the-pact/signet'], WHY_SIGNET_STORE),
  // One part holding both words, so they must sit side by side: a reason that holds the word setup passes. Either ending, as above.
  named('signet-setup', 'code', 'signet', ['signet.mjs setup'], WHY_SIGNET_SETUP),
  named('signet-setup-mts', 'code', 'signet', ['signet.mts setup'], WHY_SIGNET_SETUP),
  // The installed key store, under .pact, and the one in the launcher's clone there, which may be .mts (PACT-210); any other clone's is left alone.
  named('signet-keystore', 'code', 'signet', ['.pact', 'keystore.mjs'],
    'The installed key store holds signet\'s tokens, which a session never reaches. Use signet\'s run for a secret; node "$HOME/.pact/tools/signet.mjs" help says how.'),
  named('signet-keystore-mts', 'code', 'signet', ['.pact', 'keystore.mts'],
    'The installed key store holds signet\'s tokens, which a session never reaches. Use signet\'s run for a secret; node "$HOME/.pact/tools/signet.mjs" help says how.'),
  named('identity-keystore', 'code', 'agent-identity', ['.pact', 'keystore.mjs'],
    `The installed key store holds keys a session never reaches. NEXT: run gh as ${GH_FORM}, or post through the poster.`),
  named('identity-keystore-mts', 'code', 'agent-identity', ['.pact', 'keystore.mts'],
    `The installed key store holds keys a session never reaches. NEXT: run gh as ${GH_FORM}, or post through the poster.`),
  // The package the installed key store reaches its platform stores through (PACT-322, D16), under ~/.pact/deps: a speed
  // bump against a session steered by outside text, as the rows above are (ADR 0175).
  named('signet-keyring', 'code', 'signet', ['.pact', '@napi-rs', 'keyring'],
    'The installed keyring package reaches signet\'s tokens, which a session never reaches. NEXT: use signet\'s run for a secret; node "$HOME/.pact/tools/signet.mjs" help says how.'),
  named('identity-keyring', 'code', 'agent-identity', ['.pact', '@napi-rs', 'keyring'],
    `The installed keyring package reaches keys a session never reaches. NEXT: run gh as ${GH_FORM}, or post through the poster.`),
  // The identity rows (PACT-186, PACT-258, PACT-287): every harness's, while agent-identity is on. They refuse what
  // changes who gh or git acts as, or hands out a credential or the app's key. A `gitConfig` row names config key
  // prefixes, and meets `git -c`, `git clone -c` or `--config`, and a `git config` write on one, a section removed or
  // renamed that holds one or is one, and the config opened in an editor, but no plain write of a remote's https address
  // or a branch's remote, merge or description (PACT-441); in Antigravity, its form
  // `git -c "include.path=<the agent gitconfig>"` passes. An `envSet` row names variables, a trailing `*` standing for
  // any end, and meets a command that sets or clears one, `env -i` clearing them all, but not GH_APP_AUTH_CONFIG cleared
  // for one start of agy. Both kinds also read the git past
  // a wrapper or shell the guard doesn't read through. A `program` row meets
  // only a segment that runs that program, its words starting with the row's first part, so text that names the
  // command (a pattern, a string) doesn't. An `anyCase` row is matched lower-cased, `gh.exe` read as gh; with
  // `wordEnd`, its last part ends a word; with `flagCluster`, its last part, a short flag, also meets a cluster of short
  // flags holding its letter. None becomes a Claude Code deny rule: the hook holds the same rows for every harness.
  identityRow('identity-git-config', 'gitConfig', ['credential.', 'url.', 'http.', 'include', 'remote.', 'branch.', 'alias.', 'core.askpass', 'core.sshcommand'],
    'These git config keys steer credentials, remotes, URLs, includes and aliases, and could take git off the app. NEXT: run git without them; git\'s config is the owner\'s to change. A plain git config <key> <value> passes for a remote\'s https address and a branch\'s remote, merge and description.'),
  identityRow('identity-git-config-env', 'contains', ['git', '--config-env'],
    'git --config-env sets git config from a variable, and could take git off the app. NEXT: run git without it.', { program: 'git' }),
  identityRow('identity-git-env-set', 'envSet', ['GIT_CONFIG*', 'GIT_SSL_NO_VERIFY', 'GIT_ASKPASS', 'SSH_ASKPASS', 'GIT_SSH*'],
    'Setting or clearing a GIT_CONFIG, askpass or GIT_SSH variable, or GIT_SSL_NO_VERIFY, could take git off the app or off its checks. NEXT: run git with the environment the install wrote.' + START_AGY),
  identityRow('identity-gh-env-set', 'envSet', ['GH_CONFIG_DIR', 'GH_HOST', 'GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'],
    `Setting or clearing GH_CONFIG_DIR, GH_HOST or a token variable could run gh as someone other than the app. NEXT: run gh as ${GH_FORM}, with the environment the install wrote.${START_AGY}`),
  identityRow('identity-app-env', 'envSet', ['GH_APP_*'],
    `Setting or clearing a GH_APP_ variable changes how gh-app-auth runs. NEXT: run gh as ${GH_FORM}, with the environment the install wrote.${START_AGY}`),
  identityRow('identity-app-key', 'contains', ['gh-app-auth:'],
    `gh-app-auth's keyring items hold the apps' keys, which a session never reads. NEXT: run gh as ${GH_FORM}; gh-app-auth reads the key itself.`, { anyCase: true }),
  identityRow('identity-app-folder', 'contains', ['extensions', 'gh-app-auth'],
    `gh-app-auth's extension folder holds its program and config, whose files a session never reads, changes or runs. NEXT: run gh as ${GH_FORM}; search for gh-app-auth alone; or put text that names the folder in a file with the harness's own editor.`, { anyCase: true }),
  ...['token', 'login', 'logout', 'switch', 'refresh', 'setup-git', 'git-credential'].map(sub => identityRow(`identity-gh-auth-${sub}`, 'contains', ['gh auth', ` ${sub}`], WHY_GH_AUTH, { program: 'gh', anyCase: true, wordEnd: true })),
  // `-t` stands for --show-token too, which holds it; flagCluster meets a short-flag cluster holding t, such as -at, whose
  // letters before t hold no h, which takes a value. Any -t after gh auth counts, so -at before status does too (PACT-187 N8).
  identityRow('identity-gh-auth-status-token', 'contains', ['gh auth', '-t'],
    '-t (--show-token) would print gh\'s token. NEXT: run gh auth status without it.', { program: 'gh', anyCase: true, flagCluster: true }),
  // PACT-259 (PACT-254 S4.2): gh reads oauth_token from the keyring, so on the owner's config it prints the owner's token.
  identityRow('identity-gh-config-oauth-token', 'contains', ['gh config', 'oauth_token'],
    'gh config get oauth_token would print gh\'s token. NEXT: run gh config list, or gh auth status to see the login.', { program: 'gh', anyCase: true }),
  // gh's own state: `gh ext` starts gh extension and gh extensions too.
  ...['install', 'upgrade', 'remove'].map(sub => identityRow(`identity-gh-extension-${sub}`, 'contains', ['gh ext', ` ${sub}`], WHY_GH_EXTENSION, { program: 'gh', anyCase: true, wordEnd: true })),
  ...['set', 'import', 'delete'].map(sub => identityRow(`identity-gh-alias-${sub}`, 'contains', ['gh alias', ` ${sub}`], WHY_GH_ALIAS, { program: 'gh', anyCase: true, wordEnd: true })),
  identityRow('identity-gh-config-set', 'contains', ['gh config', ' set'],
    'gh config set changes how gh runs, its host and its editor included. NEXT: pass what the call needs as its flags; gh\'s config is the owner\'s.', { program: 'gh', anyCase: true, wordEnd: true }),
]);
/** One identity row (PACT-186): a deny on the agent-identity switch, judged by every harness's hook. */
function identityRow(id: string, key: string, list: string[], why: string, extra: object = {}): GuardRule {
  return Object.freeze({ id, decision: 'deny', switch: 'agent-identity', [key]: Object.freeze(list), why, ...extra });
}
/** Claude Code's permission rules for a list of rows: a words row as its words then `*`, a contains row as its parts between `*`s. */
const permissionsOf = (rows: readonly GuardRule[]) => {
  const patterns = rows.map(r => (r.words ? `${r.words.join(' ')} *` : `*${r.contains.join('*')}*`));
  return Object.freeze([...patterns.map(p => `Bash(${p})`), ...patterns.map(p => `PowerShell(${p})`)]);
};
// A switch's rules as Claude Code's: its words and contains rows, but the `program`, `anyCase` and `mention` rows, which
// the hook alone reads.
const permissionRules = (on, decision) => permissionsOf(GUARD_RULES.filter(r => r.switch === on && r.decision === decision && (r.words || r.contains) && !r.program && !r.anyCase && !r.mention));
/** The providers whose agent identity the install sets up (PACT-254 S5.1, PACT-287), on every OS: identityProviders picks them. */
export const GH_ENV_PROVIDERS = Object.freeze(['claude', 'codex', 'antigravity']);
// The switches whose guard rules Claude Code gets as permission deny rules, each with the key the
// install record keeps its rules under. The cleaner's entries carry no key of their own, as before this table, so a
// record an older install wrote reads as it did.
export const DENY_KEYS = Object.freeze({ cleaner: 'cleanerDeny', signet: 'signetDeny', 'agent-identity': 'identityDeny' });
// The cleaner's deny rules (#438 S2.3): settings.json holds them only while
// the cleaner is on. The install adds the ones not already there and records
// those under cleanerDeny; turning the cleaner off removes only rules both
// recorded and on this list, so an identical rule the owner wrote stays.
export const CLEANER_DENY = permissionRules('cleaner', 'deny');
/** Each switch's deny rules, as Claude Code's permission rules; the cleaner's are CLEANER_DENY. */
export const SWITCH_DENY = Object.freeze(Object.fromEntries(Object.keys(DENY_KEYS).map(s => [s, s === 'cleaner' ? CLEANER_DENY : permissionRules(s, 'deny')])));
// The cleaner's ask rules (#523 S3b): the same switch as its deny rules, in the ask list. The install records those it
// adds under cleanerAsk. The builder page shows this list and CLEANER_DENY.
export const CLEANER_ASK = permissionRules('cleaner', 'ask');
// The terminal ask rule (PACT-240, ADR 0194): Claude Desktop's tool that types a line into the owner's own terminal tab,
// where it runs as the owner, outside every guard hook and command rule. Claude Code asks before each call, on while
// Claude Code is in, recorded with the cleaner's ask rules; each plan reads only its own rules from that record.
export const TERMINAL_ASK = Object.freeze(['mcp__terminal__run_in_terminal']);
// Rules the pact once added and no longer does: a retired switch's stop rules (ADR 0176), the cleaner's `claude rm` pair
// (ADR 0188), and the identity rows' gh auth and git --config-env patterns, which the hook now reads by program (PACT-258).
// Signet's and the identity rows' patterns on a name went the same way (PACT-427).
// An install drops each one both recorded and still in permissions.deny, and records none. The list goes with the next
// change to the install record's format, or on the owner's word.
const RETIRED_IDENTITY_PATTERNS = [
  ...['token', 'login', 'logout', 'switch', 'refresh', 'setup-git', 'git-credential'].map(sub => `*gh auth* ${sub}*`),
  '*git*--config-env*', '*gh auth*-t*',
];
const RETIRED_NAME_PATTERNS = [
  '*PROTON_PASS_PERSONAL_ACCESS_TOKEN*', '*OP_SERVICE_ACCOUNT_TOKEN*', '*the-pact-signet*', '*the-pact/signet*', '*signet.mjs setup*',
  '*.pact*keystore.mjs*', '*.pact*@napi-rs*keyring*',
];
export const RETIRED_DENY = Object.freeze([
  'Bash(claude stop *)', 'Bash(claude kill *)', 'Bash(claude daemon stop *)', 'Bash(claude respawn *)', 'Bash(claude rm *)',
  'PowerShell(claude stop *)', 'PowerShell(claude kill *)', 'PowerShell(claude daemon stop *)', 'PowerShell(claude respawn *)', 'PowerShell(claude rm *)',
  ...[...RETIRED_IDENTITY_PATTERNS, ...RETIRED_NAME_PATTERNS].flatMap(p => [`Bash(${p})`, `PowerShell(${p})`]),
]);
// The shared guard's files: pact/guard/<name>.mjs installs to
// GUARD_DEST<name>.mjs only while a harness with a guard hook is in and a rule
// is on. rules.json is made by the install beside them, never in a commit.
export const GUARD_FORMATS = Object.freeze(['codex', 'antigravity']);
export const GUARD_DEST = '.pact/guard/';
export const GUARD_TABLE_REL = 'pact/guard/rules.json';
export const GUARD_TABLE_DEST = `${GUARD_DEST}rules.json`;
/** The guard's own copy of the TOML parser, for a Codex call while ~/.pact/deps/node_modules is missing (PACT-456); made by the install as rules.json is. */
export const GUARD_TOML_REL = 'pact/guard/toml.cjs';
export const GUARD_TOML_DEST = `${GUARD_DEST}toml.cjs`;
export const guardScriptRel = format => `${GUARD_DEST}${format}.mjs`;
export const KIT_DEST = '.pact/builder/';
// The unrendered rules file, which the install copies into the stage for the kit; never in a commit.
export const KIT_RULES_REL = 'pact/rules.source.md';
// The kit's files outside pact/, gates/ and builder/, staged by exact path.
export const KIT_EXTRA = Object.freeze(['docs/brand/scriptorium/scriptorium-mark.svg', 'examples/pact-config/builder.json']);
// The command that brings the kit. It installs whenever its file is in the commit (#262: the builder is part of the pact).
export const KIT_COMMAND = 'scriptorium';
export const RULES_REL = 'pact/rules.md';
// Where the install writes each harness's render in the stage; isStaged takes no commit's file there.
export const RENDERED_REL = 'rendered/';
// Each agent format's names for the pact's tools; a tool with no name here is dropped from the agent.
// Antigravity's are the names its command line gives a subagent (agy 1.6.3). It has none for Glob, Grep or WebFetch:
// it takes the documented find_by_name, grep_search and read_url_content, and gives the agent nothing for them.
export const TOOL_TABLES = Object.freeze({
  'antigravity-md': Object.freeze({ Read: 'read_file', Bash: 'run_command', WebSearch: 'search_web' }),
});
export const OVERLAY_REL = 'pact/settings.overlay.json';
/** The folder every harness's skills are linked from. */
export const SKILLS_DEST = '.pact/skills/';
// Every path the install works with is relative to the home folder.
export const NEUTRAL_REL = '.pact';
/** The harness id the neutral home's own files carry in the record and the backups; no harness may take it. */
export const PACT_ID = 'pact';
// The skills folder Claude Code reads, where a skill shadows a command of its name.
export const CLAUDE_SKILLS_REL = '.claude/skills';
export const CONFIG_REL = '.pact/config.json';
export const BLOCKS_REL = '.pact/blocks';
export const RECORD_REL = '.pact/install.json';
export const PROJECT_CONFIG_REL = '.claude/pact-config.json';
export const PROJECT_RULES_REL = '.claude/rules/pact-project.md';
export const PROJECT_RECORD_REL = '.claude/rules/pact-project.record.json';
export const PROJECT_ATTR_RELS = Object.freeze(['.claude', '.claude/rules', PROJECT_RULES_REL, PROJECT_CONFIG_REL, PROJECT_RECORD_REL]);
export const LINES_MAX = 400;
export const LINE_CHARS = 300;
export const RULES_CAP = 1024 * 1024;
export const OUT_CAP = 4 * 1024 * 1024;
export const PROJECT_CAP = 64 * 1024;
// Banned in the overlay, but the owner's own in the live file, which the merge keeps.
export const LIVE_OWN_SETTINGS = Object.freeze(['enabledPlugins', 'extraKnownMarketplaces']);
// The ask rules the pact once set and retired (#265, ADR 0063): the 52 the
// overlay held until #265, then the four broad rules ADR 0063 names. The
// merge takes each out of the live ask list, matched exactly, so the prompts
// stop after the next install. Hard-coded, so only a gate change can widen it.
export const RETIRED_ASK = Object.freeze([
  'PowerShell(*--apply*)',
  'Bash(*--apply*)',
  'PowerShell(*install.mjs*--a*)',
  'PowerShell(*install.mjs*$*)',
  'PowerShell(*install.mjs*@*)',
  'PowerShell(*install.mjs*(*)',
  'PowerShell(*install.mjs*%*)',
  'PowerShell(*install.mjs*`*)',
  'PowerShell(*install.mjs*-"*)',
  "PowerShell(*install.mjs*-'*)",
  'PowerShell(*install-run.mjs*--a*)',
  'PowerShell(*install-run.mjs*$*)',
  'PowerShell(*install-run.mjs*@*)',
  'PowerShell(*install-run.mjs*(*)',
  'PowerShell(*install-run.mjs*%*)',
  'PowerShell(*install-run.mjs*`*)',
  'PowerShell(*install-run.mjs*-"*)',
  "PowerShell(*install-run.mjs*-'*)",
  'Bash(*nstall.mjs*--a*)',
  'Bash(*nstall.mjs*$*)',
  'Bash(*nstall.mjs*`*)',
  'Bash(*nstall.mjs*\\*)',
  'Bash(*nstall.mjs*\\\\*)',
  'Bash(*nstall.mjs*-"*)',
  "Bash(*nstall.mjs*-'*)",
  'Bash(*nstall-run.mjs*--a*)',
  'Bash(*nstall-run.mjs*$*)',
  'Bash(*nstall-run.mjs*`*)',
  'Bash(*nstall-run.mjs*\\*)',
  'Bash(*nstall-run.mjs*\\\\*)',
  'Bash(*nstall-run.mjs*-"*)',
  "Bash(*nstall-run.mjs*-'*)",
  'PowerShell(*--review-folder*)',
  'Bash(*--review-folder*)',
  'PowerShell(*install.mjs*--r*)',
  'Bash(*nstall.mjs*--r*)',
  'PowerShell(*.pact-install.json*)',
  'Bash(*.pact-install.json*)',
  'PowerShell(*gh*ruleset*)',
  'PowerShell(*gh*protection*)',
  'Bash(*gh*uleset*)',
  'Bash(*gh*rotection*)',
  'Edit(~/.claude/agents/**)',
  'Edit(~/.claude/settings.json)',
  'Edit(~/.claude/CLAUDE.md)',
  'Edit(~/.claude/.pact-install.json)',
  'Edit(~/.claude.json)',
  'Edit(~/.claude/skills/**)',
  'Edit(~/.claude/plugins/**)',
  'Edit(~/.claude/output-styles/**)',
  'Edit(~/.claude/commands/**)',
  'Edit(~/.claude/pact/**)',
  'PowerShell(*install.mjs*)',
  'PowerShell(*install-run.mjs*)',
  'Bash(*nstall.mjs*)',
  'Bash(*nstall-run.mjs*)',
]);

/** A refusal: the rule id a table names, and the sentence the install prints. */
export class Refusal extends Error {
  declare rule: string;
  declare why: string;
  declare outcome: string;
  constructor(rule, why, outcome = 'Nothing was changed.') {
    super(why);
    this.rule = rule;
    this.why = why;
    this.outcome = outcome;
  }
}
export const refuse = (rule: string, why: string, outcome?: string): never => {
  throw new Refusal(rule, why, outcome);
};

// The next step each refusal names (PACT-209), printed as a NEXT: line straight after its REFUSED line: fixed
// words, by the refusal's rule: an exact entry first, then the list that shares INTERNAL_NEXT, else its family's. A
// test holds every rule in the install's code to one of them.
const DRY_AGAIN = 'then run the dry run again: node gates/install.mjs.';
const INTERNAL_NEXT = "NEXT: the install's own parts disagree, so nothing was changed. Check out a commit whose CI passed, as docs/install.md says, and run the dry run again; if it refuses the same way, stop and tell the owner.";
const APPLY_AGAIN = 'NEXT: run the dry run again and apply with the exact command it prints.';
const SETTINGS_NEXT = `NEXT: fix the settings file the line names so it is a strict JSON object of the shape Claude Code reads, ${DRY_AGAIN}`;
const LINK_NEXT = `NEXT: put a plain folder or file with the same content in place of the link the line names, ${DRY_AGAIN}`;
// harnesses.mts refuses a fault in the pact's own known.json as harness-known, so these are the person's own.
const HARNESS_NEXT = `NEXT: fix what the line above names under harnesses in ~/.pact/config.json, ${DRY_AGAIN}`;
const DEST_NEXT = `NEXT: give your own app entry paths no other app uses and the pact doesn't protect, under harnesses in ~/.pact/config.json, ${DRY_AGAIN} With no app entry of your own, stop and tell the owner.`;
const PATH_NEXT = 'NEXT: give a full path on this machine, outside any repository, with only the characters the line lists, and run again.';
const MOVE_NEXT = `NEXT: move the file the line names out of the way (keep a copy if it is yours), ${DRY_AGAIN} For an install from before ~/.pact, docs/install.md has the one-time removal.`;
const IDENTITY_SETUP = `NEXT: the owner runs gh-app-auth setup with the command the dry run printed, in their own terminal, or turns agent-identity off; ${DRY_AGAIN}`;
const IDENTITY_AGAIN = "NEXT: fix what the line names, then run the dry run again and apply with the command it prints; or the owner turns agent-identity off and applies. If it refuses the same way, stop and tell the owner.";
const BACKUP_NEXT = `NEXT: check free space and that ~/.pact/backups is a plain folder you may write, remove what the line names, ${DRY_AGAIN}`;
const RECORD_NEXT = `NEXT: move the install record the line names aside (keep a copy), ${DRY_AGAIN} docs/install.md says what a fresh record means.`;
export const PROJECT_PARTIAL_NEXT = "NEXT: check the project's .claude/rules folder for what the write left and remove it, then run the project install's dry run again.";
export const PARTIAL_NEXT = 'NEXT: stop and tell the owner: the home folder may hold part of this install. docs/install.md, "Roll back to an older version", says how to put a backup back.';

export const NEXT_FOR = Object.freeze({
  'apply-dirty': `NEXT: commit or stash what the working tree holds, ${DRY_AGAIN} Then apply with the command it prints.`,
  'apply-drift': "NEXT: stop and show the owner the dry run: whether to keep or replace those edits is theirs, as docs/install.md says.",
  'apply-needs-hash': APPLY_AGAIN,
  'hash-mismatch': APPLY_AGAIN,
  'commit-mismatch': APPLY_AGAIN,
  'args-apply-commit': APPLY_AGAIN,
  'apply-settings': SETTINGS_NEXT,
  'hooks-not-object': SETTINGS_NEXT,
  'hooks-shape': SETTINGS_NEXT,
  'hooks-path': `NEXT: fix the hooks path the line names, ${DRY_AGAIN}`,
  'backup-name-taken': 'NEXT: run the install again.',
  'backup-staging-left': `NEXT: check each staging folder the line names, keep any settings you need from it, delete it, ${DRY_AGAIN}`,
  'blocks-unreadable': `NEXT: check that you may read the configuration blocks folder, ${DRY_AGAIN}`,
  'config-link': LINK_NEXT,
  'dest-link': LINK_NEXT,
  'dest-skip': DEST_NEXT,
  'dest-twice': DEST_NEXT,
  'project-check': 'NEXT: fix what the FAIL line above names in the project folder you gave, then run the project install again.',
  'project-link': 'NEXT: put a plain folder or file in place of the link the line names, then run the project install again.',
  'command-skill-clash': `NEXT: rename or remove the skill the line names from your home folder, ${DRY_AGAIN}`,
  'guard-windows-home': "NEXT: run the install with the Node of the system that home belongs to: a Windows Node for a Windows home.",
  'home-work-tree': PATH_NEXT,
  'identity-config-missing': IDENTITY_SETUP,
  'identity-config': IDENTITY_SETUP,
  'identity-gitconfig': IDENTITY_AGAIN,
  'identity-gitconfig-tail': `NEXT: move the sections the line names out of the agent gitconfig below its marker (only a credential section for another https host may stay), ${DRY_AGAIN}`,
  'identity-env-app-key': `NEXT: take the key the line names out of that harness's environment; the install sets the one gh-app-auth key it uses, ${DRY_AGAIN}`,
  'identity-gh-missing': 'NEXT: install GitHub CLI (gh) and sign in with gh auth login in your own terminal, then run the install again.',
  'identity-gh': IDENTITY_AGAIN,
  'identity-manifest': `NEXT: run gh extension remove app-auth in your own terminal, then run the install again; it installs the pinned release.`,
  'identity-antigravity-config': "NEXT: make ~/.gemini/config/config.json a plain JSON file, as Antigravity writes it (open and close Antigravity once), then run the install again.",
  'antigravity-acl': "NEXT: grant read-and-execute (RX) or traverse (X) for ALL APPLICATION PACKAGES (*S-1-15-2-1) to the target the line names, or run the install from a shell with permission to update ACLs, then run the dry run again: node gates/install.mjs.",
  // PACT-444: icacls marks a folder's files first and the folder last, so a run cut short still counts as pending and the next one grants it all.
  'antigravity-acl-time': 'NEXT: run the dry run again and apply with the exact command it prints; it takes up the grants that are left. If it stops here again, stop and tell the owner.',
  'identity-digest-remove': 'NEXT: run gh extension remove app-auth in your own terminal, then stop and tell the owner: the gh-app-auth binary gh installed is not the pinned release.',
  'identity-digest': 'NEXT: stop and tell the owner: the gh-app-auth binary gh installed is not the pinned release, so the install removed it. Run the install again only once the owner has checked why.',
  'identity-digest-unpinned': 'NEXT: stop and tell the owner: this commit pins no digest for this platform\'s gh-app-auth, so a pact change must add it before the switch can be on here.',
  'identity-keyring-linux': 'NEXT: start a Secret Service (gnome-keyring or KeePassXC) in a desktop session, rerun setup so the key goes into it, then run the install again.',
  'identity-key-storage': 'NEXT: rerun setup with the command the dry run printed, so the key goes into the keyring, delete the downloaded key file, then run the install again.',
  'identity-stray-file': 'NEXT: delete the file the line names, rerun setup with the command the dry run printed once the keyring answers, then run the install again.',
  'identity-read': 'NEXT: fix what the line names, then run the dry run again and apply with the command it prints; an agent session can do both. Only a missing sign-in needs the owner: gh auth login, in their own terminal.',
  'identity-app-id': IDENTITY_SETUP,
  'identity-app-events': "NEXT: the owner turns off the app's webhook and every event on its GitHub page, then runs the install again.",
  'identity-pin-owner': `NEXT: set up every provider's app for the same owner, or move ~/.pact/github.json aside, ${DRY_AGAIN}`,
  'identity-pin-person': `NEXT: whose words count is the owner's choice, so an agent session stops here and tells the owner. The owner signs gh in, in their own terminal, as the pinned person the line names, or, to have the pin made again, moves ~/.pact/github.json aside, ${DRY_AGAIN}`,
  'identity-readback': IDENTITY_AGAIN,
  'identity-write': IDENTITY_AGAIN,
  'identity-env': `NEXT: take the env setting the line names out of settings.json, ${DRY_AGAIN}`,
  'codex-env': `NEXT: take the setting the line names out of ~/.codex/config.toml's [shell_environment_policy.set] table, or turn agent-identity off, ${DRY_AGAIN}`,
  'codex-env-shape': `NEXT: write shell_environment_policy as tables in ~/.codex/config.toml, with what the line names under one [shell_environment_policy.set] header, ${DRY_AGAIN}`,
  'codex-env-include': `NEXT: add the keys the line names to shell_environment_policy.include_only, or as "include" entries of shell_environment_policy.filters, in ~/.codex/config.toml, or take that list out, ${DRY_AGAIN}`,
  'codex-env-login': `NEXT: set allow_login_shell = false at the top of ~/.codex/config.toml, or take the line out and let the install write it, ${DRY_AGAIN}`,
  'codex-env-value': `NEXT: run the install with a home at a plain path, with no quote or control character, ${DRY_AGAIN}`,
  'codex-env-unreadable': `NEXT: fix ~/.codex/config.toml so each string, list and table in it is closed (codex itself reads it then), ${DRY_AGAIN}`,
  // PACT-315 D6: the TOML parser that wouldn't load.
  'codex-env-deps': "NEXT: run the install again, so it puts pact/deps in place before it plans Codex's settings; if this repeats, run the dry run again with --fetch: node gates/install.mjs --fetch.",
  'codex-env-link': `NEXT: put a plain file with the same content in place of the link at ~/.codex/config.toml, or turn agent-identity off, ${DRY_AGAIN}`,
  'codex-handoffs-shape': `NEXT: write sandbox_workspace_write as a table header [sandbox_workspace_write] with writable_roots as a list of plain strings in ~/.codex/config.toml, ${DRY_AGAIN}`,
  'codex-handoffs-link': `NEXT: put a plain file with the same content in place of the link at ~/.codex/config.toml, or set auto-compact-window to 0, ${DRY_AGAIN}`,
  'codex-handoffs-value': `NEXT: run the install with a home at a plain path, with no quote or control character, ${DRY_AGAIN}`,
  'codex-handoffs-unreadable': `NEXT: fix ~/.codex/config.toml so each string, list and table in it is closed (codex itself reads it then), ${DRY_AGAIN}`,
  'codex-handoffs-deps': "NEXT: run the install again, so it puts pact/deps in place before it plans Codex's settings; if this repeats, run the dry run again with --fetch: node gates/install.mjs --fetch.",
  'verdict-config': `NEXT: fix what the FAIL line above names in your configuration: ~/.pact/config.json, its files in ~/.pact/blocks, or a project's .claude/pact-config.json, ${DRY_AGAIN}`,
  'render-work': `NEXT: keep exactly one <!-- pact:work --> line in the rules: take any such line out of your configuration's block files, ${DRY_AGAIN}`,
  'harness-field': HARNESS_NEXT,
  'harness-format': HARNESS_NEXT,
  'harness-gone': HARNESS_NEXT,
  'harness-id': HARNESS_NEXT,
  'harness-path': HARNESS_NEXT,
  'harness-shape': HARNESS_NEXT,
  'harness-unknown': HARNESS_NEXT,
  'render-block': `NEXT: close each pact:if or pact:unless block in your configuration's block files, ~/.pact/blocks, and put none inside another, ${DRY_AGAIN} With no block files of your own, stop and tell the owner.`,
  'rules-cap': `NEXT: shorten your configuration's block files, ~/.pact/blocks, or correct that app's rules.cap if ~/.pact/config.json sets one, ${DRY_AGAIN} With neither of your own, stop and tell the owner.`,
  'render-work-differs': `NEXT: move the harness-only text (pact:if or pact:unless) above the <!-- pact:work --> line, or drop its marks, ${DRY_AGAIN}`,
  // PACT-290: the pact's npm packages.
  'deps-not-cached': "NEXT: npm's cache lacks a package pact/deps pins. Read the registry line above; if it is the registry you mean to fetch from, run the dry run again with --fetch, which fetches what the cache lacks (the apply then installs from the cache, offline).",
  'deps-npm-missing': "NEXT: install Node with its own npm (10 or later) beside it, as Node's installers do, and run the dry run again with that Node.",
  'deps-npm-old': 'NEXT: update the npm that came with this Node to 10 or later (or install a newer Node), then run the dry run again.',
  'deps-npm-failed': `NEXT: npm failed with the code the line names; fix what it names (a proxy, the cache folder, disk space), ${DRY_AGAIN}`,
  'deps-link': `NEXT: put a plain folder in place of the link the line names under ~/.pact/deps, or delete it, ${DRY_AGAIN}`,
  'deps-native': `NEXT: the install takes a native binary only from an @napi-rs/keyring platform package on gates/deps.mts's KEYRING_PLATFORMS list, at node_modules' top level; take the package the line names out of pact/deps, or add it to that list in a reviewed change, ${DRY_AGAIN}`,
  'deps-busy': "NEXT: close what uses ~/.pact/deps, such as a running pact tool or a terminal open in that folder, or let it finish. Then run the dry run again and apply with the exact command it prints, which finishes this install. If it stops here again, restart the computer and do the same.",
  'args-fetch-apply': 'NEXT: give --fetch to the dry run only; the apply installs from the cache the dry run filled, offline.',
  'unlisted-live': MOVE_NEXT,
  'unrecorded-target': MOVE_NEXT,
  'review-failed': `NEXT: check that the --review-folder may be written, ${DRY_AGAIN}`,
  'run-args': 'NEXT: run node gates/install.mjs from the root of the clone; it starts the runner itself.',
  'run-work-folder': 'NEXT: run node gates/install.mjs from the root of the clone; it starts the runner itself.',
});

/** The families, by the start of a rule: the next step for every rule of the family that has no entry of its own. */
const NEXT_FAMILIES = Object.freeze([
  ['args-', 'NEXT: fix the command line as the line above says (docs/install.md lists the options), and start again with the dry run: node gates/install.mjs.'],
  ['path-', PATH_NEXT],
  ['backup-', BACKUP_NEXT],
  ['blocks-', LINK_NEXT],
  ['record-', RECORD_NEXT],
]);

/**
 * The rules whose next step is INTERNAL_NEXT, each chosen by name (PACT-387): only a fault in the commit or in the
 * install's own code belongs here. One a person's own file can cause gets an entry in NEXT_FOR that names the file.
 */
const INTERNAL_RULES = Object.freeze([
  'agent-effort', 'agent-egress', 'agent-egress-security', 'agent-hash', 'agent-lines', 'agent-not-committed',
  'agent-override', 'agent-toml', 'agent-too-big', 'agent-tools', 'agent-utf8',
  'copy-set-gate', 'copy-set-mismatch', 'copy-set-twice',
  'deps-lock', 'deps-tree',
  'guard-trial',
  'harness-known',
  'hook-command-path', 'hook-script-path',
  'kit-incomplete',
  'module-missing',
  'overlay-hash', 'overlay-line', 'overlay-missing', 'overlay-not-object',
  'plain-load', 'plain-strip', 'plain-twice',
  'project-check-lines', 'project-check-root', 'project-check-state', 'project-output',
  'project-render-counts', 'project-render-digest', 'project-render-retired-no-qualities',
  'project-render-retired-setting-twice', 'project-render-two-cost-limits', 'project-render-two-digests',
  'project-render-two-files', 'project-render-two-hashes', 'project-render-two-qualities',
  'project-render-two-retired', 'project-render-two-unnamed', 'project-render-two-users',
  'project-render-unknown-line', 'project-render-unnamed-no-cost-limits', 'project-render-unnamed-order',
  'project-render-unnamed-range', 'project-render-value-twice', 'project-rules-hash', 'project-write',
  'reachable-malformed', 'reachable-missing',
  'render-agent-twice', 'render-base', 'render-block-changed', 'render-block-path',
  'render-commands-missing', 'render-commands-off-missing', 'render-commands-off-twice', 'render-commands-twice',
  'render-counts', 'render-diff-hash', 'render-digest', 'render-edit-twice', 'render-frontmatter',
  'render-none-extras', 'render-output', 'render-project-config', 'render-retired-no-block',
  'render-retired-setting-twice', 'render-retired-twice', 'render-rules-hash', 'render-same-as-default',
  'render-sensitive', 'render-skill-count', 'render-skill-twice', 'render-tools-missing', 'render-tools-twice',
  'render-two-diffs', 'render-two-digests', 'render-two-hashes', 'render-unknown-line', 'render-value-twice',
  'render-workflow-count', 'render-workflow-twice',
  'rules-missing', 'rules-source-in-tree',
  'stage-blob',
  'tree-case', 'tree-mode', 'tree-record', 'tree-segment',
  'verdict-failed', 'verdict-last-line',
  'workflow-hash', 'workflow-source-hash', 'workflow-too-big',
]);

/** The NEXT line for a refusal's rule, or null for a rule no entry, list or family covers (which a test refuses). */
export function nextFor(rule: string): string | null {
  if (Object.hasOwn(NEXT_FOR, rule)) return NEXT_FOR[rule as keyof typeof NEXT_FOR];
  if (INTERNAL_RULES.includes(rule)) return INTERNAL_NEXT;
  const family = NEXT_FAMILIES.find(([start]) => rule.startsWith(start));
  return family ? family[1] : null;
}

/**
 * The NEXT line for a refusal in this run: a release's run, which the bootstrap
 * started, names the bootstrap's own command for a cache that lacks a package,
 * since the clone's install is not what the owner typed.
 */
export function nextForRun(rule: string, { release, home }: { release: string | null, home: string | null }): string | null {
  if (rule !== 'deps-not-cached' || release === null) return nextFor(rule);
  return `NEXT: npm's cache lacks a package pact/deps pins. Read the registry line above; if it is the registry you mean to fetch from, run the command again with --fetch, from your home folder: npx @mephistopheles4/the-pact@${release.slice(1)} --default --fetch${home === null ? '' : ` --home '${home}'`}`;
}

/**
 * The NEXT line for a package refusal on the launcher's Scriptorium choice
 * (gates/launch-builder.mjs): the person ran the launcher, not an install's dry run.
 */
export function nextForBuilder(rule: string): string {
  if (rule === 'deps-not-cached') return "NEXT: npm's cache lacks a package the builder needs. Read the registry line above; if it is the registry you mean to fetch from, run the same command again with --builder and --fetch.";
  if (rule === 'deps-busy') return 'NEXT: close every other run of this command, and any program that has a file under ~/.pact/source open, then run the same command again.';
  return (nextFor(rule) ?? FAILED_NEXT).replace(/run the dry run again(?:: node gates\/install\.mjs)?/g, 'run the same command again');
}

/** The NEXT line for a failure that is no refusal of the install's own: the install's code failed while it ran. */
export const FAILED_NEXT = 'NEXT: run the dry run again; if it fails the same way, stop and tell the owner.';

// ------------------------------------------------------------ printing

/** Text from outside the install (a record, a check's line) made safe to print: no control, format or separator character. */
export const formatPlain = s => String(s).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '?');

/** A check's line, cleaned, cut to length, and prefixed by its source, so it never passes for the install's own. */
export function formatCheckLine(line, prefix) {
  let s = formatPlain(line);
  if (s.length > LINE_CHARS) s = `${s.slice(0, LINE_CHARS)}...`;
  return `${prefix}| ${s}`;
}

/** A check's lines as the install shows them: at most LINES_MAX, then a count of the rest. */
export function showLines(lines, prefix) {
  const out = [];
  for (const [i, l] of lines.entries()) {
    if (i >= LINES_MAX) {
      out.push(`${prefix}| (${lines.length - i} more lines not shown)`);
      break;
    }
    out.push(formatCheckLine(l, prefix));
  }
  return out;
}

/** A permission rule as the owner approves it: every character outside printable ASCII, and the backslash, as a \u escape (#89). */
export const formatRule = s => String(s).replace(/[^\x20-\x5b\x5d-\x7e]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** A module's lines as its wrapper would print them and the old install split them: joined, split on newlines, empty lines dropped. */
export const outputLines = lines => lines.join('\n').split('\n').filter(l => l !== '');

// ------------------------------------------------------------ the install record

const ci = (o, name) => {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return undefined;
  const keys = Object.keys(o).filter(k => k.toLowerCase() === name);
  if (keys.length > 1) refuse('record-unreadable', 'the install record is not readable JSON (two keys differ only in case); fix or remove it.');
  return keys.length ? o[keys[0]] : undefined;
};
/** PowerShell's truth test, which the record check used. */
const truthy = v => (v === null || v === undefined ? false : Array.isArray(v) ? (v.length === 1 ? truthy(v[0]) : v.length > 1) : typeof v === 'object' ? true : Boolean(v));
const asList = v => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);
/** PowerShell's [string]: null is empty, a boolean is True or False. */
const psString = v => (v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 'True' : 'False') : typeof v === 'object' ? JSON.stringify(v) : String(v));

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const TARGET_KEYS = Object.freeze(['rules', 'agents', 'commands', 'skills', 'settings']);
/** A record's target, held to what a description's path may be: plain, outside the neutral home and every secret store, a rules file .md and a settings file .json. */
export const targetOk = (kind, v) => typeof v === 'string' && isCanonical(v) && v.split('/')[0].toLowerCase() !== NEUTRAL_REL && !isSecretStore(v) && (kind !== 'rules' || /\.md$/i.test(v)) && (kind !== 'settings' || /\.json$/i.test(v));

/**
 * The install record (.pact/install.json), or null when there is none. It must
 * hold `commit` and a `files` list, which may be empty (an install into no
 * harness). Keys are read without regard to case, and the configuration
 * entries' keys are only compared, never printed (G6).
 */
export function parseRecord(text) {
  if (text === null) return null;
  let doc;
  try {
    doc = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    refuse('record-unreadable', 'the install record is not readable JSON; fix or remove it.');
  }
  const commit = ci(doc, 'commit');
  const files = ci(doc, 'files');
  if (!(truthy(commit) && Array.isArray(files))) refuse('record-not-pact', 'the install record is not a pact manifest (needs commit and a files list); fix or remove it.');
  const config = new Map();
  for (const c of truthy(ci(doc, 'config')) ? asList(ci(doc, 'config')) : []) {
    const kind = ci(c, 'kind');
    const sha = ci(c, 'sha256');
    if (typeof kind !== 'string' || typeof sha !== 'string') continue;
    if (kind === 'user') config.set('user', sha);
    else if (kind === 'block' && typeof ci(c, 'path') === 'string') config.set(`block ${ci(c, 'path')}`, sha);
    // A base's files (PACT-169): the default's file and the blocks the configuration took from it.
    else if (kind === 'default') config.set('default', sha);
    else if (kind === 'default-block' && typeof ci(c, 'path') === 'string') config.set(`default-block ${ci(c, 'path')}`, sha);
  }
  const digest = ci(doc, 'digest');
  const release = ci(doc, 'release');
  // The harnesses the last install took, each with the paths it wrote into.
  const harnesses = ci(doc, 'harnesses') ?? [];
  const badHarness = () => refuse('record-not-pact', 'the install record\'s harnesses are not ids with their target paths; fix or remove it.');
  if (!Array.isArray(harnesses)) badHarness();
  for (const h of harnesses) {
    if (!isPlainObject(h) || typeof h.id !== 'string' || !HARNESS_ID_RE.test(h.id) || h.id === PACT_ID) badHarness();
    for (const [k, v] of Object.entries(h)) if (k !== 'id' && !(TARGET_KEYS.includes(k) && targetOk(k, v))) badHarness();
  }
  // Every settings entry the install wrote: where, which key, its value and the value's hash.
  const entries = ci(doc, 'entries') ?? [];
  if (!Array.isArray(entries) || !entries.every(e => isPlainObject(e) && ['harness', 'path', 'key', 'sha256'].every(k => typeof e[k] === 'string') && Object.hasOwn(e, 'value'))) refuse('record-not-pact', 'the install record\'s entries are not a list of settings entries; fix or remove it.');
  // Every skill link the install made: the harness, the link and the folder it points at.
  const links = ci(doc, 'links') ?? [];
  if (!Array.isArray(links) || !links.every(l => isPlainObject(l) && ['harness', 'path', 'target'].every(k => typeof l[k] === 'string'))) refuse('record-not-pact', 'the install record\'s links are not a list of skill links; fix or remove it.');
  // An older install's mark that it wrote the shell policy line into Codex's config: read, never written again.
  const shellPolicy = ci(doc, 'shellpolicy') ?? false;
  if (shellPolicy !== false && shellPolicy !== true) refuse('record-not-pact', 'the install record\'s shell policy mark is neither true nor false; fix or remove it.');
  const valuesAt = key => entries.filter(e => e.key === key && typeof e.value === 'string').map(e => e.value);
  // A deny rule a switch other than the cleaner added carries that switch's key; the cleaner's carry none.
  const denyAt = recordKey => entries.filter(e => e.key === 'permissions.deny' && typeof e.value === 'string' && e.recordKey === recordKey).map(e => e.value);
  // The two env keys the identity switch set (#603), and the auto-compact window (#482): each only in the form the install writes.
  const identityEnv = Object.fromEntries(IDENTITY_ENV_KNOWN.flatMap(k => valuesAt(`env.${k}`).slice(0, 1).map(v => [k, v])));
  // PACT-254 S5.2: the keys the install wrote into Codex's config.toml, each with its value.
  const codexEnv = Object.fromEntries([...IDENTITY_ENV_KNOWN, CODEX_LOGIN_KEY].flatMap(k => entries.filter(e => e.path === CODEX_CONFIG_REL && e.key === codexKeyName(k) && typeof e.value === 'string').slice(0, 1).map(e => [k, e.value])));
  // PACT-360 (H5): the ~/.pact/handoffs path the install added to Codex's writable_roots, if any.
  const codexHandoffs = entries.find((e: { path: string, key: string, value: unknown }) => e.path === CODEX_CONFIG_REL && e.key === CODEX_HANDOFFS_KEY && typeof e.value === 'string')?.value ?? null;
  const codexHandoffsCreatedTable = entries.some((e: { path: string, key: string, value: unknown }) => e.path === CODEX_CONFIG_REL && e.key === CODEX_HANDOFFS_TABLE_KEY && e.value === true);
  const recordedWindow = entries.find(e => e.key === 'autoCompactWindow')?.value;
  return {
    harnesses: harnesses.map(h => ({ ...h })),
    shellPolicy,
    links: links.map(l => ({ harness: l.harness, path: l.path, target: l.target })),
    entries: entries.map(e => ({ harness: e.harness, path: e.path, key: e.key, ...(typeof e.recordKey === 'string' ? { recordKey: e.recordKey } : {}), value: e.value, sha256: e.sha256 })),
    // One list per key of DENY_KEYS.
    cleanerDeny: denyAt(undefined),
    signetDeny: denyAt('signetDeny'),
    identityDeny: denyAt('identityDeny'),
    identityEnv,
    codexEnv,
    codexHandoffs,
    codexHandoffsCreatedTable,
    // PACT-351 S2: POSIX read_file(...) entries previously written into Antigravity's config.
    antigravityRead: entries.filter(e => isAntigravityReadEntry(e) && typeof e.value === 'string').map(e => e.value),
    // Every ask rule the pact recorded, the cleaner's and the terminal rule (PACT-240); each plan filters it by its own list.
    cleanerAsk: valuesAt('permissions.ask'),
    autoCompactWindow: typeof recordedWindow === 'number' && compactWindowOk(recordedWindow) && recordedWindow > 0 ? recordedWindow : null,
    commit: psString(commit),
    digest: typeof digest === 'string' && /^[0-9a-f]{12}$/.test(digest) ? digest : null,
    release: typeof release === 'string' && RECORD_RELEASE_RE.test(release) ? release : null,
    files: files.map(e => ({ harness: typeof ci(e, 'harness') === 'string' ? ci(e, 'harness') : null, path: typeof ci(e, 'path') === 'string' ? ci(e, 'path') : null, sha256: psString(ci(e, 'sha256')) })),
    config,
    gate: truthy(ci(doc, 'gate')) ? asList(ci(doc, 'gate')).map(g => [psString(ci(g, 'path')), psString(ci(g, 'sha256'))]) : [],
    deps: depsOf(ci(doc, 'deps')),
  };
}

const SHA_HEX = /^[0-9a-f]{64}$/;
/** The pact's packages as the last install left them (PACT-290): the lockfile's hash and the tree's, or null for none recorded. */
function depsOf(v) {
  if (v === undefined || v === null) return null;
  if (!isPlainObject(v) || !SHA_HEX.test(v.lockfile) || !SHA_HEX.test(v.tree)) refuse('record-not-pact', "the install record's deps entry is not a lockfile hash and a tree hash; fix or remove it.");
  return { lockfile: v.lockfile, tree: v.tree };
}

/**
 * The record the install writes (S6, X6): commit, digest, the
 * harnesses with their paths, config, every file with its harness and hash,
 * every settings entry, and the gate. `files` is path to { harness, sha256 }.
 */
export function recordText({ commit, release = null, digest, harnesses, userHash, blockHashes, baseHash = null, defaultBlockHashes = new Map(), files, links = [], entries, gateNow, deps = null }) {
  const doc = {
    commit,
    // The source of the last apply: a release tag, or none for a checkout commit.
    ...(release ? { release } : {}),
    digest: digest ?? null,
    harnesses,
    config: [...(userHash ? [{ kind: 'user', sha256: userHash }] : []), ...[...blockHashes].map(([path, sha256]) => ({ kind: 'block', path, sha256 })), ...(baseHash ? [{ kind: 'default', sha256: baseHash }] : []), ...[...defaultBlockHashes].map(([path, sha256]) => ({ kind: 'default-block', path, sha256 }))],
    files: [...files].map(([path, f]) => ({ harness: f.harness, path, sha256: f.sha256 })),
    ...(links.length ? { links } : {}),
    entries,
    gate: [...gateNow].map(([path, sha256]) => ({ path, sha256 })),
    // The pact's packages in ~/.pact/deps/node_modules (PACT-290): the lockfile they came from and the tree's hash.
    ...(deps ? { deps: { lockfile: deps.lockfile, tree: deps.tree } } : {}),
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}

// ------------------------------------------------------------ what more than one part uses

// A release tag as a record may hold it: wider than --release takes, so existing ~/.pact/install.json records from
// legacy v1.<n>.0-(beta|rc).<k> installs still load.
export const RECORD_RELEASE_RE = /^v([1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-(beta|rc)\.([1-9]\d{0,8}))?$/;
/** Whether `n` is a window the install takes: 0 (off), or 100000 to 1000000 in steps of 10000. */
export const compactWindowOk = n => n === 0 || (Number.isInteger(n) && n >= AUTO_COMPACT_MIN && n <= AUTO_COMPACT_MAX && (n - AUTO_COMPACT_MIN) % AUTO_COMPACT_STEP === 0);
export const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
// The pact's default configuration (#183 T4a): the stage folder the renderer
// reads when the home folder holds no user file, and the preset it is
// generated from, by title (a test holds the title equal to the preset's).
export const DEFAULT_CONFIG_DIR = 'builder/default-config';
export const DEFAULT_CONFIG_NAME = 'Level 3 · Full';

/**
 * Which parts of a harness this pact writes: its rules,
 * its agents (antigravity-md only once `tables` names tools for it), its
 * commands folder, a skills folder's skills, the settings merge for Claude
 * Code's own hooks file, the guard hook in a hooks file of a format the
 * guard speaks, and the search server its Antigravity agents start.
 */
export function builtParts(h, tables = TOOL_TABLES) {
  const agents = Boolean(h.agents) && (h.agents.format !== 'antigravity-md' || Object.keys(tables['antigravity-md'] ?? {}).length > 0);
  return { rules: true, agents, commands: Boolean(h.commands), skills: Boolean(h.skills), settings: h.id === 'claude' && h.hooks?.format === 'claude', guard: GUARD_FORMATS.includes(h.hooks?.format), search: agents && h.agents.format === 'antigravity-md' };
}

/** The gh environment's env keys (PACT-186 S2.5): the placeholder gh config folder and the four token keys, set empty. */
export const GH_ENV_KEYS = Object.freeze(['GH_CONFIG_DIR', 'GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']);
/** The env keys the switch owns in settings.json and Codex's set table: set while it is on, recorded, and removed only while still as recorded. */
export const IDENTITY_ENV_KEYS = Object.freeze(['GIT_CONFIG_GLOBAL', 'GIT_TERMINAL_PROMPT', 'GCM_INTERACTIVE', 'GIT_ASKPASS', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', ...GH_ENV_KEYS, 'GH_APP_AUTH_CONFIG']);
/** The keys an older install set and the switch no longer does: read from the record, and dropped on the next apply while still as recorded. */
export const IDENTITY_ENV_RETIRED = Object.freeze(['PACT_GH_PROVIDER', 'PATH']);
export const IDENTITY_ENV_KNOWN = Object.freeze([...IDENTITY_ENV_KEYS, ...IDENTITY_ENV_RETIRED]);

/** Antigravity's own config file, where its permission grants live. */
export const ANTIGRAVITY_CONFIG_REL = '.gemini/config/config.json';
/** The record key for Antigravity's managed POSIX `read_file(...)` entries (PACT-351 S2). */
export const ANTIGRAVITY_READ_KEY = 'sandbox.read_file';
/** Whether a record entry is one of Antigravity's managed POSIX `read_file(...)` entries. */
export const isAntigravityReadEntry = (e: { path: string, key: string }) => e.path === ANTIGRAVITY_CONFIG_REL && e.key === ANTIGRAVITY_READ_KEY;

/** A path as Windows reads its name: forward slashes, no stream suffix, no trailing dot or space, lower case. */
export const windowsName = rel => rel
  .replace(/\\/g, '/')
  .split('/')
  .map(s => s.replace(/:.*$/, '').replace(/[. ]+$/, ''))
  .filter(Boolean)
  .join('/')
  .toLowerCase();

// Programs' keys and sign-ins under the home folder, and any file whose name starts .credentials.
const SECRET_STORES = /^(\.ssh|\.aws|\.gnupg|\.config\/gh)(\/|$)|^(\.claude\.json|\.codex\/auth\.json|\.gemini\/(oauth_creds|google_accounts)\.json|\.git-credentials|\.gitconfig|\.netrc)$|(^|\/)\.credentials[^/]*$/;

/** Whether a home-relative path is one of them: no harness path may be, and the install never reads, writes or deletes one. */
export const isSecretStore = rel => SECRET_STORES.test(windowsName(rel));

/** Only plain, canonical record paths are acted on: a name that is not already plain could be a Windows alias. */
export function isCanonical(rel) {
  if (!rel || rel.includes('\\')) return false;
  return rel.split('/').every(seg => /^\.?[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(seg) && !seg.endsWith('.'));
}

export const CODEX_CONFIG_REL = '.codex/config.toml';

/** The table Codex's gh environment is written in, and the record's key prefix for each of its entries. */
export const CODEX_ENV_TABLE = 'shell_environment_policy.set';
/** The root key the install sets false in config.toml, so Codex starts no login shell and runs no profile after the gh environment (PACT-260). */
export const CODEX_LOGIN_KEY = 'allow_login_shell';
/** A Codex plan key's name in config.toml: the login switch at the root, the rest in the set table. */
export const codexKeyName = (k: string) => (k === CODEX_LOGIN_KEY ? k : `${CODEX_ENV_TABLE}.${k}`);

/** The table and record keys for Codex's `~/.pact/handoffs` writable root (PACT-360, H5). */
export const CODEX_HANDOFFS_TABLE = 'sandbox_workspace_write';
export const CODEX_HANDOFFS_KEY = `${CODEX_HANDOFFS_TABLE}.writable_roots`;
export const CODEX_HANDOFFS_TABLE_KEY = `${CODEX_HANDOFFS_TABLE}.created`;

// ------------------------------------------------------------ refusals the install makes itself

const REVIEW_LEFT = 'The review folder may hold what the review module wrote; nothing was installed.';

/** The runner's own refusals, each with its rule id, for what it finds on disk or in its own process. */
export const stops = Object.freeze({
  runArgs: () => refuse('run-args', 'the install runner was not started by the install bootstrap: run node gates/install.mjs.'),
  reachableMissing: () => refuse('reachable-missing', "the install bootstrap wrote no list of this commit's history; run node gates/install.mjs from a clean checkout."),
  configLink: () => refuse('config-link', 'the user configuration file, or the .pact folder that holds it, is a link or other reparse point.'),
  homeWorkTree: () => refuse('home-work-tree', '--home is inside a git work tree; give a folder outside any repository.'),
  harnessKnownMissing: () => refuse('harness-known', 'the commit holds no harnesses/known.json.'),
  blocksLink: () => refuse('blocks-link', 'the configuration blocks folder is a link or other reparse point.'),
  blocksUnreadable: () => refuse('blocks-unreadable', 'the configuration blocks folder could not be read.'),
  blocksHoldLink: () => refuse('blocks-hold-link', 'the configuration blocks folder holds a link or other reparse point.'),
  moduleMissing: name => refuse('module-missing', `the commit's ${name} could not be loaded.`),
  plainStrip: rel => refuse('plain-strip', `the types in the commit's ${formatPlain(rel)} could not be taken out.`),
  plainLoad: rel => refuse('plain-load', `the commit's ${formatPlain(rel)} loads a .mts file in a form the install does not point at the installed .mjs.`),
  plainTwice: rel => refuse('plain-twice', `two of the commit's files would install as ${formatPlain(rel)}.`),
  rulesMissing: () => refuse('rules-missing', `the commit holds no ${RULES_REL}.`),
  rulesSourceInTree: () => refuse('rules-source-in-tree', `the commit holds ${KIT_RULES_REL}, a file only the install makes, from ${RULES_REL}.`),
  reviewFailed: () => refuse('review-failed', 'the review output was not written, or not as this run rendered it.', REVIEW_LEFT),
  hooksNotObject: rel => refuse('hooks-not-object', `${formatPlain(rel)} is not a strict JSON object, so the pact's guard hook cannot be merged into it; fix the file first.`),
  hooksPath: (rel, why) => refuse('hooks-path', `${why} for a hooks file: ${formatPlain(rel)}.`),
});
