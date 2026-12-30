// The parts Scriptorium builds (#262): tiers, sensitive, workflow, lenses,
// qualities (#273) and cost limits (#278). This module is their one source: the default data, the compiler
// that turns data into each part's text, and the builder's checks on it.
//
// build.mts imports it to check a builder file and to run the compiled parts
// through the installer's renderer, and bundles it into the builder page with
// builder/scriptorium.mjs (PACT-320). So the page and the check compile with
// the same code. It imports only the text helpers it shares with the renderer,
// and touches nothing: plain functions over plain data, safe in the page.
//
// The data, in a builder file (and in the page's state):
//   tiers:         [{ id, name, fits, plan, build, light? }]  1 to 6, lightest first; plan may be 'none', and light is LIGHT_CELL when absent
//   sensitive:     { items: [..], tier, plan, build }       the list Claude looks for, and the route it recommends; tier is a tier id
//   workflowGraph: { stages: [{ id, name, text, model: 'plan' | 'build' | 'owner', skipAt: [tier ids] }],
//                    offers: [{ id, stage, when, words, agents: [names], on, tiers? }],   tiers: [tier ids], only with when 'tiers'
//                    links:  [{ from, to, when, on }],        an empty when is the stage's default way on
//                    skills: [{ id, stage, skill, command?, mode: 'offered' | 'used', when, words, on, tiers? }],   optional
//                                                             a skill or command at a stage: offered to me, or used
//                    layout: { <node id>: { x, y } } }        the canvas's positions; compiles to nothing
//   playbooks:     [{ id, name, when, default, kind: 'coding' | 'general', skillPacks?, notes?, graph }]
//                                                           one per workflow, one of them the default; graph has workflowGraph's shape.
//                                                           notes is Markdown, compiled as it is below the stage table
//   lenses:        [{ agents: [names], label, asks }]       the roster, one row each
//   qualities:     [{ quality, measure, lenses: [names], enough?, enoughCosts?: [cost names] }]  a measure may be empty;
//                                                           enough is a level, enoughCosts the cost limits it answers to
//   costLimits:    [{ cost, counted, limit, atLimit }]      1 to 9 rows; an empty limit is the owner's judgment (#278)
//
// An offer with two agents is a pair; nothing else marks one. An offer on
// 'sensitive' runs on the sensitive route, once I take it.
//
// The compiled default of each part is the text between its marks in
// pact/rules.md, byte for byte; a builder test holds them together. The
// sensitive part has no mark there: it is the paragraph every workflow with
// the route carries (PACT-374).

import { AGENT_EFFORTS, AGENT_MODEL_RE, RETIRED_AGENTS, SENSITIVE_LEAD_RE, SENSITIVE_OWN, SKILL_COMMIT_RE, SKILL_PATHS_MAX, SKILL_REPO_RE, SKILL_SEGMENT_RE, choiceText, fillSensitive, listJoin, parseChoice, sensitiveParagraph, wrap } from '../gates/shared.mts';

export const PART_MARKS = Object.freeze(['moves', 'tiers', 'sensitive', 'workflow', 'lenses', 'qualities', 'cost-limits']);
// The tiers (#262): any number from 1 to TIERS_MAX, lightest first, each with
// an id the stages, offers and the route point at. A builder file from before
// carries three tiers with no ids; upgradeParts gives them these.
export const TIER_KEYS = Object.freeze(['quick', 'standard', 'thorough']);
export const TIERS_MAX = 6;
// A model and its effort, as the tables write them: "planning model, medium".
// The builder offers them as two dropdowns, the models from the person's Models
// list, which starts as MODEL_NAMES (#262 S19): the three roles, which each
// harness's rules map to its own models. A person adds names of
// their own, which render as written.
export const MODEL_NAMES = Object.freeze(['planning model', 'executor model', 'light model']);
// Claude Code's short names, which an agent file takes in lower case.
const CLAUDE_NAMES = Object.freeze(['Opus', 'Sonnet', 'Haiku', 'Fable']);
export const MODELS_CAP = 32;

/** Whether `m` is a model a table cell takes: a role, or one word of the gate's shape. */
export function modelOk(m) {
  return typeof m === 'string' && (MODEL_NAMES.includes(m) || AGENT_MODEL_RE.test(m));
}

/** A tier's or the route's cell taken apart, { model, effort, apps }, or null for any other text; `choiceText` writes it back. */
export function cellChoice(v) {
  const c = parseChoice(v, AGENT_EFFORTS);
  return c && modelOk(c.model) ? c : null;
}
export { choiceText };

/** Whether `v` is "<model>, <effort>", as a tier or the route takes it, with any harness's own effort in brackets (PACT-376). */
export const modelChoiceOk = v => cellChoice(v) !== null;

/** An agent's model line for a Models-list entry: a role's one word, a Claude Code short name in lower case, anything else as typed. */
export function agentModelOf(name) {
  if (MODEL_NAMES.includes(name)) return name.split(' ')[0];
  return CLAUDE_NAMES.includes(name) ? name.toLowerCase() : name;
}

/** The Models list's problems, as text: a list of 1 to MODELS_CAP models of the shape, none twice. */
export function modelsProblems(list) {
  if (!Array.isArray(list) || !list.length || list.length > MODELS_CAP) return [`the models list must hold 1 to ${MODELS_CAP} models`];
  const out = [];
  list.forEach((m, i) => {
    if (!modelOk(m)) out.push(`model ${i + 1} must be one word, with no space or line break, up to 128 characters`);
  });
  const lower = list.filter(m => typeof m === 'string').map(m => m.toLowerCase());
  if (new Set(lower).size !== lower.length) out.push('the models list names one model twice');
  return out;
}
export const STAGE_MODELS = Object.freeze(['plan', 'build', 'light', 'owner']);
// A tier's cells, in the tiers table's order.
export const TIER_CELLS = Object.freeze(['plan', 'build', 'light']);
// A tier's light effort when it sets none.
export const LIGHT_CELL = 'light model, low';
/** A tier's cell for a column: its light one is optional. */
export const tierCell = (t, key) => t[key] ?? (key === 'light' ? LIGHT_CELL : undefined);
// Each offer condition and the words it compiles to. 'words' compiles to the
// offer's own words, and 'tiers' to its tiers' names (tiersWords).
export const OFFER_WHENS = Object.freeze({
  'every-build': 'every build',
  tiers: '',
  sensitive: 'on the sensitive route',
  'sensitive-declined': "once, when the change matches the list and the sensitive route wasn't taken",
  words: '',
});
// Caps on the data, so no builder file can make a part too long to read.
export const PARTS_CAPS = Object.freeze({ moves: 12, stages: 12, offers: 40, links: 40, skills: 40, agents: 4, items: 20, lenses: 20, qualities: 16, costLimits: 9, measure: 160, line: 300, short: 60, layout: 400 });
// The ISO/IEC 25010:2023 qualities (#273): the names a project's own list takes, and the builder offers.
export const QUALITY_NAMES = Object.freeze(['Functional suitability', 'Performance efficiency', 'Compatibility', 'Interaction capability', 'Reliability', 'Security', 'Maintainability', 'Flexibility', 'Safety']);
// A skill node's two modes: offered (Claude offers it and takes its own pick) or used (Claude runs it).
export const SKILL_MODES = Object.freeze(['offered', 'used']);
export const PLAYBOOK_KINDS = Object.freeze(['coding', 'general']);
export const PLAYBOOK_CAPS = Object.freeze({ playbooks: 12, skillPacks: 12, cell: 180, bytes: 16384 });
const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;


// An owner stage: the agent's part, said once for every table cell.
const OWNER_CELL = 'you prepare and carry it out';
// Publish names what gets prepared; the rules say nothing about confirming a post.
const PUBLISH_CELL = 'final copy, visual and time to post';

const DEFAULT_WORKFLOW_GRAPH = {
  stages: [
    { id: 'plan', name: 'Plan', text: 'Kind, size and risk; a tier proposed.', model: 'plan', skipAt: [] },
    { id: 'design', name: 'Design', text: 'The spec: intent, unhappy paths, decisions.', model: 'plan', skipAt: ['quick'] },
    { id: 'build', name: 'Build', text: 'Test-first; tests and gates decide.', model: 'build', skipAt: [] },
    { id: 'test', name: 'Test', text: 'Each claim checked against the ask.', model: 'build', skipAt: [] },
    { id: 'deploy', name: 'Deploy', text: 'Get it ready: checks green, what changed, and how to undo it. Then you ship it, as far as the project lets a session, and check that it landed.', model: 'owner', skipAt: [] },
    { id: 'maintain', name: 'Maintain', text: 'What escaped, and what to change.', model: 'plan', skipAt: [] },
  ],
  offers: [
    { id: 'design-spec-pair', stage: 'design', when: 'tiers', tiers: ['standard', 'thorough'], words: '', agents: ['executability-lens', 'unstated-lens'], on: true },
    { id: 'design-security-pair', stage: 'design', when: 'sensitive', words: '', agents: ['adversarial-lens', 'data-lens'], on: true },
    { id: 'test-qa-pair', stage: 'test', when: 'every-build', words: '', agents: ['behaviour-lens', 'integrity-lens'], on: true },
    { id: 'test-standards-pair', stage: 'test', when: 'tiers', tiers: ['standard', 'thorough'], words: '', agents: ['conventions-lens', 'reader-lens'], on: true },
    { id: 'test-security-pair', stage: 'test', when: 'sensitive', words: '', agents: ['adversarial-lens', 'data-lens'], on: true },
    { id: 'test-security-backstop', stage: 'test', when: 'sensitive-declined', words: '', agents: ['adversarial-lens', 'data-lens'], on: true },
  ],
  links: [
    { from: 'plan', to: 'design', when: '', on: true },
    { from: 'design', to: 'build', when: '', on: true },
    { from: 'build', to: 'test', when: '', on: true },
    { from: 'test', to: 'deploy', when: '', on: true },
    { from: 'deploy', to: 'maintain', when: '', on: true },
    { from: 'test', to: 'build', when: 'a claim fails', on: true },
    { from: 'test', to: 'design', when: 'the intent has changed', on: true },
    { from: 'maintain', to: 'plan', when: 'a new change starts', on: true },
  ],
  layout: {},
};

