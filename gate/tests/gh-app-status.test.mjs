// The GitHub App helper's status mode (#602): it names what git would
// do, never a path, a value or a secret. Every case runs in-process against the
// fake world helper with a scripted git.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { GH_PLACEHOLDER_HOSTS, SHIM_MARKER, main } from '../../pact/tools/gh-app.mjs';
import { BOT, IDS, NODE, OWNER, leakSurface, printed, world } from './gh-app-world.mjs';

// The exact helper line the gitconfig writes; the world's home is filled in by gitWith.
const PACT = '!"C:/Program Files/nodejs/node.exe" "@HOME@/.pact/tools/gh-app.mjs" git-credential --provider claude';
const BOT_EMAIL = `${IDS.bot}+${BOT}@users.noreply.github.com`;
const CANARY = `canary${'q'.repeat(18)}`;

/** A scripted git: `cfg` is what the repo's config says. */
const gitWith = (w, cfg = {}) => {
  const c = { remote: `https://github.com/${OWNER}/sandbox.git`, helpers: [], email: BOT_EMAIL, askpass: '', rewrites: [], ssl: '', header: '', ...cfg };
  const ok = out => ({ status: 0, stdout: out, stderr: '' });
  const no = { status: 1, stdout: '', stderr: '' };
  w.state.git = args => {
    const a = args[0] === '-C' ? args.slice(2) : args;
    if (a[0] === 'remote') return c.remote ? ok(`${c.remote}\n`) : no;
    if (a[0] !== 'config') return no;
    if (a.includes('--get-regexp') && a.at(-1).startsWith('^credential')) return ok(c.helpers.map(h => `${h.scope}\t${h.key} ${h.value.replace('@HOME@', w.home.replaceAll('\\', '/'))}`.trimEnd()).join('\n') + '\n');
    if (a.includes('--get-regexp') && a.at(-1).startsWith('^url')) return ok(c.rewrites.join('\n') + '\n');
    if (a.at(-1) === 'user.email') return c.email ? ok(`${c.email}\n`) : no;
    if (a.at(-1) === 'core.askPass') return c.askpass ? ok(`${c.askpass}\n`) : no;
    if (a.includes('--get-urlmatch') && a.includes('http.sslVerify')) return c.ssl ? ok(`${c.ssl}\n`) : no;
    if (a.includes('--get-urlmatch') && a.includes('http.extraHeader')) return c.header ? ok(`${c.header}\n`) : no;
    return no;
  };
};
const H = (scope, value, url = 'https://github.com') => ({ scope, key: url === '' ? 'credential.helper' : `credential.${url}.helper`, value });
const run = async (t, cfg, o = {}) => {
  const w = world(t, o.world);
  gitWith(w, cfg);
  o.setup?.(w);
  const code = await main(['status', '--provider', o.provider ?? 'claude'], w.io);
  return { w, code, lines: printed(w).out.split('\n').filter(Boolean) };
};
const GOOD = [H('system', 'manager', ''), H('global', '', 'https://github.com'), H('global', PACT)];

// #602 C4 (added): status is the owner's only view of what git would do with this setup.
test('status on a good setup: pass, the pact helper alone, the bot address, nothing off', async t => {
  const { code, lines, w } = await run(t, { helpers: GOOD });
  assert.equal(code, 0, printed(w).err);
  assert.deepEqual(lines, [
    'provider: claude',
    `bot: ${BOT}`,
    'pin check: pass',
    'key: present',
    'store: credential-manager',
    'gitconfig node path exists: no',
    'helpers: 1',
    'helper 1: scope global, pact',
    'pact helper resolved: yes',
    'user.email: bot address',
    'remote protocol: https',
    'askpass: not set',
    'url rewrite applies: no',
    'http.sslVerify off: no',
    'remote url carries credentials: no',
    'http extraHeader applies: no',
    // PACT-186: the gh environment's five lines.
    'gh environment: not installed',
    'gh token in environment: none',
    'gh config folder: absent; GH_CONFIG_DIR is unset',
    'gh shim first: no (not on PATH)',
    'PATH since install: not recorded',
  ]);
});

