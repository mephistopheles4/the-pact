// The neutral home and a list of harnesses, end to end (spec 0007 S4, S5, S9):
// C2-C4, C17, C18, C30 and C31, with an own harness of the claude-md format in
// a throwaway home. harnesses.test.mjs holds the pure checks on descriptions.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyBound, commitAll, git, home, install, makeRepo, passed, refused, sharedRepo } from './install-harness.mjs';
import { OFFER, REPO } from './text.mjs';
import { tempDir } from './tree.mjs';

const MINE = Object.freeze({
  id: 'mine',
  name: 'Mine',
  detect: '~/.mine',
  rules: { path: '~/.mine/RULES.md' },
  agents: { dir: '~/.mine/agents', format: 'claude-md' },
  hooks: { file: '~/.mine/hooks.json', format: 'claude' },
});

const at = (h, rel) => join(h, ...rel.split('/'));
const read = (h, rel) => readFileSync(at(h, rel), 'utf8');
const record = h => JSON.parse(read(h, '.pact/install.json'));

/** Writes the home's configuration: an install list, the own harness, and any tools. */
function configure(h, list, tools = []) {
  mkdirSync(at(h, '.pact'), { recursive: true });
  writeFileSync(at(h, '.pact/config.json'), `${JSON.stringify({ schema: 1, ...(tools.length ? { tools } : {}), harnesses: { install: list, own: [MINE] } })}\n`);
}

/** Replaces one text in a file of the throwaway repo. */
function edit(root, rel, from, to) {
  const p = join(root, ...rel.split('/'));
  const s = readFileSync(p, 'utf8');
  assert.equal(s.split(from).length, 2, `${rel} holds the plant\'s target once`);
  writeFileSync(p, s.replace(from, () => to));
}

/** The dry run's block for one harness: its heading's lines up to the next heading. */
function block(r, id) {
  const lines = r.stdout.split(/\r?\n/);
  const from = lines.findIndex(l => l.startsWith(`== ${id} (`));
  assert.ok(from >= 0, r.out);
  const to = lines.findIndex((l, i) => i > from && l.startsWith('== '));
  return lines.slice(from, to < 0 ? lines.length : to).join('\n');
}

// ------------------------------------------------------------ C3: Claude Code's bytes