const SOCIAL_MEDIA_GRAPH = {
  stages: [
    {
      id: 'brief-and-angle',
      name: 'Brief & Angle',
      text: 'Define audience, platform (LinkedIn/X/Instagram), goal, hook, and target keywords.',
      model: 'plan',
      skipAt: [],
      cells: { quick: 'inline in session', standard: 'short brief + target keywords', thorough: 'structured brief, platform variants & keyword plan' },
      sensitiveText: 'verify claims, disclosures & privacy before drafting',
    },
    {
      id: 'draft-and-visual',
      name: 'Draft & Visual',
      text: 'Write copy variants and create an HTML/SVG visual card or carousel.',
      model: 'build',
      skipAt: [],
      cells: { quick: 'copy draft + visual direction inline', standard: 'copy variants + HTML/SVG visual card or carousel', thorough: 'copy variants + responsive visual card/carousel' },
      sensitiveText: 'check copy and visuals hold no private data or unverified claims',
    },
    {
      id: 'polish-and-check',
      name: 'Polish & Check',
      text: 'Strip AI prose tells and verify claims, links, alt-text, and hashtags.',
      model: 'build',
      skipAt: [],
      cells: { quick: 'tighten copy, strip AI tells, check links & alt-text', standard: 'full prose polish + verify claims, links, alt-text & hashtags', thorough: 'full prose polish, verification & clear-read check' },
      sensitiveText: 'verify disclosures, claims & private details removed',
    },
    {
      id: 'publish',
      name: 'Publish',
      text: 'The final copy, the visual and a time to post. It goes out through a posting tool, or is handed over ready to paste.',
      model: 'owner',
      skipAt: [],
      cells: { quick: PUBLISH_CELL, standard: PUBLISH_CELL, thorough: `${PUBLISH_CELL}, with follow-up metrics checklist` },
      sensitiveText: `${PUBLISH_CELL}, with final disclosure & privacy check`,
    },
  ],
  offers: [
    { id: 'polish-reader', stage: 'polish-and-check', when: 'words', words: 'every post, when prose, hooks, or captions need a clear read', agents: ['reader-lens'], on: true },
    { id: 'polish-security-pair', stage: 'polish-and-check', when: 'sensitive', words: '', agents: ['adversarial-lens', 'data-lens'], on: true },
    { id: 'polish-security-backstop', stage: 'polish-and-check', when: 'sensitive-declined', words: '', agents: ['adversarial-lens', 'data-lens'], on: true },
  ],
  links: [
    { from: 'brief-and-angle', to: 'draft-and-visual', when: '', on: true },
    { from: 'draft-and-visual', to: 'polish-and-check', when: '', on: true },
    { from: 'polish-and-check', to: 'publish', when: '', on: true },
    { from: 'draft-and-visual', to: 'brief-and-angle', when: 'the angle changes', on: true },
    { from: 'polish-and-check', to: 'draft-and-visual', when: 'copy or visual needs rework', on: true },
    { from: 'publish', to: 'brief-and-angle', when: 'starting the next post', on: true },
  ],
  skills: [
    { id: 'brief-social', stage: 'brief-and-angle', skill: 'social', mode: 'used', when: 'words', words: 'platform formats, hooks & distribution', on: true },
    { id: 'brief-seo', stage: 'brief-and-angle', skill: 'seo-audit', mode: 'offered', when: 'words', words: 'keyword alignment & discoverability', on: true },
    { id: 'draft-copywriting', stage: 'draft-and-visual', skill: 'copywriting', mode: 'used', when: 'words', words: 'conversion framing, hooks & CTA', on: true },
    { id: 'draft-social', stage: 'draft-and-visual', skill: 'social', mode: 'used', when: 'words', words: 'platform fit', on: true },
    { id: 'draft-impeccable', stage: 'draft-and-visual', skill: 'impeccable', mode: 'offered', when: 'words', words: 'typography & layout craft for social cards', on: true },
    { id: 'polish-humanizer', stage: 'polish-and-check', skill: 'humanizer', mode: 'used', when: 'words', words: 'strip AI prose tells from copy (pair with /pact:banish on drafted files)', on: true },
    { id: 'polish-banish', stage: 'polish-and-check', skill: '/pact:banish', mode: 'offered', when: 'words', words: 'trim padded copy in drafted post files (commands/pact/banish.md or pact-banish)', on: true },
  ],
  layout: {},
};

const WEBSITE_GRAPH = {
  stages: [
    {
      id: 'design',
      name: 'Design',
      text: "Who it's for, what must not change, and a direction. Then, if the look changes, a sketch with its real text, before any page code.",
      model: 'plan',
      skipAt: [],
      cells: { quick: 'one line in chat; the section sketched if its look changes', standard: 'short brief, 2 or 3 directions; the changed page or section sketched, desktop and phone', thorough: 'as Standard, for the whole site or a new look, plus an inner page' },
      sensitiveText: 'use Software Delivery for that part',
    },
    {
      id: 'build',
      name: 'Build',
      text: "The sketch, in the site's own stack, with its words and metadata.",
      model: 'build',
      skipAt: [],
      cells: { quick: 'the section', standard: 'the page or section', thorough: 'the whole site or new look' },
      sensitiveText: 'use Software Delivery for that part',
    },
    {
      id: 'check',
      name: 'Check',
      text: 'The built site, never the development server, against the sketch and the ask. When a form, analytics, a tracker or an embed changes: what the page collects, where it goes, and that the privacy page is still true.',
      model: 'build',
      skipAt: [],
      cells: { quick: 'the section, phone and desktop', standard: 'the pages touched: hover, focus, motion, phone and desktop, Safari and Firefox', thorough: 'as Standard, on every page' },
      sensitiveText: 'use Software Delivery for that part',
    },
    {
      id: 'ship',
      name: 'Ship',
      text: 'Get it ready: checks green, a preview to look at, and how to undo it. Then you ship it and look at the live site.',
      model: 'owner',
      skipAt: [],
      cells: { quick: OWNER_CELL, standard: OWNER_CELL, thorough: OWNER_CELL },
      sensitiveText: 'use Software Delivery for that part',
    },
  ],
  offers: [
    { id: 'check-behaviour', stage: 'check', when: 'every-build', words: '', agents: ['behaviour-lens'], on: true },
    { id: 'check-integrity', stage: 'check', when: 'tiers', tiers: ['standard', 'thorough'], words: '', agents: ['integrity-lens'], on: true },
    { id: 'check-security-backstop', stage: 'check', when: 'sensitive-declined', words: '', agents: ['adversarial-lens', 'data-lens'], on: true },
  ],
  links: [
    { from: 'design', to: 'build', when: '', on: true },
    { from: 'build', to: 'check', when: '', on: true },
    { from: 'check', to: 'ship', when: '', on: true },
    { from: 'build', to: 'design', when: 'the look has to change', on: true },
    { from: 'check', to: 'design', when: 'the look has to change', on: true },
    { from: 'check', to: 'build', when: 'a check fails', on: true },
    { from: 'ship', to: 'design', when: 'a new change starts', on: true },
  ],
  skills: [
    { id: 'design-shape', stage: 'design', skill: 'impeccable', command: 'shape', mode: 'used', when: 'tiers', tiers: ['standard', 'thorough'], on: true },
    { id: 'design-grilling', stage: 'design', skill: 'grilling', mode: 'offered', when: 'words', words: 'when the brief is vague', on: true },
    { id: 'design-sketch', stage: 'design', skill: 'impeccable', mode: 'used', when: 'words', words: 'when there is a sketch', on: true },
    { id: 'build-impeccable', stage: 'build', skill: 'impeccable', mode: 'used', when: 'words', words: 'at every tier', on: true },
    { id: 'build-humanizer', stage: 'build', skill: 'humanizer', mode: 'used', when: 'words', words: 'on changed copy', on: true },
    { id: 'build-seo', stage: 'build', skill: 'seo-audit', mode: 'offered', when: 'words', words: 'when titles, descriptions or addresses change', on: true },
    { id: 'build-document', stage: 'build', skill: 'impeccable', command: 'document', mode: 'offered', when: 'words', words: 'after the look changes', on: true },
    { id: 'check-critique', stage: 'check', skill: 'impeccable', command: 'critique', mode: 'used', when: 'words', words: 'standard and above, run by a subagent', on: true },
    { id: 'check-audit', stage: 'check', skill: 'impeccable', command: 'audit', mode: 'used', when: 'words', words: 'at every tier', on: true },
    { id: 'check-browser', stage: 'check', skill: 'browser-testing-with-devtools', mode: 'offered', when: 'words', words: 'when a check needs a real browser', on: true },
    { id: 'ship-pr', stage: 'ship', skill: 'pr', mode: 'used', when: 'words', words: 'when the site ships by pull request', on: true },
  ],
  layout: {},
};

const SD_ROUTE = 'use Software Delivery for that part';
const LIVE_CELL = "you prepare it; it goes live on the writer's yes";

const ARTICLE_GRAPH = {
  stages: [
    {
      id: 'listen',
      name: 'Listen',
      text: 'What the writer wants to say, to whom, what someone who disagrees would tell them, and the sources they start from. How they sound comes from their own words.',
      model: 'plan',
      skipAt: [],
      cells: { quick: 'what they already said', standard: 'the questions below that they have not answered', thorough: 'as Standard, plus what they have said on it before' },
      sensitiveText: SD_ROUTE,
    },
    {
      id: 'outline',
      name: 'Outline',
      text: 'The point, one idea per section, the example that carries it, the source for each claim, and where a picture helps. One phone screen, and the writer sees it before the draft. For a piece that exists: what stays, and what would go.',
      model: 'plan',
      skipAt: ['quick'],
      cells: { standard: 'one phone screen, each claim with a source you read', thorough: "as Standard, plus what each source can't show" },
      sensitiveText: SD_ROUTE,
    },
    {
      id: 'draft',
      name: 'Draft',
      text: "The whole text in the writer's voice. Check its structure, then its sentences, then its claims against their sources, then the page, all before the writer reads it.",
      model: 'build',
      skipAt: [],
      cells: { quick: 'the passage, and its claims checked', standard: 'the article, each claim checked by a fresh agent', thorough: 'as Standard, for a long piece or one with many sources' },
      sensitiveText: SD_ROUTE,
    },
    {
      id: 'react',
      name: 'React',
      text: 'The writer reads the whole page and says what bothers them. Fix it here, as "When the writer has comments" says, until they say it is right.',
      model: 'build',
      skipAt: [],
      cells: { quick: 'the passage, in its place on the page', standard: 'the real page, phone and desktop', thorough: 'as Standard' },
      sensitiveText: SD_ROUTE,
    },
    {
      id: 'publish',
      name: 'Publish',
      text: 'Once the text is settled: title, description, sharing picture, then any translation, then any recording. Check again for private details. Ask the writer before this article goes live.',
      model: 'owner',
      skipAt: [],
      cells: { quick: LIVE_CELL, standard: LIVE_CELL, thorough: `${LIVE_CELL}, each language read by someone who speaks it` },
      sensitiveText: SD_ROUTE,
    },
  ],
  offers: [
    { id: 'draft-reader', stage: 'draft', when: 'words', words: 'every full draft, after its last edit', agents: ['reader-lens'], on: true },
    { id: 'draft-security-backstop', stage: 'draft', when: 'sensitive-declined', words: '', agents: ['adversarial-lens', 'data-lens'], on: true },
    { id: 'react-reader', stage: 'react', when: 'words', words: 'several comments fixed at once, after the last edit', agents: ['reader-lens'], on: true },
  ],
  links: [
    { from: 'listen', to: 'outline', when: '', on: true },
    { from: 'outline', to: 'draft', when: '', on: true },
    { from: 'draft', to: 'react', when: '', on: true },
    { from: 'react', to: 'publish', when: '', on: true },
    { from: 'outline', to: 'listen', when: "the point or the example doesn't hold", on: true },
    { from: 'draft', to: 'outline', when: "a source doesn't hold and the point rests on it", on: true },
    { from: 'react', to: 'outline', when: 'the writer says the point itself has changed', on: true },
    { from: 'publish', to: 'react', when: 'the text changes after this; then redo its translations and recordings', on: true },
    { from: 'publish', to: 'listen', when: 'the next article starts', on: true },
  ],
  skills: [
    { id: 'listen-interview', stage: 'listen', skill: 'cw-interview', mode: 'offered', when: 'words', words: "when the writer has an idea but hasn't talked it through", on: true },
    { id: 'outline-outline', stage: 'outline', skill: 'cw-outline', mode: 'offered', when: 'words', words: 'when the order is unclear', on: true },
    { id: 'outline-shape', stage: 'outline', skill: 'impeccable', command: 'shape', mode: 'offered', when: 'words', words: "when it isn't clear where a picture or pull quote goes", on: true },
    { id: 'draft-draft', stage: 'draft', skill: 'cw-draft', mode: 'offered', when: 'words', words: 'when there is no draft yet', on: true },
    { id: 'draft-dev-edit', stage: 'draft', skill: 'cw-dev-edit', mode: 'used', when: 'words', words: 'on every full draft, before its sentences', on: true },
    { id: 'draft-humanizer', stage: 'draft', skill: 'humanizer', mode: 'used', when: 'words', words: "on the text you wrote, never on the writer's own sentences", on: true },
    { id: 'draft-polish', stage: 'draft', skill: 'impeccable', command: 'polish', mode: 'used', when: 'words', words: 'on the first real page, once the words are checked', on: true },
    { id: 'draft-layout', stage: 'draft', skill: 'impeccable', command: 'layout', mode: 'offered', when: 'words', words: 'when order or spacing looks wrong', on: true },
    { id: 'draft-typeset', stage: 'draft', skill: 'impeccable', command: 'typeset', mode: 'offered', when: 'words', words: 'when type size or line length looks wrong', on: true },
    { id: 'draft-adapt', stage: 'draft', skill: 'impeccable', command: 'adapt', mode: 'offered', when: 'words', words: 'when something breaks on a phone', on: true },
    { id: 'react-dev-edit', stage: 'react', skill: 'cw-dev-edit', mode: 'used', when: 'words', words: 'on several comments: the whole page, before the fix', on: true },
    { id: 'react-line-edit', stage: 'react', skill: 'cw-line-edit', mode: 'used', when: 'words', words: 'on several comments: the passages that changed', on: true },
    { id: 'react-ai-check', stage: 'react', skill: 'cw-ai-check', mode: 'used', when: 'words', words: 'on several comments, last: the text against its sources', on: true },
    { id: 'react-humanizer', stage: 'react', skill: 'humanizer', mode: 'used', when: 'words', words: "on several comments, when `cw-line-edit` isn't installed: the passages that changed", on: true },
    { id: 'react-final-pass', stage: 'react', skill: 'cw-final-pass', mode: 'offered', when: 'words', words: 'when the writer says it is right; what it finds goes to them, not into the text', on: true },
    { id: 'publish-seo', stage: 'publish', skill: 'seo-audit', mode: 'offered', when: 'words', words: 'for the title and description', on: true },
    { id: 'publish-pr', stage: 'publish', skill: 'pr', mode: 'used', when: 'words', words: 'when the site ships by pull request', on: true },
  ],
  layout: {},
};

