// Codex's files: its config.toml and the two rules files the install writes.
// Decisions only, with no I/O, as gates/install-core.mts says. Nothing here runs on import.
import { envGlob } from '../pact/guard/env-glob.mts';
import { CODEX_GH_MATCH, CODEX_GH_PREFIX, GIT_NETWORK } from '../pact/guard/github-commands.mts';
import { CODEX_CONFIG_REL, CODEX_ENV_TABLE, CODEX_HANDOFFS_KEY, CODEX_HANDOFFS_TABLE, CODEX_HANDOFFS_TABLE_KEY, CODEX_LOGIN_KEY } from './install-core.mts';
import { strayAppKeys } from './install-identity-core.mts';

// ------------------------------------------------------------ Codex's rules files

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
  const quoted = (words: readonly string[]) => words.map(w => `"${w}"`).join(', ');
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
 */
export function codexCleanerRulesText(path: string, node: string) {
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

// ------------------------------------------------------------ Codex's shell environment policy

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

/** Whether a record entry is one of the Codex gh environment's. @param {{ path: string, key: string }} e */
export const isCodexEnvEntry = e => e.path === CODEX_CONFIG_REL && (e.key.startsWith(`${CODEX_ENV_TABLE}.`) || e.key === CODEX_LOGIN_KEY);

/** A TOML basic string holding `v`, or null when `v` holds a quote or a control character, which the install refuses (S5.2). */
export const tomlString = (v: string) => (/["\p{Cc}]/u.test(v) ? null : `"${v.replaceAll('\\', '\\\\')}"`);

/** The TOML version the parser reads, pinned so a package bump can't widen what it takes (PACT-315 D1). */
const TOML_OPTIONS = Object.freeze({ tomlVersion: '1.0.0' });
/** A key node's segments, decoded. */
const tomlKeySegs = (key: any) => key.keys.map((k: any) => (k.type === 'TOMLBare' ? k.name : k.value));

/**
 * The TOML parsers, loaded through the pact's one loader only when Codex's plan runs (PACT-315 D6): smol-toml, which decides whether the file is TOML, as
 * the guard reads it, and toml-eslint-parser, whose syntax tree gives each statement's lines, which parsed values
 * don't hold and the plan needs to edit the file in place. Null when either won't load. This file imports no package:
 * the loader comes in through Node's require, by path from here.
 */
function tomlParsers(): { parse: (text: string) => unknown, parseTOML: (text: string, options: object) => any } | null {
  try {
    const loader = process.getBuiltinModule('node:module').createRequire(import.meta.url)('../pact/deps-load.mts');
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
 * @param text the file's text, its byte-order mark left out, which the lines are counted in
 */
function tomlStatements(text: string, { parse, parseTOML }: NonNullable<ReturnType<typeof tomlParsers>>): { stmts: { kind: 'header' | 'array-header' | 'kv', path: string[], from: number, to: number, value: any }[] } | { unreadable: true } {
  let ast;
  try {
    parse(text);
    ast = parseTOML(text, TOML_OPTIONS);
  } catch {
    return { unreadable: true };
  }
  const stmts = [];
  const kv = (n: any, table: string[]) => ({ kind: 'kv' as const, path: [...table, ...tomlKeySegs(n.key)], from: n.loc.start.line - 1, to: n.loc.end.line - 1, value: n.value });
  for (const n of ast.body[0].body) {
    if (n.type === 'TOMLKeyValue') {
      stmts.push(kv(n, []));
      continue;
    }
    const path = tomlKeySegs(n.key);
    const at = n.loc.start.line - 1;
    stmts.push({ kind: n.kind === 'array' ? ('array-header' as const) : ('header' as const), path, from: at, to: at, value: null });
    for (const k of n.body) stmts.push(kv(k, path));
  }
  return { stmts };
}

/** A TOML value node's string, or null for any other value. */
const tomlPlainString = (v: any) => (v?.type === 'TOMLValue' && v.kind === 'string' ? v.value : null);
/** A TOML array node's strings, or null for anything else. */
const tomlStringArray = (v: any): string[] | null => {
  if (v?.type !== 'TOMLArray') return null;
  const items = v.elements.map(tomlPlainString);
  return items.every((x: string | null) => x !== null) ? items : null;
};

/**
 * The plan for Codex's gh environment in config.toml (PACT-254 S5.2): `next` (the file's new text, or undefined
 * when it stays), `set` and `drop` (keys), `record` (key to value, what the record holds next) and a `refusal`
 * ({ rule, why }, naming keys only, never a value or a line) or null. On, each wanted key is written into
 * [shell_environment_policy.set] where its live value differs; a key there is the install's own only when the record
 * lists it with that value, and any other, or one that differs from a wanted key only in letter case, is the owner's
 * and a conflict. Off, or a recorded key no longer wanted, a recorded key goes only while its value is the recorded
 * one, and a table left with nothing in it goes. Every other byte is kept, its line endings included.
 * @param text config.toml's text, null when there is none
 */
export function codexEnvPlan(text: string | null, { on, recorded, wanted }: { on: boolean, recorded: Record<string, string>, wanted: Map<string, string> }) {
  const unchanged: { next: string | undefined, set: string[], drop: string[], record: Record<string, string>, refusal: { rule: string, why: string } | null } = { next: undefined, set: [], drop: [], record: {}, refusal: null };
  const refusal = (rule: string, why: string) => ({ ...unchanged, record: { ...recorded }, refusal: { rule, why } });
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
/** Whether a record entry is the pact's Codex writable root (or its created-table marker) for `~/.pact/handoffs`. */
export const isCodexHandoffsEntry = (e: { path: string, key: string }) => e.path === CODEX_CONFIG_REL && (e.key === CODEX_HANDOFFS_KEY || e.key === CODEX_HANDOFFS_TABLE_KEY);

/**
 * Insert a TOML string item into an existing `TOMLArray` node using character ranges, preserving every other byte (quotes, comments, formatting).
 */
function insertIntoTomlArray(body: string, arrayNode: any, itemLiteral: string, eol: string) {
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

/**
 * Remove the element matching `value` from an existing `TOMLArray` node using character ranges, preserving every other byte.
 */
function removeFromTomlArray(body: string, arrayNode: any, value: string) {
  const elements = arrayNode.elements;
  const idx = elements.findIndex((el: any) => tomlPlainString(el) === value);
  if (idx < 0 || elements.length <= 1) return null;
  const el = elements[idx];
  const lineStart = body.lastIndexOf('\n', el.range[0] - 1) + 1;
  const eolIdx = body.indexOf('\n', el.range[1]);
  const lineEnd = eolIdx >= 0 ? eolIdx + 1 : body.length;
  const sharesLine = elements.some((other: any, i: number) => i !== idx && other.range[0] < lineEnd && other.range[1] > lineStart);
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
 * @param text config.toml's text, null when there is none
 */
export function codexHandoffsPlan(text: string | null, { on, recorded, path, createdTable = false }: { on: boolean, recorded: string | null, path: string, createdTable?: boolean }) {
  const unchanged: { next: string | undefined, action: 'added' | 'removed' | null, record: string | null, createdTable: boolean, refusal: { rule: string, why: string } | null } = { next: undefined, action: null, record: null, createdTable: false, refusal: null };
  const refusal = (rule: string, why: string) => ({ ...unchanged, record: recorded, createdTable, refusal: { rule, why } });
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
  let rootsStmt: { kind: 'header' | 'array-header' | 'kv', path: string[], from: number, to: number, value: any } | null = null;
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

  /** Verify planned TOML parses cleanly and holds the exact expected list of roots. */
  const verifyPlanned = (nextBody: string, expected: string[], forbidden: string | null) => {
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
      const removed = removeFromTomlArray(nextBody, rootsStmt.value, recorded as string);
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

// ------------------------------------------------------------ what the final check reads in config.toml

/**
 * Whether config.toml's text holds the pact's own keys as the plan left them (PACT-470): each key of `env` with its
 * value and `root` among the writable roots, and none of `envGone`, `rootGone` or, with `policyGone`, the old shell
 * policy line. Everything else in the file is the owner's and is not read. False when the text can't be read.
 */
export function codexConfigHolds(text: string | null, { env, envGone, root, rootGone, policyGone }: { env: Record<string, string>, envGone: Record<string, string>, root: string | null, rootGone: string | null, policyGone: boolean }) {
  let doc: any;
  try {
    doc = tomlParsers()!.parse((text ?? '').replace(/^\uFEFF/, ''));
  } catch {
    return false;
  }
  const set = doc.shell_environment_policy?.set;
  const is = ([k, v]: [string, string]) => (k === CODEX_LOGIN_KEY ? String(doc[k]) === v : set?.[k] === v);
  const roots = doc[CODEX_HANDOFFS_TABLE]?.writable_roots;
  const has = (path: string) => Array.isArray(roots) && roots.includes(path);
  return Object.entries(env).every(is) && !Object.entries(envGone).some(is) && (root === null || has(root)) && (rootGone === null || !has(rootGone)) && !(policyGone && text !== null && withoutShellPolicy(Buffer.from(text, 'utf8')) !== undefined);
}
