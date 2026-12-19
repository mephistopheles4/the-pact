// The install's agent-identity step (PACT-287). After an apply with the
// agent-identity switch on, the bootstrap (gate/install.mjs) runs this file
// from the stage, once for each provider the runner named, with the owner's own
// environment, which gh needs to find their login:
//   node gate/install-identity.mjs --home <path> --provider <claude|codex|antigravity>
// It installs gh-app-auth with gh, pinned by tag and by digest; checks that the
// provider's app keeps its key in the keyring, names one pattern for the
// pinned owner, takes no event, asks no permission beyond the named list and
// is installed on selected repositories; then writes ~/.pact/github.json and
// the provider's agent gitconfig, and reads the helpers back under the agent
// environment. The pact uses only `exec` and the helper, configured by the
// install. Every decision is a function in install-core.mjs. Each refusal is
// a REFUSED line with its NEXT line; nothing prints a token, a key or a
// file's content.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as core from './install-core.mjs';

const at = (home, rel) => join(home, ...rel.split('/'));

/**
 * gh's data folder, where gh installs an extension: GH_DATA_DIR, else XDG_DATA_HOME's gh, else on Windows
 * LOCALAPPDATA's GitHub CLI, else ~/.local/share/gh.
 * @param {Record<string, string | undefined>} env @param {string} platform @param {string} home
 */
export function ghDataDir(env, platform, home) {
  if (env.GH_DATA_DIR) return env.GH_DATA_DIR;
  if (env.XDG_DATA_HOME) return join(env.XDG_DATA_HOME, 'gh');
  if (platform === 'win32' && env.LOCALAPPDATA) return join(env.LOCALAPPDATA, 'GitHub CLI');
  return join(home, '.local', 'share', 'gh');
}

/** A program found by walking PATH's full entries, never a bare name, which Windows looks up in the current folder first. */
export function findProgram(name, env, platform) {
  const win = platform === 'win32';
  for (const raw of String(env.PATH ?? env.Path ?? '').split(win ? ';' : ':')) {
    const dir = raw.replace(/^"(.*)"$/, '$1');
    if (!(win ? /^[A-Za-z]:[\\/]/.test(dir) : dir.startsWith('/'))) continue;
    const p = join(dir, win ? `${name}.exe` : name);
    try {
      if (statSync(p).isFile() && (win || accessSync(p, constants.X_OK) === undefined)) return p;
    } catch {}
  }
  return null;
}

/** The owner's environment for gh-app-auth: every GH_APP_* key out, and the provider's config named, but Antigravity's, which is the default. */
export function appEnv(env, home, provider) {
  const out = Object.fromEntries(Object.entries(env).filter(([k]) => !/^GH_APP_/i.test(k)));
  if (provider !== 'antigravity') out.GH_APP_AUTH_CONFIG = core.ghAppAuthConfigPath(home, provider);
  return out;
}

/** Every file under gh-app-auth's data folder but the ones the install expects, each relative to the home folder; a link counts as a file. */
export function strayDataFiles(home) {
  const root = at(home, core.GH_APP_AUTH_DATA_REL);
  if (!existsSync(root)) return [];
  const out = [];
  const walk = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory() && !lstatSync(join(dir, e.name)).isSymbolicLink()) walk(join(dir, e.name), r);
      else if (!(rel === '' && core.GH_APP_AUTH_DATA_KNOWN.includes(e.name) && e.isFile())) out.push(`${core.GH_APP_AUTH_DATA_REL}/${r}`);
    }
  };
  walk(root, '');
  return out.sort();
}

class Stop extends Error {
  /** @param {string} rule @param {string} why */
  constructor(rule, why) {
    super(why);
    this.rule = rule;
    this.why = why;
  }
}
/** @returns {never} */
const stop = (rule, why) => {
  throw new Stop(rule, why);
};

