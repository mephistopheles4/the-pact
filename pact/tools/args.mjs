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
 * @param {{ inline?: boolean, rest?: boolean, dashValue?: boolean }} [allow] inline: a valued option may be `--name=value`;
 *   rest: `--` ends the options; dashValue false: a word starting `--` is never a value, so the option has none and that word is read next
 * @returns {Array<OptionWord | OtherWord | RestWords>}
 */
export function readArgs(argv, types, allow = {}) {
  const options = Object.fromEntries(Object.entries(types).map(([name, type]) => [name, { type }]));
  /** @type {Array<OptionWord | OtherWord | RestWords>} */
  const out = [];
  // parseArgs reads every word after `--` as a positional, and a valued option takes any next word, so each
  // of those is read again from the word after it, as the tools always have.
  let from = 0;
  read: while (from < argv.length) {
    let last = -1;
    for (const t of parseArgs({ args: argv.slice(from), options, strict: false, allowPositionals: true, tokens: true }).tokens) {
      const at = t.index + from;
      if (t.kind === 'option-terminator' && allow.rest) {
        out.push({ rest: argv.slice(at + 1), at });
        break read;
      }
      const inline = t.kind === 'option' && t.inlineValue === true;
      if (t.kind === 'option' && t.rawName === `--${t.name}` && Object.hasOwn(types, t.name) && (!inline || (allow.inline && types[t.name] === 'string'))) {
        if (!inline && allow.dashValue === false && t.value?.startsWith('--')) {
          out.push({ name: t.name, value: undefined, inline, at });
          from = at + 1;
          continue read;
        }
        out.push({ name: t.name, value: t.value, inline, at });
      } else if (at !== last) out.push({ word: argv[at], at });
      last = at;
      if (t.kind === 'option-terminator') {
        from = at + 1;
        continue read;
      }
    }
    break;
  }
  return out;
}
