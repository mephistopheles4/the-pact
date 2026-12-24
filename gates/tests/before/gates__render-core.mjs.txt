// render-core.mjs (#155): the check itself, for the renderer. render.mts is its
// command line: it calls check() with its arguments, prints the lines and sets
// the exit code. Importing this file does nothing: no file, process,
// environment or OS user read until check() is called, and check() never prints
// or exits.
//
// The renderer (#53): turns the pact's source rules file into the rules file
// the install writes. The install script runs it from the stage, before seam A,
// so seam A checks the bytes that get installed.
//
//   node render.mts <source rules file> <output folder> <home folder> [<default folder>]
//   node render.mts project <output folder> <home folder> <project folder>
//
// The second form is the project mode, described at the end of this header.
//
// The source's open marks name the parts a configuration may change; the
// renderer always strips their mark lines from its output. Any other marker
// line passes through untouched.
//
// Before any change, it checks the source's open marks: each opens at most
// once, closes after it opens, sits alone on its line, and never opens inside
// another.
//
// The files it reads. The user file is CONFIG_REL under the home
// folder; each block file an edit names is under BLOCKS_REL beside it. Both
// are read under these rules:
//   - For the user file, only "does not exist" means no file. A link, a
//     dangling link, a folder, or any read error refuses. A block file that does not exist refuses.
//   - Every component below the home folder is lstat'ed and must not be
//     a link; the file's real path must be the one named; and it is read
//     once, its size cap enforced during the read.
//   - Node's lstat reports symbolic links and junctions, but reads other
//     reparse points as plain files and folders. The install script runs its
//     own reparse-attribute test on the file and its blocks folder before it
//     runs this; these checks are the second layer.
//   - Each file's one buffer has each CRLF read as LF, then is checked (gate's
//     text scanner, then strict JSON and an exact shape for the user file; a
//     block must be text with no other carriage return that ends in one line
//     feed), rendered and hashed. What a block says is the
//     owner's to judge: the gate does not read its wording or its markup.
//   - A block path is checked on its text before any file system call.
//
// The user file's shape:
//   { "schema": 1, "settings": { <setting>: <value> },
//     "edits": [ { "mark": <open mark>, "op": "replace" | "remove" | "add-after",
//                  "file": <block path, except for remove> } ],
//     "commands": [ <pact command name>, ... ],
//     "commandsOff": [ <default pact command name>, ... ],
//     "tools": [ <pact tool name>, ... ],
//     "skills": [ { "repo": <owner/name>, "commit": <40 hex>, "paths": [ <folder>, ... ] } ],
//     "sensitive": { "items": [ <label>, ... ], "tier": <tier name>, "plan": <model, effort>,
//                    "build": <model, effort>, "stage": <stage name, optional> },
//                    plan and build may give one harness its own effort in brackets (PACT-376): "executor model, medium (claude: low)";
//     "harnesses": { "install": [ <harness id>, ... ], "own": [ <harness description>, ... ] },
//     "base": "default" }
// The harnesses key changes nothing in the rules file: the
// renderer holds its outer shape, and the install checks each description.
// `DEFAULT_COMMANDS` install unless named in `commandsOff`, while `commands`
// turns on opt-in commands (such as `make-it-so`), validated from `PACT_COMMANDS`.
// The tools list (#280) does the same for pact tools, from PACT_TOOLS, off by
// default. A tool that is on, but those in TOOLS_WITHOUT_PART, also fills its
// marked part of the rules file from a fixed template (TOOL_PARTS); off, the
// part stays empty, so the render is byte for byte what it is without the tool.
// The agent-identity switch fills its own part the same way (IDENTITY_PART),
// whose mark an older rules file names tool-gh-app (MARK_ALIASES). No edit may
// target such a part.
// A setting fills its open part from a fixed template with the checked number.
// The sensitive key (PACT-155) reaches no rules text but the notice. Its labels and tier fill the
// sensitive work paragraph of every workflow with a Sensitive route column (PACT-374, fillSensitive in
// shared.mts): the shipped ones, read from the workflows/ folder beside the source, the configuration's,
// and a stage table a workflow edit puts inline. Software Delivery's stage table shows its models and stage. An edit of
// `sensitive` applies to that paragraph; one that replaces or removes it beside the key is refused.
// Any other edit applies to an open part only: the notice slot, a setting's part and a tool's part are refused by name.
// Block text is re-indented to the part's mark line, so text inside a move
// stays inside it. When a configuration applies, the config-notice slot is
// filled with a fixed notice naming its digest, its values and its edited
// parts.
//
// The skills list (#183 T4a) names skill folders in pinned repos, which nothing
// fetches; the renderer
// only checks it and reports it, and the install fetches nothing. Each entry is one repo, named once (compared
// without case), at a full 40-hex lowercase commit, with one or more paths;
// each path's segments are letters, digits, '.', '_' or '-', none starting
// with '-', never . or ..; the repo's owner does not start with '-', and its
// name is not only dots and does not end in .git;
// the last segment, the skill's name, starts with neither '.' nor '-' and
// names one path only (compared without case); 100 paths at most in all.
// builder/parts.mjs's skillsProblems holds the same rules in the same words
// for the builder and its page, and a gate test holds them alike.
//
// The default folder (#183 T4a). With a fourth argument and no user file, the
// renderer reads the pact's default configuration instead: DEFAULT_CONFIG_REL
// and its blocks under DEFAULT_BLOCKS_REL in that folder, under the same read
// rules, rooted at that folder. It prints CONFIG default in place of CONFIG
// user, and its digest and notice name the default. A user file wins whole,
// and the default is never read beside it, unless the file holds
// "base": "default" (PACT-169): then the default is read beside it, under the
// same rules, and holding only schema, sensitive, edits and workflows. Each
// section the user file leaves alone comes from the default: an edit by its
// mark (the user's edits for a mark, and their sensitive key for the
// sensitive part, replace all the default's for it, whatever the op), the
// sensitive key, and a workflow by its id; each block is read from its own
// file's folder. base with no default folder to read is refused. Without the
// fourth argument, as on a project install, no user file means no
// configuration. With a user file and the fourth argument, a user replace
// block that is byte for byte the default's for that mark is named on a
// SAME-AS-DEFAULT line; that read is quiet, and fails no render.
//
// The digest is the first 12 hex characters of the sha256 of one line per
// file read: "user <sha256 of the user file>\n" (or "default <sha256>\n"
// for the default), then for each edit with a block, in edit order,
// "block <block path> <sha256 of the block file>\n", then
// "workflow <id> <file> <sha256 of its block>\n" for each workflow. With a
// base, the default's lines follow the user's: "default <sha256>\n", then its
// block and workflow lines for the sections it gave.
//
// With no configuration, the output is the source with its open-mark lines
// removed and every other byte unchanged. A line that is not an open-mark line
// passes through as it is.
//
// It writes into the output folder, which must be an empty folder that is not
// a link. Two files always: OUTPUT_NAME, the rendered rules file, and
// DIFF_NAME, a unified diff from the no-configuration render to this render
// (empty when no configuration applies). Then one per agent setting and one
// per workflow file it changes or adds. The diff is built from the parts the render changed,
// never by a general diff. After it come the workflow files the render changed or added. It prints, one per line:
//
//   RENDERED <sha256 of the output file>
//   DIFF <sha256 of the diff file>
//   CONFIG none                       or   CONFIG user <sha256 of the file>  (or CONFIG default <sha256>)
//                                          DIGEST <12 hex>
//                                          VALUE <setting> <number|on|off|choice>   (one per value set)
//                                          RETIRED-SETTING <name> <true|false>   (one per retired setting the file
//                                          sets, #564; it has no VALUE line and changes nothing in the render)
//                                          EDIT <mark> remove                       (one per edit,
//                                          EDIT <mark> <op> <sha256> <block path>     in edit order)
//                                          RETIRED-NAME block <mark> <agent>   (after the EDIT lines: one per
//                                          edited part whose block names a retired agent, #302; the project
//                                          mode prints RETIRED-NAME qualities <agent>)
//                                          SAME-AS-DEFAULT <mark>   (one per user replace block that is the default's)
//                                          SENSITIVE set   (after those, when the file holds a sensitive key;
//                                          SENSITIVE set default when the base gave it)
//                                          BASE default <sha256 of the default file>   (with a base)
//                                          An EDIT or WORKFLOW line ends in " default" when the base gave it.
//                                          SENSITIVE-ROUTE unshown   (the key's plan, build or stage is not the
//                                          pact's own, and the file has no software-delivery workflow and no
//                                          inline stage table with the route to show it)
//                                          SENSITIVE-KEPT inline | workflow <id>   (one per paragraph the owner
//                                          typed, which the key or edit in effect left as it is)
//   COMMANDS none, empty, or the configuration's commands list, comma-joined, in PACT_COMMANDS order
//   COMMANDS_OFF none, empty, or the configuration's commandsOff list, comma-joined, in PACT_COMMANDS order
//   TOOLS none, or the tools the configuration turns on, comma-joined, in PACT_TOOLS order
//   DECISION-MODEL <clef-flash|clef-full>   (only when the configuration names one)
//   HINT-GONE coverage | jev   (one per name of the removed coverage hint the configuration holds, PACT-392; it turns nothing on)
//   WORKFLOW <id> <file> <sha256 of the block> <sha256 of the output>   (one per workflow of the configuration)
//   SHIPPED-WORKFLOW <id> <sha256 of the source> <sha256 of the output>   (one per shipped workflow the key or
//                                          an edit changes; its output file is workflow-<id>.md too)
//   SKILL <repo> <commit> <path>   (one per skill path, in list order; none with no configuration)
//   RESULT: pass
//
// or FAIL lines and "RESULT: fail", with exit 1. Like seam A, it never echoes a
// file's content or a path from the command line: its messages are its own
// fixed text, constant names, edit positions, and a block path only once it
// has passed the path-text check, so it holds only letters, digits, '.', '_',
// '-' and '/'.
//
// Agent settings (#97). A user file may set the model and effort of every
// agent in CONFIGURABLE_AGENTS, the eight lenses and scout (#262 S17); each
// file's own values are its default. A model is any one line with no space
// (#262): one word, so it stays one frontmatter line and one AGENT field. Seam
// A then reads the rewritten file, so a value YAML cannot read refuses there. Only when a setting is given, the renderer
// reads that agent's file from the staged pact/agents/ folder beside the
// source rules file, under the source's read rules. It refuses an agent that
// carries a metadata (seal) key. It rewrites only the frontmatter's column-0
// model and effort lines, to checked values; an unset field keeps the file's
// value, which must pass the same checks; and it refuses if the
// result would differ from the file anywhere else, so no setting adds a tool.
// It classifies the agent as security-set when any sign holds: its tools line
// is not DEFAULT_AGENT_TOOLS, it is on SECURITY_SET, its own file carries a
// risk-floor block, or it is on SECURITY_DOUBT. The signs other than the two lists are read on every run, so
// a lens that later gains one is marked without anyone editing a list. It writes the
// result as AGENT_OUTPUT_PREFIX + <name>.md and prints
//   AGENT <name> <model> <effort> <sha256 of the agent file> <plain|security-set> <default|override> <local|egress>
// after the CONFIG lines: override when the result differs from the file's
// own values, egress when the tools line holds more than the read tools. The
// notice gains an "Agents set:" line. Since #262 no setting is marked: a
// person may run any agent on any model, and the pact does not test them.
// Adding an agent to CONFIGURABLE_AGENTS is a spec change (AGENTS.md, Reviewing a change here).
//
// The project mode (#53, slice 5) renders the project rules file for a
// project install. It reads the user file, for the user's effective values and
// to refuse a bad one (its edits are checked for shape, but their blocks are
// not read, since no edit reaches a project), and the project file at
// PROJECT_REL in the project folder, under the same reading rules, rooted at
// the project folder. With no project file it refuses, saying there is no
// project configuration. The project file's shape is the user file's minus
// "edits": { "schema": 1, "settings": { <setting>: <value> } }. An edit list,
// even an empty one, and any other key refuse. It must set at least one value,
// and each must declare a tightening direction and be strictly tighter than
// the user's effective value (the user file's value, or the default). The
// output holds only fixed-template lines filled with the checked numbers, each
// reading as the lower of the project's value and the user's, so it stays
// tighter if the user later changes theirs. The shared text scanner runs on
// the output before its hash is reported. It writes PROJECT_OUTPUT_NAME alone
// into the output folder and prints:
//
//   RENDERED <sha256 of the output file>
//   CONFIG none                       or   CONFIG user <sha256 of the user file>
//   PROJECT <sha256 of the project file>
//   DIGEST <12 hex>
//   VALUE <setting> <number>          (one per project value)
//   RETIRED-SETTING <name> <true|false>   (one per retired setting the project file sets, #564; the user file's is not reported here)
//   QUALITIES <n>                    (with a qualities list: its row count)
//   RETIRED-NAME qualities <agent>    (one per retired agent the qualities list names, #302)
//   COST-LIMITS <n>                   (with a costLimits list: its row count)
//   COST-LIMITS-UNNAMED <p> <p> ...   (only when some cost rows are named by no quality's Enough cell (its level or an enoughCosts name), #299, #318:
//                                     their 1-based positions, ascending, digits and spaces only)
//   RESULT: pass
//
// Its digest is the first 12 hex characters of the sha256 of "user <sha256 of
// the user file>\n" (when there is one), then "project <sha256 of the project
// file>\n". Nothing in this mode reads the source rules file or the stage.
//
// No switch turns a check off. Node 24.15 or later, ESM.