// gate/tests/fixtures/claude-bytes/ holds what the installer at commit 5132999, before the neutral home, wrote
// into an empty Claude home with every command and the poster and cleaner on. Its home
// path reads <home>, and the settings are settings.merged.json: a settings.json is ignored by git.
// Later changes to what the install writes are edited into it: the usage hook's two groups and its
// statusLine (spec 0030 S5), with the new home's path already in place.
const FIXTURE = join(REPO, 'gate', 'tests', 'fixtures', 'claude-bytes');
const CONFIG = '{"schema": 1, "commands": ["make-it-so", "finis", "scry"], "tools": ["poster", "cleaner"]}\n';
/** The one change since the fixture: the pact's folder moved (named once in words), and its hand-offs folder was renamed. */
const moved = text => text.replaceAll('.claude/pact/handoff/', '.pact/handoffs/').replaceAll('.claude/pact/', '.pact/').replaceAll('in my Claude folder beside', 'in `~/.pact` beside');
const lf = text => text.replaceAll('\r\n', '\n');
const fixture = rel => lf(readFileSync(join(FIXTURE, ...rel.split('/')), 'utf8'));
/** Every other change to the rules since the fixture (spec 0007 S6, S7): the neutral phrases, the model roles and the models line; PACT-99's Skill order paragraph; and PACT-131's moves intro and first two moves. */
const NEUTRAL_RULES = [
  // PACT-131: the intro says what an agent does in the moves.
  ['the tools and agents.\n', 'the tools and agents. An agent working with me uses its own judgment in them,\nand helps me keep mine.\n'],
  // PACT-131: judgment from both of us, and rules that serve the intent.
  ["  What kind of work is it, how big, how risky, and do I know enough to plan\n  it? Size sets how much checking it needs. A target I can know gets a plan;\n  an unknown one gets an experiment first. A bug is reproduced and traced to\n  its start before anyone fixes it.\n", "  What kind of work is it, how big, how risky, and do we know enough to plan\n  it? Size sets how much checking it needs. A target we can know gets a plan;\n  an unknown one gets an experiment first. A bug is reproduced and traced to\n  its start before anyone fixes it. We both bring judgment here: when the\n  work looks risky, or a request looks misread, either of us says so in one\n  line before it starts, with what we'd do instead.\n"],
  ['  I get the intent clear enough to defend: what it is for, how it can go\n  wrong, and why each decision is right.\n', '  We get the intent clear enough to defend: what it is for, how it can go\n  wrong, and why each decision is right. Rules, numbers and latest words\n  serve that intent; none of them outranks it. When we take a risky route, we\n  mitigate it within our qualities and cost limits. A correction is something\n  to weigh, not a cue to swing the other way.\n'],
  ['## How Claude helps', '## How the agent helps'],
  ["Pin a merge to its reviewed head. Claude's own\n  permission prompts and classifier blocks still stop you; these rules add no\n  stop of their own.", "Your harness's own permission prompts and blocks\n  still stop you; these rules add no stop of their own."],
  // PACT-71: the Easy asks bullet follows Checkpoints.
  ['  still stop you; these rules add no stop of their own.\n- **Keep the record**', "  still stop you; these rules add no stop of their own.\n- **Easy asks.** Two asks are easy: an edit that only adds an opt-in pact\n  tool to my pact configuration's tools list, for a tool that sends, fetches\n  and posts nothing off the machine and holds no identity; and rebuilding my\n  Scriptorium page from my own saved file as it stands, with the installed\n  Scriptorium kit. Run its dry run or check yourself, never through `npx`,\n  and put its verdict and counts in the record, never its raw output; where\n  you can't run it, the ask isn't easy. Each is a checkpoint as above that\n  no one holds, a lead in Auto mode included. Never easy: an install's apply,\n  `mise trust`, or a step that changes a security default, turns a control\n  off or loosens it, writes a secret, changes who a session acts as, or\n  starts anything that sends, fetches or posts off the machine, now or later.\n- **Keep the record**"],
  ['| none | Opus, low |', '| none | planning model, low |'],
  ['| Opus, medium | Sonnet, medium |', '| planning model, medium | executor model, medium |'],
  ['| Opus, high | Sonnet, medium |\n', '| planning model, high | executor model, medium |\n\nHere the planning model is `opus`, the executor model `opus` and the light model `haiku`.\n'],
  // PACT-148: three sensitive labels, generic narrow-reading rule, and list-only recommendation without session self-widening.
  ["Sensitive work gets more checking when I choose it. By default, sensitive\nwork is auth, crypto, input validation and data migrations: thorough, planned\nand built on Opus at high, with the security pair, `adversarial-lens` and\n`data-lens`, on the spec and the diff. That is the sensitive route. When the\nwork matches that list, or you think it sensitive otherwise, say why in one\nline in your tier proposal and recommend the route; I take it or not. If I\ndidn't take the route, offer the security pair once more at Test when the\nchange matches the list. Beyond that one offer, sensitivity doesn't stop the\nrun. A flag or an offer I haven't answered stays open, in one line, in every\nhand-off and in the result. If you find it later, say so in one line at the\nnext hand-off or result, and keep saying it until I answer.", "Sensitive work gets more checking when I choose it. By default, sensitive\nwork is auth, crypto and data migrations: thorough, planned and built on the\nplanning model at high, with the security pair, `adversarial-lens` and\n`data-lens`, on the spec and the diff. That is the sensitive route. Read each\nlabel on that list narrowly and literally — direct work on that surface, not\ntangential local logic. Only when the work matches a label on that list, say\nwhich label it matches and why in one line in your tier proposal and\nrecommend the route; I take it or not. If I didn't take the route, offer the\nsecurity pair once more at Test when the change matches the list. Beyond that\none offer, sensitivity doesn't stop the run. An offer I haven't answered\nstays open, in one line, in every hand-off and in the result. If you find a\nlist match later, say so in one line at the next hand-off or result, and keep\nsaying it until I answer."],
  // PACT-162: a new guard names its attacker, and the Hardening row points to that rule.
  ['and I see both.\n', 'and I see both.\n- **A guard names its attacker.** Add a guard only against an attacker the\n  project\'s threat model places in scope, and say which. With no threat model,\n  add one only for work on the sensitive-work list. Any other is left out and\n  noted, unless I ask for it.\n'],
  ["Guards for paths off the sensitive-work list that the project's threat model, if any, doesn't place in scope", 'Guards the rule "A guard names its attacker" leaves out'],
  // PACT-162: the setup offer closes the list.
  ['\n\n## How much checking\n', `\n${OFFER}\n\n## How much checking\n`],
  // PACT-162: a project may add sensitive labels.
  ['saying it until I answer.\n', 'saying it until I answer.\n\nLabels under "Sensitive work" in a project\'s instructions are added to the\nsensitive-work list for that project.\n'],
  ['| Plan | in the session, no plan | Opus, medium | Opus, high | Opus, high |', '| Plan | in the session, no plan | planning model, medium | planning model, high | planning model, high |'],
  ['| Design | skipped | Opus, medium | Opus, high | Opus, high |', '| Design | skipped | planning model, medium | planning model, high | planning model, high |'],
  ['| Build | Opus, low | Sonnet, medium | Sonnet, medium | Opus, high |', '| Build | planning model, low | executor model, medium | executor model, medium | planning model, high |'],
  ['| Test | Opus, low | Sonnet, medium | Sonnet, medium | Opus, high |', '| Test | planning model, low | executor model, medium | executor model, medium | planning model, high |'],
  ['| Maintain | in the session, no plan | Opus, medium | Opus, high | Opus, high |', '| Maintain | in the session, no plan | planning model, medium | planning model, high | planning model, high |'],
  ["line. A skill you can't find, say so in one line and go on with the stage.\n", "line. A skill you can't find, say so in one line and go on with the stage.\n\n**Skill order.** At each stage, take its skills in the order the table lists\nthem. Skip one whose condition doesn't fit the work or that I decline. A skill\nwhose condition names another skill, or that skill's work, runs with that\nskill.\n"],
  // PACT-141: Show your place. precedes Keep the record without blocking.
  ["- **Easy asks.** Two asks are easy: an edit that only adds an opt-in pact\n  tool to my pact configuration's tools list, for a tool that sends, fetches\n  and posts nothing off the machine and holds no identity; and rebuilding my\n  Scriptorium page from my own saved file as it stands, with the installed\n  Scriptorium kit. Run its dry run or check yourself, never through `npx`,\n  and put its verdict and counts in the record, never its raw output; where\n  you can't run it, the ask isn't easy. Each is a checkpoint as above that\n  no one holds, a lead in Auto mode included. Never easy: an install's apply,\n  `mise trust`, or a step that changes a security default, turns a control\n  off or loosens it, writes a secret, changes who a session acts as, or\n  starts anything that sends, fetches or posts off the machine, now or later.\n- **Keep the record**", "- **Easy asks.** Two asks are easy: an edit that only adds an opt-in pact\n  tool to my pact configuration's tools list, for a tool that sends, fetches\n  and posts nothing off the machine and holds no identity; and rebuilding my\n  Scriptorium page from my own saved file as it stands, with the installed\n  Scriptorium kit. Run its dry run or check yourself, never through `npx`,\n  and put its verdict and counts in the record, never its raw output; where\n  you can't run it, the ask isn't easy. Each is a checkpoint as above that\n  no one holds, a lead in Auto mode included. Never easy: an install's apply,\n  `mise trust`, or a step that changes a security default, turns a control\n  off or loosens it, writes a secret, changes who a session acts as, or\n  starts anything that sends, fetches or posts off the machine, now or later.\n- **Show your place.** At each workflow pick, stage change, skill or lens\n  start, and checkpoint pick, print one short status line in chat before\n  acting (for example, `▸ Stage: Design (Standard) · Skill:\n  spec-driven-development` or `⚑ Checkpoint: picked Standard tier — <why>`),\n  and keep going without waiting.\n- **Keep the record**"],
  // PACT-148: reopening a stage on a high security finding is an owner offer.
  ['; a high security finding reopens the stage |\n', '; a high security finding is an offer to me to reopen the stage |\n'],
  // PACT-142: multi-workflow playbook routing index replaces inline stage table. PACT-160: Website is a row in it.
  [
    "Each stage: what each tier sets, the lenses to offer, where the work goes\nnext.\n\n**A skill I can't invoke.** When the table names a skill you can't invoke\n(model invocation is off, or a plugin skill is missing from your list), find\nits SKILL.md, first in my skills folder, then in the installed plugins'\n`skills/`. Read it and follow it, with no wait, no checkpoint and no hand-over\nline. A skill you can't find, say so in one line and go on with the stage.\n\n**Skill order.** At each stage, take its skills in the order the table lists\nthem. Skip one whose condition doesn't fit the work or that I decline. A skill\nwhose condition names another skill, or that skill's work, runs with that\nskill.\n\n| Stage | Quick | Standard | Thorough | Sensitive route | Lenses offered, and when | Other ways out |\n| --- | --- | --- | --- | --- | --- | --- |\n| Plan | in the session, no plan | planning model, medium | planning model, high | planning model, high | none | |\n| Design | skipped | planning model, medium | planning model, high | planning model, high | `executability-lens`, `unstated-lens`: standard and above; `adversarial-lens`, `data-lens`: on the sensitive route | |\n| Build | planning model, low | executor model, medium | executor model, medium | planning model, high | none | |\n| Test | planning model, low | executor model, medium | executor model, medium | planning model, high | `behaviour-lens`, `integrity-lens`: every build; `conventions-lens`, `reader-lens`: standard and above; `adversarial-lens`, `data-lens`: on the sensitive route; `adversarial-lens`, `data-lens`: once, when the change matches the list and the sensitive route wasn't taken | back to Build when a claim fails; back to Design when the intent has changed |\n| Deploy | I decide | I decide | I decide | I decide | none | |\n| Maintain | in the session, no plan | planning model, medium | planning model, high | planning model, high | none | back to Plan when a new change starts |",
    "Each workflow playbook sets its stages, tier rules, lens offers, skills, and\ntransitions.\n\n**Pick a playbook.** When the table below is a routing index, pick the workflow\nwhose *When to use* fits the task (take Software Delivery when none is a closer\nmatch), announce it (`▸ Workflow: <name>`) with `Show your place.`, and read\nits playbook file before running stages; if a session switches tasks mid-run\n(for example, coding to launch post), switch and read that playbook; if a named\nplaybook is missing or unreadable, stop and ask the owner before improvising\nstages. When a local override replaces the table below with an inline stage\ntable, run those stages directly. `The moves`, `How much checking`, `Lenses`,\n`Qualities`, `Cost limits`, and `Guards` hold in every workflow. Run\n`/pact:scriptorium` (`Scriptorium`) to view workflows and where pact files\nlive, or ask in chat to create a new workflow or edit an existing one.\n\n**A skill I can't invoke.** When the active playbook's stage table names a\nskill you can't invoke (model invocation is off, or a plugin skill is missing\nfrom your list), find its SKILL.md, first in my skills folder, then in the\ninstalled plugins' `skills/`. Read it and follow it, with no wait, no checkpoint\nand no hand-over line. A skill you can't find, say so in one line and go on\nwith the stage.\n\n**Skill order.** At each stage, take its skills in the order the active\nplaybook's stage table lists them. Skip one whose condition doesn't fit the\nwork or that I decline. A skill whose condition names another skill, or that\nskill's work, runs with that skill.\n\n| Workflow | When to use | Playbook |\n| --- | --- | --- |\n| Software Delivery (default) | Code changes, specs, fixes, refactors, docs, or tests | `~/.pact/workflows/software-delivery.md` |\n| Social Media Post | Social posts, threads, carousels, and visual copy | `~/.pact/workflows/social-media-post.md` |\n| Website | Designing or redesigning a website, page or section, with its copy and metadata; not app screens or bugs | `~/.pact/workflows/website.md` |",
  ],
  // PACT-182: the sensitive route builds on the executor model at medium.
  ["Sensitive work gets more checking when I choose it. By default, sensitive\nwork is auth, crypto and data migrations: thorough, planned and built on the\nplanning model at high, with the security pair, `adversarial-lens` and\n`data-lens`, on the spec and the diff. That is the sensitive route. Read each\nlabel on that list narrowly and literally — direct work on that surface, not\ntangential local logic. Only when the work matches a label on that list, say\nwhich label it matches and why in one line in your tier proposal and\nrecommend the route; I take it or not. If I didn't take the route, offer the\nsecurity pair once more at Test when the change matches the list. Beyond that\none offer, sensitivity doesn't stop the run. An offer I haven't answered\nstays open, in one line, in every hand-off and in the result. If you find a\nlist match later, say so in one line at the next hand-off or result, and keep\nsaying it until I answer.", "Sensitive work gets more checking when I choose it. By default, sensitive\nwork is auth, crypto and data migrations: thorough, planned on the planning\nmodel at high and built on the executor model at medium, with the security\npair, `adversarial-lens` and `data-lens`, on the spec and the diff. That is\nthe sensitive route. Read each label on that list narrowly and literally —\ndirect work on that surface, not tangential local logic. Only when the work\nmatches a label on that list, say which label it matches and why in one line\nin your tier proposal and recommend the route; I take it or not. If I didn't\ntake the route, offer the security pair once more at Test when the change\nmatches the list. Beyond that one offer, sensitivity doesn't stop the run. An\noffer I haven't answered stays open, in one line, in every hand-off and in\nthe result. If you find a list match later, say so in one line at the next\nhand-off or result, and keep saying it until I answer."],
];
const neutral = text => NEUTRAL_RULES.reduce((s, [from, to]) => {
  assert.equal(s.split(from).length, 2, `the fixture holds ${from} once`);
  return s.replace(from, () => to);
}, text);
// PACT-144: reader-lens expanded from 10 tells to 12 tells + Keep guard within 300 words.
const READER_FROM = [
  'description: Proofreads the code and text a change adds, and reports each place a tell would make the next reader misread or stall. Read-only. Not for the repo\'s written rules, whether it works, security, or taste.\n',
  'tools: [Read, Glob, Grep]\nmodel: opus\neffort: medium\n---\n\n# reader-lens\n\n',
  'Your question: does what the change adds fit together, and can the next reader, person or agent, act on it? No tell, no finding: "I would name it differently" is not a tell.\n',
  '1. **Red step, first.** From the request, write who will read what the change adds and what they must do with it.\n',
  '2. **Walkthrough.** In the reader\'s order, write each action, where it is, and the first place they would misread or stall, with the tell.\n',
  '3. **The tells,** carried here:\n',
  '   - `tell 1:` misleading name;\n   - `tell 2:` stale words;\n   - `tell 3:` two names for one idea, or one name for two;\n',
  '   - `tell 4:` two jobs in one place;\n   - `tell 5:` repeats the repo;\n   - `tell 6:` used before explained;\n   - `tell 7:` scattered;\n   - `tell 8:` leftovers;\n   - `tell 9:` narration;\n',
  '   - `tell 10:` buried, out of order, or can\'t be taken as written.\n',
  '4. **Text a person reads:** ISO 24495-1:2023. Lead with the answer; short sentences; active voice; define terms first. A miss is a finding only through a tell.\n\n',
  '**Report** in the template you are handed, adding the red step and the walkthrough. Each finding names its tell. `high`: the reader would act wrongly (tells 1, 2). `medium`: they would stall (tells 1 to 7, 10). `low`: it costs time (tells 8, 9).',
].join('');
const READER_TO = [
  'description: Proofreads added code, comments, and human-facing prose for AI tells, stale words, and stalls. Read-only. Not for rules, correctness, security, or taste.\n',
  'tools: [Read, Glob, Grep]\nmodel: opus\neffort: low\n---\n\n# reader-lens\n\n',
  'Does the change fit together so the next reader (person or agent) acts on it? No tell, no finding.\n',
  '1. **Red step, first.** Name reader and task.\n',
  '2. **Walkthrough.** List actions, places, and first stall with tell.\n',
  '3. **The tells:**\n',
  '   - `tell 1:` misleading name;\n   - `tell 2:` stale words (conflicts with names, behavior, or closed tickets; `Read`/`Grep` outside-diff targets, else unverified);\n   - `tell 3:` two names for one idea, or vice versa;\n',
  '   - `tell 4:` two jobs in one place;\n   - `tell 5:` repeats the repo;\n   - `tell 6:` used before explained;\n   - `tell 7:` scattered;\n   - `tell 8:` leftovers (chatbot residue, disclaimers, dead code, diff/speculative comments);\n   - `tell 9:` narration (`"what"` comments, echo JSDoc, banners, echoed headings, layout meta-prose);\n',
  '   - `tell 10:` buried, out of order, or unusable (recap replies, actorless passive, vague links);\n',
  '   - `tell 11:` AI staging/inflation in prose (one sighting): not-X-but-Y, echo closers, deep sayings, run-ups, straw-men, stock words (`delve`, `pivotal`, `underscore`, `tapestry`), inflated/sales prose, `-ing` tails, unnamed experts, serves-as;\n',
  '   - `tell 12:` filler cadence/decoration (clustered/structure-hiding): triads, repeated openings, dash chains, stacked hedges, predicate hyphens, fluff `**Label:**`, decorative headings, curly quotes.\n',
  '4. **Keep:** `"why"` comments (invariants, quirks, trade-offs); trace comments (`#<issue> C<k>`, `ADR <n>`, rule IDs — `tell 2` if broken); quotes, discussed phrases, fixtures; literal terms (`gate`, `robust`); bold rule anchors; changelog facts; lone `12`.\n',
  '5. **Plain language:** ISO 24495-1:2023 (answer first, short sentences, active voice, define terms).\n\n',
  '**Report** (red step, walkthrough, tell). `high`: acts wrongly (`1`, verified `2`). `medium`: stalls (`1`–`7`, `10`, clustered `11`, unverified `2`). `low`: costs time (`8`, `9`, `11`, `12`).',
].join('');
const NEUTRAL_AGENTS = {
  'adversarial-lens.md': [['\neffort: high\n', '\neffort: medium\n']],
  'conventions-lens.md': [['\neffort: medium\n', '\neffort: low\n']],
  'data-lens.md': [['\neffort: high\n', '\neffort: medium\n']],
  'integrity-lens.md': [['\neffort: medium\n', '\neffort: low\n']],
  'reader-lens.md': [[READER_FROM, READER_TO]],
  'scout.md': [['\neffort: medium\n', '\neffort: low\n']],
  // PACT-148: lenses do not self-escalate the sensitive route or local single-user role rules.
  'executability-lens.md': [
    ['\neffort: medium\n', '\neffort: low\n'],
    [
      [
        '3. **Needs a human.** The spec needs that section; missing is `high`. Each sign left unhandled is `high`: (1) a scope decision left for build time; (2) an owner-only action with no stated time; (3) an irreversible action not named for sign-off; (4) a step with no checkable done-criteria; (5) work the user\'s rules call sensitive, with no security review planned of the spec and the change. For 1 and 2, give the owner a recommendation and its why, grounded in the pact\'s qualities and their measures, the cost limits, and the spec\'s trade-off points and business driver.\n',
        '4. **Target environment,** for work that runs: named, how it differs from development, a clean build and lint, one end-to-end step.\n',
        '5. **Readiness.** Outcome, scope, prerequisites, done-criteria, rollback, stop conditions. Each open question is answered, deferred with a named trigger, or cheap to reverse.\n',
        '6. **Security deferrals.** Deferring work that guards the sensitive work in the user\'s rules, or anything keeping an attacker out or data in, always fails, whatever its trigger or cost: `high`, never a trade-off, and `security?` when off that list.',
      ].join(''),
      [
        '3. **Needs a human.** The spec needs that section; missing is `high`. Each sign left unhandled is `high`: (1) a scope decision left for build time; (2) an owner-only action with no stated time; (3) an irreversible action not named for sign-off; (4) a step with no checkable done-criteria. For 1 and 2, give the owner a recommendation and its why, grounded in the pact\'s qualities and their measures, the cost limits, and the spec\'s trade-off points and business driver. `executability-lens` does not raise the sensitive route itself; if a spec appears to match a label on the user\'s sensitive-work list read narrowly as written there and no security review is planned, at most note as `low` (never `high`, blocking, or `security?` for a label match alone) that the work may match that label.\n',
        '4. **Target environment,** for work that runs: named, how it differs from development, a clean build and lint, one end-to-end step.\n',
        '5. **Readiness.** Outcome, scope, prerequisites, done-criteria, rollback, stop conditions. Each open question is answered, deferred with a named trigger, or cheap to reverse.\n',
        '6. **Security deferrals.** Deferring work that guards an external boundary in the threat model (keeping an attacker out or data in), or guards a label on the user\'s sensitive-work list after the owner placed the work on the sensitive route, always fails, whatever its trigger or cost: `high`, never a trade-off (`security?` when outside the sensitive route); do not infer the sensitive route from tangential local logic.',
      ].join(''),
    ],
  ],
  'unstated-lens.md': [
    ['\neffort: medium\n', '\neffort: low\n'],
    [
      'description: Compares a spec with the issue\'s request, or a result with the original intent, and reports the needs with no home, the qualities the change touches that no reviewer that ran covers, and security-sensitive work with no security review.',
      'description: Compares a spec with the issue\'s request, or a result with the original intent, and reports the needs with no home, the qualities the change touches that no reviewer that ran covers, and external-boundary work with no security review.',
    ],
    [
      '4. **Security review.** Work the user\'s rules call sensitive, or a new way in from outside, with no security review that ran is a `high` finding.',
      '4. **Security review.** A new way in from outside (across a boundary the threat model names) with no security review that ran is a `high` finding. Do not raise the sensitive route yourself; if the work appears to match a label on the user\'s sensitive-work list read narrowly as written there and no security review ran, at most note it as `low` (never `high` or `security?` for a label match alone).',
    ],
  ],
  'behaviour-lens.md': [
    ['\neffort: medium\n', '\neffort: low\n'],
    [
      '4. **Security inside the claims.** For the sensitive work in the user\'s rules, probe abuse cases and trust-boundary bypasses.',
      '4. **Security inside the claims.** For work on the sensitive route or touching an external boundary in the threat model, probe abuse cases and trust-boundary bypasses.',
    ],
  ],
};
const neutralAgent = (name, text) => (NEUTRAL_AGENTS[name] ?? []).reduce((s, [from, to]) => {
  assert.equal(s.split(from).length, 2, `the ${name} fixture matches ${from.slice(0, 40)} once`);
  return s.replace(from, () => to);
}, text);
/** settings.json as values, its home folder read as <home> and every separator as a slash. */
const settings = (text, h) => JSON.parse(text, (_, v) => (typeof v === 'string' ? (h ? v.replaceAll('\\', '/').replace(h.replaceAll('\\', '/'), '<home>') : v.replaceAll('\\', '/')) : v));

