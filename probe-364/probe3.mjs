// Runs the real Claude Code in a scratch home against a local fake API, and says whether a mod in ~/.claude/skills loaded and wrote the figures.
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync, mkdtempSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const bin = process.argv[2] ?? 'claude';
const repo = process.argv[3];
const only = undefined;
let heard = [];
const reset = Math.floor(Date.now() / 1000) + 86400;
let hits = 0;
const server = createServer((req, res) => {
  let b = ''; req.on('data', d => b += d).on('end', () => {
    if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens')) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{}'); return; }
    hits++;
    const body = JSON.parse(b); const model = body.model;
    const text = JSON.stringify(body.messages);
    const hasTools = (body.tools ?? []).some(t => t.name === 'Bash');
    const results = (text.match(/"tool_result"/g) ?? []).length;
    if (text.includes('past the pact')) heard.push(results);
    const tool = hasTools && results < 2;
    res.writeHead(200, { 'content-type': 'text/event-stream',
      'anthropic-ratelimit-unified-status': 'allowed', 'anthropic-ratelimit-unified-representative-claim': 'seven_day', 'anthropic-ratelimit-unified-reset': String(reset),
      'anthropic-ratelimit-unified-5h-status': 'allowed', 'anthropic-ratelimit-unified-5h-utilization': '0.42', 'anthropic-ratelimit-unified-5h-reset': String(reset),
      'anthropic-ratelimit-unified-7d-status': 'allowed', 'anthropic-ratelimit-unified-7d-utilization': '0.96', 'anthropic-ratelimit-unified-7d-reset': String(reset) });
    const ev = (t, d) => res.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`);
    ev('message_start', { message: { id: `msg_${hits}`, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
    if (tool) {
      ev('content_block_start', { index: 0, content_block: { type: 'tool_use', id: `toolu_${hits}`, name: 'Bash', input: {} } });
      ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ command: `echo step${results}`, description: 'Echo' }) } });
    } else {
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'hello' } });
    }
    ev('content_block_stop', { index: 0 });
    ev('message_delta', { delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } });
    ev('message_stop', {}); res.end();
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}`;
const MODES = { print: ['-p', 'hi'], linked: ['-p', 'hi'], desktop: ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'] };
let bad = 0;
for (const [mode, args] of Object.entries(MODES)) {
  if (only && only !== mode) continue;
  const home = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), 'pact mod-'));
  if (mode === 'linked') { mkdirSync(join(home, 'dotfiles', 'claude'), { recursive: true }); symlinkSync(join(home, 'dotfiles', 'claude'), join(home, '.claude'), 'junction'); }
  else mkdirSync(join(home, '.claude'));
  const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: join(home, 'a'), LOCALAPPDATA: join(home, 'l'), ANTHROPIC_BASE_URL: url, CLAUDE_CODE_OAUTH_TOKEN: 'not-a-login', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_(?!OAUTH|DISABLE_NON)|CLAUDE_CONFIG|ANTHROPIC_(?!BASE)|NODE_OPTIONS|CLAUDE_(?!CODE))/.test(k)) delete env[k];
  mkdirSync(join(home, 'w'));
  heard = [];
  writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash(echo:*)'] } }));
  // The pact's own installer, into the scratch home: the dry run, then what it says to run.
  const install = (...more) => { const r = spawnSync(process.execPath, [join(repo, 'gate', 'install.mjs'), '--home', home, ...more], { cwd: repo, encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } }); if (r.status !== 0) { console.log(r.stdout, r.stderr); throw new Error('install failed'); } return r.stdout; };
  const said = install('--fetch').match(/--apply --commit [0-9a-f]{40}(?: --rendered-hash [0-9a-f]{64})?/)[0];
  install(...said.split(' '));
  console.log(`installed: ${readdirSync(join(home, '.claude', 'skills', 'pact-usage'), { recursive: true }).join(', ')}`);
  const debug = join(home, 'debug.txt');
  const c = spawn(bin, [...args, '--model', 'claude-haiku-4-5', '--debug-file', debug], { env, cwd: join(home, 'w'), stdio: ['pipe', 'pipe', 'pipe'] });
  let out = ''; c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d);
  if (mode === 'desktop') c.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: 'hi' } }) + '\n');
  const file = join(home, '.pact', 'usage', 'claude.json');
  const done = new Promise(r => c.on('close', r));
  // The desktop app keeps stdin open, so the figures must be there while the session still runs.
  if (mode === 'desktop') { for (let i = 0; i < 240 && !out.includes('"type":"result"') && c.exitCode === null; i++) await new Promise(r => setTimeout(r, 250)); }
  c.stdin.end();
  const t = setTimeout(() => c.kill(), 60000); const code = await done; clearTimeout(t);
  const got = existsSync(file) ? readFileSync(file, 'utf8') : null;
  const ok = got !== null && JSON.parse(got).weekly?.used_pct === 96 && JSON.parse(got).weekly.resets_at === reset && JSON.parse(got).five_hour?.used_pct === 42 && heard[0] === 1;
  if (!ok) bad++;
  console.log(`${process.platform} ${mode}: ${ok ? 'PASS' : 'FAIL'} exit ${code} wrote ${got?.trim()}; the model heard the pause line from tool result ${heard[0] ?? 'never'} on`);
  if (!ok) { console.log(out.slice(0, 1500)); if (existsSync(debug)) console.log(readFileSync(debug, 'utf8').split('\n').filter(l => /pact-usage|plugin|mod\b|hooks module|rate/i.test(l)).slice(0, 25).join('\n')); }
}
server.close();
process.exitCode = bad ? 1 : 0;
