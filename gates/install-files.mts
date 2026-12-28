// Which file goes where: seam A's copy set and overlay, the plan of what is
// copied, kept and deleted, and the skill links.
// Decisions only, with no I/O, as gates/install-core.mts says. Nothing here runs on import.
import { CLAUDE_SKILLS_REL, CONFIG_REL, DEPS_DEST, DEPS_LOADER_DEST, DEPS_LOADER_REL, GUARD_DEST, HOOKS_DEST, KIT_COMMAND, KIT_DEST, KIT_EXTRA, KIT_RULES_REL, NEUTRAL_REL, OVERLAY_REL, PACT_ID, REFERENCES_DEST, RENDERED_REL, RETIRED, RULES_REL, SEARCH_DEST, SKILLS_DEST, TOOLS_DEST, TOOL_WARNS, WINDOWS_RESERVED_RE, WORKFLOWS_DEST, builtParts, formatPlain, isCanonical, isSecretStore, refuse, windowsName } from './install-core.mts';
import { readSettings } from './install-json.mts';
import { ATHANOR_GUARD_SCRIPTS, BUILDER_KIT, DEFAULT_COMMANDS, GUARD_SCRIPTS, HOOK_SWITCH, PACT_COMMANDS, PACT_HOOKS, PACT_MODULES, PACT_TOOLS, POSTING_DEST, POSTING_REL, RETIRED_AGENTS, REVIEW_DEST, REVIEW_DIAGRAMS_DEST, REVIEW_DIAGRAMS_REL, REVIEW_REL, SEARCH_FILES, TREE_CHECK_DEST, TREE_CHECK_REL, WORK_DEST, WORK_RENDER, inKit } from './shared.mts';

// ------------------------------------------------------------ seam A's copy set and overlay

/** Where a harness's files go, as the record keeps it: only the parts this pact writes. */
export function targetsOf(h) {
  const p = builtParts(h);
  return { id: h.id, ...(p.rules ? { rules: h.rules.path } : {}), ...(p.agents ? { agents: h.agents.dir } : {}), ...(p.commands ? { commands: h.commands.dir } : {}), ...(p.skills ? { skills: h.skills.dir } : {}), ...(p.settings ? { settings: h.hooks.file } : {}) };
}

/**
 * Seam A's --harness value for the harnesses that are in: `none`, or each id with the parts it takes; `guard` for wired harnesses and `claudeGuard` for Claude Code.
 */
export function harnessArg(harnesses, opts: boolean | { guard?: boolean, claudeGuard?: boolean } = false) {
  const { guard, claudeGuard } = typeof opts === 'object' && opts !== null ? opts : { guard: Boolean(opts), claudeGuard: false };
  const list = harnesses.map(h => {
    const p = builtParts(h);
    const takesGuard = (guard && p.guard) || (claudeGuard && h.id === 'claude');
    const parts = ['rules', 'agents', 'commands', 'search', ...(takesGuard ? ['guard'] : [])].filter(k => k === 'guard' || p[k]);
    return `${h.id}:${parts.length ? parts.join('+') : 'none'}`;
  });
  return list.length ? list.join(',') : 'none';
}

/**
 * The copy set by the install's own reading of the stage (#203, S8): a list
 * of [staged path, destination] pairs, one source to one or more destinations.
 * A destination is a path under the neutral home, or `@<harness>/<part>` for a
 * harness's own file. A pact command installs only when `commands` names it, a
 * pact tool only when `tools` names it, and a gate file only as a BUILDER_KIT
 * entry under .pact/builder/. A harness with a render in the stage takes its
 * parts from there alone; any other takes them from pact/. A rendered skill
 * installs into the neutral home with its command. With no harness in, nothing
 * installs. A staged file of no known kind pairs with null, which no INSTALL
 * line can match.
 */