// #602 C4 (added): status names helpers by class, never by text.
test('status reports the helper classes by scope: reset drops the earlier ones, the rest are named by class only', async t => {
  const { lines } = await run(t, { helpers: [H('system', 'manager', ''), H('global', 'store', ''), H('local', `!${CANARY} helper`, 'https://github.com/' + OWNER), H('worktree', 'osxkeychain', ''), H('command', '!gh auth git-credential', 'https://github.com')] });
  assert.deepEqual(lines.filter(l => l.startsWith('helper')), ['helpers: 5', 'helper 1: scope system, gcm', 'helper 2: scope global, other:store', 'helper 3: scope local, shell', 'helper 4: scope worktree, other:osxkeychain', 'helper 5: scope command, github-cli']);
  assert.ok(lines.includes('pact helper resolved: no'));
});

// #602 C4 (added): a helper after the pact's can take over a request, so status must flag it.
test('status flags any helper after the pact helper, and a reset after it drops it', async t => {
  const after = await run(t, { helpers: [H('global', ''), H('global', PACT), H('local', 'manager', 'https://github.com')] });
  assert.ok(after.lines.includes('helper 2: scope local, gcm, FLAGGED: after the pact helper'));
  assert.ok(!after.lines.find(l => l.startsWith('helper 1')).includes('FLAGGED'));
  const reset = await run(t, { helpers: [H('global', ''), H('global', PACT), H('local', '', 'https://github.com')] });
  assert.ok(reset.lines.includes('helpers: 0'), 'a later reset drops the pact helper too');
  assert.ok(reset.lines.includes('pact helper resolved: no'));
});

// #602 C4 (added): status must count only the helpers that apply to the repo.
test('status counts a helper only where its url applies to the repo', async t => {
  const { lines } = await run(t, { helpers: [H('global', 'manager', 'https://gitlab.com'), H('global', 'manager', 'http://github.com'), H('global', 'manager', `https://github.com/${OWNER}/sandbox`), H('global', 'manager', 'https://github.com/other-owner'), H('global', 'manager', 'https://*.com'), H('global', 'manager', 'ssh://github.com')] });
  assert.deepEqual(lines.filter(l => l.startsWith('helper ')).map(l => l.replace(/^helper \d+: /, '')), ['scope global, gcm', 'scope global, gcm']);
});

// #602 C3 (r4 D-N2): a repo-config helper's canary never shows in status.
test('status never shows a helper\'s text, arguments or path: a ! helper with a password= canary shows as shell, a program only by its base name', async t => {
  const w = world(t);
  gitWith(w, { helpers: [H('local', `!f() { echo username=u; echo password=${CANARY}; }; f`, 'https://github.com'), H('local', `C:/Users/someone/bin/git-credential-evil.exe --password=${CANARY}`, 'https://github.com')] });
  await main(['status', '--provider', 'claude'], w.io);
  const all = leakSurface(w);
  assert.ok(!all.includes(CANARY), 'the canary shows nowhere');
  assert.ok(!all.includes('someone'), 'no path shows');
  assert.ok(!/C:[\\/]Users/.test(printed(w).out), 'no path in the output');
  const lines = printed(w).out.split('\n');
  assert.ok(lines.includes('helper 1: scope local, shell'));
  assert.ok(lines.includes('helper 2: scope local, other:git-credential-evil'));
});

// #602 C4 (added): the bot's address is what the owner checks a commit against.
test('status reports the email as the bot\'s address, something else or unset, never the value', async t => {
  assert.ok((await run(t, { helpers: GOOD, email: BOT_EMAIL })).lines.includes('user.email: bot address'));
  const other = await run(t, { helpers: GOOD, email: 'someone@example.com' });
  assert.ok(other.lines.includes('user.email: something else'));
  assert.ok(!printed(other.w).out.includes('someone@example.com'));
  assert.ok((await run(t, { helpers: GOOD, email: '' })).lines.includes('user.email: unset'));
});

