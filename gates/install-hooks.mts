// The pact's hooks, the status line, and the Node they name.
// Decisions only, with no I/O, as gates/install-core.mts says. Nothing here runs on import.
import { HOOKS_DEST, HOOK_NODE_TOKEN, HOOK_WINDOW_TOKEN, RUN_SCRIPT_TOKEN, formatPlain, refuse } from './install-core.mts';
import { Num, canonical, isMap } from './install-json.mts';
import { USAGE_PAUSE_DEFAULT } from './shared.mts';

// ------------------------------------------------------------ the pact's hooks (#482)

/** The hook scripts' installed paths: `run`, which the entries start, and the two an older install's entries started. */
type HookScripts = { run: string, handoff: string, usage: string };

/**
 * What the hooks and the window need from the install: `window` (0 is off),
 * `scripts` (the installed scripts' absolute paths, or null for no hook handling),
 * `recorded` (the window the last install set, or null) and `platform`.
 */
export const NO_COMPACT: Readonly<{ window: number, scripts: HookScripts | null, recorded: number | null, platform: NodeJS.Platform }> = Object.freeze({ window: 0, scripts: null, recorded: null, platform: 'linux' });

/** A path as the key compares it: forward slashes, doubled ones joined, and case folded on Windows. */
export const pathKey = (p, platform) => {
  const s = String(p).replace(/\\/g, '/').replace(/\/+/g, '/');
  return platform === 'win32' ? s.toLowerCase() : s;
};

/**
 * The overlay with its hook entries filled, after its hash check (PACT-361):
 * the Node, run.mjs's path, the window and the two usage lines take the
 * tokens' places. A hook that is off (`window` 0, or `lines` null) loses its
 * arguments, `--athanor` going unless the athanor tool is on, and an entry left with none goes, with its event. The script must
 * sit under the home folder.
 */
export function fillHooks(overlay: Map<string, any>, home: string, { script, node, window, lines, athanor = false }: { script: string, node: string, window: number, lines: { weekly: string, session: string } | null, athanor?: boolean }, platform: NodeJS.Platform = 'linux') {
  const root = pathKey(home, platform).replace(/\/$/, '');
  if (!pathKey(script, platform).startsWith(`${root}/`)) refuse('hook-script-path', "the hook script's install path is not under the home folder.");
  const values = new Map([[RUN_SCRIPT_TOKEN, script], [HOOK_WINDOW_TOKEN, window > 0 ? String(window) : null], [USAGE_WEEKLY_TOKEN, lines?.weekly ?? null], [USAGE_SESSION_TOKEN, lines?.session ?? null]]);
  // The script, then flag and value pairs: a pair whose value is off goes whole.
  const argsOf = ([first, ...pairs]: string[]) => (pairs[0] === '--athanor' ? [values.get(first) ?? first, ...(athanor ? pairs : [])] : [values.get(first) ?? first, ...pairs.flatMap((flag, i) => (i % 2 ? [] : values.get(pairs[i + 1]) === null ? [] : [flag, values.get(pairs[i + 1]) ?? pairs[i + 1]]))]);
  const out = new Map(overlay);
  if (!overlay.has('hooks')) return out;
  const hooks = new Map();
  for (const [event, groups] of overlay.get('hooks')) {
    const kept = groups.map((g: any) => new Map(g).set('hooks', g.get('hooks').map((h: any) => new Map(h).set('command', h.get('command') === HOOK_NODE_TOKEN ? node : h.get('command')).set('args', argsOf(h.get('args')))).filter((h: any) => h.get('args').length > 1))).filter((g: any) => g.get('hooks').length);
    if (kept.length) hooks.set(event, kept);
  }
  out.set('hooks', hooks);
  return out;
}

export const innerHooks = group => (isMap(group) && Array.isArray(group.get('hooks')) ? group.get('hooks') : []);
const USAGE_LINE_RE = /^(?:0|[1-9][0-9]?|100|off)$/;
const WINDOW_ARG_RE = /^[0-9]{6,7}$/;
/** A Node an entry may name: plain `node`, or an absolute path to a program called node, with no control character. */
const isHookNode = (v: unknown, platform: NodeJS.Platform) => v === 'node' || (typeof v === 'string' && nodePathOk(v, platform));
/**
 * The pact's own inner hook: exactly an entry the overlay fills to, its
 * variables being the Node, the window and the two lines (PACT-361); or one of
 * the two an older install wrote, plain `node` on the hand-off script with its
 * window (#482) or on the usage script with its lines (PACT-152). A hook that
 * carries a script's path but differs in its command, type, timeout or
 * arguments, or has another key, is not the pact's: it is left alone and draws
 * the dry run's warning.
 */