const ARTICLE_NOTES = [
  '## Start from what the article says',
  '',
  '"The writer" is the person whose name goes on the article; "you" are the agent.',
  'Start from their point, in their voice. A guide, a skill or the layout file',
  '(`~/.pact/references/article-layout.md`) is for looking up what to do when',
  "something isn't working, never a reason to change what works. The failure this",
  "prevents: an agent swapped an opening that made the writer's point for a story,",
  'because guides like stories.',
  '',
  '## Listen: the questions',
  '',
  'Ask one at a time, all before the outline, and skip any they have answered:',
  '',
  '1. What are you starting from: sources, notes, an older piece?',
  '2. What do you want to say, and to whom?',
  '3. What would someone who disagrees tell you?',
  '4. What should a reader do or feel at the end?',
  '5. What must stay private?',
  '',
  'Learn how they sound from what they said or wrote themselves; a text an agent',
  'drafted is no sample. If they want a page on their voice, keep it private and',
  "out of the article's repository.",
  '',
  '## Whose words win',
  '',
  "- **The writer's own sentence stays,** even when a lens or a skill would change",
  '  it. Offer the change, and say what it does for the reader.',
  "- **A fact is the exception.** When a source doesn't support their line, say so",
  '  and offer one it does.',
  '- **Their life, work and opinions** go in only if they said it.',
  '- **Keep one list,** outside the article: their sentences, the points they',
  '  settled, and each thought you added. Give it to every skill and agent that',
  '  edits, check it after every edit, and show the writer what you added.',
  "- **Cut your own line** when this reader doesn't need it. When it is theirs,",
  '  offer the cut.',
  '- **Examples** are everyday things, from the writer where you can.',
  '',
  '## A piece that already exists',
  '',
  "- Name what isn't working for the reader, change that, and leave the rest.",
  '- Before you cut a part, ask the writer: "These parts would go. Do you want to',
  '  keep any?" A list of cuts in a report is not asking.',
  '- Use the pictures they have before you make one.',
  '',
  '## Claims',
  '',
  "- Read the whole source, not its abstract or a summary. When you can't open it,",
  '  or a correction to it, leave the claim out and tell the writer. When the line is',
  '  theirs, offer the cut.',
  '- Before you write that nobody has covered an idea, search for it by its general',
  '  name too, the one people outside this field use.',
  "- A fresh agent that didn't write the text checks each claim against its source.",
  '  Where the app has no subagents, a new session does it. After comments, it',
  '  checks the claims that changed.',
  '',
  '## Before the writer reads it',
  '',
  '- Give a fresh agent only the opening, and ask what the piece will say. If it',
  "  can't tell, fix the opening.",
  "- Look at the real page on a phone and a desktop. One browser is enough: a page's",
  '  design has its own checks, in the Website playbook. With no page, use a preview,',
  '  or the document they will send.',
  "- When a part isn't working (the opening, a long section, a picture, a pull",
  '  quote, the ending), look it up in `~/.pact/references/article-layout.md`.',
  '',
  '## When the writer has comments',
  '',
  "Once they have read a full draft, a comment is a correction: the stages don't",
  'start again, unless the writer says the point itself has changed.',
  '',
  '- **Several comments,** one that needs more than a few agreed words, or a new',
  '  passage in a finished piece: this is what the table calls several comments.',
  '  Read all of them, then the whole page, before you change anything. Fix them as',
  '  one piece, with the joins around each change. Edit the sentences that changed,',
  '  check their claims, and read the whole page again. Then answer each comment:',
  "  what changed, or why it didn't.",
  '- **A small fix:** agree the exact words with the writer first and put them in as',
  '  agreed. Check the claim if there is one, and look for leftovers of the old',
  '  wording. A skill may report on agreed words, never change them.',
  "- **They needn't know the technical word.** The layout file's last table goes",
  '  from what they say, such as "I got lost", to what to look for.',
  '',
  '## With the skills',
  '',
  "- **Used means run it.** Reading its rules doesn't count. When one isn't",
  '  installed, do that step yourself, in the same place, and say so in one line.',
  "- Pass on the answers you have, so the writer isn't asked twice, and show them",
  '  what a skill changed.',
  "- Words come first, then the look. Keep `impeccable`'s `clarify` and `distill`",
  '  commands off the article: they rewrite its text.',
  "- The page's own design goes through the Website playbook, and a post about the",
  '  article through Social Media Post.',
].join('\n');

export const DEFAULT_PARTS = Object.freeze({
  // The moves (#262): my practices, upheld at all times. Each is a lead-in and its text, one paragraph.
  moves: [
    { lead: 'Sense the work', text: "What kind of work is it, how big, how risky, and do we know enough to plan it? Size sets how much checking it needs. A target we can know gets a plan; an unknown one gets a search for existing solutions, then an experiment. Before we add, we look for what can go: what the change leaves dead, stubbed or done twice goes first, and the new work builds on what is left. A bug is reproduced and traced to its start before anyone fixes it. We both bring judgment here: when the work looks risky, either of us says so in one line before it starts, with what we'd do instead." },
    { lead: 'Think before doing', text: 'We get the intent clear enough to defend: what it is for, how it can go wrong, and why each decision is right. Rules, numbers and latest words serve that intent; none of them outranks it. When we take a risky route, we mitigate it within our qualities and cost limits. A correction is something to weigh, not a cue to swing the other way. A lesson learned twice goes into structure where structure can hold it: a check, a type, a script. Then the structure is the whole fix: the instruction it replaces goes, and none is added beside it. A lesson that needs judgment stays in words, made plain and shown with the failure it prevents.' },
    { lead: 'Checkpoint the seams', text: "Where work is handed on or decided, anything costly gets a checkpoint. The harder a step is to undo, the more care its checkpoint takes." },
    { lead: 'Stay the owner', text: 'I own a result when I can verify it, reconstruct why it is right, and know when to stop it. Checks that could have failed are the evidence.' },
  ],
  tiers: [
    { id: 'quick', name: 'Quick', fits: 'Small, one session, no plan needed', plan: 'none', build: 'planning model, low' },
    { id: 'standard', name: 'Standard', fits: 'Needs a short spec', plan: 'planning model, medium', build: 'executor model, medium' },
    { id: 'thorough', name: 'Thorough', fits: 'Too big for one session, or risky; cut into tickets, each its own session', plan: 'planning model, high', build: 'executor model, medium' },
  ],
  sensitive: { items: [...SENSITIVE_OWN.items], tier: 'thorough', plan: SENSITIVE_OWN.plan, build: SENSITIVE_OWN.build },
  workflowGraph: DEFAULT_WORKFLOW_GRAPH,
  playbooks: [
    {
      id: 'software-delivery',
      name: 'Software Delivery',
      when: 'Code changes, specs, fixes, refactors, docs, or tests',
      default: true,
      kind: 'coding',
      graph: DEFAULT_WORKFLOW_GRAPH,
    },
    {
      id: 'social-media-post',
      name: 'Social Media Post',
      when: 'Social posts, threads, carousels, and visual copy',
      default: false,
      kind: 'general',
      skillPacks: [
        'coreyhaines31/marketingskills (`social`, `copywriting`, `seo-audit`)',
        'pbakaus/impeccable (`impeccable`)',
        '`humanizer` (optional external prose-polish skill; fall back to manual AI prose-tell cleanup when absent)',
      ],
      graph: SOCIAL_MEDIA_GRAPH,
    },
    {
      id: 'website',
      name: 'Website',
      when: 'Designing or redesigning a website, page or section, with its copy and metadata; not app screens or bugs',
      default: false,
      kind: 'general',
      skillPacks: [
        'pbakaus/impeccable (`impeccable`)',
        '`humanizer` (optional)',
        'coreyhaines31/marketingskills (`seo-audit`, optional)',
      ],
      graph: WEBSITE_GRAPH,
    },
    {
      id: 'article',
      name: 'Article',
      when: "An article, essay or longer blog post under its writer's name, new or reworked; not social posts, sales pages or documentation",
      default: false,
      kind: 'general',
      skillPacks: [
        'EveryInc/compound-writing (`cw-interview`, `cw-outline`, `cw-draft`, `cw-dev-edit`, `cw-line-edit`, `cw-ai-check`, `cw-final-pass`, optional)',
        '`humanizer` (optional)',
        'pbakaus/impeccable (`impeccable`, optional)',
        'coreyhaines31/marketingskills (`seo-audit`, optional)',
      ],
      notes: ARTICLE_NOTES,
      graph: ARTICLE_GRAPH,
    },
  ],
  lenses: [
    { agents: ['behaviour-lens', 'integrity-lens'], label: 'the QA pair', asks: 'Does the change do what was asked? Can the tests behind the pass actually fail, and does each one earn its place?' },
    { agents: ['executability-lens', 'unstated-lens'], label: 'the spec pair', asks: 'Would the spec, built as written, run end to end? What need did nobody write down?' },
    { agents: ['conventions-lens', 'reader-lens'], label: 'the standards pair', asks: "Does the diff keep the repo's written rules? Can the next reader act on what it says?" },
    { agents: ['adversarial-lens', 'data-lens'], label: 'the security pair', asks: 'Which attack paths does no control stop? Where can the data leak?' },
  ],
  qualities: [
    { quality: 'Functional suitability', measure: 'the acceptance claims', lenses: ['behaviour-lens', 'integrity-lens', 'unstated-lens'], enoughCosts: ['Tests added', 'Follow-up issues'] },
    { quality: 'Performance efficiency', measure: 'a budget: time, memory, size', lenses: ['behaviour-lens'] },
    { quality: 'Reliability', measure: 'a failure, and the recovery accepted', lenses: ['behaviour-lens'] },
    { quality: 'Compatibility', measure: 'named interfaces that stay stable: formats, flags, config keys, APIs', lenses: ['conventions-lens'] },
    { quality: 'Interaction capability', measure: 'a task a new user completes', lenses: ['reader-lens', 'behaviour-lens'] },
    { quality: 'Security', measure: 'an ASVS 5.0 level or chapters', lenses: ['adversarial-lens', 'data-lens'], enoughCosts: ['Hardening', 'Follow-up issues'] },
    { quality: 'Maintainability', measure: "the repo's written rules", lenses: ['conventions-lens', 'reader-lens'] },
    { quality: 'Flexibility', measure: 'the environments it must install and run on', lenses: ['executability-lens', 'behaviour-lens'] },
    { quality: 'Safety', measure: 'the risky actions, the warning, the safe state on failure', lenses: ['executability-lens'] },
  ],
  // The cost limits (#278): what the work may spend to reach the qualities, and what happens at each limit.
  costLimits: [
    { cost: 'Tests added', counted: 'Tests that earn no claim: none backs one, it repeats one that already does, or it pins how the work is done rather than what it does', limit: '0', atLimit: "Each one becomes a trade-off for me: the test, what it adds beyond the claim's own test, and its upkeep" },
    { cost: 'Hardening', counted: 'Guards the rule "A guard names its attacker" leaves out', limit: '0', atLimit: 'Reported as a note; never built unasked' },
    { cost: 'Follow-up issues', counted: 'Issues filed from one review, each naming its trigger: an event or step that must not happen before it lands; one with no trigger counts as past the limit', limit: '2', atLimit: "The rest listed as notes in the review's record" },
    { cost: 'Lens pairs', counted: 'Lens pairs run in one review round; a lens offered alone counts as a pair', limit: '2', atLimit: 'The next pair becomes a trade-off for me: which pair it would replace, and what it would check' },
    { cost: 'Review rounds', counted: 'Review rounds at one stage, a spec or Test, follow-ups included; a ticket cut from an approved spec gets no spec round of its own', limit: '2, the second declared final', atLimit: "A new low is noted in the review's record or filed; a new medium becomes a trade-off for me; a high security finding is an offer to me to reopen the stage" },
  ],
});

