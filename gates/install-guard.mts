// The guard's hook in every harness: which of the core's rules are on, its
// launcher, its trial, and its entry in each harness's hooks file.
// Decisions only, with no I/O, as gates/install-core.mts says. Nothing here runs on import.
import { GUARD_DEST, GUARD_RULES, GUARD_TABLE_DEST, formatPlain, refuse, targetOk } from './install-core.mts';
import { PACT_STATUS_RE, POSIX_HOOK_NODE_RE, STATUS_LINES, barePath, innerHooks, ownStatusLine, pathKey, shellPath, statusLinePlan, statusParts } from './install-hooks.mts';
import { Num, canonical, isMap, readSettings, toJsonValue } from './install-json.mts';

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

/** The one harmless command the install runs the new guard on before its first write (PACT-419). */
export const TRIAL_COMMAND = 'ls';
/** Refuses a new guard whose trial run did anything but let the command through: a guard that breaks blocks every command. */
export function checkGuardTrial(ran: { status: number | null, stdout: string, error?: Error }): void {
  const stop = (what: string) => refuse('guard-trial', `the commit's guard was run on \`${TRIAL_COMMAND}\`, which it should let through, and it ${what}.`);
  if (ran.error && 'code' in ran.error && ran.error.code === 'ETIMEDOUT') stop('gave no answer');
  if (ran.error || ran.status !== 0) stop('stopped with an error');
  let answer;
  try {
    answer = JSON.parse(ran.stdout);
  } catch {
    stop('gave no answer');
  }
  if (answer !== null) stop(`blocked the command${/^[a-z0-9-]{1,64}$/.test(answer.id) ? ` (rule ${answer.id})` : ''}`);
}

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
export const CODEX_ATHANOR_TRUST_LINE = "Codex: open /hooks and trust pact-athanor; until then Codex doesn't run the hook that sends test runs through athanor.";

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
 */