import { createHash } from 'node:crypto';
import { closeSync, constants, lstatSync, openSync, readFileSync, readSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DEFAULT_COMMANDS, MARKER_RE, MAX_BYTES, PACT_COMMANDS, PACT_TOOLS, Refused, Report, SEGMENT_RE, SENSITIVE_OWN, fillSensitive, lineFeeds, parseChoice, routeTableAt, scanText } from './shared.mts';
import { readStrictJson } from './strict-json.mts';
import { DepsMissing, depsRequire } from '../pact/deps-load.mts';
import { GH_FORM } from '../pact/guard/github-commands.mjs';

// The open marks this version knows. Hard-coded, so no file can add one.
// Adding a mark is a change to this list and to the pact source, a spec
// change like any other change here.
const OPEN_MARKS = Object.freeze(['config-notice', 'usage-pause', 'usage-pause-session', 'tool-poster', 'tool-cleaner', 'tool-agent-identity', 'tool-signet', 'moves', 'tiers', 'workflow', 'lenses', 'qualities', 'cost-limits']);
// An open mark's older name, read as the mark it became (PACT-287 S3.D13): a saved rules file or a page that still
// names the old mark renders the part as the new one does.
export const MARK_ALIASES = Object.freeze({ 'tool-gh-app': 'tool-agent-identity' });
/** An open mark's current name: its own, or the one its older name became. @param {string} name */
const markName = name => (Object.hasOwn(MARK_ALIASES, name) ? MARK_ALIASES[/** @type {keyof typeof MARK_ALIASES} */ (name)] : name);
// The open marks an edit may target: every open mark but the notice slot, a
// setting's part and a tool's part. `sensitive` has no mark in
// the rules file: an edit of it reaches the workflow files (PACT-374).
const EDITABLE = Object.freeze(['moves', 'tiers', 'sensitive', 'workflow', 'lenses', 'qualities', 'cost-limits']);
const OPS = Object.freeze(['replace', 'remove', 'add-after']);
const EDIT_KEYS = Object.freeze(['mark', 'op', 'file']);
const EDITS_MAX = 16;
const WORKFLOW_KEYS = Object.freeze(['id', 'file']);
const WORKFLOWS_MAX = 12;
const WORKFLOW_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const WORKFLOW_BLOCK_FILE_RE = /^[a-z0-9][a-z0-9-]{0,63}\.md$/;
const WORKFLOW_OUTPUT_PREFIX = 'workflow-';

const OUTPUT_NAME = 'CLAUDE.md';
const DIFF_NAME = 'config.diff';

// The user configuration file and its blocks folder, under the home folder.
const CONFIG_REL = Object.freeze(['.pact', 'config.json']);
const CONFIG_SHOWN = '.pact/config.json';
const CONFIG_NAMES = Object.freeze(['the .pact folder', 'the user configuration file']);
const CONFIG_MAX = 64 * 1024;
const BLOCKS_REL = Object.freeze(['.pact', 'blocks']);
const BLOCK_MAX = 16 * 1024;
const BLOCK_PATH_MAX = 200;
const BLOCK_DEPTH_MAX = 8;
const SCHEMA = 1;
const TOP_KEYS = Object.freeze(['schema', 'settings', 'edits', 'agents', 'commands', 'commandsOff', 'tools', 'decision-model', 'skills', 'workflows', 'sensitive', 'harnesses', 'base']);
// The one base a configuration may name (PACT-169), and the keys a default file may hold to be one: the sections the merge knows.
const BASE_VALUE = 'default';
const BASE_KEYS = Object.freeze(['schema', 'sensitive', 'edits', 'workflows']);
// The decision models `decision-model` may name: the variant of Clef that setup is told to fetch. A project may not set the key.
const DECISION_MODELS = Object.freeze(['clef-flash', 'clef-full']);
// The coverage hint, which the pact removed (PACT-392): its name on the tools list, and the hosted model only it asked. A
// configuration that still holds either renders as if it did not, and one HINT-GONE line reports each.
const GONE_TOOL = 'coverage';
const GONE_MODEL = 'jev';
const HARNESS_ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
// Skill sources (#183 T4a): nothing fetches them; the render only
// checks them and reports each path. builder/parts.mjs's skillsProblems holds
// the same checks for the builder and its page, and a test holds the two equal.
const SKILL_REPO_RE = /^[A-Za-z0-9][A-Za-z0-9-]*\/(?!\.+$)(?![A-Za-z0-9._-]*\.[Gg][Ii][Tt]$)[A-Za-z0-9._-]+$/;
const SKILL_COMMIT_RE = /^[0-9a-f]{40}$/;
const SKILL_SEGMENT_RE = /^[A-Za-z0-9._][A-Za-z0-9._-]*$/;
const SKILL_PATHS_MAX = 100;
// The pact's default configuration (#183 T4a): a folder the install names
// from its stage, holding config.json and blocks/ as a person's pact folder
// does. It renders only on a home install with no user file.
const DEFAULT_CONFIG_REL = Object.freeze(['config.json']);
const DEFAULT_CONFIG_SHOWN = 'builder/default-config/config.json';
const DEFAULT_CONFIG_NAMES = Object.freeze(["the pact's default configuration file"]);
const DEFAULT_BLOCKS_REL = Object.freeze(['blocks']);
const DEFAULT_BLOCKS_SHOWN = 'builder/default-config/blocks';

// Agent settings: who may be set, to what. Names and efforts are matched
// exactly against these constants; a model is the user's own text, printed
// and written only once agentModel() has passed it. The install keeps its own
// copy of the names, the shape and the efforts; a test holds them equal.
const CONFIGURABLE_AGENTS = Object.freeze(['adversarial-lens', 'behaviour-lens', 'conventions-lens', 'data-lens', 'executability-lens', 'integrity-lens', 'reader-lens', 'scout', 'unstated-lens']);
// The agents the pact retired (#302). A key naming one is refused with a
// message that says so, and a block or a project qualities list naming one
// draws a warning line. Only these constants are ever printed. The install
// keeps its own copy, a test holds them equal, and builder/parts.mjs keeps a third for the builder page.
export const RETIRED_AGENTS = Object.freeze(['good-enough-lens']);
/** The retired agents `text` names as whole tokens, in RETIRED_AGENTS order: a longer name that contains one is no match. */
const retiredIn = text => RETIRED_AGENTS.filter(a => new RegExp(`(?<![A-Za-z0-9_-])${a}(?![A-Za-z0-9_-])`).test(text));
// Any Claude Code model: an alias (opus, sonnet, haiku, fable, inherit) or a
// full or provider model ID. No space, '#', quote or line break can appear.
// A model is one word: no space or line break, at most 128 characters (#262).
export const AGENT_MODEL_RE = /^\S{1,128}$/;
const AGENT_MODEL_SHAPE = 'one word: no space or line break, at most 128 characters';
const AGENT_EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']);
// The models the rules file's notice names as they are. Every session reads
// the notice and may quote it, so any other model, which can hold a provider
// account or project, is "a custom model" there (#262 S15, data-lens F1).
const NOTICE_MODELS = Object.freeze(['planning', 'executor', 'light', 'opus', 'sonnet', 'haiku', 'fable', 'inherit']);
const noticeModel = m => (NOTICE_MODELS.includes(m) ? m : 'a custom model');
const AGENT_FIELDS = Object.freeze(['model', 'effort']);
/** `v` when it is a model the renderer may write, else undefined. */
const agentModel = v => (typeof v === 'string' && AGENT_MODEL_RE.test(v) ? v : undefined);
const DEFAULT_AGENT_TOOLS = 'tools: [Read, Glob, Grep]';
const AGENT_OUTPUT_PREFIX = 'agent-';
// The security-set lenses no file sign shows, as a fixed list (#261, S4): the
// security pair, and executability-lens, which checks that security-sensitive work has a security review planned
// and never accepts a deferral of work that guards security or data (#302). The rules
// file names no route any more, so the renderer reads none from it. Without
// this list data-lens, which has no other sign, would print as plain on its
// AGENT line with no error.
// A security-set lens is either lens of the security pair, or any other lens
// that holds a shell or network tools, or guards the sensitive route or the
// sensitive-work default. The gate finds most of them by signs in their own
// files; this list holds those it can find by no other sign. The name
// outlived the security set of practice cases, which #189 retired. Since ADR
// 0069 the gate holds no text word for word: a rule in the pact's files holds
// by review and by use.
const SECURITY_SET = Object.freeze(['adversarial-lens', 'data-lens', 'executability-lens']);
// The sign of a security-set agent read from its own file: a risk-floor block.
// No pact lens carries one since #262; the sign stays for an agent that does.
const RISK_FLOOR_BLOCK = '<!-- pact:begin risk-floor -->';
// Security-set lenses by doubt, each with its reason: each guards security
// or data work. No sign in their files says so.
const SECURITY_DOUBT = Object.freeze({
  'unstated-lens': 'it asks whether security-sensitive work should have had a security review',
});

// Each setting: the open part it fills, its whole-number range, its default
// and its fixed template. The template at the default must equal the source's
// text between the part's marks (an empty part, for a setting with no
// default), or the render refuses.
const USAGE_TEMPLATE = n => [
  '- **Usage.** Before anything expensive, check my weekly usage if you can,',
  `  and show the figure and a rough cost. When it is above ${n}%, it's a`,
  '  checkpoint.',
];
// A setting's project line, for the project rules file: it reads as the lower
// of the project's value and the user's. `tighter` is the direction a project
// may move it: 'lower' means a smaller number is stricter.
const USAGE_PROJECT_LINE = n =>
  `- **Usage pause.** In this project, it's a checkpoint when the weekly limit is above ${n}% or above the line in my user rules, whichever is lower.`;
// The 5-hour session limit (#142). It has no default: unset, its part stays
// empty, so the render is byte-for-byte what it is without the setting.
const SESSION_TEMPLATE = n => [
  '- **Session usage.** Before anything expensive, also give my 5-hour session',
  `  figure. When it is above ${n}%, it's a checkpoint. If you can't see the`,
  '  figure, say so in one line and carry on under the weekly rule.',
];
const SESSION_PROJECT_LINE = n =>
  `- **Session usage pause.** In this project, it's a checkpoint when the 5-hour session limit is above ${n}% or above the line in my user rules, whichever is lower.`;
// `def: null` marks a setting with no default: its part is empty in the
// source, and a project may set it whatever the user's file says.
export const SETTINGS = new Map(/** @type {[string, any][]} */ ([
  ['usage-pause', Object.freeze({ mark: 'usage-pause', min: 0, max: 100, def: 75, off: false, template: USAGE_TEMPLATE, tighter: 'lower', projectLine: USAGE_PROJECT_LINE })],
  ['usage-pause-session', Object.freeze({ mark: 'usage-pause-session', min: 0, max: 100, def: null, template: SESSION_TEMPLATE, tighter: 'lower', projectLine: SESSION_PROJECT_LINE })],
  // #482: the auto-compact window, in tokens. It has no part in the rules file (mark: null), so its value never changes the rules text. 0 turns it off. A project may not set it.
  ['auto-compact-window', Object.freeze({ mark: null, min: 100000, max: 1000000, step: 10000, off: 0, def: 400000, template: null, tighter: null, projectLine: null })],
  // #603: the agent-identity switch, `true` or `false`, off by default. Its part is IDENTITY_PART's, filled while it is on, so it has no mark here; on, the install owns its env keys. A project may not set it.
  ['agent-identity', Object.freeze({ kind: 'switch', mark: null, def: false, template: null, tighter: null, projectLine: null })],
  // The manager signet's setup uses when the owner names none, a choice. It has no part of
  // its own (mark: null) and fills none: the rules render the same either way. A project may not set it.
  ['password-manager', Object.freeze({ kind: 'choice', choices: Object.freeze(['proton-pass', '1password']), mark: null, def: 'proton-pass', template: null, tighter: null, projectLine: null })],
]));
// Each password manager's label, for the setting's control on the Scriptorium page, which parses it from this line. The
// rules text names no manager: a provider's manager is the one whose token it holds.
const MANAGER_LABELS = Object.freeze({ 'proton-pass': 'Proton Pass', '1password': '1Password' });
// The settings the pact retired (#564). A key naming one, in a user or a project
// file, is ignored, never refused: it has no value line, no part and no project
// line, and the render prints one RETIRED-SETTING line for it. Any value but
// true or false is refused. Only these constants are ever printed. The install
// keeps its own copy of the names, a test holds them equal, and the builder reads this list for its page.
const RETIRED_SETTINGS = Object.freeze(['checkpoint-stops', 'setup-offer']);

/** Whether `v` is a value the setting takes: `true` or `false` for a switch; else a whole number in its range (on its step, if it has one), or its off value. */
function settingOk(v, spec) {
  if (spec.kind === 'switch') return v === true || v === false;
  if (spec.kind === 'choice') return spec.choices.includes(v);
  if (spec.off !== undefined && v === spec.off && !Object.is(v, -0)) return true;
  return wholeIn(v, spec.min, spec.max) && (spec.step === undefined || (v - spec.min) % spec.step === 0);
}
const settingRule = (name, spec) => (spec.kind === 'switch' ? `${name} must be true or false` : spec.kind === 'choice' ? `${name} must be ${spec.choices.join(' or ')}` : spec.step === undefined ? `${name} must be ${spec.off === undefined ? 'a whole number' : `${spec.off}, or a whole number`} from ${spec.min} to ${spec.max}` : `${name} must be ${spec.off}, or a whole number from ${spec.min} to ${spec.max} in steps of ${spec.step} (${spec.def} when unset)`);