/** A deep copy of plain data. */
export function copyParts(p) {
  return JSON.parse(JSON.stringify(p));
}

/**
 * A builder file from before tiers took ids (#262), brought up to date in
 * place: three tiers with no ids take TIER_KEYS, and the retired conditions
 * "standard and above" and "thorough only" become their tiers. Anything else
 * is left for partsProblems to judge.
 * @param {{ hasPlaybooks?: boolean }} [opts]
 */
export function upgradeParts(p, opts = {}) {
  if (Array.isArray(p.tiers) && p.tiers.length === TIER_KEYS.length && p.tiers.every(t => isObj(t) && !Object.hasOwn(t, 'id'))) p.tiers = p.tiers.map((t, i) => ({ id: TIER_KEYS[i], ...t }));
  const old = { 'standard-up': ['standard', 'thorough'], thorough: ['thorough'] };
  const upgradeGraph = g => {
    if (!isObj(g)) return;
    for (const o of [...(Array.isArray(g.offers) ? g.offers : []), ...(Array.isArray(g.skills) ? g.skills : [])])
      if (isObj(o) && Object.hasOwn(old, o.when)) {
        o.tiers = [...old[o.when]];
        o.when = 'tiers';
      }
  };
  upgradeGraph(p.workflowGraph);
  if (Array.isArray(p.playbooks)) for (const pb of p.playbooks) if (isObj(pb)) upgradeGraph(pb.graph);
  const hasPlaybooks = Object.hasOwn(opts, 'hasPlaybooks') ? Boolean(opts.hasPlaybooks) : Array.isArray(p.playbooks) && p.playbooks !== DEFAULT_PARTS.playbooks;
  if (!hasPlaybooks || !Array.isArray(p.playbooks)) {
    const def = copyParts(DEFAULT_PARTS.playbooks[0]);
    if (isObj(p.workflowGraph)) def.graph = p.workflowGraph;
    p.playbooks = [def, ...copyParts(DEFAULT_PARTS.playbooks.slice(1))];
  } else {
    for (const pb of p.playbooks) if (isObj(pb) && !Object.hasOwn(pb, 'kind')) pb.kind = pb.id === 'social-media-post' ? 'general' : 'coding';
    const def = p.playbooks.find(pb => isObj(pb) && pb.default) || p.playbooks[0];
    if (isObj(def) && isObj(def.graph)) p.workflowGraph = def.graph;
  }
  reconcileTiers(p);
  // A builder file from before the cost limits (#278) has none: it takes the default.
  if (!Object.hasOwn(p, 'costLimits')) p.costLimits = copyParts(DEFAULT_PARTS.costLimits);
  return p;
}


/**
 * Takes every retired agent's name out of `p`, in place: the lens offers, the
 * lens rows and the qualities' lens lists. An offer or row left with no agent
 * goes. When the name leaves a spec pair that holds executability-lens, that
 * pair takes unstated-lens in its place, and a separate offer of unstated-lens
 * alone at the same stage goes, as the pact's own Design row reads (#302).
 * Returns true when anything was taken out.
 */
export function dropRetired(p) {
  let dropped = false;
  const SPEC = 'executability-lens';
  const SECOND = 'unstated-lens';
  // Drops the retired names from `xs`; a list that held one and also holds SPEC takes SECOND in its place.
  const clean = xs => {
    if (!Array.isArray(xs)) return xs;
    const keep = xs.filter(a => !RETIRED_AGENTS.includes(a));
    if (keep.length === xs.length) return xs;
    dropped = true;
    if (keep.includes(SPEC) && !keep.includes(SECOND)) keep.push(SECOND);
    return keep;
  };
  const cleanGraph = g => {
    if (!isObj(g) || !Array.isArray(g.offers)) return;
    const pairStages = new Set();
    for (const o of g.offers) {
      if (!isObj(o)) continue;
      const before = Array.isArray(o.agents) ? o.agents.length : 0;
      o.agents = clean(o.agents);
      if (Array.isArray(o.agents) && o.agents.length > 0 && before && o.agents.includes(SPEC) && o.agents.includes(SECOND)) pairStages.add(o.stage);
    }
    // A separate offer of the second lens alone goes only when the pair at its stage now covers it: the same condition and tiers.
    const same = (a, b) => a.when === b.when && JSON.stringify(a.tiers ?? null) === JSON.stringify(b.tiers ?? null);
    const covered = o => g.offers.some(q => isObj(q) && q !== o && q.stage === o.stage && Array.isArray(q.agents) && q.agents.includes(SPEC) && q.agents.includes(SECOND) && same(q, o));
    g.offers = g.offers.filter(o => !isObj(o) || !Array.isArray(o.agents) || (o.agents.length && !(o.agents.length === 1 && o.agents[0] === SECOND && dropped && pairStages.has(o.stage) && covered(o))));
  };
  cleanGraph(p.workflowGraph);
  if (Array.isArray(p.playbooks)) for (const pb of p.playbooks) if (isObj(pb) && pb.graph !== p.workflowGraph) cleanGraph(pb.graph);
  if (Array.isArray(p.lenses)) {
    for (const r of p.lenses) if (isObj(r)) r.agents = clean(r.agents);
    p.lenses = p.lenses.filter(r => !isObj(r) || !Array.isArray(r.agents) || r.agents.length);
  }
  if (Array.isArray(p.qualities)) for (const q of p.qualities) if (isObj(q)) q.lenses = clean(q.lenses);
  return dropped;
}

/**
 * The parts made to agree with their tiers, in place: a stage skips only
 * tiers that exist, an offer or a skill at tiers keeps those that exist, or
 * else takes the heaviest, and the route's tier, when gone, is the heaviest.
 * Run after a tier is removed, or after tiers and a workflow from different
 * sources meet, such as a preset's tiers taken without its workflow.
 */
export function reconcileTiers(p) {
  if (!Array.isArray(p.tiers) || !p.tiers.length) return p;
  const ids = p.tiers.map(t => (isObj(t) ? t.id : undefined));
  const heaviest = ids[ids.length - 1];
  const syncGraph = g => {
    if (!isObj(g)) return;
    for (const st of Array.isArray(g.stages) ? g.stages : []) {
      if (!isObj(st)) continue;
      if (Array.isArray(st.skipAt)) st.skipAt = st.skipAt.filter(k => ids.includes(k));
      if (isObj(st.cells)) for (const k of Object.keys(st.cells)) if (!ids.includes(k)) delete st.cells[k];
    }
    for (const o of [...(Array.isArray(g.offers) ? g.offers : []), ...(Array.isArray(g.skills) ? g.skills : [])])
      if (isObj(o) && o.when === 'tiers' && Array.isArray(o.tiers)) {
        o.tiers = o.tiers.filter(k => ids.includes(k));
        if (!o.tiers.length) o.tiers = [heaviest];
      }
  };
  syncGraph(p.workflowGraph);
  if (Array.isArray(p.playbooks)) for (const pb of p.playbooks) if (isObj(pb) && pb.graph !== p.workflowGraph) syncGraph(pb.graph);
  if (isObj(p.sensitive) && !ids.includes(p.sensitive.tier)) p.sensitive.tier = heaviest;
  return p;
}

/**
 * An offer's tiers in words, lightest first: "standard and above" when they
 * run from one tier to the heaviest, "thorough only" for the heaviest alone,
 * "at every tier" for all of them, and otherwise "at quick and thorough".
 */
export function tiersWords(p, ids) {
  const names = p.tiers.map(t => t.name.toLowerCase());
  const at = p.tiers.map((t, i) => (ids.includes(t.id) ? i : -1)).filter(i => i >= 0);
  const last = p.tiers.length - 1;
  if (at.length === p.tiers.length) return 'at every tier';
  if (at.length === 1 && at[0] === last && last > 0) return `${names[last]} only`;
  if (at.length > 1 && at[at.length - 1] === last && at.length === last - at[0] + 1 && at[0] > 0) return `${names[at[0]]} and above`;
  return `at ${listJoin(at.map(i => names[i]))}`;
}

const tick = n => `\`${n}\``;
/** A table row from its cells: an empty cell is one space between its bars. */
const row = cells => `|${cells.map(c => (c ? ` ${c} ` : ' ')).join('|')}|`;
const rule = n => row(Array.from({ length: n }, () => '---'));

// The line under the moves (#464 T4). It says what Claude does, so it is no move of mine and no entry in the moves data.
export const NUDGE_LINE = '**Nudge once.** When a move seems to drop, mention it once, lightly, as an offer I can take or leave in a second. Then carry on with what I chose.';

export /** The moves: each a bullet with its lead-in in bold, its text wrapped under it; then the line under them. */
function compileMoves(p) {
  return `${p.moves.map(m => [`- **${m.lead}.**`, ...wrap(m.text, 75).split('\n').map(l => `  ${l}`)].join('\n')).join('\n')}\n\n${wrap(NUDGE_LINE)}`;
}

/** Every workflow graph of the parts, each once: the default playbook's is `workflowGraph` itself on the page. */
const graphsOf = p => [...new Set([p.workflowGraph, ...(Array.isArray(p.playbooks) ? p.playbooks : []).filter(pb => !pb.default).map(pb => pb.graph)])];

/** The names of the stages that run on the light model, across every playbook. */
export const lightStages = p => graphsOf(p).flatMap(g => g.stages).filter(st => st.model === 'light').map(st => st.name);

