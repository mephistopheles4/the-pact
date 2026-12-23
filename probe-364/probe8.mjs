// Runs the real Claude Code in a scratch home against a local stand-in for the service, with the pact's usage hook: does the background check outlive the hook and the session, and does the next session hear the line? No login.
import { createServer as http } from 'node:http';
import { createServer } from 'node:https';
import { connect } from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { tmpdir } from 'node:os';
const bin = process.argv[2];
const at = new Date(Date.now() + 86400e3).toISOString();
const row = (kind, group, percent, scope = null) => ({ kind, group, percent, resets_at: at, scope, severity: 'normal', is_active: kind === 'weekly_all' });
let seen = [];
// The stand-in for the service: a proxy that sends every connection to one local server, whose throwaway certificate only the child trusts.
const certs = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), 'pact-cert-'));
const key = join(certs, 'k.pem'), crt = join(certs, 'c.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-keyout', key, '-out', crt, '-subj', '/CN=pact-probe', '-addext', 'subjectAltName=DNS:api.anthropic.com,DNS:*.anthropic.com,DNS:*.claude.com,DNS:claude.ai,DNS:*.claude.ai'], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
let n = 0;
const server = createServer({ key: readFileSync(key), cert: readFileSync(crt) }, (req, res) => {
  let b = ''; req.on('data', d => b += d).on('end', () => {
    const path = req.url.split('?')[0]; seen.push(`${req.method} ${path}`);
    if (path === '/api/oauth/usage') { res.writeHead(200, { 'content-type': 'application/json' }); return void setTimeout(() => res.end(JSON.stringify({ five_hour: { utilization: 42, resets_at: at }, seven_day: { utilization: 96, resets_at: at }, limits: [row('session', 'session', 42), row('weekly_all', 'weekly', 96)] })), 4000); }
    if (path !== '/v1/messages') { res.writeHead(404, { 'content-type': 'application/json' }); return void res.end('{}'); }
    const body = JSON.parse(b), text = JSON.stringify(body.messages);
    if (text.includes('past the pact')) heard = true;
    const tool = (body.tools ?? []).some(t => t.name === 'Bash') && !text.includes('"tool_result"');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const ev = (t, d) => res.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`);
    ev('message_start', { message: { id: `msg_${++n}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
    ev('content_block_start', { index: 0, content_block: tool ? { type: 'tool_use', id: `toolu_${n}`, name: 'Bash', input: {} } : { type: 'text', text: '' } });
    ev('content_block_delta', { index: 0, delta: tool ? { type: 'input_json_delta', partial_json: JSON.stringify({ command: 'echo step; sleep 5', description: 'Echo' }) } : { type: 'text_delta', text: 'hello' } });
    ev('content_block_stop', { index: 0 });
    ev('message_delta', { delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } });
    ev('message_stop', {}); res.end();
  });
});
let heard = false;
await new Promise(r => server.listen(0, '127.0.0.1', r));
const proxy = http((q, s) => { s.writeHead(502); s.end(); }).on('connect', (q, sock) => { const up = connect(server.address().port, '127.0.0.1', () => { sock.write('HTTP/1.1 200 OK\r\n\r\n'); up.pipe(sock); sock.pipe(up); }); up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy()); });
await new Promise(r => proxy.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${proxy.address().port}`;
const home = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), 'pact usage-'));
const cfg = join(home, '.claude'), hooks = join(home, '.pact', 'hooks'); mkdirSync(cfg); mkdirSync(join(home, 'w')); cpSync(process.argv[3], hooks, { recursive: true });
const hook = [{ hooks: [{ type: 'command', command: process.execPath, args: [join(hooks, 'run.mjs'), '--weekly', '75', '--session', 'off'] }] }];
writeFileSync(join(cfg, 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash'] }, hooks: { UserPromptSubmit: hook, PostToolUse: hook } }));
writeFileSync(join(cfg, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'not-a-login', refreshToken: 'not-a-login', expiresAt: Date.now() + 864e5, scopes: ['user:inference', 'user:profile'], subscriptionType: 'max' } }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|NODE_OPTIONS|(HTTPS?|ALL|NO)_PROXY)/i.test(k)));
// Only the running session's own program: none on the PATH.
Object.assign(env, { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: cfg, HTTPS_PROXY: url, HTTP_PROXY: url, NO_PROXY: '', NODE_EXTRA_CA_CERTS: crt, DISABLE_AUTOUPDATER: '1' });
const pathKey = Object.keys(env).find(k => /^path$/i.test(k));
env[pathKey] = env[pathKey].split(delimiter).filter(d => !existsSync(join(d, 'claude')) && !existsSync(join(d, 'claude.exe'))).join(delimiter);
const file = join(home, '.pact', 'usage', 'claude.json');
const session = async () => {
  const c = spawn(bin, ['-p', 'hi', '--model', 'claude-haiku-4-5'], { env, cwd: join(home, 'w'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = ''; c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d);
  const t = Date.now(), k = setTimeout(() => c.kill(), 60000); const code = await new Promise(r => c.on('close', r)); clearTimeout(k);
  return `exit ${code} in ${Date.now() - t} ms, ${out.trim().slice(0, 300)}`;
};
console.log('first session:', await session()); const early = existsSync(file);
for (let i = 0; i < 300 && !existsSync(file); i++) await new Promise(r => setTimeout(r, 100));
const got = existsSync(file) ? readFileSync(file, 'utf8').trim() : null, before = heard;
console.log(`figures ${early ? 'before' : 'after'} the session ended: ${got}`);
console.log('second session:', await session());
const checks = seen.filter(s => s.endsWith('/oauth/usage')).length;
const ok = got !== null && JSON.parse(got).weekly.used_pct === 96 && heard && checks === 1;
console.log(`${process.platform}: checks ${checks}; the line was heard ${before ? 'in the first session' : heard ? 'by the second session' : 'never'}`);
server.close(); proxy.close(); server.closeAllConnections(); console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1);