// #602 C4 (added): status is the owner's only view of the ways a session can still write as the owner.
{
  const rows = [
    { id: 'ssh-remote', cfg: { remote: `git@github.com:${OWNER}/sandbox.git` }, line: 'remote protocol: ssh' },
    { id: 'ssh-url-remote', cfg: { remote: `ssh://git@github.com/${OWNER}/sandbox.git` }, line: 'remote protocol: ssh' },
    { id: 'no-remote', cfg: { remote: '' }, line: 'remote protocol: none' },
    { id: 'askpass-in-config', cfg: { askpass: 'C:/x/askpass.exe' }, line: 'askpass: set' },
    { id: 'askpass-in-env', cfg: {}, world: { env: { GIT_ASKPASS: 'x' } }, line: 'askpass: set' },
    { id: 'ssh-askpass-in-env', cfg: {}, world: { env: { SSH_ASKPASS: 'x' } }, line: 'askpass: set' },
    { id: 'insteadOf-rewrites-the-remote', cfg: { rewrites: ['url.git@github.com:.insteadof https://github.com/'] }, line: 'url rewrite applies: yes' },
    { id: 'insteadOf-for-another-host', cfg: { rewrites: ['url.git@gitlab.com:.insteadof https://gitlab.com/'] }, line: 'url rewrite applies: no' },
    { id: 'sslVerify-false', cfg: { ssl: 'false' }, line: 'http.sslVerify off: yes' },
    { id: 'sslVerify-true', cfg: { ssl: 'true' }, line: 'http.sslVerify off: no' },
    { id: 'ssl-no-verify-in-env', cfg: {}, world: { env: { GIT_SSL_NO_VERIFY: '1' } }, line: 'http.sslVerify off: yes' },
    { id: 'ssl-no-verify-empty-in-env', cfg: {}, world: { env: { GIT_SSL_NO_VERIFY: '' } }, line: 'http.sslVerify off: yes' },
    { id: 'credentials-in-the-url', cfg: { remote: `https://x-access-token:${CANARY}@github.com/${OWNER}/sandbox.git` }, line: 'remote url carries credentials: yes' },
    { id: 'user-in-the-url', cfg: { remote: `https://someone@github.com/${OWNER}/sandbox.git` }, line: 'remote url carries credentials: yes' },
    { id: 'extra-header', cfg: { header: `AUTHORIZATION: basic ${CANARY}` }, line: 'http extraHeader applies: yes' },
  ];
  for (const r of rows) {
    // #602 C4 (added): status reports each way a session can still write as the owner, never the value.
    test(`status reports: ${r.id}, and never the value`, async t => {
      const { lines, w } = await run(t, { helpers: GOOD, ...r.cfg }, { world: r.world });
      assert.ok(lines.includes(r.line), `${r.line} in ${lines.join(' | ')}`);
      assert.ok(!leakSurface(w).includes(CANARY), 'no value shown');
      assert.ok(!leakSurface(w).includes('someone'), 'no login in a url shown');
    });
  }
}

// #602 C4 (added): status must say so, and exit 1, when GitHub's record differs from the pin.
test('status says the pin check failed, and exits 1, when GitHub\'s record differs', async t => {
  const r = await run(t, { helpers: GOOD }, { setup: w => { w.state.app.events = ['push']; } });
  assert.ok(r.lines.includes('pin check: fail'));
  assert.equal(r.code, 1);
});

// #602 C4 (added): status must say what is missing.
test('status on an unpinned provider names none and exits 1, and one with no key says absent', async t => {
  const r = await run(t, { helpers: GOOD }, { world: { pin: false, key: false } });
  assert.ok(r.lines.includes('bot: not pinned'));
  assert.ok(r.lines.includes('pin check: fail'));
  assert.ok(r.lines.includes('key: absent'));
  assert.equal(r.code, 1);
});

// #602 C4 (added): a moved Node breaks the helper line, and status says whether the path still exists.
test('status reads the gitconfig\'s node path and says only whether it still exists', async t => {
  const exists = [];
  const w = world(t);
  gitWith(w, { helpers: GOOD });
  writeFileSync(join(w.home, '.pact', 'gh-app-claude.gitconfig'), `[credential "https://github.com"]\n  helper =\n  helper = "!\\"${NODE.replaceAll('\\', '/')}\\" \\"x/gh-app.mjs\\" git-credential --provider claude"\n`);
  w.io.fs = { ...w.io.fs, existsSync: p => { exists.push(p); return p === NODE.replaceAll('\\', '/'); } };
  await main(['status', '--provider', 'claude'], w.io);
  assert.ok(printed(w).out.includes('gitconfig node path exists: yes'));
  assert.ok(!printed(w).out.includes('nodejs'), 'the path is not printed');
  w.io.fs = { ...w.io.fs, existsSync: () => false };
  w.spy.out.length = 0;
  await main(['status', '--provider', 'claude'], w.io);
  assert.ok(printed(w).out.includes('gitconfig node path exists: no'));
});

