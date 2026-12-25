// What each harness receives: PACT-105 C5-C9 and C29, over the pure
// render in gates/harness-render.mts. neutral-home.test.mts runs it in a real
// install.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { renderHarnesses } from '../harness-render.mts';
import { parseKnown, resolveHarnesses } from '../harnesses.mts';
import { choiceText, parseChoice } from '../shared.mts';
import { runCore } from './gate-run.mts';
import { realAgents } from './payload.mts';
import { REPO, agent, assertPasses, lowestRulesCap, moduleResult, underRulesCap, withoutOpenMarks } from './text.mts';
import { tempDir } from './tree.mts';

const h = (id, over = {}) => ({
  id,
  name: id,
  rules: { path: `.${id}/RULES.md`, cap: null, sharedCap: null },
  agents: { dir: `.${id}/agents`, format: 'claude-md' },
  skills: null,
  commands: null,
  models: { planning: `${id}-plan`, executor: `${id}-exec`, light: `${id}-light` },
  capabilities: ['subagents'],
  own: false,
  overrides: [],
  ...over,
});
const CLAUDE = h('claude', { name: 'Claude Code', commands: { dir: '.claude/commands' }, models: { planning: 'opus', executor: 'sonnet', light: 'haiku' }, capabilities: ['subagents', 'cleaner', 'archive'] });
const CODEX = h('codex', { agents: { dir: '.codex/agents', format: 'codex-toml' }, skills: { dir: '.agents/skills' }, models: { planning: 'sol', executor: 'astra', light: null }, capabilities: ['subagents', 'explicit-skills'] });
const ANTI = h('antigravity', { agents: { dir: '.gemini/config/agents', format: 'antigravity-md' }, skills: { dir: '.gemini/config/skills' }, models: { planning: 'pro', executor: 'flash', light: 'flash' } });
// A harness with a skills folder and no capability for an explicit-only skill.
const NO_EXPLICIT = h('plain', { skills: { dir: '.plain/skills' } });

const RULES = [
  '# Rules',
  '<!-- pact:if cleaner -->',
  '- cleaner bullet',
  '<!-- pact:end -->',
  '<!-- pact:unless subagents -->',
  'run each lens in a separate session',
  '<!-- pact:end -->',
  'tiers',
  '<!-- pact:models -->',
  '',
  '<!-- pact:work -->',
  'the work text',
  '',
].join('\n');

const LENS = agent(['name: data-lens', 'description: Reads for leaks. Not for "style".', 'tools: [Read, Glob, Grep, WebFetch]', 'model: planning', 'effort: high'], '# data-lens\n\nRead.\n');
const SCOUT = agent(['name: scout', 'description: Searches.', 'tools: [Read]', 'model: light', 'effort: medium'], '# scout\n');
// The line every codex-toml agent file opens its instructions with.
const SHELL_READS = 'You have no Read, Glob or Grep tool here. Where these instructions name one, search and read with shell commands that only read files (`rg`, `ls`, `cat`, `Get-Content`): reading that way is not a command to stop at.';
const AGENTS = new Map([['data-lens', LENS], ['scout', SCOUT]]);
const TABLE = { Read: 'read_file' };
// How a rendered Antigravity agent starts the pact's search server, with no home folder given (PACT-368).
const SEARCH = ['mcpServers:', '  - name: pact-search', '    command: "node"', '    args: ["<home>/.pact/tools/search-mcp.mjs"]'];
const SEARCH_HINT = 'Here Glob and Grep are the tools `glob` and `grep` of the MCP server `pact-search`: call them with `call_mcp_tool`. Read is `read_file`.';

const command = (name, body) => `---\ndescription: The ${name} answer.\ndisable-model-invocation: true\n---\n\n# /${name}\n\n${body}`;
const COMMANDS = new Map([
  ['finis', command('finis', 'Check.\n<!-- pact:if archive -->\nArchive it.\n<!-- pact:end -->\n<!-- pact:unless archive -->\nNothing is outstanding; close this session.\n<!-- pact:end -->\n')],
  ['scry', command('scry', 'Say what waits.\n')],
]);

const render = (harnesses, over = {}) => renderHarnesses({ rules: RULES, agents: AGENTS, commands: COMMANDS, harnesses, tables: { 'antigravity-md': TABLE } as any, ...over });
const file = (r, rel) => {
  assert.ok(r.files.has(rel), `${rel} is rendered; got ${[...r.files.keys()].join(', ')}`);
  return r.files.get(rel);
};
const refuses = (fn, rule) => assert.throws(fn, (e: any) => e.rule === rule, rule);