/** Whether the light cell `v` says what a tier with none says: the light model, low in every harness. */
export function plainLight(v) {
  const c = cellChoice(v);
  return c !== null && c.model === MODEL_NAMES[2] && [c.effort, ...c.apps.map(([, e]) => e)].every(e => e === 'low');
}

/** The tiers table. Its Light column is there only when it says something, so a table without one stays as it was. */
function compileTiers(p) {
  const light = lightStages(p).length > 0 || p.tiers.some(t => !plainLight(tierCell(t, 'light')));
  const more = cell => (light ? [cell] : []);
  return [row(['Tier', 'Fits', 'Plan', 'Build', ...more('Light')]), rule(light ? 5 : 4), ...p.tiers.map(t => row([`**${t.name}**`, t.fits, t.plan, t.build, ...more(tierCell(t, 'light'))]))].join('\n');
}

/** The stage that holds the offer made when the sensitive route wasn't taken, by name; Test when none does. */
function backstopStage(p) {
  const g = p.workflowGraph;
  const o = g && Array.isArray(g.offers) ? g.offers.find(x => x && x.when === 'sensitive-declined') : null;
  const st = o && Array.isArray(g.stages) ? g.stages.find(x => x && x.id === o.stage) : null;
  return st && typeof st.name === 'string' && st.name.trim() ? st.name : 'Test';
}

/** The sensitive part's data as config.json's `sensitive` key holds it (PACT-155): the tier and the stage by name, since the renderer knows no ids. */
export function sensitiveSetting(p) {
  const s = p.sensitive;
  return { items: [...s.items], tier: (p.tiers.find(t => t.id === s.tier) || { name: s.tier }).name, plan: s.plan, build: s.build, stage: backstopStage(p) };
}

/** Whether `p` sets a sensitive list or route other than the pact's own, which a save writes as the `sensitive` key. */
export const sensitiveChanged = p => JSON.stringify(sensitiveSetting(p)) !== JSON.stringify(SENSITIVE_OWN);

/** A compiled playbook as the install writes it: with the sensitive-work list of `p` in it (PACT-374). */
export const installedPlaybook = (text, p) => fillSensitive(text, sensitiveSetting(p)).text;

/** The stages in the order the work takes them: along the default ways on from the first, then any not reached, in list order. */
export function stagesInOrder(g) {
  const byId = new Map(g.stages.map(s => [s.id, s]));
  const defaults = g.links.filter(l => !l.when && l.on !== false && byId.has(l.from) && byId.has(l.to));
  const out = [];
  const seen = new Set();
  let cur = g.stages.find(s => !defaults.some(l => l.to === s.id)) || g.stages[0];
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.push(cur);
    const next = defaults.find(l => l.from === cur.id);
    cur = next && byId.get(next.to);
  }
  return out.concat(g.stages.filter(s => !seen.has(s.id)));
}

/** What a tier, or the sensitive route, sets at a stage. */
export function stageCell(p, st, tierIndex) {
  if (tierIndex === null) {
    if (st.sensitiveText || st.model === 'owner') return st.sensitiveText || OWNER_CELL;
    // The route holds no light effort of its own: it takes its tier's.
    return st.model === 'light' ? tierCell(p.tiers.find(t => t.id === p.sensitive.tier), 'light') : p.sensitive[st.model];
  }
  const tierId = p.tiers[tierIndex].id;
  if (st.skipAt.includes(tierId)) return 'skipped';
  if (isObj(st.cells) && Object.hasOwn(st.cells, tierId)) return st.cells[tierId];
  if (st.model === 'owner') return OWNER_CELL;
  const v = tierCell(p.tiers[tierIndex], st.model);
  return v === 'none' ? 'in the session, no plan' : v;
}

/** When an offer or a skill comes, in words. */
export function whenWords(p, o) {
  return o.when === 'words' ? o.words : o.when === 'tiers' ? tiersWords(p, o.tiers) : OFFER_WHENS[o.when];
}

/** An offer's words: its lenses and when. */
export function offerText(p, o) {
  return `${o.agents.map(tick).join(', ')}: ${whenWords(p, o)}`;
}

/** A skill's words: its name, its command when it has one, offered or used, and when. */
export function skillText(p, k) {
  return `${tick(k.skill)}${k.command ? `'s ${tick(k.command)} command` : ''}: ${k.mode}, ${whenWords(p, k)}`;
}

// A stage's skills run in their order in g.skills (PACT-99): the three below read and change only that order.

/** A skill's place among its stage's skills, switched-off ones counted: { i, m }, i from 1. */
export function skillPlace(g, k) {
  const at = (g.skills || []).filter(x => x.stage === k.stage);
  return { i: at.indexOf(k) + 1, m: at.length };
}

/** Swap a skill with its nearest neighbour at its stage, earlier (d = -1) or later (d = 1); false when it has none there. */
export function moveSkill(g, k, d) {
  const list = g.skills || [];
  const from = list.indexOf(k);
  if (from < 0) return false;
  let to = from + d;
  while (to >= 0 && to < list.length && list[to].stage !== k.stage) to += d;
  if (to < 0 || to >= list.length) return false;
  [list[from], list[to]] = [list[to], list[from]];
  return true;
}

/** Wire a skill to a stage: one that changes stage goes last there; one wired to its own stage stays put. */
export function wireSkill(g, k, stage) {
  if (k.stage === stage) return;
  k.stage = stage;
  const list = g.skills || [];
  const at = list.indexOf(k);
  if (at >= 0) list.push(...list.splice(at, 1));
}

/** A link's words: back, on or ahead, by the order the work takes the stages. */
export function linkText(g, l, order = stagesInOrder(g)) {
  const i = order.findIndex(s => s.id === l.from);
  const j = order.findIndex(s => s.id === l.to);
  const to = order[j];
  return `${j <= i ? 'back to' : j === i + 1 ? 'on to' : 'ahead to'} ${to ? to.name : '?'} when ${l.when}`;
}

/** Compile one workflow graph into its stage markdown table. */
export function compileWorkflowGraph(g, p) {
  const order = stagesInOrder(g);
  // A Skills column only when a skill is on the graph, so unconfigured stage tables stay compact.
  const skills = (g.skills || []).filter(k => k.on !== false && g.stages.some(st => st.id === k.stage));
  const head = row(['Stage', ...p.tiers.map(t => t.name), 'Sensitive route', 'Lenses offered, and when', ...(skills.length ? ['Skills, and when'] : []), 'Other ways out']);
  const rows = order.map(st => row([
    st.name,
    ...p.tiers.map((_, i) => stageCell(p, st, i)),
    stageCell(p, st, null),
    g.offers.filter(o => o.stage === st.id && o.on !== false).map(o => offerText(p, o)).join('; ') || 'none',
    ...(skills.length ? [skills.filter(k => k.stage === st.id).map(k => skillText(p, k)).join('; ') || 'none'] : []),
    g.links.filter(l => l.from === st.id && l.when && l.on !== false).map(l => linkText(g, l, order)).join('; '),
  ]));
  return [head, rule(p.tiers.length + 4 + (skills.length ? 1 : 0)), ...rows].join('\n');
}

/**
 * Compile one playbook entry into its standalone markdown playbook file, ending in a line feed.
 * This is the saved form: it never holds the sensitive-work list, which the install adds (installedPlaybook).
 */
export function compilePlaybook(pb, p) {
  const whenLine = String(pb.when || '').trim().replace(/\.+$/, '');
  const order = stagesInOrder(pb.graph);
  const lines = [
    `# ${pb.name}`,
    '',
    `When to use: ${whenLine}.`,
    '',
    '> Read `~/.pact/work.md` first: its rules hold in every workflow.',
    '',
    '## Stages',
    '',
    ...order.map(st => `- **${st.name}**: ${st.text || ''}`),
    '',
    compileWorkflowGraph(pb.graph, p),
  ];
  if (pb.notes) lines.push('', pb.notes);
  if (Array.isArray(pb.skillPacks) && pb.skillPacks.length) {
    lines.push('', '## Optional skill packs', '', ...pb.skillPacks.map(pack => `- ${pack}`));
  }
  return `${lines.join('\n')}\n`;
}

/** Compile the compact routing index table (`<!-- pact:begin workflow -->`). */
export function compileWorkflow(p) {
  const list = Array.isArray(p.playbooks) && p.playbooks.length
    ? p.playbooks
    : [{ id: 'software-delivery', name: 'Software Delivery', when: DEFAULT_PARTS.playbooks[0].when, default: true, graph: p.workflowGraph }];
  const head = row(['Workflow', 'When to use', 'Playbook']);
  const rows = list.map(pb => row([pb.default ? `${pb.name} (default)` : pb.name, pb.when, `\`~/.pact/workflows/${pb.id}.md\``]));
  return [head, rule(3), ...rows].join('\n');
}

/** Compile all playbooks in `p`: [{ id, text }]. */
export function compilePlaybooks(p) {
  const list = Array.isArray(p.playbooks) && p.playbooks.length
    ? p.playbooks
    : [{ id: 'software-delivery', name: 'Software Delivery', when: DEFAULT_PARTS.playbooks[0].when, default: true, kind: 'coding', graph: p.workflowGraph }];
  return list.map(pb => ({ id: pb.id, text: compilePlaybook(pb, p) }));
}

export function compileLenses(p) {
  return [row(['Lens', 'Asks']), rule(2), ...p.lenses.map(r => row([`${r.agents.map(tick).join(', ')}${r.label ? ` (${r.label})` : ''}`, r.asks]))].join('\n');
}

/** A quality's Enough cell (#278): its level, then each cost it answers to by name only, joined by a middle dot. */
export function enoughCell(q) {
  return [q.enough, ...(Array.isArray(q.enoughCosts) ? q.enoughCosts : [])].filter(x => typeof x === 'string' && x).join(' \u00b7 ');
}

/** The qualities part (#273): the list, each quality with its measure and the lenses that check it. An Enough column joins only when a row sets one (#278). */
export function compileQualities(p) {
  const enough = p.qualities.some(q => enoughCell(q));
  return [row(['Quality', 'Measure', 'Lens', ...(enough ? ['Enough'] : [])]), rule(enough ? 4 : 3), ...p.qualities.map(q => row([q.quality, q.measure, q.lenses.map(tick).join(', '), ...(enough ? [enoughCell(q)] : [])]))].join('\n');
}

/** The cost limits part (#278): the table, four columns. */
export function compileCostLimits(p) {
  return [row(['Cost', 'Counted as', 'Limit', 'At the limit']), rule(4), ...p.costLimits.map(c => row([c.cost, c.counted, c.limit, c.atLimit]))].join('\n');
}

/**
 * Each part's text: { moves, tiers, sensitive, workflow, lenses, qualities, 'cost-limits' }.
 * `sensitive` is the workflow files' paragraph; the rest go in the rules file.
 */
export function compileParts(p) {
  return { moves: compileMoves(p), tiers: compileTiers(p), sensitive: sensitiveParagraph(sensitiveSetting(p)), workflow: compileWorkflow(p), lenses: compileLenses(p), qualities: compileQualities(p), 'cost-limits': compileCostLimits(p) };
}

// ------------------------------------------------------------ the builder's checks

const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const CELL_SHAPE = 'a model and an effort, with any harness\'s own effort in brackets, each harness once, such as "executor model, medium (claude: low)"';
const AGENT_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
// A skill or a command, as the builder file's own lists name them: a command may lead with a /.
const SKILL_RE = /^\/?[A-Za-z0-9][A-Za-z0-9:._-]{0,79}$/;
// A skill's own command (PACT-96, PACT-231): ASCII letters, digits, '_' and '-', from a letter, 1 to 40 characters.
export const COMMAND_RE = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
export const isObj = v => typeof v === 'object' && v !== null && !Array.isArray(v);
const keysIn = (o, ks) => Object.keys(o).every(k => ks.includes(k));
// One line of text that keeps a table cell whole: no line break and no bar.
const lineOk = (v, max) => typeof v === 'string' && v.length <= max && !/[\n\r|]/.test(v);

