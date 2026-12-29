// What a save from the Scriptorium page writes (PACT-154): the page's setup,
// merged with the files already in the pact folder. The page bundles this for
// its previews and the setup it sends; builder/save.mts runs it on the setup.
// Nothing here reads a file, and it loads no node: built-in, so the page can hold it.
import { isInvisible, isRefused } from '../gates/shared.mts';
import { MODEL_NAMES, isObj, unknownInCells } from './parts.mjs';

/** One file of a setup, its path relative to ~/.pact, or for agents/<name>.md to ~/.claude. */
export type SaveFile = { path: string, text: string };
/** An app of the person's own, or their changes to one the pact knows, as config.json's harnesses.own holds it. */
export type OwnApp = { id: string, models?: Record<string, string>, agentModels?: Record<string, string>, [field: string]: any };
export type Harnesses = { install?: string[], own?: OwnApp[] };
/** What the person changed of the apps on the page. */
export type AppChanges = { take: Record<string, boolean>, models: Record<string, Record<string, string>>, add: Record<string, OwnApp>, remove: string[], agentModels: Record<string, Record<string, string | null>> };
/** What the merge needs of the pact and the page: the apps the pact knows, the settings it retired, and the ids that took an install when the page opened. */
export type Known = { known: readonly { id: string, models?: Record<string, string> }[], retiredSettings: readonly string[], startingInstall: string[] };
/** The page's half of builder.json: the parts that differ from the default, the Models list and the skill sources. */
export type BuilderHalf = { parts: Record<string, any>, models: string[], skills: unknown[] };
/** What the page last wrote into a folder: config.json and builder.json as written, and the config.json it went over. */
export type LastSave = { config: string, over: string | null, builder: string | null };

/** A character the installer's text scanner refuses: control, line-separator or invisible. */
export const refusedChar = (cp: number) => cp !== 9 && (isRefused(cp) || isInvisible(cp));

/** Whether a key or string anywhere in `v` holds a character the scanner refuses, or a lone surrogate; a line feed passes. */
export function holdsRefusedChar(v: unknown): boolean {
  if (typeof v === 'string') return [...v].some(ch => {
    const cp = ch.codePointAt(0);
    return cp !== 10 && (refusedChar(cp) || (cp >= 0xd800 && cp <= 0xdfff));
  });
  if (Array.isArray(v)) return v.some(holdsRefusedChar);
  return isObj(v) && Object.entries(v).some(([k, x]) => holdsRefusedChar(k) || holdsRefusedChar(x));
}

// ------------------------------------------------------------ agent files

/** An agent's name, and so its file's. */
export const AGENT_FILE_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const AGENT_FILE_MAX = 1024 * 1024;

/** The agent an own agent file's path names, or null for any other path. */
export const agentOf = (path: string) => /^agents\/(.*)\.md$/s.exec(path)?.[1] ?? null;

/** What is wrong with an own agent file, as plain phrases. */
export function agentFileProblems(name: string, text: string): string[] {
  const out = [];
  if (!AGENT_FILE_NAME_RE.test(name)) out.push('the name must be lowercase letters, digits and hyphens');
  const close = text.indexOf('\n---\n', 4);
  if (!text.startsWith('---\n') || close < 0) return [...out, 'the file must start with frontmatter between two --- lines'];
  if (!text.slice(4, close).split('\n').includes(`name: ${name}`)) out.push(`the frontmatter must say name: ${name}`);
  if (new TextEncoder().encode(text).length > AGENT_FILE_MAX) out.push('the file is larger than 1 MiB');
  if ([...text].some(ch => ch !== '\n' && refusedChar(ch.codePointAt(0)))) out.push('a control or invisible character');
  return out;
}

// ------------------------------------------------------------ apps

/** Whether the person changed any app on the page. */
export function harnessesChanged(c: Partial<AppChanges>) {
  return c.remove.length > 0 || [c.take, c.models, c.add, c.agentModels].some(o => Object.keys(o || {}).length > 0);
}