export function expectedCopySet(stagedRels, commands = [], tools = [], compact = false, harnesses = [], guard = false, claudeGuard = false, usage = false) {
  const out = [];
  const kitOn = commands.includes(KIT_COMMAND);
  const rels = [...stagedRels];
  const rendered = new Set(rels.flatMap(rel => (rel.startsWith(RENDERED_REL) && rel !== WORK_RENDER ? [rel.split('/')[1]] : [])));
  const parts = harnesses.map(h => ({ id: h.id, ...builtParts(h) }));
  const pact = (rel, dest) => {
    if (harnesses.length) out.push([rel, dest]);
  };
  const guarded = (guard && parts.some(p => p.guard)) || (claudeGuard && parts.some(p => p.id === 'claude'));
  const each = (rel, part, tail) => {
    for (const p of parts) if (p[part] && !rendered.has(p.id)) out.push([rel, `@${p.id}/${tail}`]);
  };
  for (const rel of rels) {
    if (rel.startsWith(RENDERED_REL)) {
      const skill = /^rendered\/skills\/pact-([^/]+)\/(SKILL\.md|agents\/openai\.yaml)$/.exec(rel);
      const own = /^rendered\/([^/]+)\/(?:(rules)\.md|(agents)\/([^/]+\.(?:md|toml))|(commands)\/pact\/([^/]+)\.md)$/.exec(rel);
      if (rel === WORK_RENDER) pact(rel, WORK_DEST);
      else if (skill && PACT_COMMANDS.includes(skill[1])) {
        if (commands.includes(skill[1])) pact(rel, `${SKILLS_DEST}pact-${skill[1]}/${skill[2]}`);
      } else if (own && own[1] !== 'skills') {
        const [, id, rules, agents, agent, , command] = own;
        const part = rules ? 'rules' : agents ? 'agents' : 'commands';
        if (command !== undefined && !PACT_COMMANDS.includes(command)) out.push([rel, null]);
        else if (command === undefined || commands.includes(command)) {
          if (parts.some(p => p.id === id && p[part])) out.push([rel, `@${id}/${rules ? 'rules' : agents ? `agents/${agent}` : `commands/pact/${command}.md`}`]);
        }
      } else out.push([rel, null]);
      continue;
    }
    if (kitOn && inKit(rel)) pact(rel, `${KIT_DEST}${rel}`);
    if (rel.startsWith('gates/') || rel.startsWith('harnesses/') || rel === 'AGENTS.md' || rel === OVERLAY_REL || rel === KIT_RULES_REL) continue;
    // The audit gate's exceptions (PACT-290) stay in the repo.
    if (rel === 'pact/deps/audit-ignore.json') continue;
    // A builder or kit file goes only to the kit; one the kit doesn't list pairs with null.
    if (rel.startsWith('builder/') || KIT_EXTRA.includes(rel)) {
      if (!inKit(rel)) out.push([rel, null]);
      continue;
    }
    let m;
    if ((m = /^pact\/commands\/(.*)$/.exec(rel))) {
      const name = /^([^/]+)\.md$/.exec(m[1])?.[1];
      if (commands.includes(name)) each(rel, 'commands', `commands/pact/${name}.md`);
      else if (!PACT_COMMANDS.includes(name)) out.push([rel, null]);
    } else if ((m = /^pact\/tools\/(.*)$/.exec(rel))) {
      // A pact tool (#280): pact/tools/<name>.mjs to .pact/tools/<name>.mjs.
      const name = /^([^/]+)\.mjs$/.exec(m[1])?.[1];
      if (tools.includes(name)) pact(rel, `${TOOLS_DEST}${name}.mjs`);
      else if (SEARCH_FILES.includes(name) || Object.hasOwn(PACT_MODULES, name)) {
        if ((SEARCH_FILES.includes(name) && parts.some(p => p.search)) || PACT_MODULES[name]?.some(t => tools.includes(t))) pact(rel, `${TOOLS_DEST}${name}.mjs`);
      } else if (!PACT_TOOLS.includes(name)) out.push([rel, null]);
    } else if ((m = /^pact\/hooks\/(.*)$/.exec(rel))) {
      // The pact's hooks (#482): pact/hooks/<name>.mjs to .pact/hooks/<name>.mjs, only while a switch of its own is on.
      const name = /^([^/]+)\.mjs$/.exec(m[1])?.[1];
      const switchOn = { compact, usage, athanor: tools.includes('athanor') };
      if (PACT_HOOKS.includes(name) && HOOK_SWITCH[name].some(s => switchOn[s])) pact(rel, `${HOOKS_DEST}${name}.mjs`);
      else if (!PACT_HOOKS.includes(name)) out.push([rel, null]);
    } else if ((m = /^pact\/guard\/(.*)$/.exec(rel))) {
      // The shared guard: pact/guard/<name>.mjs to .pact/guard/<name>.mjs, only while a guard hook installs, or the athanor hook reads commands with it.
      const name = /^([^/]+)\.mjs$/.exec(m[1])?.[1];
      if ((guarded && GUARD_SCRIPTS.includes(name)) || (tools.includes('athanor') && ATHANOR_GUARD_SCRIPTS.includes(name))) pact(rel, `${GUARD_DEST}${name}.mjs`);
      else if (!GUARD_SCRIPTS.includes(name)) out.push([rel, null]);
    } else if (rel === REVIEW_REL) pact(rel, REVIEW_DEST);
    else if (rel === REVIEW_DIAGRAMS_REL) pact(rel, REVIEW_DIAGRAMS_DEST);
    else if (rel === POSTING_REL) pact(rel, POSTING_DEST);
    else if (rel === TREE_CHECK_REL) pact(rel, TREE_CHECK_DEST);
    else if (rel === RULES_REL) each(rel, 'rules', 'rules');
    else if ((m = /^pact\/agents\/([^/]+\.md)$/.exec(rel))) each(rel, 'agents', `agents/${m[1]}`);
    // The pact's npm packages (PACT-290): the manifest and lockfile; npm installs node_modules beside them.
    else if ((m = /^pact\/deps\/(package\.json|package-lock\.json)$/.exec(rel))) pact(rel, `${DEPS_DEST}${m[1]}`);
    // The one loader for those packages (PACT-297), beside .pact/deps/, which tools, hooks and gate modules import.
    else if (rel === DEPS_LOADER_REL) pact(rel, DEPS_LOADER_DEST);
    else if ((m = /^pact\/workflows\/(.*)$/.exec(rel))) {
      const stem = /^([^/]+)\.md$/.exec(m[1])?.[1];
      if (stem && /^[a-z0-9][a-z0-9-]{0,63}$/.test(stem) && !WINDOWS_RESERVED_RE.test(stem)) pact(rel, `${WORKFLOWS_DEST}${m[1]}`);
      else out.push([rel, null]);
    } else if ((m = /^pact\/references\/(.*)$/.exec(rel))) {
      const stem = /^([^/]+)\.md$/.exec(m[1])?.[1];
      if (stem && /^[a-z0-9][a-z0-9-]{0,63}$/.test(stem) && !WINDOWS_RESERVED_RE.test(stem)) pact(rel, `${REFERENCES_DEST}${m[1]}`);
      else out.push([rel, null]);
    } else out.push([rel, null]);
  }
  return out;
}

