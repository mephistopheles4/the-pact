// @ts-check
// Scriptorium's own page script (PACT-153). builder/build.mjs bundles it, with
// the modules it imports (builder/parts.mjs and the installer's harness code),
// into the page's script with esbuild-wasm (PACT-320), then puts the data
// between the pact-data marks where PACT_DATA stands. Its imports must
// resolve inside the kit and load no node: built-in, and it exports nothing;
// the build refuses any of these. Edit the page's code here, then run
// node builder/build.mjs.
//
// Types that name another module go here, above 'use strict', since the page's
// content policy refuses the text import( anywhere in the page.

/**
 * The data object the build writes between the pact-data marks, typed from the
 * build's own functions: a field the build stops writing is a complaint here.
 * The builder file's half is the accepted branch of loadBuilder's result: the
 * refused one writes builder: null, which TypeScript, not yet strict, reads as
 * any, and any would swallow the whole type.
 * @typedef {typeof import('./build.mjs')} Build
 * @typedef {ReturnType<Build['pactData']>
 *   & Extract<ReturnType<Build['loadBuilder']>, { givenParts: string[] }>['builder']
 *   & { presets: ReturnType<Build['shippedPresets']>, ownPresets: ReturnType<Build['personalPresets']>['presets'], machine: ReturnType<Build['machineData']>['data'] | null }} PactData
 */
/**
 * A preset as the page holds it: a shipped one as the build carries it, or one
 * read from a file, which may also say it dropped a retired agent.
 * @typedef {ReturnType<Build['shippedPresets']>[number] & { droppedRetired?: boolean }} Preset
 */
/**
 * config.json as a save writes it: only what differs from the default configuration.
 * @typedef {{ schema: number, base: string, settings?: Record<string, unknown>,
 *   agents?: Record<string, { model?: string, effort?: string }>, commands?: string[], commandsOff?: string[],
 *   tools?: string[], 'decision-model'?: string, harnesses?: ReturnType<typeof harnessesWith>,
 *   sensitive?: ReturnType<typeof sectionsToSave>['sensitive'], edits?: { mark: string, op: string, file: string }[],
 *   workflows?: { id: string, file: string }[], skills?: unknown[] }} SavedConfig
 */
/**
 * One file a save writes, its path relative to the .pact folder; an own agent file's, marked agent, to ~/.claude.
 * @typedef {{ path: string, text: string, agent?: boolean }} SaveFile
 */
/**
 * What the page hands the workflow editor, each optional.
 * @typedef {{ onBadgesChanged?: () => void, mountShowGuide?: (slot: HTMLElement) => void, onSkillsSync?: () => void }} EditorOptions
 */
/**
 * The browser's folder picker, which TypeScript's DOM types don't hold yet.
 * @typedef {Window & { showDirectoryPicker?: (options: { id: string, mode: string }) => Promise<FileSystemDirectoryHandle> }} PickerWindow
 */

'use strict';
const PACT = /** @type {PactData} */ (/** @type {any} */ (globalThis).PACT_DATA);

import {
  COMMAND_RE, EFFORTS, MODEL_NAMES, PARTS_CAPS, QUALITY_NAMES, RETIRED_AGENTS, STAGE_MODELS, TIERS_MAX, TIER_CELLS,
  acrossColumn, acrossRows, agentModelOf, cellChoice, choiceText, compileParts, compilePlaybook, compilePlaybooks, copyParts, dropFromCells, dropRetired,
  enoughCell, installedPlaybook, isObj, lightStages, linkText, modelsProblems, moveSkill, offerText, partsProblems, pickText, reconcileTiers, rosterPairs,
  sensitiveChanged, sensitiveSetting, skillPlace, skillText, skillsProblems, stageCell, stagesInOrder, tierCell, tiersWords, unknownInCells, upgradeParts, wireSkill,
} from './parts.mjs';
import * as described from '../gates/harnesses.mjs';
import * as rendered from '../gates/harness-render.mjs';
import { Refusal } from '../gates/install-core.mjs';
const harnessLib = { ...described, ...rendered, Refusal };

// The block rules, mirrored from gates/render-core.mjs for usability only: the
// size cap and the characters. What a block says is the owner's to judge. The
// renderer at install is the authority.
const IGNORABLE_RE = /^\p{Default_Ignorable_Code_Point}$/u;
const BLOCK_MAX = 16 * 1024;


/** A character the gate's text scanner refuses: control, line-separator or invisible. */
function refusedChar(cp) {
  if ((cp < 0x20 && cp !== 9) || (cp >= 0x7f && cp <= 0x9f)) return true;
  if (cp === 0x2028 || cp === 0x2029 || cp === 0xfffe || cp === 0xffff) return true;
  if (cp < 0xad) return false;
  return (
    (cp >= 0xe0000 && cp <= 0xe007f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2066 && cp <= 0x2069) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    cp === 0x061c ||
    cp === 0x2060 ||
    cp === 0xfeff ||
    IGNORABLE_RE.test(String.fromCodePoint(cp))
  );
}