/** A configuration's harnesses key, `base` or undefined, with the page's `changes` applied: the key to write, or undefined for none. */
export function harnessesWith(base: Harnesses | undefined, changes: AppChanges, { known, startingInstall }: Known): Harnesses | undefined {
  const copy = v => JSON.parse(JSON.stringify(v));
  if (!harnessesChanged(changes)) return base && copy(base);
  const own: OwnApp[] = copy((base && base.own) || []).filter(e => !changes.remove.includes(e.id));
  const put = (entry: OwnApp) => {
    const at = own.findIndex(e => e.id === entry.id);
    if (at < 0) own.push(entry);
    else own[at] = entry;
  };
  for (const entry of Object.values(changes.add)) put(copy(entry));
  for (const [id, changed] of Object.entries(changes.models)) {
    const entry = own.find(e => e.id === id) || { id };
    // An entry's models replace the whole set, so the roles not changed come from the entry, else the pact's.
    const models = { ...(entry.models || known.find(k => k.id === id)?.models), ...changed };
    // An empty light model is no light model: the executor's is used.
    if (!models.light) delete models.light;
    entry.models = models;
    put(entry);
  }
  for (const [id, changed] of Object.entries(changes.agentModels || {})) {
    // Key by key, since the page only ever takes a model out; a field left empty goes.
    const entry = own.find(e => e.id === id) || { id };
    const map = { ...entry.agentModels };
    for (const [name, model] of Object.entries(changed)) if (model === null) delete map[name];
    if (Object.keys(map).length) entry.agentModels = map;
    else delete entry.agentModels;
    put(entry);
  }
  let install = (base && base.install) || null;
  if (Object.keys(changes.take).length) {
    // With no list there, the list starts as what takes an install with none.
    const list = new Set(install || startingInstall);
    for (const [id, on] of Object.entries(changes.take)) {
      if (on) list.add(id);
      else list.delete(id);
    }
    install = [...list];
  }
  // A known app's id alone overrides nothing.
  const entries = own.filter(e => Object.keys(e).length > 1 || !known.some(k => k.id === e.id));
  const out = { ...(install ? { install: [...install] } : {}), ...(entries.length ? { own: entries } : {}) };
  return Object.keys(out).length ? out : undefined;
}

/** What is said of a cell that gives an app nobody described its own effort. */
export const unknownApp = (id: string) => `a cell gives ${id} its own effort, and no app has that id`;

/** Why `config`, the configuration a save would write, can't stand, or null: a cell of the page's `parts` naming an app that is neither known nor among that configuration's own. */
export function unknownInConfig(parts: Record<string, any>, config: any, known: Known['known']): string | null {
  // A part left out is the default's, whose cells name known apps only.
  const whole = { tiers: [], sensitive: {}, workflowGraph: { stages: [] }, playbooks: [], ...parts };
  const [first] = unknownInCells(whole, [...known, ...(config.harnesses?.own ?? [])].map(h => h.id));
  return first ? `${first[0]}: ${unknownApp(first[1])}` : null;
}

// ------------------------------------------------------------ config.json

/** The top-level keys of `text`, a JSON object JSON.parse accepted, in order, repeats kept. */
function topKeys(text: string) {
  const keys: string[] = [];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      const raw = text.slice(i, j + 1);
      i = j;
      let k = j + 1;
      while (/\s/.test(text[k] || '')) k++;
      if (depth === 1 && text[k] === ':') keys.push(JSON.parse(raw));
    } else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth--;
  }
  return keys;
}

/** Whether `text`, a JSON object, gives a top-level key twice, case folded, which the installer refuses and JSON.parse hides. */
function keyTwice(text: string) {
  const keys = topKeys(text).map(k => k.toLowerCase());
  return new Set(keys).size !== keys.length;
}

/**
 * The files a save writes over `existing`, the text of the config.json already
 * in the folder, or null when there is none (#203), keeping its commands,
 * tools and harnesses, and each setting not in `settingsTouched`, the names of
 * those the person changed on the page. Until the person sets
 * the commands on the page (S10), a commands list already there is kept as it
 * stands; without this, a save would drop it and the next install would
 * delete the commands. A tools list is kept the same way (#280). A list set
 * on the page is written as set. The harnesses there are kept
 * too, with `changes`, what the page changed of them, applied over them.
 * A file that isn't JSON is never replaced. Returns { files } or { refuse }.
 */