/**
 * Each checked destination as a path under the home folder, with the harness it
 * belongs to: `@<harness>/<part>` through that harness's description, and
 * everything else the neutral home's own.
 */
export function resolveDestinations(checked, harnesses) {
  const byId = new Map<string, any>(harnesses.map(h => [h.id, h]));
  return checked.map(([rel, { dest, sha256 }]) => {
    if (!dest.startsWith('@')) {
      if (!dest.startsWith(`${NEUTRAL_REL}/`)) refuse('dest-skip', `unsafe path for an install destination: ${formatPlain(dest)}.`);
      return [rel, { dest, sha256, harness: PACT_ID }];
    }
    const m = /^@([a-z][a-z0-9-]*)\/(?:(rules)|(agents)\/([^/]+)|(commands)\/(pact\/[^/]+))$/.exec(dest);
    const h = m && byId.get(m[1]);
    const part = m?.[2] ? 'rules' : m?.[3] ?? m?.[5];
    const file = m?.[4] ?? m?.[6];
    const badSeg = file && file.split('/').some(s => s === '.' || s === '..');
    const base = h && !badSeg && (part === 'rules' ? h.rules?.path : h[part]?.dir);
    if (!base) refuse('dest-skip', `no harness takes an install destination: ${formatPlain(dest)}.`);
    return [rel, { dest: part === 'rules' ? base : `${base}/${file}`, sha256, harness: h.id }];
  });
}

/**
 * The one hash --apply binds, over every harness's rendered rules and the
 * work file: the hash of one "<id> <hash>" line each, in id order, then a
 * "work <hash>" line; with no harness, the configured render's.
 */
export function boundHash(rules, configured, hash, work = null) {
  if (!rules.length) return configured;
  const lines = [...rules].sort((a, b) => (a.id < b.id ? -1 : 1)).map(r => `${r.id} ${r.sha256}\n`);
  if (work !== null) lines.push(`work ${work}\n`);
  return hash(Buffer.from(lines.join(''), 'utf8'));
}

/**
 * With /scriptorium on, every file the builder kit lists by name is staged, so
 * the builder never installs half a kit (#203 S6). The rules source is the
 * install's own copy, made before this runs.
 */
export function checkKit(on, stagedRels) {
  if (!on.includes(KIT_COMMAND)) return;
  const staged = new Set(stagedRels);
  const missing = BUILDER_KIT.filter(rel => !staged.has(rel));
  if (missing.length) refuse('kit-incomplete', `the commit holds /${KIT_COMMAND} but not all of its builder kit: ${missing.map(formatPlain).join(', ')}.`);
}

/**
 * The pact commands that install: `DEFAULT_COMMANDS` whenever staged and not
 * listed in `off`, `KIT_COMMAND` whenever its file is in the commit (#262),
 * and those `listed` in `commands`, in `PACT_COMMANDS` order. A project
 * install installs none.
 */
export function commandsOn(listed, stagedRels, off = []) {
  const staged = new Set(stagedRels);
  return PACT_COMMANDS.filter(c => listed.includes(c) || (staged.has(`pact/commands/${c}.md`) && (c === KIT_COMMAND || (DEFAULT_COMMANDS.includes(c) && !off.includes(c)))));
}

/**
 * Seam A's INSTALL lines against the install's own reading (S6, S-2, #203
 * S8): the same pairs and hashes exactly, each pair listed once, and a gate
 * file only as a kit entry at its kit path. Returns [[staged path, { dest,
 * sha256 }], ...] in seam A's order.
 */
export function matchCopySet(lines, expected, stagedHashes, commit) {
  const checked = [];
  const pairs = new Map();
  for (const l of lines) {
    const m = /^INSTALL ([0-9a-f]{64}) (\S+) (\S+)$/.exec(l);
    if (!m) continue;
    const key = `${m[2]} ${m[3]}`;
    if (pairs.has(key)) refuse('copy-set-twice', 'the check listed one file twice.');
    if (m[2].startsWith('gates/') && !(inKit(m[2]) && m[3] === `${KIT_DEST}${m[2]}`)) refuse('copy-set-gate', `the check listed a gate file for install outside the builder kit: ${formatPlain(m[2])}.`);
    pairs.set(key, m[1]);
    checked.push([m[2], { dest: m[3], sha256: m[1] }]);
  }
  let ok = pairs.size === expected.length;
  for (const [rel, dest] of expected) {
    if (!ok) break;
    ok = dest !== null && stagedHashes.has(rel) && pairs.get(`${rel} ${dest}`) === stagedHashes.get(rel);
  }
  if (!ok) refuse('copy-set-mismatch', `the check's copy set does not match the install's own reading of commit ${commit}.`);
  return checked;
}

