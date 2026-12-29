#!/usr/bin/env node
// Writes a setup from the Scriptorium page into the pact folder (PACT-154).
//
//   node builder/save.mts <setup file> [--agent <name>] [--home <path>]
//
// The setup is the JSON text the page sent or copied, saved to a file. This
// writes config.json, blocks/ and builder.json into ~/.pact, merged with what
// is there by builder/save-core.mts, and keeps the two old files as .bak. It
// installs nothing. An agent file goes in ~/.claude/agents, where every session
// reads it at once, so a plain run only names each one, and --agent <name>
// writes that one alone. --home stands in for the home folder.
//
// ~/.pact/last-setup.json is the memory of the last save: the page's id, what
// it wrote and what was there before, so a change sent, undone and sent again
// leaves nothing behind.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { KNOWN_REL, parseKnown } from '../gates/harnesses.mts';
import { NODE_FLOOR, RETIRED_SETTINGS, nodeTooOld } from '../gates/shared.mts';
import { DEPS_NEXT, DepsMissing, depsRequire } from '../pact/deps-load.mts';
import { isObj } from './parts.mjs';
import { AGENT_FILE_NAME_RE, agentFileProblems, agentOf, builderWith, changedSince, holdsRefusedChar, keepFolderKeys, refusedChar, savedOver, tiedSections, unknownInConfig, type Known, type LastSave, type SaveFile, type Setup } from './save-core.mts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX_FILE = 'NEXT: nothing was written. Show the owner that file, fix or move it as they say, then run again.';

/** The next step of each refusal, by its word. */
export const NEXT_FOR = Object.freeze({
  usage: 'NEXT: run it again as: save <setup file> [--agent <name>] [--home <full path>].',
  node: `NEXT: update Node to ${NODE_FLOOR} or later, then run again.`,
  deps: DEPS_NEXT,
  file: 'NEXT: save the setup to a file, then run again with that file\'s path.',
  setup: 'NEXT: save the whole JSON text the page sent or copied, from its first { to its last }, and nothing else, then run again.',
  copy: 'NEXT: write the file again, exactly as the text came, then run again. If it fails twice, ask the owner to press Send to your agent again, or to save the copied text to a file.',
  path: 'NEXT: nothing was written. Don\'t change the setup: tell the owner it names a file the page never writes, and ask where it came from.',
  'agent-file': 'NEXT: nothing was written. Ask the owner to fix that agent on the page and press Send to your agent again.',
  hidden: 'NEXT: nothing was written. Don\'t change the setup: tell the owner it holds hidden characters, and ask where it came from. If the text is theirs, they type that part again on the page and press Send to your agent.',
  'agent-none': 'NEXT: run again with --agent and a name the setup holds, or with no --agent.',
  config: FIX_FILE,
  builder: FIX_FILE,
  read: 'NEXT: nothing was written. Check that the file may be read, then run again.',
  app: 'NEXT: nothing was written. Ask the owner to fix the name on the page, take it out under Agents, or add that app there, then press Send to your agent again.',
  write: 'NEXT: check that the folder may be written and has room, then run again with the same file. Install nothing until a run ends in RESULT: pass.',
});

class Refusal extends Error {
  declare rule: keyof typeof NEXT_FOR;
  constructor(rule: keyof typeof NEXT_FOR, why: string) {
    super(why);
    this.rule = rule;
  }
}
const refuse = (rule: keyof typeof NEXT_FOR, why: string): never => {
  throw new Refusal(rule, why);
};

/** `text` on one line, each control or invisible character as an escape. */
const plain = (text: string) => [...text].map(ch => (refusedChar(ch.codePointAt(0)) ? `\\u{${ch.codePointAt(0).toString(16)}}` : ch)).join('');

/** The text of the file at `path`, without a byte order mark, or null when there is none. */
function textAt(path: string, name: string): string | null {
  try {
    return new TextDecoder().decode(readFileSync(path));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    return refuse('read', `${name} could not be read (${e.code || 'error'}).`);
  }
}