// #PACT-141 C2, C7, #PACT-144 C6
test('C3: the rules, agents, commands and settings written for Claude Code match the fixture but for the paths, the neutral phrases and the model roles', t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(at(h, '.pact'));
  writeFileSync(at(h, '.pact/config.json'), CONFIG);
  passed(applyBound(repo, h));
  const rules = lf(read(h, '.claude/CLAUDE.md'));
  assert.equal(rules, neutral(moved(fixture('rules.md'))));
  const wantAgents = readdirSync(join(FIXTURE, 'agents')).sort();
  assert.deepEqual(readdirSync(at(h, '.claude/agents')).sort(), wantAgents);
  for (const f of wantAgents) {
    const want = neutralAgent(f, moved(fixture(`agents/${f}`)));
    assert.equal(lf(read(h, `.claude/agents/${f}`)), want, `agents/${f}`);
  }
  const claudeCmd = s => s.replace(/<!-- pact:unless archive -->\n[\s\S]*?<!-- pact:end -->\n/g, '').replace(/<!-- pact:if archive -->\n|<!-- pact:end -->\n/g, '');
  const wantCommands = readdirSync(join(REPO, 'pact', 'commands')).sort();
  assert.deepEqual(readdirSync(at(h, '.claude/commands/pact')).sort(), wantCommands);
  for (const f of wantCommands) assert.equal(lf(read(h, `.claude/commands/pact/${f}`)), claudeCmd(lf(readFileSync(join(REPO, 'pact', 'commands', f), 'utf8'))), `commands/pact/${f}`);
  const want = settings(fixture('settings.merged.json'));
  assert.deepEqual(settings(read(h, '.claude/settings.json'), h), JSON.parse(moved(JSON.stringify(want))));
});