// #602 C4 (added): status runs git on the folder asked for, from an empty one.
test('status passes -C to git when --repo is given, and runs git from a fresh empty folder', async t => {
  const w = world(t);
  gitWith(w, { helpers: GOOD });
  await main(['status', '--provider', 'claude', '--repo', join(w.home, 'repo')], w.io);
  const gits = w.spy.spawns.filter(s => s.file === 'git');
  assert.ok(gits.length >= 5);
  for (const g of gits) assert.deepEqual(g.args.slice(0, 2), ['-C', join(w.home, 'repo')]);
  for (const c of w.spy.cwdChecks) assert.deepEqual(c.entries, []);
});

// #602 C4 (added): URL-specific settings match the address git really uses.
test('status matches URL-specific settings against the real push address, .git suffix kept and user info left out', async t => {
  const w = world(t);
  gitWith(w, { helpers: GOOD, remote: `https://x-access-token:${CANARY}@github.com/${OWNER}/sandbox.git` });
  await main(['status', '--provider', 'claude'], w.io);
  const urlmatch = w.spy.spawns.filter(s => s.file === 'git' && s.args.includes('--get-urlmatch')).map(s => s.args.at(-1));
  assert.equal(urlmatch.length, 2);
  for (const target of urlmatch) assert.equal(target, `https://github.com/${OWNER}/sandbox.git`);
  assert.ok(!leakSurface(w).includes(CANARY), 'no credential in argv or output');
});

// #602 C4 (added): --repo names the folder the caller meant.
test('status resolves a relative --repo against the caller\'s folder before git runs from its empty one', async t => {
  const w = world(t);
  gitWith(w, { helpers: GOOD });
  await main(['status', '--provider', 'claude', '--repo', 'some/repo'], w.io);
  const first = w.spy.spawns.find(s => s.file === 'git');
  assert.deepEqual(first.args.slice(0, 2), ['-C', resolve('some/repo')]);
});

// #602 C4 (added): look-alike text must not read as the pact's helper.
test('status reads a helper as the pact\'s only when its text is the exact line the gitconfig writes', async t => {
  const look = { scope: 'global', key: 'credential.https://github.com.helper', value: '!echo gh-app.mjs git-credential --provider claude' };
  const r = await run(t, { helpers: [H('global', ''), look] });
  assert.ok(r.lines.includes('helper 1: scope global, shell'));
  assert.ok(r.lines.includes('pact helper resolved: no'));
});

// #602 C4 (added): git ignores a default port and user info when it matches a helper's url.
test('status counts a helper keyed by the default port and by user info as applying to github.com', async t => {
  const r = await run(t, { helpers: [H('global', 'manager', 'https://user@github.com:443')] });
  assert.ok(r.lines.includes('helpers: 1'));
});

// ---------------------------------------------------------------- PACT-186 C15: the gh environment's five lines

const TOKEN = `ghp_${'Wk4'.repeat(12)}`;
const ghLines = lines => lines.slice(lines.findIndex(l => l.startsWith('gh environment:')));
const noPartOf = (text, secret) => ![...Array(secret.length - 5).keys()].some(i => text.includes(secret.slice(i, i + 6)));

// PACT-186 C15: a token in the session's environment is named by key.
test('PACT-186 C15: status names each non-empty gh token key, GITHUB_ENTERPRISE_TOKEN included, never its value, and keeps its exit code', async t => {
  const r = await run(t, { helpers: GOOD }, { world: { env: { GITHUB_TOKEN: TOKEN, GITHUB_ENTERPRISE_TOKEN: TOKEN, GH_TOKEN: '' } } });
  assert.equal(r.code, 0);
  assert.ok(r.lines.includes('gh token in environment: GITHUB_TOKEN, GITHUB_ENTERPRISE_TOKEN'), r.lines.join(' | '));
  assert.ok(noPartOf(leakSurface(r.w), TOKEN));
  // With no token key set, the default five lines are the good-setup status test's.
});