/** What a setup holds, and nothing else: a misspelled sha256 would otherwise count as no hash. */
const SETUP_KEYS = ['scriptorium', 'about', 'page', 'files', 'changes', 'builder', 'sha256'];
const isText = (v: unknown) => typeof v === 'string';
const isTexts = (v: unknown) => Array.isArray(v) && v.every(isText);

/** Whether `s` has a setup's shape, as far down as the merge reads it. */
function isSetup(s: any): s is Setup {
  const c = s?.changes;
  const apps = c?.harnesses;
  return isObj(s) && Object.keys(s).every(k => SETUP_KEYS.includes(k)) && s.scriptorium === 1 && isText(s.page) && (s.sha256 === undefined || isText(s.sha256))
    && Array.isArray(s.files) && s.files.every(f => isObj(f) && isText(f.path) && isText(f.text))
    && new Set(s.files.map(f => f.path)).size === s.files.length
    && isObj(c) && isTexts(c.startingInstall) && isTexts(c.settings) && isObj(c.agents) && Object.values(c.agents).every(isTexts)
    && isObj(apps) && isTexts(apps.remove) && isObj(apps.take) && ['models', 'add', 'agentModels'].every(k => isObj(apps[k]) && Object.values(apps[k]).every(isObj))
    && isObj(s.builder) && isObj(s.builder.parts) && isTexts(s.builder.models) && Array.isArray(s.builder.skills);
}

/** What `merge` gives. A setup whose parts are not in the shape the page makes breaks it, and is refused. */
function merged<T>(merge: () => T): T {
  try {
    return merge();
  } catch {
    return refuse('setup', 'the setup holds a part in a shape the page never makes.');
  }
}

/** The setup in `text`, checked: its shape, its hash, each path, each agent file and every character. config.json comes first in its files. */
function readSetup(text: string): Setup {
  let setup: any;
  let config: any;
  try {
    setup = JSON.parse(text);
    config = JSON.parse(setup.files.find(f => f.path === 'config.json').text);
  } catch {
    // Not JSON, or no config.json in it: the check below refuses it.
  }
  if (!isSetup(setup) || !isObj(config)) return refuse('setup', 'the file does not hold a setup from the Scriptorium page.');
  const { sha256, ...rest } = setup;
  if (sha256 !== undefined && createHash('sha256').update(JSON.stringify(rest)).digest('hex') !== sha256) refuse('copy', 'the setup is not the text the page made: its hash does not match.');
  for (const { path, text: body } of setup.files) {
    const agent = agentOf(path);
    const block = /^blocks\/(.*)\.md$/s.exec(path)?.[1];
    if (path !== 'config.json' && !AGENT_FILE_NAME_RE.test(agent ?? block ?? '')) refuse('path', `the setup names a file outside config.json, blocks/<name>.md and agents/<name>.md: ${plain(path)}`);
    const [wrong] = agent === null ? [] : agentFileProblems(agent, body);
    if (wrong) refuse('agent-file', `${path}: ${wrong}.`);
  }
  // Read decoded, since a JSON escape hides the character it stands for.
  const holds = setup.files.find(f => holdsRefusedChar(f.path === 'config.json' ? [f.text, config] : f.text))?.path;
  if (holds || holdsRefusedChar(setup)) refuse('hidden', `${holds ?? 'the setup'} holds a control or invisible character.`);
  setup.files.sort((a, b) => Number(b.path === 'config.json') - Number(a.path === 'config.json'));
  return setup;
}

/** The lines `now` changes in `was`, each led by + or -. */
function changedLines(was: string, now: string): string[] {
  const { hunks } = depsRequire('diff').structuredPatch('was', 'now', was, now, undefined, undefined, { context: 0 });
  return hunks.flatMap(h => h.lines).filter((l: string) => /^[+-]/.test(l)).map(plain);
}