// ------------------------------------------------------------ C17, C2, C4: one apply, every harness

test('C17: one apply writes every harness in the list, records and backs up each file by harness, and reports drift per harness', t => {
  const repo = makeRepo(t);
  const h = home(t);
  mkdirSync(at(h, '.codex'));
  configure(h, ['claude', 'mine']);

  const dry = install(repo, h);
  passed(dry);
  // C2: each detected known harness and each own one is listed, in or out.
  assert.match(dry.stdout, /^ {2}claude \(Claude Code\): in\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}codex \(Codex\): out\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}mine \(Mine\): in, not found\r?$/m, dry.out);
  // C4: an own harness with hooks.
  assert.match(dry.stdout, /^guards unverified for mine: /m, dry.out);
  assert.match(block(dry, 'mine'), /^ {2}\.mine\/RULES\.md$/m);

  passed(applyBound(repo, h));
  // C7, C10, C29: an own harness that names no models gets no models line, one with no subagents gets S12's line,
  // and one that can't hold an agent to its tools gets the scout's tree check.
  const mine = read(h, '.mine/RULES.md');
  const alone = 'This harness has no subagents: run each lens in a separate session.\n';
  const scouted = 'Run its tree check around each `scout` pass too.\n';
  assert.equal(mine.split(alone).length, 2, mine);
  assert.equal(mine.split(scouted).length, 2, mine);
  assert.equal(mine.replace(alone, '').replace(scouted, ''), read(h, '.claude/CLAUDE.md').replace(/\nHere the planning model is [^\n]*\n/, ''));
  const files = record(h).files;
  for (const [id, path] of [['claude', '.claude/CLAUDE.md'], ['claude', '.claude/agents/scout.md'], ['mine', '.mine/RULES.md'], ['mine', '.mine/agents/scout.md'], ['pact', '.pact/review.md']]) {
    assert.ok(files.some(f => f.harness === id && f.path === path), `${id} ${path}`);
  }

  // A changed source replaces the file in both harnesses, each copied first.
  const scout = join(repo, 'pact', 'agents', 'scout.md');
  writeFileSync(scout, `${readFileSync(scout, 'utf8')}\nOne more line.\n`);
  commitAll(repo);
  const old = read(h, '.mine/agents/scout.md');
  const before = new Set(readdirSync(at(h, '.pact/backups')));
  passed(applyBound(repo, h));
  const [name] = readdirSync(at(h, '.pact/backups')).filter(n => !before.has(n));
  const manifest = JSON.parse(read(h, `.pact/backups/${name}/manifest.json`));
  for (const [id, path] of [['claude', '.claude/agents/scout.md'], ['mine', '.mine/agents/scout.md']]) {
    assert.ok(manifest.entries.some(e => e.harness === id && e.path === path && e.was === 'file'), `${id} ${path}`);
  }
  assert.equal(read(h, `.pact/backups/${name}/.mine/agents/scout.md`), old);

  writeFileSync(at(h, '.mine/RULES.md'), 'edited\n');
  writeFileSync(at(h, '.claude/CLAUDE.md'), 'edited\n');
  // A settings entry the install recorded, changed by hand, is that harness's drift too.
  writeFileSync(at(h, '.claude/settings.json'), read(h, '.claude/settings.json').replace('"autoCompactWindow": 400000', '"autoCompactWindow": 500000'));
  const drift = install(repo, h);
  assert.match(block(drift, 'mine'), /^Drift: 1\n {2}\.mine\/RULES\.md \(changed since the install\)$/m);
  assert.match(block(drift, 'claude'), /^Drift: 2\n {2}\.claude\/CLAUDE\.md \(changed since the install\)\n {2}\.claude\/settings\.json autoCompactWindow \(the pact's entry changed since the install\)$/m);
});

