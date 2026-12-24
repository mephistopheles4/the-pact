// What each harness receives: from the configured rules, the
// agent and command files, and each taken harness's description, the files the
// install writes. Pure: text in, text out, no I/O. Each refusal is an
// install-core Refusal with one rule id, and no text prints a file's content.
//
// The rules source is one file, cut at its `<!-- pact:work -->` line (PACT-382):
// what stands above is a harness's rules file, and what stands below is the
// work file, rendered/work.md, one for every harness.
//
// The files are keyed by their path in the stage: rendered/<harness>/rules.md,
// rendered/<harness>/agents/<file>, rendered/<harness>/commands/<name>.md, and
// rendered/skills/<name>/, one folder every harness with skills reads.
//
// Nothing here runs on import. Imports install-core.mjs, harnesses.mjs,
// shared.mjs and ../pact/guard/github-commands.mjs only.

import { CAPABILITIES, EFFORT_SLOT } from './harnesses.mjs';
import { AGENT_EFFORTS, RENDERED_REL, Refusal, SEARCH_DEST, TOOL_TABLES, WORK_RENDER, builtParts } from './install-core.mjs';
import { parseChoice } from './shared.mjs';
import { BARE_PATH_RE, GH_FORM, POSTER_SCRIPT, gitForm, posterCommand } from '../pact/guard/github-commands.mjs';

export const ROLES = Object.freeze(['planning', 'executor', 'light']);
const PROVIDERS = Object.freeze(['claude', 'codex', 'antigravity']);
// Claude's model names, an alias or a full ID: a rules text that holds one names a model outright (C8).
const MODEL_NAME_RE = /\b(?:Opus|Sonnet|Haiku|Fable|claude-(?:opus|sonnet|haiku|fable)[A-Za-z0-9.-]*[A-Za-z0-9])\b/g;
const OPEN_RE = /^ *<!-- pact:(if|unless) ([a-z][a-z0-9-]*) -->\r?$/;
const END_RE = /^ *<!-- pact:end -->\r?$/;
const MODELS_RE = /^<!-- pact:models -->\r?$/;
const WORK_RE = /^<!-- pact:work -->\r?$/;
const FRONT_RE = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/;
// A Codex agent keeps its shell; these switches are what its file can turn off.
const CODEX_AGENT_OFF = Object.freeze(['apps', 'plugins', 'memories', 'request_permissions_tool']);
const SEARCH_TOOLS = Object.freeze(['Glob', 'Grep']);
// An Antigravity agent searches through the pact's own server (PACT-368), whatever its instructions call the tools.
const SEARCH_HINT = 'Here Glob and Grep are the tools `glob` and `grep` of the MCP server `pact-search`: call them with `call_mcp_tool`. Read is `read_file`.';
// A codex-toml agent reads through its shell alone, whatever tools its source names.
const SHELL_READS = 'You have no Read, Glob or Grep tool here. Where these instructions name one, search and read with shell commands that only read files (`rg`, `ls`, `cat`, `Get-Content`): reading that way is not a command to stop at.';
const SKILL_POLICY = 'policy:\n  allow_implicit_invocation: false\n';
// A table's second line, and the line between two cells of a row.
const DELIMITER_RE = /^\|(?:\s*:?-+:?\s*\|)+\s*$/;
const CELL_RE = /(?<!\\)\|/;
// The tiers table's effort columns. Light is there only when a tier or a stage uses it.
const STAGES = Object.freeze({ plan: 'Plan', build: 'Build', light: 'Light' });

const refuse = (rule, why) => {
  throw new Refusal(rule, why);
};

