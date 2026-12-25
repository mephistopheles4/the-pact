// The GitHub commands the pact teaches (PACT-378), where code can't import them: the Markdown that spells them, and
// the patterns by which an install knows the grants it wrote. guard.test.mts runs the commands themselves.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { GH_FORM, gitForm, posterCommand } from '../../pact/guard/github-commands.mts';
import { antigravityIdentityGrants, antigravityPosterGrant, isIdentityGrant, isPosterGrant } from '../install-antigravity.mts';
import { REPO } from './text.mts';

/** A grant in the form older installs wrote to config.json. */
const oldForm = g => {
  assert.match(g, /^command\(regex:/);
  return g.replace(/^command\((.*)\)$/s, 'command(unsandboxed($1))');
};

/** The least number of correct copies of each command each document holds. A document that gains or loses one changes its row. */
const COPIES = {
  'AGENTS.md': { gh: 1 },
  'docs/agent-identity.md': { gh: 2, git: 1 },
  'docs/agents/agent-apps.md': { gh: 3 },
  'docs/agents/issue-tracker.md': { gh: 1 },
  'docs/agents/work-records.md': { gh: 1 },
  'docs/poster.md': { posterPosix: 1, posterPowerShell: 1 },
  'docs/rule-reasons.md': { gh: 1 },
  'docs/threat-model.md': { gh: 1, git: 1 },
  'pact/posting.md': { gh: 2, posterPosix: 1, posterPowerShell: 1 },
};
const escaped = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const upTo = (form, end) => escaped(form.slice(0, form.indexOf(end)));
/** How far a copy must match, whatever follows it: any owner and repository, and any gitconfig path. */
const CORRECT = {
  gh: new RegExp(`${upTo(GH_FORM, ' <args>').replace('<owner>/<repo>', '[^\\s/`]+/[^\\s/`]+')}(?![\\w.-])`, 'g'),
  git: new RegExp(upTo(gitForm('PATH'), ' <args>').replace('PATH', '[^"`]+'), 'g'),
  posterPosix: new RegExp(escaped(posterCommand('~/.pact/tools/poster.mjs')), 'g'),
  posterPowerShell: new RegExp(escaped(posterCommand('"$HOME/.pact/tools/poster.mjs"')), 'g'),
};
const found = (text, re) => [...text.matchAll(re)].map(m => m.index);

// #PACT-378 C4
test('PACT-378 C4: every document that teaches a GitHub command spells it as the pact does', () => {
  const tracked = execFileSync('git', ['ls-files', '-z', '*.md'], { cwd: REPO, encoding: 'utf8' }).split('\0').filter(Boolean);
  const wrong = Object.keys(COPIES).filter(f => !tracked.includes(f)).map(f => `${f}: not tracked`);
  // Logs, decisions and research say what held then.
  for (const file of tracked.filter(f => !/^docs\/(?:log|adr|research)\//.test(f))) {
    // A command may break over two lines.
    const text = readFileSync(join(REPO, file), 'utf8').replace(/\s*\n\s*/g, ' ');
    for (const [form, least] of Object.entries<any>(COPIES[file] ?? {})) {
      const n = found(text, CORRECT[form]).length;
      if (n < least) wrong.push(`${file}: ${n} correct ${form}, not ${least}`);
    }
    const right = found(text, CORRECT.gh);
    for (const i of found(text, /gh app-auth exec [^`]{0,40}?github\.com\//g)) if (!right.includes(i)) wrong.push(`${file}: ${text.slice(i, i + 80)}`);
  }
  assert.deepEqual(wrong, []);
});

// #PACT-378 C5
test('PACT-378 C5: an install knows every grant it writes, and the older form, as its own to replace', () => {
  for (const form of [g => g, oldForm]) {
    const identity = antigravityIdentityGrants('/h/.pact/gh-app-antigravity.gitconfig').map(form);
    const poster = antigravityPosterGrant('/h/.pact/tools/poster.mjs').map(form);
    assert.deepEqual([identity.length, poster.length], [2, 1]);
    for (const g of identity) assert.deepEqual([isIdentityGrant(g), isPosterGrant(g)], [true, false], g);
    for (const g of poster) assert.deepEqual([isIdentityGrant(g), isPosterGrant(g)], [false, true], g);
  }
});
