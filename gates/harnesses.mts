// The harness descriptions: where each harness keeps each part,
// read from the commit's harnesses/known.json and the person's own entries, and
// which of them an install takes. Pure decisions, no I/O: whether a path sits
// in a git work tree, and which detect folders exist, are the runner's facts,
// handed in. Each refusal is an install-core Refusal with one rule id.
//
// Nothing here runs on import. Imports install-core.mts and shared.mts only.

import { NEUTRAL_REL as NEUTRAL, PACT_ID, Refusal, formatPlain, isSecretStore } from './install-core.mts';
import { AGENT_EFFORTS, AGENT_MODEL_RE, HARNESS_ID_RE as ID_RE } from './shared.mts';

export const KNOWN_REL = 'harnesses/known.json';
export const AGENT_FORMATS = Object.freeze(['claude-md', 'codex-toml', 'antigravity-md']);
export const HOOK_FORMATS = Object.freeze(['claude', 'codex', 'antigravity']);
export const CAPABILITIES = Object.freeze(['subagents', 'tool-limits', 'cleaner', 'archive', 'native-rules', 'settings-env', 'hook-ask', 'hook-trust', 'explicit-skills', 'skill-copies', 'skill-copies-posix']);
// One path segment below the home folder: a plain name, a leading dot allowed, never . or .., none ending in a dot.
const SEGMENT_RE = /^\.?[A-Za-z0-9_-](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?$/;
// A model name in `models` may hold this once: the agent or the tier table gives the effort.
export const EFFORT_SLOT = '<effort>';
const NAME_MAX = 64;
const MODEL_NAME_MAX = 128;
const CAP_MAX = 16 * 1024 * 1024;

// Each part's keys: its path key, and the others.
const PARTS: Readonly<Record<string, { path: string, more: string[], ext?: string, formats?: readonly string[] }>> = Object.freeze({
  rules: { path: 'path', more: ['cap', 'sharedCap'], ext: '.md' },
  agents: { path: 'dir', more: ['format'], formats: AGENT_FORMATS },
  skills: { path: 'dir', more: [] },
  commands: { path: 'dir', more: [] },
  hooks: { path: 'file', more: ['format'], formats: HOOK_FORMATS, ext: '.json' },
});
const FIELDS = Object.freeze(['id', 'name', 'detect', ...Object.keys(PARTS), 'models', 'agentModels', 'agentModelNames', 'efforts', 'defaultInstall', 'capabilities']);
// An agent's name in agentModels; `*` stands for every agent the entry doesn't name.
const AGENT_KEY_RE = /^(?:\*|[a-z][a-z0-9-]{0,63})$/;

const refuse = (rule, why) => {
  throw new Refusal(rule, why);
};
const isObject = v => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A description's path as one relative to the home folder, with forward
 * slashes: `~/x`, or a full path under the home folder (compared without
 * regard to case on Windows and macOS), outside the neutral home. Refuses
 * `harness-path` otherwise; the path itself is never printed.
 */
function homeRel(value, where, { home, platform }) {
  const bad = why => refuse('harness-path', `${where} ${why}.`);
  if (typeof value !== 'string') bad('is not text');
  const win = platform === 'win32';
  const slashed = s => (win ? s.replaceAll('\\', '/') : s);
  let rest;
  const v = slashed(value);
  if (v.startsWith('~/')) rest = v.slice(2);
  else {
    const root = `${slashed(home).replace(/\/+$/, '')}/`;
    const fold = s => (win || platform === 'darwin' ? s.toLowerCase() : s);
    if (!fold(v).startsWith(fold(root))) bad('is not a full path under the home folder, or ~/ and a path');
    rest = v.slice(root.length);
  }
  const segs = rest.split('/');
  if (!segs.every(s => SEGMENT_RE.test(s))) bad("holds a part that is empty, . or .., ends in a dot, or has a character outside letters, digits, '.', '_' and '-'");
  if (segs[0].toLowerCase() === NEUTRAL) bad(`is inside ~/${NEUTRAL}`);
  if (isSecretStore(segs.join('/'))) bad('is a secret store the pact never touches');
  return segs.join('/');
}

/** Whether `v` is the efforts a harness takes: some of the five, each once, in their order. */
const effortList = v => Array.isArray(v) && v.length > 0 && v.every(e => AGENT_EFFORTS.includes(e)) && v.every((e, i) => i === 0 || AGENT_EFFORTS.indexOf(v[i - 1]) < AGENT_EFFORTS.indexOf(e));

/**
 * One entry's given fields, checked and with paths made home-relative.
 * `ctx.inWorkTree` null skips the work-tree check.
 */
function checkFields(entry, id, ctx): Partial<Record<'name' | 'detect' | 'rules' | 'agents' | 'skills' | 'commands' | 'hooks' | 'models' | 'agentModels' | 'agentModelNames' | 'efforts' | 'defaultInstall' | 'capabilities', any>> {
  const out: ReturnType<typeof checkFields> = {};
  const shown = `the harness ${id}'s`;
  const path = (value, where) => {
    const rel = homeRel(value, `${shown} ${where}`, ctx);
    if (ctx.inWorkTree && ctx.inWorkTree(`${ctx.home}/${rel}`)) refuse('harness-path', `${shown} ${where} is inside a git work tree.`);
    return rel;
  };
  for (const key of Object.keys(entry)) if (!FIELDS.includes(key)) refuse('harness-field', `${shown} entry holds ${formatPlain(key).slice(0, 40)}, a field the pact does not know.`);
  if (Object.hasOwn(entry, 'name')) {
    const n = entry.name;
    if (typeof n !== 'string' || !n.trim() || n.length > NAME_MAX || formatPlain(n) !== n) refuse('harness-shape', `${shown} name is not a line of at most ${NAME_MAX} characters.`);
    out.name = n;
  }
  if (Object.hasOwn(entry, 'detect')) out.detect = path(entry.detect, 'detect');
  for (const [part, spec] of Object.entries(PARTS)) {
    if (!Object.hasOwn(entry, part) || entry[part] === undefined) continue;
    const v = entry[part];
    if (!isObject(v) || !Object.hasOwn(v, spec.path)) refuse('harness-shape', `${shown} ${part} is not an object with ${spec.path}.`);
    for (const key of Object.keys(v)) if (key !== spec.path && !spec.more.includes(key)) refuse('harness-field', `${shown} ${part} holds a field the pact does not know.`);
    const made = { [spec.path]: path(v[spec.path], `${part}.${spec.path}`) };
    // The rules file is written whole and the hooks file merged into, so neither may be any file at all.
    if (spec.ext && !made[spec.path].toLowerCase().endsWith(spec.ext)) refuse('harness-path', `${shown} ${part}.${spec.path} is not a ${spec.ext} file.`);
    if (spec.formats) {
      if (!spec.formats.includes(v.format)) refuse('harness-format', `${shown} ${part}.format is not one of ${spec.formats.join(', ')}.`);
      made.format = v.format;
    }
    if (part === 'rules') {
      for (const key of spec.more) {
        const n = v[key] ?? null;
        if (n !== null && !(Number.isInteger(n) && n > 0 && n <= CAP_MAX)) refuse('harness-shape', `${shown} rules.${key} is not a whole number of bytes.`);
        made[key] = n;
      }
    }
    out[part] = made;
  }
  if (Object.hasOwn(entry, 'models')) {
    const m = entry.models;
    const ok = isObject(m) && Object.keys(m).every(k => ['planning', 'executor', 'light'].includes(k)) && ['planning', 'executor'].every(k => typeof m[k] === 'string') && Object.values(m).every(x => typeof x === 'string' && AGENT_MODEL_RE.test(x) && x.split(EFFORT_SLOT).length <= 2);
    if (!ok) refuse('harness-shape', `${shown} models is not planning, executor and an optional light, each one word holding ${EFFORT_SLOT} at most once.`);
    out.models = { planning: m.planning, executor: m.executor, light: m.light ?? null };
  }
  if (Object.hasOwn(entry, 'agentModels')) {
    const a = entry.agentModels;
    const ok = isObject(a) && Object.entries(a).every(([k, v]) => AGENT_KEY_RE.test(k) && typeof v === 'string' && AGENT_MODEL_RE.test(v) && !v.includes(EFFORT_SLOT));
    if (!ok) refuse('harness-shape', `${shown} agentModels is not an agent name or * for each model, each one word without ${EFFORT_SLOT}.`);
    out.agentModels = { ...a };
  }
  if (Object.hasOwn(entry, 'agentModelNames')) {
    const n = entry.agentModelNames;
    // A name goes into the rules between backticks, on one line.
    const ok = isObject(n) && Object.entries(n).every(([k, v]) => AGENT_MODEL_RE.test(k) && !k.includes(EFFORT_SLOT) && typeof v === 'string' && v.trim() !== '' && v.length <= MODEL_NAME_MAX && formatPlain(v) === v && !v.includes('`'));
    if (!ok) refuse('harness-shape', `${shown} agentModelNames is not a name for each model: the model one word without ${EFFORT_SLOT}, the name one line of at most ${MODEL_NAME_MAX} characters with no backtick.`);
    out.agentModelNames = { ...n };
  }
  if (Object.hasOwn(entry, 'efforts')) {
    if (!effortList(entry.efforts)) refuse('harness-shape', `${shown} efforts is not a list from ${AGENT_EFFORTS.join(', ')}, each once and in that order.`);
    out.efforts = [...entry.efforts];
  }
  if (Object.hasOwn(entry, 'defaultInstall')) {
    if (typeof entry.defaultInstall !== 'boolean') refuse('harness-shape', `${shown} defaultInstall is not true or false.`);
    out.defaultInstall = entry.defaultInstall;
  }
  if (Object.hasOwn(entry, 'capabilities')) {
    const c = entry.capabilities;
    if (!Array.isArray(c) || !c.every(x => CAPABILITIES.includes(x))) refuse('harness-format', `${shown} capabilities is not a list from ${CAPABILITIES.join(', ')}.`);
    out.capabilities = [...c];
  }
  return out;
}

/** checkFields on an entry of the pact's own known.json: its fault is the commit's, so it refuses as `harness-known`, never as the person's. */
function knownFields(entry, ctx) {
  try {
    return checkFields(entry, entry.id, ctx);
  } catch (e) {
    if (e instanceof Refusal) refuse('harness-known', `in the commit's ${KNOWN_REL}, ${e.why}`);
    throw e;
  }
}

const EMPTY = Object.freeze({ rules: null, agents: null, skills: null, commands: null, hooks: null, models: null, agentModels: null, agentModelNames: null, efforts: null, defaultInstall: true, capabilities: [] });

/** The commit's known.json as a list of raw entries; a file the install cannot read refuses. */
export function parseKnown(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    doc = null;
  }
  if (!Array.isArray(doc) || !doc.every(e => isObject(e) && typeof e.id === 'string' && ID_RE.test(e.id))) refuse('harness-known', `the commit's ${KNOWN_REL} is not a list of harness descriptions.`);
  return doc;
}