/** The pairs the roster names: rows of two lenses. */
export function rosterPairs(p) {
  return (Array.isArray(p.lenses) ? p.lenses : []).filter(r => Array.isArray(r.agents) && r.agents.length === 2).map(r => ({ agents: r.agents, label: r.label || r.agents.join(' and ') }));
}

/**
 * What is wrong with the four parts' data: [{ part, level: 'error' | 'warn', text }].
 * An error is a builder refusal (the page won't save; build.mts refuses the
 * file). A warn is a finding. Messages are fixed text, ids and lens names
 * that passed their patterns, never a field's own words.
 */
export function partsProblems(p) {
  const out = [];
  const err = (part, text) => out.push({ part, level: 'error', text });
  const C = PARTS_CAPS;

  if (!Array.isArray(p.moves) || !p.moves.length || p.moves.length > C.moves) err('moves', `the moves must hold 1 to ${C.moves} moves`);
  else
    p.moves.forEach((m, i) => {
      if (!isObj(m) || !keysIn(m, ['lead', 'text'])) return err('moves', `move ${i + 1}: only lead and text`);
      if (!lineOk(m.lead, C.short) || !m.lead.trim() || /\*/.test(m.lead)) err('moves', `move ${i + 1}: the lead-in must be one line of 1 to ${C.short} characters, with no asterisk`);
      if (typeof m.text !== 'string' || !m.text.trim() || /[\r\n]/.test(m.text)) err('moves', `move ${i + 1}: the text must be one paragraph, on one line`);
    });

  const tierIds = new Set();
  if (!Array.isArray(p.tiers) || !p.tiers.length || p.tiers.length > TIERS_MAX) err('tiers', `tiers must list 1 to ${TIERS_MAX} tiers`);
  else
    p.tiers.forEach((t, i) => {
      if (!isObj(t) || !keysIn(t, ['id', 'name', 'fits', ...TIER_CELLS]) || typeof t.id !== 'string' || !ID_RE.test(t.id)) return err('tiers', `tier ${i + 1}: needs an id of lowercase letters, digits and hyphens, and only name, fits, plan, build and light beside it`);
      if (tierIds.has(t.id)) err('tiers', `tier ${t.id}: the id is used twice`);
      tierIds.add(t.id);
      if (!lineOk(t.name, C.short) || !t.name.trim() || /\*/.test(t.name)) err('tiers', `tier ${t.id}: name must be one line of 1 to ${C.short} characters, with no bar or asterisk`);
      if (!lineOk(t.fits, C.line) || !t.fits.trim()) err('tiers', `tier ${t.id}: fits must be one line of 1 to ${C.line} characters, with no bar`);
      if (!(t.plan === 'none' || modelChoiceOk(t.plan))) err('tiers', `tier ${t.id}: plan must be none, or ${CELL_SHAPE}`);
      if (!modelChoiceOk(t.build)) err('tiers', `tier ${t.id}: build must be ${CELL_SHAPE}`);
      if (Object.hasOwn(t, 'light') && !modelChoiceOk(t.light)) err('tiers', `tier ${t.id}: light must be ${CELL_SHAPE}`);
    });
  const names = (Array.isArray(p.tiers) ? p.tiers : []).filter(t => isObj(t) && typeof t.name === 'string').map(t => t.name.trim().toLowerCase());
  if (new Set(names).size !== names.length) err('tiers', 'two tiers have one name');
  // A list of tier ids: at least one, each a tier, none twice.
  const tiersOk = v => Array.isArray(v) && v.length > 0 && v.every(k => tierIds.has(k)) && new Set(v).size === v.length;

  const s = p.sensitive;
  if (!isObj(s) || !keysIn(s, ['items', 'tier', 'plan', 'build'])) err('sensitive', 'sensitive must hold only items, tier, plan and build');
  else {
    if (!Array.isArray(s.items) || !s.items.length || s.items.length > C.items || s.items.some(x => !lineOk(x, C.short) || !x.trim() || /[,:]/.test(x))) err('sensitive', `the list must hold 1 to ${C.items} items, each one line of at most ${C.short} characters, with no comma, colon or bar`);
    if (!tierIds.has(s.tier)) err('sensitive', "the route's tier must be one of the tiers");
    if (!modelChoiceOk(s.plan) || !modelChoiceOk(s.build)) err('sensitive', `the route's plan and build must each be ${CELL_SHAPE}`);
  }

  const checkGraph = (g, scope) => {
    const label = msg => (scope ? `${scope}: ${msg}` : msg);
    if (!isObj(g) || !keysIn(g, ['stages', 'offers', 'links', 'skills', 'layout']) || (Object.hasOwn(g, 'skills') && !Array.isArray(g.skills)) || !Array.isArray(g.stages) || !Array.isArray(g.offers) || !Array.isArray(g.links)) {
      err('workflow', label('workflowGraph must hold stages, offers and links lists, and a layout'));
      return false;
    }
    let ok = true;
    const werr = msg => {
      ok = false;
      err('workflow', label(msg));
    };
    const ids = new Set();
    if (!g.stages.length || g.stages.length > C.stages) werr(`1 to ${C.stages} stages`);
    g.stages.forEach((st, i) => {
      if (!isObj(st) || !keysIn(st, ['id', 'name', 'text', 'model', 'skipAt', 'cells', 'sensitiveText']) || typeof st.id !== 'string' || !ID_RE.test(st.id)) return werr(`stage ${i + 1}: needs an id of lowercase letters, digits and hyphens, and only name, text, model and skipAt beside it`);
      if (ids.has(st.id)) werr(`stage ${st.id}: the id is used twice`);
      ids.add(st.id);
      if (!lineOk(st.name, C.short) || !st.name.trim()) werr(`stage ${st.id}: name must be one line of 1 to ${C.short} characters, with no bar`);
      if (!lineOk(st.text, C.line)) werr(`stage ${st.id}: text must be one line of at most ${C.line} characters`);
      if (!STAGE_MODELS.includes(st.model)) werr(`stage ${st.id}: model must be plan, build, light or owner`);
      if (!Array.isArray(st.skipAt) || st.skipAt.some(k => !tierIds.has(k)) || new Set(st.skipAt).size !== st.skipAt.length) werr(`stage ${st.id}: skipAt must list tiers, each once`);
      if (Object.hasOwn(st, 'cells') && (!isObj(st.cells) || Object.entries(st.cells).some(([k, v]) => !ID_RE.test(k) || !lineOk(v, PLAYBOOK_CAPS.cell) || !v.trim()))) {
        werr(`stage ${st.id}: cells must map tier ids to one-line text of 1 to ${PLAYBOOK_CAPS.cell} characters, with no bar`);
      }
      if (Object.hasOwn(st, 'sensitiveText') && (!lineOk(st.sensitiveText, PLAYBOOK_CAPS.cell) || !st.sensitiveText.trim())) {
        werr(`stage ${st.id}: sensitiveText must be one line of 1 to ${PLAYBOOK_CAPS.cell} characters, with no bar`);
      }
    });
    const oids = new Set();
    if (g.offers.length > C.offers) werr(`at most ${C.offers} offers`);
    g.offers.forEach((o, i) => {
      if (!isObj(o) || !keysIn(o, ['id', 'stage', 'when', 'words', 'agents', 'on', 'tiers']) || typeof o.id !== 'string' || !ID_RE.test(o.id)) return werr(`offer ${i + 1}: needs an id of lowercase letters, digits and hyphens, and only stage, when, words, agents, on and tiers beside it`);
      if (oids.has(o.id) || ids.has(o.id)) werr(`offer ${o.id}: the id is used twice`);
      oids.add(o.id);
      if (!ids.has(o.stage)) werr(`offer ${o.id}: its stage is not in the graph`);
      if (!Object.hasOwn(OFFER_WHENS, o.when)) werr(`offer ${o.id}: when must be one of ${Object.keys(OFFER_WHENS).join(', ')}`);
      if (o.when === 'words' ? !lineOk(o.words, C.line) || !String(o.words).trim() : Object.hasOwn(o, 'words') && o.words !== '') werr(`offer ${o.id}: words, one line of at most ${C.line} characters, only and always with when "words"`);
      if (o.when === 'tiers' ? !tiersOk(o.tiers) : Object.hasOwn(o, 'tiers')) werr(`offer ${o.id}: tiers, a list of the tiers, only and always with when "tiers"`);
      if (!Array.isArray(o.agents) || !o.agents.length || o.agents.length > C.agents || o.agents.some(a => typeof a !== 'string' || !AGENT_RE.test(a)) || new Set(o.agents).size !== o.agents.length) werr(`offer ${o.id}: 1 to ${C.agents} different agents, each a name of lowercase letters, digits and hyphens`);
      if (typeof o.on !== 'boolean') werr(`offer ${o.id}: on must be true or false`);
    });
    const kids = new Set();
    const skills = g.skills || [];
    if (skills.length > C.skills) werr(`at most ${C.skills} skills`);
    skills.forEach((k, i) => {
      if (!isObj(k) || !keysIn(k, ['id', 'stage', 'skill', 'command', 'mode', 'when', 'words', 'on', 'tiers']) || typeof k.id !== 'string' || !ID_RE.test(k.id)) return werr(`skill ${i + 1}: needs an id of lowercase letters, digits and hyphens, and only stage, skill, command, mode, when, words, on and tiers beside it`);
      if (kids.has(k.id) || oids.has(k.id) || ids.has(k.id)) werr(`skill ${k.id}: the id is used twice`);
      kids.add(k.id);
      if (!ids.has(k.stage)) werr(`skill ${k.id}: its stage is not in the graph`);
      if (typeof k.skill !== 'string' || !SKILL_RE.test(k.skill)) werr(`skill ${k.id}: the skill's name must be letters, digits, '.', '_', '-' or ':', with an optional leading /`);
      if (Object.hasOwn(k, 'command') && (typeof k.command !== 'string' || !COMMAND_RE.test(k.command))) werr(`skill ${k.id}: the command must be 1 to 40 characters: letters, digits, '_' and '-', starting with a letter`);
      if (!SKILL_MODES.includes(k.mode)) werr(`skill ${k.id}: mode must be offered or used`);
      if (!Object.hasOwn(OFFER_WHENS, k.when)) werr(`skill ${k.id}: when must be one of ${Object.keys(OFFER_WHENS).join(', ')}`);
      if (k.when === 'words' ? !lineOk(k.words, C.line) || !String(k.words).trim() : Object.hasOwn(k, 'words') && k.words !== '') werr(`skill ${k.id}: words, one line of at most ${C.line} characters, only and always with when "words"`);
      if (k.when === 'tiers' ? !tiersOk(k.tiers) : Object.hasOwn(k, 'tiers')) werr(`skill ${k.id}: tiers, a list of the tiers, only and always with when "tiers"`);
      if (typeof k.on !== 'boolean') werr(`skill ${k.id}: on must be true or false`);
    });
    if (g.links.length > C.links) werr(`at most ${C.links} links`);
    g.links.forEach((l, i) => {
      if (!isObj(l) || !keysIn(l, ['from', 'to', 'when', 'on']) || !ids.has(l.from) || !ids.has(l.to) || l.from === l.to) return werr(`link ${i + 1}: must join two different stages of the graph, with only from, to, when and on`);
      if (!lineOk(l.when, C.line)) werr(`link ${i + 1}: when must be one line of at most ${C.line} characters`);
      if (typeof l.on !== 'boolean') werr(`link ${i + 1}: on must be true or false`);
    });
    if (!isObj(g.layout) || Object.keys(g.layout).length > C.layout || Object.values(g.layout).some(v => !isObj(v) || !keysIn(v, ['x', 'y']) || ![v.x, v.y].every(n => Number.isFinite(n) && Math.abs(n) <= 100000))) werr(`layout must map at most ${C.layout} node ids to { x, y } numbers`);
    // S2: the builder refuses a stage with two default ways on, and default ways on in a circle.
    if (ok) {
      const defaults = g.links.filter(l => !l.when && l.on !== false);
      for (const st of g.stages) if (defaults.filter(l => l.from === st.id).length > 1) werr(`stage ${st.id} has two default ways on: give all but one a condition`);
      const next = new Map(defaults.map(l => [l.from, l.to]));
      for (const st of g.stages) {
        const seen = new Set();
        let cur = st.id;
        while (cur && !seen.has(cur)) {
          seen.add(cur);
          cur = next.get(cur);
        }
        if (cur === st.id) {
          werr('the default ways on go round in a circle: one of them needs a condition, or the work never ends');
          break;
        }
      }
    }
    return ok;
  };

  const g = p.workflowGraph;
  checkGraph(g, '');

  const playbooks = Object.hasOwn(p, 'playbooks') ? p.playbooks : null;
  if (playbooks !== null) {
    if (!Array.isArray(playbooks) || !playbooks.length || playbooks.length > PLAYBOOK_CAPS.playbooks) {
      err('workflow', `playbooks must hold 1 to ${PLAYBOOK_CAPS.playbooks} playbooks`);
    } else {
      const pids = new Set();
      let defaults = 0;
      playbooks.forEach((pb, i) => {
        if (!isObj(pb) || !keysIn(pb, ['id', 'name', 'when', 'default', 'kind', 'skillPacks', 'notes', 'graph']) || typeof pb.id !== 'string' || !ID_RE.test(pb.id) || WINDOWS_RESERVED_RE.test(pb.id)) {
          return err('workflow', `playbook ${i + 1}: needs a non-reserved id of lowercase letters, digits and hyphens (1 to 64 chars)`);
        }
        if (pids.has(pb.id)) err('workflow', `playbook ${pb.id}: the id is used twice`);
        pids.add(pb.id);
        if (!lineOk(pb.name, C.short) || !pb.name.trim()) err('workflow', `playbook ${pb.id}: name must be one line of 1 to ${C.short} characters, with no bar`);
        if (!lineOk(pb.when, C.line) || !pb.when.trim()) err('workflow', `playbook ${pb.id}: when must be one line of 1 to ${C.line} characters, with no bar`);
        if (Object.hasOwn(pb, 'default') && typeof pb.default !== 'boolean') err('workflow', `playbook ${pb.id}: default must be true or false`);
        if (pb.default) defaults += 1;
        const kind = Object.hasOwn(pb, 'kind') ? pb.kind : 'coding';
        if (!PLAYBOOK_KINDS.includes(kind)) err('workflow', `playbook ${pb.id}: kind must be coding or general`);
        if (Object.hasOwn(pb, 'skillPacks') && (!Array.isArray(pb.skillPacks) || pb.skillPacks.length > PLAYBOOK_CAPS.skillPacks || pb.skillPacks.some(x => !lineOk(x, C.line) || !x.trim()))) {
          err('workflow', `playbook ${pb.id}: skillPacks must list at most ${PLAYBOOK_CAPS.skillPacks} non-empty one-line strings`);
        }
        if (Object.hasOwn(pb, 'notes')) {
          const lines = typeof pb.notes === 'string' ? pb.notes.split('\n') : [''];
          if (!lines[0].trim() || !lines.at(-1).trim() || pb.notes.includes('\r')) err('workflow', `playbook ${pb.id}: notes must be text, with no carriage return and no blank line at its start or end`);
          // The install would fill or keep that paragraph where it stands, and none would stand above the stage table.
          else if (lines.some(l => SENSITIVE_LEAD_RE.test(l))) err('workflow', `playbook ${pb.id}: notes must not open a "Sensitive work" paragraph; the install writes it above the stage table`);
        }
        if (pb.graph !== g) checkGraph(pb.graph, `playbook ${pb.id}`);
      });
      if (defaults !== 1) err('workflow', 'playbooks must mark exactly one playbook as default: true');
      if (!out.some(f => f.level === 'error' && (f.part === 'workflow' || f.part === 'tiers' || f.part === 'sensitive'))) {
        const utf8Bytes = s => {
          let n = 0;
          for (let i = 0; i < s.length; i++) {
            const c = s.charCodeAt(i);
            if (c < 0x80) n += 1;
            else if (c < 0x800) n += 2;
            else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i += 1; }
            else n += 3;
          }
          return n;
        };
        for (const pb of playbooks) {
          const bytes = utf8Bytes(compilePlaybook(pb, p));
          if (bytes > PLAYBOOK_CAPS.bytes) err('workflow', `playbook ${pb.id}: compiled playbook is ${bytes} bytes, over the ${PLAYBOOK_CAPS.bytes}-byte cap`);
        }
      }
    }
  }

  if (!Array.isArray(p.lenses) || !p.lenses.length || p.lenses.length > C.lenses) err('lenses', `the roster must hold 1 to ${C.lenses} rows`);
  else
    p.lenses.forEach((r, i) => {
      if (!isObj(r) || !keysIn(r, ['agents', 'label', 'asks'])) return err('lenses', `row ${i + 1}: only agents, label and asks`);
      if (!Array.isArray(r.agents) || !r.agents.length || r.agents.length > C.agents || r.agents.some(a => typeof a !== 'string' || !AGENT_RE.test(a))) err('lenses', `row ${i + 1}: 1 to ${C.agents} agents, each a name of lowercase letters, digits and hyphens`);
      if (!lineOk(r.label, C.short)) err('lenses', `row ${i + 1}: label must be one line of at most ${C.short} characters`);
      if (!lineOk(r.asks, C.line) || !r.asks.trim()) err('lenses', `row ${i + 1}: asks must be one line of 1 to ${C.line} characters, with no bar`);
    });

  // The qualities (#273): rows, each a quality, its measure (empty when none is known yet) and 1 to 4 lenses.
  if (!Array.isArray(p.qualities) || !p.qualities.length || p.qualities.length > C.qualities) err('qualities', `the list must hold 1 to ${C.qualities} qualities`);
  else {
    p.qualities.forEach((q, i) => {
      if (!isObj(q) || !keysIn(q, ['quality', 'measure', 'lenses', 'enough', 'enoughCosts'])) return err('qualities', `row ${i + 1}: only quality, measure, lenses, enough and enoughCosts (the Enough level and the costs it answers to)`);
      if (Object.hasOwn(q, 'enough') && !lineOk(q.enough, C.short)) err('qualities', `row ${i + 1}: the Enough level must be one line of at most ${C.short} characters, with no bar`);
      if (Object.hasOwn(q, 'enoughCosts') && (!Array.isArray(q.enoughCosts) || q.enoughCosts.length > C.costLimits || q.enoughCosts.some(c => !lineOk(c, C.short) || !c.trim())))
        err('qualities', `row ${i + 1}: the costs it answers to must list at most ${C.costLimits} cost names, each one line of 1 to ${C.short} characters, with no bar`);
      if (!lineOk(q.quality, C.short) || !q.quality.trim()) err('qualities', `row ${i + 1}: the quality must be one line of 1 to ${C.short} characters, with no bar`);
      if (!lineOk(q.measure, C.measure)) err('qualities', `row ${i + 1}: the measure must be one line of at most ${C.measure} characters, with no bar`);
      if (!Array.isArray(q.lenses) || !q.lenses.length || q.lenses.length > C.agents || q.lenses.some(a => typeof a !== 'string' || !AGENT_RE.test(a))) err('qualities', `row ${i + 1}: 1 to ${C.agents} lenses, each a name of lowercase letters, digits and hyphens`);
    });
    const names = p.qualities.filter(isObj).map(q => String(q.quality).toLowerCase());
    if (new Set(names).size !== names.length) err('qualities', 'the list names one quality twice');
    // A finding: an agent with no roster row.
    if (Array.isArray(p.lenses)) {
      const roster = new Set(p.lenses.flatMap(r => (isObj(r) && Array.isArray(r.agents) ? r.agents : [])));
      p.qualities.forEach((q, i) => isObj(q) && Array.isArray(q.lenses) && q.lenses.filter(a => !roster.has(a)).forEach(a => out.push({ part: 'qualities', level: 'warn', text: `row ${i + 1}: ${a} has no roster row` })));
    }
  }

  // The cost limits (#278): 1 to 9 rows of four one-line fields. Names match ignoring case and surrounding space; the limit may be empty.
  const costNames = [];
  if (!Array.isArray(p.costLimits) || !p.costLimits.length || p.costLimits.length > C.costLimits) err('cost-limits', `the list must hold 1 to ${C.costLimits} cost rows`);
  else {
    p.costLimits.forEach((c, i) => {
      if (!isObj(c) || !keysIn(c, ['cost', 'counted', 'limit', 'atLimit'])) return err('cost-limits', `row ${i + 1}: only cost, counted, limit and atLimit`);
      if (!lineOk(c.cost, C.short) || !c.cost.trim()) err('cost-limits', `row ${i + 1}: the cost must be one line of 1 to ${C.short} characters, with no bar`);
      else costNames.push(c.cost.trim().toLowerCase());
      if (!lineOk(c.counted, C.measure)) err('cost-limits', `row ${i + 1}: Counted as must be one line of at most ${C.measure} characters, with no bar`);
      if (!lineOk(c.limit, C.short)) err('cost-limits', `row ${i + 1}: the limit must be one line of at most ${C.short} characters, with no bar`);
      if (!lineOk(c.atLimit, C.line)) err('cost-limits', `row ${i + 1}: At the limit must be one line of at most ${C.line} characters, with no bar`);
    });
    if (new Set(costNames).size !== costNames.length) err('cost-limits', 'the list names one cost twice');
    // An Enough that names no cost row is an error; a cost no quality names limits the review itself (#377), no finding.
    const named = new Set();
    for (const [i, q] of (Array.isArray(p.qualities) ? p.qualities : []).entries())
      if (isObj(q) && Array.isArray(q.enoughCosts))
        for (const n of q.enoughCosts) {
          if (typeof n !== 'string') continue;
          if (costNames.includes(n.trim().toLowerCase())) named.add(n.trim().toLowerCase());
          else err('qualities', `row ${i + 1}: a cost it answers to has no row in the cost limits`);
        }
  }

  // A finding, never a refusal: one lens of a pair alone on an offer, at any stage (#377: every lens runs in a pair).
  if (!out.some(f => f.level === 'error')) {
    const pairs = rosterPairs(p);
    const checkPairOffers = (offers, scope) => {
      for (const o of offers)
        for (const pair of pairs) {
          const has = pair.agents.filter(a => o.agents.includes(a)).length;
          if (has === 1) out.push({ part: 'workflow', level: 'warn', text: `${scope ? `${scope}: ` : ''}offer ${o.id}: half of ${pair.agents.join(' and ')} on its own; a pair's reports are crossed, so run both or neither` });
        }
    };
    checkPairOffers(g.offers, '');
    if (Array.isArray(playbooks)) {
      for (const pb of playbooks) {
        const kind = Object.hasOwn(pb, 'kind') ? pb.kind : 'coding';
        if (!pb.default && kind !== 'general' && pb.graph !== g) checkPairOffers(pb.graph.offers, `playbook ${pb.id}`);
      }
    }
  }
  return out;
}

