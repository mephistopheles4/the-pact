// The install runner (#153, S3). The bootstrap (gates/install.mjs) starts it
// from the stage it made of HEAD's files, so every line here is committed
// code. It does everything after staging: pin, the plain copy (PACT-210),
// render, seam A, the copy set, the plan, settings, review output, apply,
// record and verify. The four gate checks run in-process, through each core's
// check(), with ADR 0032's controls kept (S5): each verdict needs both parts, only the checks' own cleaned lines
// are shown, and the bootstrap's clock stops the whole run until CHECKS DONE.
// Every decision is a function in install-core.mts or the module of its job beside it; every read and write is
// in install-io.mts. No error's own text is ever printed.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as deps from './deps.mts';
import * as core from './install-core.mts';
import * as antigravityPart from './install-antigravity.mts';
import * as backupPart from './install-backup.mts';
import * as codexPart from './install-codex.mts';
import * as filesPart from './install-files.mts';
import * as guardPart from './install-guard.mts';
import * as hooksPart from './install-hooks.mts';
import * as identityPart from './install-identity-core.mts';
import * as jsonPart from './install-json.mts';
import * as listPart from './install-list.mts';
import * as rendersPart from './install-renders.mts';
import * as requestPart from './install-request.mts';
import * as settingsPart from './install-settings.mts';
import * as harness from './harnesses.mts';
import { literalHomePath, renderHarnesses } from './harness-render.mts';
import { findProgram } from './install-identity.mts';
import * as io from './install-io.mts';
import { FOLD_CASE } from './paths.mts';
import { plainFiles } from './plain-copy.mts';
import { WORK_RENDER } from './shared.mts';

// One run's caller: its arguments, environment, output and home lookup (PACT-305). The script entry at the
// bottom passes the process's own; the gate's tests call run() in process. The temp folder is never the caller's.
let ctx: { argv: string[], env: NodeJS.ProcessEnv, write: (s: string) => void, homedir: () => string };
let exitCode = 0;
let running = false;
let warnCount = 0;
const say = s => {
  if (/^\s*WARN:/.test(s)) warnCount += 1;
  ctx.write(`${s}\n`);
};
const live = (root, rel) => join(root, ...rel.split('/'));
let gateLines = [];

/** The count of other work folders a hard stop left, which may hold configuration text (S3, step 6). */
function leftoverNote(tmp, own) {
  const left = io.leftoverWorkFolders(tmp, own);
  if (left) say(`NOTE: ${left} other pact-install-* folder(s) in the temp folder; an install stopped hard left them, and they may hold configuration text. docs/install.md says how to delete them.`);
}
let writing: boolean | 'project' = false;
// #272: set when the backup step is about to create something, so a run that ends before CHECKS DONE names the staging folder; then the backup's name.
let backupStarted = false;
// The release and --home the command named, once read, for the refusal's next step.
let named = { release: null, home: null };
let backup = null;

/** A gate module's core, loaded from the stage; a missing or broken one refuses. */
async function loadCore(file) {
  try {
    return (await import(`./${file}`)).check;
  } catch {
    return core.stops.moduleMissing(`gates/${file}`);
  }
}

/**
 * The harnesses this install takes: the commit's known ones and
 * the user configuration's own.
 */
function chooseHarnesses({ stage, staged, home, parsed, record }) {
  if (!staged.has(harness.KNOWN_REL)) core.stops.harnessKnownMissing();
  const known = harness.parseKnown(readFileSync(live(stage, harness.KNOWN_REL), 'utf8'));
  let text = null;
  if (parsed.config.kind === 'user') {
    const bytes = io.readOptional(live(home, core.CONFIG_REL));
    text = bytes === null ? null : bytes.toString('utf8');
  }
  const { install, own } = harness.configHarnesses(text);
  const harnesses = harness.resolveHarnesses({ known, own, home, platform: process.platform, inWorkTree: io.insideWorkTree });
  const detected = new Set(harnesses.filter(h => io.isFolder(live(home, h.detect))).map(h => h.id));
  return { ...harness.chooseHarnesses({ harnesses, install, detected, recorded: [...new Set(record ? record.harnesses.map(h => h.id) : [])] }), ids: harnesses.map(h => h.id) };
}

/** The dry run's harness list: each one in or out, then what the install does not do for it. */
function harnessLines({ rows, warnings }) {
  const out = [rows.length ? 'Harnesses:' : 'Harnesses: none found, so nothing installs'];
  for (const r of rows) out.push(`  ${r.id}${r.harness ? ` (${r.harness.name})` : ''}: ${r.in ? 'in' : 'out'}${r.detected ? '' : ', not found'}`);
  for (const w of warnings) out.push(`WARN: ${core.formatPlain(w)}`);
  for (const r of rows) {
    const h = r.harness;
    if (h?.own && h.hooks) out.push(`guards unverified for ${h.id}: the pact has not seen this harness run its hook`);
    if (!r.in) continue;
    const parts = core.builtParts(h);
    if (h.agents && !parts.agents) out.push(`WARN: ${h.id}: the pact does not build ${h.name}'s agent format yet; no agent is installed into it.`);
    if (h.hooks && !parts.settings && !parts.guard) out.push(`WARN: ${h.id}: the pact writes no hook into its hooks file yet.`);
  }
  return out;
}

/** The staged payload files directly in `dir` with `ext`, as name -> text. */
function stagedTexts(stage, staged, dir, ext) {
  const names = [...staged.keys()].flatMap(rel => (rel.startsWith(dir) && rel.endsWith(ext) && !rel.slice(dir.length).includes('/') ? [rel.slice(dir.length, -ext.length)] : [])).sort();
  return new Map(names.map(n => [n, readFileSync(live(stage, `${dir}${n}${ext}`), 'utf8')]));
}

/**
 * Each taken harness's render, written into the stage under
 * rendered/ and hashed as staged, from the configured rules and agents and the
 * commit's commands. `ids` is every harness described and `workflows` the
 * configured workflow files. Returns its warnings and each harness's rules hash.
 */
function writeRenders({ stage, staged, taken, home, ids, workflows, node }) {
  if (!taken.length) return { warnings: [], rules: [], work: null };
  const { files, warnings } = renderHarnesses({
    rules: readFileSync(live(stage, core.RULES_REL), 'utf8'),
    agents: stagedTexts(stage, staged, 'pact/agents/', '.md'),
    commands: stagedTexts(stage, staged, 'pact/commands/', '.md'),
    harnesses: taken,
    home,
    workflows,
    ids,
    node,
  });
  for (const [rel, text] of files) {
    const bytes = Buffer.from(text, 'utf8');
    mkdirSync(dirname(live(stage, rel)), { recursive: true });
    writeFileSync(live(stage, rel), bytes, { flag: 'wx' });
    staged.set(rel, io.sha256(bytes));
  }
  return { warnings, rules: taken.map(h => ({ id: h.id, sha256: staged.get(`${core.RENDERED_REL}${h.id}/rules.md`) })), work: staged.get(WORK_RENDER) };
}

/** Runs a core in-process: its cleaned lines shown (ROOT lines never), its verdict needing both parts. */
function runCheck(check, argv, prefix, what) {
  const report = check(argv);
  const lines = core.outputLines(report.lines);
  for (const l of core.showLines(lines.filter(l => !l.startsWith('ROOT ')), prefix)) say(l);
  return { report, lines: rendersPart.checkVerdict(report, what) };
}

/**
 * The trial's own program: loads the guard its first argument names, and prints its answer with the table the second names.
 * Not in install-core.mts, which the builder page takes in: the page may hold no import().
 */
const GUARD_TRIAL = `import { pathToFileURL } from 'node:url';
const [guard, tableFile] = process.argv.slice(1);
const { answerCall } = await import(pathToFileURL(guard).href);
process.stdout.write(JSON.stringify(answerCall({ command: '${guardPart.TRIAL_COMMAND}', provider: 'claude', env: {}, tableFile })));`;

// What each stage of main() hands to the ones after it. The value `stage` is something else: the folder of plain copies.
type Request = ReturnType<typeof openRun>;
type Source = ReturnType<typeof readSource>;
type Checked = Awaited<ReturnType<typeof runChecks>>;
type FilePlan = ReturnType<typeof planFiles>;
type IdentityPlan = ReturnType<typeof planIdentity>;
type AntigravityPlan = ReturnType<typeof planAntigravity>;
type SettingsPlan = ReturnType<typeof planSettings>;
type CodexPlan = ReturnType<typeof planCodex>;
type HookPlan = ReturnType<typeof planHooks>;
type Listing = ReturnType<typeof planList>;
type Reported = ReturnType<typeof report>;
type Applied = ReturnType<typeof applyHome>;

/** The work folder, the arguments and the home folder. */
function openRun() {
  const run = requestPart.parseRunnerArgs(ctx.argv);
  const { work, commit } = run;
  // The commit's files as they are, this runner among them; `stage`, the plain copy made from them below, is what the checks read and what installs.
  const committed = join(work, 'stage');
  const stage = join(work, 'plain');
  try {
    requestPart.checkWorkFolder({
      parentReal: realpathSync.native(dirname(work)),
      tmpReal: realpathSync.native(tmpdir()),
      name: basename(work),
      hasGit: io.exists(join(work, '.git')),
      runnerReal: realpathSync.native(fileURLToPath(import.meta.url)),
      expectedRunnerReal: realpathSync.native(join(committed, 'gates', 'install-run.mts')),
      fold: FOLD_CASE,
    });
  } catch (e) {
    if (e instanceof core.Refusal) throw e;
    core.stops.runArgs();
  }
  const opts = requestPart.parseArgs(run.words, process.platform);
  named = { release: opts.release, home: opts.home };
  const home = resolve(opts.home ?? ctx.homedir());
  const project = opts.projectFolder !== null;
  // A release runs from the bootstrap's clone, which the apply line names by its full path.
  const releaseFrom = () => (opts.release === null ? null : { release: opts.release, script: join(home, core.NEUTRAL_REL, 'source', commit, 'gates', 'install.mjs') });
  // A home the caller names must be outside any repository (PACT-105 C30).
  if (opts.home !== null && io.insideWorkTree(home)) core.stops.homeWorkTree();
  return { run, work, commit, committed, stage, opts, home, project, releaseFrom };
}