/**
 * The `harnesses` key of the user configuration's text: `own`, the person's
 * entries, and `install`, the ids the install takes, or null when there is no
 * list. A missing key, or no file, is no entries and no list.
 */
export function configHarnesses(text) {
  const none = { install: null, own: [] };
  if (text === null) return none;
  let doc;
  try {
    doc = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    refuse('harness-shape', 'the user configuration is not readable JSON.');
  }
  if (!isObject(doc) || !Object.hasOwn(doc, 'harnesses')) return none;
  const h = doc.harnesses;
  if (!isObject(h) || !Object.keys(h).every(k => k === 'install' || k === 'own')) refuse('harness-shape', 'harnesses in the user configuration is not an object of install and own.');
  const install = h.install ?? null;
  if (install !== null && !(Array.isArray(install) && install.every(i => typeof i === 'string' && ID_RE.test(i)) && new Set(install).size === install.length)) refuse('harness-shape', 'harnesses.install is not a list of harness ids, each once.');
  const own = h.own ?? [];
  if (!Array.isArray(own)) refuse('harness-shape', 'harnesses.own is not a list of harness descriptions.');
  return { install, own };
}

/**
 * The known harnesses with the person's own entries laid over them, then the
 * person's own, in that order. An own entry with a known id overrides it field
 * by field, named in `overrides`. Only own fields are held to the work-tree
 * check: a person's ~/.claude may be a dotfiles repository.
 */
