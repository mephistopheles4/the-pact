// What the install puts into each harness's own files, as parts and forms (PACT-379).
// A part is named by what it is for, so one harness's gap shows against the others.
// A form is how the part is written: its file, its structure, its key names and each
// value's type, one line per key. It never holds a command, a path, a text or what a
// list contains, so an ordinary edit leaves it as it was.
//
// Pure decisions over files handed in: importing this file touches nothing.
import { depsRequire } from '../../pact/deps-load.mts';

const RECORD_FILE = 'harnesses/verified.json';
const TABLE = 'gates/tests/harness-parts.mts';

/** The parts whose place is a key: [file, key path, part]. The first row whose path starts the key's wins. */
const KEYS = Object.freeze([
  ['.claude/settings.json', 'permissions.deny', 'guard'],
  ['.claude/settings.json', 'permissions.ask', 'guard'],
  ['.claude/settings.json', 'permissions.allow', 'allow-rules'],
  ['.claude/settings.json', 'permissions.defaultMode', 'auto-mode'],
  ['.claude/settings.json', 'skipAutoPermissionPrompt', 'auto-mode'],
  ['.claude/settings.json', 'autoCompactWindow', 'hand-off'],
  ['.claude/settings.json', 'statusLine', 'status-line'],
  ['.claude/settings.json', 'env', 'github-app'],
  ['.codex/config.toml', 'allow_login_shell', 'github-app'],
  ['.codex/config.toml', 'shell_environment_policy.set', 'github-app'],
  ['.codex/config.toml', 'sandbox_workspace_write.writable_roots', 'hand-off'],
  ['.gemini/antigravity-cli/settings.json', 'statusLine', 'status-line'],
  ['.gemini/antigravity-cli/settings.json', 'permissions.allow', 'allow-rules'],
  ['.gemini/config/config.json', 'userSettings.globalPermissionGrants.allow', 'allow-rules'],
]);
/** Maps whose keys are names a person or a tool picks, not the harness's own keys. */
const NAME_MAPS = Object.freeze(['env', 'shell_environment_policy.set']);
/** run.mjs runs each hook whose arguments it is given. */
const RUN_ARGS = Object.freeze({ '--handoff': 'hand-off', '--weekly': 'usage', '--session': 'usage', '--athanor': 'athanor' });

type File = { text: string; link?: boolean };
/** Harness, then part, then its lines. */
type Forms = Record<string, Record<string, string[]>>;

const isObject = (v: any) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One line per leaf of `value`: its key path and its type, list items merged. */
function leaves(value: any, at: string): string[] {
  if (Array.isArray(value)) return value.length ? value.flatMap(v => leaves(v, `${at}[]`)) : [`${at}[]`];
  if (!isObject(value)) return [`${at}: ${value === null ? 'null' : typeof value}`];
  if (at && Object.keys(value).length === 0) return [`${at}: {}`];
  return Object.entries(value).flatMap(([k, v]) => leaves(v, `${at ? `${at}.` : ''}${NAME_MAPS.includes(at) ? '<name>' : k}`));
}

/** A file as a document: JSON, TOML, YAML, or a Markdown file's header; null for one with none. */
function documentOf(rel: string, text: string): any {
  if (rel.endsWith('.json')) return JSON.parse(text);
  if (rel.endsWith('.toml')) return depsRequire('smol-toml').parse(text);
  if (rel.endsWith('.yaml')) return depsRequire('yaml').parse(text);
  const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  return header ? depsRequire('yaml').parse(header[1]) : null;
}

/** The form of a whole file, under the name `shown`. */
function fileForm(shown: string, rel: string, text: string) {
  const doc = documentOf(rel, text);
  return doc === null ? [`${shown}: text`] : leaves(doc, '').map(l => `${shown}: ${l}`);
}