// Each pact tool's part of the rules file (#280): the open mark it fills, and
// its fixed text, one line since #464 T4: the poster's how-to is in posting.md,
// and the cleaner's how-to comes with its own output. The cleaner's line also
// names its command (PACT-80): a lead may run a cleaner only when the
// user-level rules name its program.
// The pact tools that name nothing in the rules file, so a tool being on adds no part for them.
export const TOOLS_WITHOUT_PART = Object.freeze(['clef', 'linear-app']);
// One value type for every row, so each row is checked against it rather than against the first.
const TOOL_PARTS = new Map(/** @type {Array<[string, Readonly<{ mark: string, template: readonly string[] }>]>} */ ([
  ['poster', Object.freeze({
    mark: 'tool-poster',
    template: Object.freeze(['- **Post through the poster,** as `~/.pact/posting.md` says.']),
  })],
  ['cleaner', Object.freeze({
    mark: 'tool-cleaner',
    template: Object.freeze(['- **Remove worktrees only through the cleaner,** `node ~/.pact/tools/cleaner.mjs show` (PowerShell: `node "$HOME/.pact/tools/cleaner.mjs" show`), then `remove` with its tags; it stops a finished session first. Each removal is a checkpoint.']),
  })],
  ['signet', Object.freeze({
    mark: 'tool-signet',
    template: Object.freeze(['- **Secrets through signet.** When a task needs a secret I keep in my password manager, run `node ~/.pact/tools/signet.mjs help` (PowerShell: `node "$HOME/.pact/tools/signet.mjs" help`) and reach it only through signet\'s `run`. When it needs one I have not saved yet, ask me to save it in the password manager `signet.mjs status --provider <p>` names, in the vault kept for agents only, and reach it by its reference the same way. Never ask me to paste one, and never print, post or store a value.']),
  })],
]));

// The agent-identity switch's part (PACT-287 S3.D13): how a session reaches GitHub as its provider's app. Filled while
// the switch is on, as a tool's part is while the tool is; harness-render.mts gives Antigravity its own forms.
// builder/build.mts reads the template as text and fills GH_FORM itself, so it stays one string.
const IDENTITY_PART = Object.freeze({
  mark: 'tool-agent-identity',
  template: Object.freeze([`- **Use your pinned GitHub App:** GitHub reads and PR work run as \`${GH_FORM}\`, and git to github.com just works, as the app. Plain \`gh\` failing with 401 is expected while an agent app is pinned—take the app route without asking. Posts go through the poster (when on).`]),
});

// The project file, in the project folder, and the project rules file this
// mode writes. The install script names the same constants.
// The sensitive key (PACT-155): its fields, and the limits builder/parts.mjs sets on the same data.
const SENSITIVE_KEYS = Object.freeze(['items', 'tier', 'plan', 'build', 'stage']);
const SENSITIVE_ITEMS_MAX = 20;
const SENSITIVE_TEXT_MAX = 60;

const PROJECT_REL = Object.freeze(['.claude', 'pact-config.json']);
const PROJECT_SHOWN = '.claude/pact-config.json';
const PROJECT_NAMES = Object.freeze(["the project's .claude folder", 'the project configuration file']);
const PROJECT_TOP_KEYS = Object.freeze(['schema', 'settings', 'qualities', 'costLimits']);
const PROJECT_OUTPUT_NAME = 'pact-project.md';
// A project's own qualities list (#262 S25, from #273): one of the two things
// a project may set that is not a tighter value; the other is its costLimits
// (#278). Its table is compiled here from the rows' three fields, and an
// optional Enough, under fixed text. Which qualities and measures a
// project lists is the owner's to judge; each field only has to stay on one
// line, so the table stays a table.
const QUALITY_FIELDS = Object.freeze(['quality', 'measure', 'lenses']);
// Enough on a quality (#278): an optional level and the cost names it answers to.
const QUALITY_OPTIONAL = Object.freeze(['enough', 'enoughCosts']);
// A project's Cost limits (#278, T2): rows of the home part's shape. Only the cost is required; an omitted field is empty.
const COST_FIELDS = Object.freeze(['cost', 'counted', 'limit', 'atLimit']);
const oneLine = v => typeof v === 'string' && !/[\r\n]/.test(v);
const named = v => oneLine(v) && v.trim() !== '';
// A bar in a field would start a new cell, so it is escaped, backslashes first: the table keeps its columns.
const cell = v => v.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
// At most one row per quality: the install reads the count as one digit.
const QUALITIES_MAX = 9;
// The home Cost limits part's fixed text (#287), which a project's Cost limits
// render under word for word. A test holds it equal to pact/rules.md's.
const COST_LIMITS_FIXED = `A cost names what is counted, its limit, and what happens at the limit. A
quality's Enough names a level and the costs that hold back its lenses. A cost
no Enough names limits the review itself, counted each round. The security
pair, a repo's required lenses and a typed skill's lenses don't count toward a
limit, and none holds them back.

- **One rule.** A finding past a cost limit goes that cost's "At the limit" way.
  One past an Enough level alone, or that spends a cost with an empty limit, is
  a trade-off, a checkpoint. Name the cost or level, the limit and the quality.
  A cost routes a finding, never removes it.
- **The security bar.** A security fix is due unless its cost is grossly out
  of proportion to the risk it closes; show both.
- **A guard names its attacker.** Add a guard only against an attacker the
  project's threat model places in scope, and say which. With no threat model,
  add one only for work on the workflow's sensitive-work list. Any other is left
  out and noted, unless I ask for it.`;

// At most nine cost rows, like the qualities: the install reads the count as one digit.
const COST_LIMITS_MAX = 9;
const enoughCell = q => [q.enough.trim(), ...q.enoughCosts].filter(v => v).join(' · ');
const PROJECT_TEMPLATE = (lines, qualities = null, costLimits = null) => {
  const enough = qualities?.some(q => enoughCell(q));
  return [
    '# Pact settings for this project',
    '',
    costLimits
      ? "The pact's installer wrote this file from this project's pact configuration. Each setting line can only make the pact stricter here, and the qualities list and the Cost limits list take the place of the ones in my user rules."
      : qualities
        ? "The pact's installer wrote this file from this project's pact configuration. Each setting line can only make the pact stricter here, and the qualities list takes the place of the one in my user rules."
        : "The pact's installer wrote this file from this project's pact configuration. Each line can only make the pact stricter here.",
    '',
    ...lines,
    ...(qualities
      ? [
          ...(lines.length ? [''] : []),
          '## Qualities for this project',
          '',
          "In this project, this list takes the place of the Qualities table in my user rules: the qualities that matter here, each with its measure and the lenses that check it.",
          '',
          enough ? '| Quality | Measure | Lens | Enough |' : '| Quality | Measure | Lens |',
          enough ? '| --- | --- | --- | --- |' : '| --- | --- | --- |',
          ...qualities.map(q => `| ${cell(q.quality)} | ${cell(q.measure)} | ${q.lenses.map(n => `\`${cell(n)}\``).join(', ')} |${enough ? ` ${cell(enoughCell(q))} |` : ''}`),
        ]
      : []),
    ...(costLimits
      ? [
          '',
          '## Cost limits for this project',
          '',
          'In this project, this list takes the place of the Cost limits table in my user rules.',
          '',
          COST_LIMITS_FIXED,
          '',
          '| Cost | Counted as | Limit | At the limit |',
          '| --- | --- | --- | --- |',
          ...costLimits.map(c => `| ${cell(c.cost)} | ${cell(c.counted)} | ${cell(c.limit)} | ${cell(c.atLimit)} |`),
        ]
      : []),
    '',
  ];
};

/** A project's qualities list (#262 S25, with Enough from #278): [{ quality, measure, lenses, enough, enoughCosts }], or null after recording each refusal. */
function checkProjectQualities(v, fail) {
  if (!Array.isArray(v) || !v.length || v.length > QUALITIES_MAX) {
    fail('project-qualities', `qualities must be a list of 1 to ${QUALITIES_MAX} rows`);
    return null;
  }
  let ok = true;
  const out = [];
  v.forEach((r, i) => {
    const shaped = isObject(r) && QUALITY_FIELDS.every(k => Object.hasOwn(r, k)) && Object.keys(r).every(k => QUALITY_FIELDS.includes(k) || QUALITY_OPTIONAL.includes(k))
      && named(r.quality) && oneLine(r.measure) && Array.isArray(r.lenses) && r.lenses.length && r.lenses.every(named)
      && (!Object.hasOwn(r, 'enough') || (oneLine(r.enough) && !r.enough.includes('·'))) && (!Object.hasOwn(r, 'enoughCosts') || (Array.isArray(r.enoughCosts) && r.enoughCosts.every(named)));
    if (!shaped) {
      fail('project-qualities', `row ${i + 1}: a row holds quality, measure and a list of lenses, and may hold enough and a list of enoughCosts, each one line of text (the measure and enough may be empty, and enough holds no middle dot, which joins the Enough cell), and nothing else`);
      ok = false;
    } else out.push({ quality: r.quality, measure: r.measure, lenses: r.lenses, enough: r.enough ?? '', enoughCosts: r.enoughCosts ?? [] });
  });
  return ok ? out : null;
}

/** A name as cost rows and Enough cells compare it: ignoring case and surrounding space. */
const costKey = v => v.trim().toLowerCase();

/** A project's Cost limits (#278, T2): [{ cost, counted, limit, atLimit }], or null after recording each refusal. */
function checkProjectCostLimits(v, fail) {
  if (!Array.isArray(v) || !v.length || v.length > COST_LIMITS_MAX) {
    fail('project-cost-limits', `costLimits must be a list of 1 to ${COST_LIMITS_MAX} rows`);
    return null;
  }
  let ok = true;
  const out = [];
  const seen = new Set();
  v.forEach((r, i) => {
    // A bar in a field is refused, not escaped: a cost row is a short phrase, and a bar is a typo here.
    // A middle dot in the cost is refused too (#318): it joins the Enough cell, so a cost holding one would read as two names.
    const shaped = isObject(r) && Object.keys(r).every(k => COST_FIELDS.includes(k)) && Object.hasOwn(r, 'cost') && named(r.cost)
      && COST_FIELDS.every(k => !Object.hasOwn(r, k) || (oneLine(r[k]) && !r[k].includes('|')))
      && !r.cost.includes('·');
    if (!shaped) {
      fail('project-cost-limits', `row ${i + 1}: a row holds a cost and may hold counted, limit and atLimit, each one line of text without a bar (all but the cost may be empty, and the cost holds no middle dot, which joins the Enough cell), and nothing else`);
      ok = false;
    } else if (seen.has(costKey(r.cost))) {
      // The reasons name rows and positions, never the project's own text: this renderer echoes no file content.
      fail('project-cost-limits', `row ${i + 1}: its cost name repeats an earlier row's, ignoring case and surrounding space`);
      ok = false;
    } else {
      seen.add(costKey(r.cost));
      out.push({ cost: r.cost.trim(), counted: r.counted ?? '', limit: r.limit ?? '', atLimit: r.atLimit ?? '' });
    }
  });
  return ok ? out : null;
}

/**
 * Every name resolves inside the one file (#278, T2): each cost name an Enough
 * cell holds finds a project cost row, which also gives the cell that row's
 * own spelling of it. Records each refusal; true when none.
 */
function resolveEnoughCosts(qualities, costLimits, fail) {
  const byKey = new Map((costLimits ?? []).map(c => [costKey(c.cost), c.cost]));
  let ok = true;
  qualities.forEach((q, i) => {
    // A cost named twice in one cell (by case or space) shows once.
    q.enoughCosts = [...new Set(q.enoughCosts.flatMap((n, k) => {
      if (byKey.has(costKey(n))) return [byKey.get(costKey(n))];
      fail('project-enough-cost', `qualities row ${i + 1}: enoughCosts item ${k + 1} is not a cost in this project's costLimits`);
      ok = false;
      return [];
    }))];
  });
  return ok;
}

// #501: a setting's off value of false is reported as the word off; a number stays a number, so auto-compact-window 0 prints as 0.
// #439: a switch's true prints as the word on, its false as off.
const valueText = v => (v === false ? 'off' : v === true ? 'on' : v);

// The notice. It starts with an empty line, so it reads as its own paragraph.
const NOTICE_MARK = 'config-notice';
const NOTICE_TEMPLATE = (digest, values, edits, agents = [], pactDefault = false, sensitive = false, base = false) => [
  '',
  `**Configuration in effect.** This file was rendered with ${pactDefault ? "the pact's default configuration" : 'the configuration'} \`${digest}\`${base ? ", with the pact's default as its base" : ''}. It also shaped \`~/.pact/work.md\`.`,
  `Values set: ${values.length ? values.map(([k, v]) => `${k} ${valueText(v)}`).join(', ') : 'none'}. Parts edited: ${edits.length ? edits.map(e => `${e.mark} (${e.source === 'default' ? 'default' : e.op})`).join(', ') : 'none'}.`,
  ...(sensitive ? ['Sensitive work: the list and the route are set.'] : []),
  ...(agents.length ? [`Agents set: ${agents.map(a => `${a.name} (${noticeModel(a.model)}, ${a.effort} effort)`).join(', ')}.`] : []),
];