/** `text` with each conditional block kept or dropped by `keep(kind, capability)`, its marker lines gone. */
function blocks(text, keep, what) {
  const out = [];
  let open = null;
  for (const line of text.split('\n')) {
    const m = OPEN_RE.exec(line);
    if (m) {
      if (open !== null || !CAPABILITIES.includes(m[2])) refuse('render-block', `${what} holds a conditional block inside another, or one naming a capability the pact does not know.`);
      open = keep(m[1], m[2]);
    } else if (END_RE.test(line)) {
      if (open === null) refuse('render-block', `${what} ends a conditional block that never began.`);
      open = null;
    } else if (open !== false) out.push(line);
  }
  if (open !== null) refuse('render-block', `${what} holds a conditional block that never ends.`);
  return out.join('\n');
}

const blocksFor = (text, h, what) => blocks(text, (kind, c) => h.capabilities.includes(c) === (kind === 'if'), what);

/** The harness's model for a role, null when it names no models; any other value as written. */
function modelFor(value, models) {
  if (!ROLES.includes(value)) return value;
  if (!models) return null;
  return value === 'light' ? (models.light ?? models.executor) : models[value];
}

/** The Markdown tables in `lines`: each as its rows, the header first and the delimiter left out, a row its line number and its cells as split. */
function tablesIn(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('|') || !DELIMITER_RE.test(lines[i + 1] ?? '')) continue;
    const rows = [];
    let j = i;
    for (; j < lines.length && lines[j].startsWith('|'); j++) if (j !== i + 1) rows.push({ at: j, cells: lines[j].split(CELL_RE) });
    out.push(rows);
    i = j - 1;
  }
  return out;
}

// A split row's first part is what stands before its first |, so its first cell is cells[1].
const cellText = (row, i) => (row.cells[i] ?? '').trim();
const column = (header, name, from) => header.cells.findIndex((c, i) => i >= from && c.trim() === name);
/** A tier row's name, its bold text, or the cell as it stands. */
const tierName = row => /^\*\*(.+)\*\*$/.exec(cellText(row, 1))?.[1] ?? cellText(row, 1);

/** The tiers table and the workflow table, each undefined when the rules hold none. */
function tierTables(lines) {
  const all = tablesIn(lines);
  return {
    tiers: all.find(([head]) => cellText(head, 1) === 'Tier' && column(head, 'Plan', 2) > 0 && column(head, 'Build', 2) > 0),
    workflow: all.find(([head]) => cellText(head, 1) === 'Stage'),
  };
}

/** Each tier of the rules' tiers table: its name, and its Plan, Build and, when the table has one, Light cells as written. The overview of harnesses shows these. */
export function tierRows(rules) {
  const { tiers } = tierTables(rules.split('\n'));
  if (!tiers) return [];
  const [head, ...rows] = tiers;
  const at = Object.entries(STAGES).map(([key, name]) => [key, column(head, name, 2)]).filter(([, i]) => i > 0);
  return rows.filter(r => /^\*\*.+\*\*$/.test(cellText(r, 1))).map(r => ({ name: tierName(r), ...Object.fromEntries(at.map(([key, i]) => [key, cellText(r, i)])) }));
}

/** The harness ids the tables in `texts` give an effort of their own (PACT-376), each once. */
function namedInCells(texts) {
  const cells = texts.flatMap(t => tablesIn(t.split('\n'))).flat().flatMap(row => row.cells);
  return [...new Set(cells.flatMap(c => parseChoice(c.trim(), AGENT_EFFORTS)?.apps.map(([id]) => id) ?? []))];
}