export function isPactHook(h: any, scripts: HookScripts, platform: NodeJS.Platform) {
  if (!isMap(h) || h.size !== 4 || h.get('type') !== 'command') return false;
  const t = h.get('timeout');
  const a = h.get('args');
  if (!(t instanceof Num) || t.raw !== '15' || !Array.isArray(a) || !a.every(x => typeof x === 'string') || a.length < 2) return false;
  const key = pathKey(a[0], platform);
  const linesAt = (i: number) => a.length === i + 4 && a[i] === '--weekly' && USAGE_LINE_RE.test(a[i + 1]) && a[i + 2] === '--session' && USAGE_LINE_RE.test(a[i + 3]);
  if (key === pathKey(scripts.run, platform)) {
    if (!isHookNode(h.get('command'), platform)) return false;
    if (a[1] === '--athanor') return a.length === 2;
    return a[1] === '--handoff' ? WINDOW_ARG_RE.test(a[2] ?? '') && (a.length === 3 || linesAt(3)) : linesAt(1);
  }
  if (h.get('command') !== 'node') return false;
  if (key === pathKey(scripts.handoff, platform)) return a.length === 2 && WINDOW_ARG_RE.test(a[1]);
  return key === pathKey(scripts.usage, platform) && a[1] === 'hook' && linesAt(2);
}
const holdsPact = (group: any, scripts: HookScripts, platform: NodeJS.Platform) => innerHooks(group).some((h: any) => isPactHook(h, scripts, platform));

/** `group` with the pact's inner hooks taken out; null when that leaves it no inner hook. Other fields and hooks stay. */
function stripPact(group: any, scripts: HookScripts, platform: NodeJS.Platform) {
  const rest = innerHooks(group).filter((h: any) => !isPactHook(h, scripts, platform));
  if (!rest.length) return null;
  const g = new Map(group);
  g.set('hooks', rest);
  return g;
}

