// The pact's command-line words (PACT-289): node:util parseArgs reads them, and
// this module hands each tool its words as the tools have always read them. An
// option is `--name` as its own word, and a valued option's value is the next
// word. `--name=value`, a short option, a switch given a value (`--apply=false`)
// and `--` are words no option takes, unless the caller lets one in. Each tool
// keeps its own refusals and NEXT lines.
//
// A module, not a tool: it has no command, and nothing here runs on import.

import { parseArgs } from 'node:util';

/**
 * @typedef {{ name: string, value: string | undefined, inline: boolean, at: number }} OptionWord
 *   An option `types` names, as typed. `value` is undefined for a switch, and for a valued option with no word after it.
 * @typedef {{ word: string, at: number }} OtherWord  Any other word, once each.
 * @typedef {{ rest: string[], at: number }} RestWords  The words after `--`, when the caller takes them.
 */

/**
 * `argv`'s words in order, each with its index in `argv` as `at`.
 * @param {string[]} argv
 * @param {Record<string, 'string' | 'boolean'>} types each option's name, without its dashes, and its type
 * @param {{ inline?: boolean, rest?: boolean }} [allow] inline: a valued option may be `--name=value`; rest: `--` ends the options
 * @returns {Array<OptionWord | OtherWord | RestWords>}
 */
export function readArgs(argv, types, allow = {}) {
  const options = Object.fromEntries(Object.entries(types).map(([name, type]) => [name, { type }]));
  /** @type {Array<OptionWord | OtherWord | RestWords>} */
  const out = [];
  let last = -1;
  for (const t of parseArgs({ args: argv, options, strict: false, allowPositionals: true, tokens: true }).tokens) {
    if (t.kind === 'option-terminator' && allow.rest) {
      out.push({ rest: argv.slice(t.index + 1), at: t.index });
      break;
    }
    const inline = t.kind === 'option' && t.inlineValue === true;
    if (t.kind === 'option' && t.rawName === `--${t.name}` && Object.hasOwn(types, t.name) && (!inline || (allow.inline && types[t.name] === 'string'))) {
      out.push({ name: t.name, value: t.value, inline, at: t.index });
    } else if (t.index !== last) out.push({ word: argv[t.index], at: t.index });
    last = t.index;
  }
  return out;
}