/**
 * The pact commands against the owner's skills folder (#203, S8): a skill
 * of the same name runs in place of the command, so anything at
 * .claude/skills/<name>, a folder, a file or a link, refuses. `present(rel)`
 * tests presence without following a link; nothing else in the folder is read.
 */
export function checkSkillClash(commands, present) {
  for (const name of commands) {
    const rel = `${CLAUDE_SKILLS_REL}/pact-${name}`;
    const remedy = name === KIT_COMMAND
      ? ''
      : DEFAULT_COMMANDS.includes(name)
        ? `, or add ${name} to commandsOff in ${CONFIG_REL} (and remove it from commands if listed)`
        : `, or take ${name} out of the commands list`;
    if (present(rel)) refuse('command-skill-clash', `${rel} exists in your home folder, and Claude Code would run that skill in place of the pact command /pact:${name}. Rename or move it${remedy}.`);
  }
}

/**
 * A command, tool, kit, review, playbook or reference file the install would add over a live file its
 * record does not list (#203 S8, #261 S5): refused, never overwritten. Agents
 * keep today's first-install behaviour, and rules files have their own refusal
 * (unrecordedRules). `live(rel)` is the plan's live state; `commandDirs` the
 * harnesses' commands folders.
 */
export function checkNewPaths(repoFiles, record, live, commandDirs = []) {
  const listed = new Set(record ? record.files.map(e => e.path) : []);
  for (const rel of repoFiles.keys()) {
    const command = commandDirs.find(d => rel.startsWith(`${d}/`));
    const always = rel === REVIEW_DEST || rel === REVIEW_DIAGRAMS_DEST || rel === POSTING_DEST || rel === TREE_CHECK_DEST || rel === WORK_DEST || rel === SEARCH_DEST || rel.startsWith(KIT_DEST) || rel.startsWith(HOOKS_DEST) || rel.startsWith(SKILLS_DEST) || rel === `${command}/pact/${KIT_COMMAND}.md`;
    const workflow = rel.startsWith(WORKFLOWS_DEST);
    const reference = rel.startsWith(REFERENCES_DEST);
    if (!(command || always || workflow || reference || rel.startsWith(TOOLS_DEST)) || listed.has(rel)) continue;
    let next;
    if (always || reference) next = 'Move it out of the way, then install again.';
    else if (workflow) next = 'Move it out of the way, or rename your custom playbook, then install again.';
    else if (rel.startsWith(TOOLS_DEST)) next = 'Move it, or take its name out of the tools list.';
    else {
      const m = /^pact\/([^/]+)\.md$/.exec(rel.slice(command.length + 1));
      const name = m?.[1];
      next = name && DEFAULT_COMMANDS.includes(name)
        ? `Move it, or add ${name} to commandsOff in ${CONFIG_REL} (and remove it from commands if listed).`
        : 'Move it, or take its name out of the commands list.';
    }
    if (live(rel).exists) refuse('unlisted-live', `${formatPlain(rel)} already exists, and the install record does not list it, so the pact did not put it there. ${next}`);
  }
}

/** The rules targets that hold something the record doesn't list: the pact owns the whole file, so the apply refuses. */
export function unrecordedRules(rulesPaths, record, live) {
  const listed = new Set(record ? record.files.map(e => e.path) : []);
  return rulesPaths.filter(rel => !listed.has(rel) && live(rel).exists);
}

/**
 * The Commands block of a dry run (#203, S7, PACT-141): every pact command, on
 * or off, how defaults can be turned off with commandsOff and opt-in ones on
 * with commands, and a NOTE when a legacy commands list still names scriptorium.
 */