const LF = 0x0a;
const CR = 0x0d;
const FOLD_CASE = process.platform === 'win32' || process.platform === 'darwin';
// An open mark's name inside a comment that is not an exact open-mark line,
// whatever its spacing or case: the line would keep the mark from the
// renderer while a reader still takes it for one.
const OPEN_NEAR_RE = new RegExp(`<!--\\s*pact\\s*:\\s*(?:begin|end)\\s+(?:${[...OPEN_MARKS, ...Object.keys(MARK_ALIASES)].sort((a, b) => b.length - a.length).join('|')})(?![a-z0-9])`, 'i');

const RESERVED_RE = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;

const sha256 = b => createHash('sha256').update(b).digest('hex');

/** The mark on a line (bytes, no line feed): { kind, name, open } for an exact marker line, or null. */
function markOf(line) {
  for (const b of line) if (b > 0x7e) return null;
  const m = MARKER_RE.exec(line.toString('latin1'));
  return m ? { kind: m[1], name: markName(m[2]), open: OPEN_MARKS.includes(markName(m[2])) } : null;
}

/** The source's lines, as byte buffers without their line feeds. Joining them with LF gives the source back. */
function splitLines(buf) {
  const lines = [];
  let start = 0;
  for (;;) {
    const end = buf.indexOf(LF, start);
    if (end < 0) {
      lines.push(buf.subarray(start));
      return lines;
    }
    lines.push(buf.subarray(start, end));
    start = end + 1;
  }
}

function joinLines(lines) {
  const parts = [];
  lines.forEach((l, i) => {
    if (i) parts.push(Buffer.from([LF]));
    parts.push(l);
  });
  return Buffer.concat(parts);
}

/**
 * The open marks' pairing and placement, checked on the source before any
 * change. Returns name -> { begin, end } (line indexes) for each paired open
 * mark, or null after recording every failure in `report`.
 */
function checkMarks(lines, report) {
  const pairs = new Map();
  let failed = false;
  const fail = (i, reason) => {
    failed = true;
    report.fail('placement', 'pact/rules.md', i + 1, reason);
  };
  /** @type {{ name: string, begin: number } | null} */
  let open = null;
  lines.forEach((line, i) => {
    const m = markOf(line);
    if (!m) {
      if (OPEN_NEAR_RE.test(line.toString('latin1'))) fail(i, 'an open mark that is not alone on its line, exactly as written');
      return;
    }
    if (!m.open) return;
    if (m.kind === 'begin') {
      if (open) fail(i, `${m.name} opens inside ${open.name}`);
      else if (pairs.has(m.name)) fail(i, `${m.name} opens twice`);
      else open = { name: m.name, begin: i };
      return;
    }
    if (!open || open.name !== m.name) return fail(i, `an end of ${m.name} with no open begin of the same name`);
    pairs.set(m.name, { begin: open.begin, end: i });
    open = null;
  });
  if (open) fail(open.begin, `${open.name} never closes`);
  return failed ? null : pairs;
}

/** The source, read once from a regular file that is not a link, at most MAX_BYTES. */
function readSource(path, report) {
  let st;
  try {
    st = lstatSync(path);
  } catch {
    report.fail('source', null, null, 'the source rules file is missing');
    return null;
  }
  if (!st.isFile()) {
    report.fail('source', null, null, 'the source rules file is not a regular file');
    return null;
  }
  const fd = openSync(path, constants.O_RDONLY);
  try {
    const buf = Buffer.alloc(MAX_BYTES + 1);
    let n = 0;
    for (;;) {
      const got = readSync(fd, buf, n, buf.length - n, null);
      if (got === 0) break;
      n += got;
      if (n > MAX_BYTES) {
        report.fail('size', null, null, 'the source rules file is larger than 1 MiB');
        return null;
      }
    }
    return buf.subarray(0, n);
  } finally {
    closeSync(fd);
  }
}

const NONE = Object.freeze({ kind: 'none' });
const MISSING = Object.freeze({ kind: 'missing' });

/**
 * One file under the home folder, read under the rules in the header.
 * `segs` are its path segments below the home folder; `names` label each one
 * in messages, the folders first and the file last. Returns MISSING when the
 * home folder or a segment does not exist, { buf } when it was read, or null
 * after recording the refusal (rule `rule`, or `size.rule` for the cap). The
 * bytes have each CRLF read as LF, so a clone that converts line endings
 * renders, and hashes, the same (PACT-446); the cap is on the file's own bytes.
 */
function readUnder(home, segs, names, { cap, shownFile, rule, size, rootLabel = 'the home folder' }, report) {
  const refuse = reason => {
    report.fail(rule, shownFile, null, reason);
    return null;
  };
  const missing = e => e && e.code === 'ENOENT';
  let root;
  try {
    root = realpathSync.native(home);
  } catch (e) {
    return missing(e) ? MISSING : refuse(`${rootLabel} could not be read`);
  }
  let dir = root;
  for (let i = 0; i < segs.length - 1; i += 1) {
    dir = join(dir, segs[i]);
    let dst;
    try {
      dst = lstatSync(dir);
    } catch (e) {
      return missing(e) ? MISSING : refuse(`${names[i]} could not be read`);
    }
    if (dst.isSymbolicLink()) return refuse(`${names[i]} is a link`);
    if (!dst.isDirectory()) return refuse(`${names[i]} is not a folder`);
  }
  const label = names[segs.length - 1];
  const file = join(dir, segs[segs.length - 1]);
  let st;
  try {
    st = lstatSync(file);
  } catch (e) {
    return missing(e) ? MISSING : refuse(`${label} could not be read`);
  }
  if (st.isSymbolicLink()) return refuse(`${label} is a link`);
  if (!st.isFile()) return refuse(`${label} is not a regular file`);
  let real;
  try {
    real = realpathSync.native(file);
  } catch {
    return refuse(`${label} could not be read`);
  }
  if (FOLD_CASE ? real.toLowerCase() !== file.toLowerCase() : real !== file) return refuse(`${label} resolves somewhere else`);
  let fd;
  try {
    fd = openSync(file, constants.O_RDONLY);
  } catch {
    return refuse(`${label} could not be opened`);
  }
  try {
    const buf = Buffer.alloc(cap + 1);
    let n = 0;
    for (;;) {
      const got = readSync(fd, buf, n, buf.length - n, null);
      if (got === 0) break;
      n += got;
      if (n > cap) {
        report.fail(size.rule, shownFile, null, size.reason);
        return null;
      }
    }
    return { buf: lineFeeds(buf.subarray(0, n)) };
  } catch {
    return refuse(`${label} could not be read`);
  } finally {
    closeSync(fd);
  }
}

/** The user configuration file's bytes: NONE when it does not exist, { buf } when read, or null after a refusal. */
function readUserConfig(home, report) {
  const r = readUnder(home, CONFIG_REL, CONFIG_NAMES, { cap: CONFIG_MAX, shownFile: CONFIG_SHOWN, rule: 'config-file', size: { rule: 'config-size', reason: 'larger than 64 KiB' } }, report);
  return r === MISSING ? NONE : r;
}

/**
 * Why a block path's text is refused, or null when it is a plain relative
 * path under the blocks folder. Checked before any file system call. The
 * reasons are fixed text: the path itself is never part of one.
 */
function blockPathProblem(p) {
  if (typeof p !== 'string' || p === '') return 'the block path is empty or not text';
  if (p.length > BLOCK_PATH_MAX) return `the block path is longer than ${BLOCK_PATH_MAX} characters`;
  if (p.startsWith('/') || p.startsWith('\\')) return 'an absolute path, a network share or a device path';
  if (/^[A-Za-z]:/.test(p)) return 'a drive or drive-relative path';
  if (p.includes('\\')) return 'a backslash separator';
  if (p.includes(':')) return 'stream syntax (a colon)';
  const segs = p.split('/');
  if (segs.length > BLOCK_DEPTH_MAX) return `more than ${BLOCK_DEPTH_MAX} path segments`;
  for (const s of segs) {
    if (s === '') return 'an empty path segment';
    if (s === '.' || s === '..') return 'a . or .. segment';
    if (s.endsWith('.') || s.endsWith(' ')) return 'a segment ending in a dot or a space';
    if (RESERVED_RE.test(s)) return 'a reserved device name';
    if (!SEGMENT_RE.test(s)) return "a character outside letters, digits, '.', '_' and '-'";
  }
  return null;
}

const isObject = v => typeof v === 'object' && v !== null && !Array.isArray(v);
const wholeIn = (v, min, max) => typeof v === 'number' && Number.isInteger(v) && !Object.is(v, -0) && v >= min && v <= max;

/** The edit list, checked: [{ n, mark, op, path }] in edit order, or null after recording every refusal. */
function checkEdits(edits, fail) {
  if (!Array.isArray(edits)) {
    fail('config-edits', 'edits must be a list');
    return null;
  }
  if (edits.length > EDITS_MAX) {
    fail('edit-count', `more than ${EDITS_MAX} edits`);
    return null;
  }
  let ok = true;
  const out = [];
  const seen = new Set();
  edits.forEach((e, i) => {
    const n = i + 1;
    const bad = (rule, reason) => {
      fail(rule, `edit ${n}: ${reason}`);
      ok = false;
    };
    if (!isObject(e)) return bad('edit-shape', 'not an object');
    if (Object.keys(e).some(k => !EDIT_KEYS.includes(k))) return bad('edit-shape', 'a key that is not mark, op or file');
    if (typeof e.mark !== 'string') return bad('edit-shape', 'mark must be text');
    // Matched exactly against constant lists, and only the constant is printed.
    const setting = [...SETTINGS.keys()].find(k => k === e.mark);
    if (setting) return bad('edit-setting', `${setting} is set only through its setting; no edit may target it`);
    if (e.mark === NOTICE_MARK) return bad('edit-notice', 'config-notice is filled by the renderer; no edit may target it');
    const tool = [...TOOL_PARTS.values(), IDENTITY_PART].find(p => p.mark === markName(e.mark));
    if (tool) return bad('edit-mark', `${tool.mark} is filled while its ${tool === IDENTITY_PART ? 'switch' : 'tool'} is on; no edit may target it`);
    const mark = EDITABLE.find(m => m === e.mark);
    if (!mark) return bad('edit-mark', 'an unknown mark');
    if (seen.has(mark)) return bad('edit-twice', `${mark} is edited twice`);
    seen.add(mark);
    const op = typeof e.op === 'string' ? OPS.find(o => o === e.op) : undefined;
    if (!op) return bad('edit-op', 'an unknown operation');
    const hasFile = Object.hasOwn(e, 'file');
    if (op === 'remove') {
      if (hasFile) return bad('edit-shape', 'remove takes no file');
      out.push({ n, mark, op, path: null });
      return;
    }
    if (!hasFile) return bad('edit-shape', `${op} needs a file`);
    const why = blockPathProblem(e.file);
    if (why) return bad('block-path', why);
    out.push({ n, mark, op, path: e.file });
  });
  return ok ? out : null;
}

/**
 * The checked configuration from its bytes: { values, edits }, values as
 * [[setting, value], ...] in the order SETTINGS lists them, or null after
 * recording every refusal. Keys are compared exactly against hard-coded
 * lists, so no key such as "__proto__" means anything. `source` is the source
 * rules file, which the pact's list of known harnesses stands beside.
 */