/** The commit's staged files against its tree, the plain copy, the record, the gate's fingerprints, Node and the packages. */
function readSource({ work, commit, committed, stage, opts, home, project }: Request) {
  // The stage against the commit's tree, from committed code (G7, G9).
  const tree = requestPart.parseTree(readFileSync(join(work, 'tree')));
  const commitFiles: Map<string, Buffer> = new Map();
  for (const [rel, id] of tree) {
    const bytes = readFileSync(live(committed, rel));
    requestPart.checkStagedBlob(rel, id, io.blobId(bytes));
    commitFiles.set(rel, bytes);
  }
  // PACT-210: every script as plain JavaScript, in a folder of its own. The commit's files stay as they are, since this
  // runner and the identity step's own process load their modules from there.
  const staged = new Map(); // rel -> sha256 of the plain copy's bytes
  for (const [rel, bytes] of plainFiles(commitFiles)) {
    mkdirSync(dirname(live(stage, rel)), { recursive: true });
    writeFileSync(live(stage, rel), bytes, { flag: 'wx' });
    staged.set(rel, io.sha256(bytes));
  }
  // The commit's history, which the bootstrap listed, for the behind line (#407).
  const reachableBytes = io.readOptional(join(work, 'reachable'));
  if (reachableBytes === null) core.stops.reachableMissing();
  const reachable = requestPart.parseReachable(reachableBytes, commit);

  if (io.throughHomeLink(home, core.RECORD_REL)) core.stops.configLink();
  const recordFile = live(home, core.RECORD_REL);
  const recordBytes = io.readOptional(recordFile);
  const record = core.parseRecord(recordBytes === null ? null : recordBytes.toString('utf8'));
  if (project) {
    say(`Project install from commit ${commit} into the project folder ${core.formatPlain(opts.projectFolder)}`);
    say(`It reads the user configuration under ${home} and writes nothing there.`);
  } else {
    say(`Install from commit ${commit} into ${home}`);
    // A record with a digest and no configuration file of the person's is an install of the pact's default (#183 T4a).
    if (record) say(`Last install: ${core.formatPlain(record.commit)} with ${record.digest ? `${record.config.size ? '' : "the pact's default "}configuration ${record.digest}` : 'no configuration'}`);
    else say('No manifest found: first-install mode. Live files are compared with the repo; only the retired agents (builder, spec-builder, security-builder) can be deleted.');
  }

  // The gate's fingerprints: every gate file as the commit holds it, the install's own included (G11).
  const gateNow = new Map([...commitFiles].flatMap(([rel, bytes]) => (rel.startsWith('gates/') ? [[rel, io.sha256(bytes)] as [string, string]] : [])).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  gateLines = requestPart.gateBlock(gateNow, record ? record.gate : []);

  // Node is this process: no lookup happens (P2).
  say(`Node: ${process.execPath} (${process.version})`);

  // PACT-290: the pact's packages, installed by Node's own npm into the stage's pact/deps before any check imports one.
  const stageDeps = live(committed, 'pact/deps');
  const packages = io.installPackages({ dir: stageDeps, env: ctx.env, fetch: opts.fetch, execPath: process.execPath, say });
  if ('rule' in packages) throw new core.Refusal(packages.rule, packages.why);
  const { cli: npmCli, env: npmEnv, tree: depsTree, lock: depsLock } = packages;
  // A home install keeps them in ~/.pact/deps/node_modules; a tree that differs, holds a link or is missing is installed again.
  const depsHome = live(home, '.pact/deps');
  const liveDeps = project ? null : deps.treeHash(join(depsHome, 'node_modules'));
  const depsWill = liveDeps !== null && (liveDeps.link !== null || liveDeps.hash !== depsTree);
  if (liveDeps !== null) say(depsWill ? `Packages: ~/.pact/deps/node_modules will be installed (${liveDeps.link !== null ? 'it holds a link' : liveDeps.hash === null ? 'none there' : record?.deps && record.deps.tree !== liveDeps.hash ? 'changed since the last install' : 'pact/deps changed'})` : 'Packages: ~/.pact/deps/node_modules up to date');
  return {
    staged, reachable, recordFile, recordBytes, record, gateNow, stageDeps, npmCli, npmEnv, depsTree, depsLock,
    depsHome, liveDeps, depsWill,
  };
}

/** The configuration, the render, which harnesses, commands, tools and hooks are on, each harness's render, seam A, the copy set and the overlay. */
async function runChecks({ work, commit, stage, opts, home, project, staged, reachable, record }: Request & Source) {
  // A project install checks the project folder before anything reads from
  // it (J1): the project module's real path is parsed, never shown, and the
  // link test runs on the project's paths below it (J2, S7).
  let pc = null;
  const projectLinks = () => rendersPart.checkProjectLinks(core.PROJECT_ATTR_RELS.find(rel => io.throughLink(pc.root, rel)) ?? null);
  if (project) {
    const projectCheck = await loadCore('project-core.mts');
    const report = projectCheck(['check', resolve(opts.projectFolder), home]);
    for (const l of core.showLines(core.outputLines(report.lines).filter(l => !l.startsWith('ROOT ')), 'project')) say(l);
    pc = rendersPart.parseProjectCheck(report, process.platform);
    projectLinks();
  }

  // The user configuration's link test, before the renderer reads it (R1, S7).
  if (io.throughLink(home, core.CONFIG_REL)) core.stops.configLink();
  if (io.throughLink(home, core.BLOCKS_REL)) core.stops.blocksLink();
  const blocks = live(home, core.BLOCKS_REL);
  if (io.liveState(blocks).exists) {
    let state;
    try {
      state = io.treeState(blocks);
    } catch {
      core.stops.blocksUnreadable();
    }
    if (state.split('\n').some(l => l.startsWith('link '))) core.stops.blocksHoldLink();
  }

  // The renderer, in-process, the stage hashed around it (R2 to R10).
  const render = await loadCore('render-core.mjs');
  if (!staged.has(core.RULES_REL)) core.stops.rulesMissing();
  const rulesStaged = live(stage, core.RULES_REL);
  // The builder kit's rules source (#203 S6): the unrendered rules, copied in the stage before the render, bound to the commit's hash.
  if (staged.has(core.KIT_RULES_REL)) core.stops.rulesSourceInTree();
  copyFileSync(rulesStaged, live(stage, core.KIT_RULES_REL));
  staged.set(core.KIT_RULES_REL, staged.get(core.RULES_REL));
  const renderOut = mkdtempSync(join(work, 'render-'));
  // A project install gives the stage its no-file render, against a new empty
  // folder in place of the home folder; the user file is read later.
  const renderHome = project ? mkdtempSync(join(work, 'nohome-')) : home;
  // A home install with no user file renders the pact's default from the stage (#183 T4a); a project install never does.
  const { lines: renderLines } = runCheck(render, [rulesStaged, renderOut, renderHome, ...(project ? [] : [live(stage, core.DEFAULT_CONFIG_DIR)])], 'render', 'the renderer');
  const parsed = rendersPart.parseRenderLines(renderLines, { project, hash: io.sha256 });
  rendersPart.checkRenderOutput(io.folderEntries(renderOut), parsed.agentSets.keys(), [...parsed.workflows, ...parsed.shippedWorkflows].map(w => w.id));
  const rendered = readFileSync(join(renderOut, 'CLAUDE.md'));
  const rulesHash = io.sha256(rendered);
  const diffFile = join(renderOut, 'config.diff');
  rendersPart.checkRenderedHashes({ rules: rulesHash, diff: io.fileSha256(diffFile) }, parsed);
  const renderedWorkflows = new Map();
  for (const w of parsed.shippedWorkflows) rendersPart.checkShippedWorkflow(w, staged.get(`pact/workflows/${w.id}.md`));
  for (const w of [...parsed.workflows, ...parsed.shippedWorkflows]) {
    const out = join(renderOut, `workflow-${w.id}.md`);
    const bytes = readFileSync(out);
    rendersPart.checkWorkflowFile(w, bytes, io.sha256(bytes));
    renderedWorkflows.set(`${core.WORKFLOWS_DEST}${w.id}.md`, { rel: `rendered/workflow-${w.id}.md`, buf: bytes, sha256: w.renderedSha256 });
    unlinkSync(out);
  }
  for (const [name, set] of parsed.agentSets) {
    const rel = `pact/agents/${name}.md`;
    const out = join(renderOut, `agent-${name}.md`);
    const bytes = readFileSync(out);
    rendersPart.checkAgentFile(name, set, staged.has(rel) ? readFileSync(live(stage, rel)) : null, bytes, io.sha256(bytes));
    writeFileSync(live(stage, rel), bytes);
    staged.set(rel, set.sha256);
    unlinkSync(out);
  }
  writeFileSync(rulesStaged, rendered);
  staged.set(core.RULES_REL, rulesHash);
  unlinkSync(join(renderOut, 'CLAUDE.md'));

  // Seam A, in-process, on the staged and rendered copy (S-1 to S-3).
  const seamA = await loadCore('seam-a-core.mts');
  // The harnesses: a project install takes none.
  const choice = project ? { rows: [], warnings: [], ids: [] } : chooseHarnesses({ stage, staged, home, parsed, record });
  const taken = choice.rows.filter(r => r.in).map(r => r.harness);
  // Each workflow file as it installs: the configured one where there is one, else the commit's.
  const workflowTexts = new Map([...stagedTexts(stage, staged, 'pact/workflows/', '.md')].map(([id, text]) => [`${core.WORKFLOWS_DEST}${id}.md`, text]));
  for (const [dest, w] of renderedWorkflows) workflowTexts.set(dest, w.buf.toString('utf8'));
  // PACT-361: the Node this install runs under, by the paths the hooks, Codex's rules file and Antigravity's agents take; statusLine's token is the usage plan's.
  const node = hooksPart.installNode({ path: ctx.env.PATH ?? '', execPath: process.execPath, version: process.version, platform: process.platform, realpath: realpathSync, isFile: io.isFile });
  const renders = writeRenders({ stage, staged, taken, home, ids: choice.ids, workflows: [...workflowTexts.values()], node: node.stable });
  // One hash over every harness's rules binds the apply; the review folder gets Claude Code's, or the first harness's.
  const boundHash = filesPart.boundHash(renders.rules, rulesHash, io.sha256, renders.work);
  const reviewed = renders.rules.find(r => r.id === 'claude') ?? renders.rules[0] ?? null;
  const reviewFile = reviewed ? live(stage, `${core.RENDERED_REL}${reviewed.id}/rules.md`) : rulesStaged;
  const reviewHash = reviewed ? reviewed.sha256 : rulesHash;
  // The settings merge and the hook are Claude Code's: only with it in.
  const claude = taken.find(h => core.builtParts(h).settings) ?? null;
  // The commands that install: the renderer's COMMANDS line, and /scriptorium whenever it is in the commit (#262).
  // They reach seam A as its --commands (#203, S8); each side works out the copy set on its own.
  const on = project ? [] : filesPart.commandsOn(parsed.commands, staged.keys(), parsed.commandsOff);
  filesPart.checkKit(on, staged.keys());
  // The tools that install: the renderer's TOOLS line alone, off by default (#280). They reach seam A as its --tools.
  const toolsOn = project ? [] : parsed.tools;
  // The auto-compact window (#482, PACT-360): the renderer's VALUE line, else the default; 0 is off, and a project install is always off. It reaches seam A as --compact.
  const window = !project && taken.some(h => core.builtParts(h).settings || core.builtParts(h).guard) ? rendersPart.compactWindow(parsed) : 0;
  // The usage-pause hook: while a usage line is set and a harness is in; a project install never. It reaches seam A as --usage.
  const usage = !project && taken.length > 0 && rendersPart.usageOn(parsed);
  // The guard: its command rules follow the switches, whichever harnesses are in. Its files and hooks
  // install while a harness with a guard hook is in and a rule is on.
  const identitySwitch = !project && rendersPart.identitySwitchOn(parsed);
  const switches = project ? [] : [...['cleaner', 'signet'].filter(s => toolsOn.includes(s)), ...(identitySwitch ? ['agent-identity'] : [])];
  // PACT-287: the providers whose agent identity the install sets up, each taken harness's whose gh-app-auth config
  // exists, on every OS; Claude Code's config is required. The identity rows come with the switch (PACT-258).
  const configured = identitySwitch ? core.GH_ENV_PROVIDERS.filter(p => io.isFile(live(home, identityPart.ghAppAuthConfigRel(p)))) : [];
  let idPlan = identityPart.identityProviders({ identityOn: identitySwitch, taken: taken.map(h => h.id), remote: ctx.env.CLAUDE_CODE_REMOTE, configured });
  // The settings writer, a seam a test plants over.
  let writeSettings = (file, bytes) => io.writeReplacing(file, bytes);
  // @@TEST-GH-ENV-HOOK@@
  const rules = guardPart.guardRules(switches);
  // The owner the setup command names: the pinned one, once there is a pin.
  const pinBytes = identitySwitch ? io.readOptional(live(home, '.pact/github.json')) : null;
  const pin = pinBytes === null ? null : identityPart.identityPin(pinBytes.toString('utf8'));
  const setupOwner = pin ? pin.owner.login : null;
  if (idPlan.missing.length) {
    for (const l of identityPart.identitySetupLines('claude', setupOwner)) say(l.trim());
    throw new core.Refusal('identity-config-missing', `the agent-identity switch is on, but Claude Code's gh-app-auth config ~/${identityPart.ghAppAuthConfigRel('claude')} is missing; the owner runs setup with the command above first.`);
  }
  // The providers this run sets up, and the gh environment's placeholder login with them.
  const ghProviders = idPlan.providers;
  const ghEnv = ghProviders.length > 0;
  const wired = switches.length ? taken.filter(h => core.builtParts(h).guard) : [];
  // Claude Code's hook installs with signet or agent-identity on; the cleaner alone keeps its permission rules.
  const claudeGuardOn = Boolean(claude && (identitySwitch || switches.includes('signet')));
  const guardOn = wired.length > 0 || claudeGuardOn;
  if (guardOn) guardPart.checkGuardHome({ platform: process.platform, windowsHome: io.present(join(home, 'AppData')) });
  const { lines: seamLines } = runCheck(seamA, [stage, '--commands', on.length ? on.join(',') : 'none', '--tools', toolsOn.length ? toolsOn.join(',') : 'none', '--compact', window > 0 ? 'on' : 'off', '--usage', usage ? 'on' : 'off', '--harness', filesPart.harnessArg(taken, { guard: wired.length > 0, claudeGuard: claudeGuardOn })], 'seam-a', 'the check');
  const copySet = filesPart.matchCopySet(seamLines, filesPart.expectedCopySet(staged.keys(), on, toolsOn, window > 0, taken, wired.length > 0, claudeGuardOn, usage), staged, commit);
  const overlayBytes = readFileSync(live(stage, core.OVERLAY_REL));
  const checkedOverlay = filesPart.checkOverlay(seamLines, io.sha256(overlayBytes), staged.get(core.OVERLAY_REL), overlayBytes.toString('utf8'));
  // After the hash check, and only then: the Node, the script, the window and the lines replace the overlay's tokens.
  const hookScripts = { run: join(home, ...core.RUN_SCRIPT_REL.split('/')), handoff: join(home, ...core.HANDOFF_SCRIPT_REL.split('/')), usage: join(home, ...hooksPart.USAGE_SCRIPT_REL.split('/')) };
  const usageScript = hookScripts.usage;
  const lines = hooksPart.usageLines(parsed);
  const overlay = hooksPart.fillHooks(checkedOverlay, home, { script: hookScripts.run, node: node.stable, window, lines: usage ? lines : null, athanor: toolsOn.includes('athanor') }, process.platform);
  say(`Check: passed on commit ${commit}`);
  say("Not checked: what the pact's files say. The gate checks install mechanics only; vet the pact as you would any skill.");
  // Before every other warning (#262, S8). A project install never edits a part.
  const securityLine = project ? null : rendersPart.securityDefaultsLine(parsed, record);
  if (securityLine) say(securityLine);
  const enoughNote = project ? null : rendersPart.enoughNoteLine(parsed, rendered.toString('utf8'));
  if (enoughNote) say(enoughNote);
  const behind = project ? null : requestPart.behindLine(record ? record.commit : null, commit, reachable, opts.release, record ? record.release : null);
  if (behind) say(behind);
  return {
    pc, render, parsed, diffFile, renderedWorkflows, choice, taken, node, renders, boundHash, reviewFile, reviewHash,
    claude, on, toolsOn, window, usage, identitySwitch, idPlan, writeSettings, rules, setupOwner, ghProviders, ghEnv,
    wired, claudeGuardOn, guardOn, copySet, hookScripts, usageScript, lines, overlay, securityLine, behind,
  };
}

/** A project install: it never reaches the home copy, delete, settings merge or record. */
async function installProject({ run, work, commit, opts, home, releaseFrom, pc, render }: Request & Checked) {
  // The renderer runs again in project mode, the stage hashed around it, to give the project rules file (J3, J4).
  const projectOut = mkdtempSync(join(work, 'project-'));
  const { lines: prLines } = runCheck(render, ['project', projectOut, home, pc.root], 'render', 'the project render');
  const pr = rendersPart.parseProjectRenderLines(prLines, io.sha256);
  const projectFile = join(projectOut, 'pact-project.md');
  const entries = io.folderEntries(projectOut);
  rendersPart.checkProjectOutput(entries, entries.length === 1 && entries[0].file ? io.fileSha256(projectFile) : null, pr.projectHash);
  // A project's own qualities list and Cost limits lead the warnings, then the note line (#262 S25, #278).
  const projectSecurity = rendersPart.projectSecurityLine(pr);
  if (projectSecurity) say(projectSecurity);
  const projectNote = rendersPart.projectNoteLine(pr);
  if (projectNote) say(projectNote);
  for (const l of rendersPart.projectBlock(pc.state, pr)) say(l);
  if (run.dirty) say(`Working tree: DIRTY (${run.dirty} path(s)); the check ran on commit ${commit}, and uncommitted edits are not checked. --apply will refuse.`);
  else say('Working tree: clean');
  leftoverNote(tmpdir(), basename(work));
  for (const l of gateLines) say(l);
  // The hash binds the project rules file's bytes, not the configuration files behind them (#95).
  requestPart.checkBinding(opts, pr.projectHash, commit);
  if (!opts.apply) {
    say("Dry run only. After the owner's go-ahead, run:");
    say(`  ${requestPart.applyLine(opts.paths, commit, pr.projectHash, process.platform, releaseFrom())}`);
    say('RESULT: pass');
    return;
  }
  requestPart.checkApply({ configApplies: true, hashGiven: opts.renderedHash !== null, drift: false, dirty: run.dirty > 0, settingsObject: true });
  const projectWrite = await loadCore('project-core.mts');
  say('CHECKS DONE');
  writing = 'project';
  say('Applying.');
  for (const l of gateLines) say(l);
  const report = projectWrite(['write', pc.root, home, projectFile, pr.projectHash]);
  for (const l of core.showLines(core.outputLines(report.lines), 'project')) say(l);
  const recordHash = rendersPart.parseProjectWrite(report, pr.projectHash);
  // Verify: each written file's hash.
  let bad = 0;
  for (const [rel, sha] of [[core.PROJECT_RULES_REL, pr.projectHash], [core.PROJECT_RECORD_REL, recordHash]]) {
    const ok = io.liveState(live(pc.root, rel)).sha256 === sha;
    say(`${ok ? 'OK      ' : 'MISMATCH'} ${rel}`);
    if (!ok) bad++;
  }
  if (bad) {
    say(`${bad} mismatch(es).`);
    exitCode = 1;
    return;
  }
  say(`Installed commit ${commit} with configuration ${pr.digest} into the project folder; all files verified.`);
  say('RESULT: pass');
}

/** The files, the skill links and the live settings the merge starts from. */
function planFiles({
  work, stage, home, record, stageDeps, renderedWorkflows, choice, taken, claude, on, toolsOn, identitySwitch, rules,
  ghProviders, ghEnv, wired, claudeGuardOn, guardOn, copySet,
}: Request & Source & Checked) {
  // The plan (L1 to L3). Each live state it reads is kept, so the backup compares its copies with what the plan saw (#272, S7).
  const recorded = record ? record.harnesses : [];
  const targets = [...taken.map(filesPart.targetsOf), ...recorded];
  // A hooks file's entries, the guard's and the usage hook's, and the rest, Claude Code's settings.
  const guardRecorded = (record ? record.entries : []).filter(e => guardPart.hookKeyOf(e) !== null);
  const claudeRecorded = (record ? record.entries : []).filter(e => guardPart.hookKeyOf(e) === null && !codexPart.isCodexEnvEntry(e) && !codexPart.isCodexHandoffsEntry(e) && !core.isAntigravityReadEntry(e));
  const mergedFiles = [...choice.rows.flatMap(r => (r.harness?.hooks ? [r.harness.hooks.file] : [])), ...recorded.flatMap(h => (h.settings ? [h.settings] : [])), ...guardRecorded.map(e => e.path), core.CODEX_CONFIG_REL];
  const linkIn = rel => io.throughHomeLink(home, rel);
  const destinations = filesPart.resolveDestinations(copySet, taken);
  if (taken.length) {
    for (const [destRel, wf] of renderedWorkflows) {
      const existing = destinations.find(([, d]) => d.dest === destRel);
      if (existing) existing[1] = { dest: destRel, sha256: wf.sha256, harness: core.PACT_ID };
      else destinations.push([wf.rel, { dest: destRel, sha256: wf.sha256, harness: core.PACT_ID }]);
    }
  }
  // rules.json, the guard's copy of the TOML parser, and on Windows each wrapper's launcher, are the install's own, made here after seam A, which refuses a commit that holds one.
  if (guardOn) {
    const make = (rel: string, dest: string, content: string | Buffer) => {
      const bytes = Buffer.from(content);
      mkdirSync(dirname(live(stage, rel)), { recursive: true });
      writeFileSync(live(stage, rel), bytes);
      destinations.push([rel, { dest, sha256: io.sha256(bytes), harness: core.PACT_ID }]);
    };
    const identity = identitySwitch ? { enabled: true, posterOn: toolsOn.includes('poster') } : null;
    make(core.GUARD_TABLE_REL, core.GUARD_TABLE_DEST, guardPart.guardTableText(rules, identity && { ...identity, providers: Object.fromEntries(ghProviders.map(p => [p, true])) }));
    // The package's one file, from the packages this run installed in its stage and checked against the lockfile.
    if (ghProviders.includes('codex')) make(core.GUARD_TOML_REL, core.GUARD_TOML_DEST, readFileSync(createRequire(join(stageDeps, 'package.json')).resolve('smol-toml')));
    // The trial's table names no provider: with one named, the guard reads the identity files, which this run hasn't written yet.
    const trialTable = join(work, 'guard-trial.json');
    writeFileSync(trialTable, guardPart.guardTableText(rules, identity));
    const { NODE_OPTIONS: _, ...trialEnv } = ctx.env;
    guardPart.checkGuardTrial(spawnSync(process.execPath, ['--input-type=module', '-e', GUARD_TRIAL, live(stage, 'pact/guard/guard.mjs'), trialTable], { cwd: work, env: trialEnv, encoding: 'utf8', windowsHide: true, timeout: 60000 }));
    if (process.platform === 'win32') {
      const launcherFormats = new Set([...wired.map(h => h.hooks.format), ...(claudeGuardOn ? ['claude'] : [])]);
      for (const format of launcherFormats) make(guardPart.guardLauncherRel(format), guardPart.guardLauncherDest(format), guardPart.guardLauncherText(format, {}));
    }
  }
  // PACT-186 S2.5: the gh environment's placeholder login, made and recorded as rules.json is.
  if (ghEnv) {
    const texts = identityPart.ghEnvTexts();
    for (const [rel, dest] of identityPart.GH_ENV_FILES) {
      const bytes = Buffer.from(texts.get(dest), 'utf8');
      mkdirSync(dirname(live(stage, rel)), { recursive: true });
      writeFileSync(live(stage, rel), bytes);
      destinations.push([rel, { dest, sha256: io.sha256(bytes), harness: core.PACT_ID }]);
    }
  }
  // The skill folders: a link each, or the files copied where no link can be made.
  const wanted = filesPart.skillsWanted(taken, on, process.platform);
  const linkable = !wanted.length || io.canLink(work);
  const links = filesPart.linkPlan({ wanted, record, targets, state: (rel, target) => io.linkState(live(home, rel), live(home, target)), canLink: linkable, throughLink: linkIn, merged: mergedFiles, onlyOurs: rel => io.holdsOnly(live(home, rel), (record?.files ?? []).filter(e => e.path?.startsWith(`${rel}/`)).map(e => live(home, e.path))) });
  const neutral = destinations.filter(([, d]) => d.harness === core.PACT_ID);
  destinations.push(...filesPart.copyDestinations(links.copy, neutral));
  const { repoFiles, sourceOf, harnessOf } = filesPart.installDestinations(destinations, linkIn, mergedFiles);
  const seen = new Map();
  const liveAt = rel => {
    if (!seen.has(rel)) seen.set(rel, io.liveState(live(home, rel)));
    return seen.get(rel);
  };
  const p = filesPart.plan(record, repoFiles, liveAt, linkIn, targets, mergedFiles);
  // #262: the person's agents are not the pact's to write, check or record.
  for (const rel of p.yours) repoFiles.delete(rel);
  // The harness each path belongs to: this run's copy set, else the record's, else Claude Code's retired agents.
  const recordHarness = new Map(record ? record.files.map(e => [e.path, e.harness]) : []);
  const owner = rel => harnessOf.get(rel) ?? recordHarness.get(rel) ?? 'claude';
  // A pact command never shadowed by a same-named skill, nor a command or tool laid over a file the pact didn't write (#203, S8; #280).
  if (taken.some(h => h.id === 'claude' && core.builtParts(h).commands)) filesPart.checkSkillClash(on, rel => io.present(live(home, rel)));
  filesPart.checkNewPaths(repoFiles, record, liveAt, taken.flatMap(h => (core.builtParts(h).commands ? [h.commands.dir] : [])));
  const unrecorded = filesPart.unrecordedRules(taken.flatMap(h => (core.builtParts(h).rules ? [h.rules.path] : [])), record, liveAt);

  // Settings (L4 to L9). With Claude Code taken out, the entries the record
  // lists are removed by the same merge, over an empty overlay.
  const claudeFile = choice.rows.find(r => r.id === 'claude')?.harness?.hooks?.file ?? null;
  const removing = !claude && claudeRecorded.length > 0 && claudeFile !== null;
  const settingsRel = claude ? claude.hooks.file : removing ? claudeFile : null;
  const settingsFile = settingsRel === null ? null : live(home, settingsRel);
  const liveBytes = settingsFile === null ? null : io.readOptional(settingsFile);
  const liveSettings = liveBytes === null ? new Map() : jsonPart.readSettings(liveBytes.toString('utf8'));
  return {
    recorded, targets, guardRecorded, claudeRecorded, mergedFiles, linkIn, linkable, links, neutral, repoFiles,
    sourceOf, liveAt, p, owner, unrecorded, settingsRel, settingsFile, liveBytes, liveSettings,
  };
}

/** The agent-identity switch: its configs, what an older install left, and the cleaner's rules for Codex. */
function planIdentity({
  home, record, parsed, taken, node, claude, toolsOn, identitySwitch, idPlan, setupOwner, ghProviders, linkIn,
}: Request & Source & Checked & FilePlan) {
  // #603, PACT-287: the identity switch. On, each provider's agent gitconfig may keep only the owner lines the
  // install allows below its marker, or it refuses before any write; the apply's identity step then installs and checks
  // gh-app-auth and writes the gitconfig and the pin. Off, the install removes what it wrote. Either way, what an
  // older install's gh-app left is removed, or, for its keys, named for the owner.
  const identityOn = claude ? rendersPart.identitySwitchOn(parsed) : false;
  const refusal = (rule, why) => new core.Refusal(rule, why);
  const gitconfigRel = p => `.pact/gh-app-${p}.gitconfig`;
  const gitconfigText = p => {
    if (!io.present(live(home, gitconfigRel(p)))) return null;
    if (linkIn(gitconfigRel(p)) || !io.isFile(live(home, gitconfigRel(p)))) throw refusal('identity-gitconfig', `the agent gitconfig ~/${gitconfigRel(p)} is not a plain file (a link, or a folder).`);
    return io.readOptional(live(home, gitconfigRel(p)))?.toString('utf8') ?? null;
  };
  // planAntigravity and planCodex add to these, and planCodex makes them one block.
  const idLines = [];
  for (const p of ghProviders) {
    const text = gitconfigText(p);
    const refused = text === null ? [] : identityPart.identityOwnerLinesRefused(identityPart.identityGitconfigSplit(text).owner);
    if (refused.length) throw refusal('identity-gitconfig-tail', `the agent gitconfig ~/${gitconfigRel(p)} holds, below its marker, ${refused.join(', ')}; the install refuses those there.`);
    idLines.push(`  ${p}: the apply ${text === null ? 'writes' : 'rewrites the pact part of'} ~/${gitconfigRel(p)}${text === null && p !== 'antigravity' ? ' (first the helper reset alone, before the keys that name it)' : ''}${text !== null && identityPart.oldHelperIn(text) ? ', replacing the old gh-app helper line' : ''}, pins the app in ~/.pact/github.json, writes the gh-app-auth config ~/${identityPart.ghAppAuthConfigRel(p)} as one entry for all of github.com, and records the sha256 of the pact part and of that config in ~/${identityPart.IDENTITY_RECORD_REL}`);
    if (p === 'codex') idLines.push(`  codex: the apply writes ~/${codexPart.CODEX_IDENTITY_RULES_REL}, so Codex runs the app's gh form and git's push, fetch and pull outside its sandbox, and every Codex rule on git or gh, yours included, matches the plain name only`);
    if (p === 'antigravity') idLines.push(`  antigravity: the apply sets Antigravity's grants for its gh form and git's push, fetch and pull in ~/${core.ANTIGRAVITY_CONFIG_REL} and ~/${hooksPart.AG_CLI_SETTINGS}, and drops any grant naming the retired gh-app.mjs; open Antigravity sessions keep their old grants until restarted`);
  }
  // The agent gitconfigs the apply writes before any env key: the helper reset alone where none exists yet, for each
  // provider whose keys name one, and in place of an older gh-app helper line, keeping the owner's lines below the marker.
  const placeholderFor = new Map();
  for (const p of ghProviders) {
    const text = gitconfigText(p);
    if (text === null && p !== 'antigravity') placeholderFor.set(p, identityPart.IDENTITY_GITCONFIG_PLACEHOLDER);
    else if (text !== null && identityPart.oldHelperIn(text)) placeholderFor.set(p, `${identityPart.IDENTITY_GITCONFIG_PLACEHOLDER}${identityPart.IDENTITY_OWNER_MARKER}\n${identityPart.identityGitconfigSplit(text).owner}`);
  }
  if (ghProviders.length) {
    idLines.unshift(`  the apply installs gh-app-auth ${identityPart.GH_APP_AUTH.tag}, checks its sha256 and reads each app from GitHub, all with your own gh login, which it also finds when an agent session runs it; then it reads the helpers back`);
    if (findProgram('gh', ctx.env, process.platform) === null) idLines.push('WARN: agent-identity is on, but gh (GitHub CLI) is not on PATH; the apply\'s identity step needs it and refuses without it.');
    // The owner's global git config with every file it includes, as git reads it, under the home the install writes to.
    const git = findProgram('git', ctx.env, process.platform);
    const gitEnv = { ...Object.fromEntries(Object.entries(ctx.env).filter(([k]) => !/^(?:GIT_|XDG_CONFIG_HOME$)/i.test(k))), HOME: home, USERPROFILE: home };
    const read = git === null ? null : spawnSync(git, ['config', '-z', '--global', '--includes', '--get-regexp', '^url\\..*\\.(push)?insteadof$'], { cwd: home, env: gitEnv, encoding: 'utf8', windowsHide: true, timeout: 60000 });
    if (read !== null && !read.error && identityPart.githubRewritesFromGit(read.stdout ?? '') > 0) idLines.push('WARN: your global git config rewrites github.com addresses (url.*.insteadOf), so git sends those pushes another way, as you, around the app.');
  }
  for (const l of idPlan.lines) idLines.push(`  ${l.line}`, ...(l.line.includes('CLAUDE_CODE_REMOTE') ? [] : identityPart.identitySetupLines(l.provider, setupOwner)));
  // Off: what the switch wrote, while the last install had it on.
  let tableWasOn = false;
  try {
    const prevTable = io.readOptional(live(home, core.GUARD_TABLE_DEST));
    tableWasOn = prevTable !== null && JSON.parse(prevTable.toString('utf8'))?.identity?.enabled === true;
  } catch {}
  const wasOn = tableWasOn || Boolean(record && (Object.keys(record.identityEnv).length || Object.keys(record.codexEnv).length));
  const turningOff = !identitySwitch && wasOn;
  const offFiles = turningOff ? ['.pact/github.json', identityPart.IDENTITY_RECORD_REL, codexPart.CODEX_IDENTITY_RULES_REL, ...core.GH_ENV_PROVIDERS.map(gitconfigRel)].filter(rel => io.present(live(home, rel)) && !linkIn(rel) && io.isFile(live(home, rel))) : [];
  // PACT-287 S3.D12: an older install's gh-app files go; its key folder and keys are named for the owner, never removed.
  const oldFiles = identityPart.IDENTITY_OLD_FILES.filter(rel => io.present(live(home, rel)) && !linkIn(rel) && io.isFile(live(home, rel)));
  const identityRemovals = [...oldFiles, ...offFiles];
  // PACT-350: Codex's rules file for the cleaner, by the cleaner's literal path, which Codex's rules line gives too.
  const cleanerRel = codexPart.CODEX_CLEANER_RULES_REL;
  const cleanerPath = literalHomePath(home, '.pact/tools/cleaner.mjs', process.platform);
  const cleanerWanted = toolsOn.includes('cleaner') && taken.some(h => h.id === 'codex');
  const cleanerPlain = !linkIn(cleanerRel) && (!io.present(live(home, cleanerRel)) || io.isFile(live(home, cleanerRel)));
  const cleanerText = cleanerWanted && cleanerPath.isLiteral && cleanerPlain ? codexPart.codexCleanerRulesText(cleanerPath.text, node.real) : null;
  const cleanerNow = cleanerPlain ? io.readOptional(live(home, cleanerRel))?.toString('utf8') ?? null : null;
  const cleanerWill = cleanerText !== null && cleanerText !== cleanerNow;
  const cleanerOff = cleanerText === null && cleanerNow !== null ? [cleanerRel] : [];
  const removals = [...identityRemovals, ...cleanerOff];
  const cleanerLines = [
    ...(cleanerWill ? [`  ~/${cleanerRel}: would be written, so Codex runs the cleaner's show outside its sandbox with no prompt`] : []),
    ...cleanerOff.map(rel => `  ~/${rel}: would be removed`),
    ...(cleanerWanted && cleanerText === null ? [`WARN: ~/${cleanerRel} is not written, since ${cleanerPlain ? 'your home path holds a character the install can\'t quote' : 'it is, or goes through, a link, or is not a file'}; Codex asks before the cleaner runs outside its sandbox.`] : []),
    ...(!cleanerWanted && !cleanerPlain && io.present(live(home, cleanerRel)) ? [`WARN: ~/${cleanerRel} is not removed, since it is, or goes through, a link, or is not a file; delete it by hand, or Codex keeps running the cleaner's show outside its sandbox.`] : []),
  ];
  const keyFolder = io.present(live(home, identityPart.IDENTITY_OLD_KEY_FOLDER));
  const recordedOld = core.IDENTITY_ENV_RETIRED.some(k => (record ? Object.hasOwn(record.identityEnv, k) || Object.hasOwn(record.codexEnv, k) : false));
  const oldHelper = core.GH_ENV_PROVIDERS.some(p => io.isFile(live(home, gitconfigRel(p))) && identityPart.oldHelperIn(io.readOptional(live(home, gitconfigRel(p)))?.toString('utf8') ?? ''));
  for (const rel of identityRemovals) idLines.push(`  ~/${rel}: would be removed${oldFiles.includes(rel) ? " (left by gh-app)" : ''}`);
  const identityRules = codexPart.CODEX_IDENTITY_RULES_REL;
  if (!identitySwitch && !offFiles.includes(identityRules) && io.present(live(home, identityRules))) idLines.push(`WARN: ~/${identityRules} stays, so Codex may still run gh app-auth and git's push, fetch and pull outside its sandbox with no prompt; delete it by hand, unless you wrote it yourself.`);
  return {
    identityOn, refusal, gitconfigRel, idLines, placeholderFor, turningOff, oldFiles, cleanerRel, cleanerText,
    cleanerNow, cleanerWill, removals, cleanerLines, keyFolder, recordedOld, oldHelper,
  };
}

/** Antigravity's grants and folder rights, and the identity step's lines. */
function planAntigravity({
  home, record, depsWill, taken, node, toolsOn, identitySwitch, recorded, linkIn, p, idLines, turningOff, oldFiles, keyFolder,
  recordedOld, oldHelper,
}: Request & Source & Checked & FilePlan & IdentityPlan) {
  // Off, the pact's grants leave Antigravity's config and CLI settings; every other grant stays.
  const agTaken = taken.some(h => h.id === 'antigravity');
  const agRemoving = !agTaken && recorded.some(h => h.id === 'antigravity');
  const agPosterPath = agTaken && toolsOn.includes('poster') ? literalHomePath(home, '.pact/tools/poster.mjs', process.platform) : null;
  const agPosterWanted = agPosterPath?.isLiteral ? antigravityPart.antigravityPosterGrant(agPosterPath.text) : [];
  const applyGrantSteps = (base: string, fn: (text: string, wanted: string[], isOurs: (g: unknown) => boolean) => { changed: boolean, removed: unknown[], text?: string } | null, steps: Array<[string[], (g: unknown) => boolean]>) => {
    let cur = base;
    let changed = false;
    for (const [wanted, isOurs] of steps) {
      const res = fn(cur, wanted, isOurs);
      if (res === null) return null;
      if (res.changed && res.text !== undefined) {
        cur = res.text;
        changed = true;
      }
    }
    return { changed, text: cur };
  };
  const agConfig = live(home, core.ANTIGRAVITY_CONFIG_REL);
  const agConfigPlain = !linkIn(core.ANTIGRAVITY_CONFIG_REL) && (!io.present(agConfig) || io.isFile(agConfig));
  const agConfigBytes = agConfigPlain ? io.readOptional(agConfig) : null;
  // The pact's identity rules leave with the switch, and, as the poster's do, on every install without Antigravity, so one an earlier install couldn't take out goes later.
  const agIdentityOff = turningOff || !agTaken;
  const agOff = agIdentityOff && agConfigBytes !== null ? antigravityPart.antigravityGrantsNext(agConfigBytes.toString('utf8'), [], antigravityPart.isIdentityGrant) : null;
  if (agOff?.changed) idLines.push(`  ~/${core.ANTIGRAVITY_CONFIG_REL}: the pact's grants would be removed`);
  // PACT-351 S2: keep Antigravity's terminal sandbox on (Windows AppContainer RX/X ACLs; POSIX scoped read_file grants).
  const agRecordedRead = record ? record.antigravityRead : [];
  const agSandboxPlan = process.platform !== 'win32' && (agTaken || agRemoving || agRecordedRead.length > 0) ? antigravityPart.antigravitySandboxReadPlan({ home, nodeDir: agTaken ? dirname(node.real) : null, platform: process.platform, recorded: agRecordedRead }) : null;
  const agReadWanted = process.platform !== 'win32' && agTaken && agSandboxPlan ? agSandboxPlan.wanted : [];
  const agReadEntryFor = v => ({ harness: 'antigravity', path: core.ANTIGRAVITY_CONFIG_REL, key: core.ANTIGRAVITY_READ_KEY, value: v, sha256: io.sha256(jsonPart.canonical(v)) });
  const agReadEntries = agReadWanted.map(agReadEntryFor);
  const agBaseText = agOff?.changed && agOff.text !== undefined ? agOff.text : (agConfigBytes !== null ? agConfigBytes.toString('utf8') : (agTaken && (agPosterWanted.length > 0 || agReadWanted.length > 0) ? '{}\n' : null));
  const agPosterRes = agConfigPlain && agBaseText !== null ? antigravityPart.antigravityGrantsNext(agBaseText, agPosterWanted, antigravityPart.isPosterGrant) : null;
  const agAfterPoster = agPosterRes?.changed && agPosterRes.text !== undefined ? agPosterRes.text : agBaseText;
  const agSandboxNext = agSandboxPlan && agConfigPlain && agAfterPoster !== null ? antigravityPart.antigravityGrantsNext(agAfterPoster, agTaken ? agSandboxPlan.wanted : [], agSandboxPlan.isOurs) : null;
  const agConfigFinalText = agSandboxNext?.changed && agSandboxNext.text !== undefined ? agSandboxNext.text : (agPosterRes?.changed && agPosterRes.text !== undefined ? agPosterRes.text : (agOff?.changed && agOff.text !== undefined ? agOff.text : undefined));
  const agConfigWill = agConfigFinalText !== undefined;
  const agConfigWriteText = agConfigFinalText;
  // PACT-370: mirror the pact's command rules (and POSIX read_file rules) into ~/.gemini/antigravity-cli/settings.json.
  // Invalid JSON or a non-file target leaves it untouched with a warning.
  const agCli = live(home, hooksPart.AG_CLI_SETTINGS);
  let agCliExists = false;
  let agCliPlain = true;
  try {
    lstatSync(agCli);
    agCliExists = true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') agCliPlain = false;
  }
  if (agCliExists && agCliPlain) {
    try {
      agCliPlain = statSync(agCli).isFile();
    } catch {
      agCliPlain = false;
    }
  }
  const agCliBytes = agCliPlain && agCliExists ? io.readOptional(agCli) : null;
  const agGrantSteps: Array<[string[], (g: unknown) => boolean]> = [
    ...(agIdentityOff ? [[[], antigravityPart.isIdentityGrant] as [string[], (g: unknown) => boolean]] : []),
    [agPosterWanted, antigravityPart.isPosterGrant] as [string[], (g: unknown) => boolean],
    ...(agSandboxPlan ? [[agTaken ? agSandboxPlan.wanted : [], agSandboxPlan.isOurs] as [string[], (g: unknown) => boolean]] : []),
  ];
  const agCliDirExists = io.liveState(live(home, hooksPart.AG_CLI_SETTINGS.split('/').slice(0, -1).join('/'))).exists;
  const agCliWantCreate = agTaken && agCliDirExists && (agPosterWanted.length > 0 || agReadWanted.length > 0);
  const agCliBaseText = agCliBytes !== null ? agCliBytes.toString('utf8') : (agCliWantCreate ? '{}\n' : null);
  const agCliRes = agCliPlain && agCliBaseText !== null ? applyGrantSteps(agCliBaseText, antigravityPart.antigravitySettingsAllowNext, agGrantSteps) : null;
  const agCliOffChanged = agIdentityOff && agCliBytes !== null && Boolean(antigravityPart.antigravitySettingsAllowNext(agCliBytes.toString('utf8'), [], antigravityPart.isIdentityGrant)?.changed);
  if (agCliOffChanged) idLines.push(`  ~/${hooksPart.AG_CLI_SETTINGS}: the pact's grants would be removed`);
  const agByHand = identitySwitch ? '' : " Delete by hand any grant in it for gh app-auth or for git's push, fetch and pull, unless you wrote it yourself.";
  // PACT-474: after the apply that switched off, a grant like the pact's may be the owner's, and no record says whose, so it is named and stays.
  const agStays = (rel: string) => idLines.push(`WARN: ~/${rel} still holds grants that may let Antigravity run gh app-auth or git's push, fetch and pull with no prompt; delete them by hand, unless you wrote them yourself.`);
  if (!identitySwitch && !agIdentityOff) {
    if (agConfigBytes !== null && antigravityPart.antigravityGrantsNext(agConfigBytes.toString('utf8'), [], antigravityPart.isIdentityGrant)?.changed) agStays(core.ANTIGRAVITY_CONFIG_REL);
    if (agCliBytes !== null && antigravityPart.antigravitySettingsAllowNext(agCliBytes.toString('utf8'), [], antigravityPart.isIdentityGrant)?.changed) agStays(hooksPart.AG_CLI_SETTINGS);
  }
  const agCliWill = Boolean(agCliRes?.changed);
  const agCliBad = !agCliPlain || (agCliBaseText !== null && agCliRes === null);
  const agCliWarnLines = agCliBad && (agTaken || agRemoving || turningOff || agCliBytes !== null) ? [`WARN: ~/${hooksPart.AG_CLI_SETTINGS} is not a valid JSON object the install reads; leaving it untouched.${agByHand}`] : [];
  // A config.json the install can't change keeps the rules it holds; off Windows, the read grants' own warning says so.
  const agConfigWarn = `WARN: ~/${core.ANTIGRAVITY_CONFIG_REL} is not a plain JSON object the install reads (a link, folder, or invalid JSON); leaving it untouched, with any of the pact's allow rules in it.${agByHand}`;
  const agConfigBad = !agConfigPlain || (agBaseText !== null && agPosterRes === null);
  const agConfigWarnLines = agConfigBad && (agTaken || agIdentityOff) && !(process.platform !== 'win32' && agSandboxPlan !== null) ? [agConfigWarn] : [];
  const agAclPlan = process.platform === 'win32' && agTaken ? antigravityPart.antigravityWindowsAclTargets({ home, nodeReal: node.real }) : null;
  const agPlannedRels = [...p.add, ...p.overwrite];
  const agAclPending = agAclPlan ? agAclPlan.targets.filter(t => {
    if (!io.present(t.path)) return antigravityPart.aclTargetPlanned(t.path, home, agPlannedRels, depsWill);
    const res = io.readWindowsAcl(t.path, ctx.env);
    return !(res.ok && antigravityPart.icaclsHasAppContainer(res.stdout, t.required));
  }) : [];
  const agSandboxLines = [
    ...(agAclPending.length || (agAclPlan?.warnings.length ?? 0) ? [`Antigravity Windows sandbox ACLs (RX-only, ${antigravityPart.APP_CONTAINER_SID}):`] : []),
    ...(agAclPlan?.warnings ?? []).map(w => `  WARN: ${core.formatPlain(w)}`),
    ...agAclPending.map(t => `  grant ${t.grant} on ${antigravityPart.redactHomePath(t.path, home)}${io.present(t.path) ? '' : ' (after install creates it)'}`),
    ...(agSandboxNext?.changed || (agSandboxPlan?.warnings.length ?? 0) || (process.platform !== 'win32' && agSandboxPlan !== null && agSandboxNext === null) ? [`Antigravity sandbox read grants (~/${core.ANTIGRAVITY_CONFIG_REL}):`] : []),
    ...(agSandboxPlan?.warnings ?? []).map(w => `  WARN: ${core.formatPlain(w)}`),
    ...(process.platform !== 'win32' && agSandboxPlan !== null && agSandboxNext === null ? [`  ${agConfigWarn}`] : []),
    ...(agSandboxNext?.changed ? [agTaken ? '  scoped read_file(...) entries would be updated' : '  scoped read_file(...) entries would be removed'] : []),
    ...(agPosterRes?.changed ? [`  ~/${core.ANTIGRAVITY_CONFIG_REL}: poster grant would be ${agPosterWanted.length ? 'updated' : 'removed'}`] : []),
    ...(agCliWill ? [`  ~/${hooksPart.AG_CLI_SETTINGS}: allow rules would be updated`] : []),
    ...agConfigWarnLines.map(w => `  ${w}`),
    ...agCliWarnLines.map(w => `  ${w}`),
  ];
  // The final check's look at each file, where the install writes it or keeps a grant in it.
  const agKeeps = agGrantSteps.some(([wanted]) => wanted.length > 0);
  const agLook = (path: string, keys: string[]) => listPart.grantsLook(path, text => antigravityPart.antigravityGrantsHold(text, keys, agGrantSteps));
  const agLooks = {
    config: agConfigWill || (agKeeps && agConfigBytes !== null && agPosterRes !== null) ? [agLook(core.ANTIGRAVITY_CONFIG_REL, ['userSettings', 'globalPermissionGrants', 'allow'])] : [],
    cli: agCliWill || (agKeeps && agCliBytes !== null && agCliRes !== null) ? [agLook(hooksPart.AG_CLI_SETTINGS, ['permissions', 'allow'])] : [],
  };
  if (keyFolder) idLines.push(`  ~/${identityPart.IDENTITY_OLD_KEY_FOLDER}/: gh-app's old key folder; the install leaves it for you`);
  const identitySteps = [...(oldFiles.length || keyFolder || recordedOld || oldHelper ? identityPart.IDENTITY_OLD_KEY_STEPS : []), ...(turningOff ? identityPart.IDENTITY_OFF_STEPS : [])];
  return {
    applyGrantSteps, agConfig, agConfigBytes, agRecordedRead, agReadEntryFor, agReadEntries, agSandboxNext,
    agConfigWill, agConfigWriteText, agCli, agCliBytes, agGrantSteps, agCliWill, agAclPending, agSandboxLines,
    identitySteps, agLooks,
  };
}

/** The merge into Claude Code's settings.json. */
function planSettings({
  home, record, claude, toolsOn, window, usage, ghProviders, claudeGuardOn, hookScripts, usageScript, lines, overlay,
  settingsRel, liveBytes, liveSettings, identityOn, refusal,
}: Request & Source & Checked & FilePlan & IdentityPlan) {
  let merged = null;
  let plain = { record: [], drop: [] };
  let identity = { set: new Map(), drop: [], record: record ? record.identityEnv : {}, conflicts: [] };
  // Every switch's deny rules, each recorded under its own key.
  // #438: the cleaner's come and go with its switch; settings left untouched keep the record's list.
  const recordedDeny = Object.fromEntries(Object.values(core.DENY_KEYS).map(k => [k, record ? record[k] : []]));
  let deny = { add: [], drop: [], record: recordedDeny };
  // #523: the cleaner's ask rules, with the cleaner's switch.
  let askPlan = { add: [], drop: [], record: record ? record.cleanerAsk : [] };
  let settings;
  let changes = [];
  let notes = [];
  // #482: the hooks and the window, merged by key.
  const compact = { window, scripts: hookScripts, recorded: record ? record.autoCompactWindow : null, platform: process.platform };
  let compactBlock = claude ? [`auto-compact-window: ${window > 0 ? `on, ${window} tokens` : 'off'}`] : [];
  // The usage hook, on Claude Code only while it is in; with it taken out, the pact's hooks and statusLine go.
  const usagePlan = { on: usage && Boolean(claude), script: usageScript, platform: process.platform, ...lines };
  let usageLinesOut = [];
  let hookLinesOut = [];
  let claudeGuardOp = null;
  let claudeGuardGroup = null;
  const mergeTools = claude ? toolsOn : [];
  if (settingsRel === null) settings = null;
  else if (liveSettings === null) {
    settings = 'not a strict JSON object: left untouched';
    notes = ['WARN: settings.json is not a strict JSON object (a comment, a trailing comma or another root); the merge leaves it untouched, and nothing in it was checked.'];
    if (identityOn) notes.push("WARN: settings.json is left untouched, so the agent-identity switch's env keys are not set; git in a session stays your own until they are.");
    // #523: the cleaner on, its ask rules are not added to a file left untouched; say which.
    if (mergeTools.includes('cleaner')) notes.push(`WARN: settings.json is left untouched, so the cleaner's ask rules on remove --override are not added: ${core.CLEANER_ASK.map(core.formatPlain).join(', ')}`);
    // PACT-240: with Claude Code in, the terminal ask rule is not added either; say which.
    if (claude) notes.push(`WARN: settings.json is left untouched, so the ask rule on typing into your terminal is not added: ${core.TERMINAL_ASK.map(core.formatPlain).join(', ')}`);
    // signet's and agent-identity's deny rules are Claude Code's only stop where no guard hook runs; say they are missing.
    const unadded = [...(mergeTools.includes('signet') ? ['signet'] : []), ...(identityOn ? ['agent-identity'] : [])];
    if (unadded.length) notes.push(`WARN: settings.json is left untouched, so the deny rules of ${unadded.join(' and ')} are not added; Claude Code doesn't stop what they name until they are.`);
  } else {
    // cleanerDeny holds the retired rules too; each switch's plan, and the retired one, filters every recorded deny rule by its own.
    deny = settingsPart.switchDenyPlan(liveSettings, [...mergeTools.filter(s => s in core.DENY_KEYS), ...(identityOn ? ['agent-identity'] : [])], recordedDeny);
    // #523 and PACT-240: the cleaner's ask rules with its switch, and the terminal ask rule while Claude Code is in.
    const recordedAsk = record ? record.cleanerAsk : [];
    askPlan = settingsPart.joinPlans(settingsPart.cleanerAskPlan(liveSettings, mergeTools, recordedAsk), settingsPart.terminalAskPlan(liveSettings, Boolean(claude), recordedAsk));
    const claudeIdentity = identityOn && ghProviders.includes('claude');
    identity = identityPart.identityEnvPlan(liveSettings, claudeIdentity, record ? record.identityEnv : {}, claudeIdentity ? identityPart.identityEnvWanted(home, 'claude') : new Map());
    if (identity.conflicts.length) throw refusal('identity-env', `the agent-identity switch is on, but settings.json already sets env ${identity.conflicts.join(' and ')}; take it out first, since the install never overwrites your own env.`);
    // PACT-287 S3.D5: of gh-app-auth's keys, Claude Code's sessions get only the config's.
    const liveEnv = liveSettings.get('env');
    const appKeys = claudeIdentity && liveEnv instanceof Map ? identityPart.strayAppKeys(liveEnv.keys()) : [];
    if (appKeys.length) throw refusal('identity-env-app-key', `the agent-identity switch is on, but settings.json sets env ${appKeys.join(' and ')}, a gh-app-auth key the pact doesn't use.`);
    const claudeGuardScript = join(home, ...core.guardScriptRel('claude').split('/'));
    const claudeGuardTarget = process.platform === 'win32' ? claudeGuardScript.replace(/\.mjs$/, '.cmd') : claudeGuardScript;
    const claudeGuardEntry = claudeGuardOn ? guardPart.claudeGuardHookEntry({ script: claudeGuardScript, platform: process.platform, systemRoot: ctx.env.SystemRoot, node: null }) : null;
    const claudeGuardKey = hooksPart.pathKey(claudeGuardTarget, process.platform);
    const claudeGuardCmd = claudeGuardEntry ? claudeGuardEntry.get('command') : (process.platform === 'win32' ? null : '/usr/bin/env');
    const claudeGuardOpts = { entry: claudeGuardEntry, key: claudeGuardKey, platform: process.platform, command: claudeGuardCmd };
    claudeGuardGroup = claudeGuardEntry ? new Map([['matcher', guardPart.CLAUDE_GUARD_MATCHER], ['hooks', [claudeGuardEntry]]] as [string, any][]) : null;
    claudeGuardOp = guardPart.claudeGuardPlan(liveSettings, claudeGuardEntry, claudeGuardOpts).op;
    const applied = claude ? overlay : new Map();
    plain = settingsPart.overlayKeysPlan(liveSettings, applied, record ? record.entries.filter(e => e.path === settingsRel) : []);
    merged = settingsPart.mergeSettings(liveSettings, applied, deny, compact, askPlan, identity, plain.drop, claudeGuardOpts, usagePlan);
    if (liveBytes === null) settings = claude ? 'would be created from the overlay' : 'unchanged';
    else {
      settings = jsonPart.canonical(liveSettings) === jsonPart.canonical(merged) ? 'unchanged' : 'would be merged';
      if (claude) notes = settingsPart.liveSettingsLines(liveSettings, overlay, compact, claudeGuardOn ? { key: claudeGuardKey, platform: process.platform, command: claudeGuardCmd } : null, usagePlan);
    }
    changes = [...settingsPart.settingsChanges(liveSettings, applied, deny, askPlan, identity), ...plain.drop.map(k => `  - ${k}`)];
    compactBlock = hooksPart.compactLines(liveSettings, compact);
    usageLinesOut = hooksPart.usageBlock(liveSettings, applied, usagePlan);
    hookLinesOut = hooksPart.hookLines(liveSettings, applied, compact);
  }
  const settingsWill = settings !== null && settings.startsWith('would');
  return {
    deny, askPlan, settings, changes, notes, compactBlock, usagePlan, usageLinesOut, hookLinesOut, claudeGuardOp,
    claudeGuardGroup, settingsWill, merged, plain, identity,
  };
}

/** Codex's config.toml and the gh environment, then the settings.json entries the record keeps and their drift. */
function planCodex({
  home, record, taken, claude, window, identitySwitch, ghProviders, ghEnv, usageScript, overlay, claudeRecorded,
  linkIn, p, settingsRel, liveSettings, merged, plain, refusal, idLines, identitySteps, identity, deny, askPlan,
  usagePlan, claudeGuardGroup, settingsWill,
}: Request & Source & Checked & FilePlan & IdentityPlan & AntigravityPlan & SettingsPlan) {
  // Codex's config.toml: an older install's shell policy line goes (a one-time cleanup), Codex's gh environment
  // comes and goes in [shell_environment_policy.set] (PACT-254 S5.2), and ~/.pact/handoffs comes and goes in
  // [sandbox_workspace_write].writable_roots (PACT-360, H5), each from the record.
  const policyMarked = record?.shellPolicy === true;
  const policyFile = live(home, core.CODEX_CONFIG_REL);
  const codexEnvOn = ghProviders.includes('codex');
  const codexRecorded = record ? record.codexEnv : {};
  const codexTaken = taken.some(h => h.id === 'codex');
  const codexHandoffsOn = codexTaken && window > 0;
  const codexHandoffsRecorded = record ? record.codexHandoffs : null;
  const codexHandoffsCreatedTable = record ? record.codexHandoffsCreatedTable : false;
  const handoffsDir = join(home, core.NEUTRAL_REL, 'handoffs');
  const configState = io.liveState(policyFile);
  if (codexEnvOn && (linkIn(core.CODEX_CONFIG_REL) || (configState.exists && !configState.file))) throw refusal('codex-env-link', `${core.CODEX_CONFIG_REL} is not a plain file (a link, or a folder), so the install can't write Codex's gh environment into it.`);
  if (codexHandoffsOn && (linkIn(core.CODEX_CONFIG_REL) || (configState.exists && !configState.file))) throw refusal('codex-handoffs-link', `${core.CODEX_CONFIG_REL} is not a plain file (a link, or a folder), so the install can't add ~/.pact/handoffs to its writable_roots.`);
  const policyBytes = (policyMarked || codexEnvOn || Object.keys(codexRecorded).length > 0 || codexHandoffsOn || codexHandoffsRecorded !== null) && !linkIn(core.CODEX_CONFIG_REL) && configState.file ? io.readOptional(policyFile) : null;
  let configText = null;
  try {
    configText = policyBytes === null ? null : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(policyBytes);
  } catch {
    if (codexEnvOn) throw refusal('codex-env-unreadable', `${core.CODEX_CONFIG_REL} is not UTF-8 text, so the install can't place the gh environment's keys in it.`);
    if (codexHandoffsOn) throw refusal('codex-handoffs-unreadable', `${core.CODEX_CONFIG_REL} is not UTF-8 text, so the install can't add ~/.pact/handoffs to its writable_roots.`);
  }
  const policyText = policyMarked && policyBytes !== null ? codexPart.withoutShellPolicy(policyBytes) : undefined;
  const codexPlan = codexPart.codexEnvPlan(policyText ?? configText, { on: codexEnvOn, recorded: codexRecorded, wanted: codexEnvOn ? identityPart.identityEnvWanted(home, 'codex') : new Map() });
  if (codexPlan.refusal) throw refusal(codexPlan.refusal.rule, codexPlan.refusal.why);
  const handoffsPlan = codexPart.codexHandoffsPlan(codexPlan.next ?? policyText ?? configText, { on: codexHandoffsOn, recorded: codexHandoffsRecorded, path: handoffsDir, createdTable: codexHandoffsCreatedTable });
  if (handoffsPlan.refusal) throw refusal(handoffsPlan.refusal.rule, handoffsPlan.refusal.why);
  const policyNext = handoffsPlan.next ?? codexPlan.next ?? policyText;
  const policyWill = policyNext !== undefined;
  const codexEntriesFor = (rec, handoffsRec, createdTable) => [
    ...Object.entries(rec).map(([k, v]) => ({ harness: 'codex', path: core.CODEX_CONFIG_REL, key: core.codexKeyName(k), value: v, sha256: io.sha256(jsonPart.canonical(v)) })),
    ...(handoffsRec !== null ? [{ harness: 'codex', path: core.CODEX_CONFIG_REL, key: core.CODEX_HANDOFFS_KEY, value: handoffsRec, sha256: io.sha256(jsonPart.canonical(handoffsRec)) }] : []),
    ...(handoffsRec !== null && createdTable ? [{ harness: 'codex', path: core.CODEX_CONFIG_REL, key: core.CODEX_HANDOFFS_TABLE_KEY, value: true, sha256: io.sha256(jsonPart.canonical(true)) }] : []),
  ];
  // PACT-186 S2.5: what the gh environment's keys and files do in this run.
  const ghKey = k => core.GH_ENV_KEYS.includes(k);
  const ghDests = identityPart.GH_ENV_FILES.map(([, dest]) => dest);
  const ghFilesWritten = [...p.overwrite, ...p.add].some(rel => ghDests.includes(rel));
  const ghKeysSet = settingsWill && [...identity.set.keys()].some(ghKey);
  const ghLeaving = settingsWill && identity.drop.some(ghKey);
  // PACT-287: the identity step runs after every apply, once for each provider this run sets up.
  const stepFor = ghProviders;
  const codexChanged = codexPlan.set.length > 0 || codexPlan.drop.length > 0;
  const ghChanged = ghFilesWritten || ghKeysSet || ghLeaving || codexChanged || p.delete.some(rel => ghDests.includes(rel));
  // The harnesses whose open sessions keep their old environment.
  const restartNames = [...(ghFilesWritten || ghKeysSet || ghLeaving || (claude && ghChanged) ? ['Claude Code'] : []), ...(codexChanged || (ghFilesWritten && codexEnvOn) ? ['Codex'] : [])];
  // A folder the gh environment leaves stays while it holds a file the pact didn't write.
  const ghOwnNames = [...identityPart.GH_ENV_FILES.map(([, dest]) => dest.split('/').at(-1)), ...identityPart.GH_CONFIG_KNOWN];
  const ghFolderKept = rel => ((!ghEnv || rel !== '.pact/gh-config') && io.present(live(home, rel)) ? io.folderEntries(live(home, rel)).some(e => !ghOwnNames.includes(e.name)) : false);
  for (const rel of identityPart.GH_ENV_FOLDERS) if (ghFolderKept(rel)) idLines.push(`WARN: ${rel} holds files the pact didn't write, so it stays when the gh environment goes`);
  // Codex's block: its gh environment keys. A value holding the owner's home is named, never printed.
  const hiddenValue = k => (Object.hasOwn(identityPart.IDENTITY_ENV_HIDDEN, k) ? (identityPart.IDENTITY_ENV_HIDDEN as Record<string, string>)[k] : null);
  const codexBlock = [
    ...(codexChanged ? [`${core.CODEX_CONFIG_REL}: gh environment ${codexEnvOn ? 'would be written' : 'would be removed'}`] : []),
    ...codexPlan.set.map(k => `  set ${core.codexKeyName(k)}${k === core.CODEX_LOGIN_KEY ? ' = false (no login shell, so no profile runs after these keys)' : hiddenValue(k) ? ` (${hiddenValue(k)})` : ` = ${JSON.stringify(codexPlan.record[k])}`}`),
    ...codexPlan.drop.map(k => `  - ${core.codexKeyName(k)}`),
    ...(handoffsPlan.action === 'added' ? [`${core.CODEX_CONFIG_REL}: ~/${core.NEUTRAL_REL}/handoffs would be added to [${core.CODEX_HANDOFFS_TABLE}].writable_roots`] : []),
    ...(handoffsPlan.action === 'removed' ? [`${core.CODEX_CONFIG_REL}: ~/${core.NEUTRAL_REL}/handoffs would be removed from [${core.CODEX_HANDOFFS_TABLE}].writable_roots`] : []),
  ];
  // The agent identity's own block: what the apply and its identity step do, and the owner's steps.
  const identityBlock = idLines.length || identitySteps.length ? [`Agent identity: ${identitySwitch ? 'on' : 'off'}`, ...idLines, ...identitySteps] : [];
  // The overlay's two plain keys are never drift: each apply sets them again, with a warning, and the record holds them for take-out.
  // The entries the record keeps next: those the merged settings hold, or, for a file left untouched, the last ones.
  const lastEntries = claudeRecorded.filter(e => e.path === settingsRel);
  const entries = settingsRel === null || liveSettings === null
    ? claudeRecorded
    : claude ? settingsPart.settingsEntries({ harness: claude.id, path: settingsRel, merged, deny: deny.record.cleanerDeny, keyedDeny: Object.fromEntries(Object.entries(deny.record).filter(([k]) => k !== 'cleanerDeny')), ask: askPlan.record, identityEnv: identity.record, window, hooks: overlay.get('hooks'), hash: io.sha256, overlayKeys: plain.record, claudeGuard: claudeGuardGroup, usage: usagePlan.on ? { key: hooksPart.pathKey(usageScript, process.platform), platform: process.platform } : null }) : [];
  const settingsDrift = liveSettings === null ? [] : settingsPart.entryDrift(lastEntries.filter(e => !settingsPart.OVERLAY_KEYS.includes(e.key) && !identityPart.retiredEntryGone(e, liveSettings)), liveSettings);
  return {
    policyMarked, policyFile, codexRecorded, codexHandoffsOn, codexHandoffsRecorded, codexHandoffsCreatedTable,
    handoffsDir, policyBytes, policyText, codexPlan, handoffsPlan, policyNext, policyWill, codexEntriesFor,
    ghLeaving, stepFor, ghChanged, restartNames, codexBlock, identityBlock, entries, settingsDrift,
  };
}

/** Every hooks file, and whether anything is left to do. */
function planHooks({
  commit, opts, home, record, depsWill, parsed, taken, toolsOn, node, window, usage, wired, hookScripts, usageScript, lines,
  recorded, guardRecorded, linkIn, links, p, settingsRel, placeholderFor, cleanerWill, removals, agConfigWill,
  agCliWill, agAclPending, settingsWill, policyMarked, codexRecorded, codexHandoffsRecorded,
  codexHandoffsCreatedTable, codexPlan, handoffsPlan, policyWill, settingsDrift,
}: Request & Source & Checked & FilePlan & IdentityPlan & AntigravityPlan & SettingsPlan & CodexPlan) {
  // The guard's hook, one keyed merge per hooks file.
  // The session hooks (hand-off and usage) share one run.mjs entry per event in each taken harness's hooks file.
  const sessionCommand = guardPart.hooksFileCommand(hookScripts.run, { window, lines: usage ? lines : null }, process.platform, node.stable);
  const handoffOnlyCommand = guardPart.hooksFileCommand(hookScripts.run, { window, lines: null }, process.platform, node.stable);
  const sessionWired = (window > 0 || usage) && sessionCommand !== null ? taken.filter(h => core.builtParts(h).guard) : [];
  const usageWired = usage && sessionCommand !== null ? taken.filter(h => core.builtParts(h).guard) : [];
  const commandForKey = key => (key.endsWith('.Stop') || key.endsWith('.SessionStart') ? handoffOnlyCommand : sessionCommand);
  const athanorCommand = guardPart.hooksFileCommand(hookScripts.run, { athanor: true }, process.platform, node.stable);
  const athanorWired = toolsOn.includes('athanor') && athanorCommand !== null ? taken.filter(h => core.builtParts(h).guard) : [];
  const hooks = guardPart.guardPlans(guardRecorded, [
    ...wired.map(h => ({ harness: h.id, path: h.hooks.file, format: h.hooks.format, command: guardPart.guardCommand({ script: join(home, ...core.guardScriptRel(h.hooks.format).split('/')), platform: process.platform, systemRoot: ctx.env.SystemRoot }) })),
    ...sessionWired.flatMap(h => guardPart.sessionHookKeys(h.hooks.format, { window, usage }).map(key => ({ harness: h.id, path: h.hooks.file, format: h.hooks.format, key, command: commandForKey(key) }))),
    ...athanorWired.map(h => ({ harness: h.id, path: h.hooks.file, format: h.hooks.format, key: `athanor.${h.hooks.format}`, command: athanorCommand })),
    // The Antigravity CLI's status line, where the CLI is: the hook gets its figures only from there.
    ...usageWired.filter(h => h.hooks.format === 'antigravity' && io.liveState(live(home, hooksPart.AG_CLI_SETTINGS.split('/').slice(0, -1).join('/'))).exists).map(h => ({ harness: h.id, path: hooksPart.AG_CLI_SETTINGS, format: 'antigravity', key: hooksPart.AG_STATUS_KEY, script: usageScript, command: '' })),
  ]);
  for (const f of hooks) {
    const why = f.path.toLowerCase() === settingsRel?.toLowerCase() ? 'the path of settings.json' : guardPart.guardPathReason(f.path, linkIn);
    if (why) core.stops.hooksPath(f.path, why);
    f.file = live(home, f.path);
    const state = io.liveState(f.file);
    if (state.exists && !state.file) core.stops.hooksNotObject(f.path);
    f.bytes = state.exists ? io.readOptional(f.file) : null;
    const current = f.bytes === null ? new Map() : jsonPart.readSettings(f.bytes.toString('utf8'));
    if (current === null) core.stops.hooksNotObject(f.path);
    Object.assign(f, guardPart.guardMerge(current, f, process.platform));
    f.drifted = guardPart.guardDrift(f, current);
    f.entries = guardPart.guardEntries(f, io.sha256);
    // The trust step goes to each harness whose entry is new or changed.
    f.trust = f.addedKeys.includes('guard.codex');
    f.sessionTrust = f.addedKeys.some(k => k.startsWith('session.codex.'));
    f.athanorTrust = f.addedKeys.includes('athanor.codex');
  }
  filesPart.checkLinks(links);
  const hooksWill = hooks.filter(f => f.changed);
  // PACT-361: a hooks file's command names the Node bare, or plain node where a shell could misread its path.
  const nodeUnquotable = node.stable !== 'node' && guardPart.bareNode(node.stable, process.platform) === 'node';
  const nodesGone = hooksPart.missingHookNodes(record ? record.entries : [], io.isFile);
  const drift = [...p.drift, ...links.drift.map(d => d.line), ...settingsDrift, ...hooks.flatMap(f => f.drifted.map(d => d.line))];
  const lastConfig = record ? record.config : new Map();
  const targetsText = list => JSON.stringify(list);
  const stale = (record && (record.commit.toLowerCase() !== commit || record.release !== opts.release)) || gateLines[0] !== 'Gate: unchanged since the last install' || rendersPart.configStale(rendersPart.configNow(parsed), lastConfig) || targetsText(taken.map(filesPart.targetsOf)) !== targetsText(recorded);
  // An agent the record lists that is now yours needs the record rewritten without it.
  const yoursListed = record ? p.yours.some(rel => record.files.some(e => e.path === rel)) : false;
  const linksWill = links.add.length || links.remove.length || (record && record.links.length !== links.keep.length);
  const nothing = !(p.overwrite.length || p.add.length || p.delete.length || linksWill || settingsWill || hooksWill.length || policyWill || policyMarked || removals.length || cleanerWill || depsWill || agConfigWill || agCliWill || agAclPending.length > 0 || placeholderFor.size || JSON.stringify(codexPlan.record) !== JSON.stringify(codexRecorded) || handoffsPlan.record !== codexHandoffsRecorded || handoffsPlan.createdTable !== codexHandoffsCreatedTable || stale || yoursListed || !record);
  return { sessionWired, hooks, hooksWill, nodeUnquotable, nodesGone, drift, targetsText, nothing };
}

/** The one list of the files this install changes or holds (gates/install-list.mts), from the parts of the plan above. */
function planList({
  home, recordBytes, claude, claudeGuardOn, depsTree, liveDeps, depsWill, claudeRecorded, linkIn, links,
  repoFiles, liveAt, p, owner, settingsRel, liveBytes, liveSettings, gitconfigRel, placeholderFor, cleanerRel,
  cleanerText, cleanerNow, cleanerWill, removals, agConfigBytes, agConfigWill, agCliBytes, agCliWill, agLooks,
  settingsWill, merged, codexRecorded, codexHandoffsRecorded, policyBytes, policyText, codexPlan, handoffsPlan,
  policyWill, stepFor, entries, hooks,
}: Request & Source & Checked & FilePlan & IdentityPlan & AntigravityPlan & SettingsPlan & CodexPlan & HookPlan) {
  const sha = (bytes: Buffer | null) => (bytes === null ? null : io.sha256(bytes));
  const codexRootGone = handoffsPlan.action !== null && codexHandoffsRecorded !== handoffsPlan.record ? codexHandoffsRecorded : null;
  const codexKept = {
    env: codexPlan.record,
    envGone: Object.fromEntries(codexPlan.drop.filter(k => !Object.hasOwn(codexPlan.record, k)).map(k => [k, codexRecorded[k]])),
    root: handoffsPlan.record,
    rootGone: codexRootGone,
    // A second line like the pact's old one is the owner's.
    policyGone: policyText !== undefined && codexPart.withoutShellPolicy(Buffer.from(policyText, 'utf8')) === undefined,
  };
  const codexListed = policyWill || Object.keys(codexPlan.record).length > 0 || handoffsPlan.record !== null;
  // Codex's rules file for the cleaner is the pact's whole, so its bytes are checked.
  const cleaner = cleanerText === null ? [] : [{ path: cleanerRel, harness: 'codex', writes: cleanerWill, sha256: cleanerNow === null ? null : liveAt(cleanerRel).sha256, looks: [{ kind: 'bytes' as const, sha256: io.sha256(Buffer.from(cleanerText, 'utf8')) }] }];
  const shared = [
    ...hooks.map(f => ({ path: f.path, harness: (f.want[0] ?? f.recorded[0]).harness, writes: f.changed, sha256: sha(f.bytes), looks: [listPart.hooksLook(f)] })),
    ...(settingsRel === null ? [] : [{ path: settingsRel, harness: 'claude', writes: settingsWill, sha256: sha(liveBytes), looks: listPart.settingsLooks({ claude: Boolean(claude), guardOn: claudeGuardOn, entries, recorded: claudeRecorded.filter(e => e.path === settingsRel), merged: liveSettings === null ? null : merged }) }]),
    ...(codexListed ? [{ path: core.CODEX_CONFIG_REL, harness: 'codex', writes: policyWill, sha256: sha(policyBytes), looks: [listPart.codexLook(codexKept)] }] : []),
    ...(agLooks.config.length ? [{ path: core.ANTIGRAVITY_CONFIG_REL, harness: 'antigravity', writes: agConfigWill, sha256: sha(agConfigBytes), looks: agLooks.config }] : []),
    ...(agLooks.cli.length ? [{ path: hooksPart.AG_CLI_SETTINGS, harness: 'antigravity', writes: agCliWill, sha256: sha(agCliBytes), looks: agLooks.cli }] : []),
    ...cleaner,
    ...[...placeholderFor.keys()].map(id => ({ path: gitconfigRel(id), harness: core.PACT_ID, writes: true, sha256: liveAt(gitconfigRel(id)).sha256, looks: [listPart.placeholderLook(gitconfigRel(id))] })),
  ];
  // The identity step writes Antigravity's CLI settings only where the CLI's folder is.
  const step = stepFor.flatMap(id => listPart.identityStepFiles(id))
    .filter(f => f.path !== hooksPart.AG_CLI_SETTINGS || io.present(dirname(live(home, f.path))))
    .map(f => ({ ...f, plain: !linkIn(f.path) && (!io.present(live(home, f.path)) || io.isFile(live(home, f.path))) }));
  const list = listPart.changeList({
    files: repoFiles, written: new Set([...p.overwrite, ...p.add]), deleted: p.delete, removals, live: liveAt, harnessOf: owner,
    packages: liveDeps === null ? null : { path: `${core.DEPS_DEST}node_modules`, tree: depsTree, writes: depsWill },
    links, shared, step, record: sha(recordBytes),
  });
  return { list };
}

/** The six parts of the plan above, in the order their refusals come, then the list of files they change. Each value holds everything so far. */
function planHome(sofar: Request & Source & Checked) {
  const withFiles = { ...sofar, ...planFiles(sofar) };
  const withIdentity = { ...withFiles, ...planIdentity(withFiles) };
  const withAntigravity = { ...withIdentity, ...planAntigravity(withIdentity) };
  const withSettings = { ...withAntigravity, ...planSettings(withAntigravity) };
  const withCodex = { ...withSettings, ...planCodex(withSettings) };
  const withHooks = { ...withCodex, ...planHooks(withCodex) };
  return { ...withHooks, ...planList(withHooks) };
}

/** The plan as text, for a dry run and an apply, the gate block last. */
function report({
  run, work, commit, home, project, staged, record, parsed, choice, taken, renders, boundHash, on,
  toolsOn, identitySwitch, rules, guardOn, recorded, linkable, links, repoFiles, liveAt, p, owner, unrecorded,
  settingsRel, cleanerLines, agSandboxLines, settings, changes, notes, compactBlock, usageLinesOut, hookLinesOut,
  claudeGuardOp, settingsWill, policyText, codexBlock, identityBlock, settingsDrift, sessionWired, hooks,
  nodeUnquotable, nodesGone, nothing, list,
}: Request & Source & Checked & FilePlan & IdentityPlan & AntigravityPlan & SettingsPlan & CodexPlan & HookPlan & Listing) {
  // One block per harness, the pact's own files first.
  for (const l of harnessLines(choice)) say(l);
  for (const w of renders.warnings) say(`WARN: ${core.formatPlain(w)}`);
  if (!linkable && links.copy.length) say(filesPart.NO_LINK_LINE);
  for (const w of links.warnings) say(`WARN: ${core.formatPlain(w)}`);
  const changed = new Set([...p.overwrite, ...p.add]);
  const ids = [...new Set([...(repoFiles.size || record ? ['pact'] : []), ...taken.map(h => h.id), ...recorded.map(h => h.id)])];
  for (const id of ids) {
    const h = taken.find(t => t.id === id);
    say(id === 'pact' ? `== pact home (${core.NEUTRAL_REL}) ==` : `== ${id} (${h ? h.name : 'taken out'}) ==`);
    const mine = rel => owner(rel) === id;
    const driftHere = [...p.drift.filter(l => mine(l.slice(0, l.indexOf(' (')))), ...links.drift.filter(d => d.harness === id).map(d => d.line), ...(id === 'claude' ? settingsDrift : []), ...hooks.flatMap(f => f.drifted.filter(d => d.harness === id).map(d => d.line))];
    for (const [title, items] of [['Drift', driftHere], ['Overwrite', p.overwrite.filter(mine)], ['Add', p.add.filter(mine)], ['Delete', p.delete.filter(mine)], ['Yours, left as is', [...p.yours.filter(mine), ...links.yours.filter(l => l.harness === id).map(l => l.path)]]]) {
      say(`${title}: ${items.length}`);
      for (const i of items) say(`  ${core.formatPlain(i)}`);
    }
    const linking = filesPart.linkLines(links, id);
    if (linking.length) say(`Links: ${linking.length}`);
    for (const l of linking) say(`  ${core.formatPlain(l.trim())}`);
    if (h && core.builtParts(h).agents) for (const l of filesPart.retiredAgentLines(rel => liveAt(rel).exists, p.delete, h.agents.dir)) say(l);
    say(`Unchanged: ${[...repoFiles.keys()].filter(rel => mine(rel) && !changed.has(rel)).length}`);
    for (const rel of unrecorded.filter(mine)) say(`WARN: ${core.formatPlain(rel)} already exists and the install record does not list it; --apply refuses until you move it out of the way; after an install from before ~/.pact, follow the one-time removal in docs/install.md.`);
    if (id === 'claude' && settings !== null) {
      say(`settings.json: ${settings}`);
      if (settingsWill) for (const l of changes) say(l);
      for (const l of compactBlock) say(l);
      for (const l of usageLinesOut) say(l);
      for (const l of hookLinesOut) say(l);
      if (claudeGuardOp) say(`  hook PreToolUse: ${claudeGuardOp}`);
      for (const l of notes) say(l);
    }
    if (nodeUnquotable && sessionWired.some(w => w.id === id)) say(hooksPart.HOOK_NODE_NOTE);
    for (const f of hooks.filter(f => [...f.want, ...f.recorded].some(w => w.harness === id))) for (const l of guardPart.guardLines(f, id)) say(l);
    if (id === 'codex' && policyText !== undefined) say(codexPart.SHELL_POLICY_DRY_LINE);
    if (id === 'codex') for (const l of codexBlock) say(l);
  }
  // The line belongs to Codex's block; with Codex no longer taken or recorded there is none, so it stands alone.
  if (policyText !== undefined && !ids.includes('codex')) say(codexPart.SHELL_POLICY_DRY_LINE);
  if (!ids.includes('codex')) for (const l of codexBlock) say(l);
  for (const l of identityBlock) say(l);
  for (const l of agSandboxLines) say(l);
  for (const gone of nodesGone) for (const l of hooksPart.hookNodeGoneLines(gone)) say(l);
  if (cleanerLines.length) say('Codex and the cleaner:');
  for (const l of cleanerLines) say(l);
  if (guardOn) say(guardPart.guardRulesLine(rules, { identity: identitySwitch }));
  for (const w of p.warnings) say(`WARN: ${core.formatPlain(w)}`);
  // What --apply will copy first (#272, S9): the list the backup takes.
  for (const l of listPart.leftOutLines(list)) say(l);
  say(backupPart.backupLine(list, settingsRel));
  const folder = io.scanBackups(home);
  if (folder.link) say(`WARN: ${backupPart.BACKUPS_REL} is not a plain folder: a link, a file or another reparse point; --apply refuses until it is moved out of the way.`);
  if (folder.staging.length) say(backupPart.stagingLine(folder.staging));
  if (folder.others) say(backupPart.othersLine(folder.others));
  say('Configuration:');
  for (const l of rendersPart.configBlock(parsed, boundHash, record, renders.rules.map(r => r.id).sort())) say(l);
  for (const l of filesPart.commandsBlock(on, staged.keys(), parsed.commands, parsed.commandsOff)) say(l);
  const upgradeNote = filesPart.commandsUpgradeNote(parsed, on, project);
  if (upgradeNote) say(upgradeNote);
  for (const l of filesPart.toolsBlock(toolsOn, staged.keys(), project ? null : parsed.decisionModel, identitySwitch, parsed.hintGone)) say(l);
  for (const l of rendersPart.skillsBlock(parsed)) say(l);
  if (run.dirty) say(`Working tree: DIRTY (${run.dirty} path(s)); the check ran on commit ${commit}, and uncommitted edits are not checked. --apply will refuse.`);
  else say('Working tree: clean');
  if (nothing) say('Nothing to do.');
  leftoverNote(tmpdir(), basename(work));
  // The gate block comes last, after the checks' own output, so nothing they print can stand in for it.
  for (const l of gateLines) say(l);
  return { changed, folder };
}

/** The review output, the end of a dry run, and for an apply its checks and the backup. Returns whether to apply. */
async function bind({
  run, commit, stage, opts, home, releaseFrom, parsed, diffFile, renders, boundHash, reviewFile, reviewHash,
  ghProviders, securityLine, behind, unrecorded, settingsRel, liveSettings, drift, nothing, list, folder,
}: Request & Source & Checked & FilePlan & HookPlan & Listing & Reported) {
  requestPart.checkBinding(opts, boundHash, commit);
  const configApplies = parsed.config.kind !== 'none';

  // The review output, once every check for this run has passed (V1, X3).
  const writeReview = async () => {
    if (opts.reviewFolder === null) return;
    const review = await loadCore('review-core.mts');
    const report = review([resolve(opts.reviewFolder), home, reviewFile, diffFile, ...(renders.work ? [live(stage, WORK_RENDER)] : [])]);
    for (const l of core.showLines(core.outputLines(report.lines), 'review')) say(l);
    requestPart.checkReviewLines(report, reviewHash, parsed.diffHash, renders.work);
    say(`Review output: rendered-rules.txt, ${renders.work ? 'rendered-work.txt, ' : ''}config.diff written to the review folder.`);
  };

  if (!opts.apply) {
    await writeReview();
    const stops = [
      ...(drift.length > 0 ? ['drift'] : []),
      ...(behind !== null ? ['behind'] : []),
      ...(unrecorded.length > 0 ? ['unrecorded'] : []),
      ...(run.dirty > 0 ? ['dirty'] : []),
      ...(settingsRel !== null && liveSettings === null ? ['settings'] : []),
      ...(folder.link ? ['backups-link'] : []),
      ...(folder.staging.length > 0 ? ['backups-staging'] : []),
      ...(ghProviders.length > 0 && findProgram('gh', ctx.env, process.platform) === null ? ['identity-gh'] : []),
      ...(nothing ? ['nothing'] : []),
    ];
    say(requestPart.dryRunPromptLine({ stops, warnings: warnCount, securityDefaults: securityLine !== null, identity: ghProviders.length > 0 }));
    say("Dry run only. After the owner's go-ahead, run:");
    say(`  ${requestPart.applyLine(opts.paths, commit, configApplies ? boundHash : null, process.platform, releaseFrom())}`);
    say('RESULT: pass');
    return false;
  }
  requestPart.checkApply({ configApplies, hashGiven: opts.renderedHash !== null, drift: drift.length > 0, dirty: run.dirty > 0, settingsObject: settingsRel === null || liveSettings !== null, unrecorded });

  // Apply (X2 to X5): the review last, then the writes.
  await writeReview();
  // @@TEST-BACKUP-HOOK@@
  // The backup, after every check and before CHECKS DONE, so a backup that fails still changed nothing (#272, S7).
  const toKeep = backupPart.backupEntries(list);
  const started = () => {
    backupStarted = true;
    say('BACKUP STARTED');
    // @@TEST-BACKUP-STARTED-HOOK@@
  };
  const made = io.takeBackup(io.FS_OPS, { home, commit, entries: toKeep, now: () => new Date(), started });
  backup = made.name;
  say(`backed up ${made.files} file(s) to ${backupPart.BACKUPS_REL}/${backup}`);
  say('CHECKS DONE');
  return true;
}

/** The writes, with the record written after each change it lists. */
function applyHome({
  commit, stage, opts, home, recordFile, record, gateNow, stageDeps, npmCli, npmEnv, depsTree, depsLock, depsHome,
  liveDeps, depsWill, parsed, renderedWorkflows, taken, writeSettings, ghEnv, recorded, targets, claudeRecorded,
  mergedFiles, linkIn, links, neutral, repoFiles, sourceOf, liveAt, p, owner, settingsFile, merged, gitconfigRel,
  placeholderFor, cleanerRel, cleanerText, cleanerWill, removals, applyGrantSteps, agConfig, agRecordedRead,
  agReadEntryFor, agReadEntries, agSandboxNext, agConfigWill, agConfigWriteText, agCli, agGrantSteps, agCliWill,
  agAclPending, usagePlan, usageLinesOut, claudeGuardOp, settingsWill, policyFile, codexRecorded, codexHandoffsOn,
  codexHandoffsRecorded, codexHandoffsCreatedTable, handoffsDir, policyText, codexPlan, handoffsPlan, policyNext,
  policyWill, codexEntriesFor, ghLeaving, entries, hooks, hooksWill, targetsText, changed,
}: Request & Source & Checked & FilePlan & IdentityPlan & AntigravityPlan & SettingsPlan & CodexPlan & HookPlan & Reported) {
  writing = true;
  say('Applying.');
  for (const l of gateLines) say(l);
  mkdirSync(home, { recursive: true });
  // The record is written after each change, so a failed apply leaves it
  // matching the disk where it stopped: it starts as what is
  // already true, the last install's files and those that need no write.
  const files = new Map();
  for (const e of record ? record.files : []) if (e.path !== null && filesPart.inTargets(e.path, e.harness, targets) && filesPart.skipReason(e.path, linkIn, mergedFiles) === null && !p.yours.includes(e.path) && liveAt(e.path).file) files.set(e.path, { harness: e.harness, sha256: e.sha256 });
  for (const [rel, sha] of repoFiles) if (!changed.has(rel)) files.set(rel, { harness: owner(rel), sha256: sha });
  const linkOf: (l: { path: string, harness: string, target: string }) => [string, { harness: string, path: string, target: string }] = l => [l.path, { harness: l.harness, path: l.path, target: l.target }];
  // What is on disk now, as the record lists it. writeRecord alone reads it whole.
  const disk = {
    files,
    // The last install's links that still stand, then each as it is made or removed.
    links: new Map([...links.keep, ...links.remove].map(linkOf)),
    entries: claudeRecorded,
    // Codex's gh environment entries and ~/.pact/handoffs writable root: the last install's until config.toml is written.
    codex: codexEntriesFor(codexRecorded, codexHandoffsRecorded, codexHandoffsCreatedTable),
    // Each hooks file's entries: the last install's until it is written, or at once when it needs no write.
    hooks: new Map(hooks.map(f => [f.path, f.changed ? f.recorded : f.entries])),
    // Antigravity's POSIX read_file entries: keep the last install's when config.json is skipped or until it is written.
    agRead: agSandboxNext === null || agSandboxNext.changed ? agRecordedRead.map(agReadEntryFor) : agReadEntries,
    deps: record?.deps ?? null,
  };
  let recordSha = '';
  const writeRecord = () => {
    const now = taken.map(filesPart.targetsOf);
    // A harness of the last install stays listed while the record still names a file in its folders.
    const kept = recorded.filter(old => !now.some(t => targetsText(t) === targetsText(old)) && ([...disk.files].some(([rel, f]) => f.harness === old.id && filesPart.inTargets(rel, old.id, [old]) && !filesPart.inTargets(rel, old.id, now)) || [...disk.links.values()].some(l => l.harness === old.id && !now.some(t => t.id === old.id))));
    const sorted = new Map([...disk.files].sort(([a], [b]) => (a < b ? -1 : 1)));
    // The window stays recorded when the settings file is left untouched.
    const text = core.recordText({ commit, release: opts.release, digest: parsed.digest, harnesses: [...now, ...kept], userHash: parsed.config.kind === 'user' ? parsed.config.sha256 : null, blockHashes: parsed.config.kind === 'user' ? parsed.blockHashes : new Map(), baseHash: parsed.base, defaultBlockHashes: parsed.base ? parsed.defaultBlockHashes : new Map(), files: sorted, links: [...disk.links.values()].sort((a, b) => (a.path < b.path ? -1 : 1)), entries: [...disk.entries, ...disk.codex, ...disk.agRead, ...[...disk.hooks.values()].flat()], gateNow, deps: disk.deps });
    io.writeReplacing(recordFile, text);
    recordSha = io.sha256(Buffer.from(text));
  };
  const writeHooks = f => {
    io.writeReplacing(f.file, jsonPart.settingsText(f.merged));
    disk.hooks.set(f.path, f.entries);
    writeRecord();
    say(`merged ${f.path}`);
  };
  // PACT-287: an env key never names a missing agent gitconfig, or one with an older helper line, so the placeholder
  // goes before any key is written.
  for (const [p, text] of placeholderFor) {
    io.writeReplacing(live(home, gitconfigRel(p)), Buffer.from(text, 'utf8'));
    say(`wrote ~/${gitconfigRel(p)} (the helper reset alone, until the identity step writes it)`);
  }
  // A hook goes before the files it runs are deleted, and comes after the files it runs are written, so no entry names a missing wrapper.
  // A file that only loses hooks, or drops a deleted hook script without adding a guard wrapper, is written early too.
  const scriptDeleting = p.delete.includes(core.HANDOFF_SCRIPT_REL) || p.delete.includes(hooksPart.USAGE_SCRIPT_REL);
  const hooksEarly = hooksWill.filter(f => !f.want.length || !f.addedKeys.length || (scriptDeleting && !f.addedKeys.some(k => k.startsWith('guard.'))));
  // PACT-186: the gh environment's keys go before its files, so GH_CONFIG_DIR never names a missing folder.
  // The usage hook's arguments and statusLine go before usage-pause.mjs; off, its block lists nothing but what goes.
  const usageLeaving = !usagePlan.on && (usageLinesOut.length > 1 || p.delete.includes(hooksPart.USAGE_SCRIPT_REL));
  const settingsEarly = settingsWill && (claudeGuardOp === 'removed' || ghLeaving || usageLeaving);
  const put = (rel, source, sha256, harnessId) => {
    const bytes = renderedWorkflows.has(rel) ? renderedWorkflows.get(rel).buf : readFileSync(live(stage, source));
    io.writeReplacing(live(home, rel), bytes);
    disk.files.set(rel, { harness: harnessId, sha256 });
    writeRecord();
    say(`installed ${rel}`);
  };
  // The scripts the entries start are written before settings or early hooks files that name them (PACT-361, PACT-360).
  const placed = settingsEarly || hooksEarly.length > 0 ? [...changed].filter(rel => rel.startsWith(core.HOOKS_DEST)) : [];
  for (const rel of placed) put(rel, sourceOf.get(rel), repoFiles.get(rel), owner(rel));
  for (const f of hooksEarly) writeHooks(f);
  if (settingsEarly) {
    writeSettings(settingsFile, jsonPart.settingsText(merged));
    disk.entries = ghLeaving || usageLeaving ? entries : disk.entries.filter(e => e.key !== 'hooks.PreToolUse');
    writeRecord();
    say('merged settings.json');
  }
  // PACT-254 S5.2: Codex's config.toml, written once: before the files when its gh environment only leaves, so
  // GH_CONFIG_DIR never names a missing folder, and after them otherwise.
  const writeConfig = () => {
    if (codexHandoffsOn) mkdirSync(handoffsDir, { recursive: true });
    io.writeReplacing(policyFile, policyNext);
    disk.codex = codexEntriesFor(codexPlan.record, handoffsPlan.record, handoffsPlan.createdTable);
    writeRecord();
    say(policyText !== undefined ? codexPart.SHELL_POLICY_APPLY_LINE : `merged ${core.CODEX_CONFIG_REL}`);
  };
  const configEarly = policyWill && codexPlan.drop.length > 0 && codexPlan.set.length === 0 && handoffsPlan.action !== 'added';
  if (configEarly) writeConfig();
  const stands = l => io.linkState(live(home, l.path), live(home, l.target)) === 'ours';
  // A link goes before the files it points at are deleted, and comes after they are written.
  for (const l of links.remove) {
    if (stands(l)) io.removeLink(live(home, l.path));
    disk.links.delete(l.path);
    writeRecord();
    say(`unlinked ${l.path}`);
  }
  for (const rel of p.delete) {
    io.removeFile(live(home, rel));
    disk.files.delete(rel);
    writeRecord();
    say(`deleted ${rel}`);
  }
  const tidy = rel => {
    if (!io.removeIfEmpty(live(home, rel))) say(filesPart.folderLeftLine(rel));
  };
  for (const rel of filesPart.skillFolders(p.delete, targets)) tidy(rel);
  for (const rel of filesPart.kitFolders(p.delete)) tidy(rel);
  // PACT-287 S3.D12: what an older gh-app left, and off, what the switch wrote, after the keys that name it.
  for (const rel of removals) {
    io.removeFile(live(home, rel));
    say(`removed ~/${rel}`);
  }
  if (agConfigWill && agConfigWriteText !== undefined) {
    io.writeReplacing(agConfig, Buffer.from(agConfigWriteText, 'utf8'));
    disk.agRead = agReadEntries;
    writeRecord();
    say(agSandboxNext?.changed ? `updated ~/${core.ANTIGRAVITY_CONFIG_REL} (Antigravity sandbox read grants)` : `removed the pact's grants from ~/${core.ANTIGRAVITY_CONFIG_REL}`);
  }
  // The shim folder an older install left goes once empty, and the gh config folder with the gh environment.
  for (const rel of identityPart.GH_ENV_FOLDERS) if (!ghEnv || rel !== '.pact/gh-config') tidy(rel);
  for (const rel of changed) if (!placed.includes(rel)) put(rel, sourceOf.get(rel), repoFiles.get(rel), owner(rel));
  // PACT-290: the packages, after their manifest and lockfile, from the cache the checks filled, offline.
  if (depsWill) {
    const failed = io.swapDeps({ depsHome, stageDeps, want: depsTree, env: npmEnv, cli: npmCli });
    if (failed) throw new core.Refusal(failed.rule, failed.why);
    say('installed ~/.pact/deps/node_modules');
  }
  if (liveDeps !== null) {
    disk.deps = { lockfile: depsLock, tree: depsTree };
    writeRecord();
    // On every apply: after a swap whose leftover stayed, the next applies may have no swap to clear it.
    for (const name of io.sweepDeps(depsHome)) say(filesPart.depsLeftLine(name));
  }
  // PACT-350: after the cleaner's own files, so no rule names a missing one.
  if (cleanerWill && cleanerText !== null) {
    io.writeReplacing(live(home, cleanerRel), Buffer.from(cleanerText, 'utf8'));
    say(`wrote ~/${cleanerRel}`);
  }
  const linked = [...links.keep];
  for (const l of links.add) {
    try {
      io.makeLink(live(home, l.target), live(home, l.path));
    } catch (e) {
      // The folder is copied only where nothing came to be at its path, or where the pact's own copy stood before the link.
      if (io.present(live(home, l.path)) && !p.delete.some(rel => rel.startsWith(`${l.path}/`))) throw e;
      say(`copied ${l.path}: a link could not be made`);
      for (const [source, d] of filesPart.copyDestinations([l], neutral)) put(d.dest, source, d.sha256, d.harness);
      continue;
    }
    disk.links.set(...linkOf(l));
    linked.push(l);
    writeRecord();
    say(`linked ${l.path} -> ${l.target}`);
  }
  if (settingsWill && !settingsEarly) {
    writeSettings(settingsFile, jsonPart.settingsText(merged));
    say('merged settings.json');
  }
  disk.entries = entries;
  writeRecord();
  for (const f of hooksWill.filter(f => !hooksEarly.includes(f))) writeHooks(f);
  // PACT-370: update Antigravity CLI/ACP permissions.allow after hooksWill so any statusLine write is preserved.
  if (agCliWill) {
    const curCli = existsSync(agCli) ? readFileSync(agCli, 'utf8') : '{}\n';
    const freshCli = applyGrantSteps(curCli, antigravityPart.antigravitySettingsAllowNext, agGrantSteps);
    if (freshCli?.changed) {
      io.writeReplacing(agCli, Buffer.from(freshCli.text, 'utf8'));
      say(`updated ~/${hooksPart.AG_CLI_SETTINGS} (Antigravity allow rules)`);
    }
  }
  for (const f of hooks.filter(f => f.trust)) say(guardPart.CODEX_TRUST_LINE);
  for (const f of hooks.filter(f => f.sessionTrust)) say(guardPart.CODEX_HOOKS_TRUST_LINE);
  for (const f of hooks.filter(f => f.athanorTrust)) say(guardPart.CODEX_ATHANOR_TRUST_LINE);
  if (policyWill && !configEarly) writeConfig();
  else if (!policyWill) {
    if (codexHandoffsOn) mkdirSync(handoffsDir, { recursive: true });
    disk.codex = codexEntriesFor(codexPlan.record, handoffsPlan.record, handoffsPlan.createdTable);
    writeRecord();
  }
  // PACT-351 S2: grant Windows AppContainer RX/X ACLs after settings, hooks, and Codex config are written
  // (before verify), so a failed icacls never leaves a half-finished install without its guard hooks.
  let grantAcl = (target, grant) => io.grantWindowsAcl(target, grant, ctx.env);
  // @@TEST-ACL-HOOK@@
  antigravityPart.applyAntigravityWindowsAcls(agAclPending, { present: io.present, grant: grantAcl, home, say });
  return { disk, stands, linked, recordSha };
}

/** Reads back what was written, prunes old backups and ends the run. */
function finish({
  commit, home, record, depsHome, parsed, on, stepFor, ghChanged, restartNames, list, disk, stands, linked, recordSha,
}: Request & Source & Checked & CodexPlan & Listing & Applied) {
  // Verify: each file on the list, by its own look (X7).
  let bad = 0;
  const ok = what => say(`OK       ${what}`);
  const mismatch = what => {
    say(`MISMATCH ${what}`);
    bad++;
  };
  const underLink = rel => linked.some(l => rel.startsWith(`${l.path}/`));
  for (const { path, looks } of list) {
    for (const look of looks) {
      if (look.kind === 'bytes') (io.liveState(live(home, path)).sha256 === look.sha256 ? ok : mismatch)(path);
      // A deleted copy's path leads through the link that took its folder's place, checked by its own entry, or was copied again where no link could be made.
      else if (look.kind === 'deleted') {
        if (!disk.files.has(path) && !underLink(path) && io.liveState(live(home, path)).exists) mismatch(`${path} (should be deleted)`);
      } else if (look.kind === 'packages') {
        if (deps.treeHash(join(depsHome, 'node_modules')).hash === look.tree) ok(`${path} (packages)`);
        else mismatch(`${path} (the packages differ from the ones the checks ran on)`);
      } else if (look.kind === 'link') {
        if (stands({ path, target: look.target })) ok(`${path} (link)`);
        else if (linked.some(l => l.path === path)) mismatch(`${path} (the skill link is not there)`);
        // No link could be made, so the folder was copied: each copy by its bytes.
        else for (const [rel, f] of disk.files) if (rel.startsWith(`${path}/`)) (io.liveState(live(home, rel)).sha256 === f.sha256 ? ok : mismatch)(rel);
      } else if (look.kind === 'unlinked') {
        if (io.present(live(home, path))) mismatch(`${path} (should be unlinked)`);
      } else if (look.kind === 'record') (io.liveState(live(home, path)).sha256 === recordSha ? ok : mismatch)(path);
      else {
        const state = io.liveState(live(home, path));
        const holds = (!state.exists || state.file) && look.holds(io.readOptional(live(home, path))?.toString('utf8') ?? null);
        if (holds) ok(look.ok);
        else mismatch(look.bad);
      }
    }
  }
  if (bad) {
    say(`${bad} mismatch(es). ${backupPart.backupKept(backup)}`);
    exitCode = 1;
    return;
  }
  // Old backups go only after a verified apply; an error here leaves them, and the run still passes (#272, S8).
  for (const l of backupPart.pruneLines(io.pruneBackups(io.FS_OPS, { home, own: backup }))) say(l);
  if (ghChanged && restartNames.length) say(`restart open ${restartNames.join(' and ')} sessions; they keep the environment they started with`);
  say(`Installed commit ${commit} with ${parsed.config.kind === 'default' ? `the pact's default configuration ${parsed.digest}` : parsed.digest ? `configuration ${parsed.digest}` : 'no configuration'}; all files verified${stepFor.length ? ', and the agent-identity step checks its own next' : ''}.`);
  const welcome = rendersPart.firstInstallLine(record, on);
  if (welcome) say(welcome);
  // PACT-287: the bootstrap runs the identity step once for each provider, with the owner's own environment this
  // runner never gets; it reads this line only right before the pass.
  if (stepFor.length) say(identityPart.identityStepMark(stepFor));
  say('RESULT: pass');
}

async function main() {
  // Each value holds everything the stages so far returned.
  const request = openRun();
  const withSource = { ...request, ...readSource(request) };
  const withChecks = { ...withSource, ...await runChecks(withSource) };
  if (request.project) return installProject(withChecks);
  const withPlan = planHome(withChecks);
  const withReport = { ...withPlan, ...report(withPlan) };
  // A dry run ends in bind. For an apply, the backup is made when it returns.
  if (!await bind(withReport)) return;
  finish({ ...withReport, ...applyHome(withReport) });
}

/**
 * Runs one install from the stage this file sits in and returns its exit code (PACT-305). The bootstrap
 * never calls this: it spawns the runner as its own process, with an allow-listed environment and a clock
 * (ADR 0032, ADR 0217). A caller other than the gate's tests keeps those controls or rebuilds them.
 */
export async function run(caller: { argv: string[], env: NodeJS.ProcessEnv, write: (s: string) => void, homedir: () => string }) {
  if (running) throw new Error('install-run: one run at a time in a process');
  running = true;
  ctx = caller;
  exitCode = 0;
  warnCount = 0;
  gateLines = [];
  writing = false;
  backupStarted = false;
  named = { release: null, home: null };
  backup = null;
  try {
    await main();
  } catch (e) {
    for (const l of gateLines) say(l);
    // main() sets writing; TypeScript still reads the narrowed `false` here.
    const left = (writing as boolean | 'project') === 'project' ? rendersPart.PROJECT_LEFT : `The home folder may hold part of this install.${backup ? ` ${backupPart.backupKept(backup)}` : ''}`;
    // Between BACKUP STARTED and CHECKS DONE only the backup's own refusal knows what it removed (#272, S9).
    const staged = backupStarted && !writing;
    if (e instanceof core.Refusal) say(`REFUSED: ${e.why} ${writing ? left : staged && !e.rule.startsWith('backup-') ? backupPart.STAGING_LEFT : e.outcome}`);
    else say(`REFUSED: the install failed while it ran. ${writing ? left : staged ? backupPart.STAGING_LEFT : 'Nothing was changed.'}`);
    // PACT-209: the next step, straight after the REFUSED line. A run that began writing has one only, the owner's,
    // unless a second run finishes it: a folder grant ran out of time (PACT-444), or the packages were in use (PACT-455).
    const again = e instanceof core.Refusal && ['antigravity-acl-time', 'deps-busy'].includes(e.rule);
    say(writing && left === rendersPart.PROJECT_LEFT ? core.PROJECT_PARTIAL_NEXT : writing && !again ? core.PARTIAL_NEXT : (e instanceof core.Refusal && core.nextForRun(e.rule, named)) || core.FAILED_NEXT);
    say('RESULT: refused');
    exitCode = 1;
  } finally {
    running = false;
  }
  return exitCode;
}

// The script entry, the only shipped caller: the bootstrap spawns this file. A wrong "not main" prints no
// RESULT line, and the bootstrap refuses on that (ADR 0032, control 4).
const isMain = (() => {
  try {
    return Boolean(process.argv[1]) && realpathSync.native(fileURLToPath(import.meta.url)) === realpathSync.native(process.argv[1]);
  } catch {
    return false;
  }
})();
if (isMain) process.exitCode = await run({ argv: process.argv.slice(2), env: process.env, write: s => process.stdout.write(s), homedir });