/** The last save as last-setup.json holds it, or null when another page made it, or it can't be used. */
function lastSave(text: string | null, page: string): LastSave | null {
  try {
    const last = JSON.parse(text);
    return last.page === page && isText(last.config) && [last.over, last.builder].every(v => v === null || isText(v)) ? last : null;
  } catch {
    return null;
  }
}

/** The dry run, as the last step of a save. */
const dryRun = (homeFlag: string) => `run the install's dry run, show all of it, and install only when the owner says so. With NODE_OPTIONS cleared: node gates/install.mjs${homeFlag} from the root of a clone of the pact, or npx @mephistopheles4/the-pact@latest --default${homeFlag} for a release.`;

/** Write one agent file of the setup into ~/.claude/agents, the one it replaces kept as .bak. */
function saveAgent(home: string, files: SaveFile[], name: string, homeFlag: string, say: (line: string) => void) {
  const file = files.find(f => agentOf(f.path) === name);
  if (!file) return refuse('agent-none', `the setup holds no agent file named ${plain(name)}.`);
  const shown = `~/.claude/${file.path}`;
  const path = join(home, '.claude', 'agents', `${name}.md`);
  const was = textAt(path, shown);
  if (was === file.text) say(`SAME ${shown}`);
  else {
    try {
      mkdirSync(dirname(path), { recursive: true });
      if (was !== null) copyFileSync(path, `${path}.bak`);
      writeFileSync(path, file.text);
    } catch (e) {
      refuse('write', `${shown} could not be written (${e.code || 'error'}).`);
    }
    if (was !== null) say(`KEPT ${shown}.bak, the file as it was`);
    say(`WROTE ${shown}`);
    changedLines(was ?? '', file.text).forEach(say);
  }
  say(`NEXT: an agent file needs no install: every session reads it from now on. Settle the next agent file the same way. After the last, delete the setup file, then ${dryRun(homeFlag)}`);
}

/** Write the setup's configuration into ~/.pact, and name each agent file it leaves. */
function saveConfig(home: string, setup: Setup, homeFlag: string, say: (line: string) => void) {
  const at = (rel: string) => join(home, '.pact', ...rel.split('/'));
  const read = (rel: string) => textAt(at(rel), `~/.pact/${rel}`);
  const oldConfig = read('config.json');
  const oldBuilder = read('builder.json');
  let last = lastSave(read('last-setup.json'), setup.page);
  const over = savedOver(oldConfig, last);
  const { harnesses, startingInstall, agents, settings } = setup.changes;
  const pact: Known = { known: parseKnown(readFileSync(join(ROOT, ...KNOWN_REL.split('/')), 'utf8')), retiredSettings: [...RETIRED_SETTINGS], startingInstall };

  const kept = merged(() => keepFolderKeys(setup.files, over, pact, harnesses, agents, settings));
  if (kept.refuse) refuse('config', `${kept.refuse}.`);
  const config = JSON.parse(kept.files[0].text);
  const app = merged(() => unknownInConfig(setup.builder.parts, config, pact.known));
  if (app) refuse('app', `${plain(app)}.`);
  const builder = merged(() => builderWith(oldBuilder, setup.builder, setup.files));
  if (builder.refuse) refuse('builder', `${builder.refuse}.`);
  const files = [...kept.files.filter(f => agentOf(f.path) === null), { path: 'builder.json', text: builder.text }];
  const since = changedSince(last, oldConfig, oldBuilder);
  // Read before the first write, so an unreadable file stops the save whole.
  const were = new Map(files.map(f => [f.path, read(f.path)]));

  const write = (rel: string, text: string) => {
    try {
      mkdirSync(dirname(at(rel)), { recursive: true });
      writeFileSync(at(rel), text);
    } catch (e) {
      for (const line of since) say(`NOTE: ${line}`);
      refuse('write', `~/.pact/${rel} could not be written (${e.code || 'error'}), so the save stopped part way.`);
    }
  };
  const remember = (now: Partial<LastSave>) => {
    last = { over: null, config: '', builder: oldBuilder, ...last, ...now };
    write('last-setup.json', `${JSON.stringify({ page: setup.page, config: last.config, over: last.over, builder: last.builder }, null, 2)}\n`);
  };
  for (const [rel, text] of [['config.json', oldConfig], ['builder.json', oldBuilder]]) {
    if (text === null) continue;
    write(`${rel}.bak`, text);
    say(`KEPT ~/.pact/${rel}.bak, the file as it was`);
  }
  for (const { path, text } of files) {
    write(path, text);
    // Noted file by file, so a save that fails part way leaves the next one right.
    if (path === 'config.json') remember({ config: text, over });
    if (path === 'builder.json') remember({ builder: text });
    const was = were.get(path);
    say(`${was === text ? 'SAME' : 'WROTE'} ~/.pact/${path}`);
    changedLines(was ?? '', text).forEach(say);
  }
  for (const line of since) say(`NOTE: ${line}`);
  for (const name of oldConfig === null ? [] : tiedSections(oldConfig, JSON.parse(setup.files[0].text))) say(`NOTE: now follows the pact's default: ${plain(name)}`);
  let waiting = false;
  for (const f of setup.files) {
    const name = agentOf(f.path);
    if (name === null) continue;
    const was = textAt(join(home, '.claude', 'agents', `${name}.md`), `~/.claude/${f.path}`);
    if (was === f.text) say(`AGENT ${name}: ~/.claude/${f.path} holds this text already`);
    else {
      waiting = true;
      say(`AGENT ${name}: not written, since every session would read it at once. It would ${was === null ? 'be a new file' : 'replace the file there'}, ~/.claude/${f.path}. Show the owner its text, and on their yes run this again with --agent ${name}${homeFlag}`);
    }
  }
  say(`NEXT: ${waiting ? 'settle each AGENT line above that says not written with the owner, then ' : ''}delete the setup file, then ${dryRun(homeFlag)}`);
}