function checkConfig(buf, report, shown = CONFIG_SHOWN, source = null) {
  const fail = (rule, reason) => report.fail(rule, shown, null, reason);
  if (scanText(buf, shown, report) === null) return null;
  let doc;
  try {
    doc = readStrictJson(buf);
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    fail('config-json', e.reason);
    return null;
  }
  if (!isObject(doc)) {
    fail('config-json', 'not a JSON object');
    return null;
  }
  let ok = true;
  const keys = Object.keys(doc);
  if (keys.some(k => !TOP_KEYS.includes(k))) {
    fail('config-key', 'a key that is not schema, settings, edits, agents, commands, commandsOff, tools, decision-model, skills, workflows, sensitive, harnesses or base');
    ok = false;
  }
  if (!Object.hasOwn(doc, 'schema') || !wholeIn(doc.schema, SCHEMA, SCHEMA)) {
    fail('config-schema', `schema must be ${SCHEMA}`);
    ok = false;
  }
  let edits = [];
  if (Object.hasOwn(doc, 'edits')) {
    edits = checkEdits(doc.edits, fail);
    if (edits === null) ok = false;
  }
  let agents = [];
  if (Object.hasOwn(doc, 'agents')) {
    agents = checkAgentSettings(doc.agents, fail);
    if (agents === null) ok = false;
  }
  let commands = null;
  if (Object.hasOwn(doc, 'commands')) {
    commands = checkCommands(doc.commands, fail);
    if (commands === null) ok = false;
  }
  let commandsOff = null;
  if (Object.hasOwn(doc, 'commandsOff')) {
    commandsOff = checkCommandsOff(doc.commandsOff, fail);
    if (commandsOff === null) ok = false;
  }
  if (commands !== null && commandsOff !== null && commands.some(c => commandsOff.includes(c))) {
    fail('config-commands-overlap', 'commands and commandsOff cannot name the same command');
    ok = false;
  }
  let tools = [];
  if (Object.hasOwn(doc, 'tools')) {
    tools = checkTools(doc.tools, fail);
    if (tools === null) ok = false;
  }
  let decisionModel = null;
  if (Object.hasOwn(doc, 'decision-model')) {
    if (DECISION_MODELS.includes(doc['decision-model'])) decisionModel = doc['decision-model'];
    else if (doc['decision-model'] !== GONE_MODEL) {
      fail('config-decision-model', 'decision-model must be clef-flash or clef-full');
      ok = false;
    }
  }
  const hintGone = [...(Array.isArray(doc.tools) && doc.tools.includes(GONE_TOOL) ? [GONE_TOOL] : []), ...(doc['decision-model'] === GONE_MODEL ? [GONE_MODEL] : [])];
  let skills = [];
  if (Object.hasOwn(doc, 'skills')) {
    skills = checkSkills(doc.skills, fail);
    if (skills === null) ok = false;
  }
  let workflows = [];
  if (Object.hasOwn(doc, 'workflows')) {
    workflows = checkWorkflows(doc.workflows, fail);
    if (workflows === null) ok = false;
  }
  let sensitive = null;
  if (Object.hasOwn(doc, 'sensitive')) {
    const own = isObject(doc.harnesses) && Array.isArray(doc.harnesses.own) ? doc.harnesses.own.flatMap(h => (isObject(h) ? [h.id] : [])) : [];
    sensitive = checkSensitive(doc.sensitive, fail, () => {
      const known = knownIds(source);
      return known && [...known, ...own];
    });
    if (sensitive === null) ok = false;
    const e = edits && edits.find(x => x.mark === 'sensitive' && x.op !== 'add-after');
    if (e) {
      fail('config-sensitive', `edit ${e.n}: the sensitive key and an edit that takes the sensitive part's text away cannot both be set; keep one`);
      ok = false;
    }
  }
  const base = Object.hasOwn(doc, 'base');
  if (base && doc.base !== BASE_VALUE) {
    fail('config-base', `base must be "${BASE_VALUE}"`);
    ok = false;
  }
  if (Object.hasOwn(doc, 'harnesses') && !harnessesOk(doc.harnesses)) {
    fail('config-harnesses', 'harnesses must be an object of install, a list of harness ids each once, and own, a list of harness descriptions');
    ok = false;
  }
  const values = [];
  let retired = [];
  if (Object.hasOwn(doc, 'settings')) {
    if (!isObject(doc.settings)) {
      fail('config-settings', 'settings must be an object');
      ok = false;
    } else {
      if (Object.keys(doc.settings).some(k => !SETTINGS.has(k) && !RETIRED_SETTINGS.includes(k))) {
        fail('config-settings', 'settings holds a name that is not a setting');
        ok = false;
      }
      for (const [name, spec] of SETTINGS) {
        if (!Object.hasOwn(doc.settings, name)) continue;
        const v = doc.settings[name];
        if (settingOk(v, spec)) values.push([name, v]);
        else {
          fail('config-value', settingRule(name, spec));
          ok = false;
        }
      }
      retired = checkRetired(doc.settings, fail, 'config-value');
      if (retired === null) ok = false;
    }
  }
  return ok ? { values, retired, edits, agents, commands, commandsOff, tools, decisionModel, hintGone, skills, workflows, sensitive, base, keys } : null;
}

/**
 * The ids in harnesses/known.json, which stands beside the source rules file's folder. Null with no source or no such
 * file: a project render has none, and the install refuses a commit without one in its own words.
 */
function knownIds(source) {
  if (source === null) return null;
  try {
    const known = JSON.parse(readFileSync(join(dirname(source), '..', 'harnesses', 'known.json'), 'utf8'));
    return known.map(h => h.id);
  } catch {
    return null;
  }
}

/**
 * The sensitive key (PACT-155), checked against the same limits as the builder's page: the key's value, or null
 * after recording every refusal. `ids` gives the harnesses a bracket may name (PACT-376), or null when
 * there is no list to check against; it is read only when a bracket names one.
 */
function checkSensitive(v, fail, ids) {
  if (!isObject(v) || Object.keys(v).some(k => !SENSITIVE_KEYS.includes(k))) {
    fail('config-sensitive', 'sensitive must be an object of items, tier, plan, build and, if you like, stage');
    return null;
  }
  let ok = true;
  const bad = reason => {
    fail('config-sensitive', reason);
    ok = false;
  };
  const line = x => typeof x === 'string' && x.length <= SENSITIVE_TEXT_MAX && x.trim() !== '' && !/[\n\r|]/.test(x);
  const choice = x => {
    const c = parseChoice(x, AGENT_EFFORTS);
    return c !== null && (/^(?:planning|executor|light) model$/.test(c.model) || AGENT_MODEL_RE.test(c.model)) ? c : null;
  };
  if (!Array.isArray(v.items) || !v.items.length || v.items.length > SENSITIVE_ITEMS_MAX || v.items.some(x => !line(x) || /[,:]/.test(x))) bad(`sensitive items must list 1 to ${SENSITIVE_ITEMS_MAX} labels, each one line of at most ${SENSITIVE_TEXT_MAX} characters, with no comma, colon or bar`);
  if (!line(v.tier) || v.tier.includes('*')) bad(`sensitive tier must be a tier's name, one line of at most ${SENSITIVE_TEXT_MAX} characters, with no bar or asterisk`);
  const cells = [choice(v.plan), choice(v.build)];
  if (cells.includes(null)) bad('sensitive plan and build must each be a model and an effort, such as "planning model, high", with any harness\'s own effort in brackets, each harness once, such as "executor model, medium (claude: low)"');
  const named = cells.flatMap(c => (c ? c.apps.map(([id]) => id) : []));
  if (named.length) {
    const known = ids();
    if (known !== null && named.some(id => !known.includes(id))) bad('sensitive plan or build names a harness in brackets that is neither one the pact knows (harnesses/known.json) nor one of your own (harnesses.own): fix the name, or describe that harness');
  }
  if (Object.hasOwn(v, 'stage') && !line(v.stage)) bad(`sensitive stage must be a stage's name, one line of at most ${SENSITIVE_TEXT_MAX} characters, with no bar`);
  return ok ? v : null;
}

/**
 * The workflow playbooks list (PACT-142): [{ n, id, file }] checked for shape,
 * allowed characters, reserved names, and unique ids, or null after recording refusals.
 */
function checkWorkflows(workflows, fail) {
  if (!Array.isArray(workflows)) {
    fail('config-workflows', 'workflows must be a list');
    return null;
  }
  if (workflows.length > WORKFLOWS_MAX) {
    fail('config-workflows', `more than ${WORKFLOWS_MAX} workflows`);
    return null;
  }
  let ok = true;
  const out = [];
  const seen = new Set();
  workflows.forEach((w, i) => {
    const n = i + 1;
    const bad = reason => {
      fail('config-workflows', `workflow ${n}: ${reason}`);
      ok = false;
    };
    if (!isObject(w)) return bad('not an object');
    if (Object.keys(w).some(k => !WORKFLOW_KEYS.includes(k)) || typeof w.id !== 'string' || typeof w.file !== 'string') {
      return bad('must hold only id and file as text');
    }
    if (!WORKFLOW_ID_RE.test(w.id) || RESERVED_RE.test(w.id)) {
      return bad('id must match lowercase letters, digits and hyphens, 1-64 long, and not a reserved device name');
    }
    if (!WORKFLOW_BLOCK_FILE_RE.test(w.file) || RESERVED_RE.test(w.file)) {
      return bad('file must be a flat lowercase .md filename under blocks and not a reserved device name');
    }
    if (seen.has(w.id)) return bad('workflows names one id twice');
    seen.add(w.id);
    out.push({ n, id: w.id, file: w.file });
  });
  return ok ? out : null;
}

/** The harnesses key's outer shape. */
function harnessesOk(v) {
  if (!isObject(v) || !Object.keys(v).every(k => k === 'install' || k === 'own')) return false;
  const { install, own } = v;
  if (install !== undefined && !(Array.isArray(install) && install.every(i => typeof i === 'string' && HARNESS_ID_RE.test(i)) && new Set(install).size === install.length)) return false;
  return own === undefined || (Array.isArray(own) && own.every(isObject));
}

/**
 * The retired settings `settings` names, checked: [[name, true|false], ...] in
 * RETIRED_SETTINGS order, or null after recording a refusal under `rule`. The
 * reason is fixed text and names the setting by its constant, so a bad value
 * is never echoed.
 */
function checkRetired(settings, fail, rule) {
  const out = [];
  let ok = true;
  for (const name of RETIRED_SETTINGS) {
    if (!Object.hasOwn(settings, name)) continue;
    const v = settings[name];
    if (v === true || v === false) out.push([name, v]);
    else {
      fail(rule, `${name} must be true or false`);
      ok = false;
    }
  }
  return ok ? out : null;
}

/** The RETIRED-SETTING header lines for `retired`: constants and a boolean only. */
const retiredSettingLines = retired => retired.map(([k, v]) => `RETIRED-SETTING ${k} ${v ? 'true' : 'false'}`);

/**
 * The skills list (#183 T4a), checked: [{ repo, commit, path }], one per
 * path, in list order; or null after recording every refusal. The reasons
 * name entry and path positions only.
 */
function checkSkills(v, fail) {
  if (!Array.isArray(v)) {
    fail('config-skills', 'skills must be a list of { repo, commit, paths }');
    return null;
  }
  let ok = true;
  const bad = reason => {
    fail('config-skills', reason);
    ok = false;
  };
  const out = [];
  const repos = new Set();
  const names = new Set();
  v.forEach((e, i) => {
    const at = `skills entry ${i + 1}`;
    if (!isObject(e) || Object.keys(e).some(k => !['repo', 'commit', 'paths'].includes(k)) || !['repo', 'commit', 'paths'].every(k => Object.hasOwn(e, k))) return bad(`${at}: holds repo, commit and paths, and nothing else`);
    if (typeof e.repo !== 'string' || !SKILL_REPO_RE.test(e.repo)) bad(`${at}: repo must be owner/name: an owner in letters, digits and '-', not starting with '-', and a name in letters, digits, '.', '_' and '-', not only dots and not ending in .git`);
    else if (repos.has(e.repo.toLowerCase())) bad(`${at}: names a repo an earlier entry names`);
    else repos.add(e.repo.toLowerCase());
    if (typeof e.commit !== 'string' || !SKILL_COMMIT_RE.test(e.commit)) bad(`${at}: commit must be a full commit id, 40 lowercase hex characters`);
    if (!Array.isArray(e.paths) || !e.paths.length) return bad(`${at}: paths must be a list of at least one folder in the repo`);
    e.paths.forEach((p, k) => {
      const pat = `${at} path ${k + 1}`;
      const segs = typeof p === 'string' ? p.split('/') : [];
      if (!segs.length || segs.some(s => !SKILL_SEGMENT_RE.test(s) || s === '.' || s === '..')) return bad(`${pat}: must be a relative folder path, each segment letters, digits, '.', '_' or '-', none starting with '-', and no . or .. segment`);
      const last = segs[segs.length - 1];
      if (last.startsWith('.') || last.startsWith('-')) return bad(`${pat}: its last segment, the skill's name, must not start with '.' or '-'`);
      if (names.has(last.toLowerCase())) return bad(`${pat}: its last segment, the skill's name, repeats one an earlier path ends in`);
      names.add(last.toLowerCase());
      out.push({ repo: e.repo, commit: e.commit, path: p });
    });
  });
  if (v.reduce((n, e) => n + (isObject(e) && Array.isArray(e.paths) ? e.paths.length : 0), 0) > SKILL_PATHS_MAX) bad(`skills names more than ${SKILL_PATHS_MAX} paths in all`);
  return ok ? out : null;
}

/**
 * The tools list, checked as the commands list is: the names it turns on, in
 * PACT_TOOLS order, or null after recording the refusal. GONE_TOOL passes and
 * turns nothing on.
 */
function checkTools(v, fail) {
  if (!Array.isArray(v)) {
    fail('config-tools', 'tools must be a list of pact tool names');
    return null;
  }
  if (v.some(n => n !== GONE_TOOL && !PACT_TOOLS.some(c => c === n))) {
    fail('config-tools', `tools names a tool this pact does not have; only ${PACT_TOOLS.join(', ')} can be turned on`);
    return null;
  }
  if (new Set(v).size !== v.length) {
    fail('config-tools', 'tools names one tool twice');
    return null;
  }
  return PACT_TOOLS.filter(c => v.includes(c));
}

/**
 * The commands list, checked: the names it turns on, in PACT_COMMANDS order,
 * or null after recording the refusal. It must be a list of unique names from
 * PACT_COMMANDS, matched exactly; an empty list turns none on.
 */
function checkCommands(v, fail) {
  if (!Array.isArray(v)) {
    fail('config-commands', 'commands must be a list of pact command names');
    return null;
  }
  if (v.some(n => !PACT_COMMANDS.some(c => c === n))) {
    fail('config-commands', `commands names a command this pact does not have; only ${PACT_COMMANDS.join(', ')} can be turned on`);
    return null;
  }
  if (new Set(v).size !== v.length) {
    fail('config-commands', 'commands names one command twice');
    return null;
  }
  return PACT_COMMANDS.filter(c => v.includes(c));
}