/** Every text field of the parts, for the content-policy scan: [where, text]. */
export function partsTexts(p) {
  const out = [];
  const add = (where, v) => {
    if (typeof v === 'string') out.push([where, v]);
  };
  const graphTexts = (g, prefix) => {
    if (!isObj(g)) return;
    (Array.isArray(g.stages) ? g.stages : []).forEach((s, i) => {
      if (!isObj(s)) return;
      ['id', 'name', 'text', 'sensitiveText'].forEach(k => add(`${prefix}stage ${i + 1}`, s[k]));
      if (isObj(s.cells)) Object.values(s.cells).forEach(v => add(`${prefix}stage ${i + 1}`, v));
    });
    (Array.isArray(g.offers) ? g.offers : []).forEach((o, i) => isObj(o) && ['id', 'words'].forEach(k => add(`${prefix}offer ${i + 1}`, o[k])));
    (Array.isArray(g.skills) ? g.skills : []).forEach((s, i) => isObj(s) && ['id', 'skill', 'words'].forEach(k => add(`${prefix}skill ${i + 1}`, s[k])));
    (Array.isArray(g.links) ? g.links : []).forEach((l, i) => isObj(l) && add(`${prefix}link ${i + 1}`, l.when));
  };
  (Array.isArray(p.moves) ? p.moves : []).forEach((m, i) => isObj(m) && ['lead', 'text'].forEach(k => add(`move ${i + 1}`, m[k])));
  (Array.isArray(p.tiers) ? p.tiers : []).forEach((t, i) => isObj(t) && ['id', 'name', 'fits', 'plan', 'build'].forEach(k => add(`tiers ${i + 1}`, t[k])));
  if (isObj(p.sensitive)) {
    (Array.isArray(p.sensitive.items) ? p.sensitive.items : []).forEach((x, i) => add(`sensitive item ${i + 1}`, x));
    ['tier', 'plan', 'build'].forEach(k => add('sensitive', p.sensitive[k]));
  }
  graphTexts(p.workflowGraph, '');
  const wgJson = isObj(p.workflowGraph) ? JSON.stringify(p.workflowGraph) : null;
  if (Array.isArray(p.playbooks)) {
    p.playbooks.forEach((pb, i) => {
      if (!isObj(pb)) return;
      ['id', 'name', 'when', 'notes'].forEach(k => add(`playbook ${i + 1}`, pb[k]));
      (Array.isArray(pb.skillPacks) ? pb.skillPacks : []).forEach(pack => add(`playbook ${i + 1}`, pack));
      if (!pb.default || JSON.stringify(pb.graph) !== wgJson) graphTexts(pb.graph, `playbook ${i + 1} `);
    });
  }
  (Array.isArray(p.lenses) ? p.lenses : []).forEach((r, i) => isObj(r) && ['label', 'asks'].forEach(k => add(`lenses row ${i + 1}`, r[k])));
  (Array.isArray(p.qualities) ? p.qualities : []).forEach((q, i) => {
    if (!isObj(q)) return;
    ['quality', 'measure', 'enough'].forEach(k => add(`qualities row ${i + 1}`, q[k]));
    (Array.isArray(q.enoughCosts) ? q.enoughCosts : []).forEach(c => add(`qualities row ${i + 1}`, c));
  });
  (Array.isArray(p.costLimits) ? p.costLimits : []).forEach((c, i) => isObj(c) && ['cost', 'counted', 'limit', 'atLimit'].forEach(k => add(`cost limits row ${i + 1}`, c[k])));
  return out;
}