/** A warning for each table cell whose role's model takes its effort in its name, at an effort the harness does not take: its own effort, where the cell gives one. Never the model. */
function effortWarnings(lines, h, warn) {
  if (!h.models) return;
  const { tiers, workflow } = tierTables(lines);
  const said = new Set();
  const check = (cell, tier, stage) => {
    const choice = parseChoice((cell ?? '').trim(), AGENT_EFFORTS);
    const role = ROLES.find(r => choice?.model === `${r} model`);
    if (!choice || !role) return;
    const effort = new Map(choice.apps).get(h.id) ?? choice.effort;
    if ((h.efforts ?? AGENT_EFFORTS).includes(effort) || !modelFor(role, h.models).includes(EFFORT_SLOT)) return;
    said.add(`its tables give ${tier} ${stage} the effort ${effort}, which it does not take`);
  };
  if (tiers) {
    const [head, ...rows] = tiers;
    for (const row of rows) for (const stage of Object.values(STAGES)) check(row.cells[column(head, stage, 2)], tierName(row), stage);
  }
  if (workflow) {
    const [head, ...rows] = workflow;
    for (const row of rows) for (let i = 2; i < head.cells.length; i++) check(row.cells[i], cellText(head, i), cellText(row, 1));
  }
  for (const why of said) warn(why);
}

const SAFE_QUOTED_TOOL_RE = /^[\p{L}\p{N}_./: ()-]+$/u;
const WIN_PATH_BAD = /[\u2018\u2019\u201A\u201B\uFF07]/;

/**
 * Format a literal path to a pact tool for Antigravity,
 * matching `guard.mjs`'s `formatLiteralTool`. Falls back to
 * `"$HOME/.pact/tools/<tool>"` when `home` is null or holds unsafe characters.
 */
function literalToolPath(home, toolName, platform) {
  if (typeof home !== 'string' || !home) {
    return { text: `"$HOME/.pact/tools/${toolName}"`, isLiteral: false };
  }
  const full = `${home.replaceAll('\\', '/').replace(/\/+$/, '')}/.pact/tools/${toolName}`;
  if (!SAFE_QUOTED_TOOL_RE.test(full) || (platform === 'win32' && WIN_PATH_BAD.test(full))) {
    return { text: `"$HOME/.pact/tools/${toolName}"`, isLiteral: false };
  }
  return { text: BARE_PATH_RE.test(full) ? full : `'${full}'`, isLiteral: true };
}

/**
 * A file under the home folder as a literal path with `/`, for Antigravity's git form, whose guard matches the path
 * itself; `<home>/<rel>` when `home` is null or holds a character a quoted shell word would change.
 */
export function literalHomePath(home, rel, platform) {
  if (typeof home !== 'string' || !home) return { text: `<home>/${rel}`, isLiteral: false };
  const full = `${home.replaceAll('\\', '/').replace(/\/+$/, '')}/${rel}`;
  if (!SAFE_QUOTED_TOOL_RE.test(full) || (platform === 'win32' && WIN_PATH_BAD.test(full))) return { text: `<home>/${rel}`, isLiteral: false };
  return { text: full, isLiteral: true };
}

const DEFAULT_PLATFORM = typeof process !== 'undefined' ? process.platform : 'linux';

