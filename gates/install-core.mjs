// The install's decisions (#153, S3): pure functions over values, with no I/O,
// tested in-process by the tables in gates/tests/. The runner
// (gates/install-run.mjs) reads and writes; every choice it makes about what
// it read is one of these. Each refusal is a Refusal with one rule id, a
// string literal here, so a table row can name it. Where a check compares
// paths, it does so without regard to case, except the hook key (#482), which
// folds case on Windows only.
//
// Nothing here runs on import. Imports ../pact/guard/env-glob.mjs and
// ../pact/guard/github-commands.mjs only.

import { envGlob } from '../pact/guard/env-glob.mjs';
import { CODEX_GH_MATCH, CODEX_GH_PREFIX, GH_FORM, GH_GRANT_START, GIT_NETWORK, gitGrantStart, posterGrantStart } from '../pact/guard/github-commands.mjs';

export const AGENT_NAMES = Object.freeze(['adversarial-lens', 'behaviour-lens', 'conventions-lens', 'data-lens', 'executability-lens', 'integrity-lens', 'reader-lens', 'scout', 'unstated-lens']);
// Retired lens names (#302), warned about and never deleted: the render warns when a block or a project qualities list names one, and the plan says so when a live agent file is named for one. Not RETIRED below, the old builders a first install does delete. A test holds this equal to the renderer's list; the builder page keeps a third copy in builder/parts.mjs.
export const RETIRED_AGENTS = Object.freeze(['good-enough-lens']);
// The renderer's model shape and efforts (#262), copied: a test holds them equal.
// A model is one word: no space or line break, at most 128 characters.
export const AGENT_MODEL_RE = /^\S{1,128}$/;
export const AGENT_EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']);
// The old builder agents, which a first install deletes (#262). Not RETIRED_AGENTS above.
export const RETIRED = Object.freeze(['agents/builder.md', 'agents/spec-builder.md', 'agents/security-builder.md']);
// The pact's own commands (#203, PACT-141): the install's own copies of
// DEFAULT_COMMANDS and PACT_COMMANDS in gates/shared.mjs, so it works out its
// copy set without seam A's list.
export const DEFAULT_COMMANDS = Object.freeze(['help', 'scriptorium', 'scry', 'finis', 'decipher', 'trace', 'banish', 'chronicle', 'inscribe', 'winnow', 'augur']);
export const PACT_COMMANDS = Object.freeze([...DEFAULT_COMMANDS, 'make-it-so']);
// The pact's own tools (#280): the install's own copy of PACT_TOOLS in
// gates/shared.mjs. A tool installs to TOOLS_DEST<name>.mjs only when the
// configuration's tools list names it. linear-app is on it too, and the tools
// list turns it on.
export const PACT_TOOLS = Object.freeze(['poster', 'cleaner', 'clef', 'signet', 'linear-app']);
// The modules that pact tools load: the install's own copy of PACT_MODULES in gates/shared.mjs. A module
// installs to TOOLS_DEST<name>.mjs whenever a tool named for it installs, and is never a tools-list name.
export const PACT_MODULES = Object.freeze({ keystore: Object.freeze(['signet', 'linear-app']), args: Object.freeze(['poster', 'cleaner', 'signet', 'linear-app']), program: Object.freeze(['cleaner', 'signet', 'linear-app']) });
// The files of Antigravity's search server (PACT-368): they install to .pact/tools/ while a harness takes the search part. The install's own
// copy of SEARCH_FILES in gates/shared.mjs.
export const SEARCH_FILES = Object.freeze(['search-mcp', 'program']);
const TOOLS_DEST = '.pact/tools/';
export const SEARCH_DEST = `${TOOLS_DEST}search-mcp.mjs`;
// The pact's npm packages (PACT-290): pact/deps/<manifest> to .pact/deps/<manifest>, and npm's node_modules beside them.
export const DEPS_DEST = '.pact/deps/';
export const DEPS_LOADER_REL = 'pact/deps-load.mjs';
export const DEPS_LOADER_DEST = '.pact/deps-load.mjs';
// The pact's hook scripts (#482), the install's own copies of PACT_HOOKS and HOOK_SWITCH in gates/seam-a-core.mjs: pact/hooks/<name>.mjs
// installs to HOOKS_DEST<name>.mjs only while a switch of its own is on: compact-handoff with the auto-compact window, usage-pause with a
// usage line, and run, the one script the entries start (PACT-361), with either.
export const PACT_HOOKS = Object.freeze(['compact-handoff', 'usage-pause', 'run']);
export const HOOK_SWITCH = Object.freeze({ 'compact-handoff': ['compact'], 'usage-pause': ['usage'], run: ['compact', 'usage'] });
export const HOOKS_DEST = '.pact/hooks/';
export const WORKFLOWS_DEST = '.pact/workflows/';
// Lens references (PACT-330).
export const REFERENCES_DEST = '.pact/references/';
export const HANDOFF_SCRIPT_REL = `${HOOKS_DEST}compact-handoff.mjs`;
/** The script every hook entry starts (PACT-361). */
export const RUN_SCRIPT_REL = `${HOOKS_DEST}run.mjs`;
const RUN_SCRIPT_TOKEN = '__PACT_RUN_SCRIPT__';
const HOOK_NODE_TOKEN = '__PACT_NODE__';
const HOOK_WINDOW_TOKEN = '__PACT_WINDOW__';
// What each tool does, said in its dry run WARN line after where it installs.
const TOOL_WARNS = Object.freeze({
  poster: " and posts and edits on GitHub as your gh account. Permission rules on gh commands don't see its calls, and its scan is a backstop, not a guarantee.",
  cleaner: ' and removes worktrees and local branches in the repository it runs in, and stops a finished background session in a worktree it removes. Its deny rules on raw removal commands are a speed bump, not a gate.',
  clef: ' and, when you run its setup, downloads a llama.cpp server build (about 12–38 MB) and a Clef model (about 6.7 GB, or about 19.5 GB for the full variant) from GitHub and Hugging Face, then runs them on this machine, listening on 127.0.0.1 only.',
  signet: " and runs Proton Pass's CLI or 1Password's for each provider, as you set each one up, with that provider's token in the platform's secret store, or a file you chose on Linux; it fetches secrets into one command at a time. With Proton Pass, each use's reason and the items it used go there. With 1Password, the service-account token goes to each `op` call, where a command run through signet can read it, and the reason stays in signet's local log. Its deny rules on direct pass-cli and op use are a speed bump, not a gate.",
  'linear-app': " and holds each provider's Linear token in the platform's secret store, or a file you chose on Linux, with references to the Linear client in the provider's password manager; it mints through signet, and sends the mint, the revoke of any token it replaces or refuses, and each Linear connector call to Linear. It needs signet.",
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
/**
 * @typedef {{ id: string, decision: string, switch: string, why: string, words?: readonly string[], contains?: readonly string[],
 *   gitConfig?: readonly string[], envSet?: readonly string[], program?: string, anyCase?: boolean, wordEnd?: boolean, flagCluster?: boolean, mention?: string }} GuardRule
 */
/** @returns {GuardRule} */
const rule = (id, decision, on, key, list, why) => Object.freeze({ id, decision, switch: on, [key]: Object.freeze(list), why });
const deny = (id, on, words, why) => rule(id, 'deny', on, 'words', words.split(' '), why);
/**
 * A deny on a name (PACT-427): the guard leaves out the words that only mention it, read by `mention`'s kind, before it
 * matches. Claude Code's permission rules match text and can't, so the hook alone holds these rows.
 * @param {string} id @param {'variable' | 'folder' | 'name' | 'code'} mention @param {string} on @param {string[]} list @param {string} why @returns {GuardRule}
 */
const named = (id, mention, on, list, why) => Object.freeze({ ...rule(id, 'deny', on, 'contains', list, why), mention });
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
/** @type {readonly GuardRule[]} */
export const GUARD_RULES = Object.freeze([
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
  // The installed key store, under .pact; this repo's own pact/tools/keystore.mjs is left alone.
  named('signet-keystore', 'code', 'signet', ['.pact', 'keystore.mjs'],
    'The installed key store holds signet\'s tokens, which a session never reaches. Use signet\'s run for a secret; node "$HOME/.pact/tools/signet.mjs" help says how.'),
  named('identity-keystore', 'code', 'agent-identity', ['.pact', 'keystore.mjs'],
    `The installed key store holds keys a session never reaches. NEXT: run gh as ${GH_FORM}, or post through the poster.`),
  // The package the installed key store reaches its platform stores through (PACT-322, D16), under ~/.pact/deps: a speed
  // bump against a session steered by outside text, as the two rows above are (ADR 0175).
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
/**
 * One identity row (PACT-186): a deny on the agent-identity switch, judged by every harness's hook.
 * @param {string} id @param {string} key @param {string[]} list @param {string} why @param {object} [extra] @returns {GuardRule}
 */
function identityRow(id, key, list, why, extra = {}) {
  return Object.freeze({ id, decision: 'deny', switch: 'agent-identity', [key]: Object.freeze(list), why, ...extra });
}
/** Claude Code's permission rules for a list of rows: a words row as its words then `*`, a contains row as its parts between `*`s. */
const permissionsOf = (/** @type {readonly GuardRule[]} */ rows) => {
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
// adds under cleanerAsk. The builder's copy is in shared.mjs, held equal to this one by a test.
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
export const GUARD_SCRIPTS = Object.freeze(['guard', 'env-glob', 'github-commands', 'claude', ...GUARD_FORMATS]);
const GUARD_DEST = '.pact/guard/';
export const GUARD_TABLE_REL = 'pact/guard/rules.json';
export const GUARD_TABLE_DEST = `${GUARD_DEST}rules.json`;
export const guardScriptRel = format => `${GUARD_DEST}${format}.mjs`;
// The builder kit (#203 S6; #262), the install's own copy of seam A's list in
// gates/shared.mjs: installed under pact/builder/ in the repo's own layout
// whenever /scriptorium installs. Its gate files are the only gate files that
// ever install. The agents and the presets go by pattern.
export const BUILDER_KIT = Object.freeze(['builder/build.mjs', 'builder/default-config.mjs', 'builder/parts.mjs', 'builder/scriptorium.html', 'builder/scriptorium.mjs', 'pact/rules.source.md', 'docs/brand/scriptorium/scriptorium-mark.svg', 'examples/pact-config/builder.json', 'gates/harness-render.mjs', 'gates/harnesses.mjs', 'gates/install-core.mjs', 'gates/render-core.mjs', 'gates/render.mjs', 'gates/shared.mjs', 'gates/strict-json.mjs', 'harnesses/known.json', 'pact/deps-load.mjs', 'pact/guard/env-glob.mjs', 'pact/guard/github-commands.mjs']);
export const BUILDER_KIT_PATTERNS = Object.freeze([/^pact\/agents\/[^/]+\.md$/, /^pact\/commands\/[^/]+\.md$/, /^pact\/workflows\/[^/]+\.md$/, /^pact\/review\.md$/, /^pact\/posting\.md$/, /^pact\/settings\.overlay\.json$/, /^builder\/presets\/[^/]+\.json$/, /^builder\/default-config\/config\.json$/, /^builder\/default-config\/blocks\/[^/]+\.md$/]);
export const inKit = rel => BUILDER_KIT.includes(rel) || BUILDER_KIT_PATTERNS.some(re => re.test(rel));
const KIT_DEST = '.pact/builder/';
// The unrendered rules file, which the install copies into the stage for the kit; never in a commit.
export const KIT_RULES_REL = 'pact/rules.source.md';
// The kit's files outside pact/, gates/ and builder/, staged by exact path.
export const KIT_EXTRA = Object.freeze(['docs/brand/scriptorium/scriptorium-mark.svg', 'examples/pact-config/builder.json']);
// The command that brings the kit. It installs whenever its file is in the commit (#262: the builder is part of the pact).
export const KIT_COMMAND = 'scriptorium';
export const RULES_REL = 'pact/rules.md';
// Where the install writes each harness's render in the stage; isStaged takes no commit's file there.
export const RENDERED_REL = 'rendered/';
// The work file (PACT-382): the rules source below its pact:work line, one for every harness.
export const WORK_RENDER = `${RENDERED_REL}work.md`;
export const WORK_DEST = '.pact/work.md';
// Each agent format's names for the pact's tools; a tool with no name here is dropped from the agent.
// Antigravity's are the names its command line gives a subagent (agy 1.6.3). It has none for Glob, Grep or WebFetch:
// it takes the documented find_by_name, grep_search and read_url_content, and gives the agent nothing for them.
export const TOOL_TABLES = Object.freeze({
  'antigravity-md': Object.freeze({ Read: 'read_file', Bash: 'run_command', WebSearch: 'search_web' }),
});
export const OVERLAY_REL = 'pact/settings.overlay.json';
// The review procedure file (#261): staged here, installed to one fixed live path.
export const REVIEW_REL = 'pact/review.md';
export const REVIEW_DEST = '.pact/review.md';
// The diagram format file review.md points to: staged and installed beside it.
export const REVIEW_DIAGRAMS_REL = 'pact/review-diagrams.md';
export const REVIEW_DIAGRAMS_DEST = '.pact/review-diagrams.md';
// The posting procedure (PACT-335): staged and installed beside the review file.
export const POSTING_REL = 'pact/posting.md';
export const POSTING_DEST = '.pact/posting.md';
// The tree check (PACT-335), for a harness that can't hold an agent to its tools: staged and installed beside the review file.
export const TREE_CHECK_REL = 'pact/tree-check.md';
export const TREE_CHECK_DEST = '.pact/tree-check.md';
/** The folder every harness's skills are linked from. */
export const SKILLS_DEST = '.pact/skills/';
// Every path the install works with is relative to the home folder.
export const NEUTRAL_REL = '.pact';
/** The harness id the neutral home's own files carry in the record and the backups; no harness may take it. */
export const PACT_ID = 'pact';
export const HARNESS_ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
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
export const JSON_DEPTH_MAX = 64;
// Settings that run a command, load code or reach a tool server: the names
// seam A refuses in the overlay (BANNED_SETTINGS in gates/seam-a-core.mjs).
// `hooks` left this list in #482: the overlay carries the pact's own hooks
// block, which the allow-list holds exactly.
export const BANNED_SETTINGS = Object.freeze(['mcpServers', 'statusLine', 'fileSuggestion', 'apiKeyHelper', 'awsAuthRefresh', 'awsCredentialExport', 'otelHeadersHelper', 'enabledPlugins', 'extraKnownMarketplaces', 'enableAllProjectMcpServers', 'enabledMcpjsonServers']);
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
  constructor(rule, why, outcome = 'Nothing was changed.') {
    super(why);
    this.rule = rule;
    this.why = why;
    this.outcome = outcome;
  }
}
const refuse = (rule, why, outcome) => {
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
// harnesses.mjs refuses a fault in the pact's own known.json as harness-known, so these are the person's own.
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
  'deps-native': `NEXT: the install takes a native binary only from an @napi-rs/keyring platform package on gates/deps.mjs's KEYRING_PLATFORMS list, at node_modules' top level; take the package the line names out of pact/deps, or add it to that list in a reviewed change, ${DRY_AGAIN}`,
  'deps-busy': "NEXT: close every session or program that runs a pact tool or hook (they hold ~/.pact/deps open), then run the dry run again and apply with the exact command it prints.",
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

/** The NEXT line for a refusal's rule, or null for a rule no entry, list or family covers (which a test refuses). @param {string} rule @returns {string | null} */
export function nextFor(rule) {
  if (Object.hasOwn(NEXT_FOR, rule)) return NEXT_FOR[/** @type {keyof typeof NEXT_FOR} */ (rule)];
  if (INTERNAL_RULES.includes(rule)) return INTERNAL_NEXT;
  const family = NEXT_FAMILIES.find(([start]) => rule.startsWith(start));
  return family ? family[1] : null;
}

/**
 * The NEXT line for a refusal in this run: a release's run, which the bootstrap
 * started, names the bootstrap's own command for a cache that lacks a package,
 * since the clone's install is not what the owner typed.
 * @param {string} rule @param {{ release: string | null, home: string | null }} run @returns {string | null}
 */
export function nextForRun(rule, { release, home }) {
  if (rule !== 'deps-not-cached' || release === null) return nextFor(rule);
  return `NEXT: npm's cache lacks a package pact/deps pins. Read the registry line above; if it is the registry you mean to fetch from, run the command again with --fetch, from your home folder: npx @mephistopheles4/the-pact@${release.slice(1)} --default --fetch${home === null ? '' : ` --home '${home}'`}`;
}

/**
 * The NEXT line for a package refusal on the launcher's Scriptorium choice
 * (gates/launch-builder.mjs): the person ran the launcher, not an install's dry run.
 * @param {string} rule @returns {string}
 */
export function nextForBuilder(rule) {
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

// ------------------------------------------------------------ the command line

const FLAGS = new Set(['--apply', '--fetch']);
const VALUED = new Set(['--commit', '--rendered-hash', '--home', '--review-folder', '--project-folder', '--release']);
const PATH_OPTIONS = ['--home', '--review-folder', '--project-folder'];
const SAFE_PATH = /^[A-Za-z0-9 ._\-:\\/]+$/;
// A stable release tag (vX.Y.Z, major >= 1) accepted by --release, and the wider record pattern
// kept read-only so existing ~/.pact/install.json records from legacy v1.<n>.0-(beta|rc).<k> installs still load.
const STABLE_RELEASE_RE = /^v([1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const RECORD_RELEASE_RE = /^v([1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-(beta|rc)\.([1-9]\d{0,8}))?$/;

/**
 * The command line, strictly (S4): known options only, spelled exactly, each
 * once, a value as the next word. Nothing is read from the environment. Option
 * names are shown cleaned; values never are.
 */
export function parseArgs(argv, platform) {
  const win = platform === 'win32';
  const given = new Map();
  const unread = [];
  for (let i = 0; i < argv.length; i++) {
    const w = argv[i];
    if (FLAGS.has(w) && !given.has(w)) given.set(w, true);
    else if (VALUED.has(w) && !given.has(w)) {
      if (i + 1 >= argv.length) refuse('args-no-value', `${w} needs a value after it.`);
      given.set(w, argv[++i]);
    } else unread.push(w);
  }
  if (unread.length) {
    const names = unread.filter(w => w.startsWith('-')).map(w => {
      // Only the part before an = is a name; a value typed after one is never shown (S4).
      const n = w.split('=')[0].replace(/[^A-Za-z0-9-]/g, '?');
      return n.length > 40 ? `${n.slice(0, 40)}...` : n;
    });
    const words = unread.length === 1 ? '1 word' : `${unread.length} words`;
    refuse('args-unread', `the command line holds ${words} the script does not read${names.length ? ` (${names.join(', ')})` : ''}. Check each option's spelling.`);
  }
  for (const opt of PATH_OPTIONS) {
    if (!given.has(opt)) continue;
    const v = given.get(opt);
    if (/^[\\/]{2}/.test(v)) refuse('path-network', `${opt} names a network or device path; give a full path on this machine.`);
    if (!(win ? /^[A-Za-z]:[\\/]/.test(v) : v.startsWith('/'))) {
      refuse('path-not-full', opt === '--home' ? '--home must be a full path, such as the default (your home folder). A hash goes after --rendered-hash.' : `${opt} must be a full path.`);
    }
    if (!SAFE_PATH.test(v) || (win && v.indexOf(':', 2) >= 0)) refuse('path-chars', `${opt} holds a character the install does not take in a path: only letters, digits, spaces and . _ - : \\ / are taken. Use a folder whose full path holds only those.`);
  }
  // The bootstrap names the release it cloned, so the record holds it.
  if (given.has('--release') && !STABLE_RELEASE_RE.test(given.get('--release'))) refuse('args-release', '--release takes a stable release tag, such as v1.1.0.');
  if (given.has('--review-folder') && given.has('--project-folder')) refuse('args-review-project', '--review-folder is for a home install; a project install writes no review output.');
  if (given.has('--apply') && given.has('--fetch')) refuse('args-fetch-apply', '--fetch is for the dry run: it lets npm fetch what its cache lacks.');
  if (given.has('--apply') && !given.has('--commit')) refuse('args-apply-commit', '--apply needs --commit with the full commit id the dry run printed.');
  return {
    apply: given.has('--apply'),
    fetch: given.has('--fetch'),
    commit: given.get('--commit') ?? null,
    renderedHash: given.has('--rendered-hash') ? given.get('--rendered-hash') : null,
    home: given.get('--home') ?? null,
    reviewFolder: given.get('--review-folder') ?? null,
    projectFolder: given.get('--project-folder') ?? null,
    release: given.get('--release') ?? null,
    paths: PATH_OPTIONS.filter(o => given.has(o)).map(o => [o, given.get(o)]),
  };
}

/**
 * The apply command a dry run prints, runnable as typed (S12): the dry run's
 * paths, single-quoted, then --apply --commit, and the hash when a
 * configuration applies. For a release (`from`), the script is the clone's own
 * by its full path, so the line runs from any folder, and the release goes with
 * it.
 */
export function applyLine(paths, commit, renderedHash, platform, from = null) {
  const win = platform === 'win32';
  // The script's path holds the home folder, which may hold a quote.
  const quoted = s => `'${s.replaceAll("'", win ? "''" : "'\\''")}'`;
  const script = from ? quoted(from.script) : 'gates/install.mjs';
  const head = `${win ? '$env:NODE_OPTIONS = $null;' : 'env -u NODE_OPTIONS'} node ${script}`;
  const opts = `${paths.map(([o, v]) => ` ${o} '${v}'`).join('')}${from ? ` --release ${from.release}` : ''}`;
  return `${head}${opts} --apply --commit ${commit}${renderedHash ? ` --rendered-hash ${renderedHash}` : ''}`;
}

// ------------------------------------------------------------ the commit's tree

/** True for a path the install stages: AGENTS.md, the KIT_EXTRA files, builder/, pact/ (the pact's tools in pact/tools/ among it, #280), harnesses/, and gates/ but its tests. */
export const isStaged = rel => rel === 'AGENTS.md' || KIT_EXTRA.includes(rel) || (/^(builder|pact|gates|harnesses)\//.test(rel) && !/^gates\/((tests|eslint|mdlint|typecheck)\/|package(-lock)?\.json$)/.test(rel));

/**
 * The commit's tree from `ls-tree -r -z` bytes (S6, G7), checked again from
 * committed code: every record well-formed, and every staged path a plain
 * file with safe segments, no two differing only in case. Returns the staged
 * paths and their blob ids, in listed order.
 */
export function parseTree(bytes) {
  const staged = new Map();
  const folded = new Set();
  for (const rec of Buffer.from(bytes).toString('utf8').split('\0')) {
    if (rec === '') continue;
    const m = /^(\d{6}) (\w+) ([0-9a-f]{40})\t([\s\S]+)$/.exec(rec);
    if (!m) refuse('tree-record', 'git listed the commit in a form the install does not read.');
    const [, mode, type, id, rel] = m;
    if (!isStaged(rel)) continue;
    const shownRel = rel.replace(/[^A-Za-z0-9._/-]/g, '?');
    if (mode !== '100644' || type !== 'blob') refuse('tree-mode', `the commit holds ${shownRel} with file mode ${mode}; only plain files (100644) are installed.`);
    for (const seg of rel.split('/')) if (!/^[A-Za-z0-9._-]+$/.test(seg) || seg === '.' || seg === '..') refuse('tree-segment', `the commit holds a path with unsafe characters: ${shownRel}.`);
    if (folded.has(rel.toLowerCase())) refuse('tree-case', `the commit holds two paths that differ only in case: ${shownRel}.`);
    folded.add(rel.toLowerCase());
    staged.set(rel, id);
  }
  return staged;
}

/** A blob's bytes against its id: the stage holds exactly the commit's bytes (S6, G9). */
export function checkStagedBlob(rel, id, actualId) {
  if (actualId !== id) refuse('stage-blob', `the bytes staged for ${rel.replace(/[^A-Za-z0-9._/-]/g, '?')} are not its blob.`);
}

// ------------------------------------------------------------ the checkout behind the last install (#407)

/**
 * The bootstrap's `git rev-list <commit>`, as a Set: each line 40 lower-case
 * hex, one trailing empty line allowed, and the commit itself listed, since
 * rev-list always lists its start. Its refusals name nothing from the file.
 */
export function parseReachable(bytes, commit) {
  const lines = Buffer.from(bytes).toString('latin1').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  if (!lines.includes(commit) || !lines.every(l => /^[0-9a-f]{40}$/.test(l))) refuse('reachable-malformed', "the install bootstrap's list of this commit's history is not in the form it writes.");
  return new Set(lines);
}

/**
 * The fixed machine-readable line a home dry run prints right before the
 * "Dry run only." footer, so the bootstrap knows whether to offer an
 * interactive TTY apply prompt without scraping human-readable warning text.
 * @param {{ stops: string[], warnings: number, securityDefaults: boolean, identity: boolean }} info
 * @returns {string}
 */
export function dryRunPromptLine({ stops, warnings, securityDefaults, identity }) {
  const sorted = [...new Set(stops)].sort();
  const tail = `warnings: ${warnings}, security-defaults: ${securityDefaults ? 'yes' : 'no'}, identity: ${identity ? 'yes' : 'no'}`;
  return sorted.length === 0 ? `Prompt: ready (${tail})` : `Prompt: skip (${sorted.join(', ')}; ${tail})`;
}

/**
 * The warning that this install is behind the last one, or null.
 * A checkout (`release` null) is checked against the last install's
 * commit: none with no record, at that commit, or when it is in this commit's
 * history, compared lower-cased. A release is compared by number with the
 * recorded one, since its clone holds no history; after a checkout install at
 * another commit it can only say so. Only a commit id or a release tag is
 * printed; anything else in the record shows as fixed words (S5).
 */
export function behindLine(recordCommit, commit, reachable, release = null, recordRelease = null) {
  if (recordCommit === null) return null;
  const last = recordCommit.toLowerCase();
  if (release !== null && recordRelease !== null) {
    // By number: major, minor, patch, then every -rc below every -beta below the stable release, then k.
    const rank = tag => {
      const m = RECORD_RELEASE_RE.exec(tag);
      return [Number(m[1]), Number(m[2]), Number(m[3]), { rc: 0, beta: 1 }[m[4]] ?? 2, Number(m[5] ?? 0)];
    };
    const [a, b] = [rank(release), rank(recordRelease)];
    const i = a.findIndex((v, at) => v !== b[at]);
    return i >= 0 && a[i] < b[i] ? `WARN: the release ${release} is lower than the last install's ${recordRelease}: this install is behind the last install, and installing rolls the pact back.` : null;
  }
  if (last === commit || reachable.has(last)) return null;
  const named = /^[0-9a-f]{40}$/.test(last) ? ` ${last}` : ', a commit id the install does not read,';
  if (release !== null) return `WARN: the last install came from a checkout at commit${named} and a release clone holds no history, so the install can't tell whether ${release} is older. Check that the release holds that commit before you apply.`;
  return `WARN: the last install's commit${named} is not in this checkout's history: this checkout is behind it or on another line. Installing may roll the pact back; fast-forward the checkout first, unless you mean to.`;
}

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
const targetOk = (kind, v) => typeof v === 'string' && isCanonical(v) && v.split('/')[0].toLowerCase() !== NEUTRAL_REL && !isSecretStore(v) && (kind !== 'rules' || /\.md$/i.test(v)) && (kind !== 'settings' || /\.json$/i.test(v));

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
  const codexHandoffs = entries.find((/** @type {{ path: string, key: string, value: unknown }} */ e) => e.path === CODEX_CONFIG_REL && e.key === CODEX_HANDOFFS_KEY && typeof e.value === 'string')?.value ?? null;
  const codexHandoffsCreatedTable = entries.some((/** @type {{ path: string, key: string, value: unknown }} */ e) => e.path === CODEX_CONFIG_REL && e.key === CODEX_HANDOFFS_TABLE_KEY && e.value === true);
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

// ------------------------------------------------------------ the gate's fingerprints

/**
 * The gate block (S6, G11): every gate file but the tests, against the
 * record's.
 */
export function gateBlock(gateNow, recordGate) {
  const then = new Map(recordGate);
  let lines;
  if (!then.size) lines = ['Gate: no gate recorded at the last install'];
  else {
    const added = [];
    const changed = [];
    const removed = [];
    for (const [k, v] of gateNow) {
      if (!then.has(k)) added.push(k);
      else if (then.get(k).toLowerCase() !== v.toLowerCase()) changed.push(k);
    }
    for (const k of then.keys()) if (!gateNow.has(k)) removed.push(k);
    const order = [];
    for (const k of gateNow.keys()) order.push(added.includes(k) ? `  added ${k}` : changed.includes(k) ? `  changed ${k}` : null);
    const changes = [...order.filter(Boolean), ...removed.map(k => `  removed ${formatPlain(k)}`)];
    lines = changes.length ? ['Gate: CHANGED since the last install', ...changes] : ['Gate: unchanged since the last install'];
  }
  return lines;
}

// ------------------------------------------------------------ a check's verdict

/** A FAIL line that names a file the person wrote: the pact's own default configuration fails under the same ids. */
const OWN_FILE_FAIL_RE = /^FAIL [a-z-]+: \.(?:pact\/(?:config\.json|blocks\/)|claude\/pact-config\.json)/;

/** ADR 0032's control 4: a check passes only when it did not fail and its last line is RESULT: pass. */
export function checkVerdict(report, what) {
  const lines = outputLines(report.lines);
  if (report.failed && lines.some(l => OWN_FILE_FAIL_RE.test(l))) refuse('verdict-config', `${what} failed.`);
  if (report.failed) refuse('verdict-failed', `${what} failed.`);
  if (lines[lines.length - 1] !== 'RESULT: pass') refuse('verdict-last-line', `${what} did not end with "RESULT: pass".`);
  return lines;
}

// ------------------------------------------------------------ the renderer's lines

const RETIRED_BLOCK_RE = /^RETIRED-NAME block (moves|tiers|sensitive|workflow|lenses|qualities|cost-limits) ([a-z-]+)$/;
// An edit the configuration takes from its base, the pact's default (PACT-169), ends in the word default.
const EDIT_RE =/^EDIT (moves|tiers|sensitive|workflow|lenses|qualities|cost-limits) (?:(remove)|(replace|add-after) ([0-9a-f]{64}) ([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+){0,7}))( default)?$/;
const BASE_RE = /^BASE default ([0-9a-f]{64})$/;
const SAME_AS_DEFAULT_RE = /^SAME-AS-DEFAULT (moves|tiers|sensitive|workflow|lenses|qualities|cost-limits)$/;
const AGENT_RE = /^AGENT ([a-z-]+) (\S+) (\S+) ([0-9a-f]{64}) (plain|security-set) (default|override) (local|egress)$/;
const VALUE_RE = /^VALUE (usage-pause|usage-pause-session) (0|[1-9][0-9]?|100)$/;
// #482: a home render may also report the auto-compact window; a project render never does.
const HOME_VALUE_RE = /^VALUE (?:(usage-pause|usage-pause-session) (0|[1-9][0-9]?|100)|(usage-pause) (off)|(auto-compact-window) (0|[1-9][0-9]{5,6})|(agent-identity) (on|off)|(password-manager) (proton-pass|1password))$/;
// The settings the pact retired (#564): the install's own copy of RETIRED_SETTINGS in gates/render-core.mjs, as it keeps AGENT_NAMES. Each copy is pinned to the same value by its own test (install-core and builder-page).
// The render reports each one a file sets as `RETIRED-SETTING <name> <true|false>`, at most once; the line changes nothing in the rules file.
export const RETIRED_SETTINGS = Object.freeze(['checkpoint-stops', 'setup-offer']);
// What the WARN tells a file that set one to true.
const RETIRED_TAILS = Object.freeze({ 'checkpoint-stops': 'the setting has no effect, and the rules file says what a session waits for', 'setup-offer': 'sessions no longer offer project setup' });
const RETIRED_SETTING_RE = /^RETIRED-SETTING ([a-z-]+) (true|false)$/;
/** The retired setting `l` reports, as [name, 'true'|'false'], or null when `l` is no such line: an unknown name is refused by the caller. */
function retiredSettingOf(l) {
  const m = RETIRED_SETTING_RE.exec(l);
  if (!m) return null;
  const name = RETIRED_SETTINGS.find(s => s === m[1]);
  return name ? [name, m[2]] : null;
}
// The auto-compact window (#482): the install's own copy of the default in gates/render-core.mjs, as it keeps PACT_TOOLS. A test holds them equal.
export const AUTO_COMPACT_DEFAULT = 400000;
const AUTO_COMPACT_MIN = 100000;
const AUTO_COMPACT_MAX = 1000000;
const AUTO_COMPACT_STEP = 10000;
/** Whether `n` is a window the install takes: 0 (off), or 100000 to 1000000 in steps of 10000. */
export const compactWindowOk = n => n === 0 || (Number.isInteger(n) && n >= AUTO_COMPACT_MIN && n <= AUTO_COMPACT_MAX && (n - AUTO_COMPACT_MIN) % AUTO_COMPACT_STEP === 0);
/** The window the install uses: the reported value, else the default. 0 is off. */
export const compactWindow = parsed => (parsed.values.has('auto-compact-window') ? Number(parsed.values.get('auto-compact-window')) : AUTO_COMPACT_DEFAULT);
/** The WARN a retired setting draws in a dry run: `where` is "the user configuration", "the pact's default configuration" or "the project configuration"; fixed words only, since the value is `true` or `false`. */
function retiredSettingWarn(name, value, where) {
  const tail = value === 'true' ? `: ${RETIRED_TAILS[/** @type {keyof typeof RETIRED_TAILS} */ (name)]}` : '; false changes nothing';
  return `  WARN: ${where} sets ${name}, which the pact retired${tail}. Take the key out.`;
}
/**
 * Whether the usage-pause hook installs: while either line is
 * set. usage-pause has a default, so only a reported `VALUE usage-pause off`
 * with no usage-pause-session line turns it off.
 */
export const usageOn = parsed => parsed.values.get('usage-pause') !== 'off' || parsed.values.has('usage-pause-session');
/** Whether the agent-identity switch is on (#603): only a reported `VALUE agent-identity on`; no line means off. */
export const identitySwitchOn = parsed => parsed.values.get('agent-identity') === 'on';
// A first install's closing line (PACT-162).
const FIRST_INSTALL_LINE = 'New here? Run /pact:inscribe in a project to set it up (pact-inscribe in Codex and Antigravity).';
/**
 * The line a first apply ends with, or null: there was an earlier record, or the command is not among those that install (`on`).
 * @param {object | null} record
 * @param {string[]} on
 */
export const firstInstallLine = (record, on) => (record === null && on.includes('inscribe') ? FIRST_INSTALL_LINE : null);
const COMMANDS_RE = /^COMMANDS (none|empty|[a-z-]+(?:,[a-z-]+)*)$/;
const COMMANDS_OFF_RE = /^COMMANDS_OFF (none|empty|[a-z-]+(?:,[a-z-]+)*)$/;
const TOOLS_RE = /^TOOLS (none|[a-z-]+(?:,[a-z-]+)*)$/;
const DECISION_MODEL_RE = /^DECISION-MODEL (clef-flash|clef-full)$/;
// What a configuration may still name of the coverage hint, which the pact removed (PACT-392): `coverage` on the tools list and
// `jev` as the decision model. The render reports each at most once and turns neither on.
const HINT_GONE_RE = /^HINT-GONE (coverage|jev)$/;
// A skill source's path (#183 T4a), as the renderer checks it: owner/name, a full commit, a relative folder whose last segment is the skill's name.
const SKILL_LINE_RE = /^SKILL ([A-Za-z0-9][A-Za-z0-9-]*\/(?!\.+ )(?![A-Za-z0-9._-]*\.[Gg][Ii][Tt] )[A-Za-z0-9._-]+) ([0-9a-f]{40}) ([A-Za-z0-9._][A-Za-z0-9._-]*(?:\/[A-Za-z0-9._][A-Za-z0-9._-]*)*)$/;
const SKILL_PATHS_MAX = 100;
const WORKFLOW_LINE_RE = /^WORKFLOW ([a-z0-9][a-z0-9-]{0,63}) ([a-z0-9][a-z0-9-]{0,63}\.md) ([0-9a-f]{64}) ([0-9a-f]{64})( default)?$/;
// A shipped workflow file the sensitive key or an edit of `sensitive` changes (PACT-374): its hash in the commit, then the output's.
const SHIPPED_WORKFLOW_RE = /^SHIPPED-WORKFLOW ([a-z0-9][a-z0-9-]{0,63}) ([0-9a-f]{64}) ([0-9a-f]{64})$/;
const SENSITIVE_KEPT_RE = /^SENSITIVE-KEPT (?:(inline)|workflow ([a-z0-9][a-z0-9-]{0,63}))$/;
const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const WORKFLOWS_MAX = 12;
// The pact's default configuration (#183 T4a): the stage folder the renderer
// reads when the home folder holds no user file, and the preset it is
// generated from, by title (a test holds the title equal to the preset's).
export const DEFAULT_CONFIG_DIR = 'builder/default-config';
export const DEFAULT_CONFIG_NAME = 'Level 3 · Full';

/**
 * The renderer's lines (S6, R5 to R8), every one before RESULT matched to one
 * exact pattern, in these counts: one RENDERED, one DIFF, one CONFIG, one
 * COMMANDS; with a user configuration one DIGEST that must be the digest of
 * the reported hashes, at most one VALUE per setting, one EDIT per open part
 * and one AGENT per lens; with none, none of those, and COMMANDS none. The
 * COMMANDS line names pact commands, each once, in PACT_COMMANDS order (#203).
 * One TOOLS line follows it straight after, naming pact tools the same way
 * (#280), and none with no configuration. At most one DECISION-MODEL line
 * follows, none with no configuration, and HINT-GONE lines only after the
 * TOOLS line, each name once. At most one SENSITIVE line, when the
 * configuration holds a sensitive key (PACT-155), none with no configuration.
 * A CONFIG line names a user file, the pact's default (#183 T4a) or none; the
 * digest is taken over "user" or "default" to match. SKILL lines follow the
 * TOOLS line, one per skill path, none with no configuration (#183 T4a).
 * With a base (PACT-169), one BASE line in a user configuration only; an EDIT,
 * WORKFLOW or SENSITIVE line the base gave ends in default, and needs the
 * BASE line; the digest takes the default's lines after the user's. A
 * SAME-AS-DEFAULT line names a part the user replaces, once. SHIPPED-WORKFLOW,
 * SENSITIVE-KEPT and SENSITIVE-ROUTE lines come only with a sensitive key or an
 * edit of `sensitive` (PACT-374).
 * `hash` is sha256 over bytes, as hex.
 */
export function parseRenderLines(lines, { project, hash }) {
  let renderHash = null;
  let diffHash = null;
  let digest = null;
  const configs = [];
  const values = new Map();
  const edits = new Map();
  const blockHashes = new Map();
  // The blocks a base's sections were read from, in the default folder (PACT-169).
  const defaultBlockHashes = new Map();
  let base = null;
  const sameAsDefault = [];
  const retiredNames = [];
  const retiredSettings = new Map();
  const agentSets = new Map();
  let commands = null;
  let commandsKeyPresent = false;
  let commandsOff = null;
  let commandsOffKeyPresent = false;
  let tools = null;
  let decisionModel = null;
  /** @type {string[]} */
  const hintGone = [];
  /** @type {boolean | 'default'} The base gave it when 'default' (PACT-169). */
  let sensitive = false;
  let sensitiveRouteUnshown = false;
  /** @type {(string | null)[]} The workflows whose own paragraph stayed, null for an inline stage table. */
  const sensitiveKept = [];
  /** @type {{ id: string, sourceSha256: string, renderedSha256: string }[]} */
  const shippedWorkflows = [];
  let commandsAt = -1;
  let commandsOffAt = -1;
  let toolsAt = -1;
  let skillAt = -1;
  const workflows = [];
  const skills = [];
  for (const [at, l] of lines.slice(0, -1).entries()) {
    let m;
    if ((m = /^RENDERED ([0-9a-f]{64})$/.exec(l))) {
      if (renderHash) refuse('render-two-hashes', 'the renderer reported two output hashes.');
      renderHash = m[1];
    } else if ((m = /^DIFF ([0-9a-f]{64})$/.exec(l))) {
      if (diffHash) refuse('render-two-diffs', 'the renderer reported two diff hashes.');
      diffHash = m[1];
    } else if ((m = EDIT_RE.exec(l))) {
      const mark = m[1];
      if (edits.has(mark)) refuse('render-edit-twice', 'the renderer reported one open part edited twice.');
      const source = m[6] ? 'default' : 'user';
      const from = source === 'default' ? { source } : {};
      if (m[2]) edits.set(mark, { op: 'remove', sha256: null, path: null, ...from });
      else {
        const bp = m[5];
        const hashes = source === 'default' ? defaultBlockHashes : blockHashes;
        if (bp.length > 200 || bp.split('/').some(s => s === '.' || s === '..' || s.endsWith('.'))) refuse('render-block-path', 'the renderer reported a block path the install does not read.');
        if (hashes.has(bp) && hashes.get(bp) !== m[4]) refuse('render-block-changed', 'the renderer reported two hashes for one block file: it changed while it was read.');
        hashes.set(bp, m[4]);
        edits.set(mark, { op: m[3], sha256: m[4], path: bp, ...from });
      }
    } else if ((m = RETIRED_BLOCK_RE.exec(l))) {
      const retired = RETIRED_AGENTS.find(a => a === m[2]);
      if (!retired) refuse('render-unknown-line', 'the renderer printed a line the install does not read.');
      if (retiredNames.some(r => r.mark === m[1] && r.agent === retired)) refuse('render-retired-twice', 'the renderer reported one retired name twice.');
      retiredNames.push({ mark: m[1], agent: retired });
    } else if ((l === 'SENSITIVE set' || l === 'SENSITIVE set default') && !sensitive) sensitive = l === 'SENSITIVE set' ? true : 'default';
    else if (l === 'SENSITIVE-ROUTE unshown' && !sensitiveRouteUnshown) sensitiveRouteUnshown = true;
    else if ((m = SENSITIVE_KEPT_RE.exec(l)) && !sensitiveKept.includes(m[2] ?? null)) sensitiveKept.push(m[2] ?? null);
    else if ((m = SHIPPED_WORKFLOW_RE.exec(l))) {
      const id = m[1];
      if (toolsAt < 0 || skillAt >= 0) refuse('render-unknown-line', 'the renderer printed a line the install does not read.');
      if ([...workflows, ...shippedWorkflows].some(w => w.id === id)) refuse('render-workflow-twice', 'the renderer reported one workflow playbook twice.');
      shippedWorkflows.push({ id, sourceSha256: m[2], renderedSha256: m[3] });
    } else if ((m = BASE_RE.exec(l))) {
      if (base) refuse('render-base', 'the renderer reported two bases.');
      base = m[1];
    } else if ((m = SAME_AS_DEFAULT_RE.exec(l))) {
      if (sameAsDefault.includes(m[1])) refuse('render-same-as-default', 'the renderer named one part twice as matching the default.');
      sameAsDefault.push(m[1]);
    }
    else if (l === 'CONFIG none') configs.push({ kind: 'none' });
    else if ((m = /^CONFIG (user|default) ([0-9a-f]{64})$/.exec(l))) configs.push({ kind: m[1], sha256: m[2] });
    else if ((m = SKILL_LINE_RE.exec(l))) {
      const segs = m[3].split('/');
      const last = segs[segs.length - 1];
      if (toolsAt < 0 || segs.some(g => g === '.' || g === '..') || /^[.-]/.test(last)) refuse('render-unknown-line', 'the renderer printed a line the install does not read.');
      if (skills.some(k => k.name.toLowerCase() === last.toLowerCase())) refuse('render-skill-twice', 'the renderer reported two skill paths that install under one name.');
      if (skillAt < 0) skillAt = at;
      skills.push({ repo: m[1], commit: m[2], path: m[3], name: last });
    } else if ((m = WORKFLOW_LINE_RE.exec(l))) {
      if (toolsAt < 0 || skillAt >= 0 || WINDOWS_RESERVED_RE.test(m[1]) || WINDOWS_RESERVED_RE.test(m[2])) refuse('render-unknown-line', 'the renderer printed a line the install does not read.');
      if ([...workflows, ...shippedWorkflows].some(w => w.id === m[1])) refuse('render-workflow-twice', 'the renderer reported one workflow playbook twice.');
      if (workflows.length >= WORKFLOWS_MAX) refuse('render-workflow-count', `the renderer reported more than ${WORKFLOWS_MAX} workflow playbooks.`);
      const source = m[5] ? 'default' : 'user';
      const hashes = source === 'default' ? defaultBlockHashes : blockHashes;
      if (hashes.has(m[2]) && hashes.get(m[2]) !== m[3]) refuse('render-block-changed', 'the renderer reported two hashes for one block file: it changed while it was read.');
      hashes.set(m[2], m[3]);
      workflows.push({ id: m[1], file: m[2], blockSha256: m[3], renderedSha256: m[4], ...(source === 'default' ? { source } : {}) });
    }
    else if ((m = /^DIGEST ([0-9a-f]{12})$/.exec(l))) {
      if (digest) refuse('render-two-digests', 'the renderer reported two configuration digests.');
      digest = m[1];
    } else if ((m = AGENT_RE.exec(l))) {
      const name = AGENT_NAMES.find(a => a === m[1]);
      const modelOk = AGENT_MODEL_RE.test(m[2]);
      if (!name || !modelOk || !AGENT_EFFORTS.includes(m[3])) refuse('render-unknown-line', 'the renderer printed a line the install does not read.');
      if (agentSets.has(name)) refuse('render-agent-twice', 'the renderer reported one agent setting twice.');
      agentSets.set(name, { model: m[2], effort: m[3], sha256: m[4], security: m[5] === 'security-set', override: m[6] === 'override', egress: m[7] === 'egress' });
    } else if ((m = HOME_VALUE_RE.exec(l))) {
      const name = m[1] ?? m[3] ?? m[5] ?? m[7] ?? m[9];
      const value = m[2] ?? m[4] ?? m[6] ?? m[8] ?? m[10];
      if (name === 'auto-compact-window' && !compactWindowOk(Number(value))) refuse('render-unknown-line', 'the renderer printed a line the install does not read.');
      if (values.has(name)) refuse('render-value-twice', 'the renderer reported one setting twice.');
      values.set(name, value);
    } else if ((m = retiredSettingOf(l))) {
      if (retiredSettings.has(m[0])) refuse('render-retired-setting-twice', 'the renderer reported one retired setting twice.');
      retiredSettings.set(m[0], m[1]);
    } else if ((m = COMMANDS_RE.exec(l))) {
      if (commands) refuse('render-commands-twice', 'the renderer reported two commands lines.');
      commandsKeyPresent = m[1] !== 'none';
      const names = m[1] === 'none' || m[1] === 'empty' ? [] : m[1].split(',');
      const order = PACT_COMMANDS.filter(c => names.includes(c));
      if (order.length !== names.length || order.some((c, i) => c !== names[i])) refuse('render-unknown-line', 'the renderer printed a line the install does not read.');
      commands = order;
      commandsAt = at;
    } else if ((m = COMMANDS_OFF_RE.exec(l))) {
      if (commandsOff) refuse('render-commands-off-twice', 'the renderer reported two commandsOff lines.');
      commandsOffKeyPresent = m[1] !== 'none';
      const offable = DEFAULT_COMMANDS.filter(c => c !== KIT_COMMAND);
      const names = m[1] === 'none' || m[1] === 'empty' ? [] : m[1].split(',');
      const order = offable.filter(c => names.includes(c));
      if (order.length !== names.length || order.some((c, i) => c !== names[i])) refuse('render-unknown-line', 'the renderer printed a line the install does not read.');
      commandsOff = order;
      commandsOffAt = at;
    } else if ((m = TOOLS_RE.exec(l))) {
      if (tools) refuse('render-tools-twice', 'the renderer reported two tools lines.');
      const names = m[1] === 'none' ? [] : m[1].split(',');
      const order = PACT_TOOLS.filter(c => names.includes(c));
      if (order.length !== names.length || order.some((c, i) => c !== names[i])) refuse('render-unknown-line', 'the renderer printed a line the install does not read.');
      tools = order;
      toolsAt = at;
    } else if ((m = DECISION_MODEL_RE.exec(l)) && toolsAt >= 0 && decisionModel === null) {
      decisionModel = m[1];
    } else if ((m = HINT_GONE_RE.exec(l)) && toolsAt >= 0 && !hintGone.includes(m[1])) {
      hintGone.push(m[1]);
    } else refuse('render-unknown-line', 'the renderer printed a line the install does not read.');
  }
  if (!renderHash || !diffHash || configs.length !== 1) refuse('render-counts', 'the renderer did not report exactly one output hash, one diff hash and one configuration line.');
  if (!commands) refuse('render-commands-missing', 'the renderer did not report which pact commands are on.');
  if (!commandsOff) refuse('render-commands-off-missing', 'the renderer did not report which default pact commands are off.');
  if (!tools) refuse('render-tools-missing', 'the renderer did not report which pact tools are on.');
  if (commandsOffAt !== commandsAt + 1 || toolsAt !== commandsOffAt + 1) refuse('render-unknown-line', "the renderer's COMMANDS_OFF and TOOLS lines do not follow its COMMANDS line in order.");
  if (commands.some(c => commandsOff.includes(c))) refuse('render-unknown-line', 'the renderer printed a line the install does not read.');
  if (skills.length > SKILL_PATHS_MAX) refuse('render-skill-count', `the renderer reported more than ${SKILL_PATHS_MAX} skill paths.`);
  if ((shippedWorkflows.length || sensitiveKept.length || sensitiveRouteUnshown) && !sensitive && !edits.has('sensitive')) refuse('render-sensitive', 'the renderer reported a change to the sensitive-work list that no key and no edit asks for.');
  const config = configs[0];
  if (project && config.kind !== 'none') refuse('render-project-config', "the stage's render on a project install read a configuration.");
  if (config.kind === 'none') {
    if (digest || values.size || edits.size || agentSets.size || retiredNames.length || retiredSettings.size) refuse('render-none-extras', 'the renderer reported a digest, a value, an edit, a retired name or an agent setting with no configuration.');
    if (commandsKeyPresent || commands.length || commandsOffKeyPresent || commandsOff.length) refuse('render-none-extras', 'the renderer reported a pact command with no configuration.');
    if (tools.length) refuse('render-none-extras', 'the renderer reported a pact tool with no configuration.');
    if (decisionModel !== null) refuse('render-none-extras', 'the renderer reported a decision model with no configuration.');
    if (hintGone.length) refuse('render-none-extras', 'the renderer reported a name of the removed coverage hint with no configuration.');
    if (sensitive) refuse('render-none-extras', 'the renderer reported a sensitive key with no configuration.');
    if (workflows.length) refuse('render-none-extras', 'the renderer reported a workflow playbook with no configuration.');
    if (skills.length) refuse('render-none-extras', 'the renderer reported a skill source with no configuration.');
    if (base || sameAsDefault.length) refuse('render-none-extras', "the renderer reported the pact's default beside no configuration.");
  } else {
    // A section from the default needs a base, and a base needs a person's file (PACT-169).
    const fromDefault = [...edits.values()].some(e => e.source === 'default') || workflows.some(w => w.source === 'default') || sensitive === 'default';
    if ((base && config.kind !== 'user') || (fromDefault && !base)) refuse('render-base', "the renderer reported a section from the pact's default with no base in a person's configuration.");
    // A copy of the default is named only for the person's own replace edit.
    for (const mark of sameAsDefault) if (!edits.has(mark) || edits.get(mark).source === 'default' || edits.get(mark).op !== 'replace') refuse('render-same-as-default', "the renderer named a part as matching the default that the person's configuration does not replace.");
    // A retired name is reported only for a part the configuration edits with a block file (#302).
    for (const r of retiredNames) if (!edits.get(r.mark)?.path) refuse('render-retired-no-block', 'the renderer reported a retired name in a part with no edit block.');
    const part = source => [...[...edits.values()].filter(e => (e.source ?? 'user') === source && e.path).map(e => `block ${e.path} ${e.sha256}\n`), ...workflows.filter(w => (w.source ?? 'user') === source).map(w => `workflow ${w.id} ${w.file} ${w.blockSha256}\n`)].join('');
    const text = `${config.kind} ${config.sha256}\n${part('user')}${base ? `default ${base}\n${part('default')}` : ''}`;
    if (digest !== hash(Buffer.from(text, 'ascii')).slice(0, 12)) refuse('render-digest', "the renderer's configuration digest is missing or does not match the configuration hashes it reported.");
  }
  return { renderHash, diffHash, config, digest, values, edits, blockHashes, base, defaultBlockHashes, sameAsDefault, retiredNames, retiredSettings, agentSets, commands, commandsKeyPresent, commandsOff, commandsOffKeyPresent, tools, decisionModel, hintGone, sensitive, sensitiveKept, sensitiveRouteUnshown, workflows, shippedWorkflows, skills };
}

/**
 * The renderer's output folder (S6, R9): exactly its rules file and its diff,
 * plus one agent file per AGENT line and one workflow file per WORKFLOW or SHIPPED-WORKFLOW line,
 * each a plain file within its cap. `entries` are { name, file, link, size }.
 */
export function checkRenderOutput(entries, agentNames, workflowIds = []) {
  const want = ['CLAUDE.md', 'config.diff', ...[...agentNames].map(n => `agent-${n}.md`), ...[...workflowIds].map(id => `workflow-${id}.md`)];
  let ok = entries.length === want.length && want.every(n => entries.filter(e => e.name === n).length === 1);
  if (entries.some(e => !e.file || e.link || e.size > OUT_CAP)) ok = false;
  const rules = entries.find(e => e.name === 'CLAUDE.md');
  if (!ok || rules.size > RULES_CAP) refuse('render-output', 'the renderer did not leave exactly its rules file of at most 1 MiB, its diff, and an agent file only for an agent setting it reported. Unexpected or missing workflow files are refused.');
}

/** Verify a rendered workflow playbook's size and sha256 against the WORKFLOW line. */
export function checkWorkflowFile(wf, rendered, renderedHash) {
  if (rendered.length > RULES_CAP) refuse('workflow-too-big', 'the rendered workflow playbook is larger than 1 MiB.');
  if (renderedHash !== wf.renderedSha256) refuse('workflow-hash', "the rendered workflow playbook's hash does not match the one the renderer reported.");
}

/** A shipped workflow file's hash in the commit against the one the renderer read (PACT-374); `committed` is undefined when the commit holds none. */
export function checkShippedWorkflow(wf, committed) {
  if (committed !== wf.sourceSha256) refuse('workflow-source-hash', "a shipped workflow playbook the renderer changed is not the commit's.");
}

/** The hashes the renderer reported against the bytes it left (R9, R10). */
export function checkRenderedHashes({ rules, diff }, parsed) {
  if (rules !== parsed.renderHash) refuse('render-rules-hash', "the rendered rules file's hash does not match the one the renderer reported.");
  if (diff !== parsed.diffHash) refuse('render-diff-hash', "the diff's hash does not match the one the renderer reported.");
}

const strictUtf8 = b => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b);

/**
 * A rendered agent file against its committed copy (S6, R10): it may differ
 * only in its frontmatter's model and effort lines, which must hold the
 * reported values; the override word must match whether it changed; the
 * committed file holds exactly one tools line, and the egress word must match
 * it; an egress lens must be security-set.
 */
export function checkAgentFile(name, set, committed, rendered, renderedHash) {
  const rel = `pact/agents/${name}.md`;
  if (committed === null) refuse('agent-not-committed', `the configuration sets ${name}, but the commit holds no ${rel}.`);
  if (rendered.length > RULES_CAP) refuse('agent-too-big', 'the rendered agent file is larger than 1 MiB.');
  if (renderedHash !== set.sha256) refuse('agent-hash', "the rendered agent file's hash does not match the one the renderer reported.");
  let newLines;
  let oldLines;
  try {
    newLines = strictUtf8(rendered).split('\n');
    oldLines = strictUtf8(committed).split('\n');
  } catch {
    refuse('agent-utf8', 'the rendered or the committed agent file is not UTF-8.');
  }
  let ok = newLines.length === oldLines.length && newLines.length > 2 && newLines[0] === '---';
  let close = -1;
  for (let i = 1; ok && i < newLines.length; i++) {
    if (newLines[i] === '---') {
      close = i;
      break;
    }
  }
  if (close < 0) ok = false;
  let models = 0;
  let efforts = 0;
  let changed = false;
  for (let i = 0; ok && i < newLines.length; i++) {
    if (i > 0 && i < close) {
      if (newLines[i].startsWith('model:')) {
        models++;
        if (newLines[i] !== `model: ${set.model}`) ok = false;
      }
      if (newLines[i].startsWith('effort:')) {
        efforts++;
        if (newLines[i] !== `effort: ${set.effort}`) ok = false;
      }
    }
    if (newLines[i] === oldLines[i]) continue;
    changed = true;
    if (i <= 0 || i >= close) ok = false;
    else if (!((oldLines[i].startsWith('model:') && newLines[i].startsWith('model:')) || (oldLines[i].startsWith('effort:') && newLines[i].startsWith('effort:')))) ok = false;
  }
  if (!ok || models !== 1 || efforts !== 1) refuse('agent-lines', 'the rendered agent file differs from the committed one beyond its model and effort lines, or does not hold the reported values.');
  if (changed !== set.override) refuse('agent-override', `the renderer's override word for ${name} does not match whether its file changed.`);
  const tools = oldLines.slice(1, close).filter(l => l.startsWith('tools:'));
  const disallowed = oldLines.slice(1, close).filter(l => l.startsWith('disallowedTools:'));
  if (tools.length > 1 || (tools.length === 0 && disallowed.length !== 1)) refuse('agent-tools', `the committed ${rel} does not hold exactly one tools line (or disallowedTools with no tools line).`);
  if ((tools.length === 0 || tools[0] !== 'tools: [Read, Glob, Grep]') !== set.egress) refuse('agent-egress', `the renderer's egress word for ${name} does not match its committed tools line.`);
  if (set.egress && !set.security) refuse('agent-egress-security', `the renderer called ${name} egress but not security-set.`);
}

// ------------------------------------------------------------ the project install (J1 to J4)

export const PROJECT_LEFT = "The project's .claude/rules folder may hold what the write left; nothing was installed in the home folder.";

/** A path the platform calls fully qualified: a drive path or a UNC path on Windows, a rooted one elsewhere. */
const fullyQualified = (p, platform) => (platform === 'win32' ? /^[A-Za-z]:[\\/]|^[\\/]{2}[^\\/]/.test(p) : p.startsWith('/'));

/**
 * The project check's lines (S6, J1): it passed, and printed exactly three
 * lines, ROOT with a full path (parsed here, never shown), STATE new or STATE
 * update <hash>, and RESULT: pass.
 */
export function parseProjectCheck(report, platform) {
  const lines = outputLines(report.lines);
  if (report.failed) refuse('project-check', 'the project folder failed its checks.');
  if (lines[lines.length - 1] !== 'RESULT: pass') refuse('project-check-lines', 'the project check did not end with "RESULT: pass".');
  const root = lines.length === 3 ? /^ROOT (.+)$/.exec(lines[0]) : null;
  if (!root) refuse('project-check-lines', 'the project check did not report exactly the folder and its state.');
  if (!fullyQualified(root[1], platform)) refuse('project-check-root', 'the project check reported a folder that is not a full path.');
  let state;
  let m;
  if (lines[1] === 'STATE new') state = { kind: 'new' };
  else if ((m = /^STATE update ([0-9a-f]{64})$/.exec(lines[1]))) state = { kind: 'update', sha256: m[1] };
  else refuse('project-check-state', 'the project check did not report the state of the rules file.');
  return { root: root[1], state };
}

/** A project path found to be a link or other redirect, or unreadable (S7, J2): `hit` is the first, or null. */
export function checkProjectLinks(hit) {
  if (hit !== null) refuse('project-link', `a project path is a link or other reparse point, or could not be read: ${hit}.`);
}

/**
 * The project render's lines (S6, J3): one RENDERED, one CONFIG (none or
 * user), one PROJECT, one DIGEST that must be the digest of the reported
 * hashes, and a VALUE, a QUALITIES line or a COST-LIMITS line, each setting
 * at most once. It also reads RETIRED-NAME qualities (#302) and
 * COST-LIMITS-UNNAMED (#299), whose positions must be ascending, once, and
 * within the COST-LIMITS count.
 */
export function parseProjectRenderLines(lines, hash) {
  let projectHash = null;
  let fileHash = null;
  let digest = null;
  let user = null;
  let userSeen = false;
  const values = new Map();
  const retiredSettings = new Map();
  let qualities = 0;
  let costLimits = 0;
  let unnamedCosts = null;
  const retiredNames = [];
  for (const l of lines.slice(0, -1)) {
    let m;
    if ((m = /^RENDERED ([0-9a-f]{64})$/.exec(l))) {
      if (projectHash) refuse('project-render-two-hashes', 'the project render reported two output hashes.');
      projectHash = m[1];
    } else if ((m = /^CONFIG (?:none|user ([0-9a-f]{64}))$/.exec(l))) {
      if (userSeen) refuse('project-render-two-users', 'the project render reported two user configuration lines.');
      userSeen = true;
      user = m[1] ?? null;
    } else if ((m = /^PROJECT ([0-9a-f]{64})$/.exec(l))) {
      if (fileHash) refuse('project-render-two-files', 'the project render reported two project file hashes.');
      fileHash = m[1];
    } else if ((m = /^DIGEST ([0-9a-f]{12})$/.exec(l))) {
      if (digest) refuse('project-render-two-digests', 'the project render reported two configuration digests.');
      digest = m[1];
    } else if ((m = VALUE_RE.exec(l))) {
      if (values.has(m[1])) refuse('project-render-value-twice', 'the project render reported one setting twice.');
      values.set(m[1], m[2]);
    } else if ((m = retiredSettingOf(l))) {
      if (retiredSettings.has(m[0])) refuse('project-render-retired-setting-twice', 'the project render reported one retired setting twice.');
      retiredSettings.set(m[0], m[1]);
    } else if ((m = /^QUALITIES ([1-9])$/.exec(l))) {
      // A project's own qualities list (#262 S25): its row count, one row per ISO/IEC 25010:2023 quality at most.
      if (qualities) refuse('project-render-two-qualities', 'the project render reported two qualities lines.');
      qualities = Number(m[1]);
    } else if ((m = /^COST-LIMITS ([1-9])$/.exec(l))) {
      // A project's own Cost limits (#278): its row count, at most nine rows.
      if (costLimits) refuse('project-render-two-cost-limits', 'the project render reported two Cost limits lines.');
      costLimits = Number(m[1]);
    } else if ((m = /^COST-LIMITS-UNNAMED ([1-9](?: [1-9])*)$/.exec(l))) {
      // The positions of the cost rows no quality names (#299): an unnamed row only draws a note in the dry run (#377), a bad line still refuses; order and range are checked below.
      if (unnamedCosts) refuse('project-render-two-unnamed', 'the project render reported two unnamed Cost limits lines.');
      unnamedCosts = m[1].split(' ').map(Number);
    } else if ((m = /^RETIRED-NAME qualities ([a-z-]+)$/.exec(l))) {
      // A retired agent's name in the project's qualities list (#302): a warning, never a refusal.
      const retired = RETIRED_AGENTS.find(a => a === m[1]);
      if (!retired) refuse('project-render-unknown-line', 'the project render printed a line the install does not read.');
      if (retiredNames.includes(retired)) refuse('project-render-two-retired', 'the project render reported one retired name twice.');
      retiredNames.push(retired);
    } else refuse('project-render-unknown-line','the project render printed a line the install does not read.');
  }
  if (unnamedCosts) {
    if (!costLimits) refuse('project-render-unnamed-no-cost-limits', 'the project render reported unnamed Cost limits rows with no Cost limits list.');
    if (unnamedCosts.some((p, i) => i && p <= unnamedCosts[i - 1])) refuse('project-render-unnamed-order', 'the project render reported unnamed Cost limits rows out of order or twice.');
    if (unnamedCosts.at(-1) > costLimits) refuse('project-render-unnamed-range', 'the project render reported an unnamed Cost limits row past the last row.');
  }
  if (retiredNames.length && !qualities) refuse('project-render-retired-no-qualities', 'the project render reported a retired name with no qualities list.');
  // A retired setting counts as content: a project file holding only it still installs (#564).
  if (!projectHash || !userSeen || !fileHash || (!values.size && !retiredSettings.size && !qualities && !costLimits)) refuse('project-render-counts', 'the project render did not report exactly one output hash, one user configuration line, one project file hash, and a value, a retired setting, a qualities list or a Cost limits list.');
  const text = `${user ? `user ${user}\n` : ''}project ${fileHash}\n`;
  if (digest !== hash(Buffer.from(text, 'ascii')).slice(0, 12)) refuse('project-render-digest', "the project render's configuration digest is missing or does not match the hashes it reported.");
  return { projectHash, fileHash, digest, user, values, retiredSettings, qualities, costLimits, unnamedCosts: unnamedCosts ?? [], retiredNames };
}

/**
 * The project dry run's security-defaults line (#262 S25, #278), or null: a
 * project's own qualities list, and its own Cost limits, take the place of the
 * person's in that repo, so they are the project settings that can loosen a
 * default. Printed before every other warning. The render refuses Cost limits
 * without a qualities list (`project-cost-limits-alone`); this line names
 * whichever of the two it is told, so it never goes quiet on a Cost limits list.
 */
export function projectSecurityLine(parsed) {
  if (!parsed.qualities && !parsed.costLimits) return null;
  const rows = n => `${n} row${n === 1 ? '' : 's'}`;
  const lists = [parsed.qualities && `its own qualities list (${rows(parsed.qualities)})`, parsed.costLimits && `its own Cost limits (${rows(parsed.costLimits)})`].filter(Boolean);
  const sets = `${lists.join(' and ')}, which ${lists.length > 1 ? 'take' : 'takes'}`;
  return `WARN: SECURITY DEFAULTS: the project configuration sets ${sets} the place of yours in this project; read its rows in the project's .claude/pact-config.json before you install.`;
}

/**
 * The note line for a project with its own qualities and no Cost limits
 * (#278), or null. Your Cost limits reach a lens only through a quality's
 * Enough, and a project's qualities list takes the place of yours, so none of
 * your cost rows binds a lens there; each limits the review itself (#377).
 */
export function projectNoteLine(parsed) {
  if (!parsed.qualities || parsed.costLimits) return null;
  return "NOTE: the project configuration sets its own qualities list and no Cost limits, so none of its qualities names your Cost limits and they limit the review itself there; add costLimits, and name them in the enoughCosts of each quality they should hold back.";
}

/** The project render's output (J3): exactly its rules file, a plain file of at most 64 KiB, holding the reported hash. */
export function checkProjectOutput(entries, actualHash, reported) {
  const e = entries[0];
  if (entries.length !== 1 || e.name !== 'pact-project.md' || !e.file || e.link || e.size > PROJECT_CAP) refuse('project-output', 'the project render did not leave exactly its rules file of at most 64 KiB.');
  if (actualHash !== reported) refuse('project-rules-hash', "the project rules file's hash does not match the one the renderer reported.");
}

/** The NOTE line for the project's cost rows no quality names (#299, #377): they limit the review itself there. By place; fixed words and digits only. */
function unnamedCostsLine(positions) {
  const one = positions.length === 1;
  const list = one ? `${positions[0]}` : `${positions.slice(0, -1).join(', ')} and ${positions.at(-1)}`;
  return `  NOTE: the project configuration's Cost limits ${one ? 'row' : 'rows'} ${list} ${one ? 'is' : 'are'} named by no quality's enoughCosts, so ${one ? 'it limits' : 'they limit'} the review itself in this project; to hold back a quality's lenses instead, name ${one ? 'it' : 'each'} in that quality's enoughCosts in the project's .claude/pact-config.json.`;
}

/** The Project block of a dry run. */
export function projectBlock(state, parsed) {
  const rulesLine = state.kind === 'new' ? 'would be written (new)' : state.sha256 === parsed.projectHash ? 'unchanged' : `would replace the existing file its record names (sha256 ${state.sha256}); the record is a file in the project, not proof the pact wrote it`;
  return [
    'Project:',
    `  project configuration ${PROJECT_CONFIG_REL}: sha256 ${parsed.fileHash}`,
    parsed.user ? `  user configuration ${CONFIG_REL}: sha256 ${parsed.user} (its values bound the project's)` : `  user configuration ${CONFIG_REL}: none (the defaults bound the project's values)`,
    `  rules file ${PROJECT_RULES_REL}: ${rulesLine}`,
    `  record ${PROJECT_RECORD_REL}: holds only the rules file's name and hash`,
    `  configuration digest: ${parsed.digest}`,
    `  rendered project rules file: sha256 ${parsed.projectHash}`,
    ...[...parsed.values].map(([k, v]) => `  WARN: the project configuration sets ${k} to ${v}; the rules file reads it as the lower of that and the user's value.`),
    ...[...parsed.retiredSettings].map(([k, v]) => retiredSettingWarn(k, v, 'the project configuration') + (parsed.values.size || parsed.qualities || parsed.costLimits ? '' : " It is the file's only setting, so remove the file.")),
    ...parsed.retiredNames.map(a => `  WARN: the project configuration's qualities list names ${a}, an agent the pact retired; take the name out of the list.`),
    ...(parsed.unnamedCosts.length ? [unnamedCostsLine(parsed.unnamedCosts)] : []),
    '  Claude Code loads the rules file by itself. Codex, Antigravity and any other harness read it only when the installed ~/.pact/work.md sends them to it, so update the home install if its work.md does not name this file.',
    '  Nothing is installed in the home folder, and no agents go into the project.',
  ];
}

/** The project write's lines (J4): exactly WROTE <rules hash> <record hash>, then RESULT: pass. Returns the record's hash. */
export function parseProjectWrite(report, projectHash) {
  const lines = outputLines(report.lines);
  const m = lines.length === 2 && lines[1] === 'RESULT: pass' && !report.failed ? new RegExp(`^WROTE ${projectHash} ([0-9a-f]{64})$`).exec(lines[0]) : null;
  if (!m) refuse('project-write', 'the project write failed its checks.', PROJECT_LEFT);
  return m[1];
}

// ------------------------------------------------------------ seam A's copy set and overlay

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

/** Where a harness's files go, as the record keeps it: only the parts this pact writes. */
export function targetsOf(h) {
  const p = builtParts(h);
  return { id: h.id, ...(p.rules ? { rules: h.rules.path } : {}), ...(p.agents ? { agents: h.agents.dir } : {}), ...(p.commands ? { commands: h.commands.dir } : {}), ...(p.skills ? { skills: h.skills.dir } : {}), ...(p.settings ? { settings: h.hooks.file } : {}) };
}

/**
 * Seam A's --harness value for the harnesses that are in: `none`, or each id with the parts it takes; `guard` for wired harnesses and `claudeGuard` for Claude Code.
 * @param {boolean | { guard?: boolean, claudeGuard?: boolean }} [opts]
 */
export function harnessArg(harnesses, opts = false) {
  const { guard, claudeGuard } = typeof opts === 'object' && opts !== null ? opts : { guard: Boolean(opts), claudeGuard: false };
  const list = harnesses.map(h => {
    const p = builtParts(h);
    const takesGuard = (guard && p.guard) || (claudeGuard && h.id === 'claude');
    const parts = ['rules', 'agents', 'commands', 'search', ...(takesGuard ? ['guard'] : [])].filter(k => k === 'guard' || p[k]);
    return `${h.id}:${parts.length ? parts.join('+') : 'none'}`;
  });
  return list.length ? list.join(',') : 'none';
}

/**
 * The copy set by the install's own reading of the stage (#203, S8): a list
 * of [staged path, destination] pairs, one source to one or more destinations.
 * A destination is a path under the neutral home, or `@<harness>/<part>` for a
 * harness's own file. A pact command installs only when `commands` names it, a
 * pact tool only when `tools` names it, and a gate file only as a BUILDER_KIT
 * entry under .pact/builder/. A harness with a render in the stage takes its
 * parts from there alone; any other takes them from pact/. A rendered skill
 * installs into the neutral home with its command. With no harness in, nothing
 * installs. A staged file of no known kind pairs with null, which no INSTALL
 * line can match.
 */
export function expectedCopySet(stagedRels, commands = [], tools = [], compact = false, harnesses = [], guard = false, claudeGuard = false, usage = false) {
  const out = [];
  const kitOn = commands.includes(KIT_COMMAND);
  const rels = [...stagedRels];
  const rendered = new Set(rels.flatMap(rel => (rel.startsWith(RENDERED_REL) && rel !== WORK_RENDER ? [rel.split('/')[1]] : [])));
  const parts = harnesses.map(h => ({ id: h.id, ...builtParts(h) }));
  const pact = (rel, dest) => {
    if (harnesses.length) out.push([rel, dest]);
  };
  const guarded = (guard && parts.some(p => p.guard)) || (claudeGuard && parts.some(p => p.id === 'claude'));
  const each = (rel, part, tail) => {
    for (const p of parts) if (p[part] && !rendered.has(p.id)) out.push([rel, `@${p.id}/${tail}`]);
  };
  for (const rel of rels) {
    if (rel.startsWith(RENDERED_REL)) {
      const skill = /^rendered\/skills\/pact-([^/]+)\/(SKILL\.md|agents\/openai\.yaml)$/.exec(rel);
      const own = /^rendered\/([^/]+)\/(?:(rules)\.md|(agents)\/([^/]+\.(?:md|toml))|(commands)\/pact\/([^/]+)\.md)$/.exec(rel);
      if (rel === WORK_RENDER) pact(rel, WORK_DEST);
      else if (skill && PACT_COMMANDS.includes(skill[1])) {
        if (commands.includes(skill[1])) pact(rel, `${SKILLS_DEST}pact-${skill[1]}/${skill[2]}`);
      } else if (own && own[1] !== 'skills') {
        const [, id, rules, agents, agent, , command] = own;
        const part = rules ? 'rules' : agents ? 'agents' : 'commands';
        if (command !== undefined && !PACT_COMMANDS.includes(command)) out.push([rel, null]);
        else if (command === undefined || commands.includes(command)) {
          if (parts.some(p => p.id === id && p[part])) out.push([rel, `@${id}/${rules ? 'rules' : agents ? `agents/${agent}` : `commands/pact/${command}.md`}`]);
        }
      } else out.push([rel, null]);
      continue;
    }
    if (kitOn && inKit(rel)) pact(rel, `${KIT_DEST}${rel}`);
    if (rel.startsWith('gates/') || rel.startsWith('harnesses/') || rel === 'AGENTS.md' || rel === OVERLAY_REL || rel === KIT_RULES_REL) continue;
    // The audit gate's exceptions (PACT-290) stay in the repo.
    if (rel === 'pact/deps/audit-ignore.json') continue;
    // A builder or kit file goes only to the kit; one the kit doesn't list pairs with null.
    if (rel.startsWith('builder/') || KIT_EXTRA.includes(rel)) {
      if (!inKit(rel)) out.push([rel, null]);
      continue;
    }
    let m;
    if ((m = /^pact\/commands\/(.*)$/.exec(rel))) {
      const name = /^([^/]+)\.md$/.exec(m[1])?.[1];
      if (commands.includes(name)) each(rel, 'commands', `commands/pact/${name}.md`);
      else if (!PACT_COMMANDS.includes(name)) out.push([rel, null]);
    } else if ((m = /^pact\/tools\/(.*)$/.exec(rel))) {
      // A pact tool (#280): pact/tools/<name>.mjs to .pact/tools/<name>.mjs.
      const name = /^([^/]+)\.mjs$/.exec(m[1])?.[1];
      if (tools.includes(name)) pact(rel, `${TOOLS_DEST}${name}.mjs`);
      else if (SEARCH_FILES.includes(name) || Object.hasOwn(PACT_MODULES, name)) {
        if ((SEARCH_FILES.includes(name) && parts.some(p => p.search)) || PACT_MODULES[name]?.some(t => tools.includes(t))) pact(rel, `${TOOLS_DEST}${name}.mjs`);
      } else if (!PACT_TOOLS.includes(name)) out.push([rel, null]);
    } else if ((m = /^pact\/hooks\/(.*)$/.exec(rel))) {
      // The pact's hooks (#482): pact/hooks/<name>.mjs to .pact/hooks/<name>.mjs, only while a switch of its own is on.
      const name = /^([^/]+)\.mjs$/.exec(m[1])?.[1];
      const switchOn = { compact, usage };
      if (PACT_HOOKS.includes(name) && HOOK_SWITCH[name].some(s => switchOn[s])) pact(rel, `${HOOKS_DEST}${name}.mjs`);
      else if (!PACT_HOOKS.includes(name)) out.push([rel, null]);
    } else if ((m = /^pact\/guard\/(.*)$/.exec(rel))) {
      // The shared guard: pact/guard/<name>.mjs to .pact/guard/<name>.mjs, only while a guard hook installs.
      const name = /^([^/]+)\.mjs$/.exec(m[1])?.[1];
      if (guarded && GUARD_SCRIPTS.includes(name)) pact(rel, `${GUARD_DEST}${name}.mjs`);
      else if (!GUARD_SCRIPTS.includes(name)) out.push([rel, null]);
    } else if (rel === REVIEW_REL) pact(rel, REVIEW_DEST);
    else if (rel === REVIEW_DIAGRAMS_REL) pact(rel, REVIEW_DIAGRAMS_DEST);
    else if (rel === POSTING_REL) pact(rel, POSTING_DEST);
    else if (rel === TREE_CHECK_REL) pact(rel, TREE_CHECK_DEST);
    else if (rel === RULES_REL) each(rel, 'rules', 'rules');
    else if ((m = /^pact\/agents\/([^/]+\.md)$/.exec(rel))) each(rel, 'agents', `agents/${m[1]}`);
    // The pact's npm packages (PACT-290): the manifest and lockfile; npm installs node_modules beside them.
    else if ((m = /^pact\/deps\/(package\.json|package-lock\.json)$/.exec(rel))) pact(rel, `${DEPS_DEST}${m[1]}`);
    // The one loader for those packages (PACT-297), beside .pact/deps/, which tools, hooks and gate modules import.
    else if (rel === DEPS_LOADER_REL) pact(rel, DEPS_LOADER_DEST);
    else if ((m = /^pact\/workflows\/(.*)$/.exec(rel))) {
      const stem = /^([^/]+)\.md$/.exec(m[1])?.[1];
      if (stem && /^[a-z0-9][a-z0-9-]{0,63}$/.test(stem) && !WINDOWS_RESERVED_RE.test(stem)) pact(rel, `${WORKFLOWS_DEST}${m[1]}`);
      else out.push([rel, null]);
    } else if ((m = /^pact\/references\/(.*)$/.exec(rel))) {
      const stem = /^([^/]+)\.md$/.exec(m[1])?.[1];
      if (stem && /^[a-z0-9][a-z0-9-]{0,63}$/.test(stem) && !WINDOWS_RESERVED_RE.test(stem)) pact(rel, `${REFERENCES_DEST}${m[1]}`);
      else out.push([rel, null]);
    } else out.push([rel, null]);
  }
  return out;
}

/**
 * Each checked destination as a path under the home folder, with the harness it
 * belongs to: `@<harness>/<part>` through that harness's description, and
 * everything else the neutral home's own.
 */
export function resolveDestinations(checked, harnesses) {
  const byId = new Map(harnesses.map(h => [h.id, h]));
  return checked.map(([rel, { dest, sha256 }]) => {
    if (!dest.startsWith('@')) {
      if (!dest.startsWith(`${NEUTRAL_REL}/`)) refuse('dest-skip', `unsafe path for an install destination: ${formatPlain(dest)}.`);
      return [rel, { dest, sha256, harness: PACT_ID }];
    }
    const m = /^@([a-z][a-z0-9-]*)\/(?:(rules)|(agents)\/([^/]+)|(commands)\/(pact\/[^/]+))$/.exec(dest);
    const h = m && byId.get(m[1]);
    const part = m?.[2] ? 'rules' : m?.[3] ?? m?.[5];
    const file = m?.[4] ?? m?.[6];
    const badSeg = file && file.split('/').some(s => s === '.' || s === '..');
    const base = h && !badSeg && (part === 'rules' ? h.rules?.path : h[part]?.dir);
    if (!base) refuse('dest-skip', `no harness takes an install destination: ${formatPlain(dest)}.`);
    return [rel, { dest: part === 'rules' ? base : `${base}/${file}`, sha256, harness: h.id }];
  });
}

/**
 * The one hash --apply binds, over every harness's rendered rules and the
 * work file: the hash of one "<id> <hash>" line each, in id order, then a
 * "work <hash>" line; with no harness, the configured render's.
 */
export function boundHash(rules, configured, hash, work = null) {
  if (!rules.length) return configured;
  const lines = [...rules].sort((a, b) => (a.id < b.id ? -1 : 1)).map(r => `${r.id} ${r.sha256}\n`);
  if (work !== null) lines.push(`work ${work}\n`);
  return hash(Buffer.from(lines.join(''), 'utf8'));
}

/**
 * With /scriptorium on, every file the builder kit lists by name is staged, so
 * the builder never installs half a kit (#203 S6). The rules source is the
 * install's own copy, made before this runs.
 */
export function checkKit(on, stagedRels) {
  if (!on.includes(KIT_COMMAND)) return;
  const staged = new Set(stagedRels);
  const missing = BUILDER_KIT.filter(rel => !staged.has(rel));
  if (missing.length) refuse('kit-incomplete', `the commit holds /${KIT_COMMAND} but not all of its builder kit: ${missing.map(formatPlain).join(', ')}.`);
}

/**
 * The pact commands that install: `DEFAULT_COMMANDS` whenever staged and not
 * listed in `off`, `KIT_COMMAND` whenever its file is in the commit (#262),
 * and those `listed` in `commands`, in `PACT_COMMANDS` order. A project
 * install installs none.
 */
export function commandsOn(listed, stagedRels, off = []) {
  const staged = new Set(stagedRels);
  return PACT_COMMANDS.filter(c => listed.includes(c) || (staged.has(`pact/commands/${c}.md`) && (c === KIT_COMMAND || (DEFAULT_COMMANDS.includes(c) && !off.includes(c)))));
}

/**
 * Seam A's INSTALL lines against the install's own reading (S6, S-2, #203
 * S8): the same pairs and hashes exactly, each pair listed once, and a gate
 * file only as a kit entry at its kit path. Returns [[staged path, { dest,
 * sha256 }], ...] in seam A's order.
 */
export function matchCopySet(lines, expected, stagedHashes, commit) {
  const checked = [];
  const pairs = new Map();
  for (const l of lines) {
    const m = /^INSTALL ([0-9a-f]{64}) (\S+) (\S+)$/.exec(l);
    if (!m) continue;
    const key = `${m[2]} ${m[3]}`;
    if (pairs.has(key)) refuse('copy-set-twice', 'the check listed one file twice.');
    if (m[2].startsWith('gates/') && !(inKit(m[2]) && m[3] === `${KIT_DEST}${m[2]}`)) refuse('copy-set-gate', `the check listed a gate file for install outside the builder kit: ${formatPlain(m[2])}.`);
    pairs.set(key, m[1]);
    checked.push([m[2], { dest: m[3], sha256: m[1] }]);
  }
  let ok = pairs.size === expected.length;
  for (const [rel, dest] of expected) {
    if (!ok) break;
    ok = dest !== null && stagedHashes.has(rel) && pairs.get(`${rel} ${dest}`) === stagedHashes.get(rel);
  }
  if (!ok) refuse('copy-set-mismatch', `the check's copy set does not match the install's own reading of commit ${commit}.`);
  return checked;
}

/**
 * The pact commands against the owner's skills folder (#203, S8): a skill
 * of the same name runs in place of the command, so anything at
 * .claude/skills/<name>, a folder, a file or a link, refuses. `present(rel)`
 * tests presence without following a link; nothing else in the folder is read.
 */
export function checkSkillClash(commands, present) {
  for (const name of commands) {
    const rel = `${CLAUDE_SKILLS_REL}/pact-${name}`;
    const remedy = name === KIT_COMMAND
      ? ''
      : DEFAULT_COMMANDS.includes(name)
        ? `, or add ${name} to commandsOff in ${CONFIG_REL} (and remove it from commands if listed)`
        : `, or take ${name} out of the commands list`;
    if (present(rel)) refuse('command-skill-clash', `${rel} exists in your home folder, and Claude Code would run that skill in place of the pact command /pact:${name}. Rename or move it${remedy}.`);
  }
}

/**
 * A command, tool, kit, review, playbook or reference file the install would add over a live file its
 * record does not list (#203 S8, #261 S5): refused, never overwritten. Agents
 * keep today's first-install behaviour, and rules files have their own refusal
 * (unrecordedRules). `live(rel)` is the plan's live state; `commandDirs` the
 * harnesses' commands folders.
 */
export function checkNewPaths(repoFiles, record, live, commandDirs = []) {
  const listed = new Set(record ? record.files.map(e => e.path) : []);
  for (const rel of repoFiles.keys()) {
    const command = commandDirs.find(d => rel.startsWith(`${d}/`));
    const always = rel === REVIEW_DEST || rel === REVIEW_DIAGRAMS_DEST || rel === POSTING_DEST || rel === TREE_CHECK_DEST || rel === WORK_DEST || rel === SEARCH_DEST || rel.startsWith(KIT_DEST) || rel.startsWith(HOOKS_DEST) || rel.startsWith(SKILLS_DEST) || rel === `${command}/pact/${KIT_COMMAND}.md`;
    const workflow = rel.startsWith(WORKFLOWS_DEST);
    const reference = rel.startsWith(REFERENCES_DEST);
    if (!(command || always || workflow || reference || rel.startsWith(TOOLS_DEST)) || listed.has(rel)) continue;
    let next;
    if (always || reference) next = 'Move it out of the way, then install again.';
    else if (workflow) next = 'Move it out of the way, or rename your custom playbook, then install again.';
    else if (rel.startsWith(TOOLS_DEST)) next = 'Move it, or take its name out of the tools list.';
    else {
      const m = /^pact\/([^/]+)\.md$/.exec(rel.slice(command.length + 1));
      const name = m?.[1];
      next = name && DEFAULT_COMMANDS.includes(name)
        ? `Move it, or add ${name} to commandsOff in ${CONFIG_REL} (and remove it from commands if listed).`
        : 'Move it, or take its name out of the commands list.';
    }
    if (live(rel).exists) refuse('unlisted-live', `${formatPlain(rel)} already exists, and the install record does not list it, so the pact did not put it there. ${next}`);
  }
}

/** The rules targets that hold something the record doesn't list: the pact owns the whole file, so the apply refuses. */
export function unrecordedRules(rulesPaths, record, live) {
  const listed = new Set(record ? record.files.map(e => e.path) : []);
  return rulesPaths.filter(rel => !listed.has(rel) && live(rel).exists);
}

/**
 * The Commands block of a dry run (#203, S7, PACT-141): every pact command, on
 * or off, how defaults can be turned off with commandsOff and opt-in ones on
 * with commands, and a NOTE when a legacy commands list still names scriptorium.
 */
export function commandsBlock(on, stagedRels, listed = [], off = []) {
  const staged = new Set(stagedRels);
  const out = ['Commands:'];
  for (const name of PACT_COMMANDS) {
    const here = staged.has(`pact/commands/${name}.md`);
    const always = name === KIT_COMMAND && here;
    const isDefault = DEFAULT_COMMANDS.includes(name);
    const status = always
      ? 'on, always: part of the pact, with the builder kit under .pact/builder/'
      : on.includes(name)
        ? (isDefault ? 'on (default)' : 'on (opt-in)')
        : isDefault
          ? (off.includes(name) ? 'off (disabled in commandsOff)' : 'off')
          : 'off (opt-in)';
    out.push(`  /pact:${name}: ${status}${here ? '' : ' (not in this commit)'}`);
  }
  const defExample = DEFAULT_COMMANDS.find(name => name !== KIT_COMMAND && staged.has(`pact/commands/${name}.md`));
  const optExample = PACT_COMMANDS.find(name => !DEFAULT_COMMANDS.includes(name) && staged.has(`pact/commands/${name}.md`));
  if (defExample && optExample) out.push(`  Default commands install automatically unless listed in ${CONFIG_REL} under "commandsOff" (for example: "commandsOff": ["${defExample}"]). To turn on opt-in commands, list them under "commands" (for example: "commands": ["${optExample}"]).`);
  else if (defExample) out.push(`  Default commands install automatically unless listed in ${CONFIG_REL} under "commandsOff" (for example: "commandsOff": ["${defExample}"]).`);
  else if (optExample) out.push(`  To turn an opt-in command on, list its name in ${CONFIG_REL}, for example: "commands": ["${optExample}"].`);
  else out.push('  No configurable pact command is in this commit.');
  for (const name of on) {
    if (DEFAULT_COMMANDS.includes(name)) continue;
    out.push(`  WARN: the user configuration turns on the pact command /pact:${name}; it installs as commands/pact/${name}.md in each harness's commands folder, or as skill pact-${name} in ~/.pact/skills.`);
  }
  if (listed.includes(KIT_COMMAND) && staged.has(`pact/commands/${KIT_COMMAND}.md`)) out.push(`  NOTE: ${CONFIG_REL} lists ${KIT_COMMAND}, which now always installs; take it out of the list, since an older pact refuses it.`);
  return out;
}

/** Dry-run upgrade notice when an existing config sets commands without commandsOff and new default commands install (PACT-141). */
export function commandsUpgradeNote(parsed, on, project = false) {
  if (project || parsed.config.kind !== 'user' || !parsed.commandsKeyPresent || parsed.commandsOffKeyPresent) return null;
  const added = on.filter(c => c !== KIT_COMMAND && DEFAULT_COMMANDS.includes(c) && !parsed.commands.includes(c));
  if (!added.length) return null;
  return `  NOTE: default pact commands now install automatically (${added.map(c => `/pact:${c}`).join(', ')}); add any you do not want to "commandsOff" in ${CONFIG_REL}.`;
}

/**
 * The Tools block of a dry run (#280): every pact tool, on or off, how to turn
 * one on, and a WARN line for each tool on, naming where it installs and what
 * it does. `model` is the configuration's decision model, or null; `identity`
 * is whether the agent-identity switch is on. `hintGone` is what the
 * configuration still names of the removed coverage hint, for one line.
 */
export function toolsBlock(on, stagedRels, model = null, identity = false, hintGone = []) {
  const staged = new Set(stagedRels);
  const out = ['Tools:'];
  for (const name of PACT_TOOLS) out.push(`  ${name}: ${on.includes(name) ? 'on' : 'off'}${staged.has(`pact/tools/${name}.mjs`) ? '' : ' (not in this commit)'}`);
  const example = PACT_TOOLS.find(name => staged.has(`pact/tools/${name}.mjs`));
  out.push(example ? `  To turn one on, list its name in ${CONFIG_REL}, for example: "tools": ["${example}"]` : '  No pact tool that can be turned on is in this commit.');
  // The agent-identity switch never turns signet on, so its dry run says how.
  if (identity && !on.includes('signet')) out.push("  INFO: signet, the agent's password-manager tool, is off: add `signet` to tools to turn it on (docs/signet.md)");
  // linear-app mints through signet, so without it every mint refuses.
  if (on.includes('linear-app') && !on.includes('signet')) out.push('  WARN: linear-app is on but signet is off: every mint goes through signet, so add `signet` to tools (docs/linear-app.md)');
  for (const name of on) out.push(`  WARN: the user configuration turns on the pact tool ${name}; it installs to ${TOOLS_DEST}${name}.mjs${TOOL_WARNS[name]}`);
  // PACT-81: a new installer learns clef's next step from the install itself.
  if (on.includes('clef')) out.push(`  clef next step: run \`node ~/.pact/tools/clef.mjs setup${model === 'clef-full' ? ' --variant full' : ''}\`, then the same with \`--yes\`; docs/clef.md says what it does.`);
  if (hintGone.length) out.push(`  NOTE: the pact removed the coverage hint, so this install skips ${hintGone.map(n => `\`${n}\``).join(' and ')} in ${CONFIG_REL}; you need not change the file.${hintGone.includes('jev') ? ' If you set TYPESAFE_API_KEY for it, unset it and revoke the key.' : ''}`);
  return out;
}

/** Seam A's one SETTINGS line, bound to the staged overlay's bytes (S6, S-3). Returns the overlay as a settings map. */
export function checkOverlay(lines, overlayHash, stagedHash, overlayText) {
  const settings = lines.filter(l => l.startsWith('SETTINGS '));
  const m = settings.length === 1 ? /^SETTINGS ([0-9a-f]{64}) pact\/settings\.overlay\.json$/.exec(settings[0]) : null;
  if (!m) refuse('overlay-line', 'the check did not report exactly one settings overlay hash.');
  if (stagedHash === undefined) refuse('overlay-missing', 'the commit holds no settings overlay.');
  if (overlayHash !== m[1] || overlayHash !== stagedHash) refuse('overlay-hash', "the settings overlay's hash does not match the one the check passed.");
  const overlay = readSettings(overlayText);
  if (overlay === null) refuse('overlay-not-object', 'the settings overlay is not a JSON object.');
  return overlay;
}

// ------------------------------------------------------------ settings JSON (S8)

/** A JSON number held as its source text, so it is never rounded. */
export class Num {
  constructor(raw) {
    this.raw = raw;
  }
}
const isMap = v => v instanceof Map;

function depthOf(v) {
  let max = 0;
  const stack = [[v, 1]];
  while (stack.length) {
    const [x, d] = stack.pop();
    if (x === null || typeof x !== 'object' || x instanceof Num) continue;
    max = Math.max(max, d);
    for (const c of Array.isArray(x) ? x : Object.values(x)) stack.push([c, d + 1]);
  }
  return max;
}

function toMaps(v) {
  if (Array.isArray(v)) return v.map(toMaps);
  if (v === null || typeof v !== 'object' || v instanceof Num) return v;
  const m = new Map();
  for (const k of Object.keys(v)) m.set(k, toMaps(v[k]));
  return m;
}

/**
 * Settings text as maps, or null when it is not one strict JSON object (S6,
 * L4): no comments or trailing commas, case-sensitive keys, the last of two
 * equal keys wins, at most 64 levels deep, a leading byte order mark dropped,
 * as PowerShell's reader did. Numbers keep their source text. A __proto__ key
 * is a plain key.
 */
export function readSettings(text) {
  let v;
  try {
    v = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text, /** @param {string} k @param {any} val @param {{ source: string }} [ctx] Node 24 hands the number's source text (ES2025, past the checked lib). */ (k, val, ctx) => (typeof val === 'number' ? new Num(ctx.source) : val));
  } catch {
    return null;
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v) || v instanceof Num) return null;
  if (depthOf(v) > JSON_DEPTH_MAX) return null;
  return toMaps(v);
}

function toJsonValue(v) {
  // JSON.rawJSON is Node 24's (ES2025), past the checked lib.
  if (v instanceof Num) return /** @type {any} */ (JSON).rawJSON(v.raw);
  if (Array.isArray(v)) return v.map(toJsonValue);
  if (isMap(v)) {
    const o = Object.create(null);
    for (const [k, x] of v) Object.defineProperty(o, k, { value: toJsonValue(x), enumerable: true, writable: true, configurable: true });
    return o;
  }
  return v;
}

/** Settings maps as the text the install writes: two-space JSON, numbers as their source text. */
export const settingsText = m => `${JSON.stringify(toJsonValue(m), null, 2)}\n`;

/** Key-order-insensitive text, to tell a real change from a reformat. */
export function canonical(v) {
  if (isMap(v)) return `{${[...v.keys()].sort().map(k => `${JSON.stringify(k)}:${canonical(v.get(k))}`).join(',')}}`;
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v instanceof Num) return v.raw;
  return JSON.stringify(v);
}

/** A rule list item as PowerShell's [string] read it. */
const ruleString = v => (v instanceof Num ? v.raw : typeof v === 'boolean' ? (v ? 'True' : 'False') : isMap(v) || Array.isArray(v) ? canonical(v) : String(v));
const listOf = v => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);

function mergeDeep(a, b) {
  const r = new Map(a);
  for (const [k, v] of b) {
    if (isMap(v)) r.set(k, mergeDeep(isMap(r.get(k)) ? r.get(k) : new Map(), v));
    else r.set(k, v);
  }
  return r;
}

/** The ordinal, sorted union of two rule lists. */
function union(x, y) {
  const set = new Set();
  for (const i of [...listOf(x), ...listOf(y)]) if (i !== null && i !== undefined) set.add(ruleString(i));
  return [...set].sort();
}

/** The live ask list's entries that are retired pact rules, as rule strings, sorted, once each. */
function retiredIn(live) {
  const lp = live.get('permissions');
  if (!isMap(lp) || !lp.has('ask')) return [];
  return union(lp.get('ask')).filter(r => RETIRED_ASK.includes(r));
}

/**
 * The live settings with the overlay merged in (S6, L5): the overlay wins,
 * objects merge, the plugin keys stay the owner's, and the allow, deny and ask
 * lists are unioned and sorted ordinally, so the owner's own rules survive.
 * Then the retired pact rules leave the ask list (#265), matched exactly.
 * `hooks` never go through that deep merge: they merge by key (hooksPlan), and
 * `autoCompactWindow` follows `compact.window` (#482).
 */
export function mergeSettings(live, overlay, deny = NO_DENY, compact = NO_COMPACT, ask = NO_DENY, identity = NO_IDENTITY, overlayDrop = [], claudeGuard = null, usage = NO_USAGE) {
  // #482: hooks never go through the deep merge, which would replace an owner's list; they merge by key below.
  // Nor does statusLine, which the usage plan sets, wraps or puts back.
  const plain = new Map(overlay);
  plain.delete('hooks');
  plain.delete('statusLine');
  const m = mergeDeep(live, plain);
  // With no overlay, the merge shares the live permissions map; every change below is made on a copy.
  if (isMap(m.get('permissions'))) m.set('permissions', new Map(m.get('permissions')));
  if (compact.scripts !== null) {
    const hp = hooksPlan(live, overlay.get('hooks') ?? null, compact);
    if (hp.hooks === undefined) m.delete('hooks');
    else m.set('hooks', hp.hooks);
    const had = live.get('autoCompactWindow');
    if (compact.window > 0) m.set('autoCompactWindow', new Num(String(compact.window)));
    else if (compact.recorded !== null && had instanceof Num && had.raw === String(compact.recorded)) m.delete('autoCompactWindow');
  }
  // The usage hook's statusLine; its hook is in the one entry above.
  if (usage.script !== null) {
    const sp = statusLinePlan(live, overlay, usage);
    if (sp.value === undefined) m.delete('statusLine');
    else m.set('statusLine', sp.value);
  }
  if (claudeGuard !== null) {
    const cg = claudeGuardPlan(m, claudeGuard.entry ?? null, claudeGuard);
    if (cg.hooks === undefined) m.delete('hooks');
    else m.set('hooks', cg.hooks);
  }
  for (const k of LIVE_OWN_SETTINGS) if (live.has(k)) m.set(k, live.get(k));
  const pa = isMap(live.get('permissions')) ? live.get('permissions') : new Map();
  const pb = overlay.has('permissions') ? overlay.get('permissions') : new Map();
  for (const k of ['allow', 'deny', 'ask']) if (pa.has(k) || pb.has(k)) m.get('permissions').set(k, union(pa.get(k), pb.get(k)));
  const mp = m.get('permissions');
  if (isMap(mp) && mp.has('ask')) mp.set('ask', mp.get('ask').filter(r => !RETIRED_ASK.includes(r)));
  if (deny.add.length || deny.drop.length) {
    if (!isMap(m.get('permissions'))) m.set('permissions', new Map());
    const p = m.get('permissions');
    p.set('deny', union(p.get('deny'), deny.add).filter(r => !deny.drop.includes(r)));
  }
  // #523: the cleaner's ask rules, after the retired filter, so only the plan's own rules are added or dropped.
  if (ask.add.length || ask.drop.length) {
    if (!isMap(m.get('permissions'))) m.set('permissions', new Map());
    const p = m.get('permissions');
    p.set('ask', union(p.get('ask'), ask.add).filter(r => !ask.drop.includes(r)));
    // PACT-240: a removal that empties the ask list takes the list with it, as it found the file before the install.
    if (ask.drop.length && p.get('ask').length === 0) p.delete('ask');
  }
  // #603: the identity switch's two env keys, set or dropped as the plan says; an env left empty goes with them.
  if (identity.set.size || identity.drop.length) {
    const env = new Map(isMap(m.get('env')) ? m.get('env') : []);
    for (const [k, v] of identity.set) env.set(k, v);
    for (const k of identity.drop) env.delete(k);
    if (env.size) m.set('env', env);
    else m.delete('env');
  }
  for (const key of overlayDrop) {
    const [top, name] = key.split('.');
    if (name === undefined) m.delete(top);
    else if (isMap(m.get(top))) m.get(top).delete(name);
  }
  return m;
}

// A plan's record is a list, or for the deny rules a list per record key (switchDenyPlan); the merge never reads it.
const NO_DENY = Object.freeze({ add: [], drop: [], record: /** @type {any} */ ([]) });
const NO_IDENTITY = Object.freeze({ set: new Map(), drop: [], record: {} });

// ------------------------------------------------------------ the overlay's plain keys

/** The overlay's keys that are neither a list nor a hook: auto mode and its skipped prompt. */
export const OVERLAY_KEYS = Object.freeze(['permissions.defaultMode', 'skipAutoPermissionPrompt']);
const valueAt = (map, key) => {
  const [top, name] = key.split('.');
  if (name === undefined) return map.get(top);
  return isMap(map.get(top)) ? map.get(top).get(name) : undefined;
};
const same = (a, b) => a !== undefined && b !== undefined && canonical(a) === canonical(b);

/**
 * Which of the overlay's plain keys the install owns. With an overlay applied,
 * `record` holds each key the record already listed, and each whose value the
 * live settings don't hold yet: a value already there is the owner's. With none
 * (Claude Code taken out), `drop` holds each recorded key whose live value is
 * still the recorded one. `recorded` is the record's entries.
 */
export function overlayKeysPlan(live, overlay, recorded) {
  const record = [];
  const drop = [];
  for (const key of OVERLAY_KEYS) {
    const was = recorded.find(e => e.key === key);
    const want = valueAt(overlay, key);
    if (want !== undefined) {
      if (was || !same(valueAt(live, key), want)) record.push(key);
    } else if (was && same(valueAt(live, key), toMaps(was.value))) drop.push(key);
  }
  return { record, drop };
}

// ------------------------------------------------------------ the pact's hooks (#482)

/** The hook scripts' installed paths: `run`, which the entries start, and the two an older install's entries started. @typedef {{ run: string, handoff: string, usage: string }} HookScripts */

/**
 * What the hooks and the window need from the install: `window` (0 is off),
 * `scripts` (the installed scripts' absolute paths, or null for no hook handling),
 * `recorded` (the window the last install set, or null) and `platform`.
 * @type {Readonly<{ window: number, scripts: HookScripts | null, recorded: number | null, platform: NodeJS.Platform }>}
 */
const NO_COMPACT = Object.freeze({ window: 0, scripts: null, recorded: null, platform: 'linux' });

/** A path as the key compares it: forward slashes, doubled ones joined, and case folded on Windows. */
export const pathKey = (p, platform) => {
  const s = String(p).replace(/\\/g, '/').replace(/\/+/g, '/');
  return platform === 'win32' ? s.toLowerCase() : s;
};

/**
 * The overlay with its hook entries filled, after its hash check (PACT-361):
 * the Node, run.mjs's path, the window and the two usage lines take the
 * tokens' places. A hook that is off (`window` 0, or `lines` null) loses its
 * arguments, and an entry left with none goes, with its event. The script must
 * sit under the home folder.
 * @param {Map<string, any>} overlay
 * @param {string} home
 * @param {{ script: string, node: string, window: number, lines: { weekly: string, session: string } | null }} fill
 * @param {NodeJS.Platform} [platform]
 */
export function fillHooks(overlay, home, { script, node, window, lines }, platform = 'linux') {
  const root = pathKey(home, platform).replace(/\/$/, '');
  if (!pathKey(script, platform).startsWith(`${root}/`)) refuse('hook-script-path', "the hook script's install path is not under the home folder.");
  const values = new Map([[RUN_SCRIPT_TOKEN, script], [HOOK_WINDOW_TOKEN, window > 0 ? String(window) : null], [USAGE_WEEKLY_TOKEN, lines?.weekly ?? null], [USAGE_SESSION_TOKEN, lines?.session ?? null]]);
  // The script, then flag and value pairs: a pair whose value is off goes whole.
  const argsOf = (/** @type {string[]} */ [first, ...pairs]) => [values.get(first) ?? first, ...pairs.flatMap((flag, i) => (i % 2 ? [] : values.get(pairs[i + 1]) === null ? [] : [flag, values.get(pairs[i + 1]) ?? pairs[i + 1]]))];
  const out = new Map(overlay);
  if (!overlay.has('hooks')) return out;
  const hooks = new Map();
  for (const [event, groups] of overlay.get('hooks')) {
    const kept = groups.map((/** @type {any} */ g) => new Map(g).set('hooks', g.get('hooks').map((/** @type {any} */ h) => new Map(h).set('command', h.get('command') === HOOK_NODE_TOKEN ? node : h.get('command')).set('args', argsOf(h.get('args')))).filter((/** @type {any} */ h) => h.get('args').length > 1))).filter((/** @type {any} */ g) => g.get('hooks').length);
    if (kept.length) hooks.set(event, kept);
  }
  out.set('hooks', hooks);
  return out;
}

const innerHooks = group => (isMap(group) && Array.isArray(group.get('hooks')) ? group.get('hooks') : []);
const USAGE_LINE_RE = /^(?:0|[1-9][0-9]?|100|off)$/;
const WINDOW_ARG_RE = /^[0-9]{6,7}$/;
/** A Node an entry may name: plain `node`, or an absolute path to a program called node, with no control character. @param {unknown} v @param {NodeJS.Platform} platform */
const isHookNode = (v, platform) => v === 'node' || (typeof v === 'string' && nodePathOk(v, platform));
/**
 * The pact's own inner hook: exactly an entry the overlay fills to, its
 * variables being the Node, the window and the two lines (PACT-361); or one of
 * the two an older install wrote, plain `node` on the hand-off script with its
 * window (#482) or on the usage script with its lines (PACT-152). A hook that
 * carries a script's path but differs in its command, type, timeout or
 * arguments, or has another key, is not the pact's: it is left alone and draws
 * the dry run's warning.
 * @param {any} h @param {HookScripts} scripts @param {NodeJS.Platform} platform
 */
function isPactHook(h, scripts, platform) {
  if (!isMap(h) || h.size !== 4 || h.get('type') !== 'command') return false;
  const t = h.get('timeout');
  const a = h.get('args');
  if (!(t instanceof Num) || t.raw !== '15' || !Array.isArray(a) || !a.every(x => typeof x === 'string') || a.length < 2) return false;
  const key = pathKey(a[0], platform);
  const linesAt = (/** @type {number} */ i) => a.length === i + 4 && a[i] === '--weekly' && USAGE_LINE_RE.test(a[i + 1]) && a[i + 2] === '--session' && USAGE_LINE_RE.test(a[i + 3]);
  if (key === pathKey(scripts.run, platform)) {
    if (!isHookNode(h.get('command'), platform)) return false;
    return a[1] === '--handoff' ? WINDOW_ARG_RE.test(a[2] ?? '') && (a.length === 3 || linesAt(3)) : linesAt(1);
  }
  if (h.get('command') !== 'node') return false;
  if (key === pathKey(scripts.handoff, platform)) return a.length === 2 && WINDOW_ARG_RE.test(a[1]);
  return key === pathKey(scripts.usage, platform) && a[1] === 'hook' && linesAt(2);
}
/** @param {any} group @param {HookScripts} scripts @param {NodeJS.Platform} platform */
const holdsPact = (group, scripts, platform) => innerHooks(group).some((/** @type {any} */ h) => isPactHook(h, scripts, platform));

/** `group` with the pact's inner hooks taken out; null when that leaves it no inner hook. Other fields and hooks stay. */
/** @param {any} group @param {HookScripts} scripts @param {NodeJS.Platform} platform */
function stripPact(group, scripts, platform) {
  const rest = innerHooks(group).filter((/** @type {any} */ h) => !isPactHook(h, scripts, platform));
  if (!rest.length) return null;
  const g = new Map(group);
  g.set('hooks', rest);
  return g;
}

/** The first group that holds a pact hook, brought up to the overlay's `want`: replaced whole when it holds nothing else, else only its first pact hook is replaced and its other pact hooks go. */
/** @param {any} group @param {any} want @param {HookScripts} scripts @param {NodeJS.Platform} platform */
function updatePact(group, want, scripts, platform) {
  const inner = innerHooks(group);
  const own = (/** @type {any} */ h) => isPactHook(h, scripts, platform);
  if (inner.every(own)) return want;
  const at = inner.findIndex(own);
  const g = new Map(group);
  g.set('hooks', inner.flatMap((/** @type {any} */ h, /** @type {number} */ i) => (i === at ? [want.get('hooks')[0]] : own(h) ? [] : [h])));
  return g;
}

/**
 * The keyed merge of the pact's hooks (#482 S4, round 1; one entry an event
 * since PACT-361). `overlayHooks` holds the filled entries, null or empty when
 * both hooks are off. For each event in it, the first group holding a pact
 * entry (isPactHook, an older install's two included) is updated in place
 * (only that inner hook, when the group holds others), a missing one is
 * appended after the event's other groups, and any other pact entry is taken
 * out. From every other event each pact inner hook is removed: a group left
 * empty goes, then an event the removal left with no group, then `hooks` if
 * the removal emptied it. Every other group, inner hook and field stays as it
 * was, in order. Returns { hooks, events, skipped }: `hooks` is undefined when
 * the key should be absent, `events` the [event, op] pairs the merge makes,
 * `skipped` the events whose live value is not a list.
 */
export function hooksPlan(live, overlayHooks, compact) {
  const { scripts, platform } = compact;
  const wanted = overlayHooks ?? new Map();
  const liveHooks = live.get('hooks');
  const events = [];
  const skipped = [];
  if (liveHooks !== undefined && !isMap(liveHooks)) return { hooks: liveHooks, events, skipped: [...wanted.keys()] };
  const out = new Map(liveHooks ?? []);
  for (const [event, [group]] of wanted) {
    const list = out.get(event);
    if (list === undefined) {
      out.set(event, [group]);
      events.push([event, 'added']);
    } else if (!Array.isArray(list)) skipped.push(event);
    else {
      const at = list.findIndex(g => holdsPact(g, scripts, platform));
      if (at < 0) {
        out.set(event, [...list, group]);
        events.push([event, 'added']);
        continue;
      }
      const next = list.flatMap((g, i) => (i < at || !holdsPact(g, scripts, platform) ? [g] : i === at ? [updatePact(g, group, scripts, platform)] : stripPact(g, scripts, platform) ?? []));
      if (canonical(next) !== canonical(list)) {
        out.set(event, next);
        events.push([event, 'updated']);
      }
    }
  }
  for (const [event, list] of [...out]) {
    if (wanted.has(event) || !Array.isArray(list)) continue;
    // Only the pact's inner hooks go; a group left with none goes too, and every other group, hook and field stays.
    const kept = list.flatMap(g => (holdsPact(g, scripts, platform) ? stripPact(g, scripts, platform) ?? [] : [g]));
    if (canonical(kept) === canonical(list)) continue;
    events.push([event, 'removed']);
    if (kept.length) out.set(event, kept);
    else out.delete(event);
  }
  return { hooks: out.size === 0 && (events.length || liveHooks === undefined) ? undefined : out, events, skipped };
}

/** A live event's name as a dry-run line shows it: cleaned and cut, like the other live keys. */
const eventShown = event => {
  const n = formatPlain(event);
  return n.length > 40 ? `${n.slice(0, 40)}...` : n;
};

/**
 * The dry run's block for the window: a header line and the autoCompactWindow
 * change. Names constants and the window's number.
 */
export function compactLines(live, compact) {
  const on = compact.window > 0;
  const out = [`auto-compact-window: ${on ? `on, ${compact.window} tokens` : 'off'}`];
  const had = live.get('autoCompactWindow');
  if (on) {
    if (!(had instanceof Num) || had.raw !== String(compact.window)) out.push(`  set autoCompactWindow = ${compact.window}`);
  } else if (had !== undefined) {
    if (compact.recorded !== null && had instanceof Num && had.raw === String(compact.recorded)) out.push('  - autoCompactWindow');
    else out.push('  NOTE: settings.json holds an autoCompactWindow the pact did not set; it is left as it is.');
  }
  return out;
}

/**
 * The dry run's lines for the hook entries: each pact hook event added, updated
 * or removed, the live event cleaned and cut by eventShown.
 */
export function hookLines(live, overlay, compact) {
  const hp = hooksPlan(live, overlay.get('hooks') ?? null, compact);
  return [
    ...hp.events.map(([event, op]) => `  hook ${eventShown(event)}: ${op}`),
    ...hp.skipped.map(event => `  WARN: settings.json hooks.${eventShown(event)} is not a list; the pact's hook was not added there.`),
  ];
}

// ------------------------------------------------------------ the usage-pause hook

export const USAGE_SCRIPT_REL = `${HOOKS_DEST}usage-pause.mjs`;
const USAGE_SCRIPT_TOKEN = '__PACT_USAGE_SCRIPT__';
const USAGE_WEEKLY_TOKEN = '__PACT_USAGE_WEEKLY__';
const USAGE_SESSION_TOKEN = '__PACT_USAGE_SESSION__';
// The install's own copy of usage-pause's default in gates/render-core.mjs, as it keeps AUTO_COMPACT_DEFAULT. A test holds them equal.
export const USAGE_PAUSE_DEFAULT = 75;
// The longest --wrap value the script takes (its WRAP_RE).
const WRAP_MAX = 8192;
// The pact's snapshot command at the start of a statusLine command; text after it (a hand edit) still marks the line as the pact's.
// The path is quoted (Claude Code's line, and Antigravity's before PACT-264) or bare (Antigravity's: its CLI splits the line on spaces and runs it with no shell, so quotes would reach node).
const PACT_STATUS_RE = /^node (?:"([^"]+)"|([A-Za-z0-9_.\/:~+-]+)) snapshot (claude|antigravity)(?: --wrap ([A-Za-z0-9_-]+))?(?=$|\s)/;
/** The script path, harness and --wrap value of a PACT_STATUS_RE match. @param {RegExpExecArray | null} m */
const statusParts = m => (m ? { script: m[1] ?? m[2], harness: m[3], wrap: m[4] } : null);
/** The Antigravity CLI's settings file, where its status line sits, home-relative. */
export const AG_CLI_SETTINGS = '.gemini/antigravity-cli/settings.json';
// The pact's status line there: stacked below the CLI's own (`stack_with_default`), not in place of it.
const AG_STATUS_TEMPLATE = new Map(/** @type {[string, any][]} */ ([['type', 'command'], ['command', `node ${'__PACT_USAGE_SCRIPT__'} snapshot antigravity`], ['stack_with_default', true]]));
/** Whether a statusLine runs a command: Antigravity's `type` is optional, `command` its only kind. @param {any} v @param {string} harness */
const commandLine = (v, harness) => isMap(v) && (v.get('type') === 'command' || (harness === 'antigravity' && !v.has('type')));

/**
 * What the usage hook needs from the install: `on`, `script` (the installed
 * script's absolute path, or null for no usage handling), `platform`, and the
 * two lines as the hook's arguments, `weekly` and `session`.
 * @typedef {{ on: boolean, script: string | null, platform: NodeJS.Platform, weekly?: string, session?: string }} Usage
 */
/** @type {Readonly<Usage>} */
export const NO_USAGE = Object.freeze({ on: false, script: null, platform: /** @type {NodeJS.Platform} */ ('linux') });

/** The two lines the hook checks, as its arguments: usage-pause's value, else its default; usage-pause-session's, else off. @param {{ values: Map<string, string> }} parsed */
export const usageLines = parsed => ({ weekly: parsed.values.get('usage-pause') ?? String(USAGE_PAUSE_DEFAULT), session: parsed.values.get('usage-pause-session') ?? 'off' });

/**
 * The script's path as the status line's command names it, forward slashes on
 * Windows. Claude Code runs the line in a shell: the path goes in double quotes,
 * null when it holds a character a shell would read inside them. The Antigravity
 * CLI splits the line on spaces and runs it with no shell, so quotes would reach
 * node as part of the path: the path goes bare, null unless every character is
 * one no shell and no splitter reads.
 */
/** @param {string} script @param {NodeJS.Platform} platform @param {string} [harness] */
const shellPath = (script, platform, harness = 'claude') => {
  const p = platform === 'win32' ? String(script).replaceAll('\\', '/') : String(script);
  if (harness === 'antigravity') return /^[A-Za-z0-9_.\/:~+-]+$/.test(p) ? p : null;
  return /["$`\\!%\r\n]/.test(p) ? null : `"${p}"`;
};

/**
 * A live statusLine the pact wrote: its command starts with
 * the pact's snapshot command for this script, alone or with --wrap, whatever
 * fields or text were added since. Returns { original }, the owner's statusLine
 * it wrapped (the same object with the unwrapped command, in the same key
 * order) or null when it wrapped none or the --wrap value no longer decodes;
 * null when the value is not the pact's.
 */
/** @param {any} v @param {string} key @param {NodeJS.Platform} platform @param {string} [harness] @returns {{ original: Map<string, any> | null } | null} */
export function ownStatusLine(v, key, platform, harness = 'claude') {
  if (!commandLine(v, harness) || typeof v.get('command') !== 'string') return null;
  const m = statusParts(PACT_STATUS_RE.exec(v.get('command')));
  if (!m || m.harness !== harness || pathKey(m.script, platform) !== key) return null;
  if (m.wrap === undefined) return { original: null };
  const text = Buffer.from(m.wrap, 'base64url').toString('utf8');
  if (Buffer.from(text, 'utf8').toString('base64url') !== m.wrap) return { original: null };
  const original = new Map(v);
  original.set('command', text);
  return { original };
}

/**
 * The statusLine the install leaves. On: the pact's snapshot
 * command, wrapping the owner's command when there is one (the owner's other
 * fields kept, in order); a statusLine the pact can't wrap is left as it is.
 * Off: the pact's own goes, and the command it wrapped comes back as it was.
 * Returns { value, op }: `value` undefined when the key should be absent; `op`
 * one of none, kept, set, wrapped, updated, removed, restored, unwrappable,
 * unsafe-path.
 * Claude Code's template is the overlay's; Antigravity's is the install's own, stacked.
 * @param {Map<string, any>} live
 * @param {Map<string, any> | null} overlay
 * @param {Usage} usage
 * @param {string} [harness]
 */
export function statusLinePlan(live, overlay, usage, harness = 'claude') {
  const cur = live.get('statusLine');
  const key = pathKey(usage.script, usage.platform);
  const ours = cur === undefined ? null : ownStatusLine(cur, key, usage.platform, harness);
  const original = ours ? ours.original : cur ?? null;
  if (!usage.on) {
    if (!ours) return { value: cur, op: 'none' };
    return original === null ? { value: undefined, op: 'removed' } : { value: original, op: 'restored' };
  }
  const tmpl = harness === 'claude' ? overlay?.get('statusLine') : AG_STATUS_TEMPLATE;
  const quoted = shellPath(usage.script, usage.platform, harness);
  if (!isMap(tmpl) || typeof tmpl.get('command') !== 'string' || quoted === null) return { value: cur, op: 'unsafe-path' };
  const base = tmpl.get('command').replace(USAGE_SCRIPT_TOKEN, quoted);
  let want;
  // The pact's own line keeps any field added to it since; a new one is the overlay's.
  if (original === null) want = new Map(ours ? cur : tmpl).set('command', base);
  else {
    const cmd = commandLine(original, harness) ? original.get('command') : null;
    const b64 = typeof cmd === 'string' && cmd !== '' ? Buffer.from(cmd, 'utf8').toString('base64url') : '';
    if (b64 === '' || b64.length > WRAP_MAX) return { value: cur, op: 'unwrappable' };
    want = new Map(original).set('command', `${base} --wrap ${b64}`);
  }
  if (cur !== undefined && canonical(cur) === canonical(want)) return { value: cur, op: 'kept' };
  return { value: want, op: ours ? 'updated' : original === null ? 'set' : 'wrapped' };
}

const STATUS_LINES = Object.freeze({
  set: ["  set statusLine (the pact's snapshot command)"],
  wrapped: ['  statusLine: wraps your command', "  WARN: the pact's snapshot command now runs your status line command with the same input and shows its output; turning usage-pause off, or taking Claude Code out, puts yours back as it was."],
  updated: ['  statusLine: updated'],
  removed: ['  - statusLine'],
  restored: ['  statusLine: your command put back as it was'],
  unwrappable: ['  WARN: settings.json statusLine is not a command the pact can wrap; it is left as it is, so the hook gets no figures from the harness.'],
  'unsafe-path': ["  WARN: the hook script's path holds a character the harness's status line can't run (inside quotes for Claude Code; a space or any shell character for Antigravity), so the pact sets no status line; the hook gets no figures from the harness."],
});

/**
 * The dry run's block for the usage hook: a header line with the two lines,
 * and what happens to statusLine. Names constants and the lines' values,
 * never the owner's command.
 */
/** @param {Map<string, any>} live @param {Map<string, any>} overlay @param {Usage} usage */
export function usageBlock(live, overlay, usage) {
  const out = [`usage-pause: ${usage.on ? `on, weekly ${usage.weekly}, session ${usage.session}` : 'off'}`];
  out.push(...(STATUS_LINES[statusLinePlan(live, overlay, usage).op] ?? []));
  return out;
}

/**
 * Every switch's deny rules for this install (#438 S2.3), each
 * switch planned as the cleaner's always were: on, its fixed rules not yet in
 * the live deny list are added, and its record keeps those the record already
 * held that are still its rules, plus the added; off, only rules both recorded
 * and its own are dropped, and its record holds none. A rule is the pact's when
 * the record lists it under any key; no two switches share one. The retired
 * rules' plan joins the drops. `on` names the switches on; `recorded` and the plan's record map each key of DENY_KEYS to its rules.
 */
export function switchDenyPlan(live, on, recorded) {
  const all = Object.values(DENY_KEYS).flatMap(k => recorded[k] ?? []);
  const plans = Object.entries(DENY_KEYS).map(([s, key]) => ({ key, plan: denyPlan(live, SWITCH_DENY[s], on.includes(s), all) }));
  const drop = [...plans.flatMap(p => p.plan.drop), ...retiredDenyPlan(live, all).drop];
  return {
    add: plans.flatMap(p => p.plan.add),
    drop: [...new Set(drop)],
    record: Object.fromEntries(plans.map(p => [p.key, p.plan.record])),
  };
}

/**
 * The cleaner's ask rules for this install (#523 S3b): the same plan as the
 * deny rules, over the ask list and CLEANER_ASK, and recorded under cleanerAsk.
 * On, the rules not yet in the live ask list are added; off, only rules both
 * recorded and fixed are dropped, so an identical rule the owner wrote stays.
 */
export function cleanerAskPlan(live, toolsOn, recorded) {
  return denyPlan(live, CLEANER_ASK, toolsOn.includes('cleaner'), recorded, 'ask');
}

/**
 * The terminal ask rule's plan (PACT-240): the cleaner's plan over TERMINAL_ASK, on while Claude Code is in.
 * @param {Map<string, any>} live @param {boolean} on @param {string[]} recorded
 */
export function terminalAskPlan(live, on, recorded) {
  return denyPlan(live, TERMINAL_ASK, on, recorded, 'ask');
}

/** @typedef {{ add: string[], drop: string[], record: string[] }} ListPlan */
/** Two plans over one list as the one plan the merge and the record take. @param {ListPlan} a @param {ListPlan} b @returns {ListPlan} */
export const joinPlans = (a, b) =>({ add: [...a.add, ...b.add], drop: [...a.drop, ...b.drop], record: [...a.record, ...b.record] });

/** The retired rules' plan: it only drops, each rule both recorded and live, and records none. */
export function retiredDenyPlan(live, recorded) {
  return denyPlan(live, RETIRED_DENY, false, recorded);
}

function denyPlan(live, fixed, on, recorded, list = 'deny') {
  const lp = live.get('permissions');
  const had = isMap(lp) ? listOf(lp.get(list)).map(ruleString) : [];
  const ours = recorded.filter(r => fixed.includes(r));
  if (!on) return { add: [], drop: ours.filter(r => had.includes(r)), record: [] };
  const add = fixed.filter(r => !had.includes(r));
  return { add, drop: [], record: [...new Set([...ours, ...add])] };
}

// ------------------------------------------------------------ the guard's hook entry

/** The rules the switches leave on: `on` names the switches that are. The identity rows come with agent-identity, for every harness (PACT-258). */
export const guardRules = on => GUARD_RULES.filter(r => on.includes(r.switch));

/**
 * rules.json's text for those rules, with optional identity configuration (PACT-287): `providers` names each provider
 * whose agent identity the install sets up, as `{ <provider>: true }`; the guard checks that provider's state and, for
 * Antigravity, its forms. With none, the table records no providers.
 */
export const guardTableText = (rules, identity = null) => {
  const named = Object.keys(identity?.providers ?? {}).filter(p => identity?.providers?.[p] === true).sort();
  const providers = named.length > 0 ? { providers: Object.fromEntries(named.map(p => [p, true])) } : {};
  return `${JSON.stringify(identity?.enabled ? { rules, identity: { enabled: true, posterOn: Boolean(identity.posterOn), ...providers } } : { rules }, null, 2)}\n`;
};

/** The checks the guard makes in code while agent-identity is on, beside its rows, as the dry run names them. */
export const IDENTITY_CHECKS = Object.freeze(['identity-state', 'identity-app-auth', 'identity-token-reach', 'identity-antigravity-gh', 'identity-antigravity-git']);

/** The dry run's Guard rules line, covering cleaner rules and identity guard rules when active. */
export function guardRulesLine(rules, { identity = false } = {}) {
  const items = rules.map(r => `${r.id} (${r.decision})`);
  if (identity) items.push(...IDENTITY_CHECKS.map(id => `${id} (deny)`));
  return `Guard rules (${GUARD_TABLE_DEST}): ${items.join(', ')}`;
}

/** The line the dry run and the apply print when a Codex hook entry is new or changed (C15). */
export const CODEX_TRUST_LINE = 'Codex: open /hooks and trust pact-guard; until then Codex runs unguarded.';
/** The trust step for the session hooks' Codex entries, which Codex runs only once trusted too. */
export const CODEX_HOOKS_TRUST_LINE = "Codex: open /hooks and trust pact-hooks and pact-handoff; until then Codex doesn't run the pact's session hooks.";

/**
 * Refuses a guard hook a node that is not Windows's would write into a Windows
 * home (one that holds AppData, as a WSL node sees it): the harness there runs
 * Windows commands, and a hook it can't run guards nothing: it lets every call
 * through, or blocks every one where the entry says so.
 */
export function checkGuardHome({ platform, windowsHome }) {
  if (platform !== 'win32' && windowsHome) refuse('guard-windows-home', `this home holds AppData, so it is a Windows one, and this node runs on ${formatPlain(platform)}: it would write a guard hook Windows can't run. Run the install with Windows' node, or turn the guard's rules off.`);
}

/** The Windows launcher beside a wrapper. */
export const guardLauncherDest = format => `${GUARD_DEST}${format}.cmd`;
/** Where the install makes a launcher in its stage, as it makes rules.json: no commit holds one. */
export const guardLauncherRel = format => `pact/guard/${format}.cmd`;

// What a launcher answers when its wrapper did not end as it should, in each harness's shape.
const LAUNCH_FAILED = "The pact's guard failed (launch); run the pact's dry run.";
const LAUNCH_ANSWERS = Object.freeze({
  // Claude Code reads PreToolUse hookSpecificOutput on stdout with exit 0.
  claude: ['echo {"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"The pact\'s guard could not start; run the pact\'s dry run."}}', 'exit /b 0'],
  // Codex blocks on exit 2 with a reason, so 2 passes through.
  codex: ['if %ERRORLEVEL% EQU 2 exit /b 2', `echo ${LAUNCH_FAILED}>&2`, 'exit /b 2'],
  // Antigravity's documentation says a non-zero exit lets the call through, so the denial is its JSON answer.
  antigravity: [`echo {"decision":"deny","reason":"${LAUNCH_FAILED}"}`, 'exit /b 0'],
});
// PACT-186: Claude Code's launcher naming its Node adds what to do after a Node upgrade or move.
const LAUNCH_ANSWERS_NODE = Object.freeze({
  ...LAUNCH_ANSWERS,
  claude: ['echo {"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"The pact\'s guard could not start; run the pact\'s dry run. After a Node upgrade or move, run the install\'s apply from your own terminal."}}', 'exit /b 0'],
});

/**
 * A format's Windows launcher. It clears NODE_OPTIONS, sets
 * NoDefaultCurrentDirectoryInExePath so no `node` in the session's working
 * folder runs, and runs the wrapper beside it. Exit 0 passes through with
 * whatever the wrapper wrote; anything else ends as that harness's denial. An
 * ERRORLEVEL variable of the session's would hide the real code, so it is
 * cleared; `call` lets a node that is itself a batch file return here.
 * PACT-186: with `node` (Claude Code's, while the gh environment is installed),
 * it runs that Node by its absolute path, since the session's PATH is the one
 * the install wrote, and its could-not-start answer says what to do after a
 * Node upgrade or move.
 * @param {string} format
 * @param {{ node?: string }} [opts]
 */
export const guardLauncherText = (format, { node } = {}) => `${[
  '@echo off',
  'setlocal',
  'set "ERRORLEVEL="',
  'set "NODE_OPTIONS="',
  'set "NoDefaultCurrentDirectoryInExePath=1"',
  `call ${node === undefined ? 'node' : `"${node}"`} "%~dp0${format}.mjs"`,
  'if %ERRORLEVEL% EQU 0 exit /b 0',
  ...(node === undefined ? LAUNCH_ANSWERS[format] : LAUNCH_ANSWERS_NODE[format]),
].join('\r\n')}\r\n`;

// Characters cmd or PowerShell would read as more than part of a path, inside double quotes too.
const WIN_PATH_BAD = /["%!^&|<>$`\u201c\u201d\u201e\p{Cc}]/u;
// PowerShell passes a path with no space unquoted, and cmd then splits or misreads these.
const WIN_PATH_UNQUOTED_BAD = /^[^ ]*[();,=][^ ]*$/;

/**
 * The hook's command for a wrapper at `script`, an absolute path. The text
 * depends only on the machine, so a harness's trust in the entry holds across
 * installs. Elsewhere than Windows it clears NODE_OPTIONS, so an inherited
 * option can't crash node before the wrapper runs. On Windows one text serves
 * cmd and PowerShell: cmd.exe, named by its full path from `systemRoot`, calls
 * the wrapper's launcher, and PowerShell, which would report a hook's exit 2 as
 * 1, passes the code on. cmd hands those last words to the launcher, which
 * ignores them. Antigravity has no setting that blocks a call when its hook
 * fails (PACT-416), and runs the command through `sh` outside Windows, so
 * there the command holds the wrapper's answer until it ends well, and
 * denies when it doesn't or node is missing. It reads the rest of the call
 * first, so a long one can't fail Antigravity's write.
 */
function checkGuardScriptPath({ script, platform, systemRoot }) {
  if (platform === 'win32') {
    const root = String(systemRoot || 'C:\\Windows');
    if (!/^[A-Za-z]:\\[A-Za-z0-9_.\\-]+$/.test(root) || !/^[A-Za-z]:\\/.test(script) || WIN_PATH_BAD.test(script) || WIN_PATH_UNQUOTED_BAD.test(script)) refuse('hook-command-path', "the guard's path or the Windows folder holds a character the hook command can't carry, or is not a full path.");
    // SystemRoot's case differs between environments (C:\WINDOWS, C:\Windows); one spelling keeps the entry the same.
    return root.replace(/\\$/, '').replace(/^[a-z]/, d => d.toUpperCase()).replace(/\\windows$/i, '\\Windows');
  }
  if (!script.startsWith('/') || /\p{Cc}/u.test(script)) refuse('hook-command-path', "the guard's path holds a character the hook command can't carry, or is not a full path.");
  return null;
}

export function guardCommand({ script, platform, systemRoot }) {
  const folder = checkGuardScriptPath({ script, platform, systemRoot });
  if (platform === 'win32') return `${folder}\\System32\\cmd.exe /d /c call "${script.replace(/\.mjs$/, '.cmd')}" ; exit $LASTEXITCODE`;
  const quoted = (/** @type {string} */ s) => `'${s.replaceAll("'", `'\\''`)}'`;
  const run = `env -u NODE_OPTIONS node ${quoted(script)}`;
  if (!script.endsWith('/antigravity.mjs')) return run;
  return `if o=$(${run}); then printf '%s' "$o"; else cat >/dev/null 2>&1; printf '%s' ${quoted(JSON.stringify({ decision: 'deny', reason: AG_HOOK_FAILED }))}; fi`;
}

/** What Antigravity's hook command answers outside Windows when its wrapper did not end as it should. */
export const AG_HOOK_FAILED = "The pact's guard could not run, so it blocks every command. NEXT: install Node, or put it on the PATH Antigravity starts with, then restart Antigravity; if node --version works there, run the pact's dry run.";

/** A Node the POSIX hook may name by full path: absolute, a program called node, no control character. */
const POSIX_HOOK_NODE_RE = /^\/[^\p{Cc}]*\/node$/u;

/** Whether a hook entry may name `p` as its Node: absolute, a program called node, no control character. @param {string} p @param {NodeJS.Platform} platform */
const nodePathOk = (p, platform) => (platform === 'win32' ? /^[A-Za-z]:[\\/](?:[^\p{Cc}]*[\\/])?node\.exe$/iu : POSIX_HOOK_NODE_RE).test(p);

/**
 * The Node that runs this install, by the two paths the pact writes (PACT-361).
 * `real`, its links resolved, is what Codex's rules file takes, since Codex
 * compares paths as text. `stable` is what the hook entries take: a name that
 * outlives a Node upgrade where there is one, so the first of these that leads
 * to `real` now:
 *   1. off Windows, the PATH's first `node`, its folder resolved and the file
 *      not (PACT-260): Homebrew's /opt/homebrew/bin/node stays as the PATH
 *      names it, while a folder link made per shell (fnm's), which a reboot
 *      clears, goes;
 *   2. a link beside the version folder: `global`, the version its owner chose,
 *      as plain `node` runs it, then `current`, `latest` and the major version;
 *   3. `real`; or plain `node`, where the program isn't called node.
 * @param {{ path: string, execPath: string, version: string, platform: NodeJS.Platform, realpath: (p: string) => string, isFile: (p: string) => boolean }} opts
 * @returns {{ real: string, stable: string }}
 */
export function installNode({ path, execPath, version, platform, realpath, isFile }) {
  const resolved = (/** @type {string} */ p) => {
    try {
      return realpath(p);
    } catch {
      return null;
    }
  };
  const real = resolved(execPath) ?? execPath;
  const win = platform === 'win32';
  // No node:path here: the builder's page bundles this file.
  const sep = win ? '\\' : '/';
  const parent = (/** @type {string} */ p) => p.replace(/[\\/][^\\/]*$/, '');
  const program = real.slice(parent(real).length + 1);
  const names = [];
  if (!win) {
    const first = path.split(':').find(dir => dir.startsWith('/') && isFile(`${dir.replace(/\/+$/, '')}/node`));
    const folder = first === undefined ? null : resolved(first.replace(/\/+$/, '') || '/');
    if (folder !== null) names.push(`${folder.replace(/\/+$/, '')}/node`);
  }
  if (win || parent(real).endsWith('/bin')) {
    const versionFolder = win ? parent(real) : parent(parent(real));
    const tail = win ? program : `bin/${program}`;
    for (const name of ['global', 'current', 'latest', version.replace(/^v/, '').split('.')[0]]) names.push([parent(versionFolder), name, tail].join(sep));
  }
  const stable = [...names, real].find(p => nodePathOk(p, platform) && (p === real || resolved(p) === real));
  return { real, stable: stable ?? 'node' };
}

/**
 * The Node paths the last install's hook entries start that are no longer
 * there, each once (PACT-361): the hooks stop with them. A hooks file spells
 * the same path with forward slashes.
 * @param {{ key: string, value: any }[]} entries @param {(p: string) => boolean} isFile
 */
export function missingHookNodes(entries, isFile) {
  const named = entries.flatMap(({ key, value }) => {
    if (key.startsWith('hooks.')) return /[\\/]run\.mjs$/.test(String(value?.args?.[0])) ? [value.command] : [];
    if (!(key.startsWith('usage.') || key.startsWith('session.')) || key === AG_STATUS_KEY) return [];
    const command = String(value?.command ?? value?.hooks?.[0]?.command);
    return /[\\/]run\.mjs" /.test(command) ? [command.split(' ')[0]] : [];
  });
  return [...new Map(named.toReversed().map(p => [p.replaceAll('\\', '/'), p])).values()].filter(p => p !== 'node' && !isFile(p));
}

/** The dry run's two lines for a Node the last install recorded that is gone. @param {string} path */
export const hookNodeGoneLines = path => [
  `WARN: the pact's hooks start ${formatPlain(path)}, which is gone, so no usage warning and no hand-off reminder shows.`,
  "NEXT: run this install's --apply with the Node you use now; it writes that Node's path into the hooks.",
];
/** Said for Codex and Antigravity when the Node's path can't go bare in a shell line. */
export const HOOK_NODE_NOTE = "NOTE: your Node's path holds a character a shell could misread, so the pact's hooks here start plain node, looked up on the PATH each time.";

/**
 * Makes a guard hook that can't start, crashes or runs past its timeout block the call; Claude Code and Codex let it
 * through without this. Claude Code reads it from 2.1.295 (an older one ignores it) and Codex from 0.173.0. Antigravity has no
 * such field.
 * @type {[string, string]}
 */
const BLOCK_ON_FAILURE = ['onFailure', 'block'];

/**
 * The hardened Claude Code PreToolUse hook entry for `claude.cmd` (win32) or `claude.mjs` (POSIX).
 * Off Windows, `node` names a Node by full path. The install passes none, so the entry starts plain `node`, looked up on
 * the app's `PATH` at each call: with no Node there every call blocks, and an apply writes the same entry. A full path
 * would block the same way once a Node upgrade removed its folder.
 * @param {{ script: string, platform: string, systemRoot?: string, node?: string | null }} opts
 */
export function claudeGuardHookEntry({ script, platform, systemRoot, node = null }) {
  const folder = checkGuardScriptPath({ script, platform, systemRoot });
  if (platform === 'win32') {
    return new Map(/** @type {[string, any][]} */ ([['type', 'command'], ['command', `${folder}\\System32\\cmd.exe`], ['args', ['/d', '/c', 'call', script.replace(/\.mjs$/, '.cmd')]], ['timeout', new Num('15')], BLOCK_ON_FAILURE]));
  }
  if (node !== null && !POSIX_HOOK_NODE_RE.test(node)) refuse('hook-command-path', "the install's Node is not an absolute path to a program called node, so Claude Code's guard hook cannot name it.");
  return new Map(/** @type {[string, any][]} */ ([['type', 'command'], ['command', '/usr/bin/env'], ['args', ['-u', 'NODE_OPTIONS', node ?? 'node', script]], ['timeout', new Num('15')], BLOCK_ON_FAILURE]));
}

export const CLAUDE_GUARD_MATCHER = 'Bash|PowerShell|Agent';

/**
 * Recognizes the pact's Claude Code PreToolUse inner hook: exact type, timeout 15,
 * exact command (or System32\cmd.exe on win32), and exact args prefix + normalized
 * pathKey on the script/launcher arg, with any `onFailure` or, as older installs wrote it, none. Leaves user PreToolUse hooks untouched.
 */
export function isClaudeGuardHook(h, claudeGuardKey, platform, expectedCommand = null) {
  if (!isMap(h) || h.size !== (h.has('onFailure') ? 5 : 4) || h.get('type') !== 'command') return false;
  const t = h.get('timeout');
  if (!(t instanceof Num) || t.raw !== '15') return false;
  const cmd = h.get('command');
  const a = h.get('args');
  if (!Array.isArray(a) || a.length !== 4 || typeof a[3] !== 'string' || pathKey(a[3], platform) !== claudeGuardKey) return false;
  if (platform === 'win32') {
    const cmdOk = expectedCommand !== null ? cmd === expectedCommand : typeof cmd === 'string' && /^[A-Za-z]:\\[A-Za-z0-9_.\\-]+\\System32\\cmd\.exe$/.test(cmd);
    return cmdOk && a[0] === '/d' && a[1] === '/c' && a[2] === 'call';
  }
  return cmd === (expectedCommand ?? '/usr/bin/env') && a[0] === '-u' && a[1] === 'NODE_OPTIONS' && typeof a[2] === 'string' && (a[2] === 'node' || POSIX_HOOK_NODE_RE.test(a[2]));
}

/**
 * Merges or removes the pact's PreToolUse group in Claude Code's settings.json
 * independently of auto-compact-window. Refuses `hooks-shape` if live `hooks`
 * is non-map or `hooks.PreToolUse` is non-array when adding/updating.
 */
export function claudeGuardPlan(live, wantEntry, { key, platform, command = null }) {
  const expectedCommand = wantEntry ? wantEntry.get('command') : command;
  const isOurs = h => isClaudeGuardHook(h, key, platform, expectedCommand);
  const liveHooks = live.get('hooks');
  if (wantEntry) {
    if (liveHooks !== undefined && !isMap(liveHooks)) refuse('hooks-shape', "settings.json's hooks is not a JSON object, so the pact's guard cannot be added; fix the file first.");
    const out = new Map(liveHooks ?? []);
    const list = out.get('PreToolUse');
    if (list !== undefined && !Array.isArray(list)) refuse('hooks-shape', "settings.json's hooks.PreToolUse is not a list, so the pact's guard cannot be added; fix the file first.");
    const wantGroup = new Map(/** @type {[string, any][]} */ ([['matcher', CLAUDE_GUARD_MATCHER], ['hooks', [wantEntry]]]));
    const mine = (list ?? []).flatMap(g => innerHooks(g).filter(isOurs).map(h => [isMap(g) ? g.get('matcher') : undefined, canonical(h)]));
    const held = mine.length === 1 && mine[0][0] === CLAUDE_GUARD_MATCHER && mine[0][1] === canonical(wantEntry);
    if (held) return { hooks: new Map(liveHooks), op: null };
    if (mine.length === 0) {
      out.set('PreToolUse', [...(list ?? []), wantGroup]);
      return { hooks: out, op: 'added' };
    }
    let place = -1;
    const kept = [];
    let updatedInPlace = false;
    for (const g of list) {
      const inner = innerHooks(g);
      if (!inner.some(isOurs)) {
        kept.push(g);
        continue;
      }
      if (!updatedInPlace && isMap(g) && g.get('matcher') === CLAUDE_GUARD_MATCHER) {
        updatedInPlace = true;
        const at = inner.findIndex(isOurs);
        kept.push(new Map([...g, ['hooks', inner.flatMap((h, i) => (i === at ? [wantEntry] : isOurs(h) ? [] : [h]))]]));
        continue;
      }
      const rest = inner.filter(h => !isOurs(h));
      if (rest.length) kept.push(new Map([...g, ['hooks', rest]]));
      else if (place < 0) place = kept.length;
    }
    if (!updatedInPlace) kept.splice(place < 0 ? kept.length : place, 0, wantGroup);
    out.set('PreToolUse', kept);
    return { hooks: out, op: 'updated' };
  }
  if (liveHooks === undefined || !isMap(liveHooks)) return { hooks: liveHooks, op: null };
  const out = new Map(liveHooks);
  const list = out.get('PreToolUse');
  if (!Array.isArray(list)) return { hooks: liveHooks, op: null };
  const kept = list.flatMap(g => {
    const inner = innerHooks(g);
    const rest = inner.filter(h => !isOurs(h));
    if (rest.length === inner.length) return [g];
    return rest.length ? [new Map([...g, ['hooks', rest]])] : [];
  });
  if (canonical(kept) === canonical(list)) return { hooks: liveHooks, op: null };
  if (kept.length) out.set('PreToolUse', kept);
  else out.delete('PreToolUse');
  return { hooks: out.size === 0 ? undefined : out, op: 'removed' };
}

// Each pact hook in a hooks file, by the key the record gives it: the harness's format, where the list sits
// (`path`), what the pact's group there holds (`matcher`, null for none, and the hook's `more` fields), the
// name the dry run gives it and the script it calls. The guard's `matcher` is the tools that run or type a
// command; Antigravity's manage_task types into a program left running, and send_command_input is a second
// name for that which agy 1.2.14 registers and gives no agent. The usage hook runs on every
// event it is listed for.
// `kind: 'statusLine'` is the Antigravity CLI's status line, a top-level key its settings file holds, planned
// by statusLinePlan rather than as a group.
/** @typedef {{ format: string, path: readonly string[], matcher: string | null, more: readonly [string, string][], name: string, script: string, kind?: string, flat?: boolean }} HookShape */
const shape = (/** @type {HookShape} */ o) => Object.freeze({ ...o, path: Object.freeze(o.path), more: Object.freeze(o.more) });
/** @type {Readonly<Record<string, HookShape>>} */
const HOOK_SHAPES = Object.freeze({
  'guard.codex': shape({ format: 'codex', path: ['hooks', 'PreToolUse'], matcher: '^Bash$', more: [['statusMessage', 'pact-guard'], BLOCK_ON_FAILURE], name: 'pact-guard', script: 'codex.mjs' }),
  'guard.antigravity': shape({ format: 'antigravity', path: ['pact-guard', 'PreToolUse'], matcher: 'run_command|manage_task|send_command_input', more: [], name: 'pact-guard', script: 'antigravity.mjs' }),
  // Legacy drop-only usage.* entries MUST stay ahead of session.* so guardMerge drops them before checking `others`.
  'usage.codex.UserPromptSubmit': shape({ format: 'codex', path: ['hooks', 'UserPromptSubmit'], matcher: null, more: [['statusMessage', 'pact-usage']], name: 'pact-usage', script: 'run.mjs' }),
  'usage.codex.PostToolUse': shape({ format: 'codex', path: ['hooks', 'PostToolUse'], matcher: null, more: [['statusMessage', 'pact-usage']], name: 'pact-usage', script: 'run.mjs' }),
  'usage.antigravity.PreInvocation': shape({ format: 'antigravity', path: ['pact-usage', 'PreInvocation'], matcher: null, more: [], name: 'pact-usage', script: 'run.mjs', flat: true }),
  'session.codex.UserPromptSubmit': shape({ format: 'codex', path: ['hooks', 'UserPromptSubmit'], matcher: null, more: [['statusMessage', 'pact-hooks']], name: 'pact-hooks', script: 'run.mjs' }),
  'session.codex.PostToolUse': shape({ format: 'codex', path: ['hooks', 'PostToolUse'], matcher: null, more: [['statusMessage', 'pact-hooks']], name: 'pact-hooks', script: 'run.mjs' }),
  'session.codex.Stop': shape({ format: 'codex', path: ['hooks', 'Stop'], matcher: null, more: [['statusMessage', 'pact-handoff']], name: 'pact-handoff', script: 'run.mjs' }),
  'session.codex.SessionStart': shape({ format: 'codex', path: ['hooks', 'SessionStart'], matcher: 'compact', more: [['statusMessage', 'pact-handoff']], name: 'pact-handoff', script: 'run.mjs' }),
  'session.antigravity.PreInvocation': shape({ format: 'antigravity', path: ['pact-hooks', 'PreInvocation'], matcher: null, more: [], name: 'pact-hooks', script: 'run.mjs', flat: true }),
  'session.antigravity.Stop': shape({ format: 'antigravity', path: ['pact-hooks', 'Stop'], matcher: null, more: [], name: 'pact-hooks', script: 'run.mjs', flat: true }),
  'usage.antigravity.statusLine': shape({ format: 'antigravity', path: ['statusLine'], matcher: null, more: [], name: 'pact-statusline', script: 'usage-pause.mjs', kind: 'statusLine' }),
});

/** The session hooks' record keys in a format's hooks file for the active switches. @param {string} format @param {{ window?: number, usage?: boolean }} [opts] */
export function sessionHookKeys(format, { window = 0, usage = false } = {}) {
  const keys = [];
  if (format === 'codex') {
    if (window > 0 || usage) keys.push('session.codex.UserPromptSubmit', 'session.codex.PostToolUse');
    if (window > 0) keys.push('session.codex.Stop', 'session.codex.SessionStart');
  } else if (format === 'antigravity') {
    if (window > 0 || usage) keys.push('session.antigravity.PreInvocation');
    if (window > 0) keys.push('session.antigravity.Stop');
  }
  return keys;
}
/** The key of the Antigravity CLI's status line entry. */
export const AG_STATUS_KEY = 'usage.antigravity.statusLine';

/** The pact's entry for a hook key, as settings maps: a flat handler when `flat` is set, else a group under its matcher if it has one. @param {string} key @param {string} command */
export function hookGroup(key, command) {
  const s = HOOK_SHAPES[key];
  const hook = new Map(/** @type {[string, any][]} */ ([['type', 'command'], ['command', command], ['timeout', new Num('15')], ...s.more]));
  if (s.flat) return hook;
  return new Map(/** @type {[string, any][]} */ ([...(s.matcher === null ? [] : [['matcher', s.matcher]]), ['hooks', [hook]]]));
}

/** The pact's matcher group for a format's guard. @param {string} format @param {string} command */
export const guardGroup = (format, command) => hookGroup(guardKey(format), command);

/**
 * The session hooks' command in a hooks file the harness runs through a shell:
 * the Node, run.mjs in double quotes, `--handoff <window>` when window > 0, and
 * `--weekly <w> --session <s>` when lines is non-null; null when the script's
 * path holds a character a shell reads inside the quotes. The Node goes bare,
 * with forward slashes, since PowerShell takes a quoted first word as text;
 * where its path holds a character a shell could misread, plain `node` stands
 * in (PACT-361).
 * @param {string} script @param {{ window?: number, lines?: { weekly: string, session: string } | null }} opts @param {NodeJS.Platform} platform @param {string} node
 */
export function hooksFileCommand(script, { window = 0, lines = null }, platform, node) {
  const quoted = shellPath(script, platform);
  if (quoted === null) return null;
  const parts = [bareNode(node, platform), quoted];
  if (window > 0) parts.push('--handoff', String(window));
  if (lines !== null) parts.push('--weekly', lines.weekly, '--session', lines.session);
  return parts.join(' ');
}

/** A Node path as a shell line may name it bare, or plain `node`. @param {string} node @param {NodeJS.Platform} platform */
export const bareNode = (node, platform) => shellPath(node, platform, 'antigravity') ?? 'node';

/** A recorded entry's value, a group, as settings maps; null when it is not one. */
const recordedGroup = value => readSettings(JSON.stringify({ group: value }))?.get('group') ?? null;

/** The key an entry of the record carries for a guard hook. */
export const guardKey = format => `guard.${format}`;
/** The hook key a record entry holds, guard or usage, or null when it is not a hooks file's. */
export const hookKeyOf = (/** @type {{ key: string }} */ entry) => (Object.hasOwn(HOOK_SHAPES, entry.key) ? entry.key : null);

/**
 * One hooks file's keyed merge. `drop` holds the groups the record lists for
 * it, and `want` the groups it should hold now, each { format, group }. The
 * pact's own hooks are those equal to a hook of either list; every other hook,
 * group and key stays as it was, in order. A group left empty by a removal
 * goes, then a list and a key the removal emptied. Returns { merged, changed,
 * added, warnings }: `added` the formats whose entry is new or changed. A file
 * whose PreToolUse path holds something else refuses when a hook should go in.
 */
export function guardMerge(live, { drop = [], want = [] }, platform = /** @type {NodeJS.Platform} */ ('linux')) {
  const merged = new Map(live);
  const warnings = [];
  const added = [];
  const addedKeys = [];
  const statusOps = [];
  for (const key of Object.keys(HOOK_SHAPES)) {
    const { format, path, script, kind, flat } = HOOK_SHAPES[key];
    const isSession = key.startsWith('session.') || key.startsWith('usage.');
    const keyOf = (/** @type {{ key?: string, format: string }} */ d) => d.key ?? guardKey(d.format);
    const wanted = want.find(w => keyOf(w) === key) ?? null;
    if (kind === 'statusLine') {
      // The script the line names: the wanted one, else the one the recorded line ran.
      const rec = drop.find(d => keyOf(d) === key) ?? null;
      const m = rec && isMap(rec.group) ? statusParts(PACT_STATUS_RE.exec(String(rec.group.get('command') ?? ''))) : null;
      const at = wanted?.script ?? m?.script ?? null;
      if (at === null) continue;
      const p = statusLinePlan(merged, null, { on: wanted !== null, script: at, platform }, format);
      if (p.value === undefined) merged.delete('statusLine');
      else merged.set('statusLine', p.value);
      if (p.op !== 'none' && p.op !== 'kept') statusOps.push(p.op);
      if (wanted && p.op === 'wrapped' && isMap(p.value) && p.value.get('enabled') === false) warnings.push('statusLine there is switched off ("enabled": false), so the CLI runs neither your command nor the pact\'s, and the hook gets no figures; the pact leaves that setting as it is.');
      if (wanted) {
        wanted.group = p.value !== undefined && ownStatusLine(p.value, pathKey(at, platform), platform, format) ? p.value : null;
        if (['set', 'wrapped', 'updated'].includes(p.op)) addedKeys.push(key);
      }
      continue;
    }
    const groups = [...drop.filter(d => keyOf(d) === key), ...(wanted ? [wanted] : [])].map(d => d.group).filter(isMap);
    if (!groups.length) continue;
    const isFlatEntry = g => isMap(g) && !Array.isArray(g.get('hooks'));
    const hooksOf = g => (flat ? (isFlatEntry(g) ? [g] : innerHooks(g)) : innerHooks(g));
    const ours = new Set(groups.flatMap(g => hooksOf(g).map(canonical)));
    const [top, event] = path;
    const holder = merged.get(top);
    const list = isMap(holder) ? holder.get(event) : undefined;
    if ((holder !== undefined && !isMap(holder)) || (list !== undefined && !Array.isArray(list))) {
      if (wanted) refuse('hooks-shape', `a hooks file's ${top}.${event} is not the list the harness reads, so the pact's ${isSession ? 'hooks' : 'guard'} cannot be added; fix the file first.`);
      continue;
    }
    // The pact's hook is already there, once, in its target shape (flat for flat events, or under its matcher):
    // the list stays as it is, with any hook the person put beside it. Legacy wrapped entries on flat events do not hold so they migrate.
    const mine = flat
      ? (list ?? []).flatMap(g => (isFlatEntry(g) ? (ours.has(canonical(g)) ? [['flat', canonical(g)]] : []) : innerHooks(g).filter(h => ours.has(canonical(h))).map(h => ['wrapped', canonical(h)])))
      : (list ?? []).flatMap(g => innerHooks(g).filter(h => ours.has(canonical(h))).map(h => [g.get('matcher'), canonical(h)]));
    const held = wanted !== null && mine.length === 1 && (flat ? mine[0][0] === 'flat' && mine[0][1] === canonical(wanted.group) : mine[0][0] === wanted.group.get('matcher') && mine[0][1] === canonical(innerHooks(wanted.group)[0]));
    // Where the pact's own entry sits now, so an update keeps its place.
    let place = -1;
    const kept = held ? [...list] : [];
    for (const g of held ? [] : list ?? []) {
      if (flat && isFlatEntry(g)) {
        if (!ours.has(canonical(g))) kept.push(g);
        else if (place < 0) place = kept.length;
        continue;
      }
      const rest = innerHooks(g).filter(h => !ours.has(canonical(h)));
      if (rest.length === innerHooks(g).length) kept.push(g);
      else if (rest.length) kept.push(new Map([...g, ['hooks', rest]]));
      else if (place < 0) place = kept.length;
    }
    if (wanted) {
      if (!held) kept.splice(place < 0 ? kept.length : place, 0, wanted.group);
      // An older install's usage entry named usage-pause.mjs itself (before PACT-361).
      const scripts = isSession ? [script, 'usage-pause.mjs', 'compact-handoff.mjs'] : [script];
      const others = kept.filter(g => g !== wanted.group).flatMap(hooksOf).filter(h => isMap(h) && !ours.has(canonical(h)) && typeof h.get('command') === 'string' && h.get('command').includes('.pact')).map(h => h.get('command'));
      for (const s of scripts) if (others.some(c => c.includes(s))) warnings.push(`another hook there names the pact's ${s} and differs from the pact's; it is left as it is.`);
      if (format === 'antigravity' && isMap(holder) && holder.get('enabled') === false) warnings.push(isSession ? `${top} is switched off there ("enabled": false), so the pact's hooks don't run; the pact leaves that setting as it is.` : `${top} is switched off there ("enabled": false), so the harness runs unguarded; the pact leaves that setting as it is.`);
      if (!held) {
        if (!added.includes(format)) added.push(format);
        addedKeys.push(key);
      }
    }
    if (list !== undefined && canonical(kept) === canonical(list)) continue;
    if (!wanted && list === undefined) continue;
    const next = new Map(holder ?? []);
    if (kept.length) next.set(event, kept);
    else next.delete(event);
    if (next.size) merged.set(top, next);
    else merged.delete(top);
  }
  return { merged, changed: canonical(merged) !== canonical(live), added, addedKeys, statusOps, warnings };
}

/**
 * The guard hooks of this install, one plan per hooks file: the files of the
 * harnesses that are in (`want`: { harness, path, format, command }), and
 * those the record lists a guard hook in.
 */
export function guardPlans(recordEntries, want) {
  const files = new Map();
  const at = path => {
    if (!files.has(path)) files.set(path, { path, want: [], drop: [], recorded: [] });
    return files.get(path);
  };
  for (const e of recordEntries) {
    const key = hookKeyOf(e);
    if (key === null) continue;
    const f = at(e.path);
    f.recorded.push(e);
    f.drop.push({ key, format: HOOK_SHAPES[key].format, group: recordedGroup(e.value) });
  }
  for (const w of want) {
    const key = w.key ?? guardKey(w.format);
    at(w.path).want.push({ harness: w.harness, key, format: HOOK_SHAPES[key].format, script: w.script, group: HOOK_SHAPES[key].kind === 'statusLine' ? null : hookGroup(key, w.command) });
  }
  return [...files.values()];
}

/** The record's entries for one file's wanted groups, one per harness. */
export const guardEntries = (plan, hash) => plan.want.filter(w => isMap(w.group)).map(w => ({ harness: w.harness, path: plan.path, key: w.key ?? guardKey(w.format), value: toJsonValue(w.group), sha256: hash(Buffer.from(canonical(w.group), 'utf8')) }));

/** Each recorded guard hook the live file no longer holds as recorded, as a drift line naming the file only. */
export function guardDrift(plan, live) {
  return plan.recorded.filter(e => {
    const group = recordedGroup(e.value);
    // The CLI's settings file gone (the CLI taken off) is not drift: there is no line left to put back.
    if (HOOK_SHAPES[e.key].kind === 'statusLine') return plan.bytes !== null && canonical(live.get('statusLine') ?? null) !== canonical(group);
    const [top, event] = HOOK_SHAPES[e.key].path;
    const holder = live.get(top);
    const list = isMap(holder) ? holder.get(event) : undefined;
    if (isMap(group) && !Array.isArray(group.get('hooks'))) {
      return !(Array.isArray(list) && list.some(g => isMap(g) && !Array.isArray(g.get('hooks')) && canonical(g) === canonical(group)));
    }
    return !(isMap(group) && Array.isArray(list) && list.some(g => isMap(g) && canonical(g.get('matcher') ?? null) === canonical(group.get('matcher') ?? null) && innerHooks(group).every(h => innerHooks(g).some(x => canonical(x) === canonical(h)))));
  }).map(e => ({ harness: e.harness, line: `${formatPlain(e.path)} (${HOOK_SHAPES[e.key].kind === 'statusLine' ? "the pact's statusLine" : `the pact's ${HOOK_SHAPES[e.key].name === 'pact-guard' ? 'guard' : HOOK_SHAPES[e.key].name} hook`} changed since the install)` }));
}

/** The dry run's lines for one hooks file, in one harness's block. */
export function guardLines(plan, id) {
  const isGuard = (/** @type {{ key?: string }} */ x) => x.key === undefined || x.key.startsWith('guard.');
  const isSession = (/** @type {{ key?: string }} */ x) => x.key !== undefined && x.key.startsWith('session.');
  const isLegacyUsage = (/** @type {{ key?: string }} */ x) => x.key !== undefined && x.key.startsWith('usage.') && HOOK_SHAPES[x.key]?.kind === undefined;
  const guardWant = plan.want.filter(isGuard);
  const guardRec = plan.recorded.filter(isGuard);
  const wants = guardWant.some(w => w.harness === id);
  const file = formatPlain(plan.path);
  const out = [`${file}: ${!plan.changed ? 'unchanged' : plan.bytes === null ? 'would be created' : 'would be merged'}`];
  const guardMoved = guardWant.length ? (plan.addedKeys ?? []).some(k => k.startsWith('guard.')) : guardRec.length > 0;
  if (plan.changed && guardMoved) out.push(`  pact-guard hook: ${!wants && !guardWant.length ? 'removed' : guardRec.length ? 'updated' : 'added'}`);
  const sessionWant = plan.want.filter(isSession);
  const sessionRec = plan.recorded.filter(isSession);
  const legacyRec = plan.recorded.filter(isLegacyUsage);
  const sessionMoved = sessionWant.length ? (plan.addedKeys ?? []).some(k => k.startsWith('session.')) : sessionRec.length > 0;
  if (plan.changed && sessionMoved) out.push(`  pact-hooks: ${!sessionWant.length ? 'removed' : sessionRec.length || legacyRec.length ? 'updated' : 'added'}`);
  else if (plan.changed && !sessionWant.length && legacyRec.length > 0) out.push('  pact-usage hook: removed');
  for (const op of plan.statusOps ?? []) out.push(...(STATUS_LINES[op] ?? []));
  for (const w of plan.warnings) out.push(`WARN: ${file}: ${w}`);
  if (plan.trust && wants) out.push(CODEX_TRUST_LINE);
  if (plan.sessionTrust && sessionWant.some(w => w.harness === id)) out.push(CODEX_HOOKS_TRUST_LINE);
  return out;
}

/** Whether a path the install would merge a guard hook into is one it may write: relative, plain, a .json file outside the neutral home and every secret store, through no link. */
export function guardPathReason(rel, throughLink) {
  // A recorded hooks path is held to what a recorded target is.
  if (!targetOk('settings', rel)) return 'unsafe path';
  if (throughLink(rel)) return 'path through a link';
  return null;
}

// ------------------------------------------------------------ the settings entries the record keeps

/**
 * Every settings entry this install wrote into `path`, for the record: each
 * permission rule it added, each of the overlay's plain keys it set, each env
 * key it set, the window, and each of the overlay's hooks, each with its value
 * and the value's hash. An entry the
 * merged settings don't hold (a hook event that isn't a list) is left out.
 * `deny` holds the cleaner's rules, written as before; `keyedDeny` maps each
 * other switch's record key to its rules, each entry carrying that key.
 */
export function settingsEntries({ harness, path, merged, deny, keyedDeny = {}, ask, identityEnv, window, hooks, hash, overlayKeys = [], claudeGuard = null, usage = null }) {
  const out = [];
  // The value as the record reads it back: plain JSON, a number a number.
  const add = (key, value, recordKey = null) => out.push({ harness, path, key, ...(recordKey === null ? {} : { recordKey }), value: JSON.parse(JSON.stringify(toJsonValue(value))), sha256: hash(Buffer.from(canonical(value), 'utf8')) });
  for (const rule of deny) add('permissions.deny', rule);
  for (const [recordKey, rules] of Object.entries(keyedDeny)) for (const rule of rules) add('permissions.deny', rule, recordKey);
  for (const rule of ask) add('permissions.ask', rule);
  for (const key of overlayKeys) {
    const value = valueAt(merged, key);
    if (value !== undefined) add(key, value);
  }
  for (const [k, v] of Object.entries(identityEnv)) add(`env.${k}`, v);
  if (window > 0) {
    add('autoCompactWindow', new Num(String(window)));
  }
  for (const [event, groups] of hooks ?? []) for (const g of groups) for (const h of innerHooks(g)) add(`hooks.${event}`, h);
  if (claudeGuard !== null) add('hooks.PreToolUse', claudeGuard);
  // The statusLine the pact left, while the usage hook is on.
  if (usage !== null) {
    if (merged.has('statusLine') && ownStatusLine(merged.get('statusLine'), usage.key, usage.platform)) add('statusLine', merged.get('statusLine'));
  }
  return out.filter(e => !entryDrift([e], merged).length);
}

/** Each recorded entry the live settings no longer hold as recorded, as a drift line naming the file and the key only. */
export function entryDrift(entries, live) {
  const out = [];
  const permissions = isMap(live.get('permissions')) ? live.get('permissions') : new Map();
  const env = isMap(live.get('env')) ? live.get('env') : new Map();
  const hooks = isMap(live.get('hooks')) ? live.get('hooks') : new Map();
  for (const e of entries) {
    const val = toMaps(e.value);
    const want = canonical(val);
    const [top, name = ''] = e.key.split('.');
    let held;
    if (top === 'permissions') held = listOf(permissions.get(name)).some(r => canonical(r) === want);
    else if (top === 'env') held = env.has(name) && canonical(env.get(name)) === want;
    else if (e.key === 'hooks.PreToolUse') held = isMap(val) && listOf(hooks.get(name)).some(g => isMap(g) && canonical(g.get('matcher') ?? null) === canonical(val.get('matcher')) && innerHooks(val).every(h => innerHooks(g).some(x => canonical(x) === canonical(h))));
    else if (top === 'hooks') held = listOf(hooks.get(name)).some(g => innerHooks(g).some(h => canonical(h) === want));
    else held = live.has(e.key) && canonical(live.get(e.key)) === want;
    if (!held) out.push(`${e.path} ${formatPlain(e.key)} (the pact's entry changed since the install)`);
  }
  return out;
}

// ------------------------------------------------------------ the agent-identity switch (#603, PACT-287)

// Agent sessions get their GitHub App identity from the gh extension gh-app-auth, which the apply installs and
// checks (gates/install-identity.mjs). The pact uses only `exec` and the helper, configured by the install: the
// agent gitconfig names the helper, and each harness's environment names its provider's config.

/** The gh extension the switch installs: its repository, the name gh runs it by, and the release the pact pins. */
export const GH_APP_AUTH = Object.freeze({ repo: 'AmadeusITGroup/gh-app-auth', owner: 'AmadeusITGroup', name: 'gh-app-auth', command: 'app-auth', tag: 'v0.2.0' });
/**
 * The sha256 of each release asset of GH_APP_AUTH.tag, by `<os>-<arch>` (the Windows assets end in .exe), from the
 * release's per-asset digests. Whoever bumps the tag fills this from the new release's digests and an attestation
 * check of each asset, in the same change. An asset with no digest here is
 * refused, never run.
 * @type {Readonly<Record<string, string | null>>}
 */
export const GH_APP_AUTH_DIGESTS = Object.freeze({
  'darwin-amd64': 'ebbb5b88fd0f64030071205a67a18a7b83714ebb68ef4d04d1b287a935fc1d7c',
  'darwin-arm64': '15cf674ce007400cdf141bc74591f3e6271843fed4a088509c3cf0119a746b61',
  'linux-amd64': '03b1c05f581bc00208f419256cb803bad4e1581e0a03398e46b89f1670917141',
  'linux-arm64': '742414dc9f6236265edbff817731af4b50f99b95e7bda29b1d6da911eac641c3',
  'windows-amd64': '194c38d53d9e2fbcf0bf6e8d2d7e192efe7a82220cc77e827f2d132e7f3c770a',
  'windows-arm64': 'bc6ff1ce0136516f8ada6c97087455c3cb981157e373b20504369e3d40e2e912',
});
/** The release asset for a Node platform and arch, as GH_APP_AUTH_DIGESTS names it, or null for one the pact doesn't pin. */
export function ghAppAuthAsset(platform, arch) {
  const os = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[platform];
  const cpu = { x64: 'amd64', arm64: 'arm64' }[arch];
  return os && cpu ? `${os}-${cpu}` : null;
}
/** gh-app-auth's own data folder under the home folder, the same on every OS; its default config sits in it. */
export const GH_APP_AUTH_DATA_REL = '.config/gh/extensions/gh-app-auth';
/** The files the install expects in that folder: the default config, Antigravity's. Anything else there is refused. */
export const GH_APP_AUTH_DATA_KNOWN = Object.freeze(['config.yml']);
/** The repository the installation read runs against when the pact clone's origin is not under the pinned owner. */
export const IDENTITY_CHECK_REPO = 'the-pact';
/**
 * The repository the installation read runs against: the name of the pact clone's own origin, a github.com
 * address, when its owner is `owner` as GitHub compares logins, else IDENTITY_CHECK_REPO.
 * @param {string | null} origin @param {string} owner
 */
export function identityCheckRepo(origin, owner) {
  const m = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec((origin ?? '').trim());
  return m && m[1].toLowerCase() === owner.toLowerCase() && m[2] !== '.' && m[2] !== '..' ? m[2] : IDENTITY_CHECK_REPO;
}

/** The gh environment's env keys (PACT-186 S2.5): the placeholder gh config folder and the four token keys, set empty. */
export const GH_ENV_KEYS = Object.freeze(['GH_CONFIG_DIR', 'GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']);
/** The env keys the switch owns in settings.json and Codex's set table: set while it is on, recorded, and removed only while still as recorded. */
export const IDENTITY_ENV_KEYS = Object.freeze(['GIT_CONFIG_GLOBAL', 'GIT_TERMINAL_PROMPT', 'GCM_INTERACTIVE', 'GIT_ASKPASS', ...GH_ENV_KEYS, 'GH_APP_AUTH_CONFIG']);
/** The keys an older install set and the switch no longer does: read from the record, and dropped on the next apply while still as recorded. */
export const IDENTITY_ENV_RETIRED = Object.freeze(['PACT_GH_PROVIDER', 'PATH']);
/**
 * A recorded settings entry for a retired identity key that the live settings no longer hold at all. The apply removes
 * such a key, so its absence is the state the apply makes, not drift; a value changed in place still is.
 */
export function retiredEntryGone(entry, live) {
  const [top, name = ''] = String(entry.key).split('.');
  if (top !== 'env' || !IDENTITY_ENV_RETIRED.includes(name)) return false;
  const env = isMap(live.get('env')) ? live.get('env') : new Map();
  return !env.has(name);
}
const IDENTITY_ENV_KNOWN = Object.freeze([...IDENTITY_ENV_KEYS, ...IDENTITY_ENV_RETIRED]);
/** Every gh-app-auth key a harness environment must not carry: any `GH_APP_*` key but the config's. Names only. */
export const strayAppKeys = (/** @type {Iterable<string>} */ keys) => [...keys].filter(k => /^GH_APP_/i.test(k) && k !== 'GH_APP_AUTH_CONFIG').sort();
const slashed = p => String(p).replaceAll('\\', '/');
const homeOf = home => slashed(home).replace(/\/$/, '');
/** The agent gitconfig for a provider's app, written by the apply, in the neutral home under the home folder. */
export const identityGitconfigPath = (home, provider = 'claude') => `${homeOf(home)}/.pact/gh-app-${provider}.gitconfig`;
/** The gh config folder GH_CONFIG_DIR names, holding the placeholder login. */
export const ghConfigDir = home => `${homeOf(home)}/.pact/gh-config`;
/** A provider's gh-app-auth config: its own file for Claude Code and Codex, gh-app-auth's default for Antigravity, which has no env setting. */
export const ghAppAuthConfigPath = (home, provider = 'claude') => (provider === 'antigravity' ? `${homeOf(home)}/${GH_APP_AUTH_DATA_REL}/config.yml` : `${homeOf(home)}/.pact/gh-app-auth/${provider}.yml`);
/** The same, relative to the home folder. */
export const ghAppAuthConfigRel = (provider = 'claude') => (provider === 'antigravity' ? `${GH_APP_AUTH_DATA_REL}/config.yml` : `.pact/gh-app-auth/${provider}.yml`);
/**
 * The value the install gives each switch-owned key for a provider, a Map in key order (PACT-287 S3.D7): the agent
 * gitconfig, no prompts, no askpass program (an empty GIT_ASKPASS also skips core.askPass and SSH_ASKPASS), the
 * placeholder gh config folder, the four token keys empty, and the provider's config.
 * @param {string} home
 * @param {string} [provider]
 */
export const identityEnvWanted = (home, provider = 'claude') => new Map([
  ['GIT_CONFIG_GLOBAL', identityGitconfigPath(home, provider)],
  ['GIT_TERMINAL_PROMPT', '0'],
  ['GCM_INTERACTIVE', 'never'],
  ['GIT_ASKPASS', ''],
  ['GH_CONFIG_DIR', ghConfigDir(home)],
  ['GH_TOKEN', ''],
  ['GITHUB_TOKEN', ''],
  ['GH_ENTERPRISE_TOKEN', ''],
  ['GITHUB_ENTERPRISE_TOKEN', ''],
  ['GH_APP_AUTH_CONFIG', ghAppAuthConfigPath(home, provider)],
]);

/**
 * The switch's env plan: `set` (key to value, only where the live value differs),
 * `drop` (keys), `record` (what the record holds next) and `conflicts` (keys the
 * owner's own env already sets). On, a key is the install's own only when the
 * record lists it with the live value; any other live value, or a live key that
 * differs from it only in letter case, is the owner's and a conflict, and the
 * install never overwrites it. A recorded key no longer wanted, a retired one
 * included, and off every recorded key, is dropped only while its live value is
 * still the recorded one.
 */
export function identityEnvPlan(live, on, recorded, wanted) {
  const env = isMap(live.get('env')) ? live.get('env') : new Map();
  const ours = k => Object.hasOwn(recorded, k) && env.get(k) === recorded[k];
  const leaving = IDENTITY_ENV_KNOWN.filter(k => (!on || !wanted.has(k)) && env.has(k) && ours(k));
  if (!on) return { set: new Map(), drop: leaving, record: {}, conflicts: [] };
  const set = new Map();
  const record = {};
  const conflicts = [];
  for (const [k, v] of wanted) {
    const twin = [...env.keys()].some(x => x !== k && x.toLowerCase() === k.toLowerCase());
    if (twin || (env.has(k) && !ours(k))) {
      conflicts.push(k);
      continue;
    }
    record[k] = v;
    if (env.get(k) !== v) set.set(k, v);
  }
  return { set, drop: leaving, record, conflicts };
}

/**
 * The providers whose agent identity the install sets up (PACT-287 S3.D2), with the switch on: each of
 * GH_ENV_PROVIDERS that is taken, Claude Code only with CLAUDE_CODE_REMOTE unset (`remote`), and Codex and
 * Antigravity only once their gh-app-auth config exists (`configured`). Claude Code's config is required: `missing`
 * names it when it isn't there. `lines` are the dry run's, one for each taken provider left out.
 * @param {{ identityOn: boolean, taken: string[], remote: string | undefined, configured: string[] }} opts
 * @returns {{ providers: string[], missing: string[], lines: { provider: string, line: string }[] }}
 */
export function identityProviders({ identityOn, taken, remote, configured }) {
  if (!identityOn) return { providers: [], missing: [], lines: [] };
  const providers = [];
  const missing = [];
  const lines = [];
  for (const p of GH_ENV_PROVIDERS.filter(p => taken.includes(p))) {
    if (p === 'claude' && remote !== undefined) lines.push({ provider: p, line: 'agent identity: not set up for claude (Claude Code cloud, CLAUDE_CODE_REMOTE is set)' });
    else if (configured.includes(p)) providers.push(p);
    else if (p === 'claude') missing.push(p);
    else lines.push({ provider: p, line: `agent identity: not set up for ${p} (no gh-app-auth config at ~/${ghAppAuthConfigRel(p)}; the setup command below makes one)` });
  }
  return { providers, missing, lines };
}

/**
 * The owner's setup command for a provider's app (PACT-287 S4), POSIX and PowerShell, with the pattern filled in
 * from the pinned owner, or `<owner>` when none is pinned yet. Antigravity's has no variable.
 * @param {string} provider @param {string | null} owner
 */
export function identitySetupLines(provider, owner) {
  const args = `gh app-auth setup --app-id <app id> --key-file <key file> --patterns github.com/${owner === null ? '<owner>' : owner.toLowerCase()}/ --name <app slug>`;
  if (provider === 'antigravity') return [`  setup for antigravity: ${args}`];
  return [
    `  setup for ${provider} (POSIX): GH_APP_AUTH_CONFIG=~/${ghAppAuthConfigRel(provider)} ${args}`,
    `  setup for ${provider} (PowerShell): $env:GH_APP_AUTH_CONFIG = "$HOME/${ghAppAuthConfigRel(provider)}"; ${args}; Remove-Item Env:GH_APP_AUTH_CONFIG`,
  ];
}

// ------------------------------------------------------------ the gh environment (PACT-186 S2.5)

/** gh's config with the placeholder login; the guard holds the same (a test keeps them equal). */
export const GH_PLACEHOLDER_HOSTS = 'github.com:\n    user: pact-no-login\n    oauth_token: pact-no-login\n    git_protocol: https\n';
/**
 * The gh environment's files: the stage path each is made at, and its home path.
 * @type {readonly (readonly [string, string])[]}
 */
export const GH_ENV_FILES = Object.freeze([Object.freeze(/** @type {const} */ (['gh-env/hosts.yml', '.pact/gh-config/hosts.yml']))]);
/** Each gh environment file's text, keyed by its home path. */
export const ghEnvTexts = () => new Map([['.pact/gh-config/hosts.yml', GH_PLACEHOLDER_HOSTS]]);
/** The folders the gh environment's files sit in, and an older install's shim folder: each goes once empty, while the environment is off or gone. */
// Old identity files the upgrade removes (PACT-287 S3.D12).
export const GH_ENV_FOLDERS = Object.freeze(['.pact/gh-config', '.pact/gh-shim']);
/** The files gh writes into its config folder on its own: none, per T0's measure. */
export const GH_CONFIG_KNOWN = Object.freeze([]);
/**
 * The runner's line, right before its pass, that asks the bootstrap to run the identity step once for each provider
 * it names, in order (PACT-287); install.mjs reads it with the same pattern.
 * @param {string[]} providers
 */
export const identityStepMark = providers => `IDENTITY: ${providers.join(',')}`;
export const IDENTITY_STEP_RE = /^IDENTITY: ((?:claude|codex|antigravity)(?:,(?:claude|codex|antigravity))*)$/;
/** The identity keys whose values hold the owner's home: the dry run names them, never prints them (#603, PACT-186, PACT-260). */
export const IDENTITY_ENV_HIDDEN = Object.freeze({ GIT_CONFIG_GLOBAL: 'the agent gitconfig', GH_CONFIG_DIR: "the pact's gh config folder", GH_APP_AUTH_CONFIG: "the provider's gh-app-auth config" });

/**
 * What an older install's identity left that this one removes or names (PACT-287 S3.D12): files gh-app.mjs wrote in
 * the neutral home, and the key folder it kept on Linux, which only the owner deletes.
 */
// Old identity files the upgrade removes (PACT-287 S3.D12).
export const IDENTITY_OLD_FILES = Object.freeze(['.pact/gh-path.json', '.pact/gh-app-calls.json']);

// ------------------------------------------------------------ each harness runs the app's forms outside its sandbox

/** Codex's rules file the identity step writes: Codex runs what it allows outside its sandbox, with no prompt. */
export const CODEX_IDENTITY_RULES_REL = '.codex/rules/pact-identity.rules';
/**
 * The text of Codex's rules file under agent-identity. Inside Codex's sandbox, gh can't reach gh-app-auth (on Windows
 * the sandbox has a data folder of its own) and git's credential helper can't either, so `gh app-auth exec --repo …`
 * and git's push, fetch and pull run outside it, as the app, under the environment the install wrote. Everything
 * else, commits included, stays under Codex's own sandbox and approval, which keep `.git` read-only. The pact's guard
 * reads each call first: an exec runs gh and nothing else, and a git call whose first word is an option, such as
 * `-c`, matches no rule here. The two `host_executable` lines, with no path in them, keep the rules to the plain names
 * `git` and `gh`, so nothing here goes stale when either program moves. They hold for every rule on those names, the
 * owner's included; a rule whose pattern gives a full path still matches that path.
 */
export function codexIdentityRulesText() {
  const quoted = (/** @type {readonly string[]} */ words) => words.map(w => `"${w}"`).join(', ');
  return [
    '# Written by the pact\'s install while agent-identity is on, and removed when it goes off. Edits here are lost.',
    '# Codex runs a command these rules allow outside its sandbox, with no prompt: the app\'s gh form, and git\'s',
    '# push, fetch and pull. Commits and the rest stay under Codex\'s sandbox. The pact\'s guard reads each call first.',
    '# Rules on git and gh, yours included, match the plain names only; a rule of yours can give a full path instead.',
    'host_executable(name = "git", paths = [])',
    'host_executable(name = "gh", paths = [])',
    'prefix_rule(',
    `    pattern = [${quoted(CODEX_GH_PREFIX)}],`,
    '    decision = "allow",',
    '    justification = "The app\'s gh form needs gh-app-auth, which Codex\'s sandbox can\'t reach.",',
    `    match = ["${CODEX_GH_MATCH}"],`,
    '    not_match = ["gh api user", "gh app-auth list"],',
    ')',
    'prefix_rule(',
    `    pattern = ["git", [${quoted(GIT_NETWORK)}]],`,
    '    decision = "allow",',
    '    justification = "git\'s credential helper is gh-app-auth, which Codex\'s sandbox can\'t reach; the agent gitconfig makes these the app\'s.",',
    '    match = ["git push origin main", "git fetch origin", "git pull"],',
    '    not_match = ["git commit -m x", "git -c credential.helper=x push", "git config user.name x"],',
    ')',
    '',
  ].join('\n');
}

/** Codex's rules file for the cleaner (PACT-350), written while the cleaner is on and Codex is in, and removed otherwise. */
export const CODEX_CLEANER_RULES_REL = '.codex/rules/pact-cleaner.rules';
/**
 * The text of that file. The cleaner makes its run folders and writes its show list in the home folder, which Codex's
 * sandbox keeps read-only, so `show` runs outside it. `remove` isn't allowed, so Codex still asks. `path` is the
 * cleaner's literal path, as Codex's rules line gives it: Codex's shell parser reads no word holding ~ or $, so a rule
 * with either never matches. Codex also takes a path to any file named `node` as node, so the `host_executable` line
 * leaves only `node`, the absolute path of the Node that ran the install: a program a session plants under that name
 * doesn't match. The line holds for every rule on `node`, the owner's included.
 * @param {string} path
 * @param {string} node
 */
export function codexCleanerRulesText(path, node) {
  return [
    '# Written by the pact\'s install while the cleaner is on, and removed when it goes off. Edits here are lost.',
    '# Codex runs the cleaner\'s show outside its sandbox, with no prompt: it writes its list to the home folder.',
    '# Its remove stays under Codex\'s sandbox and approval.',
    '# A node given by its path counts as node only at the path below; the next install refreshes it.',
    `host_executable(name = "node", paths = ${JSON.stringify(/^node(?:\.exe)?$/i.test(node.split(/[\\/]/).at(-1) ?? '') ? [node] : [])})`,
    'prefix_rule(',
    `    pattern = ${JSON.stringify(['node', path, 'show'])},`,
    '    decision = "allow",',
    '    justification = "The cleaner writes its show list to the home folder, which Codex\'s sandbox keeps read-only.",',
    `    match = [${JSON.stringify(['node', path, 'show', '--worktree', 'a'])}],`,
    `    not_match = [${JSON.stringify(['node', path, 'remove', '--yes', 'x'])}],`,
    ')',
    '',
  ].join('\n');
}

/** Antigravity's own config file, where its permission grants live. */
export const ANTIGRAVITY_CONFIG_REL = '.gemini/config/config.json';
/** The record key for Antigravity's managed POSIX `read_file(...)` entries (PACT-351 S2). */
export const ANTIGRAVITY_READ_KEY = 'sandbox.read_file';
/** Whether a record entry is one of Antigravity's managed POSIX `read_file(...)` entries. @param {{ path: string, key: string }} e */
export const isAntigravityReadEntry = e => e.path === ANTIGRAVITY_CONFIG_REL && e.key === ANTIGRAVITY_READ_KEY;
/** The Windows AppContainer SID granted read-only/traverse ACLs for Antigravity's terminal sandbox (PACT-351 S2). */
export const APP_CONTAINER_SID = '*S-1-15-2-1';
const GRANT_PREFIX = 'command(regex:^';
const GRANT_OLD_PREFIX = 'command(unsandboxed(regex:^';
// PowerShell reads U+2018-U+201B and U+201C-U+201F as quotes too, while POSIX shells do not;
// literal UTF-8 characters keep the rule valid in Go's RE2 (which rejects \uXXXX).
const GRANT_NO_PAREN = '[^;&|`$()<>\\r\\n]';
const GRANT_DQUOTE_CHARS = '"\u201C-\u201F';
const GRANT_SQUOTE_CHARS = '\'\u2018-\u201B';
const GRANT_SAFE_UNQUOTED = `[^;&|\`$()<>\\r\\n${GRANT_DQUOTE_CHARS}${GRANT_SQUOTE_CHARS}\\\\]`;
const GRANT_SAFE_DQUOTED = `[^;&|\`$<>\\r\\n${GRANT_DQUOTE_CHARS}\\\\]`;
const GRANT_SAFE_SQUOTED = `[^;&|\`$<>\\r\\n${GRANT_SQUOTE_CHARS}\\\\]`;
// Plain alternation (no lookahead, for RE2): either the flat no-paren class (so nothing previously
// accepted starts prompting) or a body where parentheses appear only inside matching ASCII quotes
// (allowing the other quote kind inside, never escaped or curly quotes of the enclosing kind).
const GRANT_ARG_BODY = `(?:${GRANT_SAFE_UNQUOTED}|\\\\(?:\\\\|${GRANT_SAFE_UNQUOTED})|"(?:${GRANT_SAFE_DQUOTED}|\\\\(?:\\\\|${GRANT_SAFE_DQUOTED}))*"|'(?:${GRANT_SAFE_SQUOTED}|\\\\(?:\\\\|${GRANT_SAFE_SQUOTED}))*')+`;
const GRANT_TAIL_BODY = `(?:${GRANT_NO_PAREN}+|${GRANT_ARG_BODY})`;
const GRANT_TAIL = `${GRANT_TAIL_BODY}$)`;
const GRANT_OLD_TAIL = `${GRANT_TAIL_BODY}$))`;
const GRANT_GIT_TAIL = `(?:${GIT_NETWORK.join('|')})(?: ${GRANT_TAIL_BODY})?$)`;
const GRANT_OLD_GIT_TAIL = `(?:${GIT_NETWORK.join('|')})(?: ${GRANT_TAIL_BODY})?$))`;
// How an install knows the grants it wrote, older ones too. Written by hand on purpose: they stay as they are when a form
// in github-commands.mjs changes, so the grants an older install wrote are still replaced (PACT-378).
const GRANT_GH_RE = /^(?:command\()?(?:unsandboxed\()?regex:\^?gh app-auth exec --repo github\\\.com\//;
const GRANT_GIT_RE = /^(?:command\()?(?:unsandboxed\()?regex:\^?git -c "include\\\.path=/;
const GRANT_POSTER_RE = /^(?:command\()?(?:unsandboxed\()?regex:\^?node [^\r\n]*(?:\/|\\\\)\\?\.pact(?:\/|\\\\)tools(?:\/|\\\\)poster\\?\.mjs(?:["']\))?\s/;
/**
 * Antigravity's grants for its two identity forms (PACT-287 S3.D8, PACT-370): `command(regex:^...$)` for
 * `~/.gemini/antigravity-cli/settings.json` (`agy acp`), or `{ legacy: true }` for `command(unsandboxed(regex:^...$))`
 * in `~/.gemini/config/config.json` (while whether `config.json` honors `command(regex:^...$)` is unproved).
 * @param {string | null} gitconfigLiteral @param {{ legacy?: boolean }} [opts]
 */
export function antigravityIdentityGrants(gitconfigLiteral, { legacy = false } = {}) {
  const pre = legacy ? GRANT_OLD_PREFIX : GRANT_PREFIX;
  const tail = legacy ? GRANT_OLD_TAIL : GRANT_TAIL;
  const gitTail = legacy ? GRANT_OLD_GIT_TAIL : GRANT_GIT_TAIL;
  return [
    `${pre}${GH_GRANT_START}${tail}`,
    ...(gitconfigLiteral ? [`${pre}${gitGrantStart(gitconfigLiteral)}${gitTail}`] : []),
  ];
}
/**
 * Antigravity's anchored grant for `poster.mjs` (PACT-370), its path in quotes, or bare where the rules teach it bare
 * (PACT-390). Without a literal path, none.
 * @param {string | null} posterLiteral @param {{ legacy?: boolean }} [opts]
 */
export function antigravityPosterGrant(posterLiteral, { legacy = false } = {}) {
  const pre = legacy ? GRANT_OLD_PREFIX : GRANT_PREFIX;
  const tail = legacy ? GRANT_OLD_TAIL : GRANT_TAIL;
  return posterLiteral ? [`${pre}${posterGrantStart(posterLiteral)}${tail}`] : [];
}
/**
 * Whether a grant is the pact's to replace under agent-identity: one of its identity grants (current `command(regex:...)`
 * or prior `unsandboxed(regex:...)` form), or one naming the retired gh-app.mjs.
 * @param {unknown} g
 */
export const isIdentityGrant = g => typeof g === 'string' && (GRANT_GH_RE.test(g) || GRANT_GIT_RE.test(g) || /\.pact\/tools\/gh-app\\?\.mjs/.test(g));
/**
 * Whether a grant is a pact-managed regex grant for `poster.mjs` (canonical or prior/hand-copied variant).
 * Plain non-regex user rules are left alone.
 * @param {unknown} g
 */
export const isPosterGrant = g => typeof g === 'string' && GRANT_POSTER_RE.test(g);

/** Normalizes slashes and drops trailing separators (preserving root `/` and drive root `C:/`). @param {string} p @param {string} platform */
function normDir(p, platform) {
  let s = String(p).replaceAll('\\', '/');
  if (platform === 'win32') {
    if (/^[A-Za-z]:$/.test(s)) return `${s}/`;
    if (/^[A-Za-z]:\/+$/.test(s)) return `${s.slice(0, 2)}/`;
    return s.replace(/\/+$/, '');
  }
  return s === '/' ? '/' : s.replace(/\/+$/, '') || '/';
}

/** Whether `dir` is a path safe to grant read/RX access on for node (PACT-351 S2). @param {string} dir @param {string} home @param {string} platform */
export function isUnsafeNodeDir(dir, home, platform) {
  const win = platform === 'win32';
  const fold = (/** @type {string} */ s) => (win ? s.toLowerCase() : s);
  const d = fold(normDir(dir, platform));
  const h = fold(normDir(home, platform));
  if (!d || d === '/' || (win && /^[a-z]:\/?$/.test(d))) return true;
  if (d === h) return true;
  const prefix = d.endsWith('/') ? d : `${d}/`;
  for (const rel of ['.pact', '.ssh', '.config']) {
    const target = `${h}/${rel}`;
    if (target === d || target.startsWith(prefix)) return true;
  }
  for (const bin of ['.local/bin', 'bin']) {
    if (d === `${h}/${bin}`) return true;
  }
  return false;
}

/** Whether a POSIX node directory is already mounted read-only by Antigravity's sandbox defaults. @param {string} dir */
export const isSystemNodeDir = dir => /^\/(?:usr|bin|opt\/homebrew)(?:\/|$)/.test(normDir(dir, 'linux'));

/** Redacts a leading home path prefix to `~` and cleans control characters for output (PACT-351 S2). @param {string} target @param {string} home */
export function redactHomePath(target, home) {
  const t = String(target).replaceAll('\\', '/');
  const h = String(home).replaceAll('\\', '/').replace(/\/+$/, '');
  if (h && t.toLowerCase() === h.toLowerCase()) return '~';
  if (h && t.toLowerCase().startsWith(`${h.toLowerCase()}/`)) return `~${t.slice(h.length)}`;
  return formatPlain(t);
}

/** Parent folder of a path string without importing `node:path`. @param {string} p */
function parentPath(p) {
  const win = /^[A-Za-z]:[\\/]/.test(p);
  const s = normDir(p, win ? 'win32' : 'linux');
  const i = s.lastIndexOf('/');
  if (i <= 0) return win && /^[A-Za-z]:/.test(s) ? `${s.slice(0, 2)}\\` : '/';
  const out = s.slice(0, i);
  if (win && /^[A-Za-z]:$/.test(out)) return `${out}\\`;
  return win ? out.replaceAll('/', '\\') : out;
}

/** Intermediate directories strictly between `home` and `dir` (only when `dir` is strictly inside `home`). @param {string} home @param {string} dir */
function intermediateWinDirs(home, dir) {
  const h = normDir(home, 'win32');
  const d = normDir(dir, 'win32');
  if (!d.toLowerCase().startsWith(`${h.toLowerCase()}/`)) return [];
  const parts = d.slice(h.length + 1).split('/').filter(Boolean);
  const out = [];
  let cur = h;
  for (let i = 0; i < parts.length - 1; i++) {
    cur = `${cur}/${parts[i]}`;
    out.push(cur.replaceAll('/', '\\'));
  }
  return out;
}

/**
 * Planned Windows AppContainer ACL targets for Antigravity auto mode (PACT-351 S2):
 * RX-only on `.pact/tools`, `.pact/deps`, `dirname(nodeReal)` (or `nodeReal` alone when unsafe),
 * non-inheritable `(RX)` on `.pact/deps-load.mjs`, and traverse-only `(X)` on `.pact` and
 * intermediate directories between `<H>` and `nodeReal`'s folder.
 * @param {{ home: string, nodeReal: string }} opts
 * @returns {{ targets: { path: string, grant: string, required: 'RX' | 'X', kind: 'traverse' | 'dir' | 'file' | 'node-dir' | 'node-file' }[], warnings: string[] }}
 */
export function antigravityWindowsAclTargets({ home, nodeReal }) {
  const h = normDir(home, 'win32').replaceAll('/', '\\');
  const byKey = new Map();
  const warnings = [];
  const add = (/** @type {string} */ path, /** @type {string} */ grant, /** @type {'RX' | 'X'} */ required, /** @type {'traverse' | 'dir' | 'file' | 'node-dir' | 'node-file'} */ kind) => {
    const key = path.toLowerCase();
    const prev = byKey.get(key);
    if (prev && (prev.required === 'RX' || required === 'X')) return;
    byKey.set(key, { path, grant, required, kind });
  };
  add(`${h}\\.pact`, '(X)', 'X', 'traverse');
  add(`${h}\\.pact\\tools`, '(OI)(CI)(RX)', 'RX', 'dir');
  add(`${h}\\.pact\\deps`, '(OI)(CI)(RX)', 'RX', 'dir');
  add(`${h}\\.pact\\deps-load.mjs`, '(RX)', 'RX', 'file');
  const nodeDir = parentPath(nodeReal);
  const unsafe = isUnsafeNodeDir(nodeDir, home, 'win32');
  for (const mid of intermediateWinDirs(home, nodeDir)) add(mid, '(X)', 'X', 'traverse');
  if (unsafe) {
    add(nodeReal, '(RX)', 'RX', 'node-file');
    warnings.push(`node sits in ${redactHomePath(nodeDir, home)}, which is too broad for an AppContainer folder ACL; granting (RX) on ${redactHomePath(nodeReal, home)} alone.`);
  } else {
    add(nodeDir, '(OI)(CI)(RX)', 'RX', 'node-dir');
  }
  return { targets: [...byKey.values()], warnings };
}

/**
 * Locale-independent check whether `icacls.exe <path>` output grants ALL APPLICATION PACKAGES
 * (`*S-1-15-2-1`) the required right (`RX` or `X`), including inherited `(I)` ACEs.
 * @param {string} output @param {'RX' | 'X'} [required]
 */
export function icaclsHasAppContainer(output, required = 'RX') {
  const skip = new Set(['I', 'OI', 'CI', 'NP', 'ID', 'S']);
  for (const line of String(output).split(/\r?\n/)) {
    const m = /(?:^|\s)(?:APPLICATION PACKAGE AUTHORITY\\)?(?:\*?S-1-15-2-1|ALL APPLICATION PACKAGES):([^\s]+)/i.exec(line);
    if (!m) continue;
    const tokens = new Set();
    let ignore = false;
    for (const g of m[1].matchAll(/\(([^)]+)\)/g)) {
      for (const tok of g[1].toUpperCase().split(',')) {
        const t = tok.trim();
        if (t === 'IO' || t === 'DENY' || t === 'N') ignore = true;
        else if (t && !skip.has(t)) tokens.add(t);
      }
    }
    if (ignore) continue;
    if (tokens.has('F') || tokens.has('M') || tokens.has('RX')) return true;
    if (required === 'X' && (tokens.has('X') || tokens.has('GE'))) return true;
    if (required === 'RX' && (tokens.has('R') || tokens.has('GR')) && (tokens.has('X') || tokens.has('GE'))) return true;
  }
  return false;
}

/**
 * Linux/macOS sandbox read-only `read_file(...)` grant plan for Antigravity auto mode (PACT-351 S2).
 * Returns the desired entries, any safety-guard warning (with `NEXT:`), and a predicate matching
 * only S2's managed entries (fixed pact paths, current wanted, and any `recorded` earlier entries)
 * so identity grants and owner-written grants are never clobbered.
 * @param {{ home: string, nodeDir: string | null, platform: string, recorded?: readonly string[] }} opts
 * @returns {{ wanted: string[], warnings: string[], isOurs: (g: unknown) => boolean }}
 */
export function antigravitySandboxReadPlan({ home, nodeDir, platform, recorded = [] }) {
  const h = normDir(home, platform).replace(/\/+$/, '');
  const pactWanted = [
    `read_file(${h}/.pact/tools/)`,
    `read_file(${h}/.pact/deps/)`,
    `read_file(${h}/.pact/deps-load.mjs)`,
  ];
  const wanted = [...pactWanted];
  const warnings = [];
  if (nodeDir) {
    const nd = normDir(nodeDir, platform);
    if (!isSystemNodeDir(nd)) {
      if (isUnsafeNodeDir(nd, home, platform)) {
        warnings.push(`node sits in ${redactHomePath(nd, home)}, which is too broad for a sandbox read_file grant; skipping it so personal files stay protected. NEXT: install node under a version manager folder (such as ~/.mise or ~/.nvm) so Antigravity can mount it read-only.`);
      } else {
        wanted.push(`read_file(${nd.endsWith('/') ? nd : `${nd}/`})`);
      }
    }
  }
  const managed = new Set([...pactWanted, ...wanted, ...recorded]);
  const isOurs = (/** @type {unknown} */ g) => typeof g === 'string' && managed.has(g);
  return { wanted, warnings, isOurs };
}

/**
 * Whether an absent Windows AppContainer ACL target will be created by this run's plan (PACT-351 S2).
 * Matches any planned file path at or strictly under `target` (case-insensitive, normalized slashes),
 * including `<home>/.pact/deps` when `depsWill` is true (packages install).
 * @param {string} target @param {string} home @param {Iterable<string>} plannedRels @param {boolean} [depsWill]
 */
export function aclTargetPlanned(target, home, plannedRels, depsWill = false) {
  const t = normDir(target, 'win32').toLowerCase();
  const h = normDir(home, 'win32').toLowerCase();
  const depsPath = `${h}/.pact/deps`;
  if (depsWill && (depsPath === t || depsPath.startsWith(`${t}/`))) return true;
  for (const rel of plannedRels) {
    const p = normDir(`${h}/${rel}`, 'win32').toLowerCase();
    if (p === t || p.startsWith(`${t}/`)) return true;
  }
  return false;
}

/**
 * Applies pending Windows AppContainer ACL grants via callbacks, throwing `Refusal('antigravity-acl', ...)`
 * with the target path redacted to `~` if any grant fails (PACT-351 S2), or `'antigravity-acl-time'` if it ran out of time.
 * @param {readonly { path: string, grant: string }[]} pending
 * @param {{ present: (p: string) => boolean, grant: (p: string, g: string) => { ok: boolean, status: number | null, timedOut?: boolean }, home: string, say: (line: string) => void }} ops
 */
export function applyAntigravityWindowsAcls(pending, { present, grant, home, say }) {
  for (const t of pending) {
    if (!present(t.path)) continue;
    const res = grant(t.path, t.grant);
    if (res.timedOut) refuse('antigravity-acl-time', `icacls ran out of time granting ${t.grant} for ${APP_CONTAINER_SID} on ${redactHomePath(t.path, home)}.`);
    if (!res.ok) refuse('antigravity-acl', `icacls could not grant ${t.grant} for ${APP_CONTAINER_SID} on ${redactHomePath(t.path, home)} (exit ${res.status ?? 'none'}).`);
    say(`granted ${t.grant} for ${APP_CONTAINER_SID} on ${redactHomePath(t.path, home)}`);
  }
}

/**
 * Replaces grants matched by `isOurs` with `wanted` while keeping every other grant in order.
 * If the entries matching `isOurs` already match `wanted` exactly in order (e.g. canonical hand-copied rules),
 * returns `{ changed: false, removed: [], next: allow }` so nothing moves unnecessarily.
 * @param {unknown[]} allow @param {string[]} wanted @param {(g: unknown) => boolean} isOurs
 */
function replaceAllowGrants(allow, wanted, isOurs) {
  const existing = allow.filter(isOurs);
  if (existing.length === wanted.length && existing.every((g, i) => g === wanted[i])) {
    return { changed: false, removed: [], next: allow };
  }
  const next = [...allow.filter(g => !isOurs(g)), ...wanted];
  const removed = existing.filter((/** @type {unknown} */ g) => typeof g !== 'string' || !wanted.includes(g));
  return { changed: next.length !== allow.length || next.some((g, i) => g !== allow[i]), removed, next };
}

/**
 * Antigravity's config text with `wanted` replacing only the grants matched by `isOurs` (defaulting to
 * `isIdentityGrant`) in `userSettings.globalPermissionGrants.allow`. Every other grant and key stays in order.
 * Strips a leading UTF-8 BOM on read. Written as Antigravity writes it, two-space indent with `&`, `<` and `>` escaped.
 * `{ changed: false }` when nothing moves; null when the text isn't a JSON object, or a key on the way is something else.
 * @param {string} text @param {string[]} wanted @param {(g: unknown) => boolean} [isOurs]
 */
export function antigravityGrantsNext(text, wanted, isOurs = isIdentityGrant) {
  const clean = text.startsWith('\uFEFF') ? text.slice(1) : text;
  let doc;
  try {
    doc = JSON.parse(clean);
  } catch {
    return null;
  }
  const obj = (/** @type {unknown} */ v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!obj(doc)) return null;
  if (doc.userSettings !== undefined && !obj(doc.userSettings)) return null;
  const us = doc.userSettings ?? {};
  if (us.globalPermissionGrants !== undefined && !obj(us.globalPermissionGrants)) return null;
  const grants = us.globalPermissionGrants ?? {};
  if (grants.allow !== undefined && !Array.isArray(grants.allow)) return null;
  const allow = grants.allow ?? [];
  const { changed, removed, next } = replaceAllowGrants(allow, wanted, isOurs);
  if (!changed) return { changed: false, removed: /** @type {unknown[]} */ ([]) };
  doc.userSettings = { ...us, globalPermissionGrants: { ...grants, allow: next } };
  const body = JSON.stringify(doc, null, 2).replace(/[&<>]/g, c => `\\u00${c.charCodeAt(0).toString(16)}`);
  return { changed: true, removed, text: clean.endsWith('\n') ? `${body}\n` : body };
}

/**
 * Antigravity CLI/ACP `settings.json` text with `wanted` replacing only the entries matched by `isOurs`
 * in `permissions.allow` (PACT-370). Strips a leading UTF-8 BOM on read, preserves all other keys and entries
 * (`deny`, `ask`, unknown fields), deletes empty `allow` (and empty `permissions` if no other keys remain),
 * and never deletes the file. Returns `{ changed: false }` when nothing moves, or `null` when invalid JSON.
 * @param {string} text @param {string[]} wanted @param {(g: unknown) => boolean} isOurs
 */
export function antigravitySettingsAllowNext(text, wanted, isOurs) {
  const clean = text.startsWith('\uFEFF') ? text.slice(1) : text;
  let doc;
  try {
    doc = JSON.parse(clean);
  } catch {
    return null;
  }
  const obj = (/** @type {unknown} */ v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!obj(doc)) return null;
  if (doc.permissions !== undefined && !obj(doc.permissions)) return null;
  const perms = doc.permissions ?? {};
  if (perms.allow !== undefined && !Array.isArray(perms.allow)) return null;
  const allow = perms.allow ?? [];
  const { changed, removed, next } = replaceAllowGrants(allow, wanted, isOurs);
  if (!changed) return { changed: false, removed: /** @type {unknown[]} */ ([]) };
  if (next.length === 0) {
    const rest = { ...perms };
    delete rest.allow;
    if (Object.keys(rest).length === 0) delete doc.permissions;
    else doc.permissions = rest;
  } else {
    doc.permissions = { ...perms, allow: next };
  }
  const body = JSON.stringify(doc, null, 2);
  return { changed: true, removed, text: clean.endsWith('\n') ? `${body}\n` : body };
}
export const IDENTITY_OLD_KEY_FOLDER = '.local/share/the-pact-gh-app';
/** Whether a gitconfig's text names the old helper, gh-app.mjs. */
export const oldHelperIn = (/** @type {string} */ text) => /^\s*helper\s*=.*gh-app\.mjs/im.test(text);
/** The owner's steps to remove the old gh-app keys from every store, headed by when to take them. */
export const IDENTITY_OLD_KEY_STEPS = Object.freeze([
  'NOTE: the old gh-app keys stay in your key stores; remove them only after an agent push and a PR have worked as the app in every harness, and on your own sign-off (docs/agent-identity.md):',
  '  Windows: Credential Manager, Windows Credentials, Generic Credentials: each item named the-pact/gh-app/<provider>/...',
  '  macOS: security delete-generic-password -a the-pact -s the-pact/gh-app/<provider>/key, and the same for each the-pact/gh-app/... item Keychain Access lists',
  '  Linux with a Secret Service: secret-tool clear pact-store the-pact',
  `  the key folder, where it exists: delete ~/${IDENTITY_OLD_KEY_FOLDER}/`,
  "  then delete each app's old private key on its GitHub page.",
]);
/** The owner's steps once the switch is off: the install leaves gh-app-auth, its configs and its keyring items. */
export const IDENTITY_OFF_STEPS = Object.freeze([
  'NOTE: agent-identity is off; gh-app-auth, its configs and its keyring items stay. To remove them yourself:',
  '  for each config: GH_APP_AUTH_CONFIG=<config> gh app-auth remove --app-id <app id> (Antigravity: the same without the variable)',
  '  then: gh extension remove app-auth',
]);

const PIN_PROVIDERS = Object.freeze(['claude', 'codex', 'antigravity']);
const PIN_LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const PIN_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38})$/;

/**
 * The pin record's text read whole (`~/.pact/github.json`): `{ owner: { login, id }, apps }`, or null when it is not
 * the pin's exact shape. Nothing is looked up.
 * @returns {{ owner: { login: string, id: number }, apps: Record<string, { app_id: number, slug: string, bot_login: string, bot_id: number }> } | null}
 */
export function identityPin(text) {
  let pin;
  try {
    pin = JSON.parse(text);
  } catch {
    return null;
  }
  const keys = (o, want) => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length === want.length && want.every(k => Object.hasOwn(o, k));
  const isId = n => Number.isSafeInteger(n) && n > 0;
  if (!keys(pin, ['owner', 'apps']) || !keys(pin.owner, ['login', 'id']) || typeof pin.owner.login !== 'string' || !PIN_LOGIN_RE.test(pin.owner.login) || !isId(pin.owner.id)) return null;
  if (pin.apps === null || typeof pin.apps !== 'object' || Array.isArray(pin.apps)) return null;
  for (const [p, v] of Object.entries(pin.apps)) {
    if (!PIN_PROVIDERS.includes(p) || !keys(v, ['app_id', 'slug', 'bot_login', 'bot_id']) || !isId(v.app_id) || !isId(v.bot_id) || typeof v.slug !== 'string' || !PIN_SLUG_RE.test(v.slug) || v.bot_login !== `${v.slug}[bot]`) return null;
  }
  return { owner: { login: pin.owner.login, id: pin.owner.id }, apps: Object.fromEntries(Object.entries(pin.apps).map(([p, a]) => [p, { app_id: a.app_id, slug: a.slug, bot_login: a.bot_login, bot_id: a.bot_id }])) };
}

/**
 * github.json's next text with one provider's app pinned (PACT-287 S3.D6), the other providers kept, or a refusal
 * ({ rule, why }) when the file already pins another owner.
 * @param {string | null} text @param {{ login: string, id: number }} owner @param {string} provider
 * @param {{ app_id: number, slug: string, bot_login: string, bot_id: number }} app
 */
export function identityPinNext(text, owner, provider, app) {
  const was = text === null ? null : identityPin(text);
  if (was && was.owner.id !== owner.id) return { refusal: { rule: 'identity-pin-owner', why: '.pact/github.json pins another owner than the account that owns this app.' } };
  const apps = { ...(was ? was.apps : {}), [provider]: app };
  const sorted = Object.fromEntries(PIN_PROVIDERS.filter(p => Object.hasOwn(apps, p)).map(p => [p, apps[p]]));
  return { text: `${JSON.stringify({ owner, apps: sorted }, null, 2)}\n` };
}

/** One gitconfig value: raw when plain, else quoted with " and \ escaped. */
function iniValue(v, force = false) {
  if (/[\r\n\0]/.test(v)) refuse('identity-gitconfig', 'the agent gitconfig would hold a line break.');
  return force || /["\\#;]|^\s|\s$/.test(v) ? `"${v.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"` : v;
}

/** The agent gitconfig's last pact line: the owner's own lines below it are kept. */
/**
 * The agent gitconfig the apply writes before the env keys that name it, where none exists yet: the empty helper
 * reset alone, so git under the keys asks no credential helper at all until the identity step writes the whole file.
 * A GIT_CONFIG_GLOBAL naming a missing file would leave the system's helpers to answer as the owner.
 */
export const IDENTITY_GITCONFIG_PLACEHOLDER = '[credential]\n\thelper =\n';
export const IDENTITY_OWNER_MARKER = '# pact: the lines below are yours; setup and refresh keep them';
/** Whether `p` is a helper path the agent gitconfig may name: absolute, with no quote or control character. */
export const helperPathOk = p => typeof p === 'string' && /^(?:[A-Za-z]:[\\/]|\/)/.test(p) && !/["\p{Cc}]/u.test(p);
/** The helper line's value: gh-app-auth's binary by absolute path, run as its credential helper. */
export const identityHelper = binary => `!"${slashed(binary)}" git-credential`;

/**
 * The agent gitconfig's pact part (PACT-287 S3.D3): the owner's own config included, then the bot as user, author
 * and committer with signing off, then an empty helper that clears every helper set before it, so git never falls
 * back to the owner, and gh-app-auth's helper for https://github.com only. `userHome` is the home folder; `xdg` is
 * whether the XDG config exists; `binary` is gh-app-auth's absolute path.
 * @param {{ userHome: string, binary: string, app: { bot_login: string, bot_id: number }, xdg: boolean }} opts
 */
export function identityGitconfigText({ userHome, binary, app, xdg }) {
  const h = homeOf(userHome);
  if (!helperPathOk(binary)) refuse('identity-gitconfig', "gh-app-auth's path is not one the agent gitconfig can name (an absolute path with no quote or control character).");
  const bot = [`\tname = ${iniValue(app.bot_login)}`, `\temail = ${iniValue(`${app.bot_id}+${app.bot_login}@users.noreply.github.com`)}`];
  return [
    '[include]',
    `\tpath = ${iniValue(`${h}/.gitconfig`)}`,
    ...(xdg ? [`\tpath = ${iniValue(`${h}/.config/git/config`)}`] : []),
    '[user]',
    ...bot,
    '[author]',
    ...bot,
    '[committer]',
    ...bot,
    '[commit]',
    '\tgpgsign = false',
    '[credential]',
    '\thelper =',
    '[credential "https://github.com"]',
    `\thelper = ${iniValue(identityHelper(binary), true)}`,
    '\tuseHttpPath = true',
    IDENTITY_OWNER_MARKER,
    '',
  ].join('\n');
}

/** The agent gitconfig, each CRLF read as LF as git reads it, split at its marker: the pact's part, through the marker line, and the owner's lines after it ('' with no marker). */
export function identityGitconfigSplit(text) {
  const whole = text.replaceAll('\r\n', '\n');
  const end = `\n${IDENTITY_OWNER_MARKER}\n`;
  const at = whole.indexOf(end);
  return at < 0 ? { pact: whole, owner: '', marked: false } : { pact: whole.slice(0, at + end.length), owner: whole.slice(at + end.length), marked: true };
}

/**
 * The sections in the owner's lines below the marker that the install refuses (PACT-287 S3.D3), by section name
 * only, never a subsection or a value: a key before any section (it would join the pact's last section), and any
 * credential, url, http, include or includeIf section, except a credential section for https and one host other
 * than github.com; and, by key, core.askPass and core.sshCommand however spelled. Empty when none.
 */
export function identityOwnerLinesRefused(owner) {
  const found = new Set();
  const lines = owner.split(/\r?\n/);
  const firstKey = lines.find(l => !/^\s*(?:[#;].*)?$/.test(l));
  if (firstKey !== undefined && !/^\s*\[/.test(firstKey)) found.add('a key before any section');
  let section = null;
  for (const l of lines) {
    let rest = l;
    for (const m of l.matchAll(/\[\s*([^\]\s"]+)\s*(?:"((?:[^"\\]|\\.)*)")?\s*\]/g)) {
      const name = m[1].toLowerCase();
      section = m[2] === undefined ? name : `${name} "`;
      rest = l.slice((m.index ?? 0) + m[0].length);
      if (!/^(?:credential|url|http|include|includeif)(?:\.|$)/.test(name)) continue;
      if (name === 'credential' && m[2] !== undefined && otherHttpsHost(m[2])) continue;
      found.add(name.split('.')[0] === 'includeif' ? 'includeIf' : name.split('.')[0]);
    }
    const key = /^\s*([A-Za-z][A-Za-z0-9-]*)\s*(?:=|$|[#;])/.exec(rest)?.[1]?.toLowerCase();
    if (key === undefined) continue;
    const dotted = section === 'core' ? key : section?.startsWith('core.') ? `${section.slice(5)}.${key}` : null;
    if (dotted === 'askpass') found.add('core.askPass');
    if (dotted === 'sshcommand') found.add('core.sshCommand');
  }
  return [...found].sort();
}
/** The record of what the identity step wrote, which the guard checks before each call (PACT-287 S3.D11). */
export const IDENTITY_RECORD_REL = '.pact/identity.json';
/** Whether a value is the record's `programs` entry: gh's and gh-app-auth's absolute paths, which the poster runs. */
export const identityProgramsOk = (/** @type {unknown} */ v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 2 &&
  ['gh', 'gh-app-auth'].every(k => typeof (/** @type {Record<string, unknown>} */ (v))[k] === 'string' && /^(?:[A-Za-z]:[\\/]|\/)[^\0-\x1f]*$/.test(/** @type {Record<string, string>} */ (v)[k]));
/**
 * The record's next text: each provider's sha256 of its agent gitconfig's pact part and of its gh-app-auth config,
 * with `provider`'s replaced and every other provider's well-formed entry kept, and `programs`, the absolute paths of
 * gh and gh-app-auth the step ran, given or kept (PACT-287 S3.D9). A record that doesn't read starts over.
 * @param {string | null} text @param {string} provider @param {{ gitconfig: string, config: string }} entry
 * @param {{ gh: string, 'gh-app-auth': string } | null} [programs]
 */
export function identityRecordNext(text, provider, entry, programs = null) {
  let doc = null;
  try {
    doc = text === null ? null : JSON.parse(text);
  } catch {}
  const hex = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
  const kept = doc !== null && typeof doc === 'object' && !Array.isArray(doc)
    ? Object.entries(doc).filter(([p, e]) => GH_ENV_PROVIDERS.includes(p) && p !== provider && e !== null && typeof e === 'object' && Object.keys(e).length === 2 && hex(e.gitconfig) && hex(e.config))
    : [];
  const all = Object.fromEntries([...kept, [provider, { gitconfig: entry.gitconfig, config: entry.config }]].sort(([a], [b]) => (a < b ? -1 : 1)));
  const was = doc !== null && typeof doc === 'object' && !Array.isArray(doc) && identityProgramsOk(doc.programs) ? doc.programs : null;
  const ran = programs ?? was;
  if (ran !== null) all.programs = { gh: ran.gh, 'gh-app-auth': ran['gh-app-auth'] };
  return `${JSON.stringify(all, null, 2)}\n`;
}
/** Whether a credential URL is https and one plain host other than github.com, with no user, port, path or wildcard. */
const otherHttpsHost = u => {
  const m = /^https:\/\/([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)\/?$/.exec(u);
  if (!m) return false;
  const host = m[1].toLowerCase();
  return host !== 'github.com' && !host.endsWith('.github.com');
};

/**
 * The read-back's verdict (PACT-287 S3.D3), from `git config -z --get-regexp ^credential\..*helper$` under the agent
 * environment: null when the helpers git runs for https://github.com are exactly `helper` and the generic list ends
 * in the empty reset, else the part that differs, in words that print no value.
 * @param {string} text @param {string} helper
 */
export function identityReadBack(text, helper) {
  const entries = text.split('\0').filter(e => e !== '').map(e => {
    const nl = e.indexOf('\n');
    return nl < 0 ? { key: e.toLowerCase(), value: '' } : { key: e.slice(0, nl).toLowerCase(), value: e.slice(nl + 1) };
  });
  const generic = entries.filter(e => e.key === 'credential.helper');
  if (!generic.length || generic.at(-1)?.value !== '') return 'the generic credential helper list does not end in the empty reset';
  // A helper scoped to another host never runs for github.com; every other one may.
  const applies = entries.filter(e => {
    if (e.key === 'credential.helper') return true;
    const m = /^credential\.(.+)\.helper$/.exec(e.key);
    return m !== null && !otherHttpsHost(m[1]);
  });
  const lastReset = applies.map(e => e.value).lastIndexOf('');
  const runs = applies.slice(lastReset + 1).map(e => e.value);
  return runs.length === 1 && runs[0] === helper ? null : `git would run ${runs.length} helper(s) for https://github.com, not gh-app-auth's alone`;
}

/**
 * The rewrites of a github.com address (`insteadOf`, `pushInsteadOf`) in `git config -z --global --includes
 * --get-regexp` output, so every file the global config includes counts: a count, never a value.
 */
export function githubRewritesFromGit(text) {
  let n = 0;
  for (const e of text.split('\0')) {
    const nl = e.indexOf('\n');
    if (nl < 0) continue;
    if (/^url\..*\.(?:push)?insteadof$/i.test(e.slice(0, nl)) && /github\.com/i.test(e.slice(nl + 1))) n += 1;
  }
  return n;
}

/**
 * The app `gh app-auth list --format json` reports for one config (PACT-287 S3.D5), or a refusal: exactly one app,
 * no personal access token, a numeric app id and a slug-shaped name. Setup run again adds an entry beside the
 * install's, so one app may have several. `setup` is the newest entry setup wrote, which names an installation, in
 * the form an older version reads, or null.
 * @returns {{ app: { name: string, app_id: number, source: string }, setup: { installation: number, pattern: string } | null } | { refusal: { rule: string, why: string } }}
 */
export function identityListApp(text, provider) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    return { refusal: { rule: 'identity-config', why: `gh-app-auth's list for ${provider} is not the JSON it prints.` } };
  }
  const apps = doc?.github_apps;
  const pats = doc?.pats;
  if (!Array.isArray(apps) || apps.length === 0 || apps.some(a => a?.app_id !== apps[0]?.app_id || a?.name !== apps[0]?.name) || (pats !== null && pats !== undefined && (!Array.isArray(pats) || pats.length > 0))) return { refusal: { rule: 'identity-config', why: `${provider}'s gh-app-auth config must hold exactly one app and nothing else.` } };
  const a = apps[0];
  if (!Number.isSafeInteger(a?.app_id) || a.app_id <= 0 || typeof a.name !== 'string' || !PIN_SLUG_RE.test(a.name)) return { refusal: { rule: 'identity-config', why: `${provider}'s gh-app-auth config must name the app by its slug, with its app id.` } };
  const setup = apps.findLast(e => Number.isSafeInteger(e.installation_id) && e.installation_id > 0 && e.patterns?.length === 1 && /^github\.com\/[a-z0-9-]+\/$/.test(e.patterns[0]));
  return { app: { name: a.name, app_id: a.app_id, source: apps.every(e => e.private_key_source === 'keyring') ? 'keyring' : '' }, setup: setup ? { installation: setup.installation_id, pattern: setup.patterns[0] } : null };
}

/**
 * gh-app-auth's config for one app, its key in the keyring. The install's own entry covers github.com and names no
 * installation (0), so gh-app-auth asks GitHub for the repository's on every call: GitHub alone decides where the app
 * works. Setup always records one installation, so the install writes this over what setup wrote.
 * @param {{ name: string, app_id: number }} app @param {{ installation: number, pattern: string }} [entry]
 */
export const ghAppAuthConfigText = (app, { installation, pattern } = { installation: 0, pattern: 'github.com/' }) => `version: "1"
github_apps:
  - name: "${app.name}"
    app_id: ${app.app_id}
    installation_id: ${installation}
    private_key_source: keyring
    patterns:
      - "${pattern}"
`;
/** Where the install keeps the entry setup wrote, for going back to a version that reads only that one. */
export const ghAppAuthSetupRel = (/** @type {string} */ provider) => `.pact/gh-app-auth/setup/${provider}.yml`;

/**
 * The checks on a public `apps/<slug>` read (PACT-287 S3.D6): its id is the config's app id, it names the
 * account that owns it, and it takes no webhook event. Its permissions are the owner's to grant, so any pass (ADR 0216). The first
 * that fails, as { rule, why } naming no value, or null.
 */
export function identityAppProblem(app, appId) {
  if (typeof app?.owner?.login !== 'string' || !Number.isSafeInteger(app.owner.id)) return { rule: 'identity-read', why: "GitHub's answer for the app is not one the install reads." };
  if (app.id !== appId) return { rule: 'identity-app-id', why: "the app GitHub names by this slug has another app id than the config's." };
  if (!Array.isArray(app.events) || app.events.length > 0) return { rule: 'identity-app-events', why: 'the app subscribes to webhook events; an agent app takes none.' };
  return null;
}

/** gh's manifest for a binary extension, its top-level `key: value` lines, or null. */
export function ghManifest(text) {
  const out = {};
  for (const l of text.split(/\r?\n/)) {
    const m = /^([a-z]+):\s*(.*?)\s*$/.exec(l);
    if (m) out[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return Object.keys(out).length ? out : null;
}
/** Whether gh's manifest records a pinned install of GH_APP_AUTH's tag from its repository. */
export const ghManifestPinned = m => m !== null && m.owner === GH_APP_AUTH.owner && m.name === GH_APP_AUTH.name && (m.host ?? 'github.com') === 'github.com' && m.tag === GH_APP_AUTH.tag && m.ispinned === 'true';

const pathIn = (map, segs) => {
  let v = map;
  for (const s of segs) {
    if (!isMap(v) || !v.has(s)) return { has: false };
    v = v.get(s);
  }
  return { has: true, value: v };
};

/** What the merge changes, told from the overlay's side only (S6, L6): a live value is never printed. */
export function settingsChanges(live, overlay, deny = NO_DENY, ask = NO_DENY, identity = NO_IDENTITY) {
  const paths = [];
  for (const [top, v] of overlay) {
    // The hooks block merges by key and prints its own lines (hookLines, #482); statusLine prints in the usage block.
    if (top === 'hooks' || top === 'statusLine') continue;
    if ((top === 'env' || top === 'permissions') && isMap(v)) for (const k of v.keys()) paths.push([top, k]);
    else paths.push([top]);
  }
  const out = [];
  for (const segs of paths) {
    const name = segs.join('.');
    const now = pathIn(overlay, segs).value;
    const old = pathIn(live, segs);
    if (name === 'permissions.allow' || name === 'permissions.deny' || name === 'permissions.ask') {
      const had = old.has && Array.isArray(old.value) ? old.value.map(ruleString) : [];
      for (const rule of listOf(now)) if (!had.includes(ruleString(rule))) out.push(`  + ${name}: ${formatRule(ruleString(rule))}`);
    } else if (!old.has || canonical(old.value) !== canonical(now)) out.push(`  set ${name} = ${formatPlain(canonical(now))}`);
  }
  // A removal prints the pact's own retired rule, never a live entry (#265).
  for (const rule of retiredIn(live)) out.push(`  - permissions.ask: ${formatRule(rule)}`);
  // The cleaner's rules are the pact's fixed list, so printing them shows no live entry (#438).
  const shown = new Set(out);
  for (const rule of deny.add) if (!shown.has(`  + permissions.deny: ${formatRule(rule)}`)) out.push(`  + permissions.deny: ${formatRule(rule)}`);
  for (const rule of deny.drop) out.push(`  - permissions.deny: ${formatRule(rule)}`);
  // #523: the cleaner's ask rules, the pact's fixed list as well.
  for (const rule of ask.add) if (!shown.has(`  + permissions.ask: ${formatRule(rule)}`)) out.push(`  + permissions.ask: ${formatRule(rule)}`);
  for (const rule of ask.drop) out.push(`  - permissions.ask: ${formatRule(rule)}`);
  // #603: the identity switch's env keys. The gitconfig's path is the owner's own, so it is named, not printed.
  // PACT-186: GH_CONFIG_DIR's and PATH's values are never printed.
  const hidden = /** @type {Record<string, string>} */ (IDENTITY_ENV_HIDDEN);
  for (const [k, v] of identity.set) out.push(Object.hasOwn(hidden, k) ? `  set env.${k} (${hidden[k]})` : `  set env.${k} = ${v === '' ? '""' : formatPlain(v)}`);
  for (const k of identity.drop) out.push(`  - env.${k}`);
  return out;
}

function bannedKeys(v) {
  const found = new Set();
  const stack = [v];
  while (stack.length) {
    const x = stack.pop();
    if (isMap(x)) {
      for (const [k, c] of x) {
        if (BANNED_SETTINGS.includes(k)) found.add(k);
        stack.push(c);
      }
    } else if (Array.isArray(x)) stack.push(...x);
  }
  return [...found].sort();
}

/**
 * Warnings about the live file (S6, L7): a banned key, retired pact ask rules
 * still there (#265), a mode other than auto, and (#482) a hook the pact did
 * not install, once per event. The owner's own keys are named
 * once, capped; env names are only counted, since a name can say what a secret
 * is for.
 */
export function liveSettingsLines(live, overlay, compact = NO_COMPACT, claudeGuard = null, usage = NO_USAGE) {
  const out = [];
  const usageKey = usage.script === null ? null : pathKey(usage.script, usage.platform);
  // A statusLine the usage plan wraps, or one the pact wrote, is told in the usage block.
  const statusTold = usageKey !== null && (usage.on || ownStatusLine(live.get('statusLine'), usageKey, usage.platform) !== null);
  for (const k of bannedKeys(live)) if (!LIVE_OWN_SETTINGS.includes(k) && !(k === 'statusLine' && statusTold)) out.push(`WARN: settings.json holds ${k}, a command-running setting the pact never sets.`);
  // #482: a hook the pact did not install, once per event; the pact's own, matched by key, draw nothing.
  const lh = live.get('hooks');
  if (isMap(lh) && (compact.scripts !== null || claudeGuard !== null)) {
    const ours = (event, h) => (compact.scripts !== null && isPactHook(h, compact.scripts, compact.platform)) || (event === 'PreToolUse' && claudeGuard !== null && isClaudeGuardHook(h, claudeGuard.key, claudeGuard.platform, claudeGuard.command));
    for (const [event, groups] of lh) {
      if (Array.isArray(groups) && groups.some(g => innerHooks(g).some(h => !ours(event, h)))) out.push(`WARN: settings.json holds a hook the pact did not install: ${eventShown(event)}`);
    }
  }
  const lp = live.get('permissions');
  const retired = retiredIn(live).length;
  if (retired) out.push(`NOTE: settings.json holds ${retired} of the pact's retired ask rules; --apply removes them.`);
  const mode = isMap(lp) ? lp.get('defaultMode') : undefined;
  if (mode !== 'auto') out.push('WARN: settings.json: permissions.defaultMode is not auto; --apply sets it.');
  const ownWindow = (v) => compact.window > 0 || (compact.recorded !== null && v instanceof Num && v.raw === String(compact.recorded));
  const own = [...live.keys()].filter(k => !overlay.has(k) && !(k === 'autoCompactWindow' && ownWindow(live.get(k))) && (!BANNED_SETTINGS.includes(k) || LIVE_OWN_SETTINGS.includes(k))).sort();
  if (own.length) {
    const names = own.slice(0, 20).map(k => {
      const n = formatPlain(k);
      return n.length > 40 ? `${n.slice(0, 40)}...` : n;
    });
    let line = `NOTE: live keys the pact does not set (yours, not checked): ${names.join(', ')}`;
    if (own.length > 20) line += ` and ${own.length - 20} more`;
    if (line.length > LINE_CHARS) line = `${line.slice(0, LINE_CHARS)}...`;
    out.push(line);
  }
  const le = live.get('env');
  const oe = overlay.get('env');
  if (isMap(le)) {
    const n = [...le.keys()].filter(k => !(isMap(oe) && oe.has(k))).length;
    if (n) out.push(`NOTE: live env names the pact does not set: ${n}`);
  }
  return out;
}

/** The guard, in the settings Claude Code reads (S6, X7; #265): auto mode, and no retired pact ask rule left. An absent ask list holds; one that is not a list fails. */
export function guardHolds(after) {
  const ap = isMap(after) ? after.get('permissions') : null;
  if (!isMap(ap) || ap.get('defaultMode') !== 'auto') return false;
  if (!ap.has('ask')) return true;
  const ask = ap.get('ask');
  return Array.isArray(ask) && !ask.some(x => RETIRED_ASK.includes(x));
}

// ------------------------------------------------------------ the plan

// The settings and hooks files the known harnesses read: merged by key, never copied over or deleted.
const MERGED_FILES = Object.freeze(['.claude/settings.json', '.claude.json', '.codex/hooks.json', '.gemini/config/hooks.json', '.gemini/antigravity-cli/settings.json']);

/** A path as Windows reads its name: forward slashes, no stream suffix, no trailing dot or space, lower case. */
const windowsName = rel => rel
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

/**
 * Never deleted, overwritten or listed, whatever the record says: normalised as
 * Windows reads a name. `merged` adds the hooks files the person's own harness
 * descriptions name.
 */
export function isProtected(rel, merged = []) {
  const n = windowsName(rel);
  if (isSecretStore(rel)) return true;
  if ([...MERGED_FILES, ...merged].some(f => f.toLowerCase() === n)) return true;
  if (/^\.claude\/(projects|memory|skills|handover)(\/|$)/.test(n)) return true;
  return /^\.pact\/((install|config|builder|github|linear)\.json$|gh-app-|(blocks|presets|backups|handoffs|source)(\/|$))/.test(n);
}

/** Only plain, canonical record paths are acted on: a name that is not already plain could be a Windows alias. */
export function isCanonical(rel) {
  if (!rel || rel.includes('\\')) return false;
  return rel.split('/').every(seg => /^\.?[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(seg) && !seg.endsWith('.'));
}

const THROUGH_LINK = 'path through a link';
/** Refuses a path skipReason turned down: a link in the home folder is a mistake of its own, with its own next step. */
const refuseDest = (/** @type {string} */ why, /** @type {string} */ what, /** @type {string} */ path) => refuse(why === THROUGH_LINK ? 'dest-link' : 'dest-skip', `${why} for ${what}: ${formatPlain(path)}.`);

/** Null when a record or install path is safe to act on; otherwise why not (S6, L1). `throughLink` is the I/O test. */
export function skipReason(rel, throughLink, merged = []) {
  if (typeof rel !== 'string' || !rel || /^([\\/]|[A-Za-z]:)/.test(rel) || /(^|[\\/])\.\.([\\/]|$)/.test(rel)) return 'unsafe path';
  if (isProtected(rel, merged)) return 'protected path';
  if (!isCanonical(rel)) return 'non-canonical path';
  if (throughLink(rel)) return THROUGH_LINK;
  return null;
}

const oneFile = (rel, dir, ext) => Boolean(dir) && rel.startsWith(`${dir}/`) && ext.test(rel.slice(dir.length + 1));
const commandFile = (rel, dir) => oneFile(rel, dir, /^(?:pact\/)?[^/]+\.md$/);
/** An agent file, in either format a harness reads: Markdown, or Codex's TOML. */
const agentFile = (rel, dir) => oneFile(rel, dir, /^[^/]+\.(?:md|toml)$/);

/** A file of a skill folder the install copied where it could not link one. */
const skillCopy = (rel, dir) => Boolean(dir) && rel.startsWith(`${dir}/`) && /^[a-z0-9][a-z0-9-]*\/(?:SKILL\.md|agents\/openai\.yaml)$/.test(rel.slice(dir.length + 1));

/**
 * Whether the install may act on `rel` for `harness`: the neutral home for the
 * pact's own files, and otherwise only a harness's rules file, an agent or
 * command file directly in its folder, or a copied skill's file. `targets` holds the target sets of
 * this run's harnesses and of the record's, so a harness taken out, or moved,
 * can still be cleared.
 */
export function inTargets(rel, harness, targets) {
  if (typeof rel !== 'string') return false;
  const neutral = rel.toLowerCase().startsWith(`${NEUTRAL_REL}/`);
  if (harness === PACT_ID) return neutral;
  return !neutral && targets.some(t => t.id === harness && (rel === t.rules || agentFile(rel, t.agents) || commandFile(rel, t.commands) || skillCopy(rel, t.skills)));
}

/** The live destinations of the copy set (S6, L1): each must be safe, and no two may fold to one name. */
export function installDestinations(checked, throughLink, merged = []) {
  const repoFiles = new Map();
  const sourceOf = new Map();
  const harnessOf = new Map();
  const seen = new Set();
  for (const [rel, { dest, sha256, harness }] of checked) {
    const why = skipReason(dest, throughLink, merged);
    if (why) refuseDest(why, 'an install destination', dest);
    if (seen.has(dest.toLowerCase())) refuse('dest-twice', `two files install to ${dest}.`);
    seen.add(dest.toLowerCase());
    repoFiles.set(dest, sha256);
    sourceOf.set(dest, rel);
    harnessOf.set(dest, harness);
  }
  return { repoFiles, sourceOf, harnessOf };
}

// ------------------------------------------------------------ the skill links

/** Each skill folder the harnesses are to hold: one per path, for the first harness that reads it, a copy when any that reads it takes copies. */
export function skillsWanted(harnesses, names) {
  const out = new Map();
  for (const h of harnesses) {
    if (!builtParts(h).skills) continue;
    for (const name of names) {
      const skill = `pact-${name}`;
      const path = `${h.skills.dir}/${skill}`;
      const key = path.toLowerCase();
      if (!out.has(key)) out.set(key, { harness: h.id, path, target: `${SKILLS_DEST}${skill}` });
      if (h.capabilities.includes('skill-copies')) out.get(key).copy = true;
    }
  }
  return [...out.values()];
}

/** Why a link, recorded or wanted, is not one the install may act on, or null: a skill's name directly in its harness's skills folder, pointing at that skill, through no linked folder. */
function linkReason(l, targets, throughLink, merged) {
  const cut = l.path.lastIndexOf('/');
  const dir = l.path.slice(0, cut);
  const name = l.path.slice(cut + 1);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name) || l.target !== `${SKILLS_DEST}${name}`) return 'unsafe path';
  if (!targets.some(t => t.id === l.harness && t.skills === dir)) return "path outside its harness's folders";
  // The path itself may be the link, so the link test stops at the folder that holds it.
  return skipReason(l.path, () => throughLink(dir), merged);
}

/**
 * What the skill folders need. `state(path, target)` is the live answer:
 * 'absent', 'ours' (a link to the target) or 'other'. `add` is linked, `copy`
 * copied (the harness takes copies, no link can be made, or the record already
 * lists one), `keep`
 * linked already, `remove` a recorded link no harness takes, `yours` a path the
 * record doesn't list, left as is, `drift` a recorded link that became
 * something else, and `blocked` a wanted path the install may not act on, for
 * checkLinks. A recorded link that is gone is made again.
 */
export function linkPlan({ wanted, record, targets, state, canLink, throughLink, merged = [] }) {
  const out = { add: [], copy: [], keep: [], remove: [], yours: [], drift: [], blocked: [], warnings: [] };
  const files = record ? record.files : [];
  const copied = path => files.some(f => f.path?.toLowerCase().startsWith(`${path.toLowerCase()}/`));
  const recorded = new Map();
  for (const l of record ? record.links : []) {
    const why = linkReason(l, targets, throughLink, merged);
    if (why) out.warnings.push(`${why} in the install record, skipped: ${l.path}`);
    else recorded.set(l.path.toLowerCase(), l);
  }
  const changed = l => out.drift.push({ harness: l.harness, line: `${l.path} (the pact's skill link changed since the install)` });
  const taken = new Set();
  for (const w of wanted) {
    const why = linkReason(w, targets, throughLink, merged);
    if (why) {
      out.blocked.push({ path: w.path, why });
      continue;
    }
    const key = w.path.toLowerCase();
    taken.add(key);
    const now = state(w.path, w.target);
    if (recorded.has(key) && now !== 'absent') {
      if (now === 'ours') out.keep.push(w);
      else changed(w);
    } else if (copied(w.path)) out.copy.push(w);
    else if (now !== 'absent') out.yours.push(w);
    else (canLink && !w.copy ? out.add : out.copy).push(w);
  }
  for (const [key, l] of recorded) {
    if (taken.has(key)) continue;
    const now = state(l.path, l.target);
    if (now === 'ours') out.remove.push(l);
    else if (now !== 'absent') changed(l);
  }
  return out;
}

/** The first skill folder the install may not act on refuses, as a file's destination does. */
export function checkLinks({ blocked }) {
  if (blocked.length) refuseDest(blocked[0].why, 'a skill folder', blocked[0].path);
}

/** A copied skill's files as destinations: each file the neutral home gets for it, installed into its folder as well. */
export const copyDestinations = (copy, destinations) => copy.flatMap(w => destinations
  .filter(([, d]) => d.dest.startsWith(`${w.target}/`))
  .map(([rel, d]) => [rel, { dest: `${w.path}${d.dest.slice(w.target.length)}`, sha256: d.sha256, harness: w.harness }]));

/** The folders a deleted skill copy may leave empty, deepest first. */
export function skillFolders(deleted, targets) {
  const out = new Set();
  for (const rel of deleted) {
    for (const { skills } of targets) {
      if (!skillCopy(rel, skills)) continue;
      const parts = rel.split('/');
      const root = skills.split('/').length + 1;
      for (let n = parts.length - 1; n >= root; n--) out.add(parts.slice(0, n).join('/'));
    }
  }
  return [...out].sort((a, b) => b.split('/').length - a.split('/').length);
}

/** The kit folders a deleted builder-kit file may leave empty, deepest first. */
export function kitFolders(deleted) {
  const out = new Set();
  for (const rel of deleted) {
    if (typeof rel !== 'string' || !isCanonical(rel)) continue;
    const parts = rel.split('/');
    if (parts.length < 4 || parts[0].toLowerCase() !== '.pact' || parts[1].toLowerCase() !== 'builder') continue;
    for (let n = parts.length - 1; n >= 3; n--) out.add(parts.slice(0, n).join('/'));
  }
  return [...out].sort((a, b) => b.split('/').length - a.split('/').length || (a < b ? -1 : a > b ? 1 : 0));
}

/** The dry run's lines for one harness's links. */
export const linkLines = (plan, harness) => [
  ...plan.add.filter(l => l.harness === harness).map(l => `  link ${l.path} -> ${l.target}`),
  ...plan.remove.filter(l => l.harness === harness).map(l => `  unlink ${l.path}`),
];

export const NO_LINK_LINE = 'WARN: a skill link cannot be made on this machine, so each new skill folder is copied instead.';

// ------------------------------------------------------------ Codex's shell environment policy

export const CODEX_CONFIG_REL = '.codex/config.toml';
const SHELL_POLICY_LINE = 'shell_environment_policy.ignore_default_excludes = false # the pact: secret-named variables stay out of the shells Codex starts';
/** The dry run's line and the apply's line when the line is taken out of config.toml. */
export const SHELL_POLICY_DRY_LINE = "Codex shell policy: the pact's line would be removed; Codex's shells then get every variable";
export const SHELL_POLICY_APPLY_LINE = `removed the pact's shell-policy line from ${CODEX_CONFIG_REL}`;

/**
 * A one-time cleanup: Codex's shell environment policy is the owner's now, but
 * an older install wrote one line of it. Given the config.toml bytes of an
 * install whose record marks that line, the file's new text without exactly
 * that line, or undefined when the line is not there (or the file is not
 * UTF-8): then the file is left alone.
 */
export function withoutShellPolicy(bytes) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const lines = text.slice(bom.length).split(/(?<=\n)/);
  const at = lines.findIndex(l => l.replace(/\r?\n$/, '') === SHELL_POLICY_LINE);
  return at < 0 ? undefined : bom + lines.filter((_, i) => i !== at).join('');
}

// ------------------------------------------------------------ Codex's gh environment (PACT-254 S5.2)

/** The table Codex's gh environment is written in, and the record's key prefix for each of its entries. */
export const CODEX_ENV_TABLE = 'shell_environment_policy.set';
/** Whether a record entry is one of the Codex gh environment's. @param {{ path: string, key: string }} e */
/** The root key the install sets false in config.toml, so Codex starts no login shell and runs no profile after the gh environment (PACT-260). */
export const CODEX_LOGIN_KEY = 'allow_login_shell';
export const isCodexEnvEntry = e => e.path === CODEX_CONFIG_REL && (e.key.startsWith(`${CODEX_ENV_TABLE}.`) || e.key === CODEX_LOGIN_KEY);
/** A Codex plan key's name in config.toml: the login switch at the root, the rest in the set table. @param {string} k */
export const codexKeyName = k => (k === CODEX_LOGIN_KEY ? k : `${CODEX_ENV_TABLE}.${k}`);

/** A TOML basic string holding `v`, or null when `v` holds a quote or a control character, which the install refuses (S5.2). */
export const tomlString = (/** @type {string} */ v) => (/["\p{Cc}]/u.test(v) ? null : `"${v.replaceAll('\\', '\\\\')}"`);

/** The TOML version the parser reads, pinned so a package bump can't widen what it takes (PACT-315 D1). */
const TOML_OPTIONS = Object.freeze({ tomlVersion: '1.0.0' });
/** A key node's segments, decoded. @param {any} key */
const tomlKeySegs = key => key.keys.map((/** @type {any} */ k) => (k.type === 'TOMLBare' ? k.name : k.value));

/**
 * The TOML parsers, loaded through the pact's one loader only when Codex's plan runs (PACT-315 D6), so the builder kit
 * and the renderers, which import this file, never load them: smol-toml, which decides whether the file is TOML, as
 * the guard reads it, and toml-eslint-parser, whose syntax tree gives each statement's lines, which parsed values
 * don't hold and the plan needs to edit the file in place. Null when either won't load. This file imports no package:
 * the loader comes in through Node's require, by path from here.
 * @returns {{ parse: (text: string) => unknown, parseTOML: (text: string, options: object) => any } | null}
 */
function tomlParsers() {
  try {
    const loader = process.getBuiltinModule('node:module').createRequire(import.meta.url)('../pact/deps-load.mjs');
    return { parse: loader.depsRequire('smol-toml').parse, parseTOML: loader.depsRequire('toml-eslint-parser').parseTOML };
  } catch {
    return null;
  }
}

/**
 * config.toml read as statements through the TOML parser, enough to find Codex's shell policy (PACT-315 D6): each
 * header (`[a.b]`, `[[a.b]]`) and each key's assignment, with the lines it spans in `text`, its full dotted path
 * (table, then key, escapes decoded) and its value's node. `unreadable` for text either parser refuses (smol-toml
 * refuses a carriage return with no line feed after it, as TOML and Codex's reader do), whose message is dropped
 * since it can quote a value.
 * @param {string} text the file's text, its byte-order mark left out, which the lines are counted in
 * @param {NonNullable<ReturnType<typeof tomlParsers>>} parsers
 * @returns {{ stmts: { kind: 'header' | 'array-header' | 'kv', path: string[], from: number, to: number, value: any }[] } | { unreadable: true }}
 */
function tomlStatements(text, { parse, parseTOML }) {
  let ast;
  try {
    parse(text);
    ast = parseTOML(text, TOML_OPTIONS);
  } catch {
    return { unreadable: true };
  }
  const stmts = [];
  const kv = (/** @type {any} */ n, /** @type {string[]} */ table) => ({ kind: /** @type {const} */ ('kv'), path: [...table, ...tomlKeySegs(n.key)], from: n.loc.start.line - 1, to: n.loc.end.line - 1, value: n.value });
  for (const n of ast.body[0].body) {
    if (n.type === 'TOMLKeyValue') {
      stmts.push(kv(n, []));
      continue;
    }
    const path = tomlKeySegs(n.key);
    const at = n.loc.start.line - 1;
    stmts.push({ kind: n.kind === 'array' ? /** @type {const} */ ('array-header') : /** @type {const} */ ('header'), path, from: at, to: at, value: null });
    for (const k of n.body) stmts.push(kv(k, path));
  }
  return { stmts };
}

/** A TOML value node's string, or null for any other value. @param {any} v */
const tomlPlainString = v => (v?.type === 'TOMLValue' && v.kind === 'string' ? v.value : null);
/** A TOML array node's strings, or null for anything else. @param {any} v @returns {string[] | null} */
const tomlStringArray = v => {
  if (v?.type !== 'TOMLArray') return null;
  const items = v.elements.map(tomlPlainString);
  return items.every((/** @type {string | null} */ x) => x !== null) ? items : null;
};

/**
 * The plan for Codex's gh environment in config.toml (PACT-254 S5.2): `next` (the file's new text, or undefined
 * when it stays), `set` and `drop` (keys), `record` (key to value, what the record holds next) and a `refusal`
 * ({ rule, why }, naming keys only, never a value or a line) or null. On, each wanted key is written into
 * [shell_environment_policy.set] where its live value differs; a key there is the install's own only when the record
 * lists it with that value, and any other, or one that differs from a wanted key only in letter case, is the owner's
 * and a conflict. Off, or a recorded key no longer wanted, a recorded key goes only while its value is the recorded
 * one, and a table left with nothing in it goes. Every other byte is kept, its line endings included.
 * @param {string | null} text config.toml's text, null when there is none
 * @param {{ on: boolean, recorded: Record<string, string>, wanted: Map<string, string> }} opts
 */
export function codexEnvPlan(text, { on, recorded, wanted }) {
  /** @type {{ next: string | undefined, set: string[], drop: string[], record: Record<string, string>, refusal: { rule: string, why: string } | null }} */
  const unchanged = { next: undefined, set: [], drop: [], record: {}, refusal: null };
  /** @param {string} rule @param {string} why */
  const refusal = (rule, why) => ({ ...unchanged, record: { ...recorded }, refusal: { rule, why } });
  // Off with nothing recorded, the plan has nothing to place or take out, so it reads nothing and loads no parser.
  if (!on && (text === null || Object.keys(recorded).length === 0)) return unchanged;
  const src = text ?? '';
  const bom = src.startsWith('\uFEFF') ? '\uFEFF' : '';
  const body = src.slice(bom.length);
  const lines = body.split(/(?<=\n)/).filter(l => l !== '');
  const eol = /\r\n/.test(src) ? '\r\n' : '\n';
  const parsers = tomlParsers();
  if (parsers === null) return refusal('codex-env-deps', `the TOML parser in the pact's packages would not load, so the install can't read ${CODEX_CONFIG_REL}.`);
  // PACT-315 D2: the parser reads the text without its byte-order mark, and the lines it counts are that text's.
  const read = tomlStatements(body, parsers);
  if ('unreadable' in read) return refusal('codex-env-unreadable', `${CODEX_CONFIG_REL} holds TOML the install can't follow (an unclosed string, bracket or key), so it can't place the gh environment's keys in it.`);
  const { stmts } = read;
  const policy = s => s.path[0] === 'shell_environment_policy';
  const setHeaderAt = stmts.findIndex(s => s.kind === 'header' && s.path.length === 2 && policy(s) && s.path[1] === 'set');
  // The set table's entries: written under its header, or set some other way (dotted keys, an inline table, an array of tables).
  const entries = new Map();
  const otherForm = [];
  stmts.forEach((s, i) => {
    // The whole policy as one inline table: TOML lets nothing add to it afterwards, so a new [set] header would break the file.
    if (policy(s) && s.kind === 'kv' && s.path.length === 1) return void otherForm.push('shell_environment_policy');
    if (!policy(s) || s.path[1] !== 'set') return;
    if (s.kind === 'kv' && s.path.length === 3 && setHeaderAt >= 0 && i > setHeaderAt && !stmts.slice(setHeaderAt + 1, i).some(x => x.kind !== 'kv')) entries.set(s.path[2], s);
    else if (s.kind !== 'header' || s.path.length !== 2) otherForm.push(s.path.slice(2).join('.') || 'set');
  });
  // The login switch, a root key: before any header its path is the key alone.
  const login = stmts.find(s => s.kind === 'kv' && s.path.length === 1 && s.path[0] === CODEX_LOGIN_KEY);
  const loginFalse = login?.value.type === 'TOMLValue' && login.value.value === false;
  const loginOurs = recorded[CODEX_LOGIN_KEY] === 'false' && loginFalse;
  const ours = k => (k === CODEX_LOGIN_KEY ? loginOurs : Object.hasOwn(recorded, k) && entries.has(k) && tomlPlainString(entries.get(k).value) === recorded[k]);
  const leaving = Object.keys(recorded).filter(k => (!on || (k !== CODEX_LOGIN_KEY && !wanted.has(k))) && ours(k));
  const set = [];
  const record = {};
  if (on) {
    if (otherForm.includes('shell_environment_policy')) return refusal('codex-env-shape', `${CODEX_CONFIG_REL} sets shell_environment_policy as one inline table, which TOML lets nothing add to, so the install can't add its keys there.`);
    if (otherForm.length) return refusal('codex-env-shape', `${CODEX_CONFIG_REL} sets ${CODEX_ENV_TABLE} other than under a [${CODEX_ENV_TABLE}] header (${otherForm.join(', ')}), so the install can't add its keys there.`);
    const conflicts = [...wanted.keys()].filter(k => [...entries.keys()].some(x => x !== k && x.toLowerCase() === k.toLowerCase()) || (entries.has(k) && !ours(k)));
    if (conflicts.length) return refusal('codex-env', `the agent-identity switch is on, but ${CODEX_CONFIG_REL} already sets ${CODEX_ENV_TABLE}.${conflicts.join(' and ')}; take it out first, since the install never overwrites your own.`);
    // PACT-287 S3.D5: of gh-app-auth's keys, Codex's shells get only the config's.
    const appKeys = strayAppKeys(entries.keys());
    if (appKeys.length) return refusal('identity-env-app-key', `the agent-identity switch is on, but ${CODEX_CONFIG_REL} sets ${CODEX_ENV_TABLE}.${appKeys.join(' and ')}, a gh-app-auth key the pact doesn't use.`);
    const include = stmts.find(s => s.kind === 'kv' && policy(s) && s.path.length === 2 && s.path[1] === 'include_only');
    if (include) {
      const patterns = tomlStringArray(include.value);
      if (patterns === null) return refusal('codex-env-include', `${CODEX_CONFIG_REL}'s shell_environment_policy.include_only is not a list of plain strings the install can read, so it can't tell which of the gh environment's keys Codex's shells keep.`);
      const dropped = patterns.length ? [...wanted.keys()].filter(k => !patterns.some(p => envGlob(p, k))) : [];
      if (dropped.length) return refusal('codex-env-include', `${CODEX_CONFIG_REL}'s shell_environment_policy.include_only would drop ${dropped.join(' and ')} from Codex's shells.`);
    }
    // Codex's newer form of the same list: [shell_environment_policy.filters], each pattern "include" or "exclude". The
    // includes become include_only, which Codex applies after set; the excludes apply before it.
    const includes = [];
    for (const s of stmts.filter(x => policy(x) && x.path[1] === 'filters' && x.kind !== 'header')) {
      const v = s.kind === 'kv' && s.path.length === 3 ? tomlPlainString(s.value) : null;
      if (v !== 'include' && v !== 'exclude') return refusal('codex-env-include', `${CODEX_CONFIG_REL}'s shell_environment_policy.filters is not a table of "include" and "exclude" entries the install can read, so it can't tell which of the gh environment's keys Codex's shells keep.`);
      if (v === 'include') includes.push(s.path[2]);
    }
    const filtered = includes.length ? [...wanted.keys()].filter(k => !includes.some(p => envGlob(p, k))) : [];
    if (filtered.length) return refusal('codex-env-include', `${CODEX_CONFIG_REL}'s shell_environment_policy.filters would drop ${filtered.join(' and ')} from Codex's shells.`);
    const bad = [...wanted].filter(([, v]) => tomlString(v) === null).map(([k]) => k);
    if (bad.length) return refusal('codex-env-value', `the value for ${bad.join(' and ')} holds a quote or a control character, so it can't be written into ${CODEX_CONFIG_REL}.`);
    for (const [k, v] of wanted) {
      record[k] = v;
      if (!entries.has(k) || tomlPlainString(entries.get(k).value) !== v) set.push(k);
    }
    // A login shell runs the owner's profile after the policy's values, so a profile could override them: Codex's
    // shells start with no login and no profile. An owner's own false stays theirs; any other value is a conflict.
    if (login && !loginFalse) return refusal('codex-env-login', `the agent-identity switch is on, but ${CODEX_CONFIG_REL} sets ${CODEX_LOGIN_KEY} to something other than false, so Codex's shells would run your profile after the gh environment, which can override it.`);
    if (!login) set.push(CODEX_LOGIN_KEY);
    if (!login || loginOurs) record[CODEX_LOGIN_KEY] = 'false';
  }
  if (!set.length && !leaving.length) return { ...unchanged, record: on ? record : {} };
  // The edit: replace or drop the install's own lines in place, then add the new keys after the table's last entry,
  // or as a new table at the end of the file.
  const line = k => `${k} = ${tomlString(wanted.get(k))}${eol}`;
  const out = lines.map(l => [l]);
  // The login switch goes before the first table, where a root key must sit, or at the top of a file with none.
  if (set.includes(CODEX_LOGIN_KEY)) {
    const first = stmts.find(s => s.kind !== 'kv');
    if (first) out[first.from] = [`${CODEX_LOGIN_KEY} = false${eol}`, ...out[first.from]];
    else if (lines.length) out[0] = [`${CODEX_LOGIN_KEY} = false${eol}`, ...out[0]];
  }
  for (const k of set.filter(k => k !== CODEX_LOGIN_KEY && entries.has(k))) {
    const s = entries.get(k);
    out[s.from] = [line(k)];
    for (let i = s.from + 1; i <= s.to; i++) out[i] = [];
  }
  for (const k of leaving) {
    const s = k === CODEX_LOGIN_KEY ? login : entries.get(k);
    for (let i = s.from; i <= s.to; i++) out[i] = [];
  }
  const added = set.filter(k => k !== CODEX_LOGIN_KEY && !entries.has(k)).map(line);
  let tail = '';
  if (added.length && setHeaderAt >= 0) {
    const header = stmts[setHeaderAt];
    const next = stmts.slice(setHeaderAt + 1).find(s => s.kind !== 'kv');
    const last = [...stmts.slice(setHeaderAt + 1, next ? stmts.indexOf(next) : stmts.length)].pop() ?? header;
    const at = last.to;
    // A last line with no ending gets one before the new keys.
    if (!/\n$/.test(lines[at])) out[at] = [...out[at].slice(0, -1), `${out[at].at(-1) ?? ''}${eol}`];
    out[at] = [...out[at], ...added];
  } else if (added.length) {
    const body = lines.join('');
    const loginTop = set.includes(CODEX_LOGIN_KEY) && !lines.length ? `${CODEX_LOGIN_KEY} = false${eol}${eol}` : '';
    tail = `${loginTop}${body === '' || /\n$/.test(body) ? '' : eol}${body.trim() === '' ? '' : eol}[${CODEX_ENV_TABLE}]${eol}${added.join('')}`;
  }
  // A [shell_environment_policy.set] table the drop left empty goes, with the blank lines right before its header.
  if (setHeaderAt >= 0 && !on) {
    const header = stmts[setHeaderAt];
    const next = stmts.slice(setHeaderAt + 1).find(s => s.kind !== 'kv');
    const end = next ? next.from : lines.length;
    const rest = out.slice(header.to + 1, end).flat().join('');
    if (rest.trim() === '') {
      let from = header.from;
      while (from > 0 && out[from - 1].join('').trim() === '' && out[from - 1].length) from--;
      for (let i = from; i < end; i++) out[i] = [];
    }
  }
  return { next: bom + out.flat().join('') + tail, set, drop: leaving, record: on ? record : {}, refusal: null };
}

/** The table and record keys for Codex's `~/.pact/handoffs` writable root (PACT-360, H5). */
export const CODEX_HANDOFFS_TABLE = 'sandbox_workspace_write';
export const CODEX_HANDOFFS_KEY = `${CODEX_HANDOFFS_TABLE}.writable_roots`;
export const CODEX_HANDOFFS_TABLE_KEY = `${CODEX_HANDOFFS_TABLE}.created`;
/** Whether a record entry is the pact's Codex writable root (or its created-table marker) for `~/.pact/handoffs`. @param {{ path: string, key: string }} e */
export const isCodexHandoffsEntry = e => e.path === CODEX_CONFIG_REL && (e.key === CODEX_HANDOFFS_KEY || e.key === CODEX_HANDOFFS_TABLE_KEY);

/** Insert a TOML string item into an existing `TOMLArray` node using character ranges, preserving every other byte (quotes, comments, formatting).
 * @param {string} body @param {any} arrayNode @param {string} itemLiteral @param {string} eol
 */
function insertIntoTomlArray(body, arrayNode, itemLiteral, eol) {
  const [start, end] = arrayNode.range;
  const elements = arrayNode.elements;
  if (elements.length === 0) {
    const inner = body.slice(start + 1, end - 1);
    if (inner.trim() === '') return body.slice(0, start + 1) + itemLiteral + body.slice(end - 1);
    const eolIdx = body.lastIndexOf('\n', end - 1);
    const indent = eolIdx >= 0 ? (body.slice(eolIdx + 1, end - 1).match(/^[ \t]*/) ?? [''])[0] : '';
    return body.slice(0, end - 1) + `${indent}  ${itemLiteral},${eol}` + body.slice(end - 1);
  }
  const lastEl = elements[elements.length - 1];
  const isMultiLine = body.slice(start, end).includes('\n');
  if (!isMultiLine) {
    const between = body.slice(lastEl.range[1], end - 1);
    const commaAt = between.indexOf(',');
    if (commaAt >= 0) {
      const at = lastEl.range[1] + commaAt + 1;
      return body.slice(0, at) + ` ${itemLiteral}` + body.slice(at);
    }
    return body.slice(0, lastEl.range[1]) + `, ${itemLiteral}` + body.slice(lastEl.range[1]);
  }
  const lineStart = body.lastIndexOf('\n', lastEl.range[0] - 1) + 1;
  const indent = (body.slice(lineStart, lastEl.range[0]).match(/^[ \t]*/) ?? [''])[0];
  const eolIdx = body.indexOf('\n', lastEl.range[1]);
  if (eolIdx < 0 || eolIdx > end - 1) {
    const between = body.slice(lastEl.range[1], end - 1);
    const commaAt = between.indexOf(',');
    if (commaAt >= 0) {
      const at = lastEl.range[1] + commaAt + 1;
      return body.slice(0, at) + ` ${itemLiteral}` + body.slice(at);
    }
    return body.slice(0, lastEl.range[1]) + `, ${itemLiteral}` + body.slice(lastEl.range[1]);
  }
  const lineAfterEl = body.slice(lastEl.range[1], eolIdx);
  const codeAfterEl = lineAfterEl.split('#')[0];
  const needsComma = !codeAfterEl.includes(',');
  let result = body;
  const insertLineAt = eolIdx + 1;
  result = result.slice(0, insertLineAt) + `${indent}${itemLiteral},${eol}` + result.slice(insertLineAt);
  if (needsComma) {
    result = result.slice(0, lastEl.range[1]) + ',' + result.slice(lastEl.range[1]);
  }
  return result;
}

/** Remove the element matching `value` from an existing `TOMLArray` node using character ranges, preserving every other byte.
 * @param {string} body @param {any} arrayNode @param {string} value
 */
function removeFromTomlArray(body, arrayNode, value) {
  const elements = arrayNode.elements;
  const idx = elements.findIndex((/** @type {any} */ el) => tomlPlainString(el) === value);
  if (idx < 0 || elements.length <= 1) return null;
  const el = elements[idx];
  const lineStart = body.lastIndexOf('\n', el.range[0] - 1) + 1;
  const eolIdx = body.indexOf('\n', el.range[1]);
  const lineEnd = eolIdx >= 0 ? eolIdx + 1 : body.length;
  const sharesLine = elements.some((/** @type {any} */ other, /** @type {number} */ i) => i !== idx && other.range[0] < lineEnd && other.range[1] > lineStart);
  if (!sharesLine && body.slice(lineStart, el.range[0]).trim() === '' && body.slice(el.range[1], lineEnd).split('#')[0].replace(',', '').trim() === '') {
    return body.slice(0, lineStart) + body.slice(lineEnd);
  }
  if (idx < elements.length - 1) {
    return body.slice(0, el.range[0]) + body.slice(elements[idx + 1].range[0]);
  }
  return body.slice(0, elements[idx - 1].range[1]) + body.slice(el.range[1]);
}

/**
 * The plan for `~/.pact/handoffs` in Codex's `[sandbox_workspace_write].writable_roots` (PACT-360, Option (a)):
 * `next` (new file text or undefined), `action` ('added' | 'removed' | null), `record` (the path string the pact
 * added, or null), `createdTable` (true only when the pact created the `[sandbox_workspace_write]` header), and
 * `refusal` ({ rule, why } | null). Preserves every existing user entry (including single-quoted entries holding
 * double quotes) and every other byte (comments, formatting, line endings). Validates the planned text by parsing it
 * back as TOML before returning.
 * @param {string | null} text config.toml's text, null when there is none
 * @param {{ on: boolean, recorded: string | null, path: string, createdTable?: boolean }} opts
 */
export function codexHandoffsPlan(text, { on, recorded, path, createdTable = false }) {
  /** @type {{ next: string | undefined, action: 'added' | 'removed' | null, record: string | null, createdTable: boolean, refusal: { rule: string, why: string } | null }} */
  const unchanged = { next: undefined, action: null, record: null, createdTable: false, refusal: null };
  /** @param {string} rule @param {string} why */
  const refusal = (rule, why) => ({ ...unchanged, record: recorded, createdTable, refusal: { rule, why } });
  if (!on && (text === null || recorded === null)) return unchanged;
  const src = text ?? '';
  const bom = src.startsWith('\uFEFF') ? '\uFEFF' : '';
  const body = src.slice(bom.length);
  const eol = /\r\n/.test(src) ? '\r\n' : '\n';
  const parsers = tomlParsers();
  if (parsers === null) return refusal('codex-handoffs-deps', `the TOML parser in the pact's packages would not load, so the install can't read ${CODEX_CONFIG_REL}.`);
  const read = tomlStatements(body, parsers);
  if ('unreadable' in read) return refusal('codex-handoffs-unreadable', `${CODEX_CONFIG_REL} holds TOML the install can't follow (an unclosed string, bracket or key), so it can't update ${CODEX_HANDOFFS_KEY}.`);
  const { stmts } = read;
  const isTable = s => s.path[0] === CODEX_HANDOFFS_TABLE;
  const tableHeaderAt = stmts.findIndex(s => s.kind === 'header' && s.path.length === 1 && isTable(s));
  const otherForm = [];
  /** @type {{ kind: 'header' | 'array-header' | 'kv', path: string[], from: number, to: number, value: any } | null} */
  let rootsStmt = null;
  stmts.forEach((s, i) => {
    if (!isTable(s)) return;
    if (s.kind === 'kv' && s.path.length === 1) return void otherForm.push(CODEX_HANDOFFS_TABLE);
    if (tableHeaderAt < 0 && s.kind === 'kv' && s.path.length >= 2) return void otherForm.push(s.path.join('.'));
    if (s.path[1] !== 'writable_roots') return;
    if (s.kind === 'kv' && s.path.length === 2 && tableHeaderAt >= 0 && i > tableHeaderAt && !stmts.slice(tableHeaderAt + 1, i).some(x => x.kind !== 'kv')) rootsStmt = s;
    else otherForm.push(CODEX_HANDOFFS_KEY);
  });
  if (on && otherForm.length) {
    return refusal('codex-handoffs-shape', `${CODEX_CONFIG_REL} sets ${otherForm[0]} other than under a [${CODEX_HANDOFFS_TABLE}] table header, so the install can't add the hand-offs folder there.`);
  }
  const existing = rootsStmt ? tomlStringArray(rootsStmt.value) : [];
  if (rootsStmt && existing === null) {
    if (on) return refusal('codex-handoffs-shape', `${CODEX_CONFIG_REL}'s ${CODEX_HANDOFFS_KEY} is not a list of plain strings, so the install can't add the hand-offs folder there.`);
    return unchanged;
  }
  const currentList = existing ?? [];

  /** Verify planned TOML parses cleanly and holds the exact expected list of roots.
   * @param {string} nextBody @param {string[]} expected @param {string | null} forbidden
   */
  const verifyPlanned = (nextBody, expected, forbidden) => {
    const reparsed = tomlStatements(nextBody, parsers);
    if ('unreadable' in reparsed) return refusal('codex-handoffs-unreadable', `${CODEX_CONFIG_REL} would become invalid TOML after updating ${CODEX_HANDOFFS_KEY}.`);
    const hdr = reparsed.stmts.findIndex(s => s.kind === 'header' && s.path.length === 1 && s.path[0] === CODEX_HANDOFFS_TABLE);
    const kv = reparsed.stmts.find((s, i) => s.kind === 'kv' && s.path.length === 2 && s.path[0] === CODEX_HANDOFFS_TABLE && s.path[1] === 'writable_roots' && hdr >= 0 && i > hdr && !reparsed.stmts.slice(hdr + 1, i).some(x => x.kind !== 'kv'));
    const got = kv ? tomlStringArray(kv.value) : [];
    if (got === null) return refusal('codex-handoffs-shape', `${CODEX_CONFIG_REL}'s ${CODEX_HANDOFFS_KEY} would not read back as a list of plain strings.`);
    if (expected.some(item => !got.includes(item))) return refusal('codex-handoffs-shape', `${CODEX_CONFIG_REL}'s ${CODEX_HANDOFFS_KEY} would not contain all expected entries after the edit.`);
    if (forbidden !== null && got.includes(forbidden)) return refusal('codex-handoffs-shape', `${CODEX_CONFIG_REL}'s ${CODEX_HANDOFFS_KEY} would still contain the removed entry.`);
    return null;
  };

  if (on) {
    const itemLiteral = tomlString(path);
    if (itemLiteral === null) return refusal('codex-handoffs-value', `the hand-offs path holds a quote or a control character, so it can't be written into ${CODEX_CONFIG_REL}.`);
    const alreadyHas = currentList.includes(path);
    const hasOldRecorded = recorded !== null && recorded !== path && currentList.includes(recorded);
    if (alreadyHas && !hasOldRecorded) {
      return { next: undefined, action: null, record: recorded === path ? path : null, createdTable: recorded === path ? createdTable : false, refusal: null };
    }
    let nextBody = body;
    let nextCreatedTable = createdTable;
    let curStmts = stmts;
    let curTableHeaderAt = tableHeaderAt;
    if (hasOldRecorded && rootsStmt) {
      const removed = removeFromTomlArray(nextBody, rootsStmt.value, /** @type {string} */ (recorded));
      if (removed !== null) nextBody = removed;
      else {
        const lines = nextBody.split(/(?<=\n)/).filter(l => l !== '');
        const out = lines.map(l => [l]);
        for (let i = rootsStmt.from; i <= rootsStmt.to; i++) out[i] = [];
        nextBody = out.flat().join('');
      }
      if (!alreadyHas) {
        const reRead = tomlStatements(nextBody, parsers);
        if ('unreadable' in reRead) return refusal('codex-handoffs-unreadable', `${CODEX_CONFIG_REL} became unreadable while replacing ${CODEX_HANDOFFS_KEY}.`);
        curStmts = reRead.stmts;
        curTableHeaderAt = curStmts.findIndex(s => s.kind === 'header' && s.path.length === 1 && s.path[0] === CODEX_HANDOFFS_TABLE);
        rootsStmt = curStmts.find((s, i) => s.kind === 'kv' && s.path.length === 2 && s.path[0] === CODEX_HANDOFFS_TABLE && s.path[1] === 'writable_roots' && curTableHeaderAt >= 0 && i > curTableHeaderAt && !curStmts.slice(curTableHeaderAt + 1, i).some(x => x.kind !== 'kv')) ?? null;
      }
    }
    if (!alreadyHas) {
      if (rootsStmt) {
        nextBody = insertIntoTomlArray(nextBody, rootsStmt.value, itemLiteral, eol);
      } else if (curTableHeaderAt >= 0) {
        const lines = nextBody.split(/(?<=\n)/).filter(l => l !== '');
        const out = lines.map(l => [l]);
        const header = curStmts[curTableHeaderAt];
        const next = curStmts.slice(curTableHeaderAt + 1).find(s => s.kind !== 'kv');
        const last = [...curStmts.slice(curTableHeaderAt + 1, next ? curStmts.indexOf(next) : curStmts.length)].pop() ?? header;
        const at = last.to;
        if (!/\n$/.test(lines[at])) out[at] = [...out[at].slice(0, -1), `${out[at].at(-1) ?? ''}${eol}`];
        out[at] = [...out[at], `writable_roots = [${itemLiteral}]${eol}`];
        nextBody = out.flat().join('');
        nextCreatedTable = false;
      } else {
        nextBody = `${nextBody}${nextBody === '' || /\n$/.test(nextBody) ? '' : eol}${nextBody.trim() === '' ? '' : eol}[${CODEX_HANDOFFS_TABLE}]${eol}writable_roots = [${itemLiteral}]${eol}`;
        nextCreatedTable = true;
      }
    }
    const expected = [...currentList.filter(v => !(hasOldRecorded && v === recorded))];
    if (!expected.includes(path)) expected.push(path);
    const bad = verifyPlanned(nextBody, expected, hasOldRecorded ? recorded : null);
    if (bad) return bad;
    return { next: bom + nextBody, action: 'added', record: path, createdTable: nextCreatedTable, refusal: null };
  }

  if (!rootsStmt || recorded === null || !currentList.includes(recorded)) return unchanged;
  let nextBody = body;
  if (currentList.length > 1) {
    const removed = removeFromTomlArray(nextBody, rootsStmt.value, recorded);
    nextBody = removed ?? nextBody;
  } else {
    const lines = nextBody.split(/(?<=\n)/).filter(l => l !== '');
    const out = lines.map(l => [l]);
    for (let i = rootsStmt.from; i <= rootsStmt.to; i++) out[i] = [];
    if (createdTable && tableHeaderAt >= 0) {
      const header = stmts[tableHeaderAt];
      const next = stmts.slice(tableHeaderAt + 1).find(s => s.kind !== 'kv');
      const end = next ? next.from : lines.length;
      const rest = out.slice(header.to + 1, end).flat().join('');
      if (rest.trim() === '') {
        let from = header.from;
        while (from > 0 && out[from - 1].join('').trim() === '' && out[from - 1].length) from--;
        for (let i = from; i < end; i++) out[i] = [];
      }
    }
    nextBody = out.flat().join('');
  }
  const expected = currentList.filter(v => v !== recorded);
  const bad = verifyPlanned(nextBody, expected, recorded);
  if (bad) return bad;
  return { next: bom + nextBody, action: 'removed', record: null, createdTable: false, refusal: null };
}

/** The old builder agents' paths in Claude Code's agents folder, which a first install deletes (#262). */
export const retiredPaths = targets => targets.filter(t => t.id === 'claude' && t.agents).flatMap(t => RETIRED.map(r => `${t.agents}/${r.slice('agents/'.length)}`));

/** Whether a live file still holds what `hash` names: the same bytes, or the same text with other line endings (PACT-446). */
const unedited = (s, hash) => s.sha256 === hash || (s.textSha256 ?? []).includes(hash);

/**
 * The plan (S6, L2 and L3), from the record, the repo's files and each live
 * path's state ({ exists, file, sha256, textSha256 }, by `live(rel)`): drift,
 * overwrite, add, delete and unchanged. A file whose line endings alone
 * changed is no drift, and is overwritten with the pact's bytes. A first install deletes only the retired agents.
 * `targets` bounds what a record entry may name, and holds the agents folders.
 */
export function plan(record, repoFiles, live, throughLink, targets = [], merged = []) {
  const drift = [];
  const overwrite = [];
  const add = [];
  let del = [];
  const warnings = [];
  // #262: an agent file the pact didn't write, or changed since it wrote it, is the person's: never overwritten, deleted or recorded.
  const yours = [];
  const isAgent = rel => targets.some(t => agentFile(rel, t.agents));
  let same = 0;
  if (record) {
    const entries = [];
    for (const e of record.files) {
      const why = skipReason(e.path, throughLink, merged) ?? (inTargets(e.path, e.harness, targets) ? null : "path outside its harness's folders");
      if (why) warnings.push(`${why} in the install record, skipped: ${e.path ?? ''}`);
      else entries.push(e);
    }
    for (const e of entries) {
      const s = live(e.path);
      // A deleted agent file comes back as an add, not as drift.
      if (isAgent(e.path) && !s.exists) continue;
      // A changed regular file is the person's; anything else at the path (a folder, say) is drift, so the install stops.
      if (isAgent(e.path) && s.file && !unedited(s, e.sha256.toLowerCase())) yours.push(e.path);
      else if (!s.file) drift.push(`${e.path} (deleted since the install)`);
      else if (!unedited(s, e.sha256.toLowerCase())) drift.push(`${e.path} (changed since the install)`);
    }
    del = entries.filter(e => !repoFiles.has(e.path) && live(e.path).exists && !yours.includes(e.path)).map(e => e.path);
  } else del = retiredPaths(targets).filter(r => live(r).exists);
  const listed = new Set(record ? record.files.map(e => e.path) : []);
  for (const [rel, sha] of repoFiles) {
    const s = live(rel);
    if (yours.includes(rel)) continue;
    // An agent file of the person's, with a pact agent's name: theirs, unless it holds the pact's own text.
    if (isAgent(rel) && s.exists && !listed.has(rel) && !(s.file && unedited(s, sha))) {
      yours.push(rel);
      continue;
    }
    if (!s.file) add.push(rel);
    else if (s.sha256 !== sha) overwrite.push(rel);
    else same++;
  }
  return { drift, overwrite, add, delete: del, warnings, same, yours };
}

/**
 * The dry run's line for each live agent file that carries a retired agent's
 * name and that this install does not delete (#302, S8): the file is not the
 * pact's, so the install leaves it as is. Without the line such a file drops
 * out of every dry run, because the plan looks only at names in its payload.
 * `exists(rel)` is the live state; `deleting` is the plan's delete list. The
 * line holds a harness's agents folder and the constant name only.
 */
export function retiredAgentLines(exists, deleting, dir) {
  return RETIRED_AGENTS.filter(a => exists(`${dir}/${a}.md`) && !deleting.includes(`${dir}/${a}.md`))
    .map(a => `WARN: ${dir}/${a}.md is named for ${a}, an agent the pact retired; the file is not the pact's, so the install leaves it as is.`);
}

// ------------------------------------------------------------ the configuration against the record

/** This run's configuration files, keyed as the record's are. */
export function configNow(parsed) {
  const now = new Map();
  // The pact's default is part of the commit, not the person's files: the record holds none of it (#183 T4a).
  if (parsed.config.kind !== 'user') return now;
  now.set('user', parsed.config.sha256);
  for (const [bp, sha] of parsed.blockHashes) now.set(`block ${bp}`, sha);
  // With a base (PACT-169) the default is part of the person's configuration: a change to it is a change.
  if (parsed.base) {
    now.set('default', parsed.base);
    for (const [bp, sha] of parsed.defaultBlockHashes) now.set(`default-block ${bp}`, sha);
  }
  return now;
}

/** True when a configuration file was added, changed or removed since the last install, even if the render came out the same. */
export function configStale(now, last) {
  if (now.size !== last.size) return true;
  for (const [k, v] of now) if (!last.has(k) || last.get(k) !== v) return true;
  return false;
}

// The parts Scriptorium builds (#262). An edit to any of them changes the
// security defaults: what Claude looks for as sensitive, the route it
// recommends, and which lenses are offered when.
export const SECURITY_PARTS = Object.freeze(['tiers', 'sensitive', 'workflow', 'lenses', 'qualities', 'cost-limits']);

// The file each part of the rules source installs in (PACT-382).
const PART_FILE = Object.freeze({ moves: 'rules', workflow: 'rules', tiers: 'work', lenses: 'work', qualities: 'work', 'cost-limits': 'work' });
const inFile = k => (PART_FILE[k] ? `, in the ${PART_FILE[k]} file` : '');

/**
 * The security-defaults line (#262, S8), or null when no edit reaches one of
 * SECURITY_PARTS. The dry run prints it before every other warning. It points
 * by part name and never names a block file. An agent setting never shows it:
 * a person may run any agent on any model (#262).
 */
export function securityDefaultsLine(parsed, record) {
  const parts = SECURITY_PARTS.filter(p => parsed.edits.has(p) || (p === 'workflow' && parsed.workflows.length > 0) || (p === 'sensitive' && parsed.sensitive));
  if (!parts.length) return null;
  // The sensitive-work list stands in the workflow files, not in the rules or work file (PACT-374).
  const inRules = parts.filter(p => PART_FILE[p] === 'rules');
  const inWork = parts.filter(p => PART_FILE[p] === 'work');
  const where = [
    ...(inRules.length ? [`${inRules.join(', ')} in the rendered rules file`] : []),
    ...(inWork.length ? [`${inWork.join(', ')} in the work file`] : []),
    ...(parts.includes('sensitive') || parts.includes('workflow') ? ["the workflow files' changes in config.diff"] : []),
  ];
  const read = `read ${where.join(', and ')}${where.length > 1 ? ',' : ''} before you install`;
  if (parsed.config.kind === 'default') {
    // The record holds the default's digest, and no configuration file, when the last install rendered the default.
    const lastDefault = record && record.digest && !record.config.size;
    const was = !record ? 'No install is recorded to compare with' : !lastDefault ? 'The last install did not render the pact\'s default' : record.digest === parsed.digest ? 'The default is unchanged since the last install' : 'The default CHANGED since the last install';
    return `WARN: SECURITY DEFAULTS: you have no configuration of your own, so the pact's default configuration (${DEFAULT_CONFIG_NAME}) renders; it edits ${parts.join(', ')}, which changes the pact's security defaults; ${read}. ${was}.`;
  }
  const since = !record ? 'no install is recorded to compare with' : configStale(configNow(parsed), record.config) ? 'the configuration CHANGED since the last install' : 'the configuration is unchanged since the last install';
  // With a base (PACT-169), each part names where it comes from.
  const fromDefault = p => (p === 'workflow' ? parsed.workflows.length > 0 && parsed.workflows.every(w => w.source === 'default') && !parsed.edits.has(p) : p === 'sensitive' && !parsed.edits.has(p) ? parsed.sensitive === 'default' : parsed.edits.get(p)?.source === 'default');
  const named = parsed.base ? parts.map(p => (fromDefault(p) ? `${p} (default)` : p)) : parts;
  const who = parsed.base ? `the user configuration, with the pact's default (${DEFAULT_CONFIG_NAME}) as its base,` : 'the user configuration';
  return `WARN: SECURITY DEFAULTS: ${who} edits ${named.join(', ')}, which changes the pact's security defaults; ${read}. ${since[0].toUpperCase()}${since.slice(1)}.`;
}

/**
 * The note line for a home Qualities edit with no Enough column (#278), or
 * null. The shipped cost rows reach a lens only through a quality's Enough, so
 * an edit that leaves the column out leaves every cost row limiting the review
 * itself (#377).
 * `rules` is the rendered rules file's text, which carries no marks. The
 * column counts when a table header that names Quality also names Enough, in
 * any position.
 */
export function enoughNoteLine(parsed, rules) {
  if (!parsed.edits.has('qualities')) return null;
  const cells = l => l.split('|').map(c => c.trim());
  const header = l => l.startsWith('|') && l.trimEnd().endsWith('|') && cells(l).includes('Quality');
  if (rules.split('\n').some(l => header(l) && cells(l).includes('Enough'))) return null;
  return "NOTE: the user configuration edits qualities, and its table has no Enough column, so the Cost limits limit the review itself rather than any quality's lenses; add an Enough column to the qualities you want them to hold back.";
}

/** The Configuration block, built from the renderer's parsed lines and the ids of the harnesses the hash covers. */
export function configBlock(parsed, rulesHash, record, ids = []) {
  // With a harness in, the hash is boundHash, which matches no one file.
  const hashLine = ids.length ? `  rendered rules of ${ids.join(', ')} and the work file, one hash over them all: sha256 ${rulesHash}` : `  rendered rules file: sha256 ${rulesHash}`;
  const last = record ? record.config : new Map();
  const now = configNow(parsed);
  const since = key => (!record ? 'no install recorded' : !last.has(key) ? 'new since the last install' : last.get(key) === now.get(key) ? 'unchanged since the last install' : 'CHANGED since the last install');
  const out = [];
  if (parsed.config.kind === 'none') {
    out.push('  no configuration');
    if (last.size) out.push('  the last install had a configuration; this install removes it from the rules file');
    return out;
  }
  if (parsed.config.kind === 'default') {
    out.push(`  configuration: the pact's default, ${DEFAULT_CONFIG_NAME} (${parsed.digest}): you have no ${CONFIG_REL}`);
    // A person's own configuration that has gone is said, not only replaced.
    if (last.has('user')) out.push(`  the last install had your own configuration; ${CONFIG_REL} is gone now, so the pact's default renders in its place`);
    out.push(hashLine);
    for (const [k, v] of parsed.values) out.push(`  WARN: the pact's default configuration sets ${k} to ${v}.`);
    for (const [k, v] of parsed.retiredSettings) out.push(retiredSettingWarn(k, v, "the pact's default configuration"));
    for (const [k, e] of parsed.edits) out.push(`  WARN: the pact's default configuration edits ${k} (${e.op})${inFile(k)}.`);
    if (parsed.sensitive) out.push("  WARN: the pact's default configuration sets the sensitive list and route.");
    for (const w of parsed.workflows) out.push(`  WARN: the pact's default configuration sets workflow playbook ${w.id}.`);
    out.push(`  To keep the pact's own text instead, write a ${CONFIG_REL} of your own; docs/install.md says how.`);
    return out;
  }
  out.push(`  user file ${CONFIG_REL}: sha256 ${parsed.config.sha256}, ${since('user')}`);
  for (const [bp, sha] of parsed.blockHashes) out.push(`  block file ${BLOCKS_REL}/${bp}: sha256 ${sha}, ${since(`block ${bp}`)}`);
  if (parsed.base) {
    out.push(`  base: the pact's default, ${DEFAULT_CONFIG_NAME}: sha256 ${parsed.base}, ${since('default')}`);
    for (const [bp, sha] of parsed.defaultBlockHashes) out.push(`  default block file ${DEFAULT_CONFIG_DIR}/blocks/${bp}: sha256 ${sha}, ${since(`default-block ${bp}`)}`);
  }
  const removed = [...last.keys()].filter(k => (k.startsWith('block ') || k.startsWith('default-block ')) && !now.has(k)).length;
  if (removed) out.push(`  ${removed} block file(s) the last install read are no longer used`);
  out.push(`  configuration digest: ${parsed.digest}`);
  out.push(hashLine);
  for (const [k, v] of parsed.values) out.push(k === 'usage-pause' && v === 'off' ? '  WARN: the user configuration turns usage-pause off.' : `  WARN: the user configuration sets ${k} to ${v}.`);
  for (const [k, v] of parsed.retiredSettings) out.push(retiredSettingWarn(k, v, 'the user configuration'));
  const by = source => (source === 'default' ? "the pact's default configuration, your base," : 'the user configuration');
  for (const [k, e] of parsed.edits) out.push(`  WARN: ${by(e.source)} edits ${k} (${e.op})${inFile(k)}.`);
  if (parsed.sensitive) out.push(`  WARN: ${by(parsed.sensitive === 'default' ? 'default' : 'user')} sets the sensitive list and route.`);
  if (parsed.edits.get('sensitive')?.op === 'replace') out.push("  WARN: the sensitive part is your own copy of its text, so a change to the pact's wording doesn't reach it; build your Scriptorium page again and save from it to keep your list and route as settings instead.");
  for (const w of parsed.workflows) out.push(`  WARN: ${by(w.source)} sets workflow playbook ${w.id}.`);
  for (const w of parsed.shippedWorkflows) out.push(`  the sensitive-work list changes the shipped workflow playbook ${w.id}: sha256 ${w.renderedSha256}`);
  if (parsed.sensitiveKept.length) {
    const kept = parsed.sensitiveKept.map(id => (id === null ? 'the inline stage table' : `workflow playbook ${id}`));
    out.push(`  WARN: your sensitive-work settings don't reach ${kept.join(', ')}: the text there holds a "Sensitive work:" paragraph of its own.`);
    out.push('  NEXT: to let them in, take that paragraph out of the block file; to keep it, do nothing.');
  }
  if (parsed.sensitiveRouteUnshown) {
    out.push("  WARN: the sensitive key sets a plan, build or stage that the Software Delivery playbook's stage table doesn't show, so a session never sees it.");
    out.push('  NEXT: build your Scriptorium page again; if you set a stage, move the later security offer to that stage; then save, which writes the table to match.');
  }
  // A block that copies the default's (PACT-169) keeps the default's later changes out.
  for (const m of parsed.sameAsDefault) out.push(`  NOTE: ${m}: your block is a copy of the pact's default, so the default's later changes don't reach it; save from your Scriptorium page to follow the default instead.`);
  for (const [name, a] of parsed.agentSets) out.push(`  WARN: the user configuration sets ${name} to \`${a.model}\`, ${a.effort} effort.`);
  for (const r of parsed.retiredNames) out.push(`  WARN: the user configuration's ${r.mark} block names ${r.agent}, an agent the pact retired; take the name out of the block, and where it sat in the spec pair put unstated-lens in its place.`);
  out.push('  Edited text is checked only for its characters and line ends, not for wording, meaning or file imports: read each block before you install.');
  return out;
}

/**
 * The skill sources the configuration names (#183 T4a): one summary line, one
 * line per repo with its short pin and path count, and that this install
 * fetches none of them. Empty when it names none.
 */
export function skillsBlock(parsed) {
  if (!parsed.skills.length) return [];
  const repos = [...new Set(parsed.skills.map(k => k.repo))];
  return [
    `skills: ${parsed.skills.length} path${parsed.skills.length === 1 ? '' : 's'} from ${repos.length} repo${repos.length === 1 ? '' : 's'}, which nothing fetches`,
    ...repos.map(r => {
      const own = parsed.skills.filter(k => k.repo === r);
      return `  ${r} at ${own[0].commit.slice(0, 12)}: ${own.length} path${own.length === 1 ? '' : 's'}`;
    }),
    '  This install fetches and installs none of them; a session here uses one only if you installed it yourself, or if a repo you work in carries a skill of that name, which it then uses.',
  ];
}

// ------------------------------------------------------------ binding and apply

/** A hash or commit given is always compared, dry run or --apply (S6, H1). */
export function checkBinding(opts, rulesHash, commit) {
  // `rulesHash` is the home install's bound hash (boundHash), or a project's rules file hash.
  if (opts.renderedHash !== null && opts.renderedHash !== rulesHash) {
    refuse('hash-mismatch', 'the hash given with --rendered-hash is not the full hash of the rules this run rendered: the configuration or the commit changed since the dry run, or the hash was cut short or mistyped.');
  }
  if (opts.commit !== null && opts.commit !== commit) refuse('commit-mismatch', 'the commit given with --commit is not the commit HEAD names now: the clone changed since the dry run, or the id was cut short or mistyped.');
}

/** --apply's own refusals (S6, X1), in order. */
export function checkApply({ configApplies, hashGiven, drift, dirty, settingsObject, unrecorded = [] }) {
  if (configApplies && !hashGiven) refuse('apply-needs-hash', 'a configuration applies, so --apply needs the full rendered hash the dry run showed, given with --rendered-hash.');
  if (drift) refuse('apply-drift', 'installed files or settings entries changed since the last install. Whether to keep or replace those edits is the owner\'s decision; docs/install.md says how.');
  if (unrecorded.length) refuse('unrecorded-target', `${unrecorded.map(formatPlain).join(', ')} already exists and the install record does not list it. The pact owns the whole rules file: move your own text into your configuration and the file out of the way. After an install from before ~/.pact, follow the one-time removal in docs/install.md.`);
  if (dirty) refuse('apply-dirty', 'the working tree is not clean.');
  if (!settingsObject) refuse('apply-settings', "settings.json is not a strict JSON object, so the pact's guard cannot be merged into it; fix the file first.");
}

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

// ------------------------------------------------------------ the backup (#272, S7 to S9)

export const BACKUPS_REL = '.pact/backups';
export const BACKUP_FORMAT = 'pact-backup-2';
/** A backup's folder name: the UTC time to the millisecond, the commit's short id, and a free suffix when that is taken. */
export const BACKUP_NAME_RE = /^\d{8}T\d{9}Z-[0-9a-f]{7}(-(0[2-9]|[1-9][0-9]))?$/;
export const backupName = (date, commit) => `${date.toISOString().replace(/[-:.]/g, '')}-${commit.slice(0, 7)}`;
/** What a run that ends between BACKUP STARTED and CHECKS DONE says, other than by the backup's own refusal. */
export const STAGING_LEFT = '.pact/backups may hold a staging folder with a copy of your settings: check it and delete it; the next dry run names it.';
export const backupKept = name => `The files it replaced are in ${BACKUPS_REL}/${name}; see Undo an apply in docs/install.md.`;

const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * The backup's entries, sorted by path (S7), each naming its harness: each
 * path the apply overwrites or deletes, with the hash the plan read
 * (`live(rel)`, memoised for the run); each path it adds, as absent; each
 * settings file the apply writes (`settings`: its path, harness and the hash of
 * the bytes the merge read, or null when it creates the file); the record
 * (`record`: its hash, or null when there is none).
 * @param {{ copy: Iterable<string>, add: Iterable<string>, live: (rel: string) => any, settings?: any[], record: any, harnessOf?: (rel: string) => string, links?: { add: any[], remove: any[] } }} opts
 */
export function backupEntries({ copy, add, live, settings = [], record, harnessOf = () => PACT_ID, links = { add: [], remove: [] } }) {
  const out = [];
  for (const rel of copy) {
    const s = live(rel);
    if (!s || !s.file || !s.sha256) refuse('backup-source', `${formatPlain(rel)} is not a plain file, so the backup cannot copy it.`);
    out.push({ path: rel, harness: harnessOf(rel), was: 'file', sha256: s.sha256 });
  }
  for (const rel of add) out.push({ path: rel, harness: harnessOf(rel), was: 'absent' });
  for (const l of links.add) out.push({ path: l.path, harness: l.harness, was: 'absent' });
  for (const l of links.remove) out.push({ path: l.path, harness: l.harness, was: 'link', target: l.target });
  const one = (path, harness, sha) => (sha === null ? { path, harness, was: 'absent' } : { path, harness, was: 'file', sha256: sha });
  for (const f of settings) out.push(one(f.path, f.harness, f.sha256));
  out.push(one(RECORD_REL, PACT_ID, record));
  return out.sort(byPath);
}

/** The manifest, written last into a backup: two-space JSON, keys in a fixed order, entries sorted by path. */
export function manifestText({ commit, created, entries }) {
  const listed = [...entries].sort(byPath).map(e => (e.was === 'file' ? { path: e.path, harness: e.harness, was: 'file', sha256: e.sha256, bytes: e.bytes } : { path: e.path, harness: e.harness, was: e.was, ...(e.was === 'link' ? { target: e.target } : {}) }));
  return `${JSON.stringify({ format: BACKUP_FORMAT, commit, created, entries: listed }, null, 2)}\n`;
}

/** The dry run's backup line (S9): how many files the apply will copy, and whether settings.json is one. */
export const backupLine = (count, settings) => `Backup: ${count} file(s) to copy into ${BACKUPS_REL}/ before the first write${settings ? ' (settings.json included)' : ''}`;

/** The dry run's warning for staging folders an earlier apply left (S9): each name cleaned. */
export const stagingLine = names => `WARN: ${BACKUPS_REL} holds ${names.length} leftover staging folder(s) (${names.map(formatPlain).join(', ')}); each may hold a copy of your settings. Check and delete them; --apply refuses while they are there.`;

/** How many backups the prune keeps by name, this run's included (S8). */
export const BACKUP_KEEP = 10;
export const MANIFEST_CAP = 1024 * 1024;

/**
 * A backup candidate from its manifest's text (S8): null unless it is a
 * JSON object of this format with a list of entries. `noRecord` is true when
 * the backup was taken with no install record before it (q8).
 */
export function readManifest(name, text) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object' || m.format !== BACKUP_FORMAT || !Array.isArray(m.entries)) return null;
  return { name, noRecord: m.entries.some(e => e && e.path === RECORD_REL && e.was === 'absent') };
}

/**
 * Which candidates the prune removes (S8), oldest first: it keeps the ten
 * newest, this run's (`own`) included, every one named after this run's, and
 * every one taken with no record. `later` counts those named after this run's.
 */
export function pruneSelect(candidates, own) {
  const rest = candidates.filter(c => c.name <= own).sort((a, b) => (a.name < b.name ? 1 : -1));
  const keep = new Set([own, ...rest.slice(0, BACKUP_KEEP).map(c => c.name)]);
  return { remove: rest.filter(c => !keep.has(c.name) && !c.noRecord).map(c => c.name).reverse(), later: candidates.filter(c => c.name > own).length };
}

/** The non-candidates line, for the dry run and the apply (S8): entries the prune never touches. */
export const othersLine = n => `WARN: ${BACKUPS_REL} holds ${n} entry(ies) the install does not recognise as backups; the prune leaves them as they are, and they may hold copies of your settings.`;

/** A folder of old packages the apply could not delete (PACT-453). @param {string} name */
export const depsLeftLine = name => `WARN: ~/.pact/deps/${name} could not be deleted; a program may still be using it. The packages in use are the right ones, and each apply tries again.`;
/** A folder the apply removes once it is empty, and could not remove or check. @param {string} rel */
export const folderLeftLine = rel => `WARN: ~/${formatPlain(rel)} could not be checked or removed; a program may still be using it. It can stay; if it is empty, you can delete it later.`;

/** What the apply prints after its prune (S9): each pruned name, then the warnings. */
export function pruneLines({ pruned, later, others, failed }) {
  const out = [];
  if (pruned.length) out.push(`pruned ${pruned.length} old backup(s)`, ...pruned.map(n => `  ${formatPlain(n)}`));
  if (later) out.push(`WARN: ${BACKUPS_REL} holds ${later} backup(s) named later than this run's; the prune leaves them, and they may hold copies of your settings.`);
  if (others) out.push(othersLine(others));
  if (failed) out.push(`WARN: the prune of old backups in ${BACKUPS_REL} stopped on an error; what is left there is safe to keep, and the next apply tries again.`);
  return out;
}

/** The backup step's refusals (S7). A refusal after a full clean-up keeps "Nothing was changed."; one whose clean-up failed names the staging folder. */
export const backupStops = Object.freeze({
  link: rel => refuse('backup-link', `${formatPlain(rel)}, on the backup's path, is a link, another reparse point or not what the backup expects; move it out of the way, then run the install again.`),
  stagingLeft: n => refuse('backup-staging-left', `${BACKUPS_REL} holds ${n} staging folder(s) an earlier apply left; each may hold a copy of your settings. Check and delete them, then run the install again.`),
  nameTaken: () => refuse('backup-name-taken', `no free backup name is left in ${BACKUPS_REL} for this millisecond; run the install again.`),
  failed: () => refuse('backup-failed', 'the backup of the files this install replaces could not be written in full; check free space and that you can write to .pact/backups, then run the install again.'),
  cleanup: stagingRel => refuse('backup-cleanup', 'the backup failed, and what it wrote could not be removed.', `${stagingRel} may hold a copy of your settings: check it and delete it, then run the install again.`),
});

/** The review module's lines (S6, V1): exactly the hashes this run rendered, then RESULT: pass. */
export function checkReviewLines(report, rulesHash, diffHash, workHash = null) {
  const lines = outputLines(report.lines);
  const want = `REVIEW ${rulesHash} ${diffHash}${workHash === null ? '' : ` ${workHash}`}`;
  if (report.failed || lines.length !== 2 || lines[1] !== 'RESULT: pass' || lines[0] !== want) stops.reviewFailed();
}

/** The runner's own command line from the bootstrap: work folder, commit, dirty count, then the words as typed. */
export function parseRunnerArgs(argv) {
  const [work, commit, dirty, sep] = argv;
  if (argv.length < 4 || sep !== '--' || !/^[0-9a-f]{40}$/.test(commit) || !/^(0|[1-9][0-9]{0,8})$/.test(dirty)) stops.runArgs();
  return { work, commit, dirty: Number(dirty), words: argv.slice(4) };
}

/** The runner's work folder (S3): directly in the temp folder, named pact-install-*, holding the runner's own stage. */
export function checkWorkFolder({ parentReal, tmpReal, name, hasGit, runnerReal, expectedRunnerReal, fold }) {
  const eq = (a, b) => (fold ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (!eq(parentReal, tmpReal) || !/^pact-install-[A-Za-z0-9]+$/.test(name) || hasGit || !eq(runnerReal, expectedRunnerReal)) {
    refuse('run-work-folder', 'the install runner runs only from the stage the bootstrap made: run node gates/install.mjs.');
  }
}