/** The first group that holds a pact hook, brought up to the overlay's `want`: replaced whole when it holds nothing else, else only its first pact hook is replaced and its other pact hooks go. */
function updatePact(group: any, want: any, scripts: HookScripts, platform: NodeJS.Platform) {
  const inner = innerHooks(group);
  const own = (h: any) => isPactHook(h, scripts, platform);
  if (inner.every(own)) return want;
  const at = inner.findIndex(own);
  const g = new Map(group);
  g.set('hooks', inner.flatMap((h: any, i: number) => (i === at ? [want.get('hooks')[0]] : own(h) ? [] : [h])));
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
  const out = new Map<string, any>(liveHooks ?? []);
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
export const eventShown = event => {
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

/** An older Claude Code ignores an event it doesn't know, so the dry run that adds the entry says which one it needs. */
const BATCH_NOTE = "  NOTE: the PostToolBatch hook needs Claude Code 2.1.318 or later; an older one skips it and says nothing. `claude --version` shows yours. On an older one, update it, or the pact's hand-off and usage reminders come only with your prompts.";

/**
 * The dry run's lines for the hook entries: each pact hook event added, updated
 * or removed, the live event cleaned and cut by eventShown.
 */
export function hookLines(live, overlay, compact) {
  const hp = hooksPlan(live, overlay.get('hooks') ?? null, compact);
  return [
    ...hp.events.map(([event, op]) => `  hook ${eventShown(event)}: ${op}`),
    ...(hp.events.some(([event, op]) => event === 'PostToolBatch' && op === 'added') ? [BATCH_NOTE] : []),
    ...hp.skipped.map(event => `  WARN: settings.json hooks.${eventShown(event)} is not a list; the pact's hook was not added there.`),
  ];
}

// ------------------------------------------------------------ the usage-pause hook

export const USAGE_SCRIPT_REL = `${HOOKS_DEST}usage-pause.mjs`;
const USAGE_SCRIPT_TOKEN = '__PACT_USAGE_SCRIPT__';
const USAGE_WEEKLY_TOKEN = '__PACT_USAGE_WEEKLY__';
const USAGE_SESSION_TOKEN = '__PACT_USAGE_SESSION__';
// The longest --wrap value the script takes (its WRAP_RE).
const WRAP_MAX = 8192;
// The pact's snapshot command at the start of a statusLine command; text after it (a hand edit) still marks the line as the pact's.
// The path is quoted (Claude Code's line, and Antigravity's on Windows) or bare (Antigravity's on macOS and Linux, and on Windows from an older install).
export const PACT_STATUS_RE = /^node (?:"([^"]+)"|([A-Za-z0-9_.\/:~+-]+)) snapshot (claude|antigravity)(?: --wrap ([A-Za-z0-9_-]+))?(?=$|\s)/;
/** The script path, harness and --wrap value of a PACT_STATUS_RE match. */
export const statusParts = (m: RegExpExecArray | null) => (m ? { script: m[1] ?? m[2], harness: m[3], wrap: m[4] } : null);
/** The Antigravity CLI's settings file, where its status line sits, home-relative. */
export const AG_CLI_SETTINGS = '.gemini/antigravity-cli/settings.json';
// The pact's status line there: stacked below the CLI's own (`stack_with_default`), not in place of it.
const AG_STATUS_TEMPLATE = new Map([['type', 'command'], ['command', `node ${'__PACT_USAGE_SCRIPT__'} snapshot antigravity`], ['stack_with_default', true]] as [string, any][]);
/** Whether a statusLine runs a command: Antigravity's `type` is optional, `command` its only kind. */
const commandLine = (v: any, harness: string) => isMap(v) && (v.get('type') === 'command' || (harness === 'antigravity' && !v.has('type')));

/**
 * What the usage hook needs from the install: `on`, `script` (the installed
 * script's absolute path, or null for no usage handling), `platform`, and the
 * two lines as the hook's arguments, `weekly` and `session`.
 */
type Usage = { on: boolean, script: string | null, platform: NodeJS.Platform, weekly?: string, session?: string };
export const NO_USAGE: Readonly<Usage> = Object.freeze({ on: false, script: null, platform: 'linux' as NodeJS.Platform });

/** The two lines the hook checks, as its arguments: usage-pause's value, else its default; usage-pause-session's, else off. */
export const usageLines = (parsed: { values: Map<string, string> }) => ({ weekly: parsed.values.get('usage-pause') ?? String(USAGE_PAUSE_DEFAULT), session: parsed.values.get('usage-pause-session') ?? 'off' });

/** A path as it stands, or null unless every character is one no shell and no splitter reads. */
export const barePath = (p: string) => (/^[A-Za-z0-9_.\/:~+-]+$/.test(p) ? p : null);

/**
 * The script's path as the status line's command names it, forward slashes on
 * Windows. Claude Code runs the line in a shell, and the Antigravity CLI runs a
 * quoted path on Windows since 1.6.2: the path goes in double quotes, null when it
 * holds a character a shell would read inside them. No one has seen a quoted path run in
 * the Antigravity CLI on macOS or Linux, where it goes bare.
 */
export const shellPath = (script: string, platform: NodeJS.Platform, harness: string = 'claude') => {
  const p = platform === 'win32' ? String(script).replaceAll('\\', '/') : String(script);
  if (harness === 'antigravity' && platform !== 'win32') return barePath(p);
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
export function ownStatusLine(v: any, key: string, platform: NodeJS.Platform, harness: string = 'claude'): { original: Map<string, any> | null } | null {
  if (!commandLine(v, harness) || typeof v.get('command') !== 'string') return null;
  const m = statusParts(PACT_STATUS_RE.exec(v.get('command')));
  if (!m || m.harness !== harness || pathKey(m.script, platform) !== key) return null;
  if (m.wrap === undefined) return { original: null };
  const text = Buffer.from(m.wrap, 'base64url').toString('utf8');
  if (Buffer.from(text, 'utf8').toString('base64url') !== m.wrap) return { original: null };
  const original = new Map<string, any>(v);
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
 */
export function statusLinePlan(live: Map<string, any>, overlay: Map<string, any> | null, usage: Usage, harness: string = 'claude') {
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

/** The key of the Antigravity CLI's status line entry. */
export const AG_STATUS_KEY = 'usage.antigravity.statusLine';
export const STATUS_LINES = Object.freeze({
  set: ["  set statusLine (the pact's snapshot command)"],
  wrapped: ['  statusLine: wraps your command', "  WARN: the pact's snapshot command now runs your status line command with the same input and shows its output; turning usage-pause off, or taking Claude Code out, puts yours back as it was."],
  updated: ['  statusLine: updated'],
  removed: ['  - statusLine'],
  restored: ['  statusLine: your command put back as it was'],
  unwrappable: ['  WARN: settings.json statusLine is not a command the pact can wrap; it is left as it is, so the hook gets no figures from the harness.'],
  'unsafe-path': ["  WARN: the hook script's path holds a character the harness's status line can't run (inside quotes for Claude Code, and for Antigravity on Windows; a space or any shell character for Antigravity elsewhere), so the pact sets no status line; the hook gets no figures from the harness."],
});

/**
 * The dry run's block for the usage hook: a header line with the two lines,
 * and what happens to statusLine. Names constants and the lines' values,
 * never the owner's command.
 */
export function usageBlock(live: Map<string, any>, overlay: Map<string, any>, usage: Usage) {
  const out = [`usage-pause: ${usage.on ? `on, weekly ${usage.weekly}, session ${usage.session}` : 'off'}`];
  out.push(...(STATUS_LINES[statusLinePlan(live, overlay, usage).op] ?? []));
  return out;
}

export type ListPlan = { add: string[], drop: string[], record: string[] };

// ------------------------------------------------------------ the Node the hooks name

/** A Node the POSIX hook may name by full path: absolute, a program called node, no control character. */
export const POSIX_HOOK_NODE_RE = /^\/[^\p{Cc}]*\/node$/u;

/** Whether a hook entry may name `p` as its Node: absolute, a program called node, no control character. */
const nodePathOk = (p: string, platform: NodeJS.Platform) => (platform === 'win32' ? /^[A-Za-z]:[\\/](?:[^\p{Cc}]*[\\/])?node\.exe$/iu : POSIX_HOOK_NODE_RE).test(p);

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
 */
export function installNode({ path, execPath, version, platform, realpath, isFile }: { path: string, execPath: string, version: string, platform: NodeJS.Platform, realpath: (p: string) => string, isFile: (p: string) => boolean }): { real: string, stable: string } {
  const resolved = (p: string) => {
    try {
      return realpath(p);
    } catch {
      return null;
    }
  };
  const real = resolved(execPath) ?? execPath;
  const win = platform === 'win32';
  const sep = win ? '\\' : '/';
  const parent = (p: string) => p.replace(/[\\/][^\\/]*$/, '');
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
 */
export function missingHookNodes(entries: { key: string, value: any }[], isFile: (p: string) => boolean) {
  const named = entries.flatMap(({ key, value }) => {
    // The record keeps a PreToolUse entry with its group.
    const hook = value?.hooks?.[0] ?? value;
    if (key.startsWith('hooks.')) return /[\\/]run\.mjs$/.test(String(hook?.args?.[0])) ? [hook.command] : [];
    if (!(key.startsWith('usage.') || key.startsWith('session.') || key.startsWith('athanor.')) || key === AG_STATUS_KEY) return [];
    const command = String(value?.command ?? value?.hooks?.[0]?.command);
    return /[\\/]run\.mjs" /.test(command) ? [command.split(' ')[0]] : [];
  });
  return [...new Map(named.toReversed().map(p => [p.replaceAll('\\', '/'), p])).values()].filter(p => p !== 'node' && !isFile(p));
}

/** The dry run's two lines for a Node the last install recorded that is gone. */
export const hookNodeGoneLines = (path: string) => [
  `WARN: the pact's hooks start ${formatPlain(path)}, which is gone, so none of their warnings or reminders shows.`,
  "NEXT: run this install's --apply with the Node you use now; it writes that Node's path into the hooks.",
];
/** Said for Codex and Antigravity when the Node's path can't go bare in a shell line. */
export const HOOK_NODE_NOTE = "NOTE: your Node's path holds a character a shell could misread, so the pact's hooks here start plain node, looked up on the PATH each time.";