function rulesFor(rules, h, warn, home = null, platform = DEFAULT_PLATFORM, named = [], agentsLine = null) {
  const m = h.models;
  const line = m && `Here the planning model is \`${m.planning}\`, the executor model \`${m.executor}\` and the light model \`${m.light ?? m.executor}\`.${Object.values(m).some(v => v?.includes(EFFORT_SLOT)) ? ` For \`${EFFORT_SLOT}\`, take the effort the tier table gives.` : ''}`;
  const own = named.includes(h.id) && `Where a table cell names \`${h.id}\`, take the effort given there instead of the cell's first.`;
  const said = [line, own].filter(Boolean).join(' ');
  const keep = (kind, c) => h.capabilities.includes(c) === (kind === 'if');
  let blockText = blocks(rules, keep, 'the rules file');
  let warnedLiteral = false;
  const GH_APP_LINE_RE = /^- \*\*Use your pinned GitHub App:\*\* .*$/m;
  if (!PROVIDERS.includes(h.id)) {
    blockText = blockText.replace(/^- \*\*Use your pinned GitHub App:\*\* .*\n?/m, '');
  } else if (h.id === 'antigravity' && GH_APP_LINE_RE.test(blockText)) {
    // Antigravity has no environment of the install's, so gh and git reach GitHub only in their literal per-command
    // forms (PACT-287 S3.D8), as its guard passes them: the agent gitconfig's path, quoted, as one token.
    const gitconfig = literalHomePath(home, '.pact/gh-app-antigravity.gitconfig', platform);
    const poster = literalToolPath(home, POSTER_SCRIPT, platform);
    const where = gitconfig.isLiteral ? '' : ', with <home> your home folder\'s absolute path written with `/`';
    const next = `- **Use your pinned GitHub App:** here gh and git reach GitHub only in these forms, the same in PowerShell and POSIX shells, each as its own command: gh as \`${GH_FORM}\`, and every git command as \`${gitForm(gitconfig.text)}\`, that \`-c\` first${where}. Bare gh and git are denied here; gh help, gh --version, gh app-auth list, git --version and git help run as they are. Plain \`gh\` failing with 401 is expected while an agent app is pinned—take the app route without asking. Posts go through \`${posterCommand(poster.text)}\` (when on), as its own unchained command (no \`;\`, \`&&\`, or \`|\`).`;
    blockText = blockText.replace(GH_APP_LINE_RE, next);
    if (gitconfig.isLiteral || poster.isLiteral) warnedLiteral = true;
  }
  // Antigravity uses a literal path for cleaner.mjs so commands stay prefix-matchable without $HOME expansion.
  if (h.id === 'antigravity' && /^- \*\*Remove worktrees only through the cleaner,\*\* .*$/m.test(blockText)) {
    const cleaner = literalToolPath(home, 'cleaner.mjs', platform);
    const next = `- **Remove worktrees only through the cleaner,** \`node ${cleaner.text} show\`, then \`remove\` with its tags; it stops a finished session first. Each removal is a checkpoint.`;
    blockText = blockText.replace(/^- \*\*Remove worktrees only through the cleaner,\*\* .*$/m, next);
    if (cleaner.isLiteral) warnedLiteral = true;
  }
  // PACT-350: Codex's rules file allows this one form outside its sandbox (install-core.mjs's codexCleanerRulesText). Codex's
  // shell parser reads no word holding ~ or $, so the path is literal; one it can't quote keeps the shared line, and Codex asks.
  if (h.id === 'codex' && /^- \*\*Remove worktrees only through the cleaner,\*\* .*$/m.test(blockText)) {
    const cleaner = literalToolPath(home, 'cleaner.mjs', platform);
    if (cleaner.isLiteral) {
      const next = `- **Remove worktrees only through the cleaner,** \`node ${cleaner.text} show\`, then \`remove\` with its tags; it stops a finished session first. Each removal is a checkpoint.`;
      blockText = blockText.replace(/^- \*\*Remove worktrees only through the cleaner,\*\* .*$/m, () => next);
      warnedLiteral = true;
    }
  }
  if (warnedLiteral) {
    warn('its rules hold your literal home path for prefix-matched tool commands; sessions read that file and may quote it.');
  }
  const lines = blockText.split('\n');
  effortWarnings(lines, h, warn);
  return lines.flatMap(l => (MODELS_RE.test(l) ? [said, agentsLine].flatMap(t => (t ? ['', t] : [])) : [l])).join('\n');
}

/** A harness's rules, cut at the work line into its rules file and the work file. */
function cutWork(text, id) {
  const lines = text.split('\n');
  const at = lines.flatMap((l, i) => (WORK_RE.test(l) ? [i] : []));
  if (at.length !== 1) refuse('render-work', `the rules for ${id} hold ${at.length ? 'more than one' : 'no'} pact:work line, so they cannot be cut into the rules file and the work file.`);
  const head = lines.slice(0, at[0]);
  while (head.length && head[head.length - 1].trim() === '') head.pop();
  return { rules: `${head.join('\n')}\n`, work: lines.slice(at[0] + 1).join('\n') };
}