// PACT-186 C15: a config folder that isn't the placeholder is said so, with a count, and nothing of what it holds.
test('PACT-186 C15: a token-shaped hosts.yml and a file named like a token read as not the placeholder, and neither shows', async t => {
  const r = await run(t, { helpers: GOOD }, {
    setup: w => {
      mkdirSync(join(w.home, '.pact', 'gh-config'));
      writeFileSync(join(w.home, '.pact', 'gh-config', 'hosts.yml'), `github.com:\n    oauth_token: ${TOKEN}\n`);
      writeFileSync(join(w.home, '.pact', 'gh-config', `${TOKEN}.yml`), '');
      w.io.env.GH_CONFIG_DIR = join(w.home, '.pact', 'gh-config');
    },
  });
  assert.ok(r.lines.includes("gh config folder: not the placeholder (hosts.yml differs; 1 other file); GH_CONFIG_DIR names the pact's folder"), r.lines.join(' | '));
  assert.ok(noPartOf(leakSurface(r.w), TOKEN));
  const placeholder = await run(t, { helpers: GOOD }, {
    setup: w => {
      mkdirSync(join(w.home, '.pact', 'gh-config'));
      writeFileSync(join(w.home, '.pact', 'gh-config', 'hosts.yml'), GH_PLACEHOLDER_HOSTS);
      w.io.env.GH_CONFIG_DIR = join(w.home, 'elsewhere');
    },
  });
  assert.ok(placeholder.lines.includes('gh config folder: placeholder; GH_CONFIG_DIR names another folder'), placeholder.lines.join(' | '));
});

// PACT-186 C15: a gh ahead of the shim on PATH is named by its folder.
test('PACT-186 C15: a folder holding gh.exe ahead of the shim folder is named, the shim first says yes, and the PATH line compares the recorded literal', async t => {
  let ahead = '';
  const r = await run(t, { helpers: GOOD }, {
    setup: w => {
      const shim = join(w.home, '.pact', 'gh-shim');
      mkdirSync(shim);
      writeFileSync(join(shim, SHIM_MARKER), '');
      ahead = join(w.home, 'ahead');
      mkdirSync(ahead);
      writeFileSync(join(ahead, 'gh.exe'), '');
      w.io.env.PATH = [ahead, shim, w.io.env.PATH].join(';');
    },
  });
  assert.ok(r.lines.includes(`gh shim first: no: ${ahead}`), r.lines.join(' | '));
  const first = await run(t, { helpers: GOOD }, {
    setup: w => {
      const shim = join(w.home, '.pact', 'gh-shim');
      mkdirSync(shim);
      writeFileSync(join(shim, SHIM_MARKER), '');
      // The shim folder alone: the world's own folders are POSIX paths, which a win32 PATH reads as relative.
      w.io.env.PATH = shim;
      w.io.cwd = w.home;
      writeFileSync(join(w.home, '.pact', 'install.json'), JSON.stringify({ entries: [{ harness: 'claude', key: 'env.PATH', value: w.io.env.PATH }] }));
    },
  });
  assert.ok(first.lines.includes('gh shim first: yes'), first.lines.join(' | '));
  assert.ok(first.lines.includes('PATH since install: same'), first.lines.join(' | '));
  const changed = await run(t, { helpers: GOOD }, { setup: w => writeFileSync(join(w.home, '.pact', 'install.json'), JSON.stringify({ entries: [{ harness: 'claude', key: 'env.PATH', value: 'x' }] })) });
  assert.ok(changed.lines.includes('PATH since install: changed'));
  const inSession = await run(t, { helpers: GOOD }, { world: { env: { CLAUDECODE: '1' } }, setup: w => writeFileSync(join(w.home, '.pact', 'install.json'), JSON.stringify({ entries: [{ harness: 'claude', key: 'env.PATH', value: 'x' }] })) });
  assert.ok(inSession.lines.includes('PATH since install: not checked in a session'));
});