export function keepFolderKeys(files: SaveFile[], existing: string | null, pact: Known, changes?: AppChanges, touched: Record<string, string[]> = {}, settingsTouched: string[] = []): { files?: SaveFile[], refuse?: string } {
  if (existing === null) return { files };
  let doc;
  try {
    doc = JSON.parse(existing);
  } catch {
    return { refuse: 'the folder already holds a config.json that is not valid JSON' };
  }
  const built = JSON.parse(files[0].text);
  if (!isObj(doc)) return { files };
  const changed = Boolean(changes) && harnessesChanged(changes);
  const kept = ['tools'].filter(k => Object.hasOwn(doc, k) && !Object.hasOwn(built, k));
  // Commands and commandsOff move together: left as is, both stay the folder's; set here, neither comes from the folder.
  if (!Object.hasOwn(built, 'commands') && !Object.hasOwn(built, 'commandsOff')) {
    if (Object.hasOwn(doc, 'commands')) kept.push('commands');
    if (Object.hasOwn(doc, 'commandsOff')) kept.push('commandsOff');
  }
  // The decision model goes with the tools list: left as is, both stay the folder's.
  if (Object.hasOwn(doc, 'decision-model') && !Object.hasOwn(built, 'tools')) kept.push('decision-model');
  if (!changed && Object.hasOwn(doc, 'harnesses')) kept.push('harnesses');
  // Agent settings: a field the person didn't change on the page (`touched`) stays the folder's; one they changed is the
  // page's, which writes nothing for the pact's own value. An agent saved with its own file takes none.
  const filed = new Set(files.map(f => agentOf(f.path)));
  const settings: [string, any][] = isObj(doc.agents) ? Object.entries(doc.agents).filter(([name, set]) => isObj(set) && !filed.has(name)) : [];
  // A setting the pact retired goes; the install only prints a line for one.
  const folderSettings = isObj(doc.settings) ? Object.entries(doc.settings).filter(([name]) => !pact.retiredSettings.includes(name) && !settingsTouched.includes(name)) : [];
  if (!kept.length && !changed && !settings.length && !folderSettings.length) return { files };
  if (keyTwice(existing)) return { refuse: 'the folder already holds a config.json that gives a key twice, which the installer refuses' };
  const config = JSON.parse(files[0].text);
  for (const k of kept) config[k] = doc[k];
  // The coverage hint is gone (PACT-392): the install skips its two names in an older file, and a save leaves them out.
  if (kept.includes('tools') && Array.isArray(config.tools)) config.tools = config.tools.filter(n => n !== 'coverage');
  if (config['decision-model'] === 'jev') delete config['decision-model'];
  if (folderSettings.length) config.settings = { ...config.settings, ...Object.fromEntries(folderSettings) };
  if (settings.length) {
    const written = config.agents || {};
    const merged = settings.map(([name, set]) => {
      const page = Object.hasOwn(written, name) ? written[name] : {};
      const out = { ...set, ...page };
      for (const f of ['model', 'effort']) {
        if (!(Object.hasOwn(touched, name) && touched[name].includes(f))) {
          if (Object.hasOwn(set, f)) out[f] = set[f];
        } else if (!Object.hasOwn(page, f)) delete out[f];
      }
      return [name, out];
    });
    const agents = Object.entries({ ...written, ...Object.fromEntries(merged) }).filter(([, set]) => Object.keys(set).length);
    if (agents.length) config.agents = Object.fromEntries(agents);
    else delete config.agents;
  }
  if (changed) {
    const harnesses = harnessesWith(doc.harnesses, changes, pact);
    if (harnesses) config.harnesses = harnesses;
    else delete config.harnesses;
  }
  return { files: [{ path: 'config.json', text: `${JSON.stringify(config, null, 2)}\n` }, ...files.slice(1)] };
}

/** The sections a configuration sets, by name (PACT-169): each part it edits, its sensitive key and its playbooks. */
export function configSections(config: any): string[] {
  if (!isObj(config)) return [];
  const names = [...(Array.isArray(config.edits) ? config.edits.map(e => e && e.mark) : []), ...(Object.hasOwn(config, 'sensitive') ? ['sensitive'] : []), ...(Array.isArray(config.workflows) ? config.workflows.map(w => w && `playbook ${w.id}`) : [])];
  return [...new Set(names.filter(n => typeof n === 'string'))];
}

/** The sections `existing`, the text of the folder's config.json or null, sets that a save of `config` leaves to the default (PACT-169). */
export function tiedSections(existing: string | null, config: any): string[] {
  let doc;
  try {
    doc = JSON.parse(existing);
  } catch {
    return [];
  }
  const now = configSections(config);
  return configSections(doc).filter(n => !now.includes(n));
}