function utf8Length(text) {
  let n = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

/** What the page finds wrong in a block file's text, as plain sentences. A CRLF line ending is not a problem, as in the renderer. */
function blockProblems(raw) {
  const out = [];
  const text = raw.replaceAll('\r\n', '\n');
  if (utf8Length(raw) > BLOCK_MAX) out.push('the block is larger than 16 KiB');
  if (text.includes('\r')) out.push('a carriage return');
  const body = text.endsWith('\n') ? text.slice(0, -1) : text;
  if (body.trim() === '') return ['the block is empty'];
  if (body.endsWith('\n')) out.push('the block ends in more than one line feed');
  body.split('\n').forEach((line, i) => {
    const at = `line ${i + 1}: `;
    for (const ch of line) {
      if (refusedChar(ch.codePointAt(0))) {
        out.push(`${at}a control or invisible character`);
        break;
      }
    }
  });
  return out;
}

/** The tools and decision model the page starts at: the machine's list, and its model when that fits the list; null for both with no list. */
function startingTools(machine) {
  if (!Array.isArray(machine?.tools)) return { tools: null, decisionModel: null };
  const tools = OPT_TOOLS.map(c => c.name).filter(n => machine.tools.includes(n));
  const named = DECISION_MODELS.some(m => m.name === machine.decisionModel) ? machine.decisionModel : null;
  const decisionModel = tools.includes('clef') ? named ?? DECISION_MODELS[0].name : null;
  return { tools, decisionModel };
}

/** Each setting: its name in the configuration, where the state holds it, the value a save leaves out, and which values the installer takes. */
const SETTING_ROWS = Object.freeze([
  { name: PACT.setting.name, key: 'usage', def: PACT.setting.def, ok: v => v === PACT.setting.off || (Number.isInteger(v) && v >= PACT.setting.min && v <= PACT.setting.max) },
  { name: PACT.session.name, key: 'session', def: null, ok: v => Number.isInteger(v) && v >= PACT.session.min && v <= PACT.session.max },
  { name: PACT.compact.name, key: 'compact', def: PACT.compact.def, ok: v => v === PACT.compact.off || (Number.isInteger(v) && v >= PACT.compact.min && v <= PACT.compact.max && (v - PACT.compact.min) % PACT.compact.step === 0) },
  { name: PACT.identitySwitch.name, key: 'identity', def: PACT.identitySwitch.def, ok: v => typeof v === 'boolean' },
  { name: PACT.managerChoice.name, key: 'manager', def: PACT.managerChoice.def, ok: v => PACT.managerChoice.choices.includes(v) },
]);

/** The settings the page starts at, by state key: the machine's saved ones where the installer takes them, else the defaults. */
function startingSettings() {
  const saved = PACT.machine?.settings ?? {};
  return Object.fromEntries(SETTING_ROWS.map(r => [r.key, Object.hasOwn(saved, r.name) && r.ok(saved[r.name]) ? saved[r.name] : r.def]));
}

/** The names of the settings the person changed on this page. */
const touchedSettings = state => SETTING_ROWS.filter(r => !Object.is(state[r.key], state.settingsAt[r.key])).map(r => r.name);

/** The page's state: the limits, each agent's setting, the parts Scriptorium builds and the Models list. */
function initialState() {
  // Each agent starts at its file's own model and effort.
  const agents = {};
  for (const a of PACT.agents) agents[a.name] = { model: a.model, effort: a.effort };
  // The page in the pact folder starts each agent at the folder's own setting.
  for (const [name, set] of Object.entries(PACT.machine?.agents || {})) if (Object.hasOwn(agents, name)) agents[name] = { ...agents[name], ...set };
  // The session limit (#142) starts unset; the parts (#262) and the Models list (#262 S19) start as the builder file holds them, else the pact's defaults.
  // #262 addendum 3: own holds each agent file the person wrote or edited here, by name: a pact agent's replacement or a new agent.
  // #262 addendum 4: the builder file's agent files come back, and a pact agent's own file sets its model and effort.
  const own = { ...(PACT.ownAgentFiles || {}) };
  for (const [name, text] of Object.entries(own)) if (agents[name]) agents[name] = fileModel(text, agents[name]);
  // #203 S10: commands starts null, "leave as is": a save keeps the folder's own commands list until the person sets one here. #280: so does tools,
  // but a page that looked at the machine starts tools at its config's list, so its boxes show ticked, with the clef row's model to match.
  const { tools, decisionModel } = startingTools(PACT.machine);
  // #183 T4a: skills holds the skill sources, which nothing fetches, as the builder file gives them; a save writes them into config.json.
  return { ...startingSettings(), settingsAt: startingSettings(), agents, agentsAt: JSON.parse(JSON.stringify(agents)), own, parts: copyParts(PACT.ownParts || PACT.parts.defaults), models: [...(PACT.ownModels || MODEL_NAMES)], commands: null, tools, decisionModel, harnesses: { take: {}, models: {}, add: {}, remove: [], agentModels: {} }, skills: JSON.parse(JSON.stringify(PACT.ownSkills || [])) };
}

/** Each agent's fields the person changed on this page, by agent name. */
function touchedAgents(state) {
  return Object.fromEntries(Object.entries(state.agents).map(([name, now]) => [name, ['model', 'effort'].filter(f => now[f] !== state.agentsAt[name]?.[f])]));
}

/** The model and effort an agent file's frontmatter sets, each falling back to `def`'s. */
function fileModel(text, def) {
  const head = text.replace(/\r\n?/g, '\n').split('\n---\n')[0];
  const m = /^model:[ \t]*(\S+)[ \t]*$/m.exec(head);
  const e = /^effort:[ \t]*(\S+)[ \t]*$/m.exec(head);
  return { model: m ? m[1] : def.model, effort: e ? e[1] : def.effort };
}

// #262: the agents a person writes or edits here. A save writes each as a standard agent file in agents/; the pact never manages it.
const AGENT_FILE_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const AGENT_TEMPLATE = name => `---\nname: ${name}\ndescription: What it does, and when to use it, in one line.\ntools: Read, Glob, Grep\nmodel: planning\neffort: medium\n---\n\nWhat this agent does, step by step.\n`;

/** Start a new agent from the template: null, or why the name is refused. */
function addAgent(state, name) {
  if (!AGENT_FILE_NAME_RE.test(name)) return 'a name of lowercase letters, digits and hyphens, starting with a letter or digit';
  if (PACT.agents.some(a => a.name === name) || Object.hasOwn(state.own, name)) return `an agent named ${name} is already here: edit its prompt instead`;
  state.own[name] = AGENT_TEMPLATE(name);
  state.agents[name] = { model: 'planning', effort: 'medium' };
  return null;
}

/** The value of an agent file's tools line, '' when it has none (every tool). */
function fileTools(text) {
  const close = text.indexOf('\n---\n', 4);
  const m = /^tools:[ \t]*(.*)$/m.exec(close < 0 ? '' : text.slice(0, close));
  return m ? m[1] : '';
}

/** `text` with its tools line set to `tools`, added after the description when it has none, or dropped when `tools` is empty. */
function withTools(text, tools) {
  const close = text.indexOf('\n---\n', 4);
  if (!text.startsWith('---\n') || close < 0) return text;
  const lines = text.slice(0, close).split('\n');
  const v = tools.replace(/\s+/g, ' ').trim();
  const at = lines.findIndex(l => /^tools:/.test(l));
  if (at >= 0) {
    if (v) lines[at] = `tools: ${v}`;
    else lines.splice(at, 1);
  } else if (v) {
    const d = lines.findIndex(l => /^description:/.test(l));
    lines.splice(d >= 0 ? d + 1 : lines.length, 0, `tools: ${v}`);
  }
  return `${lines.join('\n')}${text.slice(close)}`;
}

/** Put an agent's prompt back: a pact agent returns to its file, a new agent goes. */
function resetPrompt(state, name) {
  delete state.own[name];
  if (!PACT.agents.some(a => a.name === name)) delete state.agents[name];
}

/** An own agent file as it saves: its model and effort lines set from the pickers. */
function ownFile(state, name) {
  const want = state.agents[name];
  const text = state.own[name].replace(/\r\n?/g, '\n');
  const close = text.indexOf('\n---\n', 4);
  if (!want || !text.startsWith('---\n') || close < 0) return text;
  const head = text.slice(0, close).replace(/^model:.*$/m, `model: ${want.model}`).replace(/^effort:.*$/m, `effort: ${want.effort}`);
  return `${head}${text.slice(close)}`.replace(/\n*$/, '\n');
}

/** What the page finds wrong in the own agent files: [{ where, level, text }]. */
function ownProblems(state) {
  const out = [];
  for (const name of Object.keys(state.own)) {
    const text = ownFile(state, name);
    const err = t => out.push({ where: name, level: 'error', text: t });
    if (!AGENT_FILE_NAME_RE.test(name)) err('the name must be lowercase letters, digits and hyphens');
    const close = text.indexOf('\n---\n', 4);
    if (!text.startsWith('---\n') || close < 0) {
      err('the file must start with frontmatter between two --- lines');
      continue;
    }
    if (!text.slice(4, close).split('\n').includes(`name: ${name}`)) err(`the frontmatter must say name: ${name}`);
    if (utf8Length(text) > 1024 * 1024) err('the file is larger than 1 MiB');
    for (const ch of text) if (ch !== '\n' && ch !== '\t' && refusedChar(ch.codePointAt(0))) {
      err('a control or invisible character');
      break;
    }
  }
  return out;
}

/** What is said of a cell that gives a harness nobody described its own effort. */
const unknownHarness = id => `a cell gives ${id} its own effort, and no harness has that id. NEXT: fix the name, take it out under Agents, or add that app there, then save again.`;

/** Why the configuration a folder save writes can't stand, or null: a cell naming a harness that is neither known nor among that configuration's own. */
function unknownInFolder(state, files) {
  const own = JSON.parse(files[0].text).harnesses?.own ?? [];
  const [first] = unknownInCells(state.parts, [...PACT.harness.known, ...own].map(h => h.id));
  return first ? `Nothing was written: ${first[0]}: ${unknownHarness(first[1])}` : null;
}

/** Everything the page finds: [{ where, level: 'error' | 'warn', text }]. Errors stop a save. */
function problems(state) {
  const out = [];
  const s = PACT.setting;
  const settingOk = key => SETTING_ROWS.find(r => r.key === key).ok(state[key]);
  if (!settingOk('usage')) {
    out.push({ where: s.name, level: 'error', text: `must be a whole number from ${s.min} to ${s.max}, or off` });
  }
  const ss = PACT.session;
  if (state.session !== null && !settingOk('session')) {
    out.push({ where: ss.name, level: 'error', text: `must be a whole number from ${ss.min} to ${ss.max}, or unset` });
  }
  // #482: the auto-compact window, off (0) or in tokens on its step.
  const cw = PACT.compact;
  if (!settingOk('compact')) out.push({ where: cw.name, level: 'error', text: `must be ${cw.off} (off), or a whole number from ${cw.min} to ${cw.max} in steps of ${cw.step}` });
  for (const t of modelsProblems(state.models)) out.push({ where: 'models', level: 'error', text: t });
  for (const t of skillsProblems(state.skills)) out.push({ where: 'skills', level: 'error', text: t });
  out.push(...ownProblems(state));
  out.push(...harnessProblems(state));
  // The parts: the builder's own checks, then each changed part's text against the block rules.
  for (const f of partsProblems(state.parts)) out.push({ where: f.part, level: f.level, text: f.text });
  if (!out.some(f => f.level === 'error')) {
    // Without this machine's configuration the page can't know the person's own harnesses; a save into the folder checks them there.
    const unread = !PACT.machine;
    for (const [part, id] of unknownInCells(state.parts, describedHarnesses(state).map(h => h.id))) out.push({ where: part, level: unread ? 'warn' : 'error', text: unknownHarness(id) });
  }
  if (!out.some(f => PACT.parts.marks.includes(f.where) && f.level === 'error')) {
    const compiled = compileParts(state.parts);
    for (const m of PACT.parts.marks) if (compiled[m] !== PACT.parts.text[m]) for (const p of blockProblems(`${compiled[m]}\n`)) out.push({ where: m, level: 'error', text: p });
  }
  return out;
}

/**
 * The files a save writes: [{ path, text }], the configuration first, paths relative to the .pact folder; an own agent file's, marked `agent`, relative to ~/.claude.
 * @returns {SaveFile[]}
 */
function buildFiles(state) {
  // PACT-169: every save takes the pact's default configuration as its base, and writes only the sections that differ from it.
  /** @type {SavedConfig} */
  const config = { schema: 1, base: 'default' };
  // Each setting is written only when it differs from its default. agent-identity never goes into the tools list (#603).
  for (const { name, key, def } of SETTING_ROWS) if (state[key] !== def) config.settings = { ...config.settings, [name]: state[key] };
  // Only the fields that differ from the agent file's own are written.
  const agents = {};
  for (const a of PACT.agents) {
    const want = state.agents && state.agents[a.name];
    // An agent with its own file sets its model and effort there.
    if (!want || Object.hasOwn(state.own, a.name)) continue;
    const set = {};
    if (want.model !== a.model) set.model = want.model;
    if (want.effort !== a.effort) set.effort = want.effort;
    if (Object.keys(set).length) agents[a.name] = set;
  }
  if (Object.keys(agents).length) config.agents = agents;
  // Configurable commands (PACT-141): opt-in commands under commands; unchecked defaults under commandsOff; /pact:scriptorium always installs.
  if (Array.isArray(state.commands)) {
    config.commands = OPT_COMMANDS.filter(c => !c.defaultOn && state.commands.includes(c.name)).map(c => c.name);
    const off = OPT_COMMANDS.filter(c => c.defaultOn && !state.commands.includes(c.name)).map(c => c.name);
    if (off.length) config.commandsOff = off;
  }
  // The pact tools the person set (#280), in the installer's order; off unless listed.
  if (Array.isArray(state.tools)) config.tools = OPT_TOOLS.map(c => c.name).filter(n => state.tools.includes(n));
  // The decision model, written only when the person chose one on the page.
  if (state.decisionModel) config['decision-model'] = state.decisionModel;
  // Harnesses: nothing is written until the person changes one; then the changes are written over what the page knew of the pact folder.
  const changes = changesOf(state);
  if (harnessesChanged(changes)) {
    const harnesses = harnessesWith(PACT.machine?.harnesses, changes);
    if (harnesses) config.harnesses = harnesses;
  }
  const edits = [];
  const blocks = [];
  // A part Scriptorium builds is saved only when its text differs from the default configuration's: an untouched part follows the default.
  // The sensitive part is saved as its data, never as text, so the pact's wording stays the pact's (PACT-155).
  const own = sectionsToSave(state);
  for (const [mark, text] of Object.entries(own.parts)) {
    edits.push({ mark, op: 'replace', file: `${mark}.md` });
    blocks.push({ path: `blocks/${mark}.md`, text: `${text}\n` });
  }
  if (own.sensitive) config.sensitive = own.sensitive;
  const workflows = [];
  for (const w of own.workflows) {
    workflows.push({ id: w.id, file: w.file });
    blocks.push({ path: `blocks/${w.file}`, text: w.text });
  }
  if (edits.length) config.edits = edits;
  if (workflows.length) config.workflows = workflows;
  // The skill sources, as they stand (#183 T4a), which nothing fetches; a home install lists them.
  if (state.skills.length) config.skills = JSON.parse(JSON.stringify(state.skills));
  const agentFiles = Object.keys(state.own).sort().map(name => ({ path: `agents/${name}.md`, text: ownFile(state, name), agent: true }));
  return [{ path: 'config.json', text: `${JSON.stringify(config, null, 2)}\n` }, ...blocks, ...agentFiles];
}

/**
 * The sections a save writes (PACT-169): { parts, sensitive, workflows }. Each
 * is compared at save time with the pact's default configuration where the
 * default sets it, else with the pact's text, so an edit undone writes
 * nothing. A part the default edits that is set back to the pact's text is
 * written, as a replace holding that text.
 */
function sectionsToSave(state) {
  const d = PACT.defaultConfig;
  const compiled = compileParts(state.parts);
  const parts = {};
  for (const m of PACT.parts.marks) {
    if (m === 'sensitive') continue;
    if (compiled[m] !== (Object.hasOwn(d.blocks, m) ? d.blocks[m] : PACT.parts.text[m])) parts[m] = compiled[m];
  }
  const setting = sensitiveSetting(state.parts);
  const sensitive = (d.sensitive ? JSON.stringify(setting) !== JSON.stringify(d.sensitive) : sensitiveChanged(state.parts)) ? setting : null;
  syncPlaybooks(state.parts);
  const workflows = compilePlaybooks(state.parts)
    .filter(b => (Object.hasOwn(d.workflows, b.id) ? b.text !== d.workflows[b.id] : !isShipped(b)))
    .map(b => ({ id: b.id, file: `workflow-${b.id}.md`, text: b.text }));
  return { parts, sensitive, workflows };
}

/** The sections a save writes, by name, as the page lists them beside Save (PACT-169). */
function sectionNames(own) {
  return [...Object.keys(own.parts), ...(own.sensitive ? ['sensitive'] : []), ...own.workflows.map(w => `playbook ${w.id}`)];
}

/** The sections `existing`, the text of the folder's config.json or null, sets that a save of `own` leaves to the default (PACT-169). */
function tiedSections(existing, own) {
  let doc;
  try {
    doc = JSON.parse(existing);
  } catch {
    return [];
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return [];
  const had = [...(Array.isArray(doc.edits) ? doc.edits.map(e => e && e.mark) : []), ...(Object.hasOwn(doc, 'sensitive') ? ['sensitive'] : []), ...(Array.isArray(doc.workflows) ? doc.workflows.map(w => w && `playbook ${w.id}`) : [])];
  const now = sectionNames(own);
  return [...new Set(had.filter(n => typeof n === 'string' && !now.includes(n)))];
}

/** Whether a compiled playbook is the pact's own: the shipped file holds the sensitive-work list, a compiled one never does (PACT-374). */
const isShipped = b => (PACT.workflows || {})[b.id] === installedPlaybook(b.text, PACT.parts.defaults);

/** Each workflow file as the install writes it, the sensitive-work list in it, with what a save does with it. */
function shownPlaybooks(state) {
  syncPlaybooks(state.parts);
  const note = b => (!isShipped(b) ? `edited: saved via blocks/workflow-${b.id}.md` : sensitiveChanged(state.parts) ? 'the default, with your sensitive-work list: saved as settings' : 'the default');
  return compilePlaybooks(state.parts).map(b => ({ id: b.id, text: installedPlaybook(b.text, state.parts), note: note(b) }));
}

/** Playbooks whose compiled markdown differs from or extends shipped pact/workflows/*.md: [{ id, file, text }]. */
function playbooksChanged(state) {
  syncPlaybooks(state.parts);
  return compilePlaybooks(state.parts)
    .filter(b => !isShipped(b))
    .map(b => ({ id: b.id, file: `workflow-${b.id}.md`, text: b.text }));
}

/** Whether the playbooks in `parts` differ from `defBooks` beyond a secondary playbook's layout. */
function playbooksExtra(parts, defBooks = PACT.parts.defaults.playbooks) {
  syncPlaybooks(parts);
  const books = parts.playbooks;
  if (!Array.isArray(books) || books.length !== defBooks.length) return true;
  const strip = x => (x.default
    ? { ...x, graph: undefined }
    : { ...x, graph: x.graph && typeof x.graph === 'object' ? { ...x.graph, layout: undefined } : x.graph });
  return books.some((pb, i) => JSON.stringify(strip(pb)) !== JSON.stringify(strip(defBooks[i])));
}

/**
 * The builder file to save over `existing`, the text of the builder.json in
 * the folder or null (#262, D9): the file kept as it is, with the four parts'
 * keys set from the page, so a rebuilt page reloads the person's parts.
 * Returns { text }, { skip } when there is nothing to keep, or { refuse }.
 */
function builderWith(existing, state) {
  const modelsAtPact = JSON.stringify(state.models) === JSON.stringify(MODEL_NAMES);
  const hasModels = existing !== null && /"models"\s*:/.test(existing);
  const hasFiles = existing !== null && /"agentFiles"\s*:/.test(existing);
  const hasSkills = existing !== null && /"skills"\s*:/.test(existing);
  const files = Object.fromEntries(Object.keys(state.own).sort().map(name => [name, ownFile(state, name)]));
  // PACT-169: the file takes the default configuration as its base and holds only the parts that differ from its parts.
  // The workflow and the playbooks go together, since a file that gives one takes the other from the same place.
  syncPlaybooks(state.parts);
  const dp = PACT.defaultConfig.parts;
  const differs = k => JSON.stringify(state.parts[k]) !== JSON.stringify(dp[k]);
  const workflowDiffers = differs('workflowGraph') || playbooksExtra(state.parts, dp.playbooks);
  const partKeys = Object.fromEntries(BUILDER_PART_KEYS.filter(k => (k === 'workflowGraph' || k === 'playbooks' ? workflowDiffers : differs(k))).map(k => [k, state.parts[k]]));
  const keys = { base: 'default', ...partKeys, ...(modelsAtPact && !hasModels ? {} : { models: state.models }), ...(!Object.keys(files).length && !hasFiles ? {} : { agentFiles: files }), ...(!state.skills.length && !hasSkills ? {} : { skills: state.skills }) };
  if (existing === null) return { text: `${JSON.stringify({ schema: 1, ...keys }, null, 2)}\n` };
  let doc;
  try {
    doc = JSON.parse(existing);
  } catch {
    return { refuse: 'The folder already holds a builder.json that is not valid JSON, so nothing was written. Fix or move that file, then save again.' };
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { refuse: 'The folder already holds a builder.json that is not a JSON object, so nothing was written.' };
  const lower = topKeys(existing).map(k => k.toLowerCase());
  if (new Set(lower).size !== lower.length) return { refuse: 'The folder already holds a builder.json that gives a key twice, so nothing was written. Fix that file, then save again.' };
  // #564: a file the page saves never holds settings, so a retired setting an older file carried goes.
  // A part key the page owns goes too, unless it still differs from the default (PACT-169).
  const rest = Object.fromEntries(Object.entries(doc).filter(([k]) => k !== 'settings' && k !== 'base' && !BUILDER_PART_KEYS.includes(k)));
  return { text: `${JSON.stringify({ ...rest, ...keys }, null, 2)}\n` };
}

// The part keys a builder file may hold, in the order the page writes them.
const BUILDER_PART_KEYS = Object.freeze(['moves', 'tiers', 'sensitive', 'workflowGraph', 'playbooks', 'lenses', 'qualities', 'costLimits']);

/** The top-level keys of `text`, a JSON object JSON.parse accepted, in order, repeats kept. */
function topKeys(text) {
  const keys = [];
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
function keepFolderKeys(files, existing, changes, touched = {}, settingsTouched = []) {
  if (existing === null) return { files };
  let doc;
  try {
    doc = JSON.parse(existing);
  } catch {
    return { refuse: 'The folder already holds a config.json that is not valid JSON, so nothing was written. Fix or move that file, then save again.' };
  }
  const lists = ['tools'];
  const built = JSON.parse(files[0].text);
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { files };
  const changed = Boolean(changes) && harnessesChanged(changes);
  const kept = lists.filter(k => Object.hasOwn(doc, k) && !Object.hasOwn(built, k));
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
  const object = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  const filed = new Set(files.filter(f => f.agent).map(f => f.path));
  const settings = object(doc.agents) ? Object.entries(doc.agents).filter(([name, set]) => object(set) && !filed.has(`agents/${name}.md`)) : [];
  // A setting the pact retired goes; the install only prints a line for one.
  const folderSettings = object(doc.settings) ? Object.entries(doc.settings).filter(([name]) => !PACT.retiredSettings.includes(name) && !settingsTouched.includes(name)) : [];
  if (!kept.length && !changed && !settings.length && !folderSettings.length) return { files };
  // The installer refuses a key given twice, case folded; JSON.parse would keep the last one.
  const keys = topKeys(existing).map(k => k.toLowerCase());
  if (new Set(keys).size !== keys.length) return { refuse: 'The folder already holds a config.json that gives a key twice, which the installer refuses, so nothing was written. Fix that file, then save again.' };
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
    const harnesses = harnessesWith(doc.harnesses, changes);
    if (harnesses) config.harnesses = harnesses;
    else delete config.harnesses;
  }
  return { files: [{ path: 'config.json', text: `${JSON.stringify(config, null, 2)}\n` }, ...files.slice(1)] };
}

/**
 * Read the config.json already in the picked folder `dir`, a directory
 * handle, and pass it through keepFolderKeys. No file there is not a problem;
 * a file that can't be read refuses, so nothing is written.
 */
async function keepFolderKeysIn(dir, files, changes, touched, settingsTouched) {
  let existing = null;
  try {
    existing = await (await (await dir.getFileHandle('config.json')).getFile()).text();
  } catch (e) {
    if (!e || e.name !== 'NotFoundError') return { refuse: 'The folder\'s config.json could not be read, so nothing was written.' };
  }
  return keepFolderKeys(files, existing, changes, touched, settingsTouched);
}

// ------------------------------------------------------------ harnesses

// A home folder standing in for the person's own, which the page never knows: every path here is ~/ and a path.
const PAGE_HOME = '/pact-page-home';
const ROLES = Object.freeze(['planning', 'executor', 'light']);
const NOTICE_SHOWN = '**Configuration in effect.** [The install names your configuration here.]';

/** Whether the person changed any harness on the page. */
function harnessesChanged(c) {
  return c.remove.length > 0 || [c.take, c.models, c.add, c.agentModels].some(o => Object.keys(o || {}).length > 0);
}

/** The page's harness changes as a save applies them. */
const changesOf = state => state.harnesses;

/** The rows before anything is changed here: the machine's, else every known harness. */
const startingRows = () => (PACT.machine ? PACT.machine.rows : PACT.harness.known.map(k => ({ id: k.id, in: k.defaultInstall !== false, detected: null })));

/** A configuration's harnesses key, `base` or undefined, with the page's `changes` applied: the key to write, or undefined for none. */
function harnessesWith(base, changes) {
  const copy = v => JSON.parse(JSON.stringify(v));
  if (!harnessesChanged(changes)) return base && copy(base);
  const own = copy((base && base.own) || []).filter(e => !changes.remove.includes(e.id));
  const put = entry => {
    const at = own.findIndex(e => e.id === entry.id);
    if (at < 0) own.push(entry);
    else own[at] = entry;
  };
  for (const entry of Object.values(changes.add)) put(copy(entry));
  for (const [id, changed] of Object.entries(changes.models)) {
    const entry = own.find(e => e.id === id) || { id };
    const known = PACT.harness.known.find(k => k.id === id);
    // An entry's models replace the whole set, so the roles not changed come from the entry, else the pact's.
    const models = { ...(entry.models || (known && known.models)), ...changed };
    // An empty light model is no light model: the executor's is used.
    if (!models.light) delete models.light;
    entry.models = models;
    put(entry);
  }
  // One field of one entry, key by key; a field left empty goes.
  const edit = (id, field, change) => {
    const entry = own.find(e => e.id === id) || { id };
    const map = { ...entry[field] };
    change(map);
    if (Object.keys(map).length) entry[field] = map;
    else delete entry[field];
    put(entry);
  };
  for (const [id, changed] of Object.entries(changes.agentModels || {})) {
    edit(id, 'agentModels', map => {
      for (const [name, model] of Object.entries(changed)) {
        if (model === null) delete map[name];
        else map[name] = model;
      }
    });
  }
  let install = (base && base.install) || null;
  if (Object.keys(changes.take).length) {
    // With no list there, the list starts as what takes an install with none.
    const list = new Set(install || startingRows().filter(r => r.in).map(r => r.id));
    for (const [id, on] of Object.entries(changes.take)) {
      if (on) list.add(id);
      else list.delete(id);
    }
    install = [...list];
  }
  // A known harness's id alone overrides nothing.
  const entries = own.filter(e => Object.keys(e).length > 1 || !PACT.harness.known.some(k => k.id === e.id));
  const out = { ...(install ? { install: [...install] } : {}), ...(entries.length ? { own: entries } : {}) };
  return Object.keys(out).length ? out : undefined;
}

/** The harness descriptions as the installer resolves them from `own`; throws the installer's Refusal. */
const resolved = own => harnessLib.resolveHarnesses({ known: PACT.harness.known, own: own || [], home: PAGE_HOME, platform: 'linux', inWorkTree: null });

/** The own entries of the pact folder and those added here, without the page's model and effort choices. */
const describedOwn = state => harnessesWith(PACT.machine?.harnesses, { ...changesOf(state), take: {}, models: {}, agentModels: {} })?.own;

/** Every harness described by the pact folder's own entries and those added here, without the page's model and effort choices. */
function describedHarnesses(state) {
  return resolved(describedOwn(state));
}

const modelsOf = h => Object.fromEntries(ROLES.map(r => [r, (h.models && h.models[r]) || '']));

/**
 * One row per harness: those the install's dry run would list, when the page was
 * written on this machine, else every known one; then those added here. `in` is
 * whether it takes an install, `detected` whether its folder was found, null
 * when the page has not looked.
 */
function harnessList(state) {
  const c = state.harnesses;
  const all = describedHarnesses(state);
  const rows = startingRows().filter(r => !c.remove.includes(r.id) && all.some(h => h.id === r.id));
  for (const id of Object.keys(c.add)) if (!rows.some(r => r.id === id)) rows.push({ id, in: false, detected: null });
  return rows.map(r => {
    const h = all.find(x => x.id === r.id);
    return { id: r.id, name: h.name, own: h.own, in: c.take[r.id] ?? r.in, detected: r.detected, models: { ...modelsOf(h), ...c.models[r.id] } };
  });
}

const takenIds = state => harnessList(state).filter(r => r.in).map(r => r.id);

/** Put a harness in the install list or take it out. */
function setHarnessIn(state, id, on) {
  state.harnesses.take[id] = on;
}

/** Set one of a harness's three models; set back to what it had, that change is dropped. */
function setHarnessModel(state, id, role, value) {
  const had = modelsOf(describedHarnesses(state).find(h => h.id === id));
  const changed = { ...state.harnesses.models[id], [role]: value };
  if (value === had[role]) delete changed[role];
  if (Object.keys(changed).length) state.harnesses.models[id] = changed;
  else delete state.harnesses.models[id];
}

/** Add a person's own harness, as config.json describes it: null, or why the installer would refuse it. */
function addHarness(state, entry) {
  const all = describedHarnesses(state);
  if (all.some(h => h.id === entry.id)) return `a harness with the id ${entry.id} is already here`;
  try {
    resolved([...(describedOwn(state) || []), entry]);
  } catch (e) {
    if (!(e instanceof harnessLib.Refusal)) throw e;
    return e.why;
  }
  state.harnesses.add[entry.id] = JSON.parse(JSON.stringify(entry));
  state.harnesses.take[entry.id] = true;
  return null;
}

/** Remove a person's own harness: its entry goes, and it leaves the install list. One only added here is just forgotten. */
function removeHarness(state, id) {
  const c = state.harnesses;
  for (const changed of [c.models, c.agentModels]) delete changed[id];
  // The syncing gives the default playbook the canvas's own graph, so one pass reaches every cell.
  syncPlaybooks(state.parts);
  dropFromCells(state.parts, id);
  if (Object.hasOwn(c.add, id)) {
    delete c.add[id];
    if (!c.remove.includes(id)) {
      delete c.take[id];
      return;
    }
  } else c.remove.push(id);
  c.take[id] = false;
}

/** What the page finds wrong in the models set here: [{ where, level, text }]. */
function harnessProblems(state) {
  const out = [];
  const rows = Object.keys(state.harnesses.models).length ? harnessList(state) : [];
  for (const id of Object.keys(state.harnesses.models)) {
    const models = rows.find(r => r.id === id).models;
    for (const role of ROLES) {
      if (role === 'light' && !models[role]) continue;
      if (!/^\S{1,128}$/.test(models[role])) out.push({ where: id, level: 'error', text: `the ${role} model must be one word of at most 128 characters` });
    }
  }
  return out;
}

// ------------------------------------------------------------ efforts

// The model each column of the tiers table runs on: its role, and how a cell names it.
const COLUMN_ROLE = Object.freeze({ plan: 'planning', build: 'executor', light: 'light' });
const COLUMN_MODEL = Object.freeze({ plan: MODEL_NAMES[0], build: MODEL_NAMES[1], light: MODEL_NAMES[2] });
// The route holds no light cell: a light stage there takes its tier's.
const ROUTE_CELLS = Object.freeze(['plan', 'build']);

const appIds = state => describedHarnesses(state).map(h => h.id);
const effortsOf = h => h.efforts || EFFORTS;

/** Each app's effort in a cell, { id: effort }, or null for a tier with no plan. */
function cellEfforts(cell, ids) {
  const c = cellChoice(cell);
  if (!c) return null;
  const own = new Map(c.apps);
  return Object.fromEntries(ids.map(id => [id, own.get(id) ?? c.effort]));
}

/** Whether two cells give every app, those they name included, one model and one effort. */
function sameCell(a, b, ids) {
  const x = cellChoice(a);
  const y = cellChoice(b);
  if (!x || !y) return a === b;
  const all = [...new Set([...ids, ...x.apps.map(([id]) => id), ...y.apps.map(([id]) => id)])];
  return x.model === y.model && JSON.stringify(cellEfforts(a, all)) === JSON.stringify(cellEfforts(b, all));
}

/**
 * A cell with every app's effort written into it. The one before the brackets
 * is the most common; on a tie, the one `was` had when it is among them, else
 * the first app's. A name no app here has keeps its own effort.
 */
function writtenCell(was, model, efforts, ids) {
  const c = cellChoice(was);
  const count = effort => ids.filter(id => efforts[id] === effort).length;
  const most = Math.max(...ids.map(id => count(efforts[id])));
  const tied = ids.map(id => efforts[id]).filter(e => count(e) === most);
  return choiceText({
    model: c?.model ?? model,
    effort: c && tied.includes(c.effort) ? c.effort : tied[0],
    apps: [...ids.map(id => /** @type {[string, string]} */ ([id, efforts[id]])), ...(c?.apps ?? []).filter(([id]) => !ids.includes(id))],
  });
}

/** Set the efforts `changed`, by app, in the cell `key` of `at`, a tier or the route. No other app's effort moves, but a tier with no plan gets one in every app. */
function setEfforts(state, at, key, changed) {
  const apps = describedHarnesses(state);
  const ids = apps.map(h => h.id);
  const was = tierCell(at, key);
  const had = cellEfforts(was, ids);
  const first = Object.values(changed)[0];
  const next = had ? { ...had, ...changed } : Object.fromEntries(apps.map(h => [h.id, harnessLib.clampEffort(first, effortsOf(h))]));
  putCell(state, at, key, writtenCell(was, COLUMN_MODEL[key], next, ids), ids);
}

/** Write a cell, in the words it was loaded with, or not at all, when it says the same as they did: a change undone by hand leaves nothing to save. */
function putCell(state, at, key, text, ids = appIds(state)) {
  if (sameCell(tierCell(at, key), text, ids)) return;
  const route = at === state.parts.sensitive;
  const loaded = [PACT.ownParts, PACT.defaultConfig.parts].filter(Boolean).map(p => (route ? p.sensitive : p.tiers?.find(t => t.id === at.id))).filter(Boolean);
  const before = loaded.find(x => sameCell(tierCell(x, key), text, ids));
  if (!before) at[key] = text;
  else if (Object.hasOwn(before, key)) at[key] = before[key];
  else delete at[key];
}

/** Whether the sensitive route takes its tier's efforts, so the page shows no row of its own for it. */
function routeFollows(state) {
  const s = state.parts.sensitive;
  const tier = state.parts.tiers.find(t => t.id === s.tier);
  const ids = appIds(state);
  return Boolean(tier) && ROUTE_CELLS.every(k => sameCell(s[k], tier[k], ids));
}

/** Give the sensitive route its tier's efforts. A tier with no plan has none to give, so the route keeps its own. */
function followTier(state) {
  const s = state.parts.sensitive;
  const tier = state.parts.tiers.find(t => t.id === s.tier);
  for (const k of ROUTE_CELLS) if (cellChoice(tier[k])) s[k] = tier[k];
}

/** Change the tiers or the route's tier with `change`: what named a tier now gone moves on, and a route that followed its tier still does. */
function editTiers(state, change) {
  const followed = routeFollows(state);
  change();
  syncPlaybooks(state.parts);
  reconcileTiers(state.parts);
  if (followed && !routeFollows(state)) followTier(state);
}

/** Add a tier after the last, at its efforts, on each column's own model. */
function addTier(state) {
  const { tiers } = state.parts;
  let n = tiers.length + 1;
  while (tiers.some(t => t.id === `tier-${n}` || t.name.trim().toLowerCase() === `tier ${n}`)) n++;
  const last = tiers[tiers.length - 1];
  const cells = TIER_CELLS.filter(k => Object.hasOwn(last, k)).map(k => [k, last[k] === 'none' ? 'none' : choiceText({ ...cellChoice(last[k]), model: COLUMN_MODEL[k] })]);
  editTiers(state, () => tiers.push({ id: `tier-${n}`, name: `Tier ${n}`, fits: 'Describe the work it fits', ...Object.fromEntries(cells) }));
}

const removeTier = (state, i) => editTiers(state, () => state.parts.tiers.splice(i, 1));

/** Swap a tier with its neighbour `d` places on. */
function moveTier(state, i, d) {
  const { tiers } = state.parts;
  if (tiers[i + d]) [tiers[i], tiers[i + d]] = [tiers[i + d], tiers[i]];
}

/** Put a cell on its column's own model, its efforts kept. */
const useColumnModel = (state, at, key) => editTiers(state, () => putCell(state, at, key, choiceText({ ...cellChoice(at[key]), model: COLUMN_MODEL[key] })));

/** The model a cell runs on in one app, `row` of `harnessList`: '' when that app names none. */
function cellModel(row, cell) {
  const { model } = cellChoice(cell);
  const role = Object.keys(COLUMN_MODEL).find(k => COLUMN_MODEL[k] === model);
  return role ? row.models[COLUMN_ROLE[role]] || (role === 'light' ? row.models.executor : '') : model;
}

/** Whether an app takes the effort in the model's name: one of its own models, or one saved for it, holds the slot. */
function effortInName(state, row) {
  const known = PACT.harness.known.find(k => k.id === row.id);
  const saved = describedHarnesses(state).find(h => h.id === row.id);
  return [known, saved, row].some(h => Object.values(h?.models || {}).some(m => m && m.includes(harnessLib.EFFORT_SLOT)));
}

/** Whether a cell's effort does nothing in an app, since the name of the model there already fixes it. */
const effortFixed = (state, row, cell) => effortInName(state, row) && !cellModel(row, cell).includes(harnessLib.EFFORT_SLOT);

/** Give every other app the efforts of the app `id`, each at the nearest one it takes. */
function copyEfforts(state, id) {
  const row = harnessList(state).find(r => r.id === id);
  const others = describedHarnesses(state).filter(h => h.id !== id);
  const copy = (at, keys) => {
    for (const key of keys) {
      const cell = tierCell(at, key);
      const from = cellEfforts(cell, [id])?.[id];
      if (from && !effortFixed(state, row, cell)) setEfforts(state, at, key, Object.fromEntries(others.map(h => [h.id, harnessLib.clampEffort(from, effortsOf(h))])));
    }
  };
  const own = !routeFollows(state);
  editTiers(state, () => {
    for (const t of state.parts.tiers) copy(t, TIER_CELLS);
    if (own) copy(state.parts.sensitive, ROUTE_CELLS);
  });
}

// One change to the parts that can be taken back where it was made: { where, text, before, after }.
let undoable = null;

/** Make `change` to the parts and offer to take it back, at `where`. */
function withUndo(state, where, text, change) {
  const before = JSON.stringify(state.parts);
  change();
  undoable = { where, text, before, after: JSON.stringify(state.parts) };
}

/** What can be taken back at `where`, or null: any other change to the parts ends the offer. */
const undoOffer = (state, where) => (undoable?.where === where && undoable.after === JSON.stringify(state.parts) ? undoable : null);

/** Put the parts back as they were before that change. */
function takeBack(state) {
  state.parts = JSON.parse(undoable.before);
  syncPlaybooks(state.parts);
  undoable = null;
}

// The models each app's menus offer, as [what is saved, what the menu says].
const APP_MODELS = Object.freeze({
  claude: ['opus', 'sonnet', 'haiku', 'fable'].map(m => [m, m]),
  codex: ['gpt-6.3-astra', 'gpt-6.2-sol'].map(m => [m, m]),
  antigravity: [['gemini-4-neon-<effort>', 'Gemini Neon'], ['gemini-helium-<effort>', 'Gemini Helium'], ['gemini-4-hydrogen-<effort>', 'Gemini Hydrogen']],
});

/** A model menu's entries for one app: its own, then those its entry and the page hold now, then the person's models list. */
function modelMenu(state, row) {
  const saved = describedHarnesses(state).find(h => h.id === row.id);
  const listed = state.models.filter(m => !MODEL_NAMES.includes(m)).map(agentModelOf);
  const menu = new Map(APP_MODELS[row.id]);
  for (const m of [...Object.values(saved?.models || {}), ...Object.values(row.models), ...listed]) if (m && !menu.has(m)) menu.set(m, m);
  return [...menu];
}

// ------------------------------------------------------------ agent models

/** Take out the model an app's own entry gives one agent, or every agent for `*`. */
function clearAgentModel(state, id, agent) {
  (state.harnesses.agentModels[id] ||= {})[agent] = null;
}

/** The models the person's own entries give single agents, `*` for every other one: [{ id, name, agent, model }]. */
function savedAgentModels(state) {
  const own = harnessesWith(PACT.machine?.harnesses, changesOf(state))?.own || [];
  const names = new Map(harnessList(state).map(r => [r.id, r.name]));
  return own.flatMap(e => Object.entries(e.agentModels || {}).map(([agent, model]) => ({ id: e.id, name: names.get(e.id) ?? e.id, agent, model })));
}

/** The saved configuration and what the installer's renderer is handed for it. */
function rendering(state) {
  const { config, files } = savedConfig(state);
  const agents = new Map(PACT.agents.map(a => [a.name, configuredAgent(a, config)]));
  return { config, input: { rules: configuredRules(config, files), agents, commands: new Map(Object.entries(PACT.harness.commands)), workflows: shownPlaybooks(state).map(b => b.text) } };
}

/** The agents one harness's rules can't name a model for, since the model their role names has no display name there. */
function unnamedAgents(state, id) {
  const { config, input } = rendering(state);
  const h = resolved(config.harnesses?.own).find(x => x.id === id);
  if (h.agents?.format !== 'antigravity-md' || !h.models) return [];
  return Object.entries(acrossColumn(harnessLib, input, h).agents || {}).filter(([, a]) => a.dropped && a.model === null).map(([name]) => name);
}

/** A column per harness, known and own, detected or not: what the install would write for it. */
function across(state) {
  const { config, input } = rendering(state);
  return resolved(config.harnesses?.own).map(h => ({ ...acrossColumn(harnessLib, input, h), heading: PACT.harness.known.find(k => k.id === h.id)?.name ?? h.id }));
}

/** Those columns as the table the page and the overview page show. */
function acrossTable(columns) {
  return { heads: columns.map(c => ({ id: c.id, name: c.heading })), rows: acrossRows(columns, PACT.agents.map(a => a.name)) };
}

/** The configuration the next install would read: the page's save, over what the pact folder holds. */
function savedConfig(state) {
  const files = buildFiles(state);
  const m = PACT.machine;
  const there = m && Object.fromEntries(Object.entries({ settings: m.settings, agents: m.agents, commands: m.commands, commandsOff: m.commandsOff, tools: m.tools, harnesses: Object.keys(m.harnesses).length ? m.harnesses : null }).filter(([, v]) => v));
  const kept = there ? keepFolderKeys(files, JSON.stringify(there), changesOf(state), touchedAgents(state), touchedSettings(state)) : { files };
  return { config: JSON.parse(kept.files[0].text), files };
}

/** The rules file as the renderer configures it, the notice's fingerprint left to the install. */
function configuredRules(config, files) {
  const { templates, open, aliases } = PACT.harness;
  const set = config.settings || {};
  const fill = { 'config-notice': ['', NOTICE_SHOWN] };
  for (const name of [PACT.setting.name, PACT.session.name]) {
    if (!Object.hasOwn(set, name)) continue;
    fill[name] = set[name] === false ? [] : templates[name].map(l => l.replace('${n}', set[name]));
  }
  for (const tool of config.tools || []) if (templates[`tool-${tool}`]) fill[`tool-${tool}`] = templates[`tool-${tool}`];
  if (set[PACT.identitySwitch.name] === true) fill['tool-agent-identity'] = templates['tool-agent-identity'];
  const blocks = Object.fromEntries((config.edits || []).map(e => [e.mark, files.find(f => f.path === `blocks/${e.file}`).text.slice(0, -1).split('\n')]));
  const out = [];
  let skip = null;
  for (const line of PACT.harness.rules.split('\n')) {
    const m = /^( *)<!-- pact:(begin|end) ([a-z][a-z0-9-]*) -->$/.exec(line);
    // A mark's older name reads as the mark it became (PACT-287 S3.D13).
    const mark = m ? (Object.hasOwn(aliases, m[3]) ? aliases[m[3]] : m[3]) : null;
    if (m && mark === skip && m[2] === 'end') skip = null;
    else if (skip) continue;
    else if (!m || !mark || !open.includes(mark)) out.push(line);
    else if (m[2] === 'begin') {
      const made = fill[mark] || (blocks[mark] && blocks[mark].map(l => `${m[1]}${l}`));
      if (made) {
        out.push(...made);
        skip = mark;
      }
    }
  }
  return out.join('\n');
}

/** A pact agent's file with the model and effort the configuration sets. */
function configuredAgent(a, config) {
  const want = (config.agents || {})[a.name] || {};
  let text = a.file;
  if (want.model) text = text.replace(/^model:.*$/m, () => `model: ${want.model}`);
  if (want.effort) text = text.replace(/^effort:.*$/m, () => `effort: ${want.effort}`);
  return text;
}

/**
 * What the install would write for one harness from the page as it stands:
 * { refusal, warnings, files: [{ path, text, yours }] }, the rules file first.
 * `yours` marks an agent file the person wrote here, which the install leaves
 * alone. A refusal of the installer's replaces the files.
 */
function receives(state, id) {
  const { config, files: saved } = savedConfig(state);
  const commands = new Map(Object.entries(PACT.harness.commands));
  const off = new Set(config.commandsOff || []);
  const on = new Set([...(PACT.harness.defaultCommands || []).filter(c => !off.has(c)), ...(config.commands || []), ALWAYS_COMMAND.name]);
  try {
    const all = resolved(config.harnesses && config.harnesses.own);
    const h = all.find(x => x.id === id);
    const agents = new Map(PACT.agents.map(a => [a.name, configuredAgent(a, config)]));
    const input = { rules: configuredRules(config, saved), agents, commands, workflows: shownPlaybooks(state).map(b => b.text), ids: all.map(x => x.id) };
    const one = harnessLib.renderHarnesses({ ...input, harnesses: [h] });
    // The skills folder is one for every harness that reads it, so it renders for all of them that take the install.
    const taken = new Set([...takenIds(state), id]);
    const readers = all.filter(x => taken.has(x.id)).map(x => ({ ...x, rules: { ...x.rules, cap: null, sharedCap: null } }));
    const shared = h.skills ? harnessLib.renderHarnesses({ ...input, harnesses: readers }).files : new Map();
    const out = [];
    const add = (path, text, yours = false) => out.push({ path, text, yours });
    for (const [rel, text] of one.files) {
      const [, , part, ...rest] = rel.split('/');
      const file = rest.join('/');
      if (rel === `rendered/${id}/rules.md`) add(`~/${h.rules.path}`, text);
      else if (rel === 'rendered/work.md') add('~/.pact/work.md', text);
      else if (rel.startsWith(`rendered/${id}/agents/`)) {
        const name = file.replace(/\.(md|toml)$/, '');
        // Only Claude Code's folder is where the page saves an agent file of the person's own.
        const mine = id === 'claude' && Object.hasOwn(state.own, name);
        add(`~/${h.agents.dir}/${file}`, mine ? ownFile(state, name) : text, mine);
      } else if (rel.startsWith(`rendered/${id}/commands/`) && part === 'commands' && on.has(file.replace(/^pact\//, '').slice(0, -3))) add(`~/${h.commands.dir}/${file}`, text);
    }
    if (id === 'claude' && h.agents) for (const name of Object.keys(state.own).sort()) if (!agents.has(name)) add(`~/${h.agents.dir}/${name}.md`, ownFile(state, name), true);
    for (const [rel, text] of shared) {
      const m = /^rendered\/skills\/pact-([^/]+)\/(.+)$/.exec(rel);
      if (m && on.has(m[1])) add(`~/.pact/skills/pact-${m[1]}/${m[2]}`, text);
    }
    return { refusal: null, warnings: one.warnings, files: out };
  } catch (e) {
    if (!(e instanceof harnessLib.Refusal)) throw e;
    return { refusal: e.why, warnings: [], files: [] };
  }
}

// Shown wherever the config.json download button is, with or without a folder picker.
const DOWNLOAD_NOTE = 'Unless you set the commands under Settings, a downloaded config.json holds no commands or commandsOff list: if yours has either, copy it across, or the next install uses its defaults and drops opt-in commands. Unless you set the tools under Settings, a downloaded config.json holds no tools list: if yours has one, copy its tools entry across, or the next install deletes those tools. A downloaded config.json never reads yours for apps either: its harnesses key, there only when you change an app under Agents, holds your changes over what this page knew, so merge it with yours, or the next install picks its harnesses without your entries.';
// Configurable pact commands (PACT-141), with defaults first and opt-in last.
// /pact:scriptorium is not among them: every install puts it in place with the builder kit.
const OPT_COMMANDS = Object.freeze([
  { name: 'help', defaultOn: true, what: 'Orientation: active pact commands, active workflows, Scriptorium and file locations, and how to edit or create workflows in chat.' },
  { name: 'scry', defaultOn: true, what: '"What needs me right now?": asks the agent two questions: what happened since we last spoke? What do you need from me?' },
  { name: 'finis', defaultOn: true, what: '"We\'re done, archive this session": checks for anything outstanding and archives the session if there is none.' },
  { name: 'decipher', defaultOn: true, what: '"Explain that in plain language": restates the last technical explanation or diff without jargon.' },
  { name: 'trace', defaultOn: true, what: '"Why is it like this?": read-only explanation of why a choice, code path, or design exists and what alternatives were weighed.' },
  { name: 'banish', defaultOn: true, what: '"Strip AI slop": cleans redundant comments, unnecessary boilerplate, and prose tells in the uncommitted diff or named files while keeping checks intact.' },
  { name: 'chronicle', defaultOn: true, what: '"Catch me up": concise summary of current workflow, stage, tier, checkpoints taken, key changes, and what is next.' },
  { name: 'inscribe', defaultOn: true, what: 'Project setup: asks a few questions, each of which you can skip, and writes the project\'s key files, such as its threat model, after showing them.' },
  { name: 'winnow', defaultOn: true, what: 'Security audit: lists the project\'s guards and which of them stop no attacker in its threat model, for you to pick what to cut. Changes nothing.' },
  { name: 'augur', defaultOn: true, what: '"What do agents keep getting wrong here?": groups repeated mistakes into classes, ranks each by the level that would make it impossible, and files at most two as Plan items. Also lists comments and limits that are stale or give no reason. A session runs it when due. Changes and commits nothing.' },
  { name: 'make-it-so', defaultOn: false, what: '"Accept all recommendations": carries out every recommendation in the last message.' },
]);
const ALWAYS_COMMAND = { name: 'scriptorium', what: 'Always installed: the builder is part of the pact.' };
function effectiveCommands(state) {
  if (Array.isArray(state.commands)) return state.commands;
  const off = new Set(PACT.machine?.commandsOff || []);
  const on = new Set(PACT.machine?.commands || []);
  return OPT_COMMANDS.filter(c => (c.defaultOn ? !off.has(c.name) : on.has(c.name))).map(c => c.name);
}
// The pact tools a save may list (#280), in the installer's order, each off unless ticked, with what it does.
const OPT_TOOLS = Object.freeze([
  { name: 'poster', what: "Posts free text to GitHub as your gh account, edits what a session posted, and reads back what landed; its scan is a backstop, not a guarantee. Turning it on adds a rule to the rules file, which a dry run with --review-folder shows." },
  { name: 'cleaner', what: "Removes leftover worktrees under .claude/worktrees/ and their local branches, only those it named back and you said yes to; it forces only on an override pair you gave for that run. Turning it on adds a rule to the rules file, deny rules on raw removal commands and ask rules on remove --override to Claude Code's settings.json and the cross-harness guard hook." },
  { name: 'clef', label: 'Install a decision-one model', what: "Clef Flash and Clef Full are local decision models, run with no Ollama. Choosing one turns on the tool clef: when you run its setup, it downloads a llama.cpp server build (about 12–38 MB) and a Clef model (about 6.7 GB, or about 19.5 GB for the full variant) from GitHub and Hugging Face, then runs them on this machine, listening on 127.0.0.1 only. It adds nothing to the rules file." },
  { name: 'signet', what: "Lets an agent use a secret from your password manager by reference, as its own agent identity, without seeing the value. Each provider uses Proton Pass or 1Password, as you set it up; Settings picks the one setup uses when you don't name one. It runs that manager's CLI with the provider's token kept in the platform's secret store, and puts secrets into one command at a time. With Proton Pass it sends each use's reason, and which items it used, to Proton Pass; with 1Password the reason stays in signet's local log, and a command run through signet can read the token. You run its setup yourself, in your own terminal (docs/signet.md)." },
  { name: 'linear-app', what: "Lets each provider's sessions reach Linear through their harness's Linear connector as that provider's own Linear app. It keeps each provider's Linear token in the platform's secret store, mints it through signet from the Linear client you keep in the provider's password manager (Proton Pass or 1Password), and sends the mint, the revoke of any token it replaces or refuses, and each connector call to Linear; with Proton Pass, signet sends each mint's reason and the items it read to Proton Pass. It needs signet. Its guide walks the setup one provider at a time (docs/linear-app.md)." },
]);
// The decision models the menu offers, the default first; a save writes the one chosen as decision-model.
const DECISION_MODELS = Object.freeze([
  { name: 'clef-flash', label: 'Clef Flash (default): local, about 6.7 GB' },
  { name: 'clef-full', label: 'Clef Full: local, about 19.5 GB' },
]);
// #262 addendum 3: a save writes agent files and never deletes one, and every file in agents/ installs.
const AGENTS_NOTE = 'An agent file a save writes is yours: an install never writes over it, and a save deletes nothing.';

// The preset the page starts from when the builder file brings no parts of its own; Reset comes back to it.
const LANDING_PRESET = 'level-3-full';

/** Where the page starts, and where Reset puts it: the plain pact with the landing preset taken, unless the builder file brings parts of its own. */
function startState() {
  const state = initialState();
  const landing = !PACT.ownParts && PACT.presets.find(p => p.id === LANDING_PRESET);
  if (landing) takePreset(state, landing, presetPicks(landing));
  return state;
}

/** Whether the page is where it started. */
function atStart(state) {
  return JSON.stringify(state) === JSON.stringify(startState());
}

/**
 * Put everything back to where the page started: the limits, every part and
 * every agent setting. Returns what was there, to put back with restoreAll.
 */
function resetAll(state) {
  const before = JSON.stringify(state);
  Object.assign(state, startState());
  return before;
}

// #262 addendum 4: presets and shared results. A preset is a builder file: the
// parts it gives, its models and its agent files. The person ticks what to take.
const PRESET_PARTS = Object.freeze({ moves: 'The moves', tiers: 'Tiers', sensitive: 'Sensitive work', workflowGraph: 'Workflow', playbooks: 'Playbooks', lenses: 'Lens and agent roster', qualities: 'Qualities', costLimits: 'Cost limits' });
const PRESET_AGENT_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * A shared builder file's text as a preset, checked as the page can: { preset }
 * or { refuse } with why. The parts it gives must pass the builder's checks
 * with the pact's defaults for the rest; a key the page doesn't know refuses.
 */
/** Whether a decoded key or string holds a character the page refuses, or a lone surrogate; a line feed passes. */
function holdsEscapedChar(v) {
  const bad = s => [...s].some(ch => { const cp = ch.codePointAt(0); return cp !== 10 && (refusedChar(cp) || (cp >= 0xd800 && cp <= 0xdfff)); });
  if (typeof v === 'string') return bad(v);
  if (Array.isArray(v)) return v.some(holdsEscapedChar);
  if (!v || typeof v !== 'object') return false;
  return Object.keys(v).some(k => bad(k) || holdsEscapedChar(v[k]));
}

/** An opened file's name as the page shows it: fixed text when it holds a line break or a character holdsEscapedChar refuses (#327). */
function fileLabel(name) {
  return /\n/.test(name) || holdsEscapedChar(name) ? 'A shared file' : name;
}

function presetFromText(text, title = 'A shared file') {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    return { refuse: 'it is not valid JSON' };
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { refuse: 'it is not a JSON object' };
  // #327: a JSON escape can decode to a character the file's bytes would show; checked before any of its text is shown.
  if (holdsEscapedChar(doc)) return { refuse: 'it holds an escaped invisible, direction-changing or control character in a key or string' };
  // #280: no shared file turns on code that posts as the person.
  if (Object.hasOwn(doc, 'tools')) return { refuse: 'it holds a tools list, and a builder file never turns a tool on: tick tools under Settings' };
  const known = ['schema', 'title', 'yours', 'base', ...Object.keys(PRESET_PARTS), 'models', 'agentFiles', 'skills', 'settings'];
  const extra = Object.keys(doc).filter(k => !known.includes(k));
  if (extra.length) return { refuse: `it holds keys a builder file doesn't: ${extra.slice(0, 3).join(', ')}` };
  if (doc.schema !== 1) return { refuse: 'its schema is not 1' };
  // PACT-169: with base, a part the file leaves out is the default configuration's, and the preset gives every part.
  if (Object.hasOwn(doc, 'base') && doc.base !== 'default') return { refuse: 'its base is not "default"' };
  const base = doc.base === 'default';
  const hasPlaybooks = Object.hasOwn(doc, 'playbooks') || (base && !Object.hasOwn(doc, 'workflowGraph'));
  const all = upgradeParts({ ...copyParts(base ? PACT.defaultConfig.parts : PACT.parts.defaults), ...copyParts(Object.fromEntries(Object.keys(PRESET_PARTS).filter(k => Object.hasOwn(doc, k)).map(k => [k, doc[k]]))) }, { hasPlaybooks });
  // A retired agent's name goes, with a note on the preset (#302).
  const droppedRetired = dropRetired(all);
  // Its tiers meet the pact's workflow when it carries no workflow of its own, as they would on the page.
  reconcileTiers(all);
  const bad = partsProblems(all).filter(f => f.level === 'error');
  if (bad.length) return { refuse: bad.slice(0, 3).map(f => `${f.part}: ${f.text}`).join('; ') };
  /** @type {Preset} */
  const preset = { id: 'file', title: typeof doc.title === 'string' && doc.title.trim() ? doc.title.trim().slice(0, 80) : title, parts: Object.fromEntries(Object.keys(PRESET_PARTS).filter(k => base || Object.hasOwn(doc, k)).map(k => [k, all[k]])) };
  if (droppedRetired) preset.droppedRetired = true;
  if (Object.hasOwn(doc, 'models')) {
    const m = modelsProblems(doc.models);
    if (m.length) return { refuse: `models: ${m[0]}` };
    preset.models = [...doc.models];
  }
  if (Object.hasOwn(doc, 'agentFiles')) {
    const f = doc.agentFiles;
    if (!f || typeof f !== 'object' || Array.isArray(f) || Object.keys(f).length > 32) return { refuse: 'agentFiles must map at most 32 agent names to their files' };
    for (const [i, [name, t]] of Object.entries(f).entries()) if (!PRESET_AGENT_RE.test(name) || typeof t !== 'string' || !t.trim() || t.length > 65536) return { refuse: `agentFiles entry ${i + 1} is not an agent name with a file` };
    preset.agentFiles = Object.fromEntries(Object.entries(f).filter(([name]) => !RETIRED_AGENTS.includes(name)));
    if (Object.keys(preset.agentFiles).length !== Object.keys(f).length) preset.droppedRetired = true;
    if (!Object.keys(preset.agentFiles).length) delete preset.agentFiles;
  }
  // #183 T4a: skill sources, checked as the installer's renderer checks them.
  if (Object.hasOwn(doc, 'skills')) {
    const k = skillsProblems(doc.skills);
    if (k.length) return { refuse: k[0] };
    if (doc.skills.length) preset.skills = JSON.parse(JSON.stringify(doc.skills));
  }
  // #564: a retired setting, as a boolean, is dropped with a note on the preset that names it; any other settings content is refused.
  const retiredNames = PACT.retiredSettings.join(', ');
  if (Object.hasOwn(doc, 'settings')) {
    if (!doc.settings || typeof doc.settings !== 'object' || Array.isArray(doc.settings) || Object.keys(doc.settings).some(k => !PACT.retiredSettings.includes(k))) return { refuse: `settings may hold only ${retiredNames}, which the pact retired` };
    for (const name of PACT.retiredSettings) {
      if (!Object.hasOwn(doc.settings, name)) continue;
      if (typeof doc.settings[name] !== 'boolean') return { refuse: `settings ${name} must be true or false` };
      preset.droppedRetiredSetting = [preset.droppedRetiredSetting, name].filter(Boolean).join(', ');
    }
  }
  if (!Object.keys(preset.parts).length && !preset.models && !preset.agentFiles && !preset.skills) return { refuse: preset.droppedRetiredSetting ? `it gives no part, models, agent files or skill sources; its only content was ${preset.droppedRetiredSetting}, which the pact retired` : 'it gives no part, models, agent files or skill sources' };
  return { preset };
}

/** What a preset offers to take, each ticked: ['part:<key>' | 'models' | 'agent:<name>' | 'skills']. */
function presetPicks(preset) {
  return [...Object.keys(preset.parts).map(k => `part:${k}`), ...(preset.models ? ['models'] : []), ...Object.keys(preset.agentFiles || {}).map(n => `agent:${n}`), ...(preset.skills ? ['skills'] : [])];
}

/**
 * The picks the take view starts with. Only a shipped preset's agent rows start
 * ticked: one from a shared file or a person's own folder may be a file someone
 * handed them, and an agent file can replace scout or a security lens.
 */
function startPicks(preset) {
  const shipped = PACT.presets.includes(preset);
  // #183 T4a: skill sources name third-party code, so a shared file's skill sources start unticked too.
  return presetPicks(preset).filter(k => shipped || (!k.startsWith('agent:') && k !== 'skills'));
}

/** The take view's sentence on why agent rows start unticked, or '' when they start ticked. */
function takeNote(preset) {
  if (PACT.presets.includes(preset)) return '';
  // #183 T4a: skill sources start unticked as agent files do.
  if (preset.skills) return ` This file may be one someone handed you, so its agent files and skill sources start unticked: tick each one you mean to take.`;
  if (PACT.ownPresets.includes(preset)) return ` This preset came from presets/${preset.id}.json in your presets folder, which may hold a file someone handed you, so its agent files start unticked: tick each one you mean to take.`;
  return ` A shared file's agent files start unticked: tick each one you mean to take.`;
}

function syncPlaybooks(parts) {
  if (!isObj(parts) || !Array.isArray(parts.playbooks) || !parts.playbooks.length) return;
  const def = parts.playbooks.find(pb => isObj(pb) && pb.default) || parts.playbooks[0];
  if (isObj(def) && isObj(parts.workflowGraph)) def.graph = parts.workflowGraph;
}

/** Take the ticked `picks` of `preset` into `state`, each replacing the person's own. Returns the agent names taken. */
function takePreset(state, preset, picks) {
  const taken = [];
  for (const pick of picks) {
    const [kind, key] = pick.split(/:(.*)/s);
    if (kind === 'part' && Object.hasOwn(preset.parts, key)) {
      state.parts[key] = copyParts(preset.parts[key]);
      if (key === 'playbooks') {
        const def = state.parts.playbooks.find(pb => isObj(pb) && pb.default) || state.parts.playbooks[0];
        if (isObj(def) && isObj(def.graph)) state.parts.workflowGraph = def.graph;
      } else if (key === 'workflowGraph') {
        syncPlaybooks(state.parts);
      }
    }
    else if (kind === 'models' && preset.models) state.models = [...preset.models];
    else if (kind === 'skills' && preset.skills) state.skills = JSON.parse(JSON.stringify(preset.skills));
    else if (kind === 'agent' && preset.agentFiles && Object.hasOwn(preset.agentFiles, key)) {
      state.own[key] = preset.agentFiles[key];
      if (state.agents[key]) state.agents[key] = fileModel(preset.agentFiles[key], state.agents[key]);
      taken.push(key);
    }
  }
  reconcileTiers(state.parts);
  return taken;
}

function restoreAll(state, snap) {
  Object.assign(state, JSON.parse(snap));
}




/**
 * The pact's text laid out for reading: its hard line breaks joined back into
 * paragraphs, with list items and blank-line breaks kept. Display only; the
 * saved files keep the text exactly as written.
 */
function reflow(text) {
  return String(text)
    .split(/\n{2,}/)
    .map(para => para.split('\n').reduce((acc, line) => {
      if (!acc) return line;
      return /^\s*(?:[-*] |\d+\. )/.test(line) ? `${acc}\n${line}` : `${acc} ${line.trim()}`;
    }, ''))
    .join('\n\n');
}

// ------------------------------------------------------------ the page

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    // A title is shown as the page's help note (Vellum), never the browser's tooltip.
    else if (k === 'title') e.setAttribute('data-vl-help', v);
    else e.setAttribute(k, v);
  }
  // The design system's form controls.
  if (tag === 'select') e.classList.add('vl-select');
  else if (tag === 'textarea') e.classList.add('vl-textarea');
  else if (tag === 'input' && ['text', 'number'].includes((props && props.type) || 'text')) e.classList.add('vl-input');
  for (const c of kids) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}

function svgIcon(name, cls = 'vl-icon') {
  const src = document.getElementById(`wf-ic-${name}`);
  if (src && typeof src.cloneNode === 'function') {
    const n = /** @type {Element} */ (src.cloneNode(true));
    n.removeAttribute('id');
    if (cls) n.setAttribute('class', cls);
    return n;
  }
  return null;
}

/** Reflowed text as nodes: `code` spans and **bold** become elements, everything else stays text. */
function prose(text, cls) {
  const p = el('p', { class: cls || 'prose' });
  for (const piece of reflow(text).split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/)) {
    if (!piece) continue;
    if (piece.startsWith('`') && piece.endsWith('`') && piece.length > 2) p.append(el('code', { text: piece.slice(1, -1) }));
    else if (piece.startsWith('**') && piece.endsWith('**') && piece.length > 4) p.append(el('strong', { text: piece.slice(2, -2) }));
    else p.append(piece);
  }
  return p;
}

/**
 * A multi-select of tags: each value a chip with a ×, and a dropdown that
 * adds one of the options not yet chosen. `onChange` gets the new list.
 */
function tagPicker(label, values, options, onChange) {
  const left = options.filter(o => !values.includes(o));
  const add = el('select', { class: 'vl-select', 'aria-label': `Add to ${label}` }, el('option', { value: '', text: left.length ? '+ add' : 'nothing left to add' }), ...left.map(o => el('option', { value: o, text: o })));
  add.disabled = !left.length;
  add.addEventListener('change', () => {
    if (add.value) onChange([...values, add.value]);
  });
  // The chips above, the select below, as the Tools field lays them out; the select stays when nothing is left to add (#279).
  const chips = values.map(v => el('span', { class: 'wf-chip tag' }, v, el('button', { type: 'button', 'data-vl-help': 'Remove', 'aria-label': `Remove ${v} from ${label}`, onclick: () => onChange(values.filter(x => x !== v)) }, '×')));
  return el('div', { class: 'tag-field', role: 'group', 'aria-label': label }, ...(chips.length ? [el('div', { class: 'tags' }, ...chips)] : []), add);
}

/**
 * A free-form tag list: each value a tag with a remove button, and a box where
 * typing a name and pressing Enter or a comma adds it; Backspace in an empty
 * box removes the last tag.
 */
function tagInput(label, values, onChange, placeholder = '') {
  const box = el('input', { type: 'text', class: 'vl-input', 'aria-label': `Add to ${label}`, placeholder });
  const take = () => {
    const add = box.value.split(',').map(v => v.trim()).filter(v => v && !values.includes(v));
    box.value = '';
    if (add.length) onChange([...values, ...add]);
  };
  box.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      take();
    } else if (e.key === 'Backspace' && box.value === '' && values.length) onChange(values.slice(0, -1));
  });
  box.addEventListener('change', take);
  return el('div', { class: 'tags tag-input', role: 'group', 'aria-label': label }, ...values.map(v => el('span', { class: 'wf-chip tag' }, v, el('button', { type: 'button', 'data-vl-help': 'Remove', 'aria-label': `Remove ${v} from ${label}`, onclick: () => onChange(values.filter(x => x !== v)) }, '×'))), box);
}