export function commandsBlock(on, stagedRels, listed = [], off = []) {
  const staged = new Set(stagedRels);
  const out = ['Commands:'];
  for (const name of PACT_COMMANDS) {
    const here = staged.has(`pact/commands/${name}.md`);
    const always = name === KIT_COMMAND && here;
    const isDefault = DEFAULT_COMMANDS.includes(name);
    const status = always
      ? 'on, always: part of the pact, with the builder kit under .pact/builder/'
      : on.includes(name)
        ? (isDefault ? 'on (default)' : 'on (opt-in)')
        : isDefault
          ? (off.includes(name) ? 'off (disabled in commandsOff)' : 'off')
          : 'off (opt-in)';
    out.push(`  /pact:${name}: ${status}${here ? '' : ' (not in this commit)'}`);
  }
  const defExample = DEFAULT_COMMANDS.find(name => name !== KIT_COMMAND && staged.has(`pact/commands/${name}.md`));
  const optExample = PACT_COMMANDS.find(name => !DEFAULT_COMMANDS.includes(name) && staged.has(`pact/commands/${name}.md`));
  if (defExample && optExample) out.push(`  Default commands install automatically unless listed in ${CONFIG_REL} under "commandsOff" (for example: "commandsOff": ["${defExample}"]). To turn on opt-in commands, list them under "commands" (for example: "commands": ["${optExample}"]).`);
  else if (defExample) out.push(`  Default commands install automatically unless listed in ${CONFIG_REL} under "commandsOff" (for example: "commandsOff": ["${defExample}"]).`);
  else if (optExample) out.push(`  To turn an opt-in command on, list its name in ${CONFIG_REL}, for example: "commands": ["${optExample}"].`);
  else out.push('  No configurable pact command is in this commit.');
  for (const name of on) {
    if (DEFAULT_COMMANDS.includes(name)) continue;
    out.push(`  WARN: the user configuration turns on the pact command /pact:${name}; it installs as commands/pact/${name}.md in each harness's commands folder, or as skill pact-${name} in ~/.pact/skills.`);
  }
  if (listed.includes(KIT_COMMAND) && staged.has(`pact/commands/${KIT_COMMAND}.md`)) out.push(`  NOTE: ${CONFIG_REL} lists ${KIT_COMMAND}, which now always installs; take it out of the list, since an older pact refuses it.`);
  return out;
}

/** Dry-run upgrade notice when an existing config sets commands without commandsOff and new default commands install (PACT-141). */
export function commandsUpgradeNote(parsed, on, project = false) {
  if (project || parsed.config.kind !== 'user' || !parsed.commandsKeyPresent || parsed.commandsOffKeyPresent) return null;
  const added = on.filter(c => c !== KIT_COMMAND && DEFAULT_COMMANDS.includes(c) && !parsed.commands.includes(c));
  if (!added.length) return null;
  return `  NOTE: default pact commands now install automatically (${added.map(c => `/pact:${c}`).join(', ')}); add any you do not want to "commandsOff" in ${CONFIG_REL}.`;
}

/**
 * The Tools block of a dry run (#280): every pact tool, on or off, how to turn
 * one on, and a WARN line for each tool on, naming where it installs and what
 * it does. `model` is the configuration's decision model, or null; `identity`
 * is whether the agent-identity switch is on. `hintGone` is what the
 * configuration still names of the removed coverage hint, for one line.
 */