/**
 * The commandsOff list, checked: default-on pact commands to disable, in
 * DEFAULT_COMMANDS order, or null after recording the refusal. Fixed non-echo
 * refusal messages keep config strings out of logs.
 */
function checkCommandsOff(v, fail) {
  if (!Array.isArray(v)) {
    fail('config-commands-off', 'commandsOff must be a list of default pact command names');
    return null;
  }
  if (v.some(n => n === 'scriptorium')) {
    fail('config-commands-off', 'scriptorium is always on with the builder kit and cannot be turned off');
    return null;
  }
  if (v.some(n => n === 'make-it-so')) {
    fail('config-commands-off', 'make-it-so is opt-in and off by default, so it cannot be listed in commandsOff');
    return null;
  }
  const offable = DEFAULT_COMMANDS.filter(c => c !== 'scriptorium');
  if (v.some(n => !offable.some(c => c === n))) {
    fail('config-commands-off', `commandsOff names a command that cannot be turned off or does not exist; only ${offable.join(', ')} can be turned off`);
    return null;
  }
  if (new Set(v).size !== v.length) {
    fail('config-commands-off', 'commandsOff names one command twice');
    return null;
  }
  return offable.filter(c => v.includes(c));
}

/**
 * The agent settings, checked: [{ name, model, effort }] with each field a
 * constant from its allow-list or null when unset, or null after recording
 * every refusal. Names, fields and values are matched exactly.
 */
function checkAgentSettings(v, fail) {
  if (!isObject(v) || !Object.keys(v).length) {
    fail('config-agents', 'agents must be an object naming at least one agent');
    return null;
  }
  let ok = true;
  const out = [];
  for (const k of Object.keys(v)) {
    const name = CONFIGURABLE_AGENTS.find(a => a === k);
    const retired = RETIRED_AGENTS.find(a => a === k);
    if (retired) {
      fail('config-agents', `${retired} was retired; remove its key from agents`);
      ok = false;
      continue;
    }
    if (!name) {
      fail('config-agents', `agents names an agent this configuration cannot set; only ${CONFIGURABLE_AGENTS.join(', ')} can be set`);
      ok = false;
      continue;
    }
    const e = v[k];
    if (!isObject(e) || !Object.keys(e).length || Object.keys(e).some(f => !AGENT_FIELDS.includes(f))) {
      fail('config-agents', `${name} must be an object holding model, effort or both, and nothing else`);
      ok = false;
      continue;
    }
    const model = Object.hasOwn(e, 'model') ? agentModel(e.model) : null;
    const effort = Object.hasOwn(e, 'effort') ? AGENT_EFFORTS.find(m => m === e.effort) : null;
    if (model === undefined) {
      fail('config-agents', `${name}: model must be ${AGENT_MODEL_SHAPE}`);
      ok = false;
    }
    if (effort === undefined) {
      fail('config-agents', `${name}: effort must be one of ${AGENT_EFFORTS.join(', ')}`);
      ok = false;
    }
    if (model !== undefined && effort !== undefined) out.push({ name, model, effort });
  }
  return ok ? out : null;
}

/** A regular file that is not a link, read once with a cap; null after recording `reason`s under `rule`. */
function readCapped(path, cap, rule, shown, report) {
  const refuse = reason => {
    report.fail(rule, shown, null, reason);
    return null;
  };
  let st;
  try {
    st = lstatSync(path);
  } catch {
    return refuse('the file is missing');
  }
  if (st.isSymbolicLink() || !st.isFile()) return refuse('not a regular file');
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY);
  } catch {
    return refuse('could not be opened');
  }
  try {
    const buf = Buffer.alloc(cap + 1);
    let n = 0;
    for (;;) {
      const got = readSync(fd, buf, n, buf.length - n, null);
      if (got === 0) break;
      n += got;
      if (n > cap) return refuse('larger than its cap');
    }
    return buf.subarray(0, n);
  } catch {
    return refuse('could not be read');
  } finally {
    closeSync(fd);
  }
}

/**
 * One configured agent's file, read from the staged pact/agents/ folder
 * beside the source rules file and rewritten: { name, model, effort, buf },
 * or null after recording the refusal. Only the frontmatter's column-0 model
 * and effort lines change, to allow-list constants.
 */
function renderAgent(source, a, report) {
  const shown = `pact/agents/${a.name}.md`;
  const fail = reason => {
    report.fail('agent-file', shown, null, reason);
    return null;
  };
  const buf = readCapped(join(dirname(source), 'agents', `${a.name}.md`), MAX_BYTES, 'agent-file', shown, report);
  if (buf === null) return null;
  const text = scanText(buf, shown, report);
  if (text === null) return null;
  const lines = text.split('\n');
  if (lines[0] !== '---') return fail('no frontmatter: the first line is not ---');
  const close = lines.indexOf('---', 1);
  if (close < 0) return fail('the frontmatter never closes');
  const at = re => lines.slice(1, close).map((l, i) => (re.test(l) ? i + 1 : -1)).filter(i => i > 0);
  const modelAt = at(/^model:/);
  const effortAt = at(/^effort:/);
  const toolsAt = at(/^tools:/);
  const disallowedAt = at(/^disallowedTools:/);
  if (modelAt.length !== 1) return fail('the frontmatter must hold exactly one model line');
  if (effortAt.length !== 1) return fail('the frontmatter must hold exactly one effort line');
  if (at(/^metadata:/).length) return fail('the agent carries a metadata (seal) key; a sealed agent cannot be configured');
  if (toolsAt.length > 1 || (toolsAt.length === 0 && disallowedAt.length !== 1)) return fail('the frontmatter must hold exactly one tools line (or disallowedTools with no tools line)');

  // The pact's definition of a security-set lens, read from the evidence on
  // every run (see the header). An agent with no tools line and disallowedTools
  // inherits the session's shell and MCP tools, so it is egress.
  const egress = toolsAt.length === 0 || lines[toolsAt[0]] !== DEFAULT_AGENT_TOOLS;
  const security = egress
    || SECURITY_SET.includes(a.name)
    || lines.includes(RISK_FLOOR_BLOCK)
    || Object.hasOwn(SECURITY_DOUBT, a.name);
  const nowModel = lines[modelAt[0]].startsWith('model: ') ? agentModel(lines[modelAt[0]].slice('model: '.length)) : undefined;
  const nowEffort = AGENT_EFFORTS.find(e => lines[effortAt[0]] === `effort: ${e}`);
  if (!nowModel) return fail(`the file's model line is not ${AGENT_MODEL_SHAPE}`);
  if (!nowEffort) return fail(`the file's effort line is not one of ${AGENT_EFFORTS.join(', ')}`);
  const model = a.model ?? nowModel;
  const effort = a.effort ?? nowEffort;
  const out = [...lines];
  out[modelAt[0]] = `model: ${model}`;
  out[effortAt[0]] = `effort: ${effort}`;
  if (out.length !== lines.length || out.some((l, i) => i !== modelAt[0] && i !== effortAt[0] && l !== lines[i])) return fail('the rendered file would differ from the source beyond its model and effort lines');
  const override = model !== nowModel || effort !== nowEffort;
  return { name: a.name, model, effort, security, override, egress, buf: Buffer.from(out.join('\n'), 'utf8') };
}

/**
 * A block file's lines: text with no carriage return, not empty, ending in one line feed; or
 * null after recording the failure. `file` is the block's shown name.
 */
function checkBlock(buf, file, report) {
  const fail = (line, reason) => report.fail('block-text', file, line, reason);
  if (buf.includes(CR)) {
    report.fail('block-crlf', file, null, 'a carriage return with no line feed after it; save the file with LF or CRLF line endings');
    return null;
  }
  const text = scanText(buf, file, report);
  if (text === null) return null;
  if (text.trim() === '') {
    fail(null, 'empty');
    return null;
  }
  if (!text.endsWith('\n') || text.endsWith('\n\n')) {
    fail(null, 'must end with exactly one line feed');
    return null;
  }
  return text.slice(0, -1).split('\n');
}

/**
 * Each edit's block, read and checked: the edits with `lines` (strings) and
 * `hash` added for each block, or null after recording every refusal.
 */
function readBlocks(home, edits, report, where = { rel: BLOCKS_REL, shown: '.pact/blocks', names: ['the .pact folder', 'the blocks folder'] }) {
  let ok = true;
  const out = [];
  for (const e of edits) {
    if (!e.path) {
      out.push(e);
      continue;
    }
    const segs = e.path.split('/');
    const shownFile = `${where.shown}/${e.path}`;
    const names = [...where.names, ...segs.slice(1).map(() => 'a folder on the block path'), 'the block file'];
    const r = readUnder(home, [...where.rel, ...segs], names, { cap: BLOCK_MAX, shownFile, rule: 'block-file', size: { rule: 'block-size', reason: 'larger than 16 KiB' } }, report);
    if (r === MISSING) {
      report.fail('block-file', shownFile, null, `edit ${e.n}: the block file, or a folder on its path, does not exist`);
      ok = false;
      continue;
    }
    if (r === null) {
      ok = false;
      continue;
    }
    const lines = checkBlock(r.buf, shownFile, report);
    if (lines === null) {
      ok = false;
      continue;
    }
    out.push({ ...e, lines, hash: sha256(r.buf), retired: retiredIn(lines.join('\n')) });
  }
  return ok ? out : null;
}

/**
 * Each workflow's block file under blocks/, read and checked through readUnder and
 * checkBlock, with buf and blockHash added, or null on refusal.
 */
function readWorkflowBlocks(home, workflows, report, where = { rel: BLOCKS_REL, shown: '.pact/blocks', names: ['the .pact folder', 'the blocks folder'] }) {
  let ok = true;
  const out = [];
  for (const w of workflows) {
    const shownFile = `${where.shown}/${w.file}`;
    const r = readUnder(home, [...where.rel, w.file], [...where.names, 'the workflow playbook file'], { cap: BLOCK_MAX, shownFile, rule: 'block-file', size: { rule: 'block-size', reason: 'larger than 16 KiB' } }, report);
    if (r === MISSING) {
      report.fail('block-file', shownFile, null, `workflow ${w.n}: the workflow file, or the blocks folder, does not exist`);
      ok = false;
      continue;
    }
    if (r === null) {
      ok = false;
      continue;
    }
    const lines = checkBlock(r.buf, shownFile, report);
    if (lines === null) {
      ok = false;
      continue;
    }
    const blockHash = sha256(r.buf);
    out.push({ ...w, buf: r.buf, blockHash });
  }
  return ok ? out : null;
}

/** The shipped workflow files beside the source rules file, but those in `taken`, by id: [{ id, buf, blockHash }], none when there is no such folder; or null on refusal. */
function readShippedWorkflows(source, taken, report) {
  const root = dirname(source);
  let names;
  try {
    names = readdirSync(join(root, 'workflows'));
  } catch (e) {
    if (e && e.code === 'ENOENT') return [];
    throw e;
  }
  const out = [];
  for (const name of names.filter(n => WORKFLOW_BLOCK_FILE_RE.test(n) && !taken.has(n.slice(0, -3))).sort()) {
    const shownFile = `pact/workflows/${name}`;
    const r = readUnder(root, ['workflows', name], ['the workflows folder', 'the workflow file'], { cap: MAX_BYTES, shownFile, rule: 'workflow-file', size: { rule: 'size', reason: 'larger than 1 MiB' }, rootLabel: "the source rules file's folder" }, report);
    if (r === MISSING) report.fail('workflow-file', shownFile, null, 'the workflow file went missing while it was read');
    if (r === null || r === MISSING || scanText(r.buf, shownFile, report) === null) return null;
    out.push({ id: name.slice(0, -3), buf: r.buf, blockHash: sha256(r.buf) });
  }
  return out;
}

/** Whether the sensitive key sets a route the shipped stage tables do not show. */
const routeDiffers = s => s.plan !== SENSITIVE_OWN.plan || s.build !== SENSITIVE_OWN.build || (s.stage ?? SENSITIVE_OWN.stage) !== SENSITIVE_OWN.stage;

/** Lines of text as byte buffers. */
const toLines = texts => texts.map(s => Buffer.from(s, 'utf8'));

/**
 * The swaps a configuration makes: [{ begin, end, with }], each replacing the
 * lines strictly between an open part's two mark lines; or null after
 * recording a refusal.
 */