// ------------------------------------------------------------ skill sources (#183 T4a)

// A configuration's skill sources: [{ repo: 'owner/name', commit: <40 hex>, paths: [dir in repo] }].
// They name each path's folder at its commit, to install as a skill named by
// the path's last segment; nothing fetches them. The
// installer's renderer keeps its own copy of these checks (a gate file imports
// nothing from builder/), and a test holds the two equal on every bad case.

/**
 * What is wrong with a skills list, as fixed text naming entry and path
 * positions, never a value: [] when it passes. An empty list names no source.
 */
export function skillsProblems(v) {
  if (!Array.isArray(v)) return ['skills must be a list of { repo, commit, paths }'];
  const out = [];
  const repos = new Set();
  const names = new Set();
  let count = 0;
  v.forEach((e, i) => {
    const at = `skills entry ${i + 1}`;
    if (!isObj(e) || !keysIn(e, ['repo', 'commit', 'paths']) || !['repo', 'commit', 'paths'].every(k => Object.hasOwn(e, k))) {
      out.push(`${at}: holds repo, commit and paths, and nothing else`);
      return;
    }
    if (typeof e.repo !== 'string' || !SKILL_REPO_RE.test(e.repo)) out.push(`${at}: repo must be owner/name: an owner in letters, digits and '-', not starting with '-', and a name in letters, digits, '.', '_' and '-', not only dots and not ending in .git`);
    else if (repos.has(e.repo.toLowerCase())) out.push(`${at}: names a repo an earlier entry names`);
    else repos.add(e.repo.toLowerCase());
    if (typeof e.commit !== 'string' || !SKILL_COMMIT_RE.test(e.commit)) out.push(`${at}: commit must be a full commit id, 40 lowercase hex characters`);
    if (!Array.isArray(e.paths) || !e.paths.length) {
      out.push(`${at}: paths must be a list of at least one folder in the repo`);
      return;
    }
    e.paths.forEach((p, k) => {
      count += 1;
      const pat = `${at} path ${k + 1}`;
      const segs = typeof p === 'string' ? p.split('/') : [];
      if (!segs.length || segs.some(s => !SKILL_SEGMENT_RE.test(s) || s === '.' || s === '..')) {
        out.push(`${pat}: must be a relative folder path, each segment letters, digits, '.', '_' or '-', none starting with '-', and no . or .. segment`);
        return;
      }
      const last = segs[segs.length - 1];
      if (last.startsWith('.') || last.startsWith('-')) out.push(`${pat}: its last segment, the skill's name, must not start with '.' or '-'`);
      else if (names.has(last.toLowerCase())) out.push(`${pat}: its last segment, the skill's name, repeats one an earlier path ends in`);
      else names.add(last.toLowerCase());
    });
  });
  if (count > SKILL_PATHS_MAX) out.push(`skills names more than ${SKILL_PATHS_MAX} paths in all`);
  return out;
}

// ------------------------------------------------------------ across harnesses
// The page's Across-harnesses section and the overview page `build.mts --overview` writes read the same
// columns from the installer's renderer, handed in as `lib`, so neither works a value out itself.

/** Every place in the parts that may hold a model and an effort, as [part, the object that holds it, its key]. */
function cellPlaces(p) {
  const graphs = new Set([p.workflowGraph, ...(Array.isArray(p.playbooks) ? p.playbooks : []).map(pb => pb.graph)]);
  const stages = [...graphs].flatMap(g => g.stages);
  return [
    ...p.tiers.flatMap(t => TIER_CELLS.map(k => ['tiers', t, k])),
    ...['plan', 'build'].map(k => ['sensitive', p.sensitive, k]),
    ...stages.flatMap(st => [...Object.keys(st.cells ?? {}).map(k => ['workflow', st.cells, k]), ['workflow', st, 'sensitiveText']]),
  ];
}

/** Each harness the cells of checked parts give an effort of its own that `ids` does not hold, as [part, id], each pair once (PACT-376). */
export function unknownInCells(p, ids) {
  const found = new Map();
  for (const [part, at, key] of cellPlaces(p)) for (const [id] of cellChoice(at[key])?.apps ?? []) if (!ids.includes(id)) found.set(`${part} ${id}`, [part, id]);
  return [...found.values()];
}

/** Take the harness `id` out of every cell: it is described no more, so no cell may name it. */
export function dropFromCells(p, id) {
  for (const [, at, key] of cellPlaces(p)) {
    const c = cellChoice(at[key]);
    if (c?.apps.some(([x]) => x === id)) at[key] = choiceText({ ...c, apps: c.apps.filter(([x]) => x !== id) });
  }
}

/** The model and effort an agent file the renderer wrote names, each null when it names none. */
export function agentPick(text, format) {
  const toml = format === 'codex-toml';
  const head = text.replaceAll('\r\n', '\n').split(toml ? '\ndeveloper_instructions = ' : '\n---\n')[0];
  const read = (key, re) => {
    const found = new RegExp(`^${key}${re}`, 'm').exec(head)?.[1];
    return found === undefined ? null : toml ? JSON.parse(found) : found.trim();
  };
  if (toml) return { model: read('model', ' = (".*")$'), effort: read('model_reasoning_effort', ' = (".*")$'), dropped: false };
  // An Antigravity agent file has no effort, so the renderer drops the line.
  return { model: read('model', ': (.*)$'), effort: read('effort', ': (.*)$'), dropped: format === 'antigravity-md' };
}

/** What the page and the overview say of an agent: its model, then its effort unless the model's name holds it or the session decides both. */
export function pickText(a) {
  if (a.inRules) return [a.model];
  if (a.dropped) return a.model === null ? ['the session’s model'] : [a.model, 'effort dropped'];
  return [a.model ?? 'no model', a.effort ?? 'no effort'];
}

/**
 * One harness as `lib.renderHarnesses` writes it from `input` ({ rules, agents, commands }):
 * { refusal, modelsLine, tiers, agents }. A harness that takes no agent files has `agents` null;
 * one the installer would refuse has the refusal and nothing else.
 */
export function acrossColumn(lib, input, h) {
  let files;
  let named;
  try {
    ({ files, named } = lib.renderHarnesses({ ...input, harnesses: [h] }));
  } catch (e) {
    if (!(e instanceof lib.Refusal)) throw e;
    return { id: h.id, refusal: e.why, modelsLine: null, tiers: [], agents: null };
  }
  const rules = files.get(`rendered/${h.id}/rules.md`);
  const prefix = `rendered/${h.id}/agents/`;
  // A model the rules give an agent carries its effort in its name; every other agent's is in its file.
  const inRules = named.get(h.id);
  const made = [...files].filter(([rel]) => rel.startsWith(prefix)).map(([rel, text]) => {
    const name = rel.slice(prefix.length).replace(/\.(md|toml)$/, '');
    return [name, inRules?.has(name) ? { model: inRules.get(name), effort: null, dropped: false, inRules: true } : agentPick(text, h.agents.format)];
  });
  return {
    id: h.id,
    refusal: null,
    modelsLine: /^Here the planning model is [^\r\n]*/m.exec(rules)?.[0] ?? null,
    tiers: lib.tierRows(files.get('rendered/work.md')),
    agents: made.length ? Object.fromEntries(made) : null,
  };
}

/** The columns as one table's rows, [{ label, cells }]: a cell for each column, and a row for each of the pact's agents in `names`. */
export function acrossRows(columns, names) {
  const row = (label, cell) => ({ label, cells: columns.map(c => (c.refusal ? 'the install would stop' : cell(c))) });
  const tiers = [...new Set(columns.flatMap(c => c.tiers.map(t => t.name)))];
  const light = columns.some(c => c.tiers.some(t => Object.hasOwn(t, 'light')));
  const agentText = (c, name) => {
    const a = c.agents?.[name];
    return a ? pickText(a).join(', ') : 'no agent file';
  };
  return [
    { label: 'Models line', cells: columns.map(c => (c.refusal ? `The install would stop: ${c.refusal}` : (c.modelsLine ?? 'no models line'))) },
    ...tiers.flatMap(name => [['Plan', 'plan'], ['Build', 'build'], ...(light ? [['Light', 'light']] : [])].map(([stage, key]) => row(`${name}, ${stage}`, c => c.tiers.find(t => t.name === name)?.[key] ?? 'no such tier'))),
    ...names.map(name => row(name, c => agentText(c, name))),
  ];
}
