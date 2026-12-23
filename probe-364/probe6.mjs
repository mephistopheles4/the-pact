// Runs the real Claude Code's `-p /usage` in a scratch home against a local fake API: no login, no model call.
import { createServer as http } from 'node:http';
import { createServer } from 'node:https';
import { connect } from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const bin = process.argv[2];
const at = new Date(Date.now() + 86400e3).toISOString();
const row = (kind, group, percent, scope = null) => ({ kind, group, percent, resets_at: at, scope, severity: 'normal', is_active: kind === 'weekly_all' });
let seen = [];
// The stand-in for the service: a proxy that sends every connection to one local server, whose throwaway certificate only the child trusts.
const certs = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), 'pact-cert-'));
const key = join(certs, 'k.pem'), crt = join(certs, 'c.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-keyout', key, '-out', crt, '-subj', '/CN=pact-probe', '-addext', 'subjectAltName=DNS:api.anthropic.com,DNS:*.anthropic.com,DNS:*.claude.com,DNS:claude.ai,DNS:*.claude.ai'], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
const server = createServer({ key: readFileSync(key), cert: readFileSync(crt) }, (req, res) => {
  req.resume().on('end', () => {
    seen.push(`${req.method} ${req.url.split('?')[0]}`);
    const usage = req.url.includes('/oauth/usage');
    res.writeHead(usage ? 200 : 404, { 'content-type': 'application/json' });
    res.end(usage ? JSON.stringify({ five_hour: { utilization: 42, resets_at: at }, seven_day: { utilization: 96, resets_at: at }, limits: [row('session', 'session', 42), row('weekly_all', 'weekly', 96), row('weekly_scoped', 'weekly', 7, { model: { display_name: 'X' }, surface: null })] }) : '{}');
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const proxy = http((q, s) => { s.writeHead(502); s.end(); }).on('connect', (q, sock) => { const up = connect(server.address().port, '127.0.0.1', () => { sock.write('HTTP/1.1 200 OK\r\n\r\n'); up.pipe(sock); sock.pipe(up); }); up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy()); });
await new Promise(r => proxy.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${proxy.address().port}`;
let bad = 0;
for (const mode of ['env token', 'credentials file', 'no login']) {
  seen = [];
  const home = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), 'pact usage-'));
  const cfg = join(home, '.claude'); mkdirSync(cfg); mkdirSync(join(home, 'w'));
  const log = join(home, 'hooks.log');
  writeFileSync(join(home, 'log.mjs'), `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(log)}, process.argv[2] + ' ');`);
  const hook = n => [{ hooks: [{ type: 'command', command: `node "${join(home, 'log.mjs').replaceAll('\\', '/')}" ${n}` }] }];
  writeFileSync(join(cfg, 'settings.json'), JSON.stringify({ hooks: Object.fromEntries(['SessionStart', 'UserPromptSubmit', 'Stop', 'SessionEnd'].map(n => [n, hook(n)])) }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|NODE_OPTIONS|(HTTPS?|ALL|NO)_PROXY)/i.test(k)));
  Object.assign(env, { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: cfg, HTTPS_PROXY: url, HTTP_PROXY: url, NO_PROXY: '', NODE_EXTRA_CA_CERTS: crt, DISABLE_AUTOUPDATER: '1' });
  if (mode === 'env token') env.CLAUDE_CODE_OAUTH_TOKEN = 'not-a-login';
  if (mode === 'credentials file') writeFileSync(join(cfg, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'not-a-login', refreshToken: 'not-a-login', expiresAt: Date.now() + 864e5, scopes: ['user:inference', 'user:profile'], subscriptionType: 'max' } }));
  const t = Date.now();
  const c = spawn(bin, ['-p', '/usage', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--safe-mode', '--strict-mcp-config', '--tools', '', '--no-chrome', '--debug-file', join(home, 'dbg.txt')], { env, cwd: join(home, 'w'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '', err = ''; c.stdout.on('data', d => out += d); c.stderr.on('data', d => err += d);
  const k = setTimeout(() => c.kill(), 60000); const code = await new Promise(r => c.on('close', r)); clearTimeout(k);
  const ds = out.split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l));
  const limits = ds.find(d => d.usage_report)?.usage_report.rate_limits?.limits;
  const res = ds.find(d => d.type === 'result');
  const files = readdirSync(cfg, { recursive: true }).map(String);
  console.log(`\n${process.platform} ${mode}: exit ${code} in ${Date.now() - t} ms, turns ${res?.num_turns}, cost ${res?.total_cost_usd}\n  limits ${JSON.stringify(limits?.map(l => [l.kind, l.percent]))}\n  requests ${[...new Set(seen)].join(', ')}\n  hooks ${existsSync(log) ? readFileSync(log, 'utf8') : 'none'}; transcripts ${files.filter(f => f.endsWith('.jsonl')).length}; left ${files.filter(f => !/settings.json|credentials/.test(f)).join(', ')}`);
  if (err) console.log('  stderr', err.slice(0, 300));
  if (!limits && existsSync(join(home, 'dbg.txt'))) console.log(readFileSync(join(home, 'dbg.txt'), 'utf8').split('\n').filter(l => /usage|oauth|profile/i.test(l)).slice(0, 8).map(l => '  ' + l.slice(0, 220)).join('\n'));
  if (seen.some(s => s.includes('/v1/messages')) || existsSync(log)) bad++;
  if (mode === 'credentials file' && limits?.find(l => l.kind === 'weekly_all')?.percent !== 96) bad++;
}
server.close(); proxy.close(); server.closeAllConnections(); console.log(bad ? '\nFAIL' : '\nPASS'); process.exitCode = bad ? 1 : 0;