export const guardLauncherText = (format: string, { node }: { node?: string } = {}) => `${[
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
  const quoted = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
  const run = `env -u NODE_OPTIONS node ${quoted(script)}`;
  if (!script.endsWith('/antigravity.mjs')) return run;
  return `if o=$(${run}); then printf '%s' "$o"; else cat >/dev/null 2>&1; printf '%s' ${quoted(JSON.stringify({ decision: 'deny', reason: AG_HOOK_FAILED }))}; fi`;
}

/** What Antigravity's hook command answers outside Windows when its wrapper did not end as it should. */
export const AG_HOOK_FAILED = "The pact's guard could not run, so it blocks every command. NEXT: install Node, or put it on the PATH Antigravity starts with, then restart Antigravity; if node --version works there, run the pact's dry run.";

/**
 * Makes a guard hook that can't start, crashes or runs past its timeout block the call; Claude Code and Codex let it
 * through without this. Claude Code reads it from 2.1.295 (an older one ignores it) and Codex from 0.173.0. Antigravity has no
 * such field.
 */
const BLOCK_ON_FAILURE: [string, string] = ['onFailure', 'block'];

/**
 * The hardened Claude Code PreToolUse hook entry for `claude.cmd` (win32) or `claude.mjs` (POSIX).
 * Off Windows, `node` names a Node by full path. The install passes none, so the entry starts plain `node`, looked up on
 * the app's `PATH` at each call: with no Node there every call blocks, and an apply writes the same entry. A full path
 * would block the same way once a Node upgrade removed its folder.
 */
export function claudeGuardHookEntry({ script, platform, systemRoot, node = null }: { script: string, platform: string, systemRoot?: string, node?: string | null }) {
  const folder = checkGuardScriptPath({ script, platform, systemRoot });
  if (platform === 'win32') {
    return new Map([['type', 'command'], ['command', `${folder}\\System32\\cmd.exe`], ['args', ['/d', '/c', 'call', script.replace(/\.mjs$/, '.cmd')]], ['timeout', new Num('15')], BLOCK_ON_FAILURE] as [string, any][]);
  }
  if (node !== null && !POSIX_HOOK_NODE_RE.test(node)) refuse('hook-command-path', "the install's Node is not an absolute path to a program called node, so Claude Code's guard hook cannot name it.");
  return new Map([['type', 'command'], ['command', '/usr/bin/env'], ['args', ['-u', 'NODE_OPTIONS', node ?? 'node', script]], ['timeout', new Num('15')], BLOCK_ON_FAILURE] as [string, any][]);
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
    const out = new Map<string, any>(liveHooks ?? []);
    const list = out.get('PreToolUse');
    if (list !== undefined && !Array.isArray(list)) refuse('hooks-shape', "settings.json's hooks.PreToolUse is not a list, so the pact's guard cannot be added; fix the file first.");
    const wantGroup = new Map([['matcher', CLAUDE_GUARD_MATCHER], ['hooks', [wantEntry]]] as [string, any][]);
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
type HookShape = { format: string, path: readonly string[], matcher: string | null, more: readonly [string, string][], name: string, script: string, kind?: string, flat?: boolean };
const shape = (o: HookShape) => Object.freeze({ ...o, path: Object.freeze(o.path), more: Object.freeze(o.more) });
const HOOK_SHAPES: Readonly<Record<string, HookShape>> = Object.freeze({
  'guard.codex': shape({ format: 'codex', path: ['hooks', 'PreToolUse'], matcher: '^Bash$', more: [['statusMessage', 'pact-guard'], BLOCK_ON_FAILURE], name: 'pact-guard', script: 'codex.mjs' }),
  'guard.antigravity': shape({ format: 'antigravity', path: ['pact-guard', 'PreToolUse'], matcher: 'run_command|manage_task|send_command_input', more: [], name: 'pact-guard', script: 'antigravity.mjs' }),
  'athanor.codex': shape({ format: 'codex', path: ['hooks', 'PreToolUse'], matcher: '^Bash$', more: [['statusMessage', 'pact-athanor']], name: 'pact-athanor', script: 'run.mjs' }),
  'athanor.antigravity': shape({ format: 'antigravity', path: ['pact-athanor', 'PreToolUse'], matcher: 'run_command', more: [], name: 'pact-athanor', script: 'run.mjs' }),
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

/** The session hooks' record keys in a format's hooks file for the active switches. */
export function sessionHookKeys(format: string, { window = 0, usage = false }: { window?: number, usage?: boolean } = {}) {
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

/** The pact's entry for a hook key, as settings maps: a flat handler when `flat` is set, else a group under its matcher if it has one. */
export function hookGroup(key: string, command: string) {
  const s = HOOK_SHAPES[key];
  const hook = new Map([['type', 'command'], ['command', command], ['timeout', new Num('15')], ...s.more] as [string, any][]);
  if (s.flat) return hook;
  return new Map([...(s.matcher === null ? [] : [['matcher', s.matcher]]), ['hooks', [hook]]] as [string, any][]);
}

/** The pact's matcher group for a format's guard. */
export const guardGroup = (format: string, command: string) => hookGroup(guardKey(format), command);

/**
 * The session hooks' command in a hooks file the harness runs through a shell:
 * the Node, run.mjs in double quotes, `--handoff <window>` when window > 0, and
 * `--weekly <w> --session <s>` when lines is non-null, or `--athanor` alone; null when the script's
 * path holds a character a shell reads inside the quotes. The Node goes bare,
 * with forward slashes, since PowerShell takes a quoted first word as text;
 * where its path holds a character a shell could misread, plain `node` stands
 * in (PACT-361).
 */
export function hooksFileCommand(script: string, { window = 0, lines = null, athanor = false }: { window?: number, lines?: { weekly: string, session: string } | null, athanor?: boolean }, platform: NodeJS.Platform, node: string) {
  const quoted = shellPath(script, platform);
  if (quoted === null) return null;
  const parts = [bareNode(node, platform), quoted];
  if (athanor) parts.push('--athanor');
  if (window > 0) parts.push('--handoff', String(window));
  if (lines !== null) parts.push('--weekly', lines.weekly, '--session', lines.session);
  return parts.join(' ');
}

/** A Node path as a shell line may name it bare, or plain `node`. */
export const bareNode = (node: string, platform: NodeJS.Platform) => barePath(platform === 'win32' ? String(node).replaceAll('\\', '/') : String(node)) ?? 'node';

/** A recorded entry's value, a group, as settings maps; null when it is not one. */
const recordedGroup = value => readSettings(JSON.stringify({ group: value }))?.get('group') ?? null;

/** The key an entry of the record carries for a guard hook. */
export const guardKey = format => `guard.${format}`;
/** The hook key a record entry holds, guard or usage, or null when it is not a hooks file's. */
export const hookKeyOf = (entry: { key: string }) => (Object.hasOwn(HOOK_SHAPES, entry.key) ? entry.key : null);

/**
 * One hooks file's keyed merge. `drop` holds the groups the record lists for
 * it, and `want` the groups it should hold now, each { format, group }. The
 * pact's own hooks are those equal to a hook of either list; every other hook,
 * group and key stays as it was, in order. A group left empty by a removal
 * goes, then a list and a key the removal emptied. Returns { merged, changed,
 * added, warnings }: `added` the formats whose entry is new or changed. A file
 * whose PreToolUse path holds something else refuses when a hook should go in.
 */
export function guardMerge(live, { drop = [], want = [] }, platform = ('linux' as NodeJS.Platform)) {
  const merged = new Map<string, any>(live);
  const warnings = [];
  const added = [];
  const addedKeys = [];
  const statusOps = [];
  for (const key of Object.keys(HOOK_SHAPES)) {
    const { format, path, script, kind, flat } = HOOK_SHAPES[key];
    const isSession = !key.startsWith('guard.');
    const keyOf = (d: { key?: string, format: string }) => d.key ?? guardKey(d.format);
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
    const next = new Map<string, any>(holder ?? []);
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
  const isGuard = (x: { key?: string }) => x.key === undefined || x.key.startsWith('guard.');
  const isSession = (x: { key?: string }) => x.key !== undefined && x.key.startsWith('session.');
  const isLegacyUsage = (x: { key?: string }) => x.key !== undefined && x.key.startsWith('usage.') && HOOK_SHAPES[x.key]?.kind === undefined;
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
  const isAthanor = (x: { key?: string }) => x.key !== undefined && x.key.startsWith('athanor.');
  const [athanorWant, athanorRec] = [plan.want.filter(isAthanor), plan.recorded.filter(isAthanor)];
  if (plan.changed && (athanorWant.length ? (plan.addedKeys ?? []).some(k => k.startsWith('athanor.')) : athanorRec.length)) out.push(`  pact-athanor hook: ${!athanorWant.length ? 'removed' : athanorRec.length ? 'updated' : 'added'}`);
  for (const op of plan.statusOps ?? []) out.push(...(STATUS_LINES[op] ?? []));
  for (const w of plan.warnings) out.push(`WARN: ${file}: ${w}`);
  if (plan.trust && wants) out.push(CODEX_TRUST_LINE);
  if (plan.sessionTrust && sessionWant.some(w => w.harness === id)) out.push(CODEX_HOOKS_TRUST_LINE);
  if (plan.athanorTrust && athanorWant.some(w => w.harness === id)) out.push(CODEX_ATHANOR_TRUST_LINE);
  return out;
}

/** Whether a path the install would merge a guard hook into is one it may write: relative, plain, a .json file outside the neutral home and every secret store, through no link. */
export function guardPathReason(rel, throughLink) {
  // A recorded hooks path is held to what a recorded target is.
  if (!targetOk('settings', rel)) return 'unsafe path';
  if (throughLink(rel)) return 'path through a link';
  return null;
}