/** The tool names in a tools line's value, `A, B` or `[A, B]`. */
const toolList = v => v.replace(/^\[|\]$/g, '').split(',').map(t => t.trim()).filter(Boolean);

/** A chip button. A toggle (a mode, the scheme) says whether it is pressed; an action doesn't. */
function chip(label, on, onclick, extra, toggle) {
  const b = el('button', { type: 'button', class: `vl-tool-chip${on ? ' vl-tool-chip--on' : ''}${extra ? ` ${extra}` : ''}`, onclick }, label);
  if (toggle) b.setAttribute('aria-pressed', on ? 'true' : 'false');
  return b;
}

// ------------------------------------------------------------ the workflow canvas (#262)

// The editor for the four parts Scriptorium builds: #143's prototype v3, its
// canvas, its run-through pulse and its tour, kept. Everything it shows is
// built with el() and textContent; the links are drawn on a 2D canvas, so the
// page needs no markup string and no namespace address.

const WF_STAGE_MODELS = { plan: 'The Plan column', build: 'The Build column', light: 'The Light column', owner: 'None' };
const WF_WHEN_LABELS = {
  'every-build': 'Every build',
  tiers: 'At these tiers',
  sensitive: 'On the sensitive route',
  'sensitive-declined': 'Once, when the list matches and the route was not taken',
  words: 'In your own words',
};
const wfCap = t => t.charAt(0).toUpperCase() + t.slice(1);
function whenTextOf(parts, o) {
  if (o.when === 'words') return o.words || '(your words)';
  if (o.when === 'tiers') return wfCap(tiersWords(parts, o.tiers));
  return WF_WHEN_LABELS[o.when] || o.when;
}
function inventoryKnown(pact = PACT) {
  return Boolean(pact && (pact.machine !== null || (pact.yours && ((pact.yours.skills && pact.yours.skills.length) || (pact.yours.commands && pact.yours.commands.length)))));
}
const _invCache = new WeakMap();
function yoursSets(pact) {
  if (!pact || !pact.yours) return { skills: new Set(), commands: new Set() };
  let hit = _invCache.get(pact);
  if (!hit) {
    hit = {
      skills: new Set((pact.yours.skills || []).map(x => x.name)),
      commands: new Set((pact.yours.commands || []).map(x => x.name)),
    };
    _invCache.set(pact, hit);
  }
  return hit;
}
function skillStatus(name, state, pact = PACT) {
  const v = String(name || '');
  if (v.startsWith('/pact:')) {
    const cmd = v.slice('/pact:'.length);
    return cmd === 'scriptorium' || effectiveCommands(state).includes(cmd) ? 'installed' : 'missing';
  }
  if (!inventoryKnown(pact)) return 'unscanned';
  const sets = yoursSets(pact);
  if (v.startsWith('/')) {
    const stem = v.slice(1);
    return sets.commands.has(stem) ? 'installed' : 'missing';
  }
  const stem = v.includes(':') ? v.split(':').pop() : '';
  return sets.skills.has(v) || (stem && sets.skills.has(stem)) ? 'installed' : 'missing';
}
/** How a skill behaves during `run()` for a stage, tier and route: 'used', 'offered', or null when inactive. */
function skillRunKind(state, stageId, k, tierId, route = false, playbookId = null) {
  if (!k || k.on === false) return null;
  const parts = state && state.parts ? state.parts : state;
  const books = Array.isArray(parts.playbooks) && parts.playbooks.length
    ? parts.playbooks
    : [{ id: 'software-delivery', default: true, graph: parts.workflowGraph }];
  const pb = (playbookId && books.find(x => x.id === playbookId)) || books.find(x => x.default) || books[0];
  const g = pb.default ? parts.workflowGraph : pb.graph;
  const st = (g.stages || []).find(s => s.id === stageId);
  if (!st) return null;
  const ts = parts.tiers || [];
  const idx = ts.findIndex(t => t.id === tierId);
  const effTierId = route ? parts.sensitive.tier : (idx >= 0 ? ts[idx].id : (ts[Math.min(1, ts.length - 1)] || {}).id);
  if (Array.isArray(st.skipAt) && st.skipAt.includes(effTierId)) return null;
  if (k.when === 'words' || k.when === 'sensitive-declined') return k.when === 'sensitive-declined' && route ? null : 'offered';
  const active =
    k.when === 'every-build' ||
    (k.when === 'tiers' && Array.isArray(k.tiers) && k.tiers.includes(effTierId)) ||
    (k.when === 'sensitive' && Boolean(route));
  if (!active) return null;
  return k.mode === 'used' ? 'used' : 'offered';
}
function runPreview(state, playbookId, tierId, route = false, pact = PACT) {
  const parts = state.parts;
  const books = Array.isArray(parts.playbooks) && parts.playbooks.length
    ? parts.playbooks
    : [{ id: 'software-delivery', name: 'Software Delivery', kind: 'coding', when: '', skillPacks: [], default: true, graph: parts.workflowGraph }];
  const pb = books.find(x => x.id === playbookId) || books.find(x => x.default) || books[0];
  const g = pb.default ? parts.workflowGraph : pb.graph;
  const ts = parts.tiers;
  const idx = ts.findIndex(t => t.id === tierId);
  const tierIdx = idx >= 0 ? idx : Math.min(1, ts.length - 1);
  const tier = ts[tierIdx];
  const onRoute = Boolean(route);
  const effTierId = onRoute ? parts.sensitive.tier : tier.id;
  const effTierIdx = onRoute ? null : ts.findIndex(t => t.id === effTierId);
  const effTierObj = ts.find(t => t.id === effTierId) || tier;
  const order = stagesInOrder(g);
  const classify = (item, isSkipped) => {
    if (isSkipped || item.on === false) return 'inactive';
    if (item.when === 'every-build') return 'active';
    if (item.when === 'tiers') return Array.isArray(item.tiers) && item.tiers.includes(effTierId) ? 'active' : 'inactive';
    if (item.when === 'sensitive') return onRoute ? 'active' : 'inactive';
    if (item.when === 'words') return 'conditional';
    if (item.when === 'sensitive-declined') return onRoute ? 'inactive' : 'conditional';
    return 'inactive';
  };
  const steps = order.map(st => {
    const isSkipped = Array.isArray(st.skipAt) && st.skipAt.includes(effTierId);
    const modelText = isSkipped ? 'skipped' : stageCell(parts, st, effTierIdx);
    const skills = (g.skills || [])
      .filter(k => k.stage === st.id && k.on !== false)
      .map(k => ({
        id: k.id,
        skill: k.skill,
        command: k.command || '',
        mode: k.mode,
        when: k.when,
        whenText: whenTextOf(parts, k),
        state: classify(k, isSkipped),
        status: skillStatus(k.skill, state, pact),
      }));
    const offers = (g.offers || [])
      .filter(o => o.stage === st.id && o.on !== false)
      .map(o => ({
        id: o.id,
        agents: [...o.agents],
        when: o.when,
        whenText: whenTextOf(parts, o),
        state: classify(o, isSkipped),
      }));
    const links = isSkipped
      ? []
      : (g.links || []).filter(l => l.from === st.id && l.when && l.on !== false).map(l => linkText(g, l, order));
    return { stage: { id: st.id, name: st.name, text: st.text, model: st.model }, skipped: isSkipped, modelText, skills, offers, links };
  });
  return {
    playbook: {
      id: pb.id,
      name: pb.name,
      kind: pb.kind || 'coding',
      when: pb.when || '',
      skillPacks: [...(pb.skillPacks || [])],
      source: `~/.pact/workflows/${pb.id}.md`,
    },
    tier: { id: tier.id, name: tier.name },
    route: onRoute,
    effTierId,
    effTierName: effTierObj.name,
    steps,
  };
}
// The tour is Vellum's: each step is an element with data-vl-tour and data-vl-tour-text.
const TOUR_TEXT = {
  library: 'The nodes library. Drag a stage, a condition, a skill or a lens onto the canvas, or click one to drop it in the middle. A pair drops as one condition with both lenses on it.',
  zoom: "The zoom bar. The canvas shows the active playbook's stages. Switch playbooks in the bar above, drag nodes about, drag the grid to pan, scroll to zoom, or use these.",
  stage: 'A stage. Wire by dragging from a port: a stage to the next stage, back to an earlier one, or down to a condition. A stage has one default way on; every other way out carries a condition, which is how work goes back, or skips ahead.',
  canvas: 'A condition sits between a stage and its lenses and says when they are offered; dotted skill cards show local install status and wire below a stage. Lenses on one condition are offered together.',
  table: 'The workflow table for the active playbook, with an inline Table or Step-by-step view for the selected tier and route.',
  sim: 'Switch the active playbook, pick a tier or sensitive route, read Table or Step-by-step below, or press Run it through to animate active offers and skills.',
  panel: 'Inspect whatever you select on the canvas here, including skill run order and local install details. Use Skills, Commands and Presets in the top bar for everyday choices, and Advanced for Settings, Agents and The pact.',
};
const TOUR_AT = { library: 1, zoom: 2, stage: 3, canvas: 4, table: 5, sim: 6, panel: 7 };
const tourAt = key => ({ 'data-vl-tour': String(TOUR_AT[key]), 'data-vl-tour-text': TOUR_TEXT[key] });

/**
 * Mount the editor in `host`, editing state.parts in place. `changed` runs after every edit.
 * @param {EditorOptions} [opts]
 */