/** One run: the lines it prints and its exit code. */
export function save(argv: string[], { home = homedir() }: { home?: string } = {}): { code: number, lines: string[] } {
  const lines: string[] = [];
  const say = (line: string) => void lines.push(line);
  try {
    if (nodeTooOld(process.versions.node)) refuse('node', `this is Node ${process.versions.node}; it needs Node ${NODE_FLOOR} or later.`);
    let args;
    try {
      args = parseArgs({ args: argv, allowPositionals: true, options: { agent: { type: 'string' }, home: { type: 'string' } } });
    } catch {
      return refuse('usage', 'it does not take those options.');
    }
    const { values, positionals } = args;
    if (positionals.length !== 1) refuse('usage', 'it takes one setup file.');
    if (values.home !== undefined) {
      if (!isAbsolute(values.home) || !statSync(values.home, { throwIfNoEntry: false })?.isDirectory()) refuse('usage', '--home must be the full path of a folder that is there.');
      home = values.home;
    }
    depsRequire('diff');
    const text = textAt(resolve(positionals[0]), 'the setup file');
    if (text === null) return refuse('file', 'there is no file at that path.');
    const setup = readSetup(text);
    if (setup.sha256 === undefined) say('NOTE: the setup carries no hash, so nobody checked that it was copied whole.');
    const homeFlag = values.home === undefined ? '' : ` --home "${home}"`;
    if (values.agent !== undefined) saveAgent(home, setup.files, values.agent, homeFlag, say);
    else saveConfig(home, setup, homeFlag, say);
    say('RESULT: pass');
    return { code: 0, lines };
  } catch (e) {
    const rule = e instanceof DepsMissing ? 'deps' : e instanceof Refusal ? e.rule : null;
    if (rule === null) throw e;
    lines.push(`REFUSED: ${e.message} [${rule}]`, NEXT_FOR[rule], 'RESULT: refused');
    return { code: 1, lines };
  }
}

// By real path: a home folder reached through a link would otherwise make this a silent no-op.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const { code, lines } = save(process.argv.slice(2));
  process.stdout.write(`${lines.join('\n')}\n`);
  process.exitCode = code;
}