// PACT-254 C7: status says installed from the table's ghEnv or from what the install record says it wrote for that
// provider, on every platform; nothing says "not measured" any more.
test('PACT-254 C7: status says installed for a provider the install record wrote, on any platform, and not installed for another', async t => {
  const recorded = entries => w => writeFileSync(join(w.home, '.pact', 'install.json'), JSON.stringify({ entries }));
  const codexPath = { harness: 'codex', path: '.codex/config.toml', key: 'shell_environment_policy.set.PATH', value: 'x' };
  for (const platform of ['darwin', 'linux', 'win32']) {
    const line = async (provider, entries) => (await run(t, { helpers: GOOD }, { provider, world: { platform }, setup: recorded(entries) })).lines.find(l => l.startsWith('gh environment:'));
    assert.equal(await line('codex', [codexPath]), 'gh environment: installed', platform);
    assert.equal(await line('claude', [codexPath]), 'gh environment: not installed', platform);
    assert.equal(await line('claude', [{ harness: 'claude', path: '.claude/settings.json', key: 'env.PATH', value: 'x' }]), 'gh environment: installed', platform);
    // The bad case: another provider's entry, or one with no harness, installs nothing for this one.
    assert.equal(await line('codex', [{ ...codexPath, harness: 'claude' }, { key: 'env.PATH', value: 'x' }]), 'gh environment: not installed', platform);
  }
  const on = await run(t, { helpers: GOOD }, {
    setup: w => {
      mkdirSync(join(w.home, '.pact', 'guard'));
      writeFileSync(join(w.home, '.pact', 'guard', 'rules.json'), JSON.stringify({ rules: [], identity: { enabled: true, posterOn: true, ghEnv: true } }));
    },
  });
  assert.ok(on.lines.includes('gh environment: installed'));
  assert.equal(on.code, 0);
});

// PACT-259 C3 (PACT-254 S4.1): the record names each provider whose cell holds; the old true reads as Claude Code alone.
test('PACT-259 C3: status reads ghEnv per provider, the old true as claude alone, and any other shape as not installed', async t => {
  const line = async (provider, ghEnv) => {
    const r = await run(t, { helpers: GOOD }, {
      provider,
      setup: w => {
        mkdirSync(join(w.home, '.pact', 'guard'));
        writeFileSync(join(w.home, '.pact', 'guard', 'rules.json'), JSON.stringify({ rules: [], identity: { enabled: true, posterOn: true, ghEnv } }));
      },
    });
    return r.lines.find(l => l.startsWith('gh environment:'));
  };
  assert.equal(await line('claude', true), 'gh environment: installed');
  assert.equal(await line('codex', true), 'gh environment: not installed');
  assert.equal(await line('codex', { codex: true }), 'gh environment: installed');
  assert.equal(await line('claude', { codex: true }), 'gh environment: not installed');
  assert.equal(await line('antigravity', { claude: true, antigravity: true }), 'gh environment: installed');
  for (const bad of [{ claude: 'yes' }, { claude: true, other: true }, [], false, {}]) assert.equal(await line('claude', bad), 'gh environment: not installed', JSON.stringify(bad));
});

// PACT-281 C7: status reads ghEnvRewrite.antigravity and reports installed (hook rewrite) without falsely flagging ambient PATH.
test('PACT-281 C7: status reports gh environment: installed (hook rewrite) when ghEnvRewrite.antigravity is set', async t => {
  const r = await run(t, { helpers: GOOD }, {
    provider: 'antigravity',
    setup: w => {
      mkdirSync(join(w.home, '.pact', 'guard'));
      writeFileSync(join(w.home, '.pact', 'guard', 'rules.json'), JSON.stringify({ rules: [], identity: { enabled: true, posterOn: true, ghEnvRewrite: { antigravity: true } } }));
    },
  });
  assert.ok(r.lines.includes('gh environment: installed (hook rewrite)'), r.lines.join(' | '));
  assert.ok(r.lines.includes('gh shim first: injected per run_command by hook (not in ambient PATH)'), r.lines.join(' | '));
  assert.ok(r.lines.includes('PATH since install: injected per run_command'), r.lines.join(' | '));
  const other = await run(t, { helpers: GOOD }, {
    provider: 'codex',
    setup: w => {
      mkdirSync(join(w.home, '.pact', 'guard'));
      writeFileSync(join(w.home, '.pact', 'guard', 'rules.json'), JSON.stringify({ rules: [], identity: { enabled: true, posterOn: true, ghEnvRewrite: { antigravity: true } } }));
    },
  });
  assert.ok(other.lines.includes('gh environment: not installed'), other.lines.join(' | '));
  for (const bad of [{ antigravity: 'yes' }, { antigravity: true, other: true }, true, {}]) {
    const b = await run(t, { helpers: GOOD }, {
      provider: 'antigravity',
      setup: w => {
        mkdirSync(join(w.home, '.pact', 'guard'));
        writeFileSync(join(w.home, '.pact', 'guard', 'rules.json'), JSON.stringify({ rules: [], identity: { enabled: true, posterOn: true, ghEnvRewrite: bad } }));
      },
    });
    assert.ok(b.lines.includes('gh environment: not installed'), JSON.stringify(bad));
  }
});