function workflowEditor(host, state, changed, opts = {}) {
  const defaultPlaybook = () => (Array.isArray(state.parts.playbooks) && (state.parts.playbooks.find(pb => pb.default) || state.parts.playbooks[0])) || { id: 'software-delivery', name: 'Software Delivery', kind: 'coding', when: '', default: true, graph: state.parts.workflowGraph };
  const activePlaybook = () => (Array.isArray(state.parts.playbooks) && state.parts.playbooks.find(pb => pb.id === ui.playbookId)) || defaultPlaybook();
  const G = () => {
    const pb = activePlaybook();
    return pb.default ? state.parts.workflowGraph : pb.graph;
  };
  /**
   * The editor's own view: perTier is set when the panel shows a stage's models per tier,
   * and fitted once the canvas has been fitted to the window.
   * @type {{ playbookId: string, sel: any, view: { x: number, y: number, k: number },
   *   work: { tier: string, route: boolean, declined: boolean }, tableView: string, loose: any[], pulses: any[],
   *   temp: any, perTier?: boolean, fitted?: boolean }}
   */
  const ui = {
    playbookId: defaultPlaybook().id,
    sel: null,
    view: { x: 20, y: 10, k: 0.8 },
    work: { tier: 'standard', route: false, declined: false },
    tableView: 'table',
    loose: [],
    pulses: [],
    temp: null,
  };
  let uid = 0;
  let running = false;
  let runToken = 0;
  let raf = 0;
  let drag = null;

  // ---- the graph, read as nodes and links
  const stageById = id => G().stages.find(s => s.id === id);
  const skillList = () => G().skills || (G().skills = []);
  const taken = id => G().stages.some(s => s.id === id) || G().offers.some(o => o.id === id) || skillList().some(k => k.id === id) || ui.loose.some(l => l.id === id);
  const freshId = prefix => {
    let id;
    do id = `${prefix}-${++uid}`;
    while (taken(id));
    return id;
  };
  function nodes() {
    const g = G();
    return [
      ...g.stages.map(s => ({ id: s.id, kind: 'stage', s })),
      ...g.offers.map(o => ({ id: o.id, kind: 'cond', o })),
      ...g.offers.flatMap(o => o.agents.map(a => ({ id: `${o.id}/${a}`, kind: 'agent', name: a, o }))),
      ...(g.skills || []).map(k => ({ id: k.id, kind: 'skill', k })),
      ...ui.loose.map(l => ({ id: l.id, kind: 'agent', name: l.name, loose: l })),
    ];
  }
  const nodeById = id => nodes().find(n => n.id === id);
  function pos(id) {
    const l = ui.loose.find(x => x.id === id);
    if (l) return l;
    const g = G();
    if (!g.layout[id]) g.layout[id] = { x: 0, y: 0 };
    return g.layout[id];
  }
  function links() {
    const g = G();
    return [
      ...g.links.map((l, i) => ({ id: `link-${i}`, kind: l.when ? 'loop' : 'next', from: l.from, to: l.to, link: l })),
      ...g.offers.filter(o => stageById(o.stage)).map(o => ({ id: `check-${o.id}`, kind: 'check', from: o.stage, to: o.id, o })),
      ...g.offers.flatMap(o => o.agents.map(a => ({ id: `fire-${o.id}/${a}`, kind: 'fire', from: o.id, to: `${o.id}/${a}`, o, name: a }))),
      ...(g.skills || []).filter(k => stageById(k.stage)).map(k => ({ id: `use-${k.id}`, kind: 'use', from: k.stage, to: k.id, o: k })),
    ];
  }
  const hasDefault = st => G().links.some(l => l.from === st.id && !l.when && l.on !== false);

  /** The skills and commands this builder lists, as a skill node names them: commands with a leading /. */
  const skillChoices = () => [...PACT.yours.skills.map(x => x.name), ...PACT.yours.commands.map(x => `/${x.name}`)];
  /**
   * A skill's place in its stage's run order (PACT-99), and ↑ and ↓ to move it
   * past its neighbour there. After a move the panel is drawn again, and the
   * focus goes back to the button pressed, or to its partner once that one is
   * disabled.
   */
  function skillOrder(k, st) {
    const g = G();
    const { i, m } = skillPlace(g, k);
    const off = g.skills.some(x => x.stage === k.stage && x.on === false);
    const earlier = `Run ${k.skill} earlier`;
    const later = `Run ${k.skill} later`;
    /** @type {(n: Element, label: string) => HTMLElement | null} */
    const find = (n, label) => {
      if (n.getAttribute && n.getAttribute('aria-label') === label) return /** @type {HTMLElement} */ (n);
      for (const c of Array.from(n.children || [])) {
        const f = find(c, label);
        if (f) return f;
      }
      return null;
    };
    const move = (d, label, partner) => {
      if (!moveSkill(g, k, d)) return;
      arrange(false);
      edited();
      const b = find(panel, label);
      const to = b && b.getAttribute('disabled') == null ? b : find(panel, partner);
      if (to) to.focus();
    };
    const arrow = (text, title, label, partner, d, stop) => el('button', { type: 'button', class: 'row-x', title, 'aria-label': label, ...(stop ? { disabled: '' } : {}), onclick: () => move(d, label, partner) }, text);
    return [
      el('div', { class: 'row-line' },
        el('span', { class: 'vl-annot', text: k.on === false ? `Switched off; its place: ${i} of ${m} at ${st.name}` : `Runs ${i} of ${m} at ${st.name}${off ? ', counting those switched off' : ''}` }),
        arrow('↑', 'Run it earlier', earlier, later, -1, i <= 1),
        arrow('↓', 'Run it later', later, earlier, 1, i >= m)),
    ];
  }
  /**
   * The skill field: one box for a skill or a command (a command with a
   * leading /). As you type, a list under it shows yours that match; with no
   * match it shows nothing, since a name of your own is fine. When the page
   * lists yours and the name isn't among them, a note says so.
   */
  function skillPicker(k) {
    const listed = skillChoices();
    const id = `skill-list-${k.id}`;
    const box = el('input', { type: 'text', class: 'vl-input', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': id, autocomplete: 'off', spellcheck: 'false', placeholder: 'e.g. tdd, or /grill-with-docs', 'aria-label': 'Skill or command' });
    box.value = k.skill;
    // The design system's combobox: it filters these by substring and writes the pick into the box.
    const list = el('div', { role: 'listbox', id, hidden: '' }, ...listed.map((n, i) => el('div', { role: 'option', id: `${id}-${i}`, 'data-value': n, text: n })));
    const note = el('p', { class: 'vl-callout vl-callout--caution', role: 'status' });
    const paintNote = () => {
      const missing = listed.length > 0 && k.skill && !listed.includes(k.skill);
      note.hidden = !missing;
      note.textContent = missing ? 'Not among your skills and commands: check the name, or install it.' : '';
    };
    const set = v => {
      k.skill = v.trim();
      paintNote();
      edited(false);
    };
    box.addEventListener('input', () => set(box.value));
    box.addEventListener('vl-pick', e => {
      set(e.detail.value);
      renderLibrary();
    });
    box.addEventListener('blur', () => renderLibrary());
    paintNote();
    return [el('div', { class: 'vl-field vl-combo' }, el('span', { class: 'vl-field-label', text: 'Skill or command' }), box, list), note];
  }

  // ---- the run: a piece of work, and what it is offered
  // The tier of the piece of work being run through: the one picked, or the second lightest while the picked one is gone.
  const workTier = () => {
    const ts = state.parts.tiers;
    return ts.some(t => t.id === ui.work.tier) ? ui.work.tier : ts[Math.min(1, ts.length - 1)].id;
  };
  const effTier = () => (ui.work.route ? state.parts.sensitive.tier : workTier());
  const skipped = st => st.skipAt.includes(effTier());
  function passes(o) {
    const st = stageById(o.stage);
    if (!o.on || !st || skipped(st) || (o.agents && !o.agents.length)) return false;
    const t = effTier();
    if (o.when === 'every-build') return true;
    if (o.when === 'tiers') return o.tiers.includes(t);
    if (o.when === 'sensitive') return ui.work.route;
    if (o.when === 'sensitive-declined') return ui.work.declined;
    return false;
  }
  const whenText = o => whenTextOf(state.parts, o);
  const cap = wfCap;
  /** A card's words: three lines at most on the card; the whole text is the card's help (cardHelp) and is in the inspector. */
  const wordsOf = o => el('span', { class: 'wf-words', text: whenText(o) });
  const dotEl = st => {
    const cls = st === 'installed' ? 'wf-dot wf-dot--installed' : st === 'missing' ? 'wf-dot wf-dot--missing' : 'wf-dot wf-dot--unscanned';
    const label = st === 'installed' ? 'Installed' : st === 'missing' ? 'Missing' : 'Unscanned';
    return el('span', { class: cls, title: label, 'aria-hidden': 'true' });
  };
  /** What a card says when it is hovered or takes the focus: its whole words, and the skill or command name the card may cut. */
  const cardHelp = n => (n.kind === 'skill' ? `${n.k.skill}${n.k.command ? ` · ${n.k.command}` : ''} · ${n.k.mode}: ${whenText(n.k)}` : `${n.o.agents.join(', ')}: ${whenText(n.o)}`);
  /** A card's accessible name: what it is, and, for a skill with a command the check refuses, that the command is invalid. */
  const cardName = n => {
    if (n.kind === 'stage') return `Stage ${n.s.name}`;
    if (n.kind === 'cond') return `Lens offer: ${n.o.agents.join(' and ') || 'no lenses yet'}`;
    if (n.kind === 'skill') return badCommand(n.k) ? `Skill ${n.k.skill}: the command ${n.k.command} is invalid` : `Skill ${n.k.skill}${n.k.command ? `, command ${n.k.command}` : ''}, ${n.k.mode}`;
    return `Lens ${n.name}`;
  };
  const badCommand = k => Object.hasOwn(k, 'command') && !COMMAND_RE.test(k.command);
  const tierIds = () => state.parts.tiers.map(t => t.id);
  // An offer's or a skill's condition: picking "at these tiers" starts from every tier but the lightest.
  const setWhen = (o, v) => {
    o.when = v;
    if (v !== 'words') o.words = '';
    if (v === 'tiers') o.tiers = o.tiers && o.tiers.length ? o.tiers : tierIds().slice(state.parts.tiers.length > 1 ? 1 : 0);
    else delete o.tiers;
  };
  const tierChips = o => el('div', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'At' }), el('div', { class: 'chips' }, ...state.parts.tiers.map(t => chip(t.name, o.tiers.includes(t.id), () => {
    const on = !o.tiers.includes(t.id);
    if (!on && o.tiers.length === 1) return;
    o.tiers = tierIds().filter(x => (x === t.id ? on : o.tiers.includes(x)));
    edited();
  }, '', true))));

  // ---- the frame
  const button = (label, onclick, extra) => el('button', { type: 'button', class: extra || '', onclick }, label);
  const zbtn = (label, onclick) => el('button', { type: 'button', class: 'vl-tool-chip vl-tool-chip--ghost', onclick }, label);
  const sim = el('div', { class: 'wf-bar', id: 'wf-bar', ...tourAt('sim') });
  const library = el('div', { class: 'wf-side', id: 'wf-side', ...tourAt('library') });
  const world = el('div', { class: 'wf-world' });
  const edgesCv = el('canvas', { class: 'wf-edges', 'aria-hidden': 'true' });
  const zoomPct = el('span', { class: 'vl-num' });
  const undoBtn = el('button', { type: 'button', class: 'vl-tool-chip vl-tool-chip--ghost wf-zoom-ic', title: 'Undo (Ctrl+Z)', 'aria-label': 'Undo', onclick: () => travel(history.past, history.future) }, svgIcon('undo') || 'Undo');
  const redoBtn = el('button', { type: 'button', class: 'vl-tool-chip vl-tool-chip--ghost wf-zoom-ic', title: 'Redo (Ctrl+Shift+Z)', 'aria-label': 'Redo', onclick: () => travel(history.future, history.past) }, svgIcon('redo') || 'Redo');
  const toastEl = el('div', { class: 'wf-toast', role: 'status' });
  const legendItem = (cls, label) => el('span', { class: 'wf-legend-item' }, el('span', { class: `wf-legend-sw ${cls}`, 'aria-hidden': 'true' }), el('span', { text: label }));
  const legendEl = el('div', { class: 'wf-legend', role: 'note', 'aria-label': 'Canvas legend' },
    legendItem('wf-legend-sw--stage', 'Stage'),
    legendItem('wf-legend-sw--skill', 'Skill'),
    el('span', { class: 'wf-legend-item' }, dotEl('installed'), el('span', { text: 'Installed' })),
    el('span', { class: 'wf-legend-item' }, dotEl('missing'), el('span', { text: 'Missing' })),
    el('span', { class: 'wf-legend-item' }, dotEl('unscanned'), el('span', { text: 'Unscanned' })),
    legendItem('wf-legend-sw--cond', 'Lens offer'),
    legendItem('wf-legend-sw--loop', 'Back-edge'),
  );
  const canvas = el(
    'div',
    { class: 'wf-canvas', tabindex: '0', 'aria-label': 'The workflow canvas', ...tourAt('canvas') },
    edgesCv,
    world,
    el('div', { class: 'wf-zoom', ...tourAt('zoom') }, zbtn('−', () => zoomAt(1 / 1.15)), zoomPct, zbtn('+', () => zoomAt(1.15)), zbtn('Fit', () => fit()), zbtn('Arrange', () => arrange(true)), undoBtn, redoBtn),
    toastEl,
  );
  const table = el('div', { class: 'wf-table', id: 'wf-table', ...tourAt('table') });
  const panel = el('div', { class: 'wf-panel', id: 'wf-panel', ...tourAt('panel') });
  const paneInspect = el('div', { class: 'wf-body', id: 'wf-tabpanel-inspect', 'aria-labelledby': 'wf-panel-title' });
  panel.replaceChildren(
    el('div', { class: 'wf-panel-head' }, el('span', { class: 'vl-label', id: 'wf-panel-title', text: 'Inspect' })),
    paneInspect,
  );
  // The design system's splitter (pick 6): the columns are flex, the handle names the panel it sizes.
  const handle = (key, label, target, axis, def, min) => el('div', { class: `vl-split-handle${axis === 'y' ? ' vl-split-handle--y' : ''}`, role: 'separator', tabindex: '0', 'aria-orientation': axis === 'y' ? 'horizontal' : 'vertical', 'aria-label': label, 'aria-controls': target, 'data-vl-resize': key, 'data-vl-resize-default': String(def), 'data-vl-resize-min': String(min) });
  const sideBar = handle('side', 'Resize the library', 'wf-side', 'x', 240, 160);
  const panelBar = handle('panel', 'Resize the panel', 'wf-panel', 'x', 330, 240);
  const tableBar = handle('table', 'Resize the table', 'wf-table', 'y', 220, 60);
  const cols = el('div', { class: 'wf-cols' }, library, sideBar, el('div', { class: 'wf-centre' }, canvas, legendEl, tableBar, table), panelBar, panel);
  host.replaceChildren(sim, cols);

  // The timer that hides the toast, so a new one restarts it.
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), 2400);
  }

  // ---- library
  function renderLibrary() {
    const item = (type, val, icName, title, sub) => {
      const b = el('button', { type: 'button', class: 'wf-lib', draggable: 'true' }, el('span', { class: 'wf-ic' }, svgIcon(icName)), el('span', {}, el('b', { text: title }), el('small', { text: sub })));
      b.addEventListener('dragstart', e => {
        e.dataTransfer.setData('text/plain', JSON.stringify({ type, val }));
        e.dataTransfer.effectAllowed = 'copy';
      });
      b.addEventListener('click', () => {
        const r = canvas.getBoundingClientRect();
        addNode(type, val, toWorld(r.left + r.width / 2, r.top + r.height / 2));
      });
      return b;
    };
    const rows = state.parts.lenses.filter(r => r.agents.length);
    const inRoster = n => rows.some(r => r.agents.includes(n));
    const lenses = PACT.agents.filter(a => a.configurable).map(a => a.name);
    const heading = r => (r.label ? r.label.replace(/^the /, '').replace(/^./, c => c.toUpperCase()) : r.agents.join(', '));
    library.replaceChildren(
      el('div', { class: 'vl-label', text: 'Nodes library · drag onto the canvas' }),
      item('stage', '', 'stage', 'Stage', "a step of the work's own lifecycle"),
      item('cond', '', 'cond', 'Condition', 'when its lenses are offered'),
      item('skill', '', 'skill', 'Skill', 'a skill or command, offered or used'),
      el('div', { class: 'vl-label', text: 'Agents' }),
      ...rows.map(r => el('div', { class: 'wf-libpair' }, r.agents.length > 1 ? item('pair', r.agents.join('+'), 'pair', heading(r), 'all on one condition') : el('div', { class: 'vl-label', text: heading(r) }), ...r.agents.map(a => item('agent', a, 'agent', a, r.agents.length > 1 ? 'one lens' : r.asks)))),
      ...(lenses.some(n => !inRoster(n)) ? [el('div', { class: 'wf-libpair' }, el('div', { class: 'vl-label', text: 'No roster' }), ...lenses.filter(n => !inRoster(n)).map(n => item('agent', n, 'agent', n, 'a pact agent')))] : []),
      ...(PACT.yours.agents.length ? [el('div', { class: 'wf-libpair' }, el('div', { class: 'vl-label', text: 'Yours' }), ...PACT.yours.agents.map(a => item('agent', a.name, 'agent-yours', a.name, a.description || 'your agent')))] : []),
    );
  }

  function addNode(type, val, p) {
    const at = { x: Math.round(p.x - 80), y: Math.round(p.y - 20) };
    const g = G();
    let msg;
    if (type === 'stage') {
      const id = freshId('stage');
      g.stages.push({ id, name: 'New stage', text: 'What happens here.', model: 'build', skipAt: [] });
      g.layout[id] = at;
      ui.sel = { node: id };
      msg = 'Drag from a side of a stage to another stage, or from its bottom to a condition.';
    } else if (type === 'cond' || type === 'pair') {
      const id = freshId('offer');
      const agents = type === 'pair' ? String(val).split('+') : [];
      g.offers.push({ id, stage: '', when: 'every-build', words: '', agents, on: true });
      g.layout[id] = at;
      agents.forEach((a, k) => (g.layout[`${id}/${a}`] = { x: at.x + 200, y: at.y - 4 + k * 40 }));
      ui.sel = { node: id };
      msg = type === 'pair' ? 'A pair on one condition. Wire a stage to the condition.' : "Wire a stage's bottom port to it, then its right port to lenses.";
    } else if (type === 'skill') {
      const id = freshId('skill');
      skillList().push({ id, stage: '', skill: String(val || (skillChoices()[0] || 'my-skill')), mode: 'offered', when: 'every-build', words: '', on: true });
      g.layout[id] = at;
      ui.sel = { node: id };
      msg = "Wire a stage's bottom port to it; say in the panel whether it is offered or used, and when.";
    } else {
      const id = freshId('loose');
      ui.loose.push({ id, name: String(val), x: at.x, y: at.y });
      ui.sel = { node: id };
      msg = "Wire a condition's right port to it.";
    }
    edited();
    toast(msg);
  }

  // ---- the run bar
  function switchPlaybook(id) {
    const books = Array.isArray(state.parts.playbooks) ? state.parts.playbooks : [];
    const target = books.find(pb => pb.id === id) || defaultPlaybook();
    ++runToken;
    running = false;
    ui.pulses = [];
    ui.playbookId = target.id;
    ui.sel = null;
    ui.loose = [];
    autoArrange();
    all();
    settleLayout();
    history.now = snapshot();
    fit();
    opts.onBadgesChanged?.();
  }
  function renderSim() {
    const w = ui.work;
    const books = Array.isArray(state.parts.playbooks) && state.parts.playbooks.length ? state.parts.playbooks : [defaultPlaybook()];
    const curPb = activePlaybook();
    const pbSelect = el('select', { class: 'vl-select', 'aria-label': 'Active playbook', onchange: () => switchPlaybook(pbSelect.value) },
      ...books.map(pb => {
        const opt = el('option', { value: pb.id, text: pb.name });
        if (pb.id === curPb.id) opt.selected = true;
        return opt;
      }),
    );
    pbSelect.value = curPb.id;
    const pick = (label, on, fn, pressed = on) => {
      const b = chip(label, on, () => {
        fn();
        for (const box of world.children) {
          box.classList.remove('wf-fired');
          box.classList.remove('wf-fired-offer');
        }
        renderSim();
        refresh();
      }, on ? '' : 'vl-tool-chip--ghost', true);
      if (pressed !== on) b.setAttribute('aria-pressed', String(pressed));
      return b;
    };
    const guideSlot = el('span', { class: 'wf-orient-slot' });
    sim.replaceChildren(
      el('span', { class: 'vl-label', text: 'Playbook' }),
      pbSelect,
      el('span', { class: 'vl-label', text: 'Work' }),
      ...state.parts.tiers.map(t => pick(t.name.toLowerCase(), !w.route && workTier() === t.id, () => (w.tier = t.id), workTier() === t.id)),
      pick('on the sensitive route', w.route, () => (w.route = !w.route)),
      el('span', { class: 'wf-run' },
        guideSlot,
        chip('▶ Run it through', false, run, 'vl-tool-chip--ghost'),
      ),
    );
    opts.mountShowGuide?.(guideSlot);
  }

  // ---- nodes
  function renderNodes() {
    const own = nodes();
    const firstStage = (own.find(x => x.kind === 'stage') || {}).id;
    world.replaceChildren(...own.map(n => {
      const p = pos(n.id);
      const port = name => el('span', { class: `wf-port wf-port--${name}`, 'data-port': name });
      let box;
      if (n.kind === 'stage') {
        box = el('div', { class: 'wf-node wf-stage', ...(n.id === firstStage ? tourAt('stage') : {}) }, el('div', { class: 'wf-stage-head' }, el('div', { class: 'wf-stage-name', text: n.s.name }), el('span', { class: 'vl-label', text: 'Stage' })), el('p', { text: n.s.text }), port('in'), port('out'), port('top'), port('down'), dismiss(n, n.s.name));
      } else if (n.kind === 'cond') {
        const sw = el('button', { type: 'button', class: 'wf-sw', role: 'switch', 'aria-checked': String(n.o.on), 'aria-label': 'condition on or off' });
        sw.addEventListener('pointerdown', e => e.stopPropagation());
        sw.addEventListener('click', e => {
          e.stopPropagation?.();
          n.o.on = !n.o.on;
          edited(false);
          toast(n.o.on ? 'Condition on.' : 'Condition off: its lenses are never offered.');
        });
        const pair = rosterPairs(state.parts).find(p => p.agents.length === n.o.agents.length && p.agents.every(a => n.o.agents.includes(a)));
        box = el('div', { class: 'wf-node wf-cond' }, el('div', { class: 'wf-row1' }, el('span', { class: 'wf-q' }, el('b', { text: 'offered' }), wordsOf(n.o)), sw), el('div', { class: 'wf-pair', text: pair ? pair.label : n.o.agents.length > 1 ? `offered together (${n.o.agents.length})` : '' }), port('top'), port('out'), dismiss(n, 'this condition'));
      } else if (n.kind === 'skill') {
        const sw = el('button', { type: 'button', class: 'wf-sw', role: 'switch', 'aria-checked': String(n.k.on), 'aria-label': 'skill on or off' });
        sw.addEventListener('pointerdown', e => e.stopPropagation?.());
        sw.addEventListener('click', e => {
          e.stopPropagation?.();
          n.k.on = !n.k.on;
          edited(false);
        });
        // A command the check refuses is marked with a glyph and a name that says so, never by colour alone.
        const bad = badCommand(n.k);
        const skSt = skillStatus(n.k.skill, state, PACT);
        const place = stageById(n.k.stage) ? skillPlace(G(), n.k) : { i: 1, m: 1 };
        const head = place.m > 1 ? `${place.i} · skill · ${n.k.mode}` : `skill · ${n.k.mode}`;
        box = el(
          'div',
          { class: `wf-node wf-skill${skSt === 'missing' ? ' wf-skill--missing' : ''}${bad ? ' wf-bad' : ''}` },
          el('div', { class: 'wf-row1 wf-skill-head' }, el('div', { class: 'wf-skill-label' }, dotEl(skSt), el('div', { class: 'wf-skill-name' }, ...n.k.skill.split(':').flatMap((part, i, a) => (i < a.length - 1 ? [`${part}:`, el('wbr')] : [part])))), sw),
          ...(Object.hasOwn(n.k, 'command') ? [el('div', { class: 'wf-skill-cmd', text: `${bad ? '⚠ ' : ''}${n.k.command}` })] : []),
          el('div', { class: 'wf-q wf-skill-meta' }, el('b', { text: head }), wordsOf(n.k)),
          port('top'),
          dismiss(n, n.k.skill),
        );
      } else box = el('div', { class: `wf-node wf-agent${n.loose ? ' wf-agent--loose' : ''}` }, n.name, port('in'), dismiss(n, n.name));
      box.dataset.id = n.id;
      box.tabIndex = 0;
      // A group with a name, so the help on the focused card is announced with it.
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', cardName(n));
      if (n.kind === 'cond' || n.kind === 'skill') box.setAttribute('data-vl-help', cardHelp(n));
      box.style.left = `${p.x}px`;
      box.style.top = `${p.y}px`;
      box.addEventListener('keydown', e => {
        if ((e.key === 'Delete' || e.key === 'Backspace') && e.target === box) delSel();
        if (e.key === 'Enter') select({ node: n.id });
      });
      box.addEventListener('focus', () => reveal(n.id, box));
      return box;
    }));
    refresh();
  }
  const nodeEl = id => [...world.children].find(x => x.dataset.id === id);
  /** The small × on a stage, a condition, a skill or a lens: removes it at once; undo brings it back. */
  function dismiss(n, label) {
    const x = el('button', { type: 'button', class: 'wf-x', title: 'Remove (undo brings it back)', 'aria-label': `Remove ${label}` }, '×');
    x.addEventListener('pointerdown', e => e.stopPropagation());
    x.addEventListener('click', e => {
      e.stopPropagation();
      ui.sel = { node: n.id };
      delSel();
      toast('Removed. Undo brings it back.');
    });
    return x;
  }

  /** Classes that follow from state, then the links, the table and the zoom. */
  /**
   * A card that takes the focus off the view is brought into it by moving the view. The browser would scroll the canvas
   * itself to reveal it, and that scroll hides the card's help the moment it shows; the canvas stays at 0.
   */
  function reveal(id, box) {
    canvas.scrollLeft = 0;
    canvas.scrollTop = 0;
    if (box.matches && !box.matches(':focus-visible')) return;
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    const v = ui.view;
    const p = pos(id);
    const edge = 20;
    const shift = (from, size, room, at) => {
      const lo = from * v.k + at;
      const hi = lo + size * v.k;
      if (lo < edge) return at + edge - lo;
      if (hi > room - edge) return Math.max(at - (hi - (room - edge)), at + edge - lo);
      return at;
    };
    const x = shift(p.x, box.offsetWidth || 190, r.width, v.x);
    const y = shift(p.y, heightOf(id) || 60, r.height, v.y);
    if (x === v.x && y === v.y) return;
    v.x = x;
    v.y = y;
    refresh();
  }
  function refresh() {
    for (const n of nodes()) {
      const box = nodeEl(n.id);
      if (!box) continue;
      box.classList.toggle('wf-sel', !!ui.sel && ui.sel.node === n.id);
      if (n.kind === 'stage') box.classList.toggle('wf-skipped', skipped(n.s));
      if (n.kind === 'cond' || n.kind === 'skill') {
        const it = n.o || n.k;
        box.classList.toggle('wf-pass', passes(it));
        box.classList.toggle('wf-off', !it.on);
      }
      if (n.kind === 'agent') box.classList.toggle('wf-fires', !!(n.o && passes(n.o)));
    }
    renderTable();
    zoomPct.textContent = `${Math.round(ui.view.k * 100)}%`;
    world.style.transform = `translate(${ui.view.x}px, ${ui.view.y}px) scale(${ui.view.k})`;
  }

  // ---- the workflow table, live under the canvas
  function inlineCode(cls, text) {
    const parts = String(text || '').split('`');
    return el('span', { class: cls }, ...parts.map((part, idx) => (idx % 2 === 1 ? el('code', { text: part }) : part)));
  }
  function renderTable() {
    const p = state.parts;
    const g = G();
    const ti = p.tiers.findIndex(t => t.id === effTier());
    const order = stagesInOrder(g);
    const anySkills = (g.skills || []).some(k => k.on !== false && stageById(k.stage));
    const head = el('tr', {}, el('th', { text: 'Stage' }), ...p.tiers.map((t, i) => el('th', { class: !ui.work.route && i === ti ? 'wf-cur' : '', text: t.name })), el('th', { class: ui.work.route ? 'wf-cur' : '', text: 'Sensitive route' }), el('th', { text: 'Lenses offered, and when' }), ...(anySkills ? [el('th', { text: 'Skills, and when' })] : []), el('th', { text: 'Other ways out' }));
    const rows = order.map(st => {
      const offers = g.offers.filter(o => o.stage === st.id && o.on !== false);
      const outs = g.links.filter(l => l.from === st.id && l.when && l.on !== false).map(l => linkText(g, l, order));
      const tr = el(
        'tr',
        { class: ui.sel && ui.sel.node === st.id ? 'wf-sel' : '' },
        el('td', {}, el('b', { text: st.name }), el('br'), el('span', { class: 'wf-idle', text: st.text })),
        ...p.tiers.map((_, i) => el('td', { class: !ui.work.route && i === ti ? 'wf-cur' : '', text: stageCell(p, st, i) })),
        el('td', { class: ui.work.route ? 'wf-cur' : '', text: stageCell(p, st, null) }),
        el('td', {}, ...(offers.length ? offers.flatMap((o, k) => [...(k ? [el('br')] : []), inlineCode(passes(o) ? 'wf-fire' : 'wf-idle', offerText(p, o))]) : [el('span', { class: 'wf-idle', text: 'none' })])),
        ...(anySkills ? [el('td', {}, ...((g.skills || []).filter(k => k.stage === st.id && k.on !== false).flatMap((k, i) => [...(i ? [el('br')] : []), inlineCode(passes(k) ? 'wf-fire' : 'wf-idle', skillText(p, k))])))] : []),
        el('td', { class: 'wf-loop' }, ...outs.flatMap((t, k) => [...(k ? [el('br')] : []), t])),
      );
      tr.addEventListener('click', () => select({ node: st.id }));
      return tr;
    });
    const pb = activePlaybook();
    const pbLabel = pb.when ? `${pb.name} — ${pb.when}` : pb.name;
    const viewTabs = el('div', { class: 'wf-view-tabs', role: 'group', 'aria-label': 'Workflow view' },
      el('button', { type: 'button', class: 'wf-view-tab', 'aria-pressed': String(ui.tableView !== 'trace'), onclick: () => { ui.tableView = 'table'; renderTable(); } }, 'Table'),
      el('button', { type: 'button', class: 'wf-view-tab', 'aria-pressed': String(ui.tableView === 'trace'), onclick: () => { ui.tableView = 'trace'; renderTable(); } }, 'Step-by-step'),
    );
    if (ui.tableView === 'trace') {
      const trace = runPreview(state, pb.id, workTier(), ui.work.route, PACT);
      const stepItems = trace.steps.map((step, i) => {
        const actSkills = step.skills.filter(k => k.state === 'active');
        const condSkills = step.skills.filter(k => k.state === 'conditional');
        const actOffers = step.offers.filter(o => o.state === 'active');
        const condOffers = step.offers.filter(o => o.state === 'conditional');
        const inactiveCount = step.skills.filter(k => k.state === 'inactive').length + step.offers.filter(o => o.state === 'inactive').length;
        const items = [
          ...actSkills.map(k => el('li', {}, el('strong', { text: `${k.mode === 'used' ? 'Use' : 'Offer'} skill: ` }), dotEl(k.status), ' ', el('code', { text: k.skill }), ` (${k.whenText})`)),
          ...condSkills.map(k => el('li', {}, el('strong', { text: `Conditional (${k.mode}): ` }), dotEl(k.status), ' ', el('code', { text: k.skill }), ` when ${k.whenText}`)),
          ...actOffers.map(o => el('li', {}, el('strong', { text: 'Offer lenses: ' }), `${o.agents.join(', ')} (${o.whenText})`)),
          ...condOffers.map(o => el('li', {}, el('strong', { text: 'Conditional lenses: ' }), `${o.agents.join(', ')} when ${o.whenText}`)),
          ...step.links.map(l => el('li', {}, el('strong', { text: 'Otherwise: ' }), l)),
        ];
        const li = el('li', { class: step.skipped ? 'wf-trace-off' : '' },
          el('div', { class: 'wf-trace-head' },
            el('strong', { text: `${i + 1}. ${step.stage.name}` }),
            el('span', { class: 'wf-trace-tags', text: step.skipped ? 'Skipped' : step.modelText }),
          ),
          el('div', { class: 'wf-trace-note', text: step.stage.text }),
          ...(items.length ? [el('ul', { class: 'wf-trace-list' }, ...items)] : []),
          ...(inactiveCount ? [el('div', { class: 'vl-annot', text: `Omitted inactive for this tier/route: ${inactiveCount}` })] : []),
        );
        li.addEventListener('click', () => select({ node: step.stage.id }));
        return li;
      });
      table.replaceChildren(
        el('div', { class: 'wf-whead' }, el('h2', { text: `Workflow · ${pbLabel}` }), el('span', { class: 'vl-annot', text: `Effective tier: ${trace.effTierName}${trace.route ? ' (sensitive route)' : ''}. Source: ${trace.playbook.source}` }), viewTabs),
        el('ol', { class: 'wf-trace' }, ...stepItems),
      );
      return;
    }
    table.replaceChildren(
      el('div', { class: 'wf-whead' }, el('h2', { text: `Workflow · ${pbLabel}` }), el('span', { class: 'vl-annot', text: 'The part the canvas edits. Click a row to select its stage.' }), viewTabs),
      el('table', { class: 'wf-tbl' }, el('thead', {}, head), el('tbody', {}, ...rows)),
    );
  }

  // ---- links, drawn on the 2D canvas
  function portPos(id, port) {
    const n = pos(id);
    const box = nodeEl(id);
    const w = box ? box.offsetWidth : 160;
    const h = box ? box.offsetHeight : 40;
    if (port === 'in') return { x: n.x, y: n.y + h / 2, nx: -1, ny: 0 };
    if (port === 'out') return { x: n.x + w, y: n.y + h / 2, nx: 1, ny: 0 };
    if (port === 'down') return { x: n.x + w / 2, y: n.y + h, nx: 0, ny: 1 };
    return { x: n.x + w / 2, y: n.y, nx: 0, ny: -1 };
  }
  function curve(a, b) {
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const d = Math.max(40, Math.min(dist / 2.2, 70 + dist * 0.1));
    return { a, c1: { x: a.x + a.nx * d, y: a.y + a.ny * d }, c2: { x: b.x + b.nx * d, y: b.y + b.ny * d }, b };
  }
  function geom(e) {
    if (e.kind === 'loop') return curve(portPos(e.from, 'top'), portPos(e.to, 'top'));
    if (e.kind === 'next') return curve(portPos(e.from, 'out'), portPos(e.to, 'in'));
    if (e.kind === 'check' || e.kind === 'use') return curve(portPos(e.from, 'down'), portPos(e.to, 'top'));
    return curve(portPos(e.from, 'out'), portPos(e.to, 'in'));
  }
  const at = (q, t) => {
    const u = 1 - t;
    return {
      x: u * u * u * q.a.x + 3 * u * u * t * q.c1.x + 3 * u * t * t * q.c2.x + t * t * t * q.b.x,
      y: u * u * u * q.a.y + 3 * u * u * t * q.c1.y + 3 * u * t * t * q.c2.y + t * t * t * q.b.y,
    };
  };
  function pathOf(q) {
    const p = new Path2D();
    p.moveTo(q.a.x, q.a.y);
    p.bezierCurveTo(q.c1.x, q.c1.y, q.c2.x, q.c2.y, q.b.x, q.b.y);
    return p;
  }
  function draw(t) {
    const ctx = edgesCv.getContext && edgesCv.getContext('2d');
    if (!ctx) return;
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(r.width * dpr));
    const H = Math.max(1, Math.round(r.height * dpr));
    if (edgesCv.width !== W || edgesCv.height !== H) {
      edgesCv.width = W;
      edgesCv.height = H;
    }
    const css = getComputedStyle(document.documentElement);
    const color = n => css.getPropertyValue(n).trim();
    const v = ui.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.setTransform(dpr * v.k, 0, 0, dpr * v.k, dpr * v.x, dpr * v.y);
    // The réseau: a 13 px cross at the middle of each 120 px division, in ink 30.
    const reseau = new Path2D();
    const x0 = Math.floor(-v.x / v.k / 120) * 120;
    const y0 = Math.floor(-v.y / v.k / 120) * 120;
    for (let x = x0; x < (W / dpr - v.x) / v.k; x += 120) {
      for (let y = y0; y < (H / dpr - v.y) / v.k; y += 120) {
        reseau.moveTo(x + 54, y + 60.5);
        reseau.lineTo(x + 67, y + 60.5);
        reseau.moveTo(x + 60.5, y + 54);
        reseau.lineTo(x + 60.5, y + 67);
      }
    }
    ctx.strokeStyle = color('--vl-ink-30');
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.stroke(reseau);
    const dash = ((t / 1000) * 26.7) % 24;
    for (const e of links()) {
      const q = geom(e);
      let stroke = color('--vl-ink-55');
      let width = 1.5;
      let pattern = [];
      let offset = 0;
      if (e.kind === 'next') {
        stroke = color('--vl-structure');
        width = 2;
        if (e.link.on === false) pattern = [2, 5];
      } else if (e.kind === 'loop') {
        stroke = color('--vl-caution');
        pattern = e.link.on === false ? [2, 5] : [8, 5];
        offset = e.link.on === false ? 0 : -dash * 0.6;
      } else if (passes(e.o)) {
        stroke = color('--vl-normal');
        pattern = [6, 6];
        offset = -dash;
      } else if (!e.o.on) {
        stroke = color('--vl-ink-30');
        pattern = [2, 5];
      }
      if (ui.sel && ui.sel.edge === e.id) width += 2;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.setLineDash(pattern);
      ctx.lineDashOffset = offset;
      ctx.stroke(pathOf(q));
      // The arrow head, along the curve's last tangent.
      const ang = Math.atan2(q.b.y - q.c2.y, q.b.x - q.c2.x);
      ctx.setLineDash([]);
      ctx.fillStyle = stroke;
      ctx.beginPath();
      ctx.moveTo(q.b.x, q.b.y);
      ctx.lineTo(q.b.x - 9 * Math.cos(ang - 0.4), q.b.y - 9 * Math.sin(ang - 0.4));
      ctx.lineTo(q.b.x - 9 * Math.cos(ang + 0.4), q.b.y - 9 * Math.sin(ang + 0.4));
      ctx.closePath();
      ctx.fill();
      if (e.kind === 'loop') {
        const m = at(q, 0.5);
        ctx.font = `11px ${color('--vl-font-mono')}`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = color('--vl-paper');
        const label = `${e.link.on === false ? '(off) ' : ''}when ${e.link.when}`;
        ctx.strokeText(label, m.x, m.y - 6);
        ctx.fillStyle = color('--vl-caution');
        ctx.fillText(label, m.x, m.y - 6);
      }
    }
    if (ui.temp) {
      ctx.strokeStyle = color('--vl-caution');
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.stroke(pathOf(curve(ui.temp.a, { ...ui.temp.b, nx: 0, ny: 0 })));
    }
    ctx.setLineDash([]);
    for (const p of ui.pulses) {
      const e = links().find(x => x.id === p.edge);
      if (!e) continue;
      const m = at(geom(e), Math.min(1, (t - p.t0) / p.ms));
      ctx.fillStyle = color(p.tone === 'caution' ? '--vl-caution' : '--vl-normal');
      ctx.beginPath();
      ctx.arc(m.x, m.y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  function loop(t) {
    raf = 0;
    if (host.hidden || !host.isConnected) return;
    draw(t);
    raf = requestAnimationFrame(loop);
  }
  function hitEdge(cx, cy) {
    const ctx = edgesCv.getContext && edgesCv.getContext('2d');
    if (!ctx) return null;
    const p = toWorld(cx, cy);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.lineWidth = 12 / ui.view.k;
    const hit = links().find(e => ctx.isPointInStroke(pathOf(geom(e)), p.x, p.y));
    ctx.restore();
    return hit || null;
  }

  // ---- pointer: pan, drag nodes, draw links
  function toWorld(cx, cy) {
    const r = canvas.getBoundingClientRect();
    const v = ui.view;
    return { x: (cx - r.left - v.x) / v.k, y: (cy - r.top - v.y) / v.k };
  }
  function select(sel) {
    ui.sel = sel;
    refresh();
    renderPanel();
  }
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const port = e.target.closest('.wf-port');
    const box = e.target.closest('.wf-node');
    if (port && box && (box.classList.contains('wf-stage') || port.dataset.port === 'out')) {
      drag = { mode: 'link', from: box.dataset.id, fp: port.dataset.port };
      e.preventDefault();
      return;
    }
    e.preventDefault();
    if (box) {
      const id = box.dataset.id;
      const p = toWorld(e.clientX, e.clientY);
      const n = pos(id);
      drag = { mode: 'node', id, box, dx: p.x - n.x, dy: p.y - n.y, moved: false };
      select({ node: id });
      return;
    }
    const hit = hitEdge(e.clientX, e.clientY);
    if (hit) return select({ edge: hit.id });
    drag = { mode: 'pan', sx: e.clientX - ui.view.x, sy: e.clientY - ui.view.y };
    canvas.classList.add('wf-panning');
    if (ui.sel) select(null);
  });
  window.addEventListener('pointermove', e => {
    if (!drag) return;
    if (drag.mode === 'pan') {
      ui.view.x = e.clientX - drag.sx;
      ui.view.y = e.clientY - drag.sy;
      refresh();
    } else if (drag.mode === 'node') {
      const p = toWorld(e.clientX, e.clientY);
      const n = pos(drag.id);
      n.x = Math.round((p.x - drag.dx) / 6) * 6;
      n.y = Math.round((p.y - drag.dy) / 6) * 6;
      drag.box.style.left = `${n.x}px`;
      drag.box.style.top = `${n.y}px`;
      drag.box.classList.add('wf-dragging');
      drag.moved = true;
    } else if (drag.mode === 'link') {
      ui.temp = { a: portPos(drag.from, drag.fp), b: toWorld(e.clientX, e.clientY) };
    }
  });
  window.addEventListener('pointerup', e => {
    if (!drag) return;
    const d = drag;
    drag = null;
    canvas.classList.remove('wf-panning');
    ui.temp = null;
    if (d.mode === 'node') {
      d.box.classList.remove('wf-dragging');
      if (d.moved) {
        record();
        changed();
      }
    }
    if (d.mode === 'link') {
      const over = document.elementFromPoint(e.clientX, e.clientY);
      const box = over && /** @type {HTMLElement | null} */ (over.closest('.wf-node'));
      if (box) connect(d.from, box.dataset.id);
    }
  });
  function connect(fromId, toId) {
    const a = nodeById(fromId);
    const b = nodeById(toId);
    if (!a || !b || a.id === b.id) return;
    const g = G();
    if (a.kind === 'stage' && b.kind === 'stage') {
      if (g.links.some(l => l.from === a.id && l.to === b.id)) return;
      const when = hasDefault(a.s) ? 'your words' : '';
      g.links.push({ from: a.id, to: b.id, when, on: true });
      ui.sel = { edge: `link-${g.links.length - 1}` };
      edited();
      return toast(when ? `${a.s.name} already has its default way on, so this link needs a condition. Say when in the panel.` : `The default way on from ${a.s.name}.`);
    }
    if (a.kind === 'stage' && b.kind === 'skill') {
      wireSkill(g, b.k, a.id);
      ui.sel = { node: b.id };
      edited();
      return toast('Wired. The skill is offered or used at this stage.');
    }
    if (a.kind === 'stage' && b.kind === 'cond') {
      b.o.stage = a.id;
      ui.sel = { node: b.id };
      edited();
      return toast('Wired. The condition is offered at this stage.');
    }
    if (a.kind === 'cond' && b.kind === 'agent') {
      if (a.o.agents.includes(b.name)) return toast('That lens is on this condition already.');
      const was = pos(b.id);
      if (b.loose) ui.loose = ui.loose.filter(l => l !== b.loose);
      else {
        b.o.agents = b.o.agents.filter(x => x !== b.name);
        delete g.layout[b.id];
      }
      a.o.agents.push(b.name);
      g.layout[`${a.id}/${b.name}`] = { x: was.x, y: was.y };
      ui.sel = { node: `${a.id}/${b.name}` };
      edited();
      return toast('Wired. Lenses on one condition are offered together.');
    }
    toast('A stage links to a stage, a condition or a skill; a condition offers lenses.');
  }
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY);
  }, { passive: false });
  function zoomAt(f, cx, cy) {
    const r = canvas.getBoundingClientRect();
    const x = cx ?? r.left + r.width / 2;
    const y = cy ?? r.top + r.height / 2;
    const v = ui.view;
    const k = Math.min(1.8, Math.max(0.3, v.k * f));
    const wx = (x - r.left - v.x) / v.k;
    const wy = (y - r.top - v.y) / v.k;
    v.k = k;
    v.x = x - r.left - wx * k;
    v.y = y - r.top - wy * k;
    refresh();
  }
  function fit() {
    const all = nodes();
    if (!all.length) return;
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    const xs = all.map(n => pos(n.id).x);
    const ys = all.map(n => pos(n.id).y);
    const x0 = Math.min(...xs) - 28;
    const y0 = Math.min(...ys) - 135;
    const x1 = Math.max(...xs) + 230;
    const y1 = Math.max(...ys) + 80;
    // Never smaller than 0.8, where the cards stay readable. A graph too wide for that starts at its top-left, the first stage, and is panned for the rest.
    const k = Math.min(1.2, Math.max(FIT_FLOOR, Math.min(r.width / (x1 - x0), r.height / (y1 - y0))));
    const room = (r.width - (x1 - x0) * k) / 2;
    ui.view = { k, x: -x0 * k + Math.max(0, room), y: -y0 * k };
    refresh();
  }
  // A card's drawn height, or 0 while it is not drawn (a page not shown yet, or a card not made): then the fixed step stands in.
  const heightOf = id => {
    const box = nodeEl(id);
    return (box && box.offsetHeight) || 0;
  };
  const GAP = 30;
  const HALF_COLUMN = 130;   // half the narrowest column step: a card within this of a column's x is in that column
  const FIT_FLOOR = 0.8;
  /** What a card takes up in its column: a condition's lenses stand beside it, so it takes the taller of the two. */
  const blockOf = (n, h) => (n.kind === 'cond' ? Math.max(h, Math.max(1, n.o.agents.length) * 40) : h);
  const cards = () => nodes().filter(n => n.kind !== 'agent');
  // Each card's height as last laid out, so an edit that changes one can move what stands below it.
  const heights = new Map();
  const rememberHeights = () => {
    heights.clear();
    for (const n of cards()) if (heightOf(n.id)) heights.set(n.id, heightOf(n.id));
  };
  /**
   * After an edit redrew the cards: a card whose drawn height changed moves the cards below it in its
   * column, and a condition's lenses with them, by the difference. Nothing in another column moves, and no x changes.
   * It runs inside the edit, before the edit is recorded, so the move is part of the same undo step.
   */
  function restack() {
    const all = cards();
    const moves = new Map();
    for (const n of all) {
      const was = heights.get(n.id);
      const now = heightOf(n.id);
      if (!was || !now) continue;
      const delta = blockOf(n, now) - blockOf(n, was);
      if (!delta) continue;
      const at = pos(n.id);
      for (const m of all) {
        if (m.id !== n.id && Math.abs(pos(m.id).x - at.x) < HALF_COLUMN && pos(m.id).y > at.y) {
          moves.set(m.id, (moves.get(m.id) || 0) + delta);
          if (m.kind === 'cond') for (const a of m.o.agents) moves.set(`${m.id}/${a}`, (moves.get(`${m.id}/${a}`) || 0) + delta);
        }
      }
    }
    for (const [id, dy] of moves) {
      pos(id).y += dy;
      const box = nodeEl(id);
      if (box) box.style.top = `${pos(id).y}px`;
    }
    rememberHeights();
  }
  /**
   * The one stacking pass, for Arrange and for the first open. `fresh` lays the stages left to right in the order the
   * work takes them, each with its conditions (their lenses to the right) and skills under it. A column is read top to
   * bottom; no card starts above the end of the one before it plus a gap, by each card's drawn height (a fixed
   * step while it is not drawn). `fresh` makes the columns from the stage order and ignores saved positions
   * (Arrange). Otherwise saved positions are kept, and a card moves down only where it would sit on the one above.
   * A condition's lenses go with it. Returns the moves, [id, x, y], and the ids placed; nothing is moved yet.
   */
  function stack(fresh) {
    const g = G();
    const byId = new Map(nodes().map(n => [n.id, n]));
    const columns = [];
    if (fresh) {
      let x = 40;
      for (const st of stagesInOrder(g)) {
        const offers = g.offers.filter(o => o.stage === st.id);
        columns.push({ x, ids: [st.id, ...offers.map(o => o.id), ...(g.skills || []).filter(k => k.stage === st.id).map(k => k.id)] });
        x += offers.length ? 420 : 260;
      }
    } else {
      // A card dragged a little to one side (x snaps in steps) is still in its column: within half a column of the column's first card.
      for (const n of cards().sort((a, b) => pos(a.id).x - pos(b.id).x)) {
        const last = columns[columns.length - 1];
        if (last && pos(n.id).x - last.x < HALF_COLUMN) last.ids.push(n.id);
        else columns.push({ x: pos(n.id).x, ids: [n.id] });
      }
      for (const col of columns) col.ids.sort((a, b) => pos(a).y - pos(b).y);
    }
    const moves = [];
    const placed = new Set();
    const put = (id, x, y) => {
      moves.push([id, x, y]);
      placed.add(id);
    };
    for (const col of columns) {
      let bottom = -Infinity;
      col.ids.forEach((id, i) => {
        const n = byId.get(id);
        // Arrange starts a column's stage at 60 and its first card under it at 200; saved positions start where they were saved.
        const wanted = fresh ? (i === 0 ? 60 : i === 1 ? 200 : -Infinity) : pos(id).y;
        const y = Math.max(wanted, bottom + GAP);
        const was = pos(id).y;
        put(id, fresh ? col.x : pos(id).x, y);
        if (n.kind === 'cond') {
          n.o.agents.forEach((a, k) => {
            const lens = `${id}/${a}`;
            if (fresh) put(lens, col.x + 200, y + k * 40 - (n.o.agents.length > 1 ? 4 : -8));
            else put(lens, pos(lens).x, y + pos(lens).y - was);
          });
        }
        const h = heightOf(id);
        bottom = y + (h ? blockOf(n, h) : blockOf(n, 0) || 60);
      });
    }
    return { moves, placed };
  }
  function arrange(animate) {
    const g = G();
    const { moves, placed } = stack(true);
    let fx = 40;
    for (const n of nodes()) if (!placed.has(n.id)) {
      moves.push([n.id, fx, -140]);
      placed.add(n.id);
      fx += 200;
    }
    const finish = () => {
      for (const [id, nx, ny] of moves) Object.assign(pos(id), { x: nx, y: ny });
      for (const k of Object.keys(g.layout)) if (!placed.has(k)) delete g.layout[k];
    };
    if (!animate) return finish();
    const from = moves.map(([id]) => [pos(id).x, pos(id).y]);
    const t0 = performance.now();
    const step = t => {
      const f = Math.min(1, (t - t0) / 450);
      const ease = 1 - Math.pow(1 - f, 3);
      moves.forEach(([id, nx, ny], i) => {
        const n = pos(id);
        n.x = Math.round(from[i][0] + (nx - from[i][0]) * ease);
        n.y = Math.round(from[i][1] + (ny - from[i][1]) * ease);
        const box = nodeEl(id);
        if (box) {
          box.style.left = `${n.x}px`;
          box.style.top = `${n.y}px`;
        }
      });
      if (f < 1) requestAnimationFrame(step);
      else {
        finish();
        fit();
        record();
        changed();
      }
    };
    requestAnimationFrame(step);
  }
  canvas.addEventListener('dragover', e => {
    e.preventDefault();
    canvas.classList.add('wf-dropping');
  });
  canvas.addEventListener('dragleave', () => canvas.classList.remove('wf-dropping'));
  canvas.addEventListener('drop', e => {
    e.preventDefault();
    canvas.classList.remove('wf-dropping');
    let d;
    try {
      d = JSON.parse(e.dataTransfer.getData('text/plain'));
    } catch {
      return;
    }
    if (d && d.type) addNode(d.type, d.val, toWorld(e.clientX, e.clientY));
  });
  canvas.addEventListener('keydown', e => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && ui.sel && ui.sel.edge) delSel();
  });
  function delSel() {
    const s = ui.sel;
    if (!s) return;
    const g = G();
    if (s.edge) {
      const e = links().find(x => x.id === s.edge);
      if (e && e.link) g.links.splice(g.links.indexOf(e.link), 1);
      if (e && (e.kind === 'check' || e.kind === 'use')) e.o.stage = '';
      if (e && e.kind === 'fire') {
        e.o.agents = e.o.agents.filter(a => a !== e.name);
        delete g.layout[e.to];
      }
    }
    if (s.node) {
      const n = nodeById(s.node);
      if (n && n.kind === 'stage') {
        g.stages = g.stages.filter(x => x !== n.s);
        g.links = g.links.filter(l => l.from !== n.id && l.to !== n.id);
        for (const o of g.offers) if (o.stage === n.id) o.stage = '';
        for (const k of g.skills || []) if (k.stage === n.id) k.stage = '';
      }
      if (n && n.kind === 'cond') {
        g.offers = g.offers.filter(o => o !== n.o);
        for (const a of n.o.agents) delete g.layout[`${n.id}/${a}`];
      }
      if (n && n.kind === 'skill') g.skills = g.skills.filter(k => k !== n.k);
      if (n && n.kind === 'agent') {
        if (n.loose) ui.loose = ui.loose.filter(l => l !== n.loose);
        else n.o.agents = n.o.agents.filter(a => a !== n.name);
      }
      if (n) delete g.layout[n.id];
    }
    ui.sel = null;
    edited();
  }

  // ---- run it through: a pulse travels the stages and out to what is offered
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function pulse(edge, ms, tone = 'normal') {
    const p = { edge, t0: performance.now(), ms, tone };
    ui.pulses.push(p);
    await wait(ms);
    ui.pulses = ui.pulses.filter(x => x !== p);
  }
  /** One run at a time. Whoever bumps runToken takes `running` over with it, so a run whose token is stale returns and leaves it alone. */
  async function run() {
    if (running) return;
    running = true;
    const tok = ++runToken;
    for (const box of world.children) {
      box.classList.remove('wf-fired');
      box.classList.remove('wf-fired-offer');
    }
    const g = G();
    const seen = new Set();
    let cur = stagesInOrder(g)[0];
    while (cur && !seen.has(cur.id)) {
      if (tok !== runToken) return;
      seen.add(cur.id);
      const box = nodeEl(cur.id);
      if (box) box.classList.add('wf-active');
      const st = cur;
      if (!skipped(st)) {
        await Promise.all(g.offers.filter(o => o.stage === st.id).map(async o => {
          await pulse(`check-${o.id}`, 380);
          if (tok !== runToken || !passes(o)) return;
          await Promise.all(o.agents.map(async a => {
            await pulse(`fire-${o.id}/${a}`, 320);
            if (tok !== runToken) return;
            const ab = nodeEl(`${o.id}/${a}`);
            if (ab) {
              ab.classList.remove('wf-fired');
              void ab.offsetWidth;
              ab.classList.add('wf-fired');
            }
          }));
        }));
        if (tok !== runToken) { if (box) box.classList.remove('wf-active'); return; }
        for (const k of (g.skills || []).filter(k => k.stage === st.id)) {
          const kind = skillRunKind(state, st.id, k, workTier(), ui.work.route, activePlaybook().id);
          await pulse(`use-${k.id}`, 240, kind === 'offered' ? 'caution' : 'normal');
          if (tok !== runToken) { if (box) box.classList.remove('wf-active'); return; }
          const kb = nodeEl(k.id);
          if (kb && kind) {
            kb.classList.remove('wf-fired');
            kb.classList.remove('wf-fired-offer');
            void kb.offsetWidth;
            kb.classList.add(kind === 'offered' ? 'wf-fired-offer' : 'wf-fired');
          }
        }
      } else await wait(250);
      if (box) box.classList.remove('wf-active');
      if (tok !== runToken) return;
      const i = g.links.findIndex(l => l.from === st.id && !l.when && l.on !== false);
      if (i < 0) break;
      await pulse(`link-${i}`, 420);
      if (tok !== runToken) return;
      cur = stageById(g.links[i].to);
    }
    if (tok === runToken) running = false;
  }

  // ---- the panel
  const field = (label, control) => el('label', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: label }), control);
  /** @param {Record<string, string>} [extra] attributes beside the value; class adds to the field's own */
  const input = (value, set, extra = {}) => {
    const { class: cls, ...rest } = extra;
    const i = el('input', { type: 'text', class: cls ? `vl-input ${cls}` : 'vl-input', ...rest });
    i.value = value;
    i.addEventListener('input', () => {
      set(i.value);
      edited(false);
    });
    // Leaving the field: the library takes up a label or a lens name. Settings itself is not redrawn, so focus moves on.
    i.addEventListener('change', () => renderLibrary());
    return i;
  };
  /**
   * "In your words": a text box of three rows that grows to its text. The value is still one line, so a
   * newline typed or pasted becomes a space, in the box and in what is saved.
   */
  /** @param {Record<string, string>} [extra] attributes beside the value; class adds to the box's own */
  const wordsBox = (value, set, extra = {}) => {
    const { class: cls, ...rest } = extra;
    const t = el('textarea', { rows: '3', class: cls ? `vl-textarea ${cls}` : 'vl-textarea', 'aria-label': 'In your words', ...rest });
    t.value = value;
    // The box is border-box: its height is the text's height plus the border, or a scrollbar stays.
    const grow = () => {
      t.style.height = 'auto';
      if (t.scrollHeight) t.style.height = `${t.scrollHeight + (t.offsetHeight - t.clientHeight)}px`;
    };
    // Sized once the field is in the inspector and drawn; until then there is nothing to measure.
    const growWhenDrawn = tries => {
      if (t.isConnected && t.scrollHeight) grow();
      else if (tries < 20) requestAnimationFrame(() => growWhenDrawn(tries + 1));
    };
    t.addEventListener('input', () => {
      if (/[\r\n]/.test(t.value)) t.value = t.value.replace(/\r\n|[\r\n]/g, ' ');
      set(t.value);
      grow();
      edited(false);
    });
    t.addEventListener('change', () => renderLibrary());
    requestAnimationFrame(() => growWhenDrawn(0));
    return t;
  };
  /** A skill's optional command: empty drops it; one the check would refuse is marked invalid as it is typed. */
  const commandField = k => {
    const id = `command-rule-${k.id}`;
    const rule = el('p', { class: 'vl-callout vl-callout--failure', id, role: 'status', text: '' });
    const paint = b => {
      const bad = badCommand(k);
      b.setAttribute('aria-invalid', String(bad));
      rule.hidden = !bad;
      rule.textContent = bad ? 'Lowercase letters, digits and hyphens, starting with a letter; up to 40 characters.' : '';
    };
    const b = input(k.command || '', v => {
      if (v.trim()) k.command = v.trim();
      else delete k.command;
      paint(b);
    }, { placeholder: 'optional, e.g. shape', 'aria-label': 'Command', 'aria-describedby': id, spellcheck: 'false' });
    paint(b);
    // The help sits on the caption alone: on the whole field, the note shown while the box has the focus would cover the rule under it.
    const f = field('Command', b);
    withTip(f.children[0], 'A command of the skill to name beside it, such as shape.');
    return [f, rule];
  };
  const pickList = (options, value, set, label) => {
    const s = el('select', { class: 'vl-select', 'aria-label': label }, ...options.map(([v, t]) => el('option', { value: v, text: t })));
    s.value = value;
    s.addEventListener('change', () => {
      set(s.value);
      edited();
    });
    return s;
  };
  const toggle = (on, set, label, text) => {
    const b = el('button', { type: 'button', class: 'wf-sw', role: 'switch', 'aria-checked': String(on), 'aria-label': label });
    b.addEventListener('click', () => {
      set(!on);
      edited();
    });
    return el('label', { class: 'wf-field wf-field--row' }, b, el('span', { text: text || (on ? 'On' : 'Off') }));
  };
  /** `node` with a tooltip. */
  const withTip = (node, tip) => {
    node.setAttribute('data-vl-help', tip);
    return node;
  };
  /** A model and its effort as two dropdowns, as the agents take them; `none` adds "none" for a tier with no plan. */
  function modelEffort(label, value, set, none) {
    // A harness's own effort, in the cell's brackets, stays as it is whatever is picked here (PACT-376).
    const { model: m0, effort: e0, apps } = cellChoice(value) ?? { model: 'none', effort: 'high', apps: [] };
    const names = [...state.models, ...(m0 !== 'none' && !state.models.includes(m0) ? [m0] : [])];
    const model = el('select', { class: 'vl-select', 'aria-label': `${label} model` }, ...(none ? [el('option', { value: 'none', text: 'none' })] : []), ...names.map(m => el('option', { value: m, text: m })));
    const effort = el('select', { class: 'vl-select', 'aria-label': `${label} effort` }, ...EFFORTS.map(e => el('option', { value: e, text: e })));
    model.value = m0;
    effort.value = e0;
    effort.disabled = m0 === 'none';
    const take = () => {
      set(model.value === 'none' ? 'none' : choiceText({ model: model.value, effort: effort.value, apps }));
      edited();
    };
    model.addEventListener('change', take);
    effort.addEventListener('change', take);
    return el('div', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: label }), el('div', { class: 'field-row model-row' }, el('label', { text: 'Model' }), model, el('label', { text: 'Effort' }), effort),
      apps.length ? el('p', { class: 'vl-annot', text: `Harnesses with their own effort here: ${apps.map(([id, e]) => `${id} ${e}`).join(', ')}. The effort above is for any other harness.` }) : null);
  }

  function inspect() {
    const s = ui.sel;
    const g = G();
    if (s && s.edge) {
      const e = links().find(x => x.id === s.edge);
      if (!e) return [];
      if (e.link) {
        const l = e.link;
        const a = stageById(l.from);
        const b = stageById(l.to);
        return [
          el('div', { class: 'wf-inspect-head' }, el('h2', { text: `${a ? a.name : '?'} → ${b ? b.name : '?'}` }), ...(l.when ? [toggle(l.on !== false, v => (l.on = v), 'link on or off')] : [])),
          el('p', { class: 'vl-annot', text: l.when ? `A way out with a condition: ${linkText(g, l)}.` : 'The default way on: where the work goes when no condition holds. Each stage has at most one.' }),
          field('When (empty for the default way on); it finishes "when …"', input(l.when, v => (l.when = v.trim()), { placeholder: 'e.g. a claim fails' })),
          ...(l.when ? [el('p', { class: 'vl-annot', text: 'A condition on a link is judgment: the run never takes it.' })] : []),
          chip('Delete link', false, delSel, 'vl-tool-chip--ghost'),
        ];
      }
      return [el('h2', { text: 'Link' }), chip('Delete link', false, delSel, 'vl-tool-chip--ghost')];
    }
    const n = s && s.node && nodeById(s.node);
    if (!n) return [el('h2', { text: 'Nothing selected' }), el('p', { class: 'vl-annot', text: 'Drag nodes from the library, drag between ports to wire them, and click anything to edit it here. Drag the grid to pan; scroll to zoom. Delete removes what is selected.' })];
    if (n.kind === 'stage') {
      const st = n.s;
      return [
        el('h2', { text: 'Stage' }),
        field('Name', input(st.name, v => (st.name = v))),
        field('What happens here', input(st.text, v => (st.text = v))),
        field('Model and effort', pickList(Object.entries(WF_STAGE_MODELS), st.model, v => (st.model = v), 'model')),
        ...(st.model === 'owner' ? [] : [
          el('p', { class: 'vl-annot', text: [...state.parts.tiers.map((t, i) => `${t.name}: ${stageCell(state.parts, st, i)}`), `Sensitive route: ${stageCell(state.parts, st, null)}`].join(' · ') }),
          toggle(ui.perTier, v => (ui.perTier = v), 'set per tier', 'Set per tier'),
          ...(ui.perTier ? [
            ...state.parts.tiers.map(t => modelEffort(t.name, t[st.model], v => (t[st.model] = v), st.model === 'plan')),
            modelEffort('Sensitive route', state.parts.sensitive[st.model], v => (state.parts.sensitive[st.model] = v), false),
            el('p', { class: 'vl-annot', text: `Every stage on the ${st.model === 'plan' ? 'Plan' : 'Build'} column changes with these.` }),
          ] : []),
        ]),
        el('div', { class: 'vl-field', title: 'At these tiers the work passes this stage by.' }, el('span', { class: 'vl-field-label', text: 'Skipped at' }), el('div', { class: 'chips' }, ...state.parts.tiers.map(({ id: k, name }) => chip(name, st.skipAt.includes(k), () => {
          st.skipAt = st.skipAt.includes(k) ? st.skipAt.filter(x => x !== k) : tierIds().filter(x => x === k || st.skipAt.includes(x));
          edited();
        }, '', true)))),
        chip('Delete stage', false, delSel, 'vl-tool-chip--ghost'),
      ];
    }
    if (n.kind === 'cond') {
      const o = n.o;
      const st = stageById(o.stage);
      return [
        el('div', { class: 'wf-inspect-head' }, el('h2', { text: 'Condition' }), toggle(o.on, v => (o.on = v), 'condition on or off')),
        el('p', { class: 'vl-annot', text: `At ${st ? st.name : 'no stage yet: wire a stage\'s bottom port here'}. Offers ${o.agents.length ? o.agents.join(' and ') : 'nothing yet'}${o.agents.length > 1 ? ', together' : ''}.` }),
        withTip(field('When they are offered', pickList(Object.entries(WF_WHEN_LABELS), o.when, v => setWhen(o, v), 'when')), 'The work these lenses are offered for. On the sensitive route: only once you take the route.'),
        ...(o.when === 'tiers' ? [tierChips(o)] : []),
        ...(o.when === 'words' ? [field('In your words', wordsBox(o.words, v => (o.words = v), { placeholder: 'e.g. the change touches billing' })), el('p', { class: 'vl-annot', text: 'Your own words are judgment: the run never lights them.' })] : []),
        el('div', { class: 'wf-inspect-status' }, el('p', { class: 'vl-annot', text: `For this work: ${passes(o) ? 'offered' : 'idle'}.` })),
        chip('Delete condition', false, delSel, 'vl-tool-chip--ghost'),
      ];
    }
    if (n.kind === 'skill') {
      const k = n.k;
      const st = stageById(k.stage);
      const skSt = skillStatus(k.skill, state, PACT);
      const stCls = skSt === 'installed' ? 'vl-state vl-state--normal' : skSt === 'missing' ? 'vl-state vl-state--caution' : 'vl-state';
      const stTxt = skSt === 'installed' ? 'Installed' : skSt === 'missing' ? 'Missing' : 'Unscanned';
      const pb = activePlaybook();
      const packs = pb.skillPacks && pb.skillPacks.length ? pb.skillPacks.join(', ') : '';
      const stHint = skSt === 'missing'
        ? `Install locally${packs ? ` (or via ${packs})` : ''} and rebuild with /pact:scriptorium, or switch it off above.`
        : skSt === 'unscanned'
          ? 'Run /pact:scriptorium (builder/build.mjs --builder <file>) to scan local skills.'
          : 'Present in the scanned setup.';
      const rk = st ? skillRunKind(state, st.id, k, workTier(), ui.work.route, pb.id) : null;
      return [
        el('div', { class: 'wf-inspect-head' }, el('h2', { text: 'Skill' }), toggle(k.on, v => (k.on = v), 'skill on or off')),
        el('p', { class: 'vl-annot', text: `At ${st ? st.name : "no stage yet: wire a stage's bottom port here"}.` }),
        ...skillPicker(k),
        ...commandField(k),
        withTip(field('Offered or used', pickList([['offered', 'Offered: Claude offers it'], ['used', 'Used: Claude runs it']], k.mode, v => (k.mode = v), 'mode')), 'Offered: Claude names the skill and why, and takes its own pick, which you can change. Used: Claude runs it at this stage.'),
        field('When', pickList(Object.entries(WF_WHEN_LABELS), k.when, v => setWhen(k, v), 'when')),
        ...(k.when === 'tiers' ? [tierChips(k)] : []),
        ...(k.when === 'words' ? [field('In your words', wordsBox(k.words, v => (k.words = v), { placeholder: 'e.g. the change touches billing' }))] : []),
        ...(st ? skillOrder(k, st) : []),
        el('div', { class: 'wf-inspect-status' },
          el('div', { class: 'row-line' }, el('span', { class: 'vl-field-label', text: 'Local status' }), el('span', { class: stCls, text: stTxt })),
          el('p', { class: 'vl-annot', text: stHint }),
          el('p', { class: 'vl-annot', text: `For this work: ${rk === 'used' ? 'used' : rk === 'offered' ? (k.when === 'words' || k.when === 'sensitive-declined' ? 'offered (conditional)' : 'offered') : 'idle'}.` }),
        ),
        chip('Delete skill', false, delSel, 'vl-tool-chip--ghost'),
      ];
    }
    return [
      el('h2', { text: 'Lens' }),
      ...(n.loose ? [field('Name', input(n.name, v => (n.loose.name = v.trim())))] : []),
      el('p', { class: 'vl-annot', text: n.loose ? 'Not on a condition yet: drag a condition\'s right port to it.' : `${n.name}, offered ${whenText(n.o).toLowerCase()}. Its model and effort stay in its own file or the Agents step.` }),
      chip('Remove from the canvas', false, delSel, 'vl-tool-chip--ghost'),
    ];
  }
  function tiersTab() {
    const p = state.parts;
    const redo = () => {
      edited();
      renderSettings();
    };
    const move = (i, d) => {
      const j = i + d;
      if (j < 0 || j >= p.tiers.length) return;
      [p.tiers[i], p.tiers[j]] = [p.tiers[j], p.tiers[i]];
      redo();
    };
    // A tier removed leaves every stage, offer and skill that named it; one left with no tier, and the route, take the heaviest tier left.
    const remove = i => {
      p.tiers.splice(i, 1);
      reconcileTiers(p);
      redo();
    };
    const add = () => {
      let n = p.tiers.length + 1;
      while (p.tiers.some(t => t.id === `tier-${n}`)) n++;
      const last = p.tiers[p.tiers.length - 1];
      // A new cell takes its stage's role, at the last tier's effort.
      const cell = (role, was) => (was === 'none' ? was : choiceText({ ...cellChoice(was), model: role }));
      p.tiers.push({ id: `tier-${n}`, name: `Tier ${n}`, fits: 'Describe the work it fits', plan: cell(MODEL_NAMES[0], last.plan), build: cell(MODEL_NAMES[1], last.build) });
      redo();
    };
    return [
      el('p', { class: 'vl-annot', text: `How much checking, lightest first: 1 to ${TIERS_MAX} tiers. A stage skipped at a tier is passed by there.` }),
      ...p.tiers.map((t, i) => el('div', { class: 'wf-group lens-row' },
        el('div', { class: 'row-line' }, el('span', { class: 'vl-num', text: String(i + 1).padStart(2, '0') }), input(t.name, v => (t.name = v), { 'aria-label': `Tier ${i + 1} name` }),
          el('button', { type: 'button', class: 'row-x', title: 'Make it lighter', 'aria-label': `Move ${t.name} up`, onclick: () => move(i, -1) }, '↑'),
          el('button', { type: 'button', class: 'row-x', title: 'Make it heavier', 'aria-label': `Move ${t.name} down`, onclick: () => move(i, 1) }, '↓'),
          ...(p.tiers.length > 1 ? [el('button', { type: 'button', class: 'row-x', title: 'Remove this tier', 'aria-label': `Remove the tier ${t.name}`, onclick: () => remove(i) }, '×')] : [])),
        field('Fits', input(t.fits, v => (t.fits = v))),
        modelEffort('Plan', t.plan, v => (t.plan = v), true),
        modelEffort('Build', t.build, v => (t.build = v), false))),
      ...(p.tiers.length < TIERS_MAX ? [el('div', { class: 'chips' }, chip('Add a tier', false, add, 'vl-tool-chip--ghost'))] : []),
    ];
  }
  function sensitiveTab() {
    const s = state.parts.sensitive;
    const add = el('input', { type: 'text', class: 'vl-input', placeholder: 'e.g. payments, then Enter', 'aria-label': 'Add to the list' });
    add.addEventListener('keydown', e => {
      if (e.key === 'Enter' && add.value.trim()) {
        s.items.push(add.value.trim());
        edited();
        renderSettings();
      }
    });
    return [
      el('p', { class: 'vl-annot', text: 'What Claude looks for, and the sensitive route it recommends with a one-line why. I take the route or not.' }),
      el('div', { class: 'chips' }, ...s.items.map((x, i) => el('span', { class: 'wf-chip' }, x, button('×', () => {
        s.items.splice(i, 1);
        edited();
        renderSettings();
      })))),
      field('Add', add),
      field("The route's tier", pickList(state.parts.tiers.map(t => [t.id, t.name]), s.tier, v => (s.tier = v), 'route tier')),
      modelEffort('Planned on', s.plan, v => (s.plan = v), false),
      modelEffort('Built on', s.build, v => (s.build = v), false),
    ];
  }
  function compiledTab() {
    const books = shownPlaybooks(state);
    const out = compileParts(state.parts);
    return [
      el('p', { class: 'vl-annot', text: 'The text each part becomes in your rules file, and the playbooks in ~/.pact/workflows/. The sensitive-work list goes into each playbook that has the sensitive route.' }),
      ...PACT.parts.marks.filter(m => m !== 'sensitive').flatMap(m => [el('div', { class: 'file-head' }, el('span', { class: 'section-title', text: m }), el('span', { class: 'vl-annot', text: out[m] === PACT.parts.text[m] ? 'the default' : 'edited: saved as a replace edit' })), el('pre', { class: 'vl-tool-code', text: out[m] })]),
      ...books.flatMap(b => [el('div', { class: 'file-head' }, el('span', { class: 'section-title', text: `workflows/${b.id}.md` }), el('span', { class: 'vl-annot', text: b.note })), el('pre', { class: 'vl-tool-code', text: b.text })]),
      el('h2', { text: 'What compiles to nothing' }),
      el('p', { class: 'vl-annot', text: 'Where nodes sit, and lenses not yet on a condition.' }),
    ];
  }
  function missingCount() {
    const g = G();
    const seen = new Set();
    for (const k of g.skills || []) {
      if (k.on === false) continue;
      if (skillStatus(k.skill, state, PACT) === 'missing') seen.add(k.skill);
    }
    return seen.size;
  }

  /** The panel beside the canvas: Inspect selection and validation notes. */
  function renderPanel() {
    const found = partsProblems(state.parts);
    paneInspect.replaceChildren(
      ...inspect(),
      ...(found.length ? [el('ul', { class: 'callouts' }, ...found.map(f => el('li', { class: 'vl-callout vl-callout--caution', text: `${f.level === 'error' ? 'Fix' : 'Check'} · ${f.part} · ${f.text}` })))] : []),
    );
    renderSettings();
  }

  // ---- the other three parts and the results, as accordions in the Settings dialog
  const openSections = new Set();
  let settingsBox = null;
  function renderSettings(box = settingsBox) {
    if (!box) return;
    settingsBox = box;
    const section = (key, title, nodes) => {
      const d = el('details', { class: 'vl-disclosure vl-disclosure--quiet' }, el('summary', { text: title }), el('div', { class: 'vl-disclosure-body' }, ...nodes));
      d.open = openSections.has(key);
      d.addEventListener('toggle', () => (d.open ? openSections.add(key) : openSections.delete(key)));
      return d;
    };
    box.replaceChildren(section('tiers', 'Tiers', tiersTab()), section('sensitive', 'Sensitive work', sensitiveTab()), section('results', 'Results', compiledTab()));
  }

  // ---- undo and redo: each edit is one step; a run of typing in one field is one step.
  const history = { past: [], future: [], now: null, at: 0, typing: false };
  const snapshot = () => JSON.stringify({ parts: state.parts, loose: ui.loose });
  function record(typing = false) {
    const next = snapshot();
    if (history.now === null || next === history.now) {
      history.now = next;
      return;
    }
    const t = Date.now();
    if (!(typing && history.typing && t - history.at < 1000)) history.past.push(history.now);
    if (history.past.length > 100) history.past.shift();
    history.future = [];
    history.now = next;
    history.at = t;
    history.typing = typing;
    renderHistory();
  }
  function travel(from, to) {
    if (!from.length) return;
    to.push(history.now);
    history.now = from.pop();
    const s = JSON.parse(history.now);
    state.parts = s.parts;
    ui.loose = s.loose;
    if (!Array.isArray(state.parts.playbooks) || !state.parts.playbooks.some(pb => pb.id === ui.playbookId)) ui.playbookId = defaultPlaybook().id;
    ui.sel = null;
    history.typing = false;
    all();
    changed();
    renderHistory();
    opts.onBadgesChanged?.();
    opts.onSkillsSync?.();
  }
  function renderHistory() {
    undoBtn.disabled = !history.past.length;
    redoBtn.disabled = !history.future.length;
  }
  document.addEventListener('keydown', e => {
    if (host.hidden || !(e.ctrlKey || e.metaKey) || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '')) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) travel(history.past, history.future);
    else if (k === 'y' || (k === 'z' && e.shiftKey)) travel(history.future, history.past);
    else return;
    e.preventDefault();
  });

  /** After an edit: redraw what shows it, and tell the page. `full` false keeps the inspect panel and Settings intact while syncing dialogs. */
  function edited(full = true) {
    syncPlaybooks(state.parts);
    renderSim();
    renderNodes();
    restack();
    if (full) {
      renderLibrary();
      renderPanel();
    }
    record(!full);
    changed();
    opts.onBadgesChanged?.();
    opts.onSkillsSync?.();
  }
  function all() {
    renderSim();
    renderLibrary();
    renderNodes();
    rememberHeights();
    renderPanel();
  }

  // A graph with no saved layout is arranged before any card is drawn, so by the fixed step. Either way, once cards are drawn the
  // one stacking pass runs: from scratch for a graph with no layout, keeping the saved positions for one that has them.
  let settled = true;
  let fromScratch = false;
  const autoArrange = () => {
    settled = false;
    fromScratch = !Object.keys(G().layout).length;
    if (fromScratch) arrange(false);
    else placeNew();
  };
  /**
   * A card the saved layout doesn't hold yet (added to the builder file after the layout was saved) goes into its
   * stage's column right after the card before it in the stage's order, so the stacking pass slots it in there.
   */
  function placeNew() {
    const g = G();
    for (const st of stagesInOrder(g)) {
      const order = [st.id, ...g.offers.filter(o => o.stage === st.id).map(o => o.id), ...(g.skills || []).filter(k => k.stage === st.id).map(k => k.id)];
      order.forEach((id, i) => {
        if (i === 0 || g.layout[id]) return;
        const prev = order.slice(0, i).reverse().find(p => g.layout[p]);
        if (!prev) return;
        g.layout[id] = { x: g.layout[prev].x, y: g.layout[prev].y + 1 };
        const o = g.offers.find(x => x.id === id);
        if (o) o.agents.forEach(a => { if (!g.layout[`${id}/${a}`]) g.layout[`${id}/${a}`] = { x: g.layout[id].x + 200, y: g.layout[id].y }; });
      });
    }
  }
  const drawn = () => nodes().some(n => (nodeEl(n.id) || {}).offsetHeight);
  function settleLayout() {
    if (settled || !drawn()) return;
    settled = true;
    if (fromScratch) arrange(false);
    else for (const [id, x, y] of stack(false).moves) Object.assign(pos(id), { x, y });
    renderNodes();
    rememberHeights();
    history.now = snapshot();
  }
  autoArrange();
  all();
  record();
  renderHistory();
  return {
    show() {
      all();
      requestAnimationFrame(() => {
        settleLayout();
        rememberHeights();
        if (!ui.fitted) {
          ui.fitted = true;
          fit();
        }
        if (!raf) raf = requestAnimationFrame(loop);
      });
    },
    settings(box) {
      renderSettings(box);
    },
    /** The parts changed outside the canvas (the Agents dialog): `full` redraws the library and the panel too. */
    partsEdited(full = true) {
      edited(full);
    },
    /** A person's own harness was removed: its id leaves every undo and redo step too, so none brings it back into a cell, and the panel is drawn again. */
    harnessRemoved(id) {
      const without = step => {
        const s = JSON.parse(step);
        syncPlaybooks(s.parts);
        dropFromCells(s.parts, id);
        return JSON.stringify(s);
      };
      history.past = history.past.map(without);
      history.future = history.future.map(without);
      history.now = without(history.now);
      edited();
    },
    collapse() {
      openSections.clear();
    },
    reset() {
      ++runToken;
      running = false;
      ui.pulses = [];
      ui.playbookId = defaultPlaybook().id;
      ui.tableView = 'table';
      ui.sel = null;
      ui.loose = [];
      autoArrange();
      all();
      settleLayout();
      history.now = snapshot();
      renderHistory();
      opts.onBadgesChanged?.();
      opts.onSkillsSync?.();
    },
    refreshBadges() {
      renderNodes();
      renderPanel();
      opts.onBadgesChanged?.();
      opts.onSkillsSync?.();
    },
    missingCount,
    activePlaybookId: () => activePlaybook().id,
    workTierId: () => workTier(),
    workRoute: () => ui.work.route,
    focusNode(pbId, nodeId) {
      if (activePlaybook().id !== pbId) switchPlaybook(pbId);
      select({ node: nodeId });
      const box = nodeEl(nodeId);
      if (box) {
        reveal(nodeId, box);
        if (typeof box.focus === 'function') box.focus();
      }
    },
  };
}