/** @param {string} cmd @param {string[]} args @param {{ env: Record<string, string | undefined>, input?: string }} opts */
const realRun = (cmd, args, { env, input }) => spawnSync(cmd, args, { env, input: input ?? '', encoding: 'utf8', windowsHide: true, timeout: 300000, maxBuffer: 1 << 26, shell: false });

/**
 * One provider's step. `run(cmd, args, { env })` runs a program and gives { status, stdout, error }; `find(name)` finds
 * one on PATH; `out(line)` prints. Returns 0 on a pass, 1 on a refusal (its REFUSED and NEXT lines printed).
 * @param {{ home: string, provider: string, env: Record<string, string | undefined>, platform?: string, arch?: string,
 *   run?: typeof realRun, find?: (name: string) => string | null, out?: (line: string) => void,
 *   digests?: Readonly<Record<string, string | null>> }} opts
 */
export function identityStep({ home, provider, env, platform = process.platform, arch = process.arch, run = realRun, find, out = l => process.stdout.write(`${l}\n`), digests = core.GH_APP_AUTH_DIGESTS }) {
  const say = l => out(`agent identity (${provider}): ${l}`);
  find ??= name => findProgram(name, env, platform);
  try {
    if (!['claude', 'codex', 'antigravity'].includes(provider)) stop('identity-gh', 'the identity step was given a provider it does not know.');
    // The owner's own shell: a gh-app-auth key in it reaches Claude Code's and Antigravity's sessions, so it is named, never its value.
    for (const k of Object.keys(env).filter(k => /^GH_APP_/i.test(k)).sort()) out(`WARN: your environment sets ${k}; the sessions this shell starts inherit it. Unset it in your shell's profile.`);
    const gh = find('gh') ?? stop('identity-gh-missing', 'agent-identity needs GitHub CLI (gh), and none was found on PATH.');
    const ghRun = (args, e = env) => run(gh, args, { env: e });
    const ok = (r, rule, why) => (r.error || r.status !== 0 ? stop(rule, why) : r.stdout ?? '');
    const owners = { ...env };

    // gh-app-auth itself: gh's pinned install of the tag, checked against the digest the pact pins (S3.D4).
    const ext = join(ghDataDir(env, platform, home), 'extensions', core.GH_APP_AUTH.name);
    const binary = join(ext, `${core.GH_APP_AUTH.name}${platform === 'win32' ? '.exe' : ''}`);
    const manifest = () => (existsSync(join(ext, 'manifest.yml')) ? core.ghManifest(readFileSync(join(ext, 'manifest.yml'), 'utf8')) : null);
    const install = () => ok(ghRun(['extension', 'install', core.GH_APP_AUTH.repo, '--pin', core.GH_APP_AUTH.tag], owners), 'identity-gh', `gh could not install ${core.GH_APP_AUTH.repo} ${core.GH_APP_AUTH.tag}.`);
    if (!existsSync(ext)) install();
    if (!core.ghManifestPinned(manifest())) {
      ok(ghRun(['extension', 'remove', core.GH_APP_AUTH.command], owners), 'identity-gh', 'gh could not remove the gh-app-auth install that is not the pinned release.');
      install();
      if (!core.ghManifestPinned(manifest())) stop('identity-manifest', `gh does not record a pinned install of ${core.GH_APP_AUTH.repo} ${core.GH_APP_AUTH.tag}.`);
    }
    const asset = core.ghAppAuthAsset(platform, arch);
    const want = asset === null ? null : (digests[asset] ?? null);
    if (want === null) stop('identity-digest-unpinned', `this commit pins no sha256 for gh-app-auth ${core.GH_APP_AUTH.tag} on ${asset ?? `${platform}-${arch}`}.`);
    let have = null;
    try {
      have = createHash('sha256').update(readFileSync(binary)).digest('hex');
    } catch {}
    if (have !== want) {
      ghRun(['extension', 'remove', core.GH_APP_AUTH.command], owners);
      stop('identity-digest', `the gh-app-auth binary gh installed does not match the sha256 pinned for ${asset}; it was removed.`);
    }
    say(`gh-app-auth ${core.GH_APP_AUTH.tag}: pinned, sha256 as pinned for ${asset}`);

    // The key, in the keyring only (S3.D5).
    if (platform === 'linux' && !env.DBUS_SESSION_BUS_ADDRESS) stop('identity-keyring-linux', 'this Linux session has no D-Bus session bus, so it has no Secret Service to keep the key in.');
    const cfgRel = core.ghAppAuthConfigRel(provider);
    if (!existsSync(at(home, cfgRel))) stop('identity-config-missing', `${provider}'s gh-app-auth config ~/${cfgRel} is missing.`);
    const listed = core.identityListApp(ok(ghRun(['app-auth', 'list', '--format', 'json'], appEnv(env, home, provider)), 'identity-gh', `gh-app-auth could not list ${provider}'s config.`), provider);
    if ('refusal' in listed) return stop(listed.refusal.rule, listed.refusal.why);
    const { app } = listed;
    if (app.source !== 'keyring') stop('identity-key-storage', `${provider}'s app keeps its key somewhere other than the keyring.`);
    const stray = strayDataFiles(home);
    if (stray.length) stop('identity-stray-file', `gh-app-auth's data folder holds a file the install doesn't expect: ~/${stray[0]}${stray.length > 1 ? ` (and ${stray.length - 1} more)` : ''}. Its content is not read.`);

    // The owner and the app, read in public as the owner (S3.D6).
    const owner = core.identityPatternOwner(app.patterns);
    if (owner === null) stop('identity-config-pattern', `${provider}'s gh-app-auth config must hold exactly one pattern, github.com/<owner>/, as the dry run's setup command writes it.`);
    const api = (path, rule) => {
      const text = ok(ghRun(['api', path], owners), 'identity-read', `gh could not read ${path} from GitHub.`);
      try {
        return JSON.parse(text);
      } catch {
        return stop(rule, `GitHub's answer for ${path} is not JSON.`);
      }
    };
    const user = api(`users/${owner}`, 'identity-read');
    if (typeof user?.login !== 'string' || user.login.toLowerCase() !== owner || !Number.isSafeInteger(user.id)) stop('identity-config-pattern', `the pattern's owner is not a GitHub account by that name; rerun setup with the command the dry run printed.`);
    const botLogin = `${app.name}[bot]`;
    const bot = api(`users/${encodeURIComponent(botLogin)}`, 'identity-read');
    if (bot?.login !== botLogin || !Number.isSafeInteger(bot.id) || bot.id <= 0) stop('identity-config', `${provider}'s app is not named by its slug: GitHub has no ${botLogin}.`);
    const problem = core.identityAppProblem(api(`apps/${app.name}`, 'identity-read'), { appId: app.app_id, ownerId: user.id });
    if (problem) stop(problem.rule, problem.why);

    // Its installation, read as the app through exec, with gh finding no login of its own (S3.D6).
    const asApp = { ...appEnv(env, home, provider), GH_CONFIG_DIR: core.ghConfigDir(home), GH_TOKEN: '', GITHUB_TOKEN: '', GH_ENTERPRISE_TOKEN: '', GITHUB_ENTERPRISE_TOKEN: '' };
    const inst = ok(ghRun(['app-auth', 'exec', '--repo', `github.com/${owner}/${core.IDENTITY_CHECK_REPO}`, '--', 'gh', 'api', 'installation/repositories?per_page=1'], asApp), 'identity-read', `the installation read as ${botLogin} failed; the app must be installed on ${owner}/${core.IDENTITY_CHECK_REPO}.`);
    let instDoc = null;
    try {
      instDoc = JSON.parse(inst);
    } catch {}
    const instProblem = core.identityInstallProblem(instDoc);
    if (instProblem) stop(instProblem.rule, instProblem.why);
    say(`${botLogin} (app ${app.app_id}): key in the keyring, no events, permissions within the named list, selected repositories`);

    // The pin record and the agent gitconfig, each written whole, then the read-back (S3.D3, S3.D6).
    const pinFile = at(home, '.pact/github.json');
    const pinned = { app_id: app.app_id, slug: app.name, bot_login: botLogin, bot_id: bot.id };
    const pin = core.identityPinNext(existsSync(pinFile) ? readFileSync(pinFile, 'utf8') : null, { login: user.login, id: user.id }, provider, pinned);
    if ('refusal' in pin) stop(pin.refusal.rule, pin.refusal.why);
    const cfgFile = core.identityGitconfigPath(home, provider);
    let mine = '';
    if (existsSync(cfgFile)) {
      if (lstatSync(cfgFile).isSymbolicLink() || !lstatSync(cfgFile).isFile()) stop('identity-gitconfig', `the agent gitconfig for ${provider} is not a plain file.`);
      const split = core.identityGitconfigSplit(readFileSync(cfgFile, 'utf8'));
      mine = split.owner;
      const refused = core.identityOwnerLinesRefused(mine);
      if (refused.length) stop('identity-gitconfig-tail', `the agent gitconfig for ${provider} holds, below its marker, ${refused.join(', ')}.`);
    }
    const text = core.identityGitconfigText({ userHome: home, binary, app: pinned, xdg: existsSync(at(home, '.config/git/config')) }) + mine;
    const writeWhole = (file, body) => {
      try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(`${file}.pact-tmp`, body, { mode: 0o600 });
        renameSync(`${file}.pact-tmp`, file);
      } catch {
        rmSync(`${file}.pact-tmp`, { force: true });
        stop('identity-write', `the install could not write ~/${file.slice(home.length + 1).replaceAll('\\', '/')}.`);
      }
    };
    writeWhole(pinFile, pin.text);
    writeWhole(cfgFile, text);
    const git = find('git') ?? stop('identity-readback', 'no git was found on PATH to read the helpers back.');
    const gitEnv = Object.fromEntries(Object.entries(env).filter(([k]) => !/^GIT_CONFIG/i.test(k)));
    const readArgs = ['config', '-z', '--get-regexp', '^credential\\..*helper$'];
    const back = provider === 'antigravity' ? run(git, ['-c', `include.path=${cfgFile.replaceAll('\\', '/')}`, ...readArgs], { env: gitEnv }) : run(git, readArgs, { env: { ...gitEnv, GIT_CONFIG_GLOBAL: cfgFile } });
    const verdict = back.error || back.status !== 0 ? 'git could not read the helpers back' : core.identityReadBack(back.stdout ?? '', core.identityHelper(binary));
    if (verdict !== null) stop('identity-readback', `under the agent environment, ${verdict}.`);
    say(`wrote ~/.pact/github.json and ~/.pact/gh-app-${provider}.gitconfig; git runs gh-app-auth's helper alone for https://github.com`);
    return 0;
  } catch (e) {
    if (!(e instanceof Stop)) {
      out(`REFUSED: the identity step for ${provider} failed while it ran.`);
      out(core.FAILED_NEXT);
      return 1;
    }
    out(`REFUSED: agent identity (${provider}): ${e.why}`);
    out(/** @type {string} */ (core.nextFor(e.rule) ?? core.FAILED_NEXT));
    return 1;
  }
}

/** The command line: --home and --provider, each once, nothing else. */
export function parseStepArgs(argv) {
  const opts = { home: null, provider: null };
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i] === '--home' ? 'home' : argv[i] === '--provider' ? 'provider' : null;
    if (k === null || opts[k] !== null || argv[i + 1] === undefined) return null;
    opts[k] = argv[i + 1];
  }
  return opts.home && opts.provider ? { home: resolve(opts.home), provider: opts.provider } : null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseStepArgs(process.argv.slice(2));
  if (opts === null) {
    process.stdout.write('REFUSED: the identity step takes --home <path> --provider <name>.\nNEXT: run node gate/install.mjs from the root of the clone; it starts the step itself.\n');
    process.exitCode = 1;
  } else process.exitCode = identityStep({ ...opts, env: process.env });
}