export function toolsBlock(on, stagedRels, model = null, identity = false, hintGone = []) {
  const staged = new Set(stagedRels);
  const out = ['Tools:'];
  for (const name of PACT_TOOLS) out.push(`  ${name}: ${on.includes(name) ? 'on' : 'off'}${staged.has(`pact/tools/${name}.mjs`) ? '' : ' (not in this commit)'}`);
  const example = PACT_TOOLS.find(name => staged.has(`pact/tools/${name}.mjs`));
  out.push(example ? `  To turn one on, list its name in ${CONFIG_REL}, for example: "tools": ["${example}"]` : '  No pact tool that can be turned on is in this commit.');
  // The agent-identity switch never turns signet on, so its dry run says how.
  if (identity && !on.includes('signet')) out.push("  INFO: signet, the agent's password-manager tool, is off: add `signet` to tools to turn it on (docs/signet.md)");
  // linear-app mints through signet, so without it every mint refuses.
  if (on.includes('linear-app') && !on.includes('signet')) out.push('  WARN: linear-app is on but signet is off: every mint goes through signet, so add `signet` to tools (docs/linear-app.md)');
  for (const name of on) out.push(`  WARN: the user configuration turns on the pact tool ${name}; it installs to ${TOOLS_DEST}${name}.mjs${TOOL_WARNS[name]}`);
  // PACT-81: a new installer learns clef's next step from the install itself.
  if (on.includes('clef')) out.push(`  clef next step: run \`node ~/.pact/tools/clef.mjs setup${model === 'clef-full' ? ' --variant full' : ''}\`, then the same with \`--yes\`; docs/clef.md says what it does.`);
  if (hintGone.length) out.push(`  NOTE: the pact removed the coverage hint, so this install skips ${hintGone.map(n => `\`${n}\``).join(' and ')} in ${CONFIG_REL}; you need not change the file.${hintGone.includes('jev') ? ' If you set TYPESAFE_API_KEY for it, unset it and revoke the key.' : ''}`);
  return out;
}

/** Seam A's one SETTINGS line, bound to the staged overlay's bytes (S6, S-3). Returns the overlay as a settings map. */
export function checkOverlay(lines, overlayHash, stagedHash, overlayText) {
  const settings = lines.filter(l => l.startsWith('SETTINGS '));
  const m = settings.length === 1 ? /^SETTINGS ([0-9a-f]{64}) pact\/settings\.overlay\.json$/.exec(settings[0]) : null;
  if (!m) refuse('overlay-line', 'the check did not report exactly one settings overlay hash.');
  if (stagedHash === undefined) refuse('overlay-missing', 'the commit holds no settings overlay.');
  if (overlayHash !== m[1] || overlayHash !== stagedHash) refuse('overlay-hash', "the settings overlay's hash does not match the one the check passed.");
  const overlay = readSettings(overlayText);
  if (overlay === null) refuse('overlay-not-object', 'the settings overlay is not a JSON object.');
  return overlay;
}

// ------------------------------------------------------------ the plan

// The settings and hooks files the known harnesses read: merged by key, never copied over or deleted.
const MERGED_FILES = Object.freeze(['.claude/settings.json', '.claude.json', '.codex/hooks.json', '.gemini/config/hooks.json', '.gemini/antigravity-cli/settings.json']);

/**
 * Never deleted, overwritten or listed, whatever the record says: normalised as
 * Windows reads a name. `merged` adds the hooks files the person's own harness
 * descriptions name.
 */
export function isProtected(rel, merged = []) {
  const n = windowsName(rel);
  if (isSecretStore(rel)) return true;
  if ([...MERGED_FILES, ...merged].some(f => f.toLowerCase() === n)) return true;
  if (/^\.claude\/(projects|memory|skills|handover)(\/|$)/.test(n)) return true;
  return /^\.pact\/((install|config|builder|github|linear)\.json$|gh-app-|(blocks|presets|backups|handoffs|source)(\/|$))/.test(n);
}

const THROUGH_LINK = 'path through a link';
/** Refuses a path skipReason turned down: a link in the home folder is a mistake of its own, with its own next step. */
const refuseDest = (why: string, what: string, path: string) => refuse(why === THROUGH_LINK ? 'dest-link' : 'dest-skip', `${why} for ${what}: ${formatPlain(path)}.`);

/** Null when a record or install path is safe to act on; otherwise why not (S6, L1). `throughLink` is the I/O test. */
export function skipReason(rel, throughLink, merged = []) {
  if (typeof rel !== 'string' || !rel || /^([\\/]|[A-Za-z]:)/.test(rel) || /(^|[\\/])\.\.([\\/]|$)/.test(rel)) return 'unsafe path';
  if (isProtected(rel, merged)) return 'protected path';
  if (!isCanonical(rel)) return 'non-canonical path';
  if (throughLink(rel)) return THROUGH_LINK;
  return null;
}

const oneFile = (rel, dir, ext) => Boolean(dir) && rel.startsWith(`${dir}/`) && ext.test(rel.slice(dir.length + 1));
const commandFile = (rel, dir) => oneFile(rel, dir, /^(?:pact\/)?[^/]+\.md$/);
/** An agent file, in either format a harness reads: Markdown, or Codex's TOML. */
const agentFile = (rel, dir) => oneFile(rel, dir, /^[^/]+\.(?:md|toml)$/);

/** A file of a skill folder the install copied where it could not link one. */
const skillCopy = (rel, dir) => Boolean(dir) && rel.startsWith(`${dir}/`) && /^[a-z0-9][a-z0-9-]*\/(?:SKILL\.md|agents\/openai\.yaml)$/.test(rel.slice(dir.length + 1));

/**
 * Whether the install may act on `rel` for `harness`: the neutral home for the
 * pact's own files, and otherwise only a harness's rules file, an agent or
 * command file directly in its folder, or a copied skill's file. `targets` holds the target sets of
 * this run's harnesses and of the record's, so a harness taken out, or moved,
 * can still be cleared.
 */
export function inTargets(rel, harness, targets) {
  if (typeof rel !== 'string') return false;
  const neutral = rel.toLowerCase().startsWith(`${NEUTRAL_REL}/`);
  if (harness === PACT_ID) return neutral;
  return !neutral && targets.some(t => t.id === harness && (rel === t.rules || agentFile(rel, t.agents) || commandFile(rel, t.commands) || skillCopy(rel, t.skills)));
}

/** The live destinations of the copy set (S6, L1): each must be safe, and no two may fold to one name. */
export function installDestinations(checked, throughLink, merged = []) {
  const repoFiles = new Map();
  const sourceOf = new Map();
  const harnessOf = new Map();
  const seen = new Set();
  for (const [rel, { dest, sha256, harness }] of checked) {
    const why = skipReason(dest, throughLink, merged);
    if (why) refuseDest(why, 'an install destination', dest);
    if (seen.has(dest.toLowerCase())) refuse('dest-twice', `two files install to ${dest}.`);
    seen.add(dest.toLowerCase());
    repoFiles.set(dest, sha256);
    sourceOf.set(dest, rel);
    harnessOf.set(dest, harness);
  }
  return { repoFiles, sourceOf, harnessOf };
}

/** The old builder agents' paths in Claude Code's agents folder, which a first install deletes (#262). */
export const retiredPaths = targets => targets.filter(t => t.id === 'claude' && t.agents).flatMap(t => RETIRED.map(r => `${t.agents}/${r.slice('agents/'.length)}`));

/** Whether a live file still holds what `hash` names: the same bytes, or the same text with other line endings (PACT-446). */
const unedited = (s, hash) => s.sha256 === hash || (s.textSha256 ?? []).includes(hash);

/**
 * The plan (S6, L2 and L3), from the record, the repo's files and each live
 * path's state ({ exists, file, sha256, textSha256 }, by `live(rel)`): drift,
 * overwrite, add, delete and unchanged. A file whose line endings alone
 * changed is no drift, and is overwritten with the pact's bytes. A first install deletes only the retired agents.
 * `targets` bounds what a record entry may name, and holds the agents folders.
 */
export function plan(record, repoFiles, live, throughLink, targets = [], merged = []) {
  const drift = [];
  const overwrite = [];
  const add = [];
  let del = [];
  const warnings = [];
  // #262: an agent file the pact didn't write, or changed since it wrote it, is the person's: never overwritten, deleted or recorded.
  const yours = [];
  const isAgent = rel => targets.some(t => agentFile(rel, t.agents));
  let same = 0;
  if (record) {
    const entries = [];
    for (const e of record.files) {
      const why = skipReason(e.path, throughLink, merged) ?? (inTargets(e.path, e.harness, targets) ? null : "path outside its harness's folders");
      if (why) warnings.push(`${why} in the install record, skipped: ${e.path ?? ''}`);
      else entries.push(e);
    }
    for (const e of entries) {
      const s = live(e.path);
      // A deleted agent file comes back as an add, not as drift.
      if (isAgent(e.path) && !s.exists) continue;
      // A changed regular file is the person's; anything else at the path (a folder, say) is drift, so the install stops.
      if (isAgent(e.path) && s.file && !unedited(s, e.sha256.toLowerCase())) yours.push(e.path);
      else if (!s.file) drift.push(`${e.path} (deleted since the install)`);
      else if (!unedited(s, e.sha256.toLowerCase())) drift.push(`${e.path} (changed since the install)`);
    }
    del = entries.filter(e => !repoFiles.has(e.path) && live(e.path).exists && !yours.includes(e.path)).map(e => e.path);
  } else del = retiredPaths(targets).filter(r => live(r).exists);
  const listed = new Set(record ? record.files.map(e => e.path) : []);
  for (const [rel, sha] of repoFiles) {
    const s = live(rel);
    if (yours.includes(rel)) continue;
    // An agent file of the person's, with a pact agent's name: theirs, unless it holds the pact's own text.
    if (isAgent(rel) && s.exists && !listed.has(rel) && !(s.file && unedited(s, sha))) {
      yours.push(rel);
      continue;
    }
    if (!s.file) add.push(rel);
    else if (s.sha256 !== sha) overwrite.push(rel);
    else same++;
  }
  return { drift, overwrite, add, delete: del, warnings, same, yours };
}

/**
 * The dry run's line for each live agent file that carries a retired agent's
 * name and that this install does not delete (#302, S8): the file is not the
 * pact's, so the install leaves it as is. Without the line such a file drops
 * out of every dry run, because the plan looks only at names in its payload.
 * `exists(rel)` is the live state; `deleting` is the plan's delete list. The
 * line holds a harness's agents folder and the constant name only.
 */
export function retiredAgentLines(exists, deleting, dir) {
  return RETIRED_AGENTS.filter(a => exists(`${dir}/${a}.md`) && !deleting.includes(`${dir}/${a}.md`))
    .map(a => `WARN: ${dir}/${a}.md is named for ${a}, an agent the pact retired; the file is not the pact's, so the install leaves it as is.`);
}