export function resolveHarnesses({ known, own = [], home, platform, inWorkTree }) {
  const seen = new Set();
  const mine = new Map();
  for (const entry of own) {
    if (!isObject(entry)) refuse('harness-shape', 'an own harness is not an object.');
    const id = entry.id;
    // `skills` is taken too: rendered/skills/ in the stage is the shared skills render.
    if (typeof id !== 'string' || !ID_RE.test(id) || id === PACT_ID || id === 'skills') refuse('harness-id', `an own harness's id is not a lower-case letter and at most 31 more letters, digits or dashes, or is ${PACT_ID} or skills.`);
    if (seen.has(id)) refuse('harness-id', `two own harnesses have the id ${id}.`);
    seen.add(id);
    mine.set(id, entry);
  }
  const out = known.map(base => {
    const described = { ...EMPTY, ...knownFields(base, { home, platform, inWorkTree: null }), id: base.id, own: false, overrides: [] };
    const entry = mine.get(base.id);
    if (!entry) return described;
    mine.delete(base.id);
    const given = checkFields(entry, base.id, { home, platform, inWorkTree });
    // Both maps go over the known ones name by name, so an entry need not repeat them.
    const over = key => (given[key] ? { ...described[key], ...given[key] } : described[key]);
    return { ...described, ...given, agentModels: over('agentModels'), agentModelNames: over('agentModelNames'), id: base.id, overrides: Object.keys(given) };
  });
  for (const [id, entry] of mine) {
    const given = checkFields(entry, id, { home, platform, inWorkTree });
    if (!given.name || !given.detect || !given.rules) refuse('harness-shape', `the own harness ${id} needs a name, a detect folder and rules.`);
    out.push({ ...EMPTY, ...given, id, own: true, overrides: [] });
  }
  return out;
}