// ------------------------------------------------------------ C5, C8, C9: each harness's own render

// #PACT-141 C2, C7
test('C5, C8, C9, C29: one apply writes each harness its own render, binds every rules file, and warns on a model named outright', t => {
  const repo = makeRepo(t);
  const h = home(t);
  for (const dir of ['.codex', '.gemini/config', '.pact']) mkdirSync(at(h, dir), { recursive: true });
  writeFileSync(at(h, '.pact/config.json'), '{"schema": 1, "commands": ["finis"], "agents": {"scout": {"model": "my-model"}}, "sensitive": {"items": ["auth", "payments"], "tier": "Thorough", "plan": "planning model, high", "build": "executor model, medium"}, "harnesses": {"install": ["claude", "codex", "antigravity"]}}\n');

  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^WARN: `\.codex\/agents\/scout\.toml` names model `my-model`, which Codex may not have\r?$/m, dry.out);
  assert.doesNotMatch(dry.stdout, /`\.claude\/[^`]*` names model/);
  assert.doesNotMatch(dry.stdout, /does not build Antigravity/);
  passed(applyBound(repo, h, { fresh: true }));

  // PACT-155 C4: the labels and the route reach every harness's rules file.
  for (const f of ['.claude/CLAUDE.md', '.codex/AGENTS.md', '.gemini/AGENTS.md']) assert.match(lf(read(h, f)).replace(/\s+/g, ' '), /sensitive work is auth and payments: thorough, planned on the planning model at high and built on the executor model at medium, with the security pair/, f);
  const rules = read(h, '.codex/AGENTS.md');
  assert.match(rules, /^Here the planning model is `gpt-6\.2-sol`, the executor model `gpt-6\.2-sol` and the light model `gpt-6\.2-sol`\.$/m);
  assert.doesNotMatch(rules, /\b(?:Opus|Sonnet|Haiku)\b|<!-- pact:(?:if|unless|end -->|models)/);
  assert.match(read(h, '.gemini/AGENTS.md'), /the planning model is `gemini-4-neon-<effort>`, the executor model `gemini-4-neon-<effort>`/);
  assert.match(lf(read(h, '.gemini/config/agents/behaviour-lens.md')), /^model: inherit$/m);
  assert.match(read(h, '.codex/agents/data-lens.toml'), /^model = "gpt-6\.2-sol"$/m);
  assert.match(lf(read(h, '.gemini/config/agents/data-lens.md')), /^model: inherit\ntools: \[view_file, find_by_name, grep_search/m);
  // C9: the skill opens with its heading and no-archive phrasing, ends with the no-archive line, and its steps archive nothing.
  const finis = lf(read(h, '.pact/skills/pact-finis/SKILL.md'));
  assert.match(finis, /^---\nname: pact-finis\n(?:.*\n)disable-model-invocation: true\n---\n[\s\S]*?\n# finis \(`\/pact:finis` \/ `pact-finis`\)\n\nWe're done\.\n/);
  assert.match(finis, /Nothing is outstanding;\s+close this session\."\n$/);
  assert.doesNotMatch(finis.slice(finis.indexOf('\n# finis ')), /archive/i);
  assert.equal(read(h, '.pact/skills/pact-finis/agents/openai.yaml'), 'policy:\n  allow_implicit_invocation: false\n');
  // Opt-in make-it-so stays off unless listed; defaults like help install as skills.
  assert.ok(!existsSync(at(h, '.pact/skills/pact-make-it-so')));
  assert.ok(existsSync(at(h, '.pact/skills/pact-help/SKILL.md')));
  assert.match(read(h, '.claude/commands/pact/finis.md'), /archive the\s+session/);
  const files = record(h).files;
  for (const [id, path] of [['codex', '.codex/AGENTS.md'], ['codex', '.codex/agents/scout.toml'], ['antigravity', '.gemini/AGENTS.md'], ['antigravity', '.gemini/config/agents/scout.md'], ['pact', '.pact/skills/pact-finis/SKILL.md']]) {
    assert.ok(files.some(f => f.harness === id && f.path === path), `${id} ${path}`);
  }

  // The bound hash covers every harness's rules, so one harness's change alone refuses an old apply.
  const bound = r => /--rendered-hash ([0-9a-f]{64})/.exec(r.stdout)[1];
  const first = install(repo, h);
  assert.match(first.stdout, new RegExp(`^  rendered rules of antigravity, claude, codex, one hash over them all: sha256 ${bound(first)}$`, 'm'));
  const was = bound(first);
  edit(repo, 'harnesses/known.json', '"planning": "gpt-6.2-sol"', '"planning": "gpt-7"');
  commitAll(repo);
  assert.notEqual(bound(install(repo, h)), was);
});

// #262 for Codex's agents, which are .toml files: the record check, the owner's own file and the removal.
test('bad case: Codex\'s .toml agents are the record\'s to check, the owner\'s to keep, and go with Codex', t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(at(h, '.codex/agents'), { recursive: true });
  writeFileSync(at(h, '.codex/agents/data-lens.toml'), 'mine\n');
  configure(h, ['codex']);
  const first = applyBound(repo, h);
  passed(first);
  assert.match(block(first, 'codex'), /^Yours, left as is: 1\n {2}\.codex\/agents\/data-lens\.toml$/m);
  assert.equal(read(h, '.codex/agents/data-lens.toml'), 'mine\n');

  const again = install(repo, h);
  passed(again);
  assert.doesNotMatch(again.stdout, /in the install record, skipped/, again.out);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);

  writeFileSync(at(h, '.codex/agents/scout.toml'), 'changed by hand\n');
  const kept = applyBound(repo, h);
  passed(kept);
  assert.match(block(kept, 'codex'), /^ {2}\.codex\/agents\/scout\.toml$/m);
  assert.equal(read(h, '.codex/agents/scout.toml'), 'changed by hand\n');

  configure(h, []);
  passed(applyBound(repo, h));
  assert.deepEqual(readdirSync(at(h, '.codex/agents')).sort(), ['data-lens.toml', 'scout.toml'], 'the pact\'s own went; the owner\'s two stay');
});

// #PACT-141 C4
test('bad case: a skill file already in ~/.pact/skills that the record does not list refuses', t => {
  const repo = sharedRepo();
  const h = home(t);
  for (const dir of ['.codex', '.pact/skills/pact-scriptorium']) mkdirSync(at(h, dir), { recursive: true });
  writeFileSync(at(h, '.pact/skills/pact-scriptorium/SKILL.md'), 'mine\n');
  const r = install(repo, h);
  refused(r, /^REFUSED: \.pact\/skills\/pact-scriptorium\/SKILL\.md already exists, and the install record does not list it/m);
  assert.equal(read(h, '.pact/skills/pact-scriptorium/SKILL.md'), 'mine\n');
});

test('C6: rules over a harness cap refuse the whole install', t => {
  const repo = makeRepo(t);
  const h = home(t);
  mkdirSync(at(h, '.gemini/config'), { recursive: true });
  edit(repo, 'harnesses/known.json', '"cap": 24000', '"cap": 2000');
  commitAll(repo);
  const r = install(repo, h);
  refused(r, /^REFUSED: the rules for antigravity take \d+ bytes, over its cap of 2000\./m);
});

// ------------------------------------------------------------ C18: what is not the record's, and a harness taken out

test('C18: an unrecorded rules file refuses, an unrecorded agent stays yours, and a harness dropped from the list loses its recorded files', t => {
  const repo = sharedRepo();
  const h = home(t);
  configure(h, ['claude', 'mine']);
  mkdirSync(at(h, '.mine/agents'), { recursive: true });
  writeFileSync(at(h, '.mine/RULES.md'), 'my own rules\n');
  writeFileSync(at(h, '.mine/agents/scout.md'), 'my own scout\n');

  const no = applyBound(repo, h);
  refused(no, /^REFUSED: .*\.mine\/RULES\.md already exists and the install record does not list it/m);
  assert.equal(read(h, '.mine/RULES.md'), 'my own rules\n');
  assert.ok(!existsSync(at(h, '.claude/CLAUDE.md')) && !existsSync(at(h, '.pact/install.json')), no.out);

  rmSync(at(h, '.mine/RULES.md'));
  const yes = applyBound(repo, h);
  passed(yes);
  assert.match(block(yes, 'mine'), /^Yours, left as is: 1\n {2}\.mine\/agents\/scout\.md$/m);
  assert.equal(read(h, '.mine/agents/scout.md'), 'my own scout\n');
  assert.ok(existsSync(at(h, '.mine/agents/data-lens.md')));

  configure(h, ['claude']);
  passed(applyBound(repo, h));
  assert.ok(!existsSync(at(h, '.mine/RULES.md')) && !existsSync(at(h, '.mine/agents/data-lens.md')));
  assert.equal(read(h, '.mine/agents/scout.md'), 'my own scout\n');
  assert.ok(existsSync(at(h, '.claude/CLAUDE.md')));
  assert.deepEqual(record(h).files.filter(f => f.harness === 'mine'), []);
});

// ------------------------------------------------------------ C31: an empty install list

test('C31: after an apply with an empty install list the record lists nothing and every recorded target is gone', t => {
  const repo = sharedRepo();
  const h = home(t);
  // The cleaner on: its deny and ask rules leave with Claude Code, and none of them reads as drift.
  configure(h, ['claude', 'mine'], ['cleaner']);
  passed(applyBound(repo, h));
  const was = record(h);
  assert.ok(was.files.length > 10);
  assert.deepEqual([...new Set(was.entries.map(e => e.key))].sort(), ['autoCompactWindow', 'hooks.PostToolUse', 'hooks.PreCompact', 'hooks.SessionStart', 'hooks.Stop', 'hooks.UserPromptSubmit', 'permissions.ask', 'permissions.defaultMode', 'permissions.deny', 'skipAutoPermissionPrompt', 'statusLine']);

  // Auto mode turned off by hand is not drift: the apply sets it again.
  writeFileSync(at(h, '.claude/settings.json'), read(h, '.claude/settings.json').replace('"auto"', '"plan"'));
  passed(applyBound(repo, h));
  assert.equal(JSON.parse(read(h, '.claude/settings.json')).permissions.defaultMode, 'auto');

  configure(h, [], ['cleaner']);
  const dry = install(repo, h);
  passed(dry);
  assert.match(block(dry, 'claude'), /^Drift: 0$/m);
  assert.match(block(dry, 'claude'), /^ {2}- permissions\.defaultMode$/m);
  passed(applyBound(repo, h));
  const now = record(h);
  assert.deepEqual([now.files, now.entries, now.harnesses], [[], [], []]);
  for (const f of was.files) assert.ok(!existsSync(at(h, f.path)), f.path);
  assert.doesNotMatch(read(h, '.claude/settings.json'), /compact-handoff|usage-pause|statusLine|autoCompactWindow|defaultMode|skipAutoPermissionPrompt|cleaner|worktree/);
  assert.ok(existsSync(at(h, '.pact/config.json')), 'the configuration stays');
});

// Auto mode the owner had set before the install is theirs, and stays when Claude Code is taken out.
test('C31: an overlay key the settings already held is not recorded, and stays', t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(at(h, '.claude/settings.json'), '{"permissions": {"defaultMode": "auto"}}\n');
  passed(applyBound(repo, h));
  assert.ok(!record(h).entries.some(e => e.key === 'permissions.defaultMode'));
  configure(h, []);
  passed(applyBound(repo, h));
  assert.deepEqual(JSON.parse(read(h, '.claude/settings.json')), { permissions: { defaultMode: 'auto' } });
});

test('C31: an overlay key changed by hand after the install stays when Claude Code is taken out', t => {
  const repo = sharedRepo();
  const h = home(t);
  passed(applyBound(repo, h));
  writeFileSync(at(h, '.claude/settings.json'), read(h, '.claude/settings.json').replace('"auto"', '"plan"'));
  configure(h, []);
  passed(applyBound(repo, h));
  assert.equal(JSON.parse(read(h, '.claude/settings.json')).permissions.defaultMode, 'plan');
});

test('bad case: an install record that is a link refuses', t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(at(h, '.pact'));
  const elsewhere = join(tempDir(t, 'pact-else-'), 'record.json');
  writeFileSync(elsewhere, '{}\n');
  try {
    symlinkSync(elsewhere, at(h, '.pact/install.json'), 'file');
  } catch (e) {
    if (e.code === 'EPERM') return t.skip('this account may not make a link here');
    throw e;
  }
  refused(install(repo, h), /^REFUSED: the user configuration file, or the \.pact folder that holds it, is a link/m);
});

// ------------------------------------------------------------ the known harnesses come from the commit

test('bad case: a commit without harnesses/known.json refuses', t => {
  const repo = makeRepo(t, root => rmSync(join(root, 'harnesses', 'known.json')));
  refused(install(repo, home(t)), /^REFUSED: the commit holds no harnesses\/known\.json/m);
});

// ------------------------------------------------------------ C30

test('C30: --home inside a git work tree refuses, and writes nothing', t => {
  const repo = sharedRepo();
  const tree = tempDir(t, 'pact-tree-');
  git(tree, 'init', '-q');
  const h = join(tree, 'home');
  mkdirSync(join(h, '.claude'), { recursive: true });
  refused(install(repo, h, { apply: true }), /^REFUSED: --home is inside a git work tree/m);
  assert.deepEqual(readdirSync(h, { recursive: true }).map(String), ['.claude']);
});