// ------------------------------------------------------------ the skill links

/**
 * Each skill folder the harnesses are to hold: one per path, for the first harness that reads it, a copy when any
 * that reads it takes copies. With `skill-copies-posix`, a harness gets copies on macOS and Linux and a link on
 * Windows, where `relink` lets a copy an older install made become a link (PACT-398).
 */
export function skillsWanted(harnesses, names, platform: NodeJS.Platform) {
  const out = new Map();
  for (const h of harnesses) {
    if (!builtParts(h).skills) continue;
    for (const name of names) {
      const skill = `pact-${name}`;
      const path = `${h.skills.dir}/${skill}`;
      const key = path.toLowerCase();
      if (!out.has(key)) out.set(key, { harness: h.id, path, target: `${SKILLS_DEST}${skill}` });
      if (h.capabilities.includes('skill-copies')) out.get(key).copy = true;
      if (h.capabilities.includes('skill-copies-posix')) out.get(key)[platform === 'win32' ? 'relink' : 'copy'] = true;
    }
  }
  return [...out.values()];
}

/** Why a link, recorded or wanted, is not one the install may act on, or null: a skill's name directly in its harness's skills folder, pointing at that skill, through no linked folder. */
function linkReason(l, targets, throughLink, merged) {
  const cut = l.path.lastIndexOf('/');
  const dir = l.path.slice(0, cut);
  const name = l.path.slice(cut + 1);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name) || l.target !== `${SKILLS_DEST}${name}`) return 'unsafe path';
  if (!targets.some(t => t.id === l.harness && t.skills === dir)) return "path outside its harness's folders";
  // The path itself may be the link, so the link test stops at the folder that holds it.
  return skipReason(l.path, () => throughLink(dir), merged);
}