/**
 * Which harnesses this install takes. `install` is the
 * configuration's list, or null when it has none; `detected` the ids whose
 * detect folder exists; `recorded` the ids the install record lists. Returns
 * rows { id, harness, detected, in }, one per detected known harness, own
 * harness, recorded harness and listed harness, and the warnings. A recorded
 * harness nothing describes any more has `harness: null` and is out.
 */
export function chooseHarnesses({ harnesses, install, detected, recorded }) {
  const byId = new Map(harnesses.map(h => [h.id, h]));
  const warnings = [];
  for (const id of install ?? []) if (!byId.has(id)) refuse('harness-unknown', `harnesses.install names ${formatPlain(id).slice(0, 40)}, which no harness description has.`);
  const lost = recorded.filter(id => !byId.has(id));
  if (install === null && lost.length) refuse('harness-gone', `the install record lists ${lost.map(formatPlain).join(', ')}, which your configuration no longer describes; describe it again, or write a harnesses.install list that leaves it out.`);
  const rows = [];
  for (const h of harnesses) {
    const here = detected.has(h.id);
    const kept = recorded.includes(h.id);
    const listed = install !== null && install.includes(h.id);
    if (!(here || kept || listed || h.own)) continue;
    const taken = install === null ? (kept && !here) || (here && !h.own && h.defaultInstall) : listed;
    if (taken && !here) warnings.push(kept ? `${h.id}: the install record lists it and its detect folder is gone; it stays in until a harnesses.install list leaves it out.` : `${h.id}: listed, but its detect folder was not found; it is installed into all the same.`);
    if (h.overrides.length) warnings.push(`${h.id}: your configuration overrides ${h.overrides.join(', ')}.`);
    rows.push({ id: h.id, harness: h, detected: here, in: taken });
  }
  for (const id of lost) rows.push({ id, harness: null, detected: false, in: false });
  return { rows, warnings };
}
