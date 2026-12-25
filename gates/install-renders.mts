// What the renderer reported: a check's verdict, the renderer's lines for a
// home and a project install, and the configuration against the record.
// Decisions only, with no I/O, as gates/install-core.mts says. Nothing here runs on import.
import { BLOCKS_REL, CONFIG_REL, DEFAULT_CONFIG_DIR, DEFAULT_CONFIG_NAME, KIT_COMMAND, OUT_CAP, PROJECT_CAP, PROJECT_CONFIG_REL, PROJECT_RECORD_REL, PROJECT_RULES_REL, RULES_CAP, WINDOWS_RESERVED_RE, compactWindowOk, outputLines, refuse } from './install-core.mts';
import { AGENT_EFFORTS, AGENT_MODEL_RE, AGENT_NAMES, AUTO_COMPACT_DEFAULT, DEFAULT_COMMANDS, PACT_COMMANDS, PACT_TOOLS, RETIRED_AGENTS, RETIRED_SETTINGS, SKILL_PATHS_MAX, WORKFLOWS_MAX } from './shared.mts';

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
// The render reports each retired setting a file sets as `RETIRED-SETTING <name> <true|false>`, at most once; the line changes nothing in the rules file.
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
/** The window the install uses: the reported value, else the default. 0 is off. */
export const compactWindow = parsed => (parsed.values.has('auto-compact-window') ? Number(parsed.values.get('auto-compact-window')) : AUTO_COMPACT_DEFAULT);
/** The WARN a retired setting draws in a dry run: `where` is "the user configuration", "the pact's default configuration" or "the project configuration"; fixed words only, since the value is `true` or `false`. */
function retiredSettingWarn(name, value, where) {
  const tail = value === 'true' ? `: ${RETIRED_TAILS[name as keyof typeof RETIRED_TAILS]}` : '; false changes nothing';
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
 */
export const firstInstallLine = (record: object | null, on: string[]) => (record === null && on.includes('inscribe') ? FIRST_INSTALL_LINE : null);
const COMMANDS_RE = /^COMMANDS (none|empty|[a-z-]+(?:,[a-z-]+)*)$/;
const COMMANDS_OFF_RE = /^COMMANDS_OFF (none|empty|[a-z-]+(?:,[a-z-]+)*)$/;
const TOOLS_RE = /^TOOLS (none|[a-z-]+(?:,[a-z-]+)*)$/;
const DECISION_MODEL_RE = /^DECISION-MODEL (clef-flash|clef-full)$/;
// What a configuration may still name of the coverage hint, which the pact removed (PACT-392): `coverage` on the tools list and
// `jev` as the decision model. The render reports each at most once and turns neither on.
const HINT_GONE_RE = /^HINT-GONE (coverage|jev)$/;
// A skill source's path (#183 T4a), as the renderer checks it: owner/name, a full commit, a relative folder whose last segment is the skill's name.
const SKILL_LINE_RE = /^SKILL ([A-Za-z0-9][A-Za-z0-9-]*\/(?!\.+ )(?![A-Za-z0-9._-]*\.[Gg][Ii][Tt] )[A-Za-z0-9._-]+) ([0-9a-f]{40}) ([A-Za-z0-9._][A-Za-z0-9._-]*(?:\/[A-Za-z0-9._][A-Za-z0-9._-]*)*)$/;
const WORKFLOW_LINE_RE = /^WORKFLOW ([a-z0-9][a-z0-9-]{0,63}) ([a-z0-9][a-z0-9-]{0,63}\.md) ([0-9a-f]{64}) ([0-9a-f]{64})( default)?$/;
// A shipped workflow file the sensitive key or an edit of `sensitive` changes (PACT-374): its hash in the commit, then the output's.
const SHIPPED_WORKFLOW_RE = /^SHIPPED-WORKFLOW ([a-z0-9][a-z0-9-]{0,63}) ([0-9a-f]{64}) ([0-9a-f]{64})$/;
const SENSITIVE_KEPT_RE = /^SENSITIVE-KEPT (?:(inline)|workflow ([a-z0-9][a-z0-9-]{0,63}))$/;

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
  const hintGone: string[] = [];
  /** The base gave it when 'default' (PACT-169). */
  let sensitive: boolean | 'default' = false;
  let sensitiveRouteUnshown = false;
  /** The workflows whose own paragraph stayed, null for an inline stage table. */
  const sensitiveKept: (string | null)[] = [];
  const shippedWorkflows: { id: string, sourceSha256: string, renderedSha256: string }[] = [];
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
  if (parsed.edits.get('sensitive')?.op === 'replace') out.push("  WARN: the sensitive part is your own copy of its text, so a change to the pact's wording doesn't reach it; build your Scriptorium page again and send from it to keep your list and route as settings instead.");
  for (const w of parsed.workflows) out.push(`  WARN: ${by(w.source)} sets workflow playbook ${w.id}.`);
  for (const w of parsed.shippedWorkflows) out.push(`  the sensitive-work list changes the shipped workflow playbook ${w.id}: sha256 ${w.renderedSha256}`);
  if (parsed.sensitiveKept.length) {
    const kept = parsed.sensitiveKept.map(id => (id === null ? 'the inline stage table' : `workflow playbook ${id}`));
    out.push(`  WARN: your sensitive-work settings don't reach ${kept.join(', ')}: the text there holds a "Sensitive work:" paragraph of its own.`);
    out.push('  NEXT: to let them in, take that paragraph out of the block file; to keep it, do nothing.');
  }
  if (parsed.sensitiveRouteUnshown) {
    out.push("  WARN: the sensitive key sets a plan, build or stage that the Software Delivery playbook's stage table doesn't show, so a session never sees it.");
    out.push('  NEXT: build your Scriptorium page again; if you set a stage, move the later security offer to that stage; then send, and the save writes the table to match.');
  }
  // A block that copies the default's (PACT-169) keeps the default's later changes out.
  for (const m of parsed.sameAsDefault) out.push(`  NOTE: ${m}: your block is a copy of the pact's default, so the default's later changes don't reach it; send from your Scriptorium page to follow the default instead.`);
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