/**
 * What the skill folders need. `state(path, target)` is the live answer:
 * 'absent', 'ours' (a link to the target) or 'other'. `add` is linked, `copy`
 * copied (the harness takes copies, no link can be made, or the record already
 * lists one), `keep`
 * linked already, `remove` a recorded link no harness takes, `yours` a path the
 * record doesn't list, left as is, `drift` a recorded link that became
 * something else, and `blocked` a wanted path the install may not act on, for
 * checkLinks. A recorded link that is gone is made again. A recorded copy goes to
 * `add` instead when it is a `relink` folder, a link can be made, and
 * `onlyOurs(path)` says it holds nothing but the recorded files.
 */
export function linkPlan({ wanted, record, targets, state, canLink, throughLink, merged = [], onlyOurs }) {
  const out = { add: [], copy: [], keep: [], remove: [], yours: [], drift: [], blocked: [], warnings: [] };
  const files = record ? record.files : [];
  const copied = path => files.some(f => f.path?.toLowerCase().startsWith(`${path.toLowerCase()}/`));
  const recorded = new Map();
  for (const l of record ? record.links : []) {
    const why = linkReason(l, targets, throughLink, merged);
    if (why) out.warnings.push(`${why} in the install record, skipped: ${l.path}`);
    else recorded.set(l.path.toLowerCase(), l);
  }
  const changed = l => out.drift.push({ harness: l.harness, line: `${l.path} (the pact's skill link changed since the install)` });
  const taken = new Set();
  for (const w of wanted) {
    const why = linkReason(w, targets, throughLink, merged);
    if (why) {
      out.blocked.push({ path: w.path, why });
      continue;
    }
    const key = w.path.toLowerCase();
    taken.add(key);
    const now = state(w.path, w.target);
    if (recorded.has(key) && now !== 'absent') {
      if (now === 'ours') out.keep.push(w);
      else changed(w);
    } else if (copied(w.path)) (w.relink && !w.copy && canLink && onlyOurs(w.path) ? out.add : out.copy).push(w);
    else if (now !== 'absent') out.yours.push(w);
    else (canLink && !w.copy ? out.add : out.copy).push(w);
  }
  for (const [key, l] of recorded) {
    if (taken.has(key)) continue;
    const now = state(l.path, l.target);
    if (now === 'ours') out.remove.push(l);
    else if (now !== 'absent') changed(l);
  }
  return out;
}

/** The first skill folder the install may not act on refuses, as a file's destination does. */
export function checkLinks({ blocked }) {
  if (blocked.length) refuseDest(blocked[0].why, 'a skill folder', blocked[0].path);
}

/** A copied skill's files as destinations: each file the neutral home gets for it, installed into its folder as well. */
export const copyDestinations = (copy, destinations) => copy.flatMap(w => destinations
  .filter(([, d]) => d.dest.startsWith(`${w.target}/`))
  .map(([rel, d]) => [rel, { dest: `${w.path}${d.dest.slice(w.target.length)}`, sha256: d.sha256, harness: w.harness }]));

/** The folders a deleted skill copy may leave empty, deepest first. */
export function skillFolders(deleted, targets) {
  const out = new Set<string>();
  for (const rel of deleted) {
    for (const { skills } of targets) {
      if (!skillCopy(rel, skills)) continue;
      const parts = rel.split('/');
      const root = skills.split('/').length + 1;
      for (let n = parts.length - 1; n >= root; n--) out.add(parts.slice(0, n).join('/'));
    }
  }
  return [...out].sort((a, b) => b.split('/').length - a.split('/').length);
}

/** The kit folders a deleted builder-kit file may leave empty, deepest first. */
export function kitFolders(deleted) {
  const out = new Set<string>();
  for (const rel of deleted) {
    if (typeof rel !== 'string' || !isCanonical(rel)) continue;
    const parts = rel.split('/');
    if (parts.length < 4 || parts[0].toLowerCase() !== '.pact' || parts[1].toLowerCase() !== 'builder') continue;
    for (let n = parts.length - 1; n >= 3; n--) out.add(parts.slice(0, n).join('/'));
  }
  return [...out].sort((a, b) => b.split('/').length - a.split('/').length || (a < b ? -1 : a > b ? 1 : 0));
}

/** The dry run's lines for one harness's links. */
export const linkLines = (plan, harness) => [
  ...plan.add.filter(l => l.harness === harness).map(l => `  link ${l.path} -> ${l.target}`),
  ...plan.remove.filter(l => l.harness === harness).map(l => `  unlink ${l.path}`),
];

export const NO_LINK_LINE = 'WARN: a skill link cannot be made on this machine, so each new skill folder is copied instead.';

// ------------------------------------------------------------ what an apply could not remove

/** A folder of old packages the apply could not delete (PACT-453). @param {string} name */
export const depsLeftLine = name => `WARN: ~/.pact/deps/${name} could not be deleted; a program may still be using it. The packages in use are the right ones, and each apply tries again.`;
/** A folder the apply removes once it is empty, and could not remove or check. @param {string} rel */
export const folderLeftLine = rel => `WARN: ~/${formatPlain(rel)} could not be checked or removed; a program may still be using it. It can stay; if it is empty, you can delete it later.`;