/** A Markdown file's frontmatter lines, their values by key, and the text after the closing ---. */
function frontmatter(text, what) {
  const m = FRONT_RE.exec(text.replaceAll('\r\n', '\n'));
  if (!m) refuse('render-frontmatter', `${what} has no frontmatter.`);
  const lines = m[1].split('\n');
  const values = new Map(lines.flatMap(l => (/^[A-Za-z][A-Za-z0-9_-]*: /.test(l) ? [[l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)]] : [])));
  return { values, rest: m[2] };
}

const unquoted = v => (/^".*"$/.test(v) ? v.slice(1, -1).replace(/\\(["\\])/g, '$1') : /^'.*'$/.test(v) ? v.slice(1, -1).replaceAll("''", "'") : v);

/** The tool names of a `tools:` value, `[A, B]` or `A, B`. */
const toolList = v => (v ?? '').replace(/^\[|\]$/g, '').split(',').map(s => s.trim()).filter(Boolean);

function claudeAgent(text, model) {
  return text.replace(/^(---\r?\n[\s\S]*?)^model: [^\r\n]*(\r?\n)/m, (_, head, eol) => (model === null ? head : `${head}model: ${model}${eol}`));
}

function codexAgent(name, text, model) {
  const { values, rest } = frontmatter(text, `the agent ${name}`);
  const body = rest.replace(/^\n/, '');
  if (body.includes("'''")) refuse('agent-toml', `the agent ${name} holds ''', which a Codex agent file cannot carry.`);
  const out = [`name = ${JSON.stringify(name)}`, `description = ${JSON.stringify(unquoted(values.get('description') ?? ''))}`];
  if (model !== null) out.push(`model = ${JSON.stringify(model)}`);
  if (values.has('effort')) out.push(`model_reasoning_effort = ${JSON.stringify(values.get('effort'))}`);
  out.push(`developer_instructions = '''\n${SHELL_READS}\n\n${body}'''`);
  out.push('', '[features]', ...CODEX_AGENT_OFF.map(k => `${k} = false`));
  return `${out.join('\n')}\n`;
}

// Claude Code's MCP allowlist/discovery entries: Antigravity subagents inherit configured MCP servers via call_mcp_tool.
/** @param {string} t */
const isClaudeMcpTool = t => t === 'ToolSearch' || t.startsWith('mcp__');
// Built-in local tools implied when an agent omits `tools:` and restricts via `disallowedTools:`.
const INHERITED_LOCAL_TOOLS = Object.freeze(['Read', 'Glob', 'Grep', 'Bash']);

// An Antigravity agent inherits the session's MCP servers, and call_mcp_tool writes whatever its
// tools list says. inheritMcp: false takes call_mcp_tool from each agent but behaviour-lens, whose browser checks need MCP.
const MCP_AGENTS = Object.freeze(['behaviour-lens']);
/** @param {string} name */
export const losesMcp = name => !MCP_AGENTS.includes(name);

/** @param {{ node: string, script: string } | null} search what starts the search server, or null when it can't be named */
function antigravityAgent(name, text, model, table, warn, search) {
  const { values, rest } = frontmatter(text, `the agent ${name}`);
  const blocked = new Set(toolList(values.get('disallowedTools')));
  const asked = values.has('tools')
    ? toolList(values.get('tools'))
    : values.has('disallowedTools')
      ? INHERITED_LOCAL_TOOLS.filter(t => !blocked.has(t))
      : [];
  const known = asked.filter(t => Object.hasOwn(table, t));
  // An empty list, or none at all, may mean every tool.
  if (!known.length || (asked.includes('Read') && !known.includes('Read'))) refuse('agent-tools', `the agent ${name} would reach Antigravity with no tools, or without Read.`);
  // An agent that keeps the session's servers searches with its shell: a server of its own would take the session's away (agy 1.6.3).
  const searches = losesMcp(name) && search !== null && SEARCH_TOOLS.some(t => asked.includes(t));
  const canSearch = searches || known.includes('Bash');
  for (const t of asked) if (!known.includes(t) && !isClaudeMcpTool(t) && !(canSearch && SEARCH_TOOLS.includes(t))) warn(`${name} loses the tool ${t}, which the pact has no name for there`);
  const head = [`name: ${name}`, `description: ${values.get('description') ?? ''}`, ...(model === null ? [] : [`model: ${model}`]), `tools: [${[...new Set(known.map(t => table[t]))].join(', ')}]`];
  if (losesMcp(name)) head.push('inheritMcp: false');
  // JSON's strings are YAML's too.
  if (searches) head.push('mcpServers:', '  - name: pact-search', `    command: ${JSON.stringify(search.node)}`, `    args: [${JSON.stringify(search.script)}]`);
  return `---\n${head.join('\n')}\n---\n${searches ? `\n${SEARCH_HINT}\n` : ''}${rest}`;
}

/** Map a valid agent effort to a harness's supported list: the highest supported effort <= request, else the lowest supported, or null when unrecognised. */
export function clampEffort(effort, allowed) {
  const idx = AGENT_EFFORTS.indexOf(effort);
  if (idx < 0) return null;
  if (allowed.includes(effort)) return effort;
  return [...allowed].reverse().find(e => AGENT_EFFORTS.indexOf(e) <= idx) ?? allowed[0];
}

/** The model one agent takes in a harness, null for none, and whether it comes from the role its file names. */
function agentModel(name, text, h, warn) {
  const { values } = frontmatter(text, `the agent ${name}`);
  const asked = values.get('model');
  // The harness's own model for this agent, over the one its role names; a model the source names stays.
  const own = ROLES.includes(asked) && h.agentModels ? (Object.hasOwn(h.agentModels, name) ? h.agentModels[name] : h.agentModels['*']) : undefined;
  let model = own ?? (asked === undefined ? null : modelFor(asked, h.models));
  // A role's model that takes its effort in its name takes the agent file's, clamped to what the harness supports.
  if (own === undefined && ROLES.includes(asked) && model?.includes(EFFORT_SLOT)) {
    const effort = unquoted((values.get('effort') ?? '').trim());
    const allowed = h.efforts ?? AGENT_EFFORTS;
    const taken = clampEffort(effort, allowed);
    if (!taken) refuse('agent-effort', `the agent ${name} sets no valid effort (${AGENT_EFFORTS.join(', ')}).`);
    if (taken !== effort) warn(`agent ${name} asks for effort ${effort}, which ${h.id} does not take; clamped to ${taken}`);
    model = model.replace(EFFORT_SLOT, taken);
  }
  return { model, byRole: own === undefined && ROLES.includes(asked) };
}

/** One agent in a harness's format, as [file name, text]. */
function agentFor(name, text, h, { model, byRole }, tables, warn, search) {
  const { format } = h.agents;
  if (format === 'codex-toml') return [`${name}.toml`, codexAgent(name, text, model)];
  // With any model in the file, Antigravity ignores the one a session names (PACT-384), so a role's model goes in the rules alone.
  if (format === 'antigravity-md') return [`${name}.md`, antigravityAgent(name, text, byRole ? null : model, tables[format], warn, search)];
  return [`${name}.md`, claudeAgent(text, model)];
}

/**
 * The display name of each agent's model in a harness whose sessions name it when they start the agent, by agent, or
 * null for a harness whose agent files name it. An agent whose file still names a model, or whose model has no display
 * name, is left out.
 */
function sessionNamed(models, h, warn) {
  if (h.agents.format !== 'antigravity-md' || !h.models) return null;
  const byRole = [...models].filter(([, m]) => m.byRole);
  const hasName = ([, { model }]) => Object.hasOwn(h.agentModelNames ?? {}, model);
  const unnamed = byRole.filter(a => !hasName(a)).map(([name]) => name);
  // The model can be the configuration's own, so it is never printed here.
  if (unnamed.length) warn(`agentModelNames holds no name for the model of ${unnamed.join(', ')}, so its rules name none there and ${unnamed.length > 1 ? 'they run' : 'it runs'} on the session’s model`);
  return new Map(byRole.filter(hasName).map(([name, { model }]) => [name, h.agentModelNames[model]]));
}

/** The rules' line telling a session which model to name for each agent, grouped by model, the largest group last; null when it would name none. */
function agentsLineFor(names, count) {
  if (!names?.size) return null;
  const groups = new Map();
  for (const name of [...names.keys()].sort()) groups.set(names.get(name), [...(groups.get(names.get(name)) ?? []), `\`${name}\``]);
  // The first of the largest groups: they stand in the order of their first agent's name.
  const [last, lastAgents] = [...groups].reduce((a, b) => (b[1].length > a[1].length ? b : a));
  groups.delete(last);
  const list = agents => (agents.length > 1 ? `${agents.slice(0, -1).join(', ')} and ${agents.at(-1)}` : agents[0]);
  // An agent left out is given no model, so "any other" may not stand for it.
  const rest = names.size < count ? list(lastAgents) : groups.size ? 'any other pact agent' : 'every pact agent';
  const parts = [...[...groups].map(([model, agents]) => `\`${model}\` for ${list(agents)}`), `\`${last}\` for ${rest}`];
  return `When you start an agent, set its Model: ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}` : parts[0]}.`;
}

/** Every command as a skill, once: the folder has a capability only when every harness that reads it has it. */
function skills(commands, readers, files) {
  const keep = (kind, c) => readers.every(h => h.capabilities.includes(c)) === (kind === 'if');
  const explicit = readers.some(h => h.capabilities.includes('explicit-skills'));
  for (const [name, text] of commands) {
    const { values, rest } = frontmatter(blocks(text.replaceAll('\r\n', '\n'), keep, `the command ${name}`), `the command ${name}`);
    const dir = `${RENDERED_REL}skills/pact-${name}`;
    // The command's own switch keeps its skill from the model: in SKILL.md for Antigravity, and as
    // Codex's policy file. A command that leaves the switch off, such as banish, gets neither.
    const locked = explicit && values.get('disable-model-invocation') === 'true';
    files.set(`${dir}/SKILL.md`, `---\nname: pact-${name}\ndescription: ${values.get('description') ?? ''}${locked ? '\ndisable-model-invocation: true' : ''}\n---\n${rest}`);
    if (locked) files.set(`${dir}/agents/openai.yaml`, SKILL_POLICY);
  }
}

/**
 * Every file the harnesses in `harnesses` receive, and the dry run's warnings.
 * `rules`, `agents` and `commands` are the configured texts, the latter two by
 * name; `tables` the tool names per agent format. `workflows` is the workflow
 * files' texts, whose tables may give a harness its own effort as the rules'
 * may, and `ids` every harness described, or null to check no name. `named` is
 * the agents' model names a harness's rules hold, by harness and agent, for a
 * harness whose agent files hold none. `node` is the Node that Antigravity's
 * agents start their search server with.
 */
export function renderHarnesses({ rules, agents, commands, harnesses, tables = TOOL_TABLES, home = null, platform = DEFAULT_PLATFORM, workflows = [], ids = null, node = 'node' }) {
  const files = new Map();
  const warnings = [];
  const inRules = new Map();
  const inCells = namedInCells([rules, ...workflows]);
  for (const id of ids === null ? [] : inCells.filter(n => !ids.includes(n))) warnings.push(`a tier or workflow table gives ${id} its own effort, and no harness has that id, so the cell's first effort holds for every harness: fix the name, or describe that harness under harnesses.own.`);
  let workText = null;
  for (const h of harnesses) {
    const parts = builtParts(h, tables);
    const root = `${RENDERED_REL}${h.id}`;
    const warn = why => warnings.push(`${h.id}: ${why}`);
    const claude = h.id === 'claude';
    const named = (path, found) => {
      if (claude) return;
      const own = Object.values(h.models ?? {}).map(m => m?.toLowerCase());
      for (const m of new Set(found)) if (!own.includes(m.toLowerCase())) warnings.push(`\`${path}\` names model \`${m}\`, which ${h.name} may not have`);
    };
    if (!h.models) warn(`it names no models, so its rules hold no models line${h.agentModels ? '.' : ' and its agents no model'}`);
    // A configured name can hold a provider account or project, so it is never printed here.
    else if (h.own || ['models', 'agentModelNames'].some(k => h.overrides.includes(k))) warn('its rules hold your configuration’s model names as written; sessions read that file and may quote it.');
    if (h.agentModels && (h.own || h.overrides.includes('agentModels'))) warn('its agent files hold your configuration’s model names as written; sessions read those files and may quote them.');

    for (const k of Object.keys(h.agentModels ?? {})) if (k !== '*' && !agents.has(k)) warn(`agentModels names ${k}, which is no agent of the pact`);

    const models = new Map(parts.agents ? [...agents].map(([name, source]) => [name, agentModel(name, source, h, warn)]) : []);
    const names = parts.agents ? sessionNamed(models, h, warn) : null;
    if (names) inRules.set(h.id, names);
    const { rules: text, work } = cutWork(rulesFor(rules, h, warn, home, platform, inCells, agentsLineFor(names, agents.size)), h.id);
    if (workText !== null && work !== workText) refuse('render-work-differs', 'the harnesses would not get the same work file.');
    workText = work;
    const size = new TextEncoder().encode(text).length;
    const { cap, sharedCap } = h.rules;
    const limit = Math.min(cap ?? Infinity, sharedCap ?? Infinity);
    if (size > limit) refuse('rules-cap', `the rules for ${h.id} take ${size} bytes, over its cap of ${limit}.`);
    if (sharedCap !== null && size > sharedCap / 2) warn(`the rules take ${size} of ${sharedCap} shared bytes; project files share the rest.`);
    files.set(`${root}/rules.md`, text);
    named(h.rules.path, text.match(MODEL_NAME_RE) ?? []);
    named('~/.pact/work.md', work.match(MODEL_NAME_RE) ?? []);

    if (parts.agents) {
      const script = literalHomePath(home, SEARCH_DEST, platform);
      // With no home folder, as on the builder's page, the path shows as <home>/…
      const search = parts.search && (script.isLiteral || home === null) ? { node, script: script.text } : null;
      if (parts.search && home !== null && agents.size) {
        warn(search ? `its read-only agents start ~/${SEARCH_DEST}, which reads and searches the open folder outside Antigravity's terminal sandbox; their files hold your literal home path and each answer starts with the open folder's, so sessions read both and may quote them.` : 'its read-only agents get no file search, since your home path holds a character the install does not write into an agent file.');
      }
      for (const [name, source] of agents) {
        const { model } = models.get(name);
        const [file, out] = agentFor(name, source, h, models.get(name), tables, warn, search);
        files.set(`${root}/agents/${file}`, out);
        const asked = frontmatter(source, `the agent ${name}`).values.get('model');
        if (model !== null && !ROLES.includes(asked)) named(`${h.agents.dir}/${file}`, [model]);
      }
    }
    if (parts.commands) for (const [name, source] of commands) files.set(`${root}/commands/pact/${name}.md`, blocksFor(source, h, `the command ${name}`));
  }
  if (workText !== null) files.set(WORK_RENDER, workText);
  const readers = harnesses.filter(h => builtParts(h, tables).skills);
  if (readers.length) skills(commands, readers, files);
  return { files, warnings, named: inRules };
}