// ------------------------------------------------------------ builder.json

// The part keys a builder file may hold, in the order a save writes them.
export const BUILDER_PART_KEYS = Object.freeze(['moves', 'tiers', 'sensitive', 'workflowGraph', 'playbooks', 'lenses', 'qualities', 'costLimits']);

/**
 * The builder file to save over `existing`, the text of the builder.json in
 * the folder or null (#262, D9): the file kept as it is, with the page's half
 * set in it, so a rebuilt page reloads the person's parts. `files` are the
 * setup's, whose agent files it holds too. Returns { text } or { refuse }.
 */
export function builderWith(existing: string | null, page: BuilderHalf, files: SaveFile[]): { text?: string, refuse?: string } {
  let doc = null;
  try {
    doc = JSON.parse(existing ?? 'null');
  } catch {
    return { refuse: 'the folder already holds a builder.json that is not valid JSON' };
  }
  // The file's own keys only: a workflow in it has skills of its own.
  const has = k => isObj(doc) && Object.hasOwn(doc, k);
  const modelsAtPact = JSON.stringify(page.models) === JSON.stringify(MODEL_NAMES);
  const agentFiles = Object.fromEntries(files.filter(f => agentOf(f.path) !== null).map(f => [agentOf(f.path), f.text]));
  // PACT-169: the file takes the default configuration as its base and holds only the parts that differ from its parts.
  const parts = Object.fromEntries(BUILDER_PART_KEYS.filter(k => Object.hasOwn(page.parts, k)).map(k => [k, page.parts[k]]));
  const keys = { base: 'default', ...parts, ...(modelsAtPact && !has('models') ? {} : { models: page.models }), ...(!Object.keys(agentFiles).length && !has('agentFiles') ? {} : { agentFiles }), ...(!page.skills.length && !has('skills') ? {} : { skills: page.skills }) };
  if (existing === null) return { text: `${JSON.stringify({ schema: 1, ...keys }, null, 2)}\n` };
  if (!isObj(doc)) return { refuse: 'the folder already holds a builder.json that is not a JSON object' };
  if (keyTwice(existing)) return { refuse: 'the folder already holds a builder.json that gives a key twice' };
  // #564: a file a save writes never holds settings, so a retired setting an older file carried goes.
  // A part key the page owns goes too, unless it still differs from the default (PACT-169).
  const rest = Object.fromEntries(Object.entries(doc).filter(([k]) => k !== 'settings' && k !== 'base' && !BUILDER_PART_KEYS.includes(k)));
  return { text: `${JSON.stringify({ ...rest, ...keys }, null, 2)}\n` };
}

// ------------------------------------------------------------ a second save from one page

/**
 * What a save goes over: the folder's config.json, `text`, or null for none;
 * and when that is still what this page `last` wrote there, what the page's
 * first save found instead. So a change undone since leaves nothing behind.
 */
export const savedOver = (text: string | null, last: LastSave | null) => (last && text === last.config ? last.over : text);

/** What is said when the folder's files, null for none, are not what the page's `last` save there wrote: a sentence each. */
export function changedSince(last: LastSave | null, config: string | null, builder: string | null): string[] {
  if (!last) return [];
  const out = [];
  if (config === null) out.push('config.json was gone from the folder, so this save wrote a new one, without what it leaves to your file, such as your own apps, commands and tools.');
  else if (config !== last.config) out.push("config.json changed after the Scriptorium page's last save. The page's changes were written over it, and one you have undone since may still be in it. Check it against config.json.bak, the file as it was.");
  if (builder !== null && builder !== last.builder) out.push("builder.json changed after the Scriptorium page's last save. Its tiers, workflows and other parts are now as the page has them. The file as it was is in builder.json.bak.");
  return out;
}

// ------------------------------------------------------------ the setup

/** What the page sends or copies. `sha256` is of the rest, as compact JSON; a browser with no crypto.subtle leaves it out. */
export type Setup = {
  scriptorium: 1, about: string, page: string, files: SaveFile[],
  changes: { harnesses: AppChanges, startingInstall: string[], agents: Record<string, string[]>, settings: string[] },
  builder: BuilderHalf, sha256?: string,
};