function boot() {
  const state = startState();
  const $ = id => document.getElementById(id);
  const root = document.documentElement;
  let status = { text: '', level: '' };
  let editor = null; // the workflow canvas: the page itself
  let orientDismissed = false;
  let advancedOpen = false;
  let skillsChipBtn = null;
  let dismissOrientBtn = null;
  let showGuideBtn = null;
  let guideSlotRef = null;

  function setStatus(text, level) {
    status = { text, level: level || '' };
    renderOutput();
  }

  function mountShowGuide(slot = guideSlotRef) {
    guideSlotRef = slot;
    if (!slot) return;
    if (!orientDismissed) {
      showGuideBtn = null;
      slot.replaceChildren();
      return;
    }
    showGuideBtn = el('button', {
      type: 'button',
      id: 'wf-show-guide',
      class: 'vl-tool-chip vl-tool-chip--ghost',
      onclick: () => {
        orientDismissed = false;
        renderOrient();
        mountShowGuide();
        if (dismissOrientBtn && typeof dismissOrientBtn.focus === 'function') dismissOrientBtn.focus();
      },
    }, 'Show guide');
    slot.replaceChildren(showGuideBtn);
  }

  function renderOrient() {
    const orientEl = $('orient');
    orientEl.hidden = orientDismissed;
    const step = (n, title, desc) => el('li', { class: 'wf-orient-step' },
      el('span', { class: 'vl-num', text: n }),
      el('strong', { text: title }),
      el('span', { class: 'vl-annot', text: desc }),
    );
    dismissOrientBtn = el('button', {
      type: 'button',
      class: 'vl-tool-chip vl-tool-chip--ghost',
      'aria-label': 'Dismiss orientation guide',
      onclick: () => {
        orientDismissed = true;
        renderOrient();
        mountShowGuide();
        if (showGuideBtn && typeof showGuideBtn.focus === 'function') showGuideBtn.focus();
      },
    }, 'Dismiss');
    orientEl.replaceChildren(
      el('div', { class: 'wf-orient-bar' },
        el('ol', { class: 'wf-orient-steps' },
          step('01', 'Pick a workflow', 'Switch playbooks below or ask chat'),
          step('02', 'Check Skills & trace', 'Review Skills or toggle Step-by-step'),
          step('03', 'Export & dry-run', 'Save files, then dry-run install'),
        ),
        dismissOrientBtn,
      ),
      el('p', { class: 'wf-orient-note' },
        'To add or change a workflow, ask in chat, or put your own version in ',
        el('code', { text: '~/.pact/blocks/' }),
        '. For the other steps, run ',
        el('code', { text: '/pact:help' }),
        '.',
      ),
    );
  }

  let lastSkillsLbl = 'Skills';
  function skillsBtnLabel() {
    if (!inventoryKnown(PACT) || !editor) return 'Skills';
    const n = editor.missingCount();
    return n > 0 ? `Skills (${n} missing)` : 'Skills';
  }
  function updateActionBadges() {
    const next = skillsBtnLabel();
    if (skillsChipBtn && next !== lastSkillsLbl) {
      lastSkillsLbl = next;
      skillsChipBtn.replaceChildren(next);
    }
  }

  function dialogOpen(id) {
    const d = /** @type {HTMLDialogElement | null} */ ($(id));
    if (!d) return false;
    if (d.open) return true;
    const attr = typeof d.getAttribute === 'function' ? d.getAttribute('open') : null;
    return attr !== null && attr !== undefined;
  }
  function closeDialog(id) {
    const d = /** @type {HTMLDialogElement | null} */ ($(id));
    if (!d) return;
    if (typeof d.close === 'function') d.close();
    else if (typeof d.removeAttribute === 'function') d.removeAttribute('open');
  }
  function renderSkillsDialog() {
    if (!editor) return;
    const books = Array.isArray(state.parts.playbooks) && state.parts.playbooks.length
      ? state.parts.playbooks
      : [{ id: 'software-delivery', name: 'Software Delivery', kind: 'coding', when: '', skillPacks: [], default: true, graph: state.parts.workflowGraph }];
    const curId = editor.activePlaybookId();
    const cur = books.find(b => b.id === curId) || books[0];
    const others = books.filter(b => b.id !== cur.id);
    const known = inventoryKnown(PACT);
    let anyMissing = false;
    const buildRows = pb => {
      const g = pb.default ? state.parts.workflowGraph : pb.graph;
      const stNames = new Map((g.stages || []).map(s => [s.id, s.name]));
      const byName = new Map();
      for (const k of g.skills || []) {
        if (!byName.has(k.skill)) byName.set(k.skill, { first: k, stages: [], modes: new Set(), anyOn: false });
        const entry = byName.get(k.skill);
        entry.stages.push(stNames.get(k.stage) || k.stage);
        entry.modes.add(k.mode);
        if (k.on !== false) entry.anyOn = true;
      }
      const rows = [...byName.entries()].map(([name, entry]) => {
        const st = skillStatus(name, state, PACT);
        if (st === 'missing') anyMissing = true;
        const stCls = st === 'installed' ? 'vl-state vl-state--normal' : st === 'missing' ? 'vl-state vl-state--caution' : 'vl-state';
        const stTxt = st === 'installed' ? 'Installed' : st === 'missing' ? 'Missing' : 'Unscanned';
        const selBtn = el('button', {
          type: 'button',
          class: 'vl-tool-chip vl-tool-chip--ghost',
          onclick: () => {
            const d = $('skills');
            if (d && d.dataset) d.dataset.noReturnFocus = '1';
            closeDialog('skills');
            editor.focusNode(pb.id, entry.first.id);
          },
        }, 'Select');
        return el('div', { class: 'wf-skill-row' },
          el('div', { class: 'wf-skill-row-head' }, el('code', { text: name }), el('span', { class: stCls, text: stTxt })),
          el('div', { class: 'wf-skill-row-foot' },
            el('span', { class: 'vl-annot', text: `Stages: ${[...new Set(entry.stages)].join(', ')} · Mode: ${[...entry.modes].join('/')}${entry.anyOn ? '' : ' (switched off)'}` }),
            selBtn,
          ),
        );
      });
      return [
        ...(pb.skillPacks && pb.skillPacks.length ? [el('p', { class: 'vl-annot', text: `Optional skill packs: ${pb.skillPacks.join(', ')}` })] : []),
        ...(rows.length ? rows : [el('p', { class: 'vl-annot', text: 'No skills on this playbook.' })]),
      ];
    };
    const otherNodes = others.map(pb => el('details', { class: 'vl-disclosure vl-disclosure--quiet' },
      el('summary', { text: pb.name }),
      el('div', { class: 'vl-disclosure-body' }, ...buildRows(pb)),
    ));
    $('skills').replaceChildren(el(
      'div',
      { class: 'vl-tool-sheet' },
      el('div', { class: 'vl-tool-bar classic-head' }, el('div', { class: 'vl-tool-head-text' }, el('h2', { class: 'vl-tool-title', text: 'Skills' }), el('p', { class: 'vl-tool-blurb', text: 'Install status and stage bindings for skills and /pact:* commands across playbooks.' })), closeX('skills')),
      el('section', { class: 'vl-tool-bar vl-tool-bar--stack' },
        ...(!known ? [el('p', { class: 'vl-annot', text: 'Local skill inventory is unscanned in this build: run /pact:scriptorium (builder/build.mjs --builder <file>) to scan installed skills. Built-in /pact:* commands reflect Commands under Settings.' })] : []),
        el('div', { class: 'wf-group' },
          el('h3', { class: 'section-title', text: `${cur.name} (active)` }),
          ...buildRows(cur),
        ),
        ...(otherNodes.length ? [el('div', { class: 'accs' }, ...otherNodes)] : []),
        ...(anyMissing || known ? [el('p', { class: 'vl-annot', text: 'To resolve a Missing skill: install it locally or via an optional skill pack and rebuild with /pact:scriptorium, or switch the skill off in Inspect.' })] : []),
      ),
    ));
  }
  function openSkills() {
    if (!editor) return;
    renderSkillsDialog();
    showDialog('skills');
  }

  function renderActions() {
    // The scheme toggle is static markup in the header; it moves into the row with the others.
    const scheme = $('scheme-toggle');
    const exporter = chip('Export', true, () => {
      renderOutput();
      showDialog('export');
    });
    const tourStart = el('button', { type: 'button', class: 'vl-tool-chip vl-tool-chip--ghost', 'data-vl-tour-start': '' }, 'Take the tour');
    lastSkillsLbl = skillsBtnLabel();
    skillsChipBtn = chip(lastSkillsLbl, false, () => openSkills(), 'vl-tool-chip--ghost');
    const everyday = el('div', { class: 'nav-group nav-group--everyday', role: 'group', 'aria-label': 'Everyday' },
      skillsChipBtn,
      chip('Commands', false, () => openSettings('commands'), 'vl-tool-chip--ghost'),
      chip('Presets', false, () => openPresets(), 'vl-tool-chip--ghost'),
    );
    const advGroup = el('div', { class: 'nav-group nav-group--adv', id: 'actions-adv', role: 'group', 'aria-label': 'Advanced' },
      chip('Settings', false, () => openSettings(), 'vl-tool-chip--ghost'),
      chip('Agents', false, () => openAgents(), 'vl-tool-chip--ghost'),
      chip('Harnesses', false, () => openHarnesses(), 'vl-tool-chip--ghost'),
      chip('The pact', false, () => openPactText(), 'vl-tool-chip--ghost'),
    );
    advGroup.hidden = !advancedOpen;
    const advToggle = el('button', {
      type: 'button',
      class: `vl-tool-chip${advancedOpen ? '' : ' vl-tool-chip--ghost'}`,
      'aria-expanded': String(advancedOpen),
      'aria-controls': 'actions-adv',
      onclick: () => {
        advancedOpen = !advancedOpen;
        advGroup.hidden = !advancedOpen;
        advToggle.setAttribute('aria-expanded', String(advancedOpen));
        advToggle.className = `vl-tool-chip${advancedOpen ? '' : ' vl-tool-chip--ghost'}`;
      },
    }, 'Advanced');
    $('actions').replaceChildren(everyday, advToggle, advGroup, tourStart, el('span', { id: 'reset', class: 'chips' }), el('span', { class: 'actions-sep', 'aria-hidden': 'true' }), scheme, exporter);
    renderReset();
  }

  let resetBefore = null; // everything as it was before the last reset, for undo; it clears on the next change
  let resetAt = null; // the state right after that reset, to tell the next change

  /** Put the whole page back on screen after its state changed underneath it. */
  function renderAll() {
    renderAgents();
    if (editor) editor.reset();
    renderSettings();
    drawHarnessDialog();
    renderOutput();
  }

  const openSections = new Set();

  /** The settings dialog: both usage limits, the weekly one and the 5-hour session one (#142). */
  /**
   * The settings dialog: the usage limits as sliders, the 5-hour session one
   * on top of the weekly one (#142), then tiers, sensitive work, the lens
   * roster and the results, as accordions from the canvas (#262).
   */
  function renderSettings() {
    const s = PACT.setting;
    const ss = PACT.session;
    const cw = PACT.compact;
    /** A slider and a number for one limit; `off` gives it an Off state, whose value is `offValue` (null for the session limit's unset, 0 for the compact window); `unit` and `step` suit tokens (#482). */
    const limit = (label, value, min, max, def, set, off, unit = '%', step = 1, offValue = null) => {
      const range = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': `${label}, ${unit === '%' ? 'percent' : 'tokens'}` });
      const num = el('input', { type: 'number', class: 'vl-input', min: String(min), max: String(max), step: String(step), 'aria-label': `${label}, ${unit === '%' ? 'percent' : 'tokens'}` });
      const show = v => {
        range.value = String(v === offValue ? def : v);
        num.value = v === offValue ? '' : String(v);
        range.disabled = num.disabled = v === offValue;
      };
      const take = v => {
        set(v);
        renderOutput();
      };
      range.addEventListener('input', () => {
        num.value = range.value;
        take(Number(range.value));
      });
      num.addEventListener('input', () => {
        if (num.value !== '' && Number.isInteger(Number(num.value))) range.value = num.value;
        take(num.value === '' ? NaN : Number(num.value));
      });
      show(value);
      const unset = off ? chip(value === offValue ? 'Off' : 'On', value !== offValue, () => {
        off(value === offValue ? def : offValue);
        renderSettings();
        renderOutput();
      }, value === offValue ? 'vl-tool-chip--ghost' : '', true) : null;
      return el('div', { class: 'value-row' }, el('label', { class: 'limit-label', text: label }), range, num, el('span', { class: 'vl-num', text: unit }), unset);
    };
    const box = el('div', { class: 'settings-parts' });
    if (editor) editor.settings(box);
    const section = (key, title, node) => {
      const d = el('details', { class: 'vl-disclosure vl-disclosure--quiet' }, el('summary', { text: title }), el('div', { class: 'vl-disclosure-body' }, node));
      d.open = openSections.has(key);
      d.addEventListener('toggle', () => (d.open ? openSections.add(key) : openSections.delete(key)));
      return d;
    };
    $('settings').replaceChildren(el(
      'div',
      { class: 'vl-tool-sheet' },
      el('div', { class: 'vl-tool-bar classic-head' }, el('div', { class: 'vl-tool-head-text' }, el('h2', { class: 'vl-tool-title', text: 'Settings' }), el('p', { class: 'vl-tool-blurb', text: 'Your usage limits, your pact commands and tools, your moves and models, and the parts the canvas builds: tiers, sensitive work, and what they compile to. The agents, the lens and agent roster and the qualities are under Agents.' })), closeX('settings')),
      el(
        'section',
        { class: 'vl-tool-bar vl-tool-bar--stack' },
        el('h3', { class: 'section-title', text: 'Usage limits' }),
        limit('5-hour session limit', state.session, ss.min, ss.max, 80, v => (state.session = v), v => (state.session = v)),
        el('p', { class: 'vl-annot', text: `Off by default: no session line. On, Claude also gives the session figure before anything expensive; above this line, going on is a checkpoint. A session that can't see the figure says so and carries on under the weekly rule, or with no weekly pause while the weekly limit is off. Allowed ${ss.min} to ${ss.max}.` }),
        limit('Weekly limit', state.usage, s.min, s.max, s.def, v => (state.usage = v), v => (state.usage = v), '%', 1, s.off),
        el('p', { class: 'vl-annot', text: `Before anything expensive, Claude gives the weekly figure; above this line, going on is a checkpoint. Default ${s.def}%, allowed ${s.min} to ${s.max}. Off: no weekly line at all, and no weekly figure.` }),
        limit('Auto-compact window', state.compact, cw.min, cw.max, cw.def, v => (state.compact = v), v => (state.compact = v), 'tokens', cw.step, cw.off),
        el('p', { class: 'vl-annot', text: `Claude Code compacts a session near this many tokens, a little below it. From 80000 tokens under the window, a hook asks the session each turn to keep a hand-off file, and after compaction the file comes back into context. On by default at ${cw.def}, allowed ${cw.min} to ${cw.max} in steps of ${cw.step}; Off removes the hooks.` }),
      ),
      el(
        'section',
        { class: 'vl-tool-bar vl-tool-bar--stack' },
        el('h3', { class: 'section-title', text: 'Agent identity' }),
        identityRow(),
        el('p', { class: 'vl-annot', text: `Off by default. On, the next install installs gh-app-auth with gh, pinned by version and digest, and sets each harness up to act on GitHub as its own app. For Claude Code and Codex, it sets GIT_CONFIG_GLOBAL, GH_APP_AUTH_CONFIG and the gh keys in the harness's environment, so git to github.com and gh app-auth exec run as the app; for Antigravity, the rules give the per-command forms, and its guard denies bare gh and git. The install checks each app's setup and refuses where it differs. Turning it off removes only what the install wrote; gh-app-auth, its configs and its keyring items stay for you to remove. Your own terminal is unaffected. Installing is your decision, in chat.` }),
      ),
      el(
        'section',
        { class: 'vl-tool-bar vl-tool-bar--stack' },
        el('h3', { class: 'section-title', text: 'Password manager' }),
        managerRow(),
        el('p', { class: 'vl-annot', text: 'The manager signet\'s setup uses when you don\'t name one: Proton Pass by default. Each provider keeps the manager it was set up with until you forget it, and linear-app\'s references take that manager\'s scheme. Only your own configuration sets it (docs/signet.md).' }),
      ),
      el('section', { class: 'vl-tool-bar vl-tool-bar--stack' }, el('div', { class: 'accs' }, section('commands', 'Pact commands', commandsSection()), section('tools', 'Pact tools', toolsSection()), section('moves', 'Moves', movesTab()), section('models', 'Models', modelsTab()), box)),
    ));
  }
  /**
   * The pact commands (#203, S10), an accordion like the parts (#279): one
   * checkbox per opt-in command, and /scriptorium shown on and locked. Until one is ticked or unticked, a save
   * leaves the folder's own commands list as it is.
   */
  function commandsSection() {
    const set = state.commands;
    const shown = effectiveCommands(state);
    const row = (c, on, locked) => {
      const box = el('input', { type: 'checkbox', 'aria-label': `/pact:${c.name}` });
      box.checked = on;
      box.disabled = locked;
      if (!locked)
        box.addEventListener('change', () => {
          const now = effectiveCommands(state).filter(n => n !== c.name);
          state.commands = box.checked ? [...now, c.name] : now;
          renderSettings();
          renderOutput();
          if (editor) editor.refreshBadges();
          updateActionBadges();
        });
      return el('label', { class: 'command-row vl-check' }, box, el('code', { text: `/pact:${c.name}` }), el('span', { class: 'vl-annot', text: c.what }));
    };
    const leave = chip('Leave as is', set === null, () => {
      state.commands = null;
      renderSettings();
      renderOutput();
      if (editor) editor.refreshBadges();
      updateActionBadges();
    }, set === null ? '' : 'vl-tool-chip--ghost', true);
    return el(
      'div',
      { class: 'acc-stack' },
      ...OPT_COMMANDS.map(c => row(c, shown.includes(c.name), false)),
      row(ALWAYS_COMMAND, true, true),
      el('div', { class: 'chips' }, leave),
      el('p', { class: 'vl-annot', text: set === null ? 'Left as is: a save keeps the commands and commandsOff lists already in your config.json. Tick or untick one to set the list here instead.' : 'Set here: a save writes commands and commandsOff, and the next install adds or deletes those commands. Leave as is keeps your config.json\'s own lists instead.' }),
    );
  }
  /**
   * The pact tools (#280), built as the commands section is: one checkbox per
   * tool, each off unless ticked. Until one is ticked or unticked, a save
   * leaves the folder's own tools list as it is.
   */
  /** The agent-identity switch (#603): one checkbox, off by default; on, a save writes agent-identity true. */
  function identityRow() {
    const box = el('input', { type: 'checkbox', 'aria-label': 'Sessions act as their own GitHub App' });
    box.checked = state.identity === true;
    box.addEventListener('change', () => {
      state.identity = box.checked;
      renderSettings();
      renderOutput();
    });
    return el('label', { class: 'command-row vl-check' }, box, el('code', { text: PACT.identitySwitch.name }), el('span', { class: 'vl-annot', text: 'Sessions act as their own GitHub App' }));
  }
  /** The password manager: a two-way choice, Proton Pass by default; another, a save writes password-manager. */
  function managerRow() {
    const pick = el('select', { 'aria-label': 'Password manager' });
    for (const c of PACT.managerChoice.choices) {
      const o = el('option', { value: c, text: PACT.managerChoice.labels[c] });
      o.selected = state.manager === c;
      pick.append(o);
    }
    pick.addEventListener('change', () => {
      state.manager = pick.value;
      renderSettings();
      renderOutput();
    });
    return el('label', { class: 'command-row' }, el('code', { text: PACT.managerChoice.name }), pick);
  }
  /** The newest drawing of the decision model's box and menu. */
  let modelControls;
  function toolsSection() {
    const set = state.tools;
    const row = c => {
      const box = el('input', { type: 'checkbox', 'aria-label': c.name });
      box.checked = Array.isArray(set) && set.includes(c.name);
      box.addEventListener('change', () => {
        const now = Array.isArray(state.tools) ? state.tools.filter(n => n !== c.name) : [];
        state.tools = box.checked ? [...now, c.name] : now;
        renderSettings();
        renderOutput();
      });
      return el('label', { class: 'command-row vl-check' }, box, el('code', { text: c.name }), el('span', { class: 'vl-annot', text: c.what }));
    };
    // The clef row: one box for a decision model, and the menu it enables. A choice lists clef.
    const modelRow = c => {
      const model = state.decisionModel;
      const box = el('input', { type: 'checkbox', 'aria-label': c.label });
      box.checked = model !== null;
      const menu = el('select', { class: 'vl-select', 'aria-label': 'Decision model' }, ...DECISION_MODELS.map(m => el('option', { value: m.name, text: m.label })));
      menu.value = model ?? DECISION_MODELS[0].name;
      menu.disabled = model === null;
      modelControls = { box, menu };
      // The redraw replaces both controls, so the focus goes to the new copy of the one that was changed.
      const choose = (next, changed) => {
        const now = Array.isArray(state.tools) ? state.tools.filter(n => n !== c.name) : [];
        state.decisionModel = next;
        state.tools = next !== null ? [...now, c.name] : now;
        renderSettings();
        renderOutput();
        modelControls[changed].focus({ preventScroll: true });
      };
      box.addEventListener('change', () => choose(box.checked ? DECISION_MODELS[0].name : null, 'box'));
      menu.addEventListener('change', () => choose(menu.value, 'menu'));
      return el(
        'div',
        { class: 'acc-stack' },
        el('label', { class: 'command-row vl-check' }, box, el('span', { text: c.label }), el('span', { class: 'vl-annot', text: c.what })),
        el('div', { class: 'command-row model-row' }, el('span'), el('span'), menu),
      );
    };
    const leave = chip('Leave as is', set === null, () => {
      state.tools = null;
      state.decisionModel = null;
      renderSettings();
      renderOutput();
    }, set === null ? '' : 'vl-tool-chip--ghost', true);
    return el(
      'div',
      { class: 'acc-stack' },
      ...OPT_TOOLS.map(c => (c.label ? modelRow(c) : row(c))),
      el('div', { class: 'chips' }, leave),
      el('p', { class: 'vl-annot', text: set === null ? 'Left as is: a save keeps the tools list and the decision model already in your config.json. Change one here to set both here instead.' : 'Set here: a save writes this list, and writes a decision model only when that box is ticked. The next install adds or deletes those tools. Leave as is keeps your config.json\'s own list and model instead.' }),
    );
  }
  /**
   * The moves (#262): how I work, upheld at all times, one part. Each is a
   * lead-in and its text; add, rename, reorder or remove them. A skill binds
   * to a workflow stage, never to a move.
   */
  function movesTab() {
    const ms = state.parts.moves;
    const touched = (redraw = true) => {
      if (editor) editor.partsEdited(false);
      else renderOutput();
      if (redraw) renderSettings();
    };
    const move = (i, d) => {
      const j = i + d;
      if (j < 0 || j >= ms.length) return;
      [ms[i], ms[j]] = [ms[j], ms[i]];
      touched();
    };
    const text = (m, i) => {
      const t = el('textarea', { class: 'vl-textarea', 'aria-label': `Move ${i + 1} text`, rows: '3' });
      t.value = m.text;
      t.addEventListener('input', () => {
        m.text = t.value.replace(/\s*\n\s*/g, ' ');
        touched(false);
      });
      return t;
    };
    const lead = (m, i) => {
      const box = el('input', { type: 'text', class: 'vl-input', 'aria-label': `Move ${i + 1} lead-in`, title: 'The move in a few words, shown in bold' });
      box.value = m.lead;
      box.addEventListener('input', () => {
        m.lead = box.value;
        touched(false);
      });
      box.addEventListener('change', () => renderSettings());
      return box;
    };
    const changed = JSON.stringify(ms) !== JSON.stringify(PACT.parts.defaults.moves);
    return el(
      'div',
      { class: 'acc-stack' },
      el('p', { class: 'vl-annot', text: 'How you work, with or without AI: upheld at all times, whatever the workflow. Bind a skill to a workflow stage on the canvas, not to a move.' }),
      ...ms.map((m, i) => el(
        'div',
        { class: 'wf-group lens-row' },
        el('div', { class: 'row-line' }, el('span', { class: 'vl-num', text: String(i + 1).padStart(2, '0') }), lead(m, i),
          el('button', { type: 'button', class: 'row-x', title: 'Move it up', 'aria-label': `Move ${m.lead} up`, onclick: () => move(i, -1) }, '↑'),
          el('button', { type: 'button', class: 'row-x', title: 'Move it down', 'aria-label': `Move ${m.lead} down`, onclick: () => move(i, 1) }, '↓'),
          el('button', { type: 'button', class: 'row-x', title: 'Remove this move', 'aria-label': `Remove the move ${m.lead}`, onclick: () => {
            ms.splice(i, 1);
            touched();
          } }, '×')),
        text(m, i),
      )),
      el('div', { class: 'chips' }, chip('Add a move', false, () => {
        ms.push({ lead: 'A new move', text: 'What I do, and why.' });
        touched();
      }, 'vl-tool-chip--ghost'), chip('Back to the default', false, () => {
        state.parts.moves = copyParts(PACT.parts.defaults.moves);
        touched();
      }, 'vl-tool-chip--ghost')),
      el('span', { class: 'vl-label', text: changed ? 'Edited: saved as a replace edit' : 'The default' }),
    );
  }

  /**
   * The Models list (#262 S19): every model dropdown on the page offers it.
   * It starts as the three model roles; a model ID of the gate's shape can be
   * added. A model leaves no dropdown that uses it: the value stays until
   * changed.
   */
  function modelsTab() {
    const take = () => {
      renderAgents();
      if (editor) editor.reset();
      renderSettings();
      renderOutput();
    };
    const bad = modelsProblems(state.models);
    // A name applies as you type; leaving the field redraws every dropdown with it.
    const nameBox = (m, i) => {
      const box = el('input', { type: 'text', class: 'vl-input', 'aria-label': `Model ${i + 1}`, title: 'A model name or ID: letters, digits and . _ : / - only' });
      box.value = m;
      box.addEventListener('input', () => {
        state.models[i] = box.value.trim();
        renderOutput();
      });
      box.addEventListener('change', take);
      return box;
    };
    return el(
      'div',
      { class: 'acc-stack' },
      el('p', { class: 'vl-annot', text: 'The models every dropdown offers: the tiers, the sensitive route, the stages and the agents. The three roles stand for the models of whichever harness reads the rules. Add a name of your own, such as a full model ID; it renders as written in every harness.' }),
      ...state.models.map((m, i) => el(
        'div',
        { class: 'wf-group lens-row' },
        el('div', { class: 'row-line' }, nameBox(m, i), el('button', { type: 'button', class: 'row-x', title: 'Remove this model from the list', 'aria-label': `Remove the model ${m}`, onclick: () => {
          state.models.splice(i, 1);
          take();
        } }, '×')),
      )),
      ...(bad.length ? [el('p', { class: 'vl-callout vl-callout--caution', text: bad.join('. ') })] : []),
      el('div', { class: 'chips' }, chip('Add a model', false, () => {
        state.models.push('claude-model-id');
        take();
      }, 'vl-tool-chip--ghost')),
    );
  }
  function openSettings(section = null) {
    openSections.clear();
    if (typeof section === 'string' && section) openSections.add(section);
    if (editor) editor.collapse();
    renderSettings();
    showDialog('settings');
  }
  /** Open a dialog; a click on its backdrop, outside the sheet, closes it. */
  function showDialog(id) {
    const d = /** @type {HTMLDialogElement} */ ($(id));
    if (d.dataset) delete d.dataset.noReturnFocus;
    // The backdrop click is Vellum's (dialog.vl-dialog). The page records the opener and gives focus back to it on close.
    const opener = /** @type {HTMLElement | null} */ (document.activeElement);
    d.addEventListener('close', () => {
      if (d.dataset && d.dataset.noReturnFocus === '1') {
        delete d.dataset.noReturnFocus;
        return;
      }
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
    }, { once: true });
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
    // Focus starts on the dialog's title, as the ARIA dialog pattern advises for a dialog with much to read:
    // a screen reader starts at the top, Tab goes on to the first control, and no control's note pops up.
    const title = typeof d.querySelector === 'function' && /** @type {HTMLElement | null} */ (d.querySelector('.vl-tool-title'));
    if (title && typeof title.focus === 'function') {
      title.tabIndex = -1;
      title.focus();
    }
  }
  /** The × in a dialog's top right corner. */
  function closeX(id) {
    return el('button', { type: 'button', class: 'vl-tool-chip vl-tool-chip--ghost close-x', 'aria-label': 'Close', 'data-vl-help': 'Close', 'data-vl-dialog-close': '' }, 'Close');
  }

  // Reset all: Vellum's two-press reset (data-vl-reset). A press arms it, a second press fires vl-reset;
  // once the pointer or focus has left and come back it offers Undo, and a press fires vl-undo.
  const startHelp = 'The limits, the moves, the agents and the canvas back to where the page started';
  const resetBtn = el('button', { type: 'button', class: 'vl-tool-chip vl-tool-chip--ghost', 'data-vl-reset': '', 'data-vl-reset-confirm': 'Press again to reset', 'data-vl-reset-undo': 'Undo reset', 'aria-pressed': 'false', 'data-vl-help': startHelp }, 'Reset');
  function paintReset() {
    resetBtn.disabled = resetBefore === null && atStart(state);
  }
  // Taking a preset offers the same Undo: the page presses the chip twice, Vellum's way, and the
  // vl-reset that comes back keeps what was there instead of resetting; then the chip is left and entered, so it offers Undo at once.
  // The presses run at once, so nothing else can happen between them. When the chip is in the middle of its own
  // reset or undo window they do nothing, and no Undo is offered (this returns false).
  let offeringPreset = null;
  let offerTook = false;
  function offerUndoAfterPreset(before) {
    offeringPreset = before;
    offerTook = false;
    resetBefore = before;
    paintReset();
    resetBtn.click();
    resetBtn.click();
    offeringPreset = null;
    resetBtn.dispatchEvent(new Event('pointerout', { bubbles: true }));
    if (!offerTook) {
      resetBefore = null;
      paintReset();
      return false;
    }
    setTimeout(() => { if (resetBefore === before) resetBtn.dispatchEvent(new Event('pointerover', { bubbles: true })); }, 300);
    return true;
  }
  resetBtn.addEventListener('vl-reset', () => {
    if (offeringPreset !== null) {
      resetBefore = offeringPreset;
      offerTook = true;
      resetAt = JSON.stringify(state);
      paintReset();
      return;
    }
    resetAt = null;
    resetBefore = resetAll(state);
    fromPreset.clear();
    renderAll();
    resetAt = JSON.stringify(state);
    paintReset();
  });
  resetBtn.addEventListener('vl-undo', () => {
    if (offeringPreset !== null || resetBefore === null) return;
    const before = resetBefore;
    resetBefore = null;
    resetAt = null;
    restoreAll(state, before);
    renderAll();
    paintReset();
  });
  function renderReset() {
    const slot = $('reset');
    if (slot && resetBtn.parentNode !== slot) slot.replaceChildren(resetBtn);
    paintReset();
  }

  function renderSummary() {
    const found = problems(state);
    // PACT-169: counted against the default configuration, as a save writes them.
    const own = sectionsToSave(state);
    const edits = Object.keys(own.parts).length + (own.sensitive ? 1 : 0);
    const pbEdits = own.workflows.length;
    const errors = found.filter(f => f.level === 'error').length;
    const warns = found.length - errors;
    const stateText = errors ? `${errors} to fix` : warns ? `${warns} to check` : 'Ready';
    const stamp = el('span', { class: `vl-tool-stamp ${found.length ? 'vl-tool-stamp--caution' : 'vl-tool-stamp--normal'}`, text: stateText });
    const cell = (k, v) => el('div', { class: 'vl-titleblock-cell' }, el('span', { class: 'vl-titleblock-key', text: k }), v instanceof Node ? v : el('span', { class: 'vl-titleblock-val', text: v }));
    $('summary').replaceChildren(
      el(
        'div',
        { class: 'vl-titleblock', role: 'group', 'aria-label': 'Configuration summary' },
        cell('Usage pause', state.usage === PACT.setting.off ? 'Off' : Number.isInteger(state.usage) ? `${state.usage}%` : '—'),
        cell('Parts differing from the default', `${edits} of ${PACT.editable.length}`),
        ...(pbEdits ? [cell('Playbooks edited', `${pbEdits} ${pbEdits === 1 ? 'playbook' : 'playbooks'} edited`)] : []),
        cell('Files to save', String(buildFiles(state).length)),
        cell('State', stamp),
      ),
    );
  }



  let agentSel = PACT.agents[0].name;
  // Why the last Add agent was refused, shown under its box until the next try.
  let addWhy = '';
  const agentsOpen = new Set();
  /** An accordion in the Agents dialog that stays as it was across redraws. */
  const agentsSection = (key, title, ...nodes) => {
    const d = el('details', { class: 'vl-disclosure vl-disclosure--quiet' }, el('summary', { text: title }), el('div', { class: 'vl-disclosure-body' }, ...nodes));
    d.open = agentsOpen.has(key);
    d.addEventListener('toggle', () => (d.open ? agentsOpen.add(key) : agentsOpen.delete(key)));
    return d;
  };
  /** The agent names a roster row or a quality can take: the pact's agents, scout included, your own, and any name already there. */
  const agentNames = (...more) => [...new Set([...PACT.agents.map(a => a.name), ...PACT.yours.agents.map(a => a.name), ...more])];
  /** The parts changed in the Agents dialog: the editor records it, and the dialog redraws unless the change came from typing. */
  const partsTouched = (redraw = true) => {
    if (editor) editor.partsEdited(redraw);
    else renderOutput();
    if (redraw) renderAgents();
  };
  /** A text field for the dialog: it applies as you type, and redraws when you leave it. */
  const dialogInput = (value, set, attrs) => {
    const { class: cls, ...rest } = attrs;
    const i = el('input', { type: 'text', class: cls ? `vl-input ${cls}` : 'vl-input', ...rest });
    i.value = value;
    i.addEventListener('input', () => {
      set(i.value);
      partsTouched(false);
    });
    i.addEventListener('change', () => renderAgents());
    return i;
  };

  /**
   * The Agents dialog (#262 S26, from #273): the agents on the left, the one
   * picked on the right with its model and effort, its roster row, its
   * qualities and where the workflow offers it; under them, the lens roster
   * and the Qualities list.
   */
  function renderAgents() {
    const where = r => `Always on · ${r.mark}`;
    const offered = a => {
      const offers = state.parts.workflowGraph.offers.filter(o => o.agents.includes(a.name));
      const stages = [...new Set(offers.map(o => (state.parts.workflowGraph.stages.find(x => x.id === o.stage) || { name: '?' }).name))];
      const lines = [...a.runs.filter(r => r.kind !== 'part').map(where), ...(offers.length ? [`Workflow · ${offers.length} offer${offers.length === 1 ? '' : 's'}, at ${stages.join(', ')}`] : [])];
      return el('ul', { class: 'runs' }, ...(lines.length ? lines.map(t => el('li', { text: t })) : [el('li', { text: 'Not offered in the workflow' })]));
    };
    const pick = (label, list, value, set) => {
      const sel = el('select', { class: 'vl-select', 'aria-label': label }, ...list.map(v => el('option', { value: v, text: v })));
      sel.value = value;
      sel.addEventListener('change', () => {
        set(sel.value);
        renderAgents();
        renderOutput();
      });
      return sel;
    };
    // The person's new agents follow the pact's, each drawn like one with no runs yet.
    const added = Object.keys(state.own).filter(n => !PACT.agents.some(x => x.name === n)).sort().map(n => ({ name: n, model: 'planning', effort: 'medium', runs: [], security: false, file: AGENT_TEMPLATE(n), added: true }));
    const all = [...PACT.agents, ...added];
    if (!all.some(a => a.name === agentSel)) agentSel = PACT.agents[0].name;
    const a = all.find(x => x.name === agentSel);
    const now = state.agents[a.name];
    const changed = !a.added && (now.model !== a.model || now.effort !== a.effort);
    const mine = Object.hasOwn(state.own, a.name);
    const prompt = el('textarea', { 'aria-label': `${a.name} file`, rows: '14', class: 'vl-textarea agent-file', spellcheck: 'false' });
    prompt.value = mine ? state.own[a.name] : a.file;
    prompt.addEventListener('input', () => {
      if (!a.added && prompt.value === a.file) delete state.own[a.name];
      else state.own[a.name] = prompt.value;
      renderOutput();
    });
    prompt.addEventListener('change', () => renderAgents());
    // The tools line, as tags: what the agent may use. None means every tool.
    const toolsBox = tagInput(`${a.name} tools`, toolList(fileTools(state.own[a.name] ?? a.file)), names => {
      const next = withTools(state.own[a.name] ?? a.file, names.join(', '));
      if (!a.added && next === a.file) delete state.own[a.name];
      else state.own[a.name] = next;
      renderAgents();
      renderOutput();
    }, 'type a tool, then Enter');
    const row = state.parts.lenses.find(r => r.agents.includes(a.name));
    const qs = state.parts.qualities;
    const cs = state.parts.costLimits;
    /** The cost names a quality's Enough can take: the cost rows, and any name already there (#278). */
    const costNames = (...more) => [...new Set([...cs.map(c => c.cost.trim()).filter(Boolean), ...more])];
    const listItem = x => el('button', { type: 'button', class: `agent-pick${x.name === agentSel ? ' on' : ''}`, 'aria-pressed': String(x.name === agentSel), onclick: () => {
      agentSel = x.name;
      renderAgents();
    } }, x.name);
    const detail = el(
      'div',
      { class: 'agent-detail' },
      el('h3', { class: 'section-title', text: a.name }),
      el('div', { class: 'field-row model-row' }, el('label', { text: 'Model' }), pick(`${a.name} model`, [...new Set([...state.models.map(agentModelOf), now.model])], now.model, v => (now.model = v)), el('label', { text: 'Effort' }), pick(`${a.name} effort`, PACT.agentChoices.efforts, now.effort, v => (now.effort = v))),
      el('span', { class: 'vl-label', text: fromPreset.has(a.name) ? (a.added ? 'from the preset · a new agent' : `from the preset · replaces the pact's ${a.name}`) : a.added ? 'your agent · its own file' : mine ? `your file · replaces the pact's ${a.name}` : changed ? `set by you · default ${a.model}, ${a.effort}` : `default · ${a.security ? 'security-set' : 'not security-set'}` }),
      ...(row ? [el('p', { class: 'vl-annot', text: `Roster: ${row.label || row.agents.join(', ')}${row.agents.length > 1 ? ` (with ${row.agents.filter(n => n !== a.name).join(', ')})` : ''}. Asks: ${row.asks}` })] : []),
      el('div', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'Qualities it checks' }), tagPicker(`${a.name} qualities`, qs.filter(q => q.lenses.includes(a.name)).map(q => q.quality), qs.map(q => q.quality), names => {
        for (const q of qs) {
          const has = q.lenses.includes(a.name);
          if (names.includes(q.quality) && !has) q.lenses.push(a.name);
          if (!names.includes(q.quality) && has) q.lenses = q.lenses.filter(n => n !== a.name);
        }
        partsTouched();
      })),
      el('div', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'Tools' }), toolsBox, el('span', { class: 'vl-annot', text: 'Type a tool and press Enter. With none, it gets every tool.' })),
      el('span', { class: 'vl-label', text: 'Where it runs' }),
      offered(a),
      agentsSection(`prompt-${a.name}`, 'Prompt', el('p', { class: 'vl-annot', text: 'The whole agent file: frontmatter, then the prompt. The model and effort above write its model and effort lines. Download it into ~/.claude/agents/ as your own agent, which the pact never overwrites.' }), prompt, el('div', { class: 'chips' }, ...(a.added ? [chip('Remove this agent', false, () => {
        resetPrompt(state, a.name);
        agentSel = PACT.agents[0].name;
        renderAgents();
        renderOutput();
      }, 'vl-tool-chip--ghost')] : mine ? [chip('Back to the default prompt', false, () => {
        resetPrompt(state, a.name);
        renderAgents();
        renderOutput();
      }, 'vl-tool-chip--ghost')] : []))),
    );
    const roster = agentsSection(
      'roster',
      'Lens and agent roster',
      el('p', { class: 'vl-annot', text: 'Each row an agent or a pair, and the question it asks. A row of two is a pair the library offers as one. An agent in no row is listed under No roster.' }),
      ...state.parts.lenses.map((r, i) => el(
        'div',
        { class: 'wf-group lens-row' },
        el('div', { class: 'row-line' }, tagPicker(`Row ${i + 1} agents`, r.agents, agentNames(...r.agents), names => {
          r.agents = names;
          partsTouched();
        }), el('button', { type: 'button', class: 'row-x', title: 'Remove this row from the roster (undo brings it back)', 'aria-label': `Remove the row ${r.label || r.agents.join(', ')}`, onclick: () => {
          state.parts.lenses.splice(i, 1);
          partsTouched();
        } }, '×')),
        el('label', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'Label (optional)' }), dialogInput(r.label, v => (r.label = v), { title: "The row's name: it heads the lens's group in the library, and follows the lenses in the rules file's table." })),
        el('label', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'Asks' }), dialogInput(r.asks, v => (r.asks = v), { title: 'The one question this lens asks, as the rules file states it.' })),
      )),
      el('div', { class: 'chips' }, chip('Add a row', false, () => {
        state.parts.lenses.push({ agents: [], label: '', asks: '' });
        partsTouched();
      }, 'vl-tool-chip--ghost')),
    );
    const qualities = agentsSection(
      'qualities',
      'Qualities',
      el('p', { class: 'vl-annot', text: 'The qualities that matter: each with how it is measured and the lenses that check it. A lens is handed its rows; a row with no measure is a claim to add, not a defect.' }),
      ...qs.map((q, i) => el(
        'div',
        { class: 'wf-group lens-row' },
        el('div', { class: 'row-line' }, (() => {
          const sel = el('select', { class: 'vl-select', 'aria-label': `Quality ${i + 1}` }, ...[...new Set([q.quality, ...QUALITY_NAMES])].map(n => el('option', { value: n, text: n })));
          sel.value = q.quality;
          sel.addEventListener('change', () => {
            q.quality = sel.value;
            partsTouched();
          });
          return sel;
        })(), el('button', { type: 'button', class: 'row-x', title: 'Remove this quality from the list', 'aria-label': `Remove the quality ${q.quality}`, onclick: () => {
          qs.splice(i, 1);
          partsTouched();
        } }, '×')),
        el('label', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'Measure' }), dialogInput(q.measure, v => (q.measure = v), { title: 'How it is measured: a budget, a level, the interfaces that stay stable. Empty when none is known yet.', placeholder: 'none yet' })),
        el('div', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'Checked by' }), tagPicker(`${q.quality} agents`, q.lenses, agentNames(...q.lenses), names => {
          q.lenses = names;
          partsTouched();
        })),
        el('label', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'Enough level' }), dialogInput(q.enough || '', v => (v ? (q.enough = v) : delete q.enough), { title: 'Where more of this quality stops being worth it, such as ASVS L1. Empty when none is set.', placeholder: 'none' })),
        el('div', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'Cost limits it answers to' }), tagPicker(`${q.quality} costs`, q.enoughCosts || [], costNames(...(q.enoughCosts || [])), names => {
          if (names.length) q.enoughCosts = names;
          else delete q.enoughCosts;
          partsTouched();
        })),
      )),
      el('div', { class: 'chips' }, chip('Add a quality', false, () => {
        const next = QUALITY_NAMES.find(n => !qs.some(q => q.quality === n));
        if (!next) return;
        qs.push({ quality: next, measure: '', lenses: [] });
        partsTouched();
      }, 'vl-tool-chip--ghost')),
    );
    // The cost limits (#278): what the work may spend. A row shows the qualities that name it and the lenses that reaches, or that it limits the review itself (#377).
    const costLimits = agentsSection(
      'cost-limits',
      'Cost limits',
      el('p', { class: 'vl-annot', text: 'What the work may spend to reach the qualities: each cost says what is counted, its limit (empty is your judgment) and what happens at the limit. A cost holds back the lenses of every quality whose Enough names it; a cost no quality names limits the review itself.' }),
      ...cs.map((c, i0) => {
        const i = i0;
        const held = qs.filter(q => Array.isArray(q.enoughCosts) && q.enoughCosts.some(n => n.trim().toLowerCase() === c.cost.trim().toLowerCase()));
        const reached = [...new Set(held.flatMap(q => q.lenses))];
        return el(
          'div',
          { class: 'wf-group lens-row' },
          el('div', { class: 'row-line' }, (() => {
            // A renamed cost takes its Enough links with it, once, when the field is left, and only while no other row still holds the old name.
            const was = c.cost.trim().toLowerCase();
            const i = el('input', { type: 'text', class: 'vl-input', 'aria-label': `Cost ${i0 + 1}`, title: 'The cost: what the work spends, such as Tests added.', placeholder: 'cost' });
            i.value = c.cost;
            i.addEventListener('input', () => {
              c.cost = i.value;
              partsTouched(false);
            });
            i.addEventListener('change', () => {
              const now = c.cost.trim();
              if (was && was !== now.toLowerCase() && !cs.some(o => o !== c && o.cost.trim().toLowerCase() === was))
                for (const q of qs) if (Array.isArray(q.enoughCosts)) q.enoughCosts = q.enoughCosts.map(n => (n.trim().toLowerCase() === was ? now : n));
              partsTouched();
            });
            return i;
          })(), el('button', { type: 'button', class: 'row-x', title: 'Remove this cost', 'aria-label': `Remove the cost ${c.cost}`, onclick: () => {
            const was = c.cost.trim().toLowerCase();
            for (const q of qs) if (Array.isArray(q.enoughCosts)) q.enoughCosts = q.enoughCosts.filter(n => n.trim().toLowerCase() !== was);
            cs.splice(i, 1);
            partsTouched();
          } }, '×')),
          el('label', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'Counted as' }), dialogInput(c.counted, v => (c.counted = v), { title: 'A unit you could tally by hand.' })),
          el('label', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'Limit' }), dialogInput(c.limit, v => (c.limit = v), { title: 'A number, or empty for your judgment.', placeholder: 'your judgment' })),
          el('label', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'At the limit' }), dialogInput(c.atLimit, v => (c.atLimit = v), { title: 'The rule set in advance; you can override it on any finding. Empty means ask.', placeholder: 'ask me' })),
          el('p', { class: 'vl-annot', text: held.length ? `Named by ${held.map(q => q.quality).join(', ')}; holds back ${reached.join(', ')}.` : 'No quality names this cost. Limits the review itself.' }),
        );
      }),
      el('div', { class: 'chips' }, chip('Add a cost', false, () => {
        if (cs.length >= PARTS_CAPS.costLimits) return;
        cs.push({ cost: `Cost ${cs.length + 1}`, counted: '', limit: '', atLimit: '' });
        partsTouched();
      }, 'vl-tool-chip--ghost')),
    );
    $('agents').replaceChildren(el(
      'div',
      { class: 'vl-tool-sheet' },
      el('div', { class: 'vl-tool-bar classic-head' }, el('div', { class: 'vl-tool-head-text' }, el('h2', { class: 'vl-tool-title', text: 'Agents' }), el('p', { class: 'vl-tool-blurb', text: 'An agent can be a plain helper, like scout, or a lens that checks qualities. Each takes your model and effort, and starts at its file\'s own: the pact suggests, you decide.' })), closeX('agents')),
      el('section', { class: 'vl-tool-bar vl-tool-bar--stack' }, el('div', { class: 'agents-grid' },
        el('nav', { class: 'agent-list', 'aria-label': 'Agents' }, ...PACT.agents.filter(x => x.name.endsWith('-lens')).concat(PACT.agents.filter(x => !x.name.endsWith('-lens')), added).map(listItem), (() => {
          const box = el('input', { type: 'text', class: 'vl-input', 'aria-label': 'New agent name', placeholder: 'new-agent-name' });
          const add = () => {
            const why = addAgent(state, box.value.trim());
            addWhy = why || '';
            if (why) return renderAgents();
            agentSel = box.value.trim();
            agentsOpen.add(`prompt-${agentSel}`);
            renderAgents();
            renderOutput();
          };
          box.addEventListener('keydown', e => e.key === 'Enter' && add());
          return el('div', { class: 'agent-add' }, box, (() => {
            // A square + beside the name box (#279); its name stays "Add agent".
            const b = chip('+', false, add, 'vl-tool-chip--ghost add-square');
            b.setAttribute('aria-label', 'Add agent');
            b.setAttribute('data-vl-help', 'Add an agent with this name');
            return b;
          })(), ...(addWhy ? [el('p', { class: 'vl-annot', role: 'alert', text: `Not added: ${addWhy}.` })] : []));
        })()),
        detail,
      )),
      el('section', { class: 'vl-tool-bar vl-tool-bar--stack' }, el('div', { class: 'accs' }, roster, qualities, costLimits)),
    ));
  }
  function openAgents(section = null) {
    if (typeof section === 'string' && section) agentsOpen.add(section);
    renderAgents();
    showDialog('agents');
  }

  // #262 addendum 4: start from a shipped preset or a shared file. Nothing is
  // taken until the person has seen, and ticked, what it carries.
  const fromPreset = new Set(); // agent files taken from a preset, marked in the Agents panel until a reset
  /** A preset is in effect when every part it gives equals the page's own; the workflow's saved layout doesn't count. */
  const sameParts = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const withoutLayout = g => (g && typeof g === 'object' ? { ...g, layout: undefined } : g);
  const samePlaybooks = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((pb, i) => sameParts({ ...pb, graph: withoutLayout(pb.graph) }, { ...b[i], graph: withoutLayout(b[i].graph) }));
  const inEffect = p => Object.keys(p.parts).length > 0 && Object.entries(p.parts).every(([k, v]) => (k === 'workflowGraph' ? sameParts(withoutLayout(v), withoutLayout(state.parts[k])) : k === 'playbooks' ? samePlaybooks(v, state.parts[k]) : sameParts(v, state.parts[k])));
  const presetChip = p => {
    const on = inEffect(p);
    return el('div', { class: 'chips' }, chip(p.title, on, () => openPresets(p), on ? '' : 'vl-tool-chip--ghost', true));
  };
  function openPresets(chosen = null, why = '') {
    const head = (blurb) => el('div', { class: 'vl-tool-bar classic-head' }, el('div', { class: 'vl-tool-head-text' }, el('h2', { class: 'vl-tool-title', text: 'Presets' }), el('p', { class: 'vl-tool-blurb', text: blurb })), closeX('presets'));
    if (!chosen) {
      const file = el('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Open a builder file' });
      file.addEventListener('change', async () => {
        const f = file.files && file.files[0];
        if (!f) return;
        const name = fileLabel(f.name);
        const r = presetFromText(await f.text(), name);
        openPresets(r.preset || null, r.refuse ? `${name} can't be opened: ${r.refuse}.` : '');
      });
      $('presets').replaceChildren(el('div', { class: 'vl-tool-sheet' },
        head('A preset or a shared result is a saved Scriptorium builder file. You see what it carries and tick what to take before anything changes; Undo, on the Reset button, takes it back.'),
        el('section', { class: 'vl-tool-bar vl-tool-bar--stack' },
          el('h3', { class: 'section-title', text: 'Presets' }),
          ...(PACT.presets.length ? PACT.presets.map(presetChip) : [el('p', { class: 'vl-annot', text: 'No presets ship with this page yet.' })]),
          ...(PACT.ownPresets.length ? [el('h3', { class: 'section-title', text: 'Your presets' }), ...PACT.ownPresets.map(presetChip)] : []),
          el('h3', { class: 'section-title', text: 'A shared file' }),
          el('label', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: 'Open a builder file' }), file),
          ...(why ? [el('p', { class: 'vl-callout vl-callout--caution', role: 'alert', text: why })] : []))));
      return showDialog('presets');
    }
    // A shared file's or an own preset's agent files start unticked: one can replace scout or a security lens (#262, #283). A shipped preset's start ticked.
    const picks = new Set(startPicks(chosen));
    // One accordion row per section the preset carries: a checkbox where a tier's number sits, its name and a count, and inside, what it holds.
    const lines = xs => el('ul', { class: 'runs' }, ...xs.map(x => el('li', { text: x.replaceAll('`', '') })));
    const all = { ...copyParts(state.parts), ...copyParts(chosen.parts) };
    reconcileTiers(all);
    const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
    const holds = {
      moves: m => [plural(m.length, 'move'), lines(m.map(x => `${x.lead}. ${x.text}`))],
      tiers: ts => [plural(ts.length, 'tier'), lines(ts.map(x => `${x.name}: ${x.fits}. Plan ${x.plan}; build ${x.build}.`))],
      sensitive: s => [plural(s.items.length, 'item'), lines([`The list: ${s.items.join(', ')}.`, `The route: plan ${s.plan}, build ${s.build}.`])],
      workflowGraph: g => {
        const on = xs => (xs || []).filter(x => x.on !== false);
        const order = stagesInOrder(g);
        return [[plural(g.stages.length, 'stage'), plural(on(g.offers).length, 'lens offer'), plural(on(g.skills).length, 'skill')].join(' · '),
          ...order.map(st => el('div', { class: 'preset-stage' }, el('span', { class: 'vl-label', text: st.name }), ...(st.text ? [el('p', { class: 'vl-annot', text: st.text })] : []),
            lines([...on(g.offers).filter(o => o.stage === st.id).map(o => `Lens: ${offerText(all, o)}`), ...on(g.skills).filter(k => k.stage === st.id).map(k => `Skill: ${skillText(all, k)}`), ...on(g.links).filter(l => l.from === st.id && l.when).map(l => `Out: ${linkText(g, l, order)}`)])))];
      },
      playbooks: pbs => [plural(pbs.length, 'playbook'), lines(pbs.map(pb => `${pb.name}${pb.default ? ' (default)' : ''}: ${pb.when} (${plural((pb.graph?.stages || []).length, 'stage')})`))],
      lenses: rs => [plural(rs.length, 'row'), lines(rs.map(r => `${r.agents.join(', ')}${r.label ? ` (${r.label})` : ''}: ${r.asks}`))],
      qualities: qs => [plural(qs.length, 'quality', 'qualities'), lines(qs.map(q => `${q.quality}: ${q.measure || 'no measure yet'} (${q.lenses.join(', ')})${enoughCell(q) ? `; Enough: ${enoughCell(q)}` : ''}`))],
      costLimits: cs => [plural(cs.length, 'cost'), lines(cs.map(c => `${c.cost}: ${c.counted || 'nothing counted yet'}; limit ${c.limit || 'your judgment'}; at the limit: ${c.atLimit || 'ask me'}`))],
    };
    const row = (key, label, count, ...body) => {
      const box = el('input', { type: 'checkbox', 'aria-label': `Take ${label}` });
      box.checked = picks.has(key);
      box.addEventListener('change', () => (box.checked ? picks.add(key) : picks.delete(key)));
      // The label takes its own clicks, so its text ticks the box without opening the row.
      return el('details', { class: 'vl-disclosure vl-disclosure--quiet preset-row' }, el('summary', {}, el('label', { class: 'preset-take vl-check' }, box, el('span', { text: label })), el('span', { class: 'vl-annot preset-count', text: count })), el('div', { class: 'vl-disclosure-body' }, ...body));
    };
    const pactAgent = n => PACT.agents.find(a => a.name === n);
    // What an agent file would run with, shown on its row, outside the collapsed text: a shared file can carry any agent (#262, adversarial-lens F1).
    const agentSays = (n, text) => {
      const pact = pactAgent(n);
      const head = text.slice(0, Math.max(0, text.indexOf('\n---\n', 4)));
      const desc = (/^description:[ \t]*(.*)$/m.exec(head) || [])[1] || '';
      const set = fileModel(text, { model: 'inherit', effort: 'default' });
      const tools = fileTools(text).trim();
      // A key given twice can read one way here and another to Claude Code, so it is named, never guessed at.
      const twice = ['tools', 'model', 'effort'].filter(k => (head.match(new RegExp(`^${k}[ \\t]*:`, 'gm')) || []).length > 1);
      return {
        count: `${pact ? `replaces the pact's ${n}${pact.security || n === 'scout' ? `, ${pact.security ? 'a security-set lens' : 'called for wide searches'}` : ''}` : 'a new agent'} · ${twice.length ? `${twice.join(', ')} given twice: read the file` : tools ? `tools: ${tools}` : 'every tool'}`,
        lines: [...(twice.length ? [`${twice.join(', ')} given twice, which Claude Code may read differently from this summary: read the file below.`] : []), `Tools: ${twice.includes('tools') ? 'given twice' : tools || 'none named, so every tool'}.`, `Model: ${twice.includes('model') ? 'given twice' : set.model}, effort ${twice.includes('effort') ? 'given twice' : set.effort}.`, ...(desc ? [`Description: ${desc}`] : [])],
      };
    };
    const kept = Object.keys(PRESET_PARTS).filter(k => !Object.hasOwn(chosen.parts, k)).map(k => PRESET_PARTS[k]);
    $('presets').replaceChildren(el('div', { class: 'vl-tool-sheet' },
      head(`Take from ${chosen.title}. Each ticked section replaces yours; open one to see what it holds, and read its agent files before you save.${takeNote(chosen)}${chosen.droppedRetired ? ' Note: this file named an agent the pact retired, and the page took the name out. Check its lens offers, lens rows, qualities and agent files.' : ''}${chosen.droppedRetiredSetting ? ` Note: this file set ${chosen.droppedRetiredSetting}, which the pact retired; the page dropped it.` : ''}`),
      el('section', { class: 'vl-tool-bar vl-tool-bar--stack' },
        el('div', { class: 'accs' },
          ...Object.keys(chosen.parts).map(k => {
            const [count, ...body] = holds[k](chosen.parts[k]);
            return row(`part:${k}`, PRESET_PARTS[k], count, ...body);
          }),
          ...(chosen.models ? [row('models', 'Models', plural(chosen.models.length, 'model'), lines(chosen.models))] : []),
          ...(chosen.agentFiles ? Object.keys(chosen.agentFiles).sort().map(n => {
            const says = agentSays(n, chosen.agentFiles[n]);
            return row(`agent:${n}`, `Agent file: ${n}`, says.count, lines(says.lines), el('pre', { class: 'preset-file', text: chosen.agentFiles[n] }));
          }) : []),
          // #183 T4a: where each skill comes from, at which commit; nothing fetches it.
          ...(chosen.skills ? [row('skills', 'Skill sources', plural(chosen.skills.reduce((n, k) => n + k.paths.length, 0), 'skill'), lines(chosen.skills.map(k => `${k.repo} at ${k.commit.slice(0, 12)}: ${k.paths.join(', ')}`)), el('p', { class: 'vl-annot', text: 'Nothing fetches these; a home install only lists them. Read a source before you take it.' }))] : [])),
        ...(kept.length ? [el('p', { class: 'vl-annot', text: `Not in this preset, so yours stays: ${kept.join(', ')}.` })] : []),
        el('div', { class: 'chips' },
          chip('Take these', true, () => {
            const before = JSON.stringify(state);
            for (const n of takePreset(state, chosen, [...picks])) fromPreset.add(n);
            /** @type {HTMLDialogElement} */ ($('presets')).close();
            renderAll();
            resetAt = JSON.stringify(state);
            const offered = offerUndoAfterPreset(before);
            setStatus(`Taken from ${chosen.title}. ${offered ? 'To put yours back, use Undo reset on the Reset chip within ten seconds. ' : ''}Reset puts the page back where it started.`);
          }),
          chip('Back', false, () => openPresets(), 'vl-tool-chip--ghost')))));
    showDialog('presets');
  }







  /**
   * The harnesses dialog: one row per harness with its place in
   * the install list and its three models, a form for a harness of the
   * person's own, and, read only, what each one receives.
   */
  const ownModel = new Set(); // the model boxes opened for a name that is not in the harness's list
  const openReceived = new Set(); // the files left open under "What each receives"
  let shownHarness = null;
  /** @type {Record<string, any>} */
  const harnessDraft = {}; // what is typed in the add form, kept while the dialog redraws
  let harnessWhy = '';
  let harnessFormOpen = false;
  const MODEL_LABELS = { planning: 'Planning model', executor: 'Executor model', light: 'Light model' };
  const OTHER = '__other__';

  /** Redraw after a change, focus staying on the control that made it, or going to the one named `next`, else the title. */
  function redrawHarnesses(next) {
    const named = n => (n && n.getAttribute ? n.getAttribute('aria-label') || (/^(BUTTON|SUMMARY)$/.test(n.tagName) ? n.textContent : '') : '');
    const at = next || named(document.activeElement);
    drawHarnessDialog();
    renderOutput();
    const box = $('harnesses');
    if (!at || typeof box.querySelectorAll !== 'function') return;
    const to = /** @type {HTMLElement | undefined} */ ([...box.querySelectorAll('input, select, button, summary')].find(n => named(n) === at) || box.querySelector('.vl-tool-title'));
    if (!to) return;
    if (to.tagName === 'H2') to.tabIndex = -1;
    to.focus();
  }

  const option = (value, text, selected) => {
    const o = el('option', { value, text });
    o.selected = selected;
    return o;
  };

  /** One model of one harness: the harness's own names to pick from, or a name typed. */
  function modelField(row, role) {
    const known = PACT.harness.known.find(k => k.id === row.id);
    const own = known ? known.models : (describedHarnesses(state).find(h => h.id === row.id) || {}).models;
    const names = [...new Set([...Object.values(own || {}).filter(Boolean), ...knownModels(state, row.id)])];
    const now = row.models[role];
    const key = `${row.id}:${role}`;
    const typed = ownModel.has(key) || (now !== '' && !names.includes(now));
    const label = `${row.name}: ${MODEL_LABELS[role].toLowerCase()}`;
    const empty = role === 'light' ? "The executor's" : own ? null : 'None';
    const pick = el('select', { class: 'vl-select', 'aria-label': label }, ...(empty ? [option('', empty, !typed && now === '')] : []), ...names.map(n => option(n, n, !typed && now === n)), option(OTHER, 'Another model…', typed));
    pick.value = typed ? OTHER : now;
    pick.addEventListener('change', () => {
      if (pick.value === OTHER) ownModel.add(key);
      else {
        ownModel.delete(key);
        setHarnessModel(state, row.id, role, pick.value);
      }
      redrawHarnesses();
    });
    let name = null;
    if (typed) {
      name = el('input', { type: 'text', class: 'vl-input', 'aria-label': `${label}, by name`, placeholder: 'model name or ID' });
      name.value = now;
      name.addEventListener('change', () => {
        setHarnessModel(state, row.id, role, name.value.trim());
        // Tab leaves the box after this event, so the redraw waits until focus has arrived.
        setTimeout(redrawHarnesses, 0);
      });
    }
    return el('div', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: MODEL_LABELS[role] }), pick, name);
  }

  function harnessRow(row, i, rows) {
    const take = el('input', { type: 'checkbox', 'aria-label': `Install into ${row.name}` });
    take.checked = row.in;
    take.addEventListener('change', () => {
      setHarnessIn(state, row.id, take.checked);
      redrawHarnesses();
    });
    const found = row.detected === null ? (row.own ? 'your own' : '') : row.detected ? 'folder found' : 'folder not found';
    const bad = harnessProblems(state).filter(p => p.where === row.id);
    return el(
      'div',
      { class: 'wf-group lens-row' },
      el('div', { class: 'row-line harness-head' },
        el('label', { class: 'vl-check' }, take, el('span', { text: row.name })),
        el('code', { text: row.id }),
        el('span', { class: 'vl-annot', text: [found, row.in ? 'in the install' : 'not installed into'].filter(Boolean).join(' · ') }),
        row.own ? el('button', { type: 'button', class: 'row-x', title: 'Remove this harness', 'aria-label': `Remove the harness ${row.name}`, onclick: () => {
          removeHarness(state, row.id);
          if (editor) editor.harnessRemoved(row.id);
          redrawHarnesses(i ? `Install into ${rows[i - 1].name}` : undefined);
        } }, '×') : null),
      el('div', { class: 'harness-fields' }, ...ROLES.map(role => modelField(row, role))),
      ...agentNotes(row).map(text => el('p', { class: 'vl-annot', text })),
      ...bad.map(p => el('p', { class: 'vl-callout vl-callout--caution', role: 'alert', text: p.text })),
    );
  }

  /** What a harness's agents don't take from the page's agent settings or the three models. */
  function agentNotes(row) {
    const h = describedHarnesses(state).find(x => x.id === row.id);
    let unnamed = [];
    try {
      unnamed = unnamedAgents(state, row.id);
    } catch (e) {
      // The sections below say why the install would stop.
      if (!(e instanceof harnessLib.Refusal)) throw e;
    }
    const each = Object.entries((h && h.agentModels) || {}).map(([name, model]) => `${name === '*' ? 'every other agent' : name} ${model}`);
    return [
      each.length ? `Its agent files name their model per agent: ${each.join(', ')}. That wins over a role an agent’s settings pick; the three models here set its rules’ models line.` : null,
      unnamed.length ? `${row.name} has no name for the model of ${unnamed.join(', ')}, so ${unnamed.length > 1 ? 'they run' : 'it runs'} on the session’s model there.` : null,
    ].filter(Boolean);
  }

  /** The add form's fields as the entry config.json holds: empty ones left out. */
  function draftEntry() {
    const v = k => (harnessDraft[k] || '').trim();
    const part = (key, path, more = {}) => (v(key) || Object.values(more).some(Boolean) ? { [path]: v(key), ...Object.fromEntries(Object.entries(more).filter(([, x]) => x)) } : null);
    const bytes = k => (v(k) ? Number(v(k)) : '');
    const parts = {
      rules: { path: v('rules'), ...(v('cap') ? { cap: bytes('cap') } : {}), ...(v('sharedCap') ? { sharedCap: bytes('sharedCap') } : {}) },
      agents: part('agents', 'dir', v('agents') ? { format: v('agentsFormat') || harnessLib.AGENT_FORMATS[0] } : {}),
      skills: part('skills', 'dir'),
      commands: part('commands', 'dir'),
      hooks: part('hooks', 'file', v('hooks') ? { format: v('hooksFormat') || harnessLib.HOOK_FORMATS[0] } : {}),
      models: v('planning') || v('executor') || v('light') ? { planning: v('planning'), executor: v('executor'), ...(v('light') ? { light: v('light') } : {}) } : null,
    };
    const caps = harnessLib.CAPABILITIES.filter(c => harnessDraft[`cap:${c}`]);
    return { id: v('id'), name: v('name'), detect: v('detect'), ...Object.fromEntries(Object.entries(parts).filter(([, x]) => x)), ...(harnessDraft.listless === false ? { defaultInstall: false } : {}), ...(caps.length ? { capabilities: caps } : {}) };
  }

  function harnessForm() {
    const field = (key, label, placeholder) => {
      const box = el('input', { type: 'text', class: 'vl-input', 'aria-label': `New harness: ${label.toLowerCase()}`, placeholder });
      box.value = harnessDraft[key] || '';
      box.addEventListener('input', () => (harnessDraft[key] = box.value));
      return el('label', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: label }), box);
    };
    const format = (key, label, list) => {
      const now = harnessDraft[key] || list[0];
      const pick = el('select', { class: 'vl-select', 'aria-label': `New harness: ${label.toLowerCase()}` }, ...list.map(f => option(f, f, f === now)));
      pick.value = now;
      pick.addEventListener('change', () => (harnessDraft[key] = pick.value));
      return el('label', { class: 'vl-field' }, el('span', { class: 'vl-field-label', text: label }), pick);
    };
    const capability = c => {
      const box = el('input', { type: 'checkbox', 'aria-label': `New harness: ${c}` });
      box.checked = Boolean(harnessDraft[`cap:${c}`]);
      box.addEventListener('change', () => (harnessDraft[`cap:${c}`] = box.checked));
      return el('label', { class: 'vl-check' }, box, el('code', { text: c }));
    };
    const group = (title, ...fields) => [el('span', { class: 'vl-label', text: title }), el('div', { class: 'harness-fields' }, ...fields)];
    const listless = el('input', { type: 'checkbox', 'aria-label': 'New harness: installed without a list' });
    listless.checked = harnessDraft.listless !== false;
    listless.addEventListener('change', () => (harnessDraft.listless = listless.checked));
    const d = el('details', { class: 'vl-disclosure vl-disclosure--quiet' },
      el('summary', { text: 'Add a harness' }),
      el('div', { class: 'vl-disclosure-body' },
        el('p', { class: 'vl-annot', text: 'A harness of your own needs an id, a name, a folder that shows it is here, and where its rules file goes. Write every path as ~/ and a path. Leave a part empty and nothing of that kind installs into it.' }),
        ...group('Harness', field('id', 'Id', 'a-z, digits, dashes'), field('name', 'Name', 'what the dry run calls it'), field('detect', 'Detect folder', '~/.mine')),
        ...group('Rules', field('rules', 'Rules file', '~/.mine/AGENTS.md'), field('cap', 'Size cap in bytes', 'none'), field('sharedCap', 'Shared cap in bytes', 'none')),
        ...group('Agents, skills and commands', field('agents', 'Agents folder', 'none'), format('agentsFormat', 'Agent format', harnessLib.AGENT_FORMATS), field('skills', 'Skills folder', 'none'), field('commands', 'Commands folder', 'none')),
        ...group('Hooks', field('hooks', 'Hooks file', 'none'), format('hooksFormat', 'Hooks format', harnessLib.HOOK_FORMATS)),
        ...group('Models', field('planning', 'Planning model', 'none'), field('executor', 'Executor model', 'none'), field('light', 'Light model', "the executor's")),
        el('span', { class: 'vl-label', text: 'With no install list' }),
        el('label', { class: 'vl-check' }, listless, el('span', { text: 'defaultInstall (a harness of your own still installs only when the list names it)' })),
        el('span', { class: 'vl-label', text: 'What it can do' }),
        el('div', { class: 'chips harness-caps' }, ...harnessLib.CAPABILITIES.map(capability)),
        harnessWhy ? el('p', { class: 'vl-callout vl-callout--caution', role: 'alert', text: `Not added: ${harnessWhy}` }) : null,
        el('div', { class: 'chips' }, chip('Add this harness', true, () => {
          const entry = draftEntry();
          const why = addHarness(state, entry);
          harnessWhy = why || '';
          if (!why) {
            for (const k of Object.keys(harnessDraft)) delete harnessDraft[k];
            harnessFormOpen = false;
          }
          redrawHarnesses(why ? '' : `Install into ${entry.name}`);
        }))));
    d.open = harnessFormOpen;
    d.addEventListener('toggle', () => (harnessFormOpen = d.open));
    return d;
  }

  /** The files one harness would receive from the page as it stands, read only. */
  function receivedSection(rows) {
    if (!rows.some(r => r.id === shownHarness)) shownHarness = rows.length ? rows[0].id : null;
    if (shownHarness === null) return [el('p', { class: 'vl-annot', text: 'No harness is listed, so nothing installs.' })];
    const picks = rows.map(r => chip(r.name, r.id === shownHarness, () => {
      shownHarness = r.id;
      redrawHarnesses();
    }, r.id === shownHarness ? '' : 'vl-tool-chip--ghost', true));
    const got = receives(state, shownHarness);
    const row = rows.find(r => r.id === shownHarness);
    const file = f => {
      const key = `${shownHarness} ${f.path}`;
      const d = el('details', { class: 'vl-disclosure vl-disclosure--quiet' }, el('summary', {}, el('code', { class: 'harness-path', text: f.path }), f.yours ? el('span', { class: 'vl-annot', text: ' your own file, which the install leaves as it is' }) : null), el('div', { class: 'vl-disclosure-body' }, el('pre', { class: 'preset-file', text: f.text })));
      d.open = openReceived.has(key);
      d.addEventListener('toggle', () => (d.open ? openReceived.add(key) : openReceived.delete(key)));
      return d;
    };
    return [
      el('div', { class: 'chips' }, ...picks),
      row.in ? null : el('p', { class: 'vl-annot', text: `${row.name} is not in the install list: this is what it would receive if it were.` }),
      got.refusal ? el('p', { class: 'vl-callout vl-callout--caution', role: 'alert', text: `The install would stop: ${got.refusal}` }) : null,
      ...got.warnings.map(w => el('p', { class: 'vl-annot', text: `The dry run would warn: ${w}` })),
      el('div', { class: 'accs' }, ...got.files.map(file)),
    ];
  }

  let agentWhy = '';

  /** A table that scrolls sideways where it is wider than the dialog. */
  const harnessTable = (label, heads, rows) => el('div', { class: 'harness-scroll', role: 'region', 'aria-label': label, tabindex: '0' }, el('table', { class: 'harness-table' },
    el('thead', {}, el('tr', {}, ...heads.map(text => el('th', { scope: 'col', text })))),
    el('tbody', {}, ...rows.map(([label, ...cells]) => el('tr', {}, el('th', { scope: 'row', text: label }), ...cells.map(c => el('td', {}, ...[c].flat())))))));

  const note = text => el('span', { class: 'vl-annot', text });

  /** One agent's model in one harness: the default, a role's model, a known model or a name typed. */
  function agentCell(agent, cell, name) {
    if (!cell.files) return note('no agent files');
    const effortText = cell.dropped ? 'effort dropped' : cell.effort ? `effort ${cell.effort}` : '';
    if (cell.locked) return [el('code', { text: cell.model || 'no model' }), note(cell.locked), note(effortText)];
    // A closed dropdown cuts a long label short, so the model stands under it too.
    const effort = note([cell.model || 'no model', effortText].filter(Boolean).join(', '));
    const key = `${cell.id}:agent:${agent}`;
    const names = knownModels(state, cell.id);
    // A name no list holds may be the one a role names now, such as a model with its effort filled in.
    const role = cell.own === null || names.includes(cell.own) ? null : cell.roles.find(r => r.model === cell.own);
    const typed = ownModel.has(key) || (cell.own !== null && !names.includes(cell.own) && !role);
    const label = `${name}: model of ${agent}`;
    const now = typed ? OTHER : cell.own === null ? '' : role ? `role:${role.role}` : `model:${cell.own}`;
    const pick = el('select', { class: 'vl-select', 'aria-label': label },
      option('', `As the default says (${cell.fallback || 'no model'})`, now === ''),
      ...cell.roles.map(r => option(`role:${r.role}`, `The ${r.role} model (${r.model})`, false)),
      ...names.map(m => option(`model:${m}`, m, now === `model:${m}`)),
      option(OTHER, 'Another model…', typed));
    pick.value = now;
    pick.addEventListener('change', () => {
      const v = pick.value;
      agentWhy = '';
      if (v === OTHER) ownModel.add(key);
      else {
        ownModel.delete(key);
        const model = v === '' ? null : v.startsWith('role:') ? cell.roles.find(r => `role:${r.role}` === v).model : v.slice('model:'.length);
        agentWhy = setAgentModel(state, cell.id, agent, model) || '';
      }
      redrawHarnesses();
    });
    let box = null;
    if (typed) {
      box = el('input', { type: 'text', class: 'vl-input', 'aria-label': `${label}, by name`, placeholder: 'model name or ID' });
      box.value = cell.own || '';
      box.addEventListener('change', () => {
        const why = setAgentModel(state, cell.id, agent, box.value.trim());
        agentWhy = why ? `Not set for ${agent} in ${name}: ${why}` : '';
        setTimeout(redrawHarnesses, 0);
      });
    }
    return [pick, box, effort];
  }

  function agentSection() {
    const { columns, rows } = agentTable(state);
    return [
      el('p', { class: 'vl-annot', text: 'The model each agent takes in each harness, as the install would write it: in the agent’s file, or for Antigravity in its rules, which tell a session what to name when it starts the agent. A change writes that agent’s key in the harness’s own entry. Picking a role writes the model it names now, at the agent’s effort; the agent does not follow later changes to either. Antigravity offers no role, because its agent files refuse a full model id.' }),
      ...columns.map((c, i) => (rows[0].cells[i].refusal ? el('p', { class: 'vl-callout vl-callout--caution', role: 'alert', text: `${c.name}: the install would stop: ${rows[0].cells[i].refusal}` }) : null)),
      agentWhy ? el('p', { class: 'vl-callout vl-callout--caution', role: 'alert', text: agentWhy }) : null,
      harnessTable('Agent models', ['Agent', ...columns.map(c => c.name)],rows.map(r => [r.agent, ...r.cells.map((c, i) => agentCell(r.agent, c, columns[i].name))])),
    ];
  }

  function acrossSection() {
    const { heads, rows } = acrossTable(across(state));
    return [
      el('p', { class: 'vl-annot', text: 'What the install would write for every harness the pact knows and each of yours, found or not. Read only.' }),
      harnessTable('Across harnesses', ['Setting', ...heads.map(h => h.name)],rows.map(r => [r.label, ...r.cells.map(text => el('span', { text }))])),
    ];
  }

  /** A section's nodes, or why the installer refuses the harnesses as they stand. */
  function unlessRefused(section) {
    try {
      return section();
    } catch (e) {
      if (!(e instanceof harnessLib.Refusal)) throw e;
      return [el('p', { class: 'vl-callout vl-callout--caution', role: 'alert', text: `The install would stop: ${e.why}` })];
    }
  }

  function drawHarnessDialog() {
    const rows = harnessList(state);
    const changed = harnessesChanged(changesOf(state));
    const looked = PACT.machine ? 'Listed as your install\'s dry run would list them when this page was written. Build the page again to look afresh.' : 'This page was written without looking at your machine, so it lists every harness the pact knows. A save into your pact folder changes only what you change here, with one exception: if your config.json has no install list, changing a tick or adding a harness writes a list of every harness ticked here. The install then puts the pact into each of them, found on your machine or not.';
    $('harnesses').replaceChildren(el(
      'div',
      { class: 'vl-tool-sheet' },
      el('div', { class: 'vl-tool-bar classic-head' }, el('div', { class: 'vl-tool-head-text' }, el('h2', { class: 'vl-tool-title', text: 'Harnesses' }), el('p', { class: 'vl-tool-blurb', text: 'The programs the pact installs into, the models each one uses, and what each receives.' })), closeX('harnesses')),
      el('section', { class: 'vl-tool-bar vl-tool-bar--stack' },
        el('h3', { class: 'section-title', text: 'Install list and models' }),
        el('p', { class: 'vl-annot', text: looked }),
        ...rows.map(harnessRow),
        harnessForm(),
        el('div', { class: 'chips' }, chip('Leave as is', !changed, () => {
          state.harnesses = initialState().harnesses;
          ownModel.clear();
          agentWhy = '';
          redrawHarnesses();
        }, changed ? 'vl-tool-chip--ghost' : '', true)),
        el('p', { class: 'vl-annot', text: changed ? 'Changed here: a save into your pact folder applies these changes over the harnesses in your config.json. A downloaded config.json does not read yours. Leave as is drops the changes.' : 'Left as is: a save into your pact folder keeps the harnesses already in your config.json.' })),
      el('section', { class: 'vl-tool-bar vl-tool-bar--stack' }, el('h3', { class: 'section-title', text: 'Agent models' }), ...unlessRefused(agentSection)),
      el('section', { class: 'vl-tool-bar vl-tool-bar--stack' }, el('h3', { class: 'section-title', text: 'Across harnesses' }), ...unlessRefused(acrossSection)),
      el('section', { class: 'vl-tool-bar vl-tool-bar--stack' },
        el('h3', { class: 'section-title', text: 'What each harness receives' }),
        el('p', { class: 'vl-annot', text: 'The rules, agents, commands and skills as the install would write them from this page. The line naming your configuration is filled in by the install. Settings keys, hooks, tools and the review procedure are not shown.' }),
        ...receivedSection(rows)),
    ));
  }
  function openHarnesses() {
    drawHarnessDialog();
    showDialog('harnesses');
  }

  /** The pact's own text (#464 T8): every rule it installs, to read here and never to edit. */
  function openPactText() {
    const T = PACT.pactText;
    const fold = (title, note, text) => el('details', { class: 'vl-disclosure vl-disclosure--quiet' }, el('summary', { text: title }), el('div', { class: 'vl-disclosure-body' }, ...(note ? [el('p', { class: 'vl-annot', text: note })] : []), el('pre', { class: 'preset-file', text })));
    $('pacttext').replaceChildren(el(
      'div',
      { class: 'vl-tool-sheet' },
      el('div', { class: 'vl-tool-bar classic-head' }, el('div', { class: 'vl-tool-head-text' }, el('h2', { class: 'vl-tool-title', text: "The pact's text, not configurable" }), el('p', { class: 'vl-tool-blurb', text: 'Every rule a home install writes, to read. It leaves out the lines a project configuration writes. The agents are in Agents, each whole file.' })), closeX('pacttext')),
      el('section', { class: 'vl-tool-bar vl-tool-bar--stack' },
        el('div', { class: 'accs' },
          fold('The rules file', 'Installed as each harness\'s rules file (~/.claude/CLAUDE.md for Claude Code), shown as it stands before any configuration; Harnesses shows each one\'s own render. A label in square brackets marks what you can change, or what renders only when something is on.', T.rules),
          fold('The review procedure', 'Installed at ~/.pact/review.md.', T.review),
          fold('The posting procedure', 'Installed at ~/.pact/posting.md.', T.posting),
          ...T.commands.map(c => fold(`/pact:${c.name}`, c.name === ALWAYS_COMMAND.name ? 'Always installed.' : (PACT.harness.defaultCommands || []).includes(c.name) ? 'Installed by default; turn off under Settings.' : 'Installed only when you turn it on, under Settings.', c.text)),
          fold('The settings keys', 'Merged into ~/.claude/settings.json, keeping your other keys. The hooks block is the pact\'s auto-compact hook: the installer puts its script path and your window in place of the two tokens, and merges it by key, so your own hooks stay.', T.settings),
          fold("The cleaner's deny rules", 'Added to permissions.deny in ~/.claude/settings.json and to the cross-harness guard hook in Codex and Antigravity only while the cleaner is on, under Settings.', T.cleanerDeny),
          fold("The cleaner's ask rules", 'Added to permissions.ask in ~/.claude/settings.json and to the cross-harness guard hook in Codex and Antigravity only while the cleaner is on, under Settings. They prompt in Claude Code and Antigravity (and deny in Codex) before a remove --override runs, a speed bump and not a boundary.', T.cleanerAsk))),
    ));
    showDialog('pacttext');
  }

  function lockedPart(p) {
    return el(
      'div',
      { class: 'part part--locked' },
      el('span', { class: 'part-tag' }, el('b', { text: 'Locked' }), el('span', { text: p.mark })),
      prose(p.text),
    );
  }



  function renderAlways() {
    $('always').replaceChildren(
      el(
        'article',
        { class: 'move' },
        el('div', { class: 'move-head' }, el('h2', { class: 'vl-h3', text: 'Fixed clauses no configuration edits' }), el('span', { class: 'vl-label', text: 'Always on' })),
        ...PACT.always.map(lockedPart),
      ),
    );
  }

  async function saveToFolder(files) {
    let dir;
    try {
      dir = await /** @type {PickerWindow} */ (window).showDirectoryPicker({ id: 'pact-config', mode: 'readwrite' });
    } catch (e) {
      if (e && e.name === 'AbortError') return setStatus('Save cancelled. Nothing was written.', '');
      return setStatus('The folder could not be opened. Use the download buttons instead.', 'error');
    }
    // The folder's tier keys follow the tiers as last saved there.
    const kept = await keepFolderKeysIn(dir, files, changesOf(state), touchedAgents(state), touchedSettings(state));
    if (kept.refuse) return setStatus(kept.refuse, 'error');
    files = kept.files;
    const unknown = unknownInFolder(state, files);
    if (unknown) return setStatus(unknown, 'error');
    // The four parts' keys go into the folder's builder.json, so a rebuilt page reloads them (#262, D9).
    let existing = null;
    try {
      existing = await (await (await dir.getFileHandle('builder.json')).getFile()).text();
    } catch (e) {
      if (!e || e.name !== 'NotFoundError') return setStatus('The folder\'s builder.json could not be read, so nothing was written.', 'error');
    }
    const b = builderWith(existing, state);
    if (b.refuse) return setStatus(b.refuse, 'error');
    if (b.text) files = [...files, { path: 'builder.json', text: b.text }];
    // PACT-169: the folder's config.json and builder.json are kept beside them as .bak before a save writes over them.
    let existingConfig = null;
    try {
      existingConfig = await (await (await dir.getFileHandle('config.json')).getFile()).text();
    } catch (e) {
      if (!e || e.name !== 'NotFoundError') return setStatus('The folder\'s config.json could not be read, so nothing was written.', 'error');
    }
    const tied = existingConfig === null ? [] : tiedSections(existingConfig, sectionsToSave(state));
    files = [...(existingConfig === null ? [] : [{ path: 'config.json.bak', text: existingConfig }]), ...(existing === null || !b.text ? [] : [{ path: 'builder.json.bak', text: existing }]), ...files];
    // An agent file goes in ~/.claude/agents, outside the picked folder, so a save leaves it to its download button.
    const own = files.filter(f => !f.agent);
    const agentCount = files.length - own.length;
    try {
      for (const f of own) {
        const segs = f.path.split('/');
        let d = dir;
        for (const s of segs.slice(0, -1)) d = await d.getDirectoryHandle(s, { create: true });
        const handle = await d.getFileHandle(segs[segs.length - 1], { create: true });
        const w = await handle.createWritable();
        await w.write(f.text);
        await w.close();
      }
    } catch {
      return setStatus('Saving failed part way. Check the folder before you install.', 'error');
    }
    const where = dir.name === '.pact' ? '' : ` The installer reads the folder named .pact in your home folder; this one is "${dir.name}", so move the files there.`;
    const agents = agentCount ? ` Download ${agentCount === 1 ? 'the agent file' : `the ${agentCount} agent files`} into ~/.claude/agents.` : '';
    const tiedNote = tied.length ? ` Now follows the pact's default: ${tied.join(', ')}.` : '';
    setStatus(`Saved ${own.length} file${own.length === 1 ? '' : 's'}.${tiedNote}${where}${agents} Next, run the install's dry run.`, 'ok');
  }

  function download(f) {
    const url = URL.createObjectURL(new Blob([f.text], { type: 'application/octet-stream' }));
    const a = el('a', { download: f.path.split('/').pop() });
    a.href = url;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function renderOutput() {
    if (resetBefore !== null && resetAt !== null && JSON.stringify(state) !== resetAt) {
      resetBefore = null;
      resetAt = null;
    }
    renderSummary();
    renderReset();
    const found = problems(state);
    const errors = found.filter(f => f.level === 'error');
    const files = buildFiles(state);
    const canPick = typeof /** @type {PickerWindow} */ (window).showDirectoryPicker === 'function' && window.isSecureContext;
    const save = chip('Save to a folder', !errors.length && canPick, () => saveToFolder(files));
    if (errors.length || !canPick) save.disabled = true;

    const notes = [
      ...found.map(f => el('li', { class: 'vl-callout vl-callout--caution', text: `${f.level === 'error' ? 'Fix' : 'Check'} · ${f.where} · ${f.text}` })),
    ];
    // A builder file's skill sources reach config.json with no view of their own, so Export names each before Save.
    if (state.skills.length) notes.push(el('li', { class: 'vl-callout vl-callout--caution', text: `Check · skills · this configuration names skill sources, which nothing fetches: ${state.skills.map(s => `${s.repo} at ${String(s.commit).slice(0, 7)}, ${s.paths.length} path${s.paths.length === 1 ? '' : 's'}`).join('; ')}. Save them only if you chose them.` }));
    // PACT-169: what a save would write, named against the default configuration it takes as its base.
    const differ = sectionNames(sectionsToSave(state));
    if (status.text) notes.push(el('li', { class: `vl-callout${status.level === 'error' ? ' vl-callout--caution' : status.level === 'ok' ? ' vl-callout--normal' : ''}`, text: status.text }));
    if (!notes.length) notes.push(el('li', { class: 'vl-callout vl-callout--normal', text: 'Nothing to fix here. The installer still checks everything.' }));
    notes.push(el('li', { class: 'vl-callout vl-callout--normal', text: differ.length ? `Differs from the pact's default: ${differ.join(', ')}. A save writes these; every other part follows the default.` : "Matches the pact's default: a save writes no part, and every part follows the default." }));

    const fileViews = files.map(f => {
      const into = f.agent ? '~/.claude/agents/' : `~/.pact/${f.path.split('/').slice(0, -1).join('/')}${f.path.includes('/') ? '/' : ''}`;
      const btn = chip(`Download ${f.path.split('/').pop()}`, false, () => download(f), 'vl-tool-chip--ghost');
      if (errors.length) btn.disabled = true;
      return el('div', {}, el('div', { class: 'file-head' }, el('span', { class: 'section-title', text: f.path }), el('span', { class: 'vl-annot', text: `goes in ${into}` }), btn), el('pre', { class: 'vl-tool-code', text: f.text }));
    });

    $('output').replaceChildren(
      el('div', { class: 'slot-bar' }, el('h2', { class: 'section-title', text: 'Save' }), save),
      el('p', { class: 'vl-annot', text: canPick
        ? `Save writes these files into the folder you pick: choose your pact folder (~/.pact). It replaces config.json and any block file of the same name, leaving each agent file to its download button, and keeping any commands and commandsOff lists config.json already holds unless you set the commands under Settings, and a tools list the same way. It keeps config.json\'s harnesses too, applying what you changed under Harnesses. ${DOWNLOAD_NOTE} ${AGENTS_NOTE} Then run the install script\'s dry run and read its Configuration block.`
        : `This browser has no folder picker, so save each file with its download button and put it where it says. ${DOWNLOAD_NOTE} ${AGENTS_NOTE} Then run the install script\'s dry run and read its Configuration block.` }),
      el('ul', { class: 'callouts' }, ...notes),
      el('div', { class: 'files' }, ...fileViews),
    );
  }

  if (PACT.title) $('builder-title').textContent = `The pact · configuration · ${PACT.title}`;
  renderOrient();
  renderActions();
  renderAgents();
  renderAlways();
  renderOutput();
  {
    const notes = [];
    if (PACT.droppedRetired) notes.push('The saved file named an agent the pact retired, and the page took the name out of its lens offers, lens rows, qualities and agent files. Check them before you save.');
    // #564: a saved file that still sets a retired key loses it, and a save never writes it.
    if (PACT.droppedRetiredSetting) notes.push(`The saved file sets ${PACT.droppedRetiredSetting}, which the pact retired; the page dropped it, and a save does not write it.`);
    if (notes.length) setStatus(notes.join(' '), '');
  }
  // The canvas is the page; Settings and Export open from the head.
  $('export-close').replaceChildren(closeX('export'));
  editor = workflowEditor($('wf'), state, () => renderOutput(), {
    onBadgesChanged: updateActionBadges,
    mountShowGuide,
    onSkillsSync: () => { if (dialogOpen('skills')) renderSkillsDialog(); },
  });
  updateActionBadges();
  editor.show();
}

if (typeof document !== 'undefined') boot();