function swapsFor(lines, pairs, values, edits, digest, report, agents = [], tools = [], pactDefault = false, sensitive = null, base = false) {
  const fail = (name, reason) => {
    report.fail('render', 'pact/rules.md', null, `${name}: ${reason}`);
    return null;
  };
  const swaps = [];
  for (const [name, value] of values) {
    const spec = SETTINGS.get(name);
    if (spec.mark === null) continue;
    const p = pairs.get(spec.mark);
    if (!p) return fail(spec.mark, 'the part is not in the source');
    const now = lines.slice(p.begin + 1, p.end);
    const def = spec.def === null ? [] : toLines(spec.template(spec.def));
    if (now.length !== def.length || now.some((l, i) => !l.equals(def[i]))) return fail(spec.mark, 'the template at its default no longer matches the source');
    swaps.push({ ...p, with: value === spec.off ? [] : toLines(spec.template(value)) });
  }
  for (const e of edits) {
    // Its text goes into the workflow files, not here.
    if (e.mark === 'sensitive') continue;
    const p = pairs.get(e.mark);
    if (!p) return fail(e.mark, 'the part is not in the source');
    // The part's indentation is its mark line's: a move's parts sit at the
    // move's continuation indent, so block text stays inside the move.
    const indent = /^ */.exec(lines[p.begin].toString('latin1'))[0];
    const block = e.lines ? toLines(e.lines.map(l => `${indent}${l}`)) : [];
    const now = lines.slice(p.begin + 1, p.end);
    swaps.push({ ...p, with: e.op === 'replace' ? block : e.op === 'remove' ? [] : [...now, ...block] });
  }
  // A tool's part is empty in the source, and filled only while the tool is on.
  for (const name of tools) {
    // Only these have no part: clef is not named in the rules file (PACT-61 S2 pick 1), nor is linear-app. Any other tool with no TOOL_PARTS row fails the render.
    if (TOOLS_WITHOUT_PART.includes(name)) continue;
    const { mark, template } = TOOL_PARTS.get(name);
    const p = pairs.get(mark);
    if (!p) return fail(mark, 'the part is not in the source');
    if (p.end !== p.begin + 1) return fail(mark, 'the part is not empty in the source');
    swaps.push({ ...p, with: toLines(template) });
  }
  // The agent-identity switch's part, likewise empty in the source and filled only while the switch is on.
  if (values.some(([k, v]) => k === 'agent-identity' && v === true)) {
    const p = pairs.get(IDENTITY_PART.mark);
    if (!p) return fail(IDENTITY_PART.mark, 'the part is not in the source');
    if (p.end !== p.begin + 1) return fail(IDENTITY_PART.mark, 'the part is not empty in the source');
    swaps.push({ ...p, with: toLines(IDENTITY_PART.template) });
  }
  const n = pairs.get(NOTICE_MARK);
  if (!n) return fail(NOTICE_MARK, 'the slot is not in the source');
  if (n.end !== n.begin + 1) return fail(NOTICE_MARK, 'the slot is not empty in the source');
  swaps.push({ ...n, with: toLines(NOTICE_TEMPLATE(digest, values, edits, agents, pactDefault, sensitive !== null, base)) });
  return swaps;
}

/**
 * The render with `swaps` applied and open-mark lines stripped, and the
 * unified diff from the no-configuration render to it.
 */
function apply(lines, swaps) {
  const at = new Map(swaps.map(s => [s.begin, s]));
  const def = [];
  const cfg = [];
  for (let i = 0; i < lines.length; i += 1) {
    const s = at.get(i);
    if (s) {
      def.push(...lines.slice(s.begin + 1, s.end));
      cfg.push(...s.with);
      i = s.end; // the part's end mark line is stripped too
      continue;
    }
    if (markOf(lines[i])?.open) continue;
    def.push(lines[i]);
    cfg.push(lines[i]);
  }
  const rendered = joinLines(cfg);
  return { rendered, diff: unifiedDiff(joinLines(def), rendered) };
}

const CONTEXT = 3;

/**
 * The unified diff from `defBuf` to `cfgBuf`, with up to three lines of
 * context, from the diff package (jsdiff). Empty when the two are the same.
 * Every hunk line starts with a space, `-` or `+`: the package's "\ No newline
 * at end of file" lines are left out, as this diff never marked one.
 * @param {Buffer} defBuf
 * @param {Buffer} cfgBuf
 * @param {string} [name] what the two sides are of
 */
function unifiedDiff(defBuf, cfgBuf, name = 'CLAUDE.md') {
  if (defBuf.equals(cfgBuf)) return Buffer.alloc(0);
  const patch = depsRequire('diff').structuredPatch(`default/${name}`, `configured/${name}`, defBuf.toString('utf8'), cfgBuf.toString('utf8'), undefined, undefined, { context: CONTEXT });
  if (!patch.hunks.length) return Buffer.alloc(0);
  // An empty side starts before line 1, as `diff -u` writes it.
  const from = (/** @type {number} */ start, /** @type {number} */ len) => `${len ? start : start - 1},${len}`;
  const out = [`--- default/${name}\n+++ configured/${name}\n`];
  for (const h of patch.hunks) {
    out.push(`@@ -${from(h.oldStart, h.oldLines)} +${from(h.newStart, h.newLines)} @@\n`);
    for (const l of h.lines) if (!l.startsWith('\\')) out.push(`${l}\n`);
  }
  return Buffer.from(out.join(''), 'utf8');
}

/** True when `path` is an empty folder that is not a link. */
function emptyFolder(path) {
  try {
    const st = lstatSync(path);
    return st.isDirectory() && !st.isSymbolicLink() && readdirSync(path).length === 0;
  } catch {
    return false;
  }
}

/**
 * The project file, checked against the user's effective values: [[setting,
 * value], ...] in SETTINGS order, or null after recording every refusal.
 */
function checkProject(buf, effective, report) {
  const fail = (rule, reason) => report.fail(rule, PROJECT_SHOWN, null, reason);
  if (scanText(buf, PROJECT_SHOWN, report) === null) return null;
  let doc;
  try {
    doc = readStrictJson(buf);
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    fail('project-json', e.reason);
    return null;
  }
  if (!isObject(doc)) {
    fail('project-json', 'not a JSON object');
    return null;
  }
  let ok = true;
  if (Object.hasOwn(doc, 'edits')) {
    fail('project-edit', 'a project file may not edit open parts; it may only set values tighter than the user\'s');
    ok = false;
  }
  if (Object.keys(doc).some(k => k !== 'edits' && !PROJECT_TOP_KEYS.includes(k))) {
    fail('project-key', 'a key that is not schema, settings, qualities or costLimits');
    ok = false;
  }
  if (!Object.hasOwn(doc, 'schema') || !wholeIn(doc.schema, SCHEMA, SCHEMA)) {
    fail('project-schema', `schema must be ${SCHEMA}`);
    ok = false;
  }
  const values = [];
  const settings = Object.hasOwn(doc, 'settings') ? doc.settings : {};
  if (!isObject(settings)) {
    fail('project-settings', 'settings must be an object');
    return null;
  }
  if (Object.keys(settings).some(k => !SETTINGS.has(k) && !RETIRED_SETTINGS.includes(k))) {
    fail('project-settings', 'settings holds a name that is not a setting');
    ok = false;
  }
  const retired = checkRetired(settings, fail, 'project-value');
  if (retired === null) ok = false;
  for (const [name, spec] of SETTINGS) {
    if (!Object.hasOwn(settings, name)) continue;
    const v = settings[name];
    if (!settingOk(v, spec)) {
      fail('project-value', settingRule(name, spec));
      ok = false;
    } else if (spec.tighter !== 'lower') {
      fail('project-direction', `${name} has no tightening direction, so a project may not set it: remove the key from the project's configuration and ask the owner to set it in the home configuration${spec.def === null ? '' : `; it is ${spec.def} when unset`}`);
      ok = false;
    } else if (spec.off !== undefined && v === spec.off) {
      fail('project-looser', `${name} off is never tighter than the user's value`);
      ok = false;
    } else if (effective.get(name) !== null && effective.get(name) !== spec.off && !(v < effective.get(name))) {
      fail('project-looser', `${name} ${v} is not tighter than the user's effective value, ${effective.get(name)}`);
      ok = false;
    } else values.push([name, v]);
  }
  const qualities = Object.hasOwn(doc, 'qualities') ? checkProjectQualities(doc.qualities, fail) : null;
  if (Object.hasOwn(doc, 'qualities') && qualities === null) ok = false;
  const costLimits = Object.hasOwn(doc, 'costLimits') ? checkProjectCostLimits(doc.costLimits, fail) : null;
  if (Object.hasOwn(doc, 'costLimits') && costLimits === null) ok = false;
  // Every name resolves inside this one file: the project render can't read the home part's text.
  if (Object.hasOwn(doc, 'costLimits') && !Object.hasOwn(doc, 'qualities')) {
    fail('project-cost-limits-alone', 'costLimits needs qualities: a project that sets its own Cost limits sets its own qualities too');
    ok = false;
  }
  // A refused costLimits skips the name check, so its refusal is not echoed once for every Enough name.
  if (qualities && (costLimits || !Object.hasOwn(doc, 'costLimits')) && !resolveEnoughCosts(qualities, costLimits, fail)) ok = false;
  // A retired key counts as content: a project whose file holds only it still installs, so its old project line is replaced.
  if (ok && !values.length && !retired.length && !qualities && !costLimits) {
    fail('project-empty', 'the project configuration sets no value, no qualities and no costLimits, so there is nothing to install');
    ok = false;
  }
  return ok ? { values, retired, qualities, costLimits } : null;
}

/** The project mode: see the header. */
function runProject(out, home, projectFolder, report) {
  const user = readUserConfig(home, report);
  if (user === null) return;
  const effective = new Map([...SETTINGS].map(([k, spec]) => [k, spec.def]));
  if (user !== NONE) {
    const checked = checkConfig(user.buf, report);
    if (checked === null) return;
    for (const [k, v] of checked.values) effective.set(k, v);
  }
  const proj = readUnder(projectFolder, PROJECT_REL, PROJECT_NAMES, {
    cap: CONFIG_MAX,
    shownFile: PROJECT_SHOWN,
    rule: 'project-file',
    size: { rule: 'project-size', reason: 'larger than 64 KiB' },
    rootLabel: 'the project folder',
  }, report);
  if (proj === null) return;
  if (proj === MISSING) {
    report.fail('project-none', PROJECT_SHOWN, null, 'there is no project configuration in the project folder, so there is nothing to install');
    return;
  }
  const checked = checkProject(proj.buf, effective, report);
  if (checked === null) return;
  const { values, retired, qualities, costLimits } = checked;
  // The positions (1-based) of the cost rows no quality's Enough cell names (#299, #318); digits only, never a cost's text.
  // The cell's segments are the level and the resolved cost names, since neither can hold the joining dot.
  const named = new Set((qualities ?? []).flatMap(q => enoughCell(q).split('·').map(costKey).filter(k => k)));
  const unnamed = (costLimits ?? []).flatMap((c, i) => (named.has(costKey(c.cost)) ? [] : [i + 1]));
  const output = Buffer.from(PROJECT_TEMPLATE(values.map(([k, v]) => SETTINGS.get(k).projectLine(v)), qualities, costLimits).join('\n'), 'utf8');
  // The output holds constant text, checked numbers and, with a qualities
  // or Cost limits list, the project's own one-line fields; the scanner runs on it before
  // its hash is reported, so a refused character can never be installed.
  if (scanText(output, PROJECT_OUTPUT_NAME, report) === null) return;
  const userHash = user === NONE ? null : sha256(user.buf);
  const projHash = sha256(proj.buf);
  const digest = sha256(`${userHash ? `user ${userHash}\n` : ''}project ${projHash}\n`).slice(0, 12);
  writeFileSync(join(out, PROJECT_OUTPUT_NAME), output, { flag: 'wx' });
  report.lines.push(
    `RENDERED ${sha256(output)}`,
    userHash ? `CONFIG user ${userHash}` : 'CONFIG none',
    `PROJECT ${projHash}`,
    `DIGEST ${digest}`,
    ...values.map(([k, v]) => `VALUE ${k} ${valueText(v)}`),
    ...retiredSettingLines(retired),
    ...(qualities ? [`QUALITIES ${qualities.length}`] : []),
    ...(qualities ? RETIRED_AGENTS.filter(a => qualities.some(q => q.lenses.some(l => retiredIn(l).includes(a)))).map(a => `RETIRED-NAME qualities ${a}`) : []),
    ...(costLimits ? [`COST-LIMITS ${costLimits.length}`] : []),
    ...(unnamed.length ? [`COST-LIMITS-UNNAMED ${unnamed.join(' ')}`] : []),
  );
}

// Where the default's blocks are read (#183 T4a), rooted at the default folder.
const DEFAULT_BLOCKS_WHERE = Object.freeze({ rel: DEFAULT_BLOCKS_REL, shown: DEFAULT_BLOCKS_SHOWN, names: ['the default blocks folder'] });

/** The pact's default configuration file in `defaultDir`, read and checked: { buf, checked }, or null after recording a refusal. */
function readDefaultConfig(defaultDir, report, source) {
  const r = readUnder(defaultDir, DEFAULT_CONFIG_REL, DEFAULT_CONFIG_NAMES, { cap: CONFIG_MAX, shownFile: DEFAULT_CONFIG_SHOWN, rule: 'default-config', size: { rule: 'config-size', reason: 'larger than 64 KiB' }, rootLabel: "the pact's default configuration folder" }, report);
  if (r === null) return null;
  if (r === MISSING) {
    report.fail('default-config', DEFAULT_CONFIG_SHOWN, null, "the pact's default configuration is missing");
    return null;
  }
  const checked = checkConfig(r.buf, report, DEFAULT_CONFIG_SHOWN, source);
  return checked === null ? null : { buf: r.buf, checked };
}

/**
 * The sections a configuration with base takes from the default (PACT-169):
 * { hash, edits, workflows, sensitive }, each edit and workflow marked as the
 * default's and its block read from the default folder; or null after
 * recording a refusal. The person's edits for a mark, and their sensitive key
 * for the sensitive part, replace all the default's for it, whatever the op;
 * the person's workflow wins for its id.
 */