test('C7, C29: each harness gets only the capability blocks it has, and a models line naming its own models', () => {
  const r = render([CLAUDE, CODEX, h('bare', { capabilities: [] })]);
  assert.equal(file(r, 'rendered/claude/rules.md'), '# Rules\n- cleaner bullet\ntiers\n\nHere the planning model is `opus`, the executor model `sonnet` and the light model `haiku`.\n');
  // No light model: the executor model stands in.
  assert.equal(file(r, 'rendered/codex/rules.md'), '# Rules\ntiers\n\nHere the planning model is `sol`, the executor model `astra` and the light model `astra`.\n');
  assert.match(file(r, 'rendered/bare/rules.md'), /^# Rules\nrun each lens in a separate session\ntiers\n/);
});

test('C29: a harness with no models gets no models line and no agent model, with a warning', () => {
  const r = render([h('plain', { models: null })]);
  assert.doesNotMatch(file(r, 'rendered/plain/rules.md'), /planning model is|pact:models/);
  assert.doesNotMatch(file(r, 'rendered/plain/agents/scout.md'), /^model:/m);
  assert.match(r.warnings.join('\n'), /^plain: it names no models/m);
});

test('C29: a models line that comes from the configuration warns that sessions may quote it, naming no model', () => {
  const w = render([{ ...CLAUDE, overrides: ['models'] }, CODEX, h('mine', { own: true }), h('bare', { own: true, models: null }), { ...ANTI, overrides: ['agentModelNames'] }]).warnings.filter(l => l.includes('may quote'));
  assert.deepEqual(w, [
    'claude: its rules hold your configuration’s model names as written; sessions read that file and may quote it.',
    'mine: its rules hold your configuration’s model names as written; sessions read that file and may quote it.',
    'antigravity: its rules hold your configuration’s model names as written; sessions read that file and may quote it.',
  ]);
});

test('C29: a model per agent from the configuration warns that the agent files hold it, naming no model', () => {
  const warned = render([{ ...ANTI, overrides: ['agentModels'], agentModels: { scout: 'acct-model' } }, h('mine', { own: true, models: null, agentModels: { '*': 'acct-model' } })]).warnings;
  const held = 'its agent files hold your configuration’s model names as written; sessions read those files and may quote them.';
  assert.deepEqual(warned.filter(l => /may quote|names no models/.test(l)), [`antigravity: ${held}`, 'mine: it names no models, so its rules hold no models line.', `mine: ${held}`]);
  assert.doesNotMatch(warned.join('\n'), /acct-model/);
});

test('a conditional block that does not close, holds another, or names no capability the pact knows, refuses', () => {
  refuses(() => render([CLAUDE], { rules: '<!-- pact:if cleaner -->\nx\n' }), 'render-block');
  refuses(() => render([CLAUDE], { rules: '<!-- pact:end -->\n' }), 'render-block');
  refuses(() => render([CLAUDE], { rules: '<!-- pact:if cleener -->\nx\n<!-- pact:end -->\n' }), 'render-block');
  refuses(() => render([CLAUDE], { rules: '<!-- pact:if cleaner -->\n<!-- pact:if cleaner -->\nx\n<!-- pact:end -->\n' }), 'render-block');
});

test('an agent with no frontmatter refuses', () => {
  refuses(() => render([CLAUDE], { agents: new Map([['scout', '# scout\n']]) }), 'render-frontmatter');
});

test('C6: rules over a harness cap refuse; above half a shared cap the dry run warns', () => {
  const capped = cap => h('c', { rules: { path: '.c/R.md', cap, sharedCap: null } });
  const size = Buffer.byteLength(file(render([capped(null)]), 'rendered/c/rules.md'));
  render([capped(size)]);
  refuses(() => render([capped(size - 1)]), 'rules-cap');
  const shared = sharedCap => render([h('s', { rules: { path: '.s/R.md', cap: null, sharedCap } })]).warnings.join('\n');
  const own = Buffer.byteLength(file(render([h('s')]), 'rendered/s/rules.md'));
  assert.doesNotMatch(shared(own * 2), /share the rest/);
  assert.match(shared(own * 2 - 1), /^s: the rules take \d+ of \d+ shared bytes; project files share the rest\./m);
  // A shared cap bounds the rules too.
  refuses(() => shared(own - 1), 'rules-cap');
});

// #PACT-349 C2
test('PACT-349: Codex rules over 32768 bytes render, with no shared-bytes warning', () => {
  const r = render([known('codex')], { rules: RULES.replace('tiers', `tiers\n${'x'.repeat(32768)}`) });
  assert.ok(Buffer.byteLength(file(r, 'rendered/codex/rules.md')) > 32768);
  assert.doesNotMatch(r.warnings.join('\n'), /share the rest/);
});

test('C5: a claude-md agent keeps its bytes but for the model its role names', () => {
  const r = render([CLAUDE]);
  assert.equal(file(r, 'rendered/claude/agents/data-lens.md'), LENS.replace('model: planning', 'model: opus'));
  assert.equal(file(r, 'rendered/claude/agents/scout.md'), SCOUT.replace('model: light', 'model: haiku'));
  const own = render([CLAUDE], { agents: new Map([['scout', SCOUT.replace('model: light', 'model: executor')]]) });
  assert.match(file(own, 'rendered/claude/agents/scout.md'), /^model: sonnet$/m);
});

test('C5: a codex-toml agent maps role and effort, drops tools, and every agent turns off what it may not use', () => {
  const r = render([CODEX]);
  assert.equal(
    file(r, 'rendered/codex/agents/data-lens.toml'),
    `name = "data-lens"\ndescription = "Reads for leaks. Not for \\"style\\"."\nmodel = "sol"\nmodel_reasoning_effort = "high"\ndeveloper_instructions = '''\n${SHELL_READS}\n\n# data-lens\n\nRead.\n'''\n\n[features]\napps = false\nplugins = false\nmemories = false\nrequest_permissions_tool = false\n`,
  );
  const scout = file(r, 'rendered/codex/agents/scout.toml');
  // So does an agent whose source names no read tool.
  const bare = render([CODEX], { agents: new Map([['scout', SCOUT.replace('tools: [Read]', 'tools: [WebFetch]')]]) });
  assert.ok(file(bare, 'rendered/codex/agents/scout.toml').includes(`developer_instructions = '''\n${SHELL_READS}\n\n# scout`));
  assert.match(scout, /^model = "astra"$/m);
  assert.match(scout, /^model_reasoning_effort = "medium"$/m);
  assert.match(scout, /\n\[features\]\napps = false\nplugins = false\nmemories = false\nrequest_permissions_tool = false\n$/);
  assert.doesNotMatch(scout, /^tools/m);
  refuses(() => render([CODEX], { agents: new Map([['scout', SCOUT.replace('# scout', "a ''' b")]]) }), 'agent-toml');
});

test('C5: an antigravity-md agent maps its tools, drops its model role and effort, and warns on each tool it has no name for', () => {
  const r = render([ANTI]);
  assert.equal(file(r, 'rendered/antigravity/agents/data-lens.md'), agent(['name: data-lens', 'description: Reads for leaks. Not for "style".', 'tools: [read_file]', 'inheritMcp: false', ...SEARCH], `${SEARCH_HINT}\n\n# data-lens\n\nRead.\n`));
  assert.match(r.warnings.join('\n'), /^antigravity: data-lens loses the tool WebFetch/m);
});

test('C5: a harness’s own model for an agent wins over the one its role names, in that harness alone, and a model the source names stays', () => {
  const own = { ...ANTI, models: { planning: 'neon-<effort>', executor: 'hydrogen-<effort>', light: 'flash' }, agentModels: { '*': 'flash', 'data-lens': 'pro' } };
  const r = render([own, CODEX]);
  assert.match(file(r, 'rendered/antigravity/agents/data-lens.md'), /^model: pro$/m);
  assert.match(file(r, 'rendered/antigravity/agents/scout.md'), /^model: flash$/m);
  assert.match(file(r, 'rendered/codex/agents/data-lens.toml'), /^model = "sol"$/m);
  // A model with <effort> in it tells the session where the effort comes from.
  assert.match(file(r, 'rendered/antigravity/rules.md'), /the planning model is `neon-<effort>`, the executor model `hydrogen-<effort>` and the light model `flash`\. For `<effort>`, take the effort the tier table gives\.$/m);
  assert.doesNotMatch(file(r, 'rendered/codex/rules.md'), /<effort>/);
  const named = render([own], { agents: new Map([['scout', SCOUT.replace('model: light', 'model: my-model')]]) });
  assert.match(file(named, 'rendered/antigravity/agents/scout.md'), /^model: my-model$/m);
});

test('C5: an antigravity agent whose tools come out empty or lose Read refuses', () => {
  const only = table => render([ANTI], { tables: { 'antigravity-md': table } });
  refuses(() => only({ Bash: 'run_command' }), 'agent-tools');
  refuses(() => only({ WebFetch: 'x' }), 'agent-tools');
  // No tools line may mean every tool.
  refuses(() => render([ANTI], { agents: new Map([['data-lens', LENS.replace('tools: [Read, Glob, Grep, WebFetch]\n', '')]]) }), 'agent-tools');
});

test('an antigravity harness takes no agents while the pact has no tool names for it', () => {
  const r = render([ANTI], { tables: { 'antigravity-md': {} } });
  assert.deepEqual([...r.files.keys()].filter(k => k.startsWith('rendered/antigravity/agents/')), []);
});

test("C5: the pact's own table gives each tool Antigravity's command line has its name there, and warns on the rest", () => {
  const all = agent(['name: all', 'description: All.', 'tools: [Read, Glob, Grep, Bash, WebFetch, WebSearch, PowerShell]', 'model: executor'], '# all\n');
  const r = render([ANTI], { agents: new Map([['all', all]]), tables: undefined });
  assert.match(file(r, 'rendered/antigravity/agents/all.md'), /^tools: \[read_file, run_command, search_web\]$/m);
  assert.deepEqual(r.warnings.filter(l => l.includes('loses')), ['WebFetch', 'PowerShell'].map(x => `antigravity: all loses the tool ${x}, which the pact has no name for there`));
});

// A shell is a tool an agent has only when its source lists one: the table never turns a reader into a runner.
// PACT-348: each agent but behaviour-lens is cut off from the session's MCP servers, through which it could write.
test("C5, PACT-348: each of the pact's agents renders for Antigravity, with a shell only where its source has one, and each but behaviour-lens without MCP", () => {
  const sources = new Map(Object.entries(realAgents()).map(([path, text]) => [path.slice('pact/agents/'.length, -'.md'.length), text.replaceAll('\r\n', '\n')]));
  const r = render([ANTI], { agents: sources, tables: undefined });
  assert.ok(sources.size >= 9, `${sources.size} agents`);
  for (const [name, source] of sources) {
    const out = file(r, `rendered/antigravity/agents/${name}.md`);
    const tools = /^tools: \[(.*)\]$/m.exec(out)[1].split(', ');
    assert.deepEqual(tools, ['read_file', ...(name === 'behaviour-lens' ? ['run_command'] : []), ...(name === 'adversarial-lens' ? ['search_web'] : [])], name);
    const wantsShell = /^tools:.*\bBash\b/m.test(source) || (!/^tools:/m.test(source) && /^disallowedTools:/m.test(source) && !/^disallowedTools:.*\bBash\b/m.test(source));
    assert.equal(tools.includes('run_command'), wantsShell, name);
    assert.doesNotMatch(out, /^model:/m, name);
    const cut = name !== 'behaviour-lens';
    assert.equal(/^---\n[^]*?^inheritMcp: false$[^]*?^---$/m.test(out), cut, `${name} inheritMcp`);
    // PACT-368 C1: the agents cut off from the session's servers get the pact's search server, and no other agent does.
    assert.equal(out.includes(`\n${SEARCH.join('\n')}\n---\n\n${SEARCH_HINT}\n`), cut, `${name} pact-search`);
    assert.equal(/mcpServers|pact-search/.test(out), cut, `${name} pact-search`);
  }
  assert.ok(sources.has('behaviour-lens') && sources.has('data-lens') && sources.has('scout'), 'both sides of the MCP cut are checked');
});

// PACT-368 C1, C4
test('PACT-368: an antigravity agent starts the search server by the Node and home folder given, and a home path the install will not write leaves it out with a warning', () => {
  const at = (home, platform, node) => render([ANTI], { tables: undefined, home, platform, node });
  const win = at('C:\\Users\\Alice Smith', 'win32', 'C:\\node\\node.exe');
  assert.match(file(win, 'rendered/antigravity/agents/data-lens.md'), /^mcpServers:\n {2}- name: pact-search\n {4}command: "C:\\\\node\\\\node\.exe"\n {4}args: \["C:\/Users\/Alice Smith\/\.pact\/tools\/search-mcp\.mjs"\]\n---$/m);
  assert.equal(win.warnings.filter(l => l.includes('their files hold your literal home path')).length, 1);
  const odd = at("/home/o'connor", 'linux', '/usr/bin/node');
  assert.doesNotMatch(file(odd, 'rendered/antigravity/agents/data-lens.md'), /mcpServers|pact-search/);
  assert.ok(odd.warnings.some(l => l.startsWith('antigravity: its read-only agents get no file search')), odd.warnings.join('\n'));
  assert.ok(odd.warnings.includes('antigravity: data-lens loses the tool Grep, which the pact has no name for there'));
});

// #PACT-282 C2
test('PACT-282 C2: antigravity-md skips loses-tool warnings for ToolSearch and mcp__* while keeping other warnings and agent-tools refusals', () => {
  const browser = agent(['name: browser-lens', 'description: Checks browser.', 'tools: [Read, Glob, Grep, Bash, PowerShell, ToolSearch, mcp__Claude_Browser__*, mcp__chrome-devtools__*, mcp__playwright__*, CustomUnknown]', 'model: planning'], '# browser-lens\n');
  const r = render([ANTI], { agents: new Map([['browser-lens', browser]]), tables: undefined });
  assert.match(file(r, 'rendered/antigravity/agents/browser-lens.md'), /^tools: \[read_file, run_command\]$/m);
  const loses = r.warnings.filter(l => l.includes('loses'));
  assert.deepEqual(loses, [
    'antigravity: browser-lens loses the tool PowerShell, which the pact has no name for there',
    'antigravity: browser-lens loses the tool CustomUnknown, which the pact has no name for there',
  ]);
  const mcpOnly = agent(['name: mcp-only', 'description: MCP only.', 'tools: [ToolSearch, mcp__chrome-devtools__*]', 'model: planning'], '# mcp-only\n');
  refuses(() => render([ANTI], { agents: new Map([['mcp-only', mcpOnly]]), tables: undefined }), 'agent-tools');

  const noShell = agent(['name: no-shell', 'description: Read only.', 'disallowedTools: Write, Bash', 'model: planning'], '# no-shell\n');
  const rNoShell = render([ANTI], { agents: new Map([['no-shell', noShell]]), tables: undefined });
  assert.match(file(rNoShell, 'rendered/antigravity/agents/no-shell.md'), /^tools: \[read_file\]$/m);
  const allBlocked = agent(['name: none', 'description: None.', 'disallowedTools: Read, Glob, Grep, Bash', 'model: planning'], '# none\n');
  refuses(() => render([ANTI], { agents: new Map([['none', allBlocked]]), tables: undefined }), 'agent-tools');
});

// #PACT-282 C1, C2, C3
test('PACT-282 C1-C3: real behaviour-lens inherits session MCP tools via disallowedTools in Claude, maps clean tools in Antigravity, and keeps locked features in Codex', () => {
  const sources = new Map(Object.entries(realAgents()).map(([path, text]) => [path.slice('pact/agents/'.length, -'.md'.length), text.replaceAll('\r\n', '\n')]));
  const source = sources.get('behaviour-lens');
  const r = render([CLAUDE, ANTI, CODEX], { agents: new Map([['behaviour-lens', source]]), tables: undefined });

  const claudeOut = file(r, 'rendered/claude/agents/behaviour-lens.md');
  assert.doesNotMatch(claudeOut, /^tools:/m);
  assert.doesNotMatch(claudeOut, /mcp__/);
  assert.match(claudeOut, /^disallowedTools: Write, Edit, NotebookEdit, Agent$/m);

  const antiOut = file(r, 'rendered/antigravity/agents/behaviour-lens.md');
  assert.match(antiOut, /^tools: \[read_file, run_command\]$/m);
  assert.deepEqual(r.warnings.filter(l => l.includes('loses')), []);

  const codexOut = file(r, 'rendered/codex/agents/behaviour-lens.toml');
  assert.match(codexOut, /\n\[features\]\napps = false\nplugins = false\nmemories = false\nrequest_permissions_tool = false\n$/);
  const body = source.replace(/^---\n[\s\S]*?\n---\n+/, '');
  assert.ok(codexOut.includes(body), 'codex behaviour-lens embeds full instructions body');
});

// #PACT-141 C2
test("C9: a skill keeps its command's own disable-model-invocation where a harness can hold it, and gains it nowhere", () => {
  const open = new Map([['scry', COMMANDS.get('scry').replace('disable-model-invocation: true\n', '')]]);
  const skill = r => file(r, 'rendered/skills/pact-scry/SKILL.md');
  assert.match(skill(render([CODEX])), /^---\nname: pact-scry\ndescription: The scry answer\.\ndisable-model-invocation: true\n---\n/);
  assert.doesNotMatch(skill(render([CODEX], { commands: open })), /disable-model-invocation/);
  assert.doesNotMatch(skill(render([NO_EXPLICIT])), /disable-model-invocation/);
});

// #PACT-332 C6
test('C9: a command that leaves disable-model-invocation off gets no Codex policy file and no switch in its Antigravity skill; a locked one keeps both', () => {
  const open = new Map([...COMMANDS, ['scry', COMMANDS.get('scry').replace('disable-model-invocation: true\n', '')]]);
  const anti = { ...ANTI, capabilities: ['subagents', 'explicit-skills'] };
  for (const harnesses of [[CODEX], [anti], [CODEX, anti]]) {
    const r = render(harnesses, { commands: open });
    assert.ok(!r.files.has('rendered/skills/pact-scry/agents/openai.yaml'), 'the unlocked command has no policy file');
    assert.doesNotMatch(file(r, 'rendered/skills/pact-scry/SKILL.md'), /disable-model-invocation/);
    assert.equal(file(r, 'rendered/skills/pact-finis/agents/openai.yaml'), 'policy:\n  allow_implicit_invocation: false\n');
    assert.match(file(r, 'rendered/skills/pact-finis/SKILL.md'), /^disable-model-invocation: true$/m);
  }
});

// #PACT-141 C2
test('C9: commands stay commands where there is a commands folder, under commands/pact/, with the blocks resolved', () => {
  const r = render([CLAUDE]);
  assert.equal(file(r, 'rendered/claude/commands/pact/finis.md'), command('finis', 'Check.\nArchive it.\n'));
  assert.deepEqual([...r.files.keys()].filter(k => k.startsWith('rendered/skills/')), []);
});

// #PACT-141 C2
test('C9: every command becomes a pact- skill where there is a skills folder, kept from the model where a harness allows', () => {
  const r = render([CODEX, ANTI]);
  assert.equal(file(r, 'rendered/skills/pact-finis/SKILL.md'), '---\nname: pact-finis\ndescription: The finis answer.\ndisable-model-invocation: true\n---\n\n# /finis\n\nCheck.\nNothing is outstanding; close this session.\n');
  for (const name of COMMANDS.keys()) assert.equal(file(r, `rendered/skills/pact-${name}/agents/openai.yaml`), 'policy:\n  allow_implicit_invocation: false\n');
  assert.deepEqual([...render([NO_EXPLICIT]).files.keys()].filter(k => k.endsWith('openai.yaml')), []);
  assert.deepEqual([...r.files.keys()].filter(k => k.includes('/commands/')), []);
});

// #PACT-141 C2
test('C7, C9: the one shared skill folder counts a capability only when every harness that reads it has it', () => {
  const some = h('other', { skills: { dir: '.other/skills' }, capabilities: ['archive'] });
  assert.match(file(render([some]), 'rendered/skills/pact-finis/SKILL.md'), /Archive it\./);
  const mixed = file(render([some, CODEX]), 'rendered/skills/pact-finis/SKILL.md');
  assert.doesNotMatch(mixed, /Archive it\./);
  assert.match(mixed, /\nNothing is outstanding; close this session\.\n$/);
});

// PACT-358: the limit below is the lowest cap any known harness sets, so a harness with a lower one lowers it.
test('PACT-358: the rules limit is the lowest rules cap or shared cap of any known harness; a text at it fails, and a list with no cap is refused', () => {
  assert.equal(lowestRulesCap([{ id: 'a', rules: { cap: 30000 } }, { id: 'b', rules: { sharedCap: 20000 } }, { id: 'c', rules: { cap: 25000, sharedCap: 22000 } }, { id: 'd' }]), 20000, 'a shared cap can be the lowest');
  assert.equal(lowestRulesCap([{ id: 'a', rules: { cap: 15000, sharedCap: 32768 } }, { id: 'b', rules: { sharedCap: 20000 } }]), 15000, 'a cap can be the lowest');
  assert.throws(() => lowestRulesCap([{ id: 'a', rules: {} }]), /no known harness sets a rules cap/);
  assert.equal(underRulesCap('é'.repeat(9999), 20000), true, 'one byte under the limit passes');
  assert.equal(underRulesCap('é'.repeat(10000), 20000), false, 'a text at the limit, counted in bytes, fails');
});

// #PACT-141 C7; #PACT-142 C1; PACT-358 (the limit from harnesses/known.json)
test('C7: rendered rules across Claude, Codex, and Antigravity stay within harness caps, configured or not', t => {
  const out = tempDir(t, 'pact-c7-out-');
  const made = runCore('render', [join(REPO, 'pact', 'rules.md'), out, tempDir(t, 'pact-c7-home-'), join(REPO, 'builder', 'default-config')]);
  assertPasses(moduleResult(made.code, made.stdout, made.stderr));
  const configured = readFileSync(join(out, 'CLAUDE.md'), 'utf8');
  const harnesses = ['claude', 'codex', 'antigravity'].map(known);
  const r = render(harnesses, { rules: configured, agents: new Map(), commands: new Map() });
  const limit = lowestRulesCap(parseKnown(readFileSync(join(REPO, 'harnesses', 'known.json'), 'utf8')));
  for (const h of harnesses) {
    const text = rulesOf(r, h.id);
    assert.ok(underRulesCap(text, limit), `${h.id}: configured ${Buffer.byteLength(text)} < ${limit}`);
    if (h.rules.cap) assert.ok(Buffer.byteLength(text) <= h.rules.cap, `${h.id}: ${Buffer.byteLength(text)} <= ${h.rules.cap}`);
  }
  const bareRules = withoutOpenMarks(readFileSync(join(REPO, 'pact', 'rules.md'), 'utf8'));
  const br = render(harnesses, { rules: bareRules, agents: new Map(), commands: new Map() });
  for (const h of harnesses) {
    const text = rulesOf(br, h.id);
    assert.ok(underRulesCap(text, limit), `${h.id}: unconfigured ${Buffer.byteLength(text)} < ${limit}`);
  }
});

test('C8: a model named outright warns in each harness but Claude Code, unless it is that harness’s own', () => {
  const named = { rules: `${RULES.replace('tiers', 'tiers on Opus')}Plan on Opus, build on Sonnet, search on claude-haiku-5-5.\n`, agents: new Map([['scout', SCOUT.replace('model: light', 'model: my-model')]]) };
  const w = render([CLAUDE, CODEX, h('own', { models: { planning: 'opus', executor: 'my-model', light: null } })], named).warnings.filter(l => l.includes('names model'));
  assert.deepEqual(w.sort(), [
    '`.codex/RULES.md` names model `Opus`, which codex may not have',
    '`~/.pact/work.md` names model `Opus`, which codex may not have',
    '`~/.pact/work.md` names model `Sonnet`, which codex may not have',
    '`~/.pact/work.md` names model `claude-haiku-5-5`, which codex may not have',
    '`.codex/agents/scout.toml` names model `my-model`, which codex may not have',
    '`~/.pact/work.md` names model `Sonnet`, which own may not have',
    '`~/.pact/work.md` names model `claude-haiku-5-5`, which own may not have',
  ].map(l => l.replace('.codex/RULES.md', CODEX.rules.path)).sort());
  assert.match(file(render([CODEX], named), 'rendered/codex/agents/scout.toml'), /^model = "my-model"$/m);
});

// ------------------------------------------------------------ per-harness tier efforts and agent efforts (PACT-111)

/** The known harness `id`, as the install resolves it. */
const known = id => resolveHarnesses({ known: parseKnown(readFileSync(join(REPO, 'harnesses', 'known.json'), 'utf8')), home: '/home/user', platform: 'linux', inWorkTree: null }).find(x => x.id === id);

const TIERED = [
  '| Tier | Fits | Plan | Build |',
  '| --- | --- | --- | --- |',
  '| **Quick** | small | none | executor model, low |',
  '| **Standard** | a spec | planning model, medium | executor model, high |',
  '',
  '| Stage | Quick | Standard | Sensitive route |',
  '| --- | --- | --- | --- |',
  '| Plan | planning model, low | planning model, medium | planning model, high |',
  '| Design | skipped | planning model, medium | planning model, high |',
  '| Build | executor model, low | executor model, high | executor model, high |',
  '| Test | executor model, low | executor model, high | executor model, high |',
  '',
  '<!-- pact:work -->',
  '',
].join('\n');
const tiered = (harness, rules = TIERED) => render([harness], { rules, agents: new Map(), commands: new Map() });
const rulesOf = (r, id) => file(r, `rendered/${id}/rules.md`);

// PACT-111 C4.
test('with the default configuration, Codex’s tier and workflow tables read the same as Claude Code’s', t => {
  const out = tempDir(t, 'pact-tier-out-');
  const made = runCore('render', [join(REPO, 'pact', 'rules.md'), out, tempDir(t, 'pact-tier-home-'), join(REPO, 'builder', 'default-config')]);
  assertPasses(moduleResult(made.code, made.stdout, made.stderr));
  const rules = readFileSync(join(out, 'CLAUDE.md'), 'utf8');
  const r = render([known('claude'), known('codex')], { rules, agents: new Map(), commands: new Map() });
  const rows = id => `${rulesOf(r, id)}${file(r, 'rendered/work.md')}`.split('\n').filter(l => l.startsWith('|')).map(l => l.split('|').map(c => c.trim()));
  const claude = rows('claude');
  const codex = rows('codex');
  // A render that lost the tables would compare two empty lists.
  assert.ok(claude.some(r => r[1] === 'Tier') && claude.some(r => r[1] === 'Workflow'), 'the Claude rows hold the tier and workflow tables');
  assert.equal(codex.length, claude.length);
  const changed = [];
  let header = null;
  claude.forEach((row, i) => {
    if (row[1] === 'Tier' || row[1] === 'Workflow') header = row;
    row.forEach((cell, j) => {
      if (codex[i][j] !== cell) changed.push([row[1], header[j], cell, codex[i][j]]);
    });
  });
  assert.deepEqual(changed, []);
});

// PACT-382: the one source is cut at its work line.
test('the rules are cut at the work line into each harness’s rules file and one work file, and a line that is missing or doubled refuses', () => {
  const r = render([CLAUDE, CODEX]);
  assert.equal(file(r, 'rendered/work.md'), 'the work text\n');
  for (const id of ['claude', 'codex']) assert.doesNotMatch(rulesOf(r, id), /the work text|pact:work/);
  refuses(() => render([CLAUDE], { rules: 'no line\n' }), 'render-work');
  refuses(() => render([CLAUDE], { rules: '<!-- pact:work -->\n<!-- pact:work -->\n' }), 'render-work');
  refuses(() => render([CLAUDE, CODEX], { rules: 'a\n<!-- pact:work -->\n<!-- pact:if cleaner -->\nb\n<!-- pact:end -->\n' }), 'render-work-differs');
});

const SLOTTED = { models: { planning: 'neon-<effort>', executor: 'hydro-<effort>', light: 'tiny' }, efforts: ['low', 'medium', 'high', 'xhigh'] };

// PACT-111 C8; PACT-135.
test('an agent whose role maps to a model holding <effort> takes its file’s effort, valid out-of-range efforts clamp with a warning, and empty or unknown efforts refuse', () => {
  const slot = h('slot', SLOTTED);
  const r = render([slot]);
  assert.match(file(r, 'rendered/slot/agents/data-lens.md'), /^model: neon-high$/m);
  assert.match(file(r, 'rendered/slot/agents/scout.md'), /^model: tiny$/m);
  const lens = to => ({ agents: new Map([['data-lens', LENS.replace('effort: high\n', to)]]) });
  const above = render([slot], lens('effort: max\n'));
  assert.match(file(above, 'rendered/slot/agents/data-lens.md'), /^model: neon-xhigh$/m);
  assert.deepEqual(above.warnings.filter(l => l.includes('clamped')), ['slot: agent data-lens asks for effort max, which slot does not take; clamped to xhigh']);
  assert.ok(!above.warnings.some(l => l.includes('neon')), 'clamp warning never prints the configured model name');
  const below = render([h('slot', { ...SLOTTED, efforts: ['medium', 'high'] })], lens('effort: low\n'));
  assert.match(file(below, 'rendered/slot/agents/data-lens.md'), /^model: neon-medium$/m);
  assert.deepEqual(below.warnings.filter(l => l.includes('clamped')), ['slot: agent data-lens asks for effort low, which slot does not take; clamped to medium']);
  const gap = render([h('slot', { ...SLOTTED, efforts: ['low', 'high'] })], lens('effort: medium\n'));
  assert.match(file(gap, 'rendered/slot/agents/data-lens.md'), /^model: neon-low$/m);
  assert.deepEqual(gap.warnings.filter(l => l.includes('clamped')), ['slot: agent data-lens asks for effort medium, which slot does not take; clamped to low']);
  // Bad cases: missing or unrecognised efforts still refuse agent-effort.
  refuses(() => render([slot], lens('effort: ultra\n')), 'agent-effort');
  refuses(() => render([slot], lens('')), 'agent-effort');
  // With no efforts named, the harness takes all five.
  const bare = render([h('slot', { ...SLOTTED, efforts: null })], lens('effort: "max"\n'));
  assert.match(file(bare, 'rendered/slot/agents/data-lens.md'), /^model: neon-max$/m);
  assert.deepEqual(bare.warnings.filter(l => l.includes('clamped')), []);
});

// PACT-111 C8.
test('a table cell at an effort the harness does not take warns, naming the tier, stage and effort and never the model', () => {
  const rules = TIERED.replace('| a spec | planning model, medium |', '| a spec | planning model, max |')
    .replace('| Build | executor model, low |', '| Build | light model, max |')
    .replace('| Test | executor model, low |', '| Test | executor model, max |');
  assert.deepEqual(tiered(h('slot', SLOTTED), rules).warnings.filter(l => l.includes('effort')), [
    'slot: its tables give Standard Plan the effort max, which it does not take',
    'slot: its tables give Quick Test the effort max, which it does not take',
  ]);
  // With no efforts named, the harness takes all five.
  assert.deepEqual(tiered(h('slot', { ...SLOTTED, efforts: null }), rules).warnings.filter(l => l.includes('effort')), []);
});

// PACT-376 C1, C3, C4: a cell's brackets give one harness its own effort.
test('PACT-376: only a harness a tier or workflow cell names gains the sentence on it, and a name no harness has warns', () => {
  const own = id => `Where a table cell names \`${id}\`, take the effort given there instead of the cell's first.`;
  const cell = 'executor model, high (claude: low, slot: medium, gone: low)';
  const rules = RULES.replace('tiers', `| Tier | Build |\n| --- | --- |\n| **Quick** | ${cell} |`);
  const ids = ['claude', 'codex', 'slot'];
  const harnesses = [CLAUDE, CODEX, h('slot', { models: null })];
  const inTiers = render(harnesses, { rules, ids });
  assert.match(rulesOf(inTiers, 'claude'), new RegExp(`the light model \`haiku\`\\. ${own('claude').replaceAll('.', '\\.')}$`, 'm'));
  assert.doesNotMatch(rulesOf(inTiers, 'codex'), /Where a table cell names/);
  assert.ok(rulesOf(inTiers, 'slot').includes(`\n${own('slot')}\n`), 'a harness with no models still learns of its cell');
  const unknown = r => r.warnings.filter(l => l.includes('no harness has that id'));
  assert.deepEqual(unknown(inTiers).map(l => l.split(',')[0]), ['a tier or workflow table gives gone its own effort']);
  const inWorkflow = render([CLAUDE], { workflows: [`| Stage | Quick |\n| --- | --- |\n| Build | ${cell} |\n`], ids: [...ids, 'gone'] });
  assert.ok(rulesOf(inWorkflow, 'claude').includes(own('claude')));
  assert.deepEqual(unknown(inWorkflow), []);
});

// PACT-376 C1: the efforts a harness is warned about are the ones it would run at.
test('PACT-376: the warning on an effort a harness does not take reads the harness\'s own effort', () => {
  const rules = effort => TIERED.replace('| Build | executor model, low |', `| Build | executor model, ${effort} |`);
  const warned = effort => tiered(h('slot', SLOTTED), rules(effort)).warnings.filter(l => l.includes('does not take'));
  assert.deepEqual(warned('max (slot: high)'), []);
  assert.deepEqual(warned('high (slot: max)'), ['slot: its tables give Quick Build the effort max, which it does not take']);
});

// PACT-376 C3, C4, C5.
test('PACT-376: a cell reads back as written, and a bad one is no choice', () => {
  const efforts = ['low', 'medium', 'high'];
  for (const text of ['executor model, medium', 'my-model, low (claude: high)', 'executor model, medium (claude: low, my-own: high)']) assert.equal(choiceText(parseChoice(text, efforts)), text);
  for (const bad of ['executor model', 'executor model, medium (claude: fast)', 'executor model, medium (claude: low, claude: high)', 'executor model, medium (claude: low', 'executor model, medium ()', 'executor model, medium (Claude: low)']) assert.equal(parseChoice(bad, efforts), null, bad);
});

const realAgentTexts = () => new Map(Object.entries(realAgents()).map(([path, text]) => [path.slice('pact/agents/'.length, -'.md'.length), text.replaceAll('\r\n', '\n')]));
/** The line of a harness's rules that names its agents' models, or null. */
const agentsLine = (r, id = 'antigravity') => /^When you start an agent, .*$/m.exec(file(r, `rendered/${id}/rules.md`))?.[0] ?? null;

// PACT-384 C8.
test('PACT-384 C8: Antigravity’s agent files name no model, and one line after its models line names every agent’s model and effort', () => {
  const agents = realAgentTexts();
  const at = over => render([known('claude'), known('codex'), known('antigravity')], { agents: new Map([...agents, ...over]), tables: undefined });
  const r = at([]);
  for (const name of agents.keys()) assert.doesNotMatch(file(r, `rendered/antigravity/agents/${name}.md`), /^model:/m, name);
  assert.match(file(r, 'rendered/antigravity/rules.md'), /^Here the planning model is .*\n\nWhen you start an agent, /m);
  assert.equal(agentsLine(r), 'When you start an agent, set its Model: `Gemini Neon (High)` for `adversarial-lens` and `data-lens`, `Gemini Helium (Low)` for `scout`, and `Gemini Neon (Medium)` for any other pact agent.');
  assert.deepEqual([agentsLine(r, 'claude'), agentsLine(r, 'codex')], [null, null]);
  assert.deepEqual(r.warnings.filter(l => l.includes('session’s model')), []);
  // An agent's own setting shows, its effort clamped to one Antigravity takes.
  const changed = at([['scout', agents.get('scout').replace('model: light', 'model: planning').replace('effort: low', 'effort: max')]]);
  assert.match(agentsLine(changed), /, `Gemini Neon \(XHigh\)` for `scout`, and /);
  assert.equal(file(changed, 'rendered/work.md'), file(r, 'rendered/work.md'));
});

// PACT-384 C8.
test('PACT-384 C8: an agent the line cannot name is given no model by it, and every other one is named in full', () => {
  const three = new Map(['a', 'b', 'c'].map(n => [n, SCOUT.replace('name: scout', `name: ${n}`)]));
  const anti = (over?) => ({ ...known('antigravity'), ...over });
  const full = 'When you start an agent, set its Model: `Gemini Helium (Medium)` for `b` and `c`.';
  // Its own model in this harness.
  const own = render([anti({ agentModels: { a: 'flash' } })], { agents: three });
  assert.equal(agentsLine(own), full);
  assert.match(file(own, 'rendered/antigravity/agents/a.md'), /^model: flash$/m);
  // The agent format decides, not the harness's id.
  const mine = render([anti({ id: 'mine', own: true, agentModels: { a: 'flash' } })], { agents: three });
  assert.equal(agentsLine(mine, 'mine'), full);
  // A plain model name in every harness.
  const plain = render([anti()], { agents: new Map([...three, ['a', three.get('a').replace('model: light', 'model: my-model')]]) });
  assert.equal(agentsLine(plain), full);
  assert.match(file(plain, 'rendered/antigravity/agents/a.md'), /^model: my-model$/m);
  // A model with no display name: the dry run says so, and never prints the model.
  const unnamed = render([anti({ models: { planning: 'acct-model', executor: 'e', light: 'gemini-helium-<effort>' } })], { agents: new Map([...three, ['a', three.get('a').replace('model: light', 'model: planning')]]) });
  assert.equal(agentsLine(unnamed), full);
  assert.doesNotMatch(file(unnamed, 'rendered/antigravity/agents/a.md'), /^model:/m);
  assert.deepEqual(unnamed.warnings.filter(l => l.includes('session’s model')), ['antigravity: agentModelNames holds no name for the model of a, so its rules name none there and it runs on the session’s model']);
  assert.doesNotMatch(unnamed.warnings.join('\n'), /acct-model/);
  // Every agent left out: no line at all.
  assert.equal(agentsLine(render([anti({ agentModels: { '*': 'inherit' } })], { agents: three })), null);
});

// PACT-384 C8.
test('PACT-384 C8: the largest group comes last, on a tie the first agent’s, and one group covers every agent', () => {
  const each = efforts => new Map(Object.entries(efforts).map(([n, e]) => [n, SCOUT.replace('name: scout', `name: ${n}`).replace('effort: medium', `effort: ${e}`)]));
  const line = efforts => agentsLine(render([known('antigravity')], { agents: each(efforts) }));
  assert.equal(line({ d: 'high', c: 'high', b: 'low', a: 'low' }), 'When you start an agent, set its Model: `Gemini Helium (High)` for `c` and `d`, and `Gemini Helium (Low)` for any other pact agent.');
  assert.equal(line({ a: 'low', b: 'low' }), 'When you start an agent, set its Model: `Gemini Helium (Low)` for every pact agent.');
});

// PACT-111 C1.
test('an agentModels key naming no pact agent warns', () => {
  const w = render([h('mine', { agentModels: { '*': 'a', scout: 'b', 'data-lense': 'c' } })]).warnings.filter(l => l.includes('agentModels'));
  assert.deepEqual(w, ['mine: agentModels names data-lense, which is no agent of the pact']);
});

// PACT-111 C5.
test('Codex’s agent files, rendered from its known description, keep their bytes', () => {
  const r = render([known('codex')]);
  const off = '\n\n[features]\napps = false\nplugins = false\nmemories = false\nrequest_permissions_tool = false\n';
  assert.equal(file(r, 'rendered/codex/agents/data-lens.toml'), `name = "data-lens"\ndescription = "Reads for leaks. Not for \\"style\\"."\nmodel = "gpt-6.3-astra"\nmodel_reasoning_effort = "high"\ndeveloper_instructions = '''\n${SHELL_READS}\n\n# data-lens\n\nRead.\n'''${off}`);
  assert.equal(file(r, 'rendered/codex/agents/scout.toml'), `name = "scout"\ndescription = "Searches."\nmodel = "gpt-6.2-sol"\nmodel_reasoning_effort = "medium"\ndeveloper_instructions = '''\n${SHELL_READS}\n\n# scout\n'''${off}`);
});

// #PACT-122 #PACT-119 C9
test('C9: identity rules render per provider for codex and antigravity, antigravity within its cap, strip for settings-env and custom own harnesses, and leave default render unchanged', t => {
  const renderWithIdentity = on => {
    const hm = tempDir(t, 'pact-id-render-home-');
    const out = tempDir(t, 'pact-id-render-out-');
    if (on !== null) {
      const pactDir = join(hm, '.pact');
      mkdirSync(pactDir, { recursive: true });
      writeFileSync(join(pactDir, 'config.json'), JSON.stringify({ schema: 1, settings: { 'agent-identity': on } }));
    }
    const res = runCore('render', [join(REPO, 'pact', 'rules.md'), out, hm, join(REPO, 'builder', 'default-config')]);
    assertPasses(moduleResult(res.code, res.stdout, res.stderr));
    return readFileSync(join(out, 'CLAUDE.md'), 'utf8');
  };
  const offRules = renderWithIdentity(false);
  const onRules = renderWithIdentity(true);
  const own = h('mine', { capabilities: [] });
  const list = [known('claude'), known('codex'), known('antigravity'), own];
  const offOut = render(list, { rules: offRules, agents: new Map(), commands: new Map() });
  const onOut = render(list, { rules: onRules, agents: new Map(), commands: new Map() });
  const stripNotice = s => s.replace(/\*\*Configuration in effect\.\*\*[^\n]*\nValues set:[^\n]*\n/, '');

  // Off produces zero identity text across all harnesses.
  for (const id of ['claude', 'codex', 'antigravity', 'mine']) {
    const text = rulesOf(offOut, id);
    assert.doesNotMatch(text, /__PACT_PROVIDER__|Use your pinned GitHub App/);
  }
  // On renders the rule for claude, codex and antigravity, with the 401 guidance, and strips it for unknown providers (mine).
  // PACT-287 S3.D13: Claude Code and Codex get the one gh-app-auth form; neither names the old helper.
  for (const id of ['claude', 'codex']) {
    const text = rulesOf(onOut, id);
    assert.doesNotMatch(text, /__PACT_PROVIDER__|GIT_CONFIG_GLOBAL|gh-app\.mjs|--provider/, id);
    assert.ok(text.includes('Plain `gh` failing with 401 is expected'), `${id} 401 guidance`);
    assert.ok(text.includes('take the app route without asking'), `${id} no-ask guidance`);
    assert.ok(text.includes('`gh app-auth exec --repo github.com/<owner>/<repo> "--" gh <args>`'), `${id} gh form`);
    assert.ok(text.includes('git to github.com just works'), `${id} git`);
    assert.ok(text.includes('the poster'), `${id} poster`);
  }
  assert.doesNotMatch(rulesOf(onOut, 'mine'), /__PACT_PROVIDER__|Use your pinned GitHub App/);

  // PACT-287 S3.D8: Antigravity gets the two literal per-command forms; with no home, the path is named, not filled.
  const agText = rulesOf(onOut, 'antigravity');
  assert.doesNotMatch(agText, /__PACT_PROVIDER__|GIT_CONFIG_GLOBAL|gh-app\.mjs|--provider/);
  assert.ok(agText.includes('Plain `gh` failing with 401 is expected'), 'antigravity 401 guidance');
  assert.ok(agText.includes('take the app route without asking'), 'antigravity no-ask guidance');
  assert.ok(agText.includes('gh as `gh app-auth exec --repo github.com/<owner>/<repo> "--" gh <args>`'), 'antigravity gh form');
  assert.ok(agText.includes('every git command as `git -c "include.path=<home>/.pact/gh-app-antigravity.gitconfig" <args>`, that `-c` first, with <home> your home folder\'s absolute path written with `/`'), 'antigravity git form');
  assert.ok(agText.includes('`node "$HOME/.pact/tools/poster.mjs"` (when on), as its own unchained command'), 'antigravity poster');
  assert.ok(Buffer.byteLength(agText, 'utf8') <= 24000, 'antigravity within 24000 bytes');

  // PACT-215 C7: passing `home` embeds literal paths (no $HOME / $env:USERPROFILE) and warns without printing the path.
  const litOut = renderHarnesses({ rules: onRules, agents: new Map(), commands: new Map(), harnesses: [known('antigravity')], home: 'C:\\Users\\alice', platform: 'win32' });
  const litText = rulesOf(litOut, 'antigravity');
  assert.ok(litText.includes('`git -c "include.path=C:/Users/alice/.pact/gh-app-antigravity.gitconfig" <args>`, that `-c` first.'), litText);
  assert.ok(litText.includes('`node C:/Users/alice/.pact/tools/poster.mjs`'), litText);
  assert.ok(Buffer.byteLength(litText, 'utf8') <= 24000, 'antigravity literal within 24000 bytes');
  assert.doesNotMatch(litText, /GIT_CONFIG_GLOBAL|\$HOME|\$env:USERPROFILE|<home>/);
  assert.ok(litOut.warnings.some(w => w.includes('literal home path') && !w.includes('alice')), JSON.stringify(litOut.warnings));

  // Spaces in home stay inside the quoted -c value; unsafe chars (single quote) fall back to <home> with no literal-path warning.
  const spOut = renderHarnesses({ rules: onRules, agents: new Map(), commands: new Map(), harnesses: [known('antigravity')], home: 'C:\\Users\\Alice Smith', platform: 'win32' });
  assert.ok(rulesOf(spOut, 'antigravity').includes('`git -c "include.path=C:/Users/Alice Smith/.pact/gh-app-antigravity.gitconfig" <args>`'));
  const badOut = renderHarnesses({ rules: onRules, agents: new Map(), commands: new Map(), harnesses: [known('antigravity')], home: "C:\\Users\\o'connor", platform: 'win32' });
  assert.ok(rulesOf(badOut, 'antigravity').includes('`git -c "include.path=<home>/.pact/gh-app-antigravity.gitconfig" <args>`'));
  assert.ok(!rulesOf(badOut, 'antigravity').includes('connor'));
  assert.ok(!badOut.warnings.some(w => w.includes('literal home path')));
});

// PACT-245 C2, C3: cleaner renders across Claude Code, Codex and Antigravity, with literal tool path in Antigravity and deduplicated warning.
test('PACT-245 C2, C3: cleaner renders in Claude Code, Codex and Antigravity; Antigravity uses literal tool path and warns once', t => {
  const known = id => resolveHarnesses({ known: parseKnown(readFileSync(join(REPO, 'harnesses', 'known.json'), 'utf8')), own: [], home: '/home/user', platform: 'linux', inWorkTree: () => false }).find(x => x.id === id);
  const renderWith = config => {
    const hm = tempDir(t, 'pact-render-cleaner-home-');
    const out = tempDir(t, 'pact-render-cleaner-out-');
    const pactDir = join(hm, '.pact');
    mkdirSync(pactDir, { recursive: true });
    writeFileSync(join(pactDir, 'config.json'), JSON.stringify(config));
    const res = runCore('render', [join(REPO, 'pact', 'rules.md'), out, hm, join(REPO, 'builder', 'default-config')]);
    assertPasses(moduleResult(res.code, res.stdout, res.stderr));
    return readFileSync(join(out, 'CLAUDE.md'), 'utf8');
  };
  const offRules = renderWith({ schema: 1, tools: [], settings: { 'agent-identity': false } });
  const cleanerRules = renderWith({ schema: 1, tools: ['cleaner'], settings: { 'agent-identity': false } });
  const bothRules = renderWith({ schema: 1, tools: ['cleaner'], settings: { 'agent-identity': true } });
  const own = h('mine', { own: true, capabilities: ['subagents'] });
  const list = [known('claude'), known('codex'), known('antigravity'), own];
  const rulesOf = (out, id) => file(out, `rendered/${id}/rules.md`);

  // Off produces no cleaner rule in any harness.
  const offOut = render(list, { rules: offRules, agents: new Map(), commands: new Map() });
  for (const id of ['claude', 'codex', 'antigravity', 'mine']) {
    assert.doesNotMatch(rulesOf(offOut, id), /Remove worktrees only through the cleaner/);
  }

  // On with home=null: Claude Code, Codex, and Antigravity get it; custom harness without cleaner capability does not.
  const onOut = render(list, { rules: cleanerRules, agents: new Map(), commands: new Map() });
  assert.match(rulesOf(onOut, 'claude'), /Remove worktrees only through the cleaner,\*\* `node ~\/\.pact\/tools\/cleaner\.mjs show`/);
  const codexText = rulesOf(onOut, 'codex');
  assert.match(codexText, /Remove worktrees only through the cleaner,\*\* `node ~\/\.pact\/tools\/cleaner\.mjs show` \(PowerShell: `node "\$HOME\/\.pact\/tools\/cleaner\.mjs" show`\)/);
  const agNull = rulesOf(onOut, 'antigravity');
  assert.ok(agNull.includes('- **Remove worktrees only through the cleaner,** `node "$HOME/.pact/tools/cleaner.mjs" show`, then `remove` with its tags; it stops a finished session first. Each removal is a checkpoint.'), agNull);
  assert.ok(Buffer.byteLength(agNull, 'utf8') <= 24000, 'antigravity within 24000 bytes');
  assert.ok(!onOut.warnings.some(w => w.includes('literal home path')));
  assert.doesNotMatch(rulesOf(onOut, 'mine'), /Remove worktrees only through the cleaner/);

  // Antigravity with plain home embeds literal cleaner path and warns without printing the username.
  const litOut = renderHarnesses({ rules: cleanerRules, agents: new Map(), commands: new Map(), harnesses: [known('antigravity')], home: 'C:\\Users\\alice', platform: 'win32' });
  const litText = rulesOf(litOut, 'antigravity');
  assert.ok(litText.includes('- **Remove worktrees only through the cleaner,** `node C:/Users/alice/.pact/tools/cleaner.mjs show`, then `remove` with its tags; it stops a finished session first. Each removal is a checkpoint.'), litText);
  assert.equal(litOut.warnings.filter(w => w.includes('literal home path')).length, 1, JSON.stringify(litOut.warnings));
  assert.ok(litOut.warnings.every(w => !w.includes('alice')), JSON.stringify(litOut.warnings));

  // Spaces are single-quoted; unsafe chars fall back to "$HOME/..." with no literal-path warning.
  const spOut = renderHarnesses({ rules: cleanerRules, agents: new Map(), commands: new Map(), harnesses: [known('antigravity')], home: 'C:\\Users\\Alice Smith', platform: 'win32' });
  assert.ok(rulesOf(spOut, 'antigravity').includes("`node 'C:/Users/Alice Smith/.pact/tools/cleaner.mjs' show`"));
  const badOut = renderHarnesses({ rules: cleanerRules, agents: new Map(), commands: new Map(), harnesses: [known('antigravity')], home: "C:\\Users\\o'connor", platform: 'win32' });
  assert.ok(rulesOf(badOut, 'antigravity').includes('`node "$HOME/.pact/tools/cleaner.mjs" show`'));
  assert.ok(!badOut.warnings.some(w => w.includes('literal home path')));

  // PACT-350: Codex's rules match no word holding ~ or $, so its line names the cleaner by its literal path, in the one form its rule allows; a home it can't quote keeps the shared line.
  const codexAt = home => renderHarnesses({ rules: cleanerRules, agents: new Map(), commands: new Map(), harnesses: [known('codex')], home, platform: 'win32' });
  const cxOut = codexAt('C:\\Users\\Alice Smith');
  assert.ok(rulesOf(cxOut, 'codex').includes("- **Remove worktrees only through the cleaner,** `node 'C:/Users/Alice Smith/.pact/tools/cleaner.mjs' show`, then `remove` with its tags;"), rulesOf(cxOut, 'codex'));
  assert.equal(cxOut.warnings.filter(w => w.includes('literal home path')).length, 1, JSON.stringify(cxOut.warnings));
  const cxBad = codexAt("C:\\Users\\o'connor");
  assert.match(rulesOf(cxBad, 'codex'), /`node ~\/\.pact\/tools\/cleaner\.mjs show` \(PowerShell:/);
  assert.ok(!cxBad.warnings.some(w => w.includes('literal home path')));

  // Both agent-identity and cleaner on emit the literal-home-path warning exactly once.
  const bothOut = renderHarnesses({ rules: bothRules, agents: new Map(), commands: new Map(), harnesses: [known('antigravity')], home: 'C:\\Users\\alice', platform: 'win32' });
  const bothText = rulesOf(bothOut, 'antigravity');
  assert.ok(bothText.includes('`git -c "include.path=C:/Users/alice/.pact/gh-app-antigravity.gitconfig" <args>`'));
  assert.ok(bothText.includes('`node C:/Users/alice/.pact/tools/cleaner.mjs show`'));
  assert.equal(bothOut.warnings.filter(w => w.includes('literal home path')).length, 1, JSON.stringify(bothOut.warnings));
});