/** The form of a Codex rules file: each call's name and its argument names, one argument a line or all on one; and whether any other text is left. */
function rulesForm(rel: string, text: string) {
  const bare = text.replace(/\r/g, '').replace(/^\s*#.*$/gm, '').replace(/"(?:[^"\\]|\\.)*"/g, '""');
  const call = /^(\w+)\(([\s\S]*?)\)$/gm;
  const lines = [...bare.matchAll(call)].map(([, name, body]) => `${rel}: ${name}(${[...body.matchAll(/(?:^|, )\s*(\w+) = /gm)].map(m => m[1]).sort().join(', ')})`);
  return { lines, unread: lines.length === 0 || bare.replace(call, '').trim() !== '' };
}

/** The parts one hook serves, from the script it starts and that script's arguments. A name that starts with `hook ` is a hook no part claims. */
function hookParts(hook: any, id: string): string[] {
  const words = [hook.command, ...(hook.args ?? [])].join(' ').replaceAll('\\', '/');
  const script = /\.pact\/([\w-]+)\/([\w-]+)\.(?:mjs|cmd)/.exec(words);
  if (!script) return ['hook that starts no script of the pact'];
  if (script[1] === 'guard' && script[2] === id) return ['guard'];
  if (script[2] !== 'run') return [`hook ${script[2]}`];
  const args = words.slice(script.index + script[0].length).match(/--[a-z-]+/g);
  return [...new Set((args ?? ['with no argument']).map(a => RUN_ARGS[a] ?? `hook run ${a}`))];
}

/**
 * The parts found in `files` (path under the home folder, to its text), and what no part covers.
 */
export function partsOf(files: Record<string, File>, known: any[]): { forms: Forms; unknown: string[] } {
  const found: Record<string, Record<string, Set<string>>> = Object.fromEntries(known.map(h => [h.id, {}]));
  const unknown = new Set<string>();
  const add = (id: string, part: string, lines: string[]) => {
    found[id][part] ??= new Set();
    for (const l of lines) found[id][part].add(l);
  };
  const plain = (p: string) => p.replace(/^~\//, '');
  for (const [rel, { text, link = false }] of Object.entries(files)) {
    const h = known.find(x => [x.rules.path, x.agents.dir, x.skills?.dir, x.commands?.dir, x.hooks.file].some(p => p && plain(p).split('/')[0] === rel.split('/')[0]));
    const under = (dir?: string) => (dir && rel.startsWith(`${plain(dir)}/`) ? rel.slice(plain(dir).length + 1) : null);
    if (!h) unknown.add(rel);
    else if (rel === plain(h.rules.path)) add(h.id, 'rules', fileForm(rel, rel, text));
    else if (under(h.agents.dir)) add(h.id, 'agents', fileForm(rel.replace(/[^/]+(\.\w+)$/, '<name>$1'), rel, text));
    else if (under(h.commands?.dir)) add(h.id, 'commands', fileForm(rel.replace(/[^/]+(\.\w+)$/, '<name>$1'), rel, text));
    else if (under(h.skills?.dir)) {
      const [, ...rest] = under(h.skills.dir).split('/');
      add(h.id, 'commands', fileForm(`${plain(h.skills.dir)}/<name> (${link ? 'link' : 'folder'})/${rest.join('/')}`, rel, text));
    } else if (/^\.codex\/rules\/[^/]+\.rules$/.test(rel)) {
      const { lines, unread } = rulesForm(rel, text);
      add(h.id, 'allow-rules', lines);
      if (unread) unknown.add(`${rel}: text that is no rule this test can read`);
    }
    else if (rel === plain(h.hooks.file) || KEYS.some(([file]) => file === rel)) {
      const doc = documentOf(rel, text);
      if (rel === plain(h.hooks.file)) {
        // Claude Code and Codex keep every event under `hooks`; Antigravity keeps them under a group's name.
        for (const [group, events] of Object.entries(doc).filter(([k]) => h.hooks.format === 'antigravity' || k === 'hooks')) {
          if (!isObject(events)) continue;
          for (const [event, entries] of Object.entries(events)) {
            // What is no list, or an empty one, stays in the document and is reported as unknown.
            if (!Array.isArray(entries) || entries.length === 0) continue;
            // Hooks that share an entry are judged one by one, so a new one can't hide behind a known one.
            for (const one of entries.flatMap(e => (e.hooks?.length ? e.hooks.map(x => ({ ...e, hooks: [x] })) : [e]))) {
              for (const part of hookParts(one.hooks?.[0] ?? one, h.id)) add(h.id, part, leaves([one], `${group}.${event}`).map(l => `${rel}: ${l}`));
            }
            delete events[event];
          }
          if (Object.keys(events).length === 0) delete doc[group];
        }
      }
      for (const l of leaves(doc, '')) {
        const row = KEYS.find(([file, key]) => file === rel && (l === key || [':', '.', '['].some(c => l.startsWith(key + c))));
        if (row) add(h.id, row[2], [`${rel}: ${l}`]);
        else unknown.add(`${rel}: ${l}`);
      }
    } else unknown.add(rel);
  }
  const forms = Object.fromEntries(Object.entries(found).map(([id, parts]) => [id, Object.fromEntries(Object.entries(parts).map(([p, lines]) => [p, [...lines].sort()]))]));
  return { forms, unknown: [...unknown] };
}

const FIELDS = Object.freeze({
  checked: ['form', 'claim', 'date', 'version', 'os', 'how', 'evidence'],
  unproved: ['form', 'claim', 'issue'],
  missing: ['claim', 'issue'],
});
/** The form an entry records for `system`: one list for every system, or an object with a list for each, both given. */
const formFor = (e: any, system: 'windows' | 'posix'): string[] => (isObject(e.form) ? e.form[system] : e.form);
/** What is wrong with an entry on its own, or null. */
function entryFault(e: any, exists: (rel: string) => boolean): string | null {
  const fields = Object.hasOwn(FIELDS, e.status) ? FIELDS[e.status] : null;
  if (fields === null) return `its status is not ${Object.keys(FIELDS).join(', ')}`;
  const lacks = fields.filter(f => !(f === 'form' && isObject(e.form) ? Object.keys(e.form) : e[f])?.length);
  if (lacks.length) return `a ${e.status} entry lacks ${lacks.join(', ')}`;
  if (isObject(e.form) && (Object.keys(e.form).sort().join() !== 'posix,windows' || !e.form.windows.length || !e.form.posix.length)) return 'its form by system is not a list for windows and one for posix';
  if (e.status !== 'checked') return /^PACT-\d+$/.test(e.issue) ? null : 'its issue is not a PACT- id';
  if (e.how !== 'probe') return 'its how is not probe: reading the docs or the source is not a check';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return 'its date is not YYYY-MM-DD';
  return exists(e.evidence) ? null : 'its evidence file does not exist';
}

/** The hook events a form's lines name. */
const eventsOf = (lines: string[]) => new Set(lines.map(l => /: [\w-]+\.([A-Z]\w*)\[\]/.exec(l)?.[1]).filter(Boolean));

/**
 * Every way the parts found and the record disagree, each as a text that names the part, the harness and the file.
 * `system` is the one the files were installed on; a form recorded by system is held to that system's list alone.
 */
export function check({ forms, unknown }: { forms: Forms; unknown: string[] }, record: any, exists: (rel: string) => boolean, system: 'windows' | 'posix' = process.platform === 'win32' ? 'windows' : 'posix'): string[] {
  const ids = Object.keys(forms);
  const out = unknown.map(u => `no part covers ${u}\nNEXT: add it to the table in ${TABLE}, then record its part for every harness in ${RECORD_FILE}.`);
  const parts = new Set(ids.flatMap(id => [...Object.keys(forms[id]), ...Object.keys(record[id]?.parts ?? {})]));
  for (const part of [...parts].sort()) {
    for (const id of ids) {
      const entry = record[id]?.parts?.[part];
      const now = forms[id][part];
      const say = (why: string, more: string[] = []) => out.push([
        `${part} on ${id}: ${why} (${RECORD_FILE})`,
        ...more,
        ...(now ? [`  its form now: ${JSON.stringify(now)}`] : []),
        part.startsWith('hook ')
          ? `NEXT: say which part this hook serves, in hookParts or RUN_ARGS in ${TABLE}, then record that part for every harness in ${RECORD_FILE}.`
          : now
            ? `NEXT: try the part on the real ${id} and record that under ${id}.parts in ${RECORD_FILE}, or record it as unproved with the issue that tracks ${id}'s gaps.`
            : `NEXT: build the part for ${id}, or record it as missing under ${id}.parts in ${RECORD_FILE}, with the issue that tracks ${id}'s gaps. If the pact no longer has this part on any harness, delete its entries.`,
      ].join('\n'));
      if (!entry) {
        say(now ? 'it ships with no record' : 'it is not written there, and no record says so');
        continue;
      }
      const fault = entryFault(entry, exists);
      if (fault) say(fault);
      else if (entry.status === 'missing' ? now : !now) say(now ? 'the record says it is missing, and it is written' : 'the record has it, and it is no longer written');
      else if (now) {
        const form = formFor(entry, system);
        const [added, gone] = [now.filter(l => !form.includes(l)), form.filter(l => !now.includes(l))];
        const before = eventsOf(form);
        const events = [...eventsOf(added)].filter(e => !before.has(e));
        const asks = events.length ? [`  new hook event: ${events.join(', ')}. Do ${ids.filter(x => x !== id).join(' and ')} need the same?`] : [];
        if (added.length || gone.length) say('its form is not the one recorded', [...added.map(l => `  + ${l}`), ...gone.map(l => `  - ${l}`), ...asks]);
      }
    }
  }
  return out;
}