function readBase(defaultDir, user, report, source) {
  const d = readDefaultConfig(defaultDir, report, source);
  if (d === null) return null;
  if (d.checked.keys.some(k => !BASE_KEYS.includes(k))) {
    report.fail('default-config', DEFAULT_CONFIG_SHOWN, null, 'a key that is not schema, sensitive, edits or workflows, so the default cannot be a base');
    return null;
  }
  const marks = new Set(user.edits.map(e => e.mark));
  if (user.sensitive !== null) marks.add('sensitive');
  const edits = readBlocks(defaultDir, d.checked.edits.filter(e => !marks.has(e.mark)), report, DEFAULT_BLOCKS_WHERE);
  if (edits === null) return null;
  const ids = new Set(user.workflows.map(w => w.id));
  const workflows = readWorkflowBlocks(defaultDir, d.checked.workflows.filter(w => !ids.has(w.id)), report, DEFAULT_BLOCKS_WHERE);
  if (workflows === null) return null;
  const sensitive = marks.has('sensitive') ? null : d.checked.sensitive;
  return { hash: sha256(d.buf), edits: edits.map(e => ({ ...e, source: 'default' })), workflows: workflows.map(w => ({ ...w, source: 'default' })), sensitive };
}

/**
 * The marks whose person's replace block is byte for byte the default's own
 * for that mark (PACT-169): the copies a Scriptorium save would tie to the
 * default. Read quietly: a default that can't be read names none, and never
 * fails a render that doesn't take it as its base.
 */
function sameAsDefault(defaultDir, edits, source) {
  const quiet = new Report();
  const d = readDefaultConfig(defaultDir, quiet, source);
  if (d === null) return [];
  const blocks = readBlocks(defaultDir, d.checked.edits.filter(e => e.op === 'replace'), quiet, DEFAULT_BLOCKS_WHERE);
  if (blocks === null) return [];
  const theirs = new Map(blocks.map(e => [e.mark, e.hash]));
  return edits.filter(e => e.source !== 'default' && e.op === 'replace' && theirs.get(e.mark) === e.hash).map(e => e.mark);
}

function run(argv, report) {
  const usage = 'usage: node render.mts <source rules file> <output folder> <home folder> [<default configuration folder>], or node render.mts project <output folder> <home folder> <project folder>';
  if (argv.some(a => a === '' || a.startsWith('-'))) {
    report.fail('usage', null, null, usage);
    return;
  }
  if (argv.length === 4 && argv[0] === 'project') {
    if (!emptyFolder(argv[1])) {
      report.fail('output', null, null, 'the output folder must be an empty folder that is not a link');
      return;
    }
    runProject(argv[1], argv[2], argv[3], report);
    return;
  }
  if (argv.length !== 3 && argv.length !== 4) {
    report.fail('usage', null, null, usage);
    return;
  }
  const [source, out, home, defaultDir = null] = argv;
  if (!emptyFolder(out)) {
    report.fail('output', null, null, 'the output folder must be an empty folder that is not a link');
    return;
  }
  const buf = readSource(source, report);
  if (buf === null) return;
  const lines = splitLines(buf);
  const pairs = checkMarks(lines, report);
  if (pairs === null) return;

  let config = readUserConfig(home, report);
  if (config === null) return;
  // With no user file and a default folder named, the pact's default renders
  // in its place (#183 T4a), read under the same rules, rooted at that folder.
  let kind = 'user';
  let shown = CONFIG_SHOWN;
  let blocksWhere;
  let blocksRoot = home;
  if (config === NONE && defaultDir !== null) {
    const r = readUnder(defaultDir, DEFAULT_CONFIG_REL, DEFAULT_CONFIG_NAMES, { cap: CONFIG_MAX, shownFile: DEFAULT_CONFIG_SHOWN, rule: 'default-config', size: { rule: 'config-size', reason: 'larger than 64 KiB' }, rootLabel: "the pact's default configuration folder" }, report);
    if (r === null) return;
    if (r === MISSING) {
      report.fail('default-config', DEFAULT_CONFIG_SHOWN, null, "the pact's default configuration is missing");
      return;
    }
    config = r;
    kind = 'default';
    shown = DEFAULT_CONFIG_SHOWN;
    blocksWhere = DEFAULT_BLOCKS_WHERE;
    blocksRoot = defaultDir;
  }
  const head = [];
  let swaps = [];
  let agents = [];
  let commands = null;
  let commandsOff = null;
  let tools = [];
  let decisionModel = null;
  let hintGone = [];
  let skills = [];
  let wfEntries = [];
  let shippedChanged = [];
  if (config === NONE) head.push('CONFIG none');
  else {
    const checked = checkConfig(config.buf, report, shown, source);
    if (checked === null) return;
    const { values, retired } = checked;
    // A base (PACT-169) needs the default beside the person's file: a home install's render reads it.
    let base = null;
    if (kind === 'user' && checked.base) {
      if (defaultDir === null) {
        report.fail('config-base', CONFIG_SHOWN, null, "base names the pact's default configuration, and this render was given no default folder to read: take base out of config.json, or run the install, which passes it");
        return;
      }
      base = readBase(defaultDir, checked, report, source);
      if (base === null) return;
    }
    const own = readBlocks(blocksRoot, checked.edits, report, blocksWhere);
    if (own === null) return;
    const ownWorkflows = readWorkflowBlocks(blocksRoot, checked.workflows, report, blocksWhere);
    if (ownWorkflows === null) return;
    // The person's sections first, then the default's for the rest; the digest and the lines keep this order.
    const allEdits = base ? [...own, ...base.edits] : own;
    const sensitive = checked.sensitive ?? base?.sensitive ?? null;
    // PACT-374: the sensitive-work list goes into each workflow with the route, wherever its text comes from.
    const sensitiveEdit = allEdits.find(e => e.mark === 'sensitive') ?? null;
    const kept = [];
    const fill = (text, name) => {
      const f = fillSensitive(text, sensitive, sensitiveEdit);
      if (f.kept && (sensitive || sensitiveEdit)) kept.push(name);
      return f.text;
    };
    const edits = allEdits.map(e => (e.mark === 'workflow' && e.lines ? { ...e, lines: fill(e.lines.join('\n'), 'inline').split('\n') } : e));
    const filled = w => {
      const out = Buffer.from(fill(w.buf.toString('utf8'), `workflow ${w.id}`), 'utf8');
      return { ...w, out, renderedHash: sha256(out) };
    };
    wfEntries = (base ? [...ownWorkflows, ...base.workflows] : ownWorkflows).map(filled);
    // With neither, the shipped files stand: they hold the pact's own list.
    if (sensitive || sensitiveEdit) {
      const shipped = readShippedWorkflows(source, new Set(wfEntries.map(w => w.id)), report);
      if (shipped === null) return;
      shippedChanged = shipped.map(filled).filter(w => w.renderedHash !== w.blockHash);
    }
    const same = kind === 'user' && defaultDir !== null ? sameAsDefault(defaultDir, edits, source) : [];
    // An agent file is read only when a setting names its agent.
    agents = checked.agents.map(a => renderAgent(source, a, report));
    if (agents.some(a => a === null)) return;
    const hash = sha256(config.buf);
    const part = (es, ws) => `${es.filter(e => e.path).map(e => `block ${e.path} ${e.hash}\n`).join('')}${ws.map(w => `workflow ${w.id} ${w.file} ${w.blockHash}\n`).join('')}`;
    const digest = sha256(`${kind} ${hash}\n${part(own, ownWorkflows)}${base ? `default ${base.hash}\n${part(base.edits, base.workflows)}` : ''}`).slice(0, 12);
    swaps = swapsFor(lines, pairs, values, edits, digest, report, agents, checked.tools, kind === 'default', sensitive, base !== null);
    if (swaps === null) return;
    const from = e => (e.source === 'default' ? ' default' : '');
    const editLines = edits.map(e => (e.path ? `EDIT ${e.mark} ${e.op} ${e.hash} ${e.path}${from(e)}` : `EDIT ${e.mark} ${e.op}${from(e)}`));
    // A block is prose, so a retired agent's name in one is a warning, never a refusal; the line holds constants only (#302).
    const retiredLines = edits.flatMap(e => (e.retired ?? []).map(a => `RETIRED-NAME block ${e.mark} ${a}`));
    head.push(`CONFIG user ${hash}`, `DIGEST ${digest}`, ...values.map(([k, v]) => `VALUE ${k} ${valueText(v)}`), ...editLines, ...retiredLines, ...same.map(m => `SAME-AS-DEFAULT ${m}`));
    if (sensitive) head.push(checked.sensitive ? 'SENSITIVE set' : 'SENSITIVE set default');
    // The person's own stage table is theirs to match to the key.
    const ownTable = ownWorkflows.some(w => w.id === 'software-delivery') || own.some(e => e.mark === 'workflow' && e.lines && routeTableAt(e.lines) >= 0);
    if (checked.sensitive && routeDiffers(checked.sensitive) && !ownTable) head.push('SENSITIVE-ROUTE unshown');
    head.push(...kept.map(k => `SENSITIVE-KEPT ${k}`));
    if (base) head.push(`BASE default ${base.hash}`);
    // A retired setting's line follows the VALUE lines (#564). It is put in after the push, which the gate tests plant faults by anchoring on.
    head.splice(2 + values.length, 0, ...retiredSettingLines(retired));
    // The pact's default names itself on its CONFIG line, the first in head (#183 T4a). The push keeps the
    // literal `CONFIG user ${hash}`: the gate tests plant renderer faults by anchoring on that text.
    if (kind === 'default') head[0] = `CONFIG default ${hash}`;
    commands = checked.commands;
    commandsOff = checked.commandsOff;
    tools = checked.tools;
    decisionModel = checked.decisionModel;
    hintGone = checked.hintGone;
    skills = checked.skills;
  }
  // Exactly one COMMANDS line and one COMMANDS_OFF line, from the buffer the
  // digest hashes (#203, S8, PACT-141), followed straight by one TOOLS line (#280).
  head.push(`COMMANDS ${commands === null ? 'none' : commands.length ? commands.join(',') : 'empty'}`);
  head.push(`COMMANDS_OFF ${commandsOff === null ? 'none' : commandsOff.length ? commandsOff.join(',') : 'empty'}`);
  head.push(`TOOLS ${tools.length ? tools.join(',') : 'none'}`);
  if (decisionModel !== null) head.push(`DECISION-MODEL ${decisionModel}`);
  head.push(...hintGone.map(n => `HINT-GONE ${n}`));
  // One WORKFLOW line per custom workflow playbook (PACT-142), strictly before SKILL lines.
  head.push(...wfEntries.map(w => `WORKFLOW ${w.id} ${w.file} ${w.blockHash} ${w.renderedHash}${w.source === 'default' ? ' default' : ''}`));
  head.push(...shippedChanged.map(w => `SHIPPED-WORKFLOW ${w.id} ${w.blockHash} ${w.renderedHash}`));
  // One SKILL line per skill path, in list order, after the TOOLS line (#183 T4a). Each field passed its pattern.
  head.push(...skills.map(k => `SKILL ${k.repo} ${k.commit} ${k.path}`));

  const { rendered, diff: baseDiff } = apply(lines, swaps);
  if (rendered.length > MAX_BYTES) {
    report.fail('size', null, null, 'the rendered rules file would be larger than 1 MiB');
    return;
  }
  const wfDiff = wfEntries.length
    ? Buffer.from(
        wfEntries
          .map(w => {
            const wLines = w.out.toString('utf8').slice(0, -1).split('\n');
            return `--- default/workflow: ${w.id} (blocks/${w.file})\n+++ configured/workflow: ${w.id}\n@@ -0,0 +1,${wLines.length} @@\n${wLines.map(l => `+${l}`).join('\n')}\n`;
          })
          .join(''),
        'utf8',
      )
    : Buffer.alloc(0);
  const diff = Buffer.concat([baseDiff, wfDiff, ...shippedChanged.map(w => unifiedDiff(w.buf, w.out, `workflow: ${w.id}`))]);
  writeFileSync(join(out, OUTPUT_NAME), rendered, { flag: 'wx' });
  writeFileSync(join(out, DIFF_NAME), diff, { flag: 'wx' });
  for (const a of agents) writeFileSync(join(out, `${AGENT_OUTPUT_PREFIX}${a.name}.md`), a.buf, { flag: 'wx' });
  for (const w of [...wfEntries, ...shippedChanged]) writeFileSync(join(out, `${WORKFLOW_OUTPUT_PREFIX}${w.id}.md`), w.out, { flag: 'wx' });
  report.lines.push(`RENDERED ${sha256(rendered)}`, `DIFF ${sha256(diff)}`, ...head);
  for (const a of agents) report.lines.push(`AGENT ${a.name} ${a.model} ${a.effort} ${sha256(a.buf)} ${a.security ? 'security-set' : 'plain'} ${a.override ? 'override' : 'default'} ${a.egress ? 'egress' : 'local'}`);
}

/**
 * Run the check on `argv`. Returns the report's lines, with the RESULT line
 * last, and whether it failed. Any throw is an `internal` failure, never a pass.
 */
export function check(argv) {
  const report = new Report();
  try {
    run(argv, report);
  } catch (e) {
    // Never a pass, and never the error's text: it can quote a path or a file. A missing package's own words quote neither.
    if (e instanceof DepsMissing) {
      report.fail('deps', null, null, e.message);
      report.lines.push(e.next);
    } else report.fail('internal', null, null, 'the renderer itself failed');
  }
  report.lines.push(`RESULT: ${report.failed ? 'fail' : 'pass'}`);
  return { lines: report.lines, failed: report.failed };
}
