// The pact's usage mod (PACT-364), a Claude Code plugin the install puts in
// ~/.claude/skills/pact-usage/. Claude Code runs no status line in its desktop
// app, so this saves the figures there: whenever Claude Code measures its
// usage, it writes the 5-hour and weekly share and reset to
// ~/.pact/usage/claude.json, the file usage-pause.mjs reads, in the shape its
// snapshot command writes. It reads nothing else but the home folder's path, sends nothing, and an error
// leaves the last figures in place.

/** @param {(event: string, hook: ($: any, e: any, next: (e: any) => any) => any) => void} on */
export const register = on => {
  on('session.measure', async ($, e, next) => {
    try {
      const window = (/** @type {string} */ kind) => {
        const w = e.rateLimits.find((/** @type {any} */ l) => l.kind === kind);
        const resets = Math.floor(Date.parse(w?.resetsAt) / 1000);
        return Number.isFinite(w?.percentUsed) && resets > 0 ? { used_pct: w.percentUsed, resets_at: resets } : null;
      };
      const [five_hour, weekly] = [window('five_hour'), window('seven_day')];
      if (five_hour !== null || weekly !== null) {
        const at = Math.floor((await $.clock.now()) / 1000);
        // The home folder as the hook's Node finds it. Never a path from the plugin's own folder: ~/.claude may be a link.
        const home = $.plugin.root.startsWith('/') ? await $.env.get('HOME') : await $.env.get('USERPROFILE');
        if (home) {
          const file = `${home}/.pact/usage/claude.json`;
          const tmp = `${file}.${Math.random().toString(36).slice(2)}.tmp`;
          await $.fs.write(tmp, `${JSON.stringify({ schema: 1, harness: 'claude', at, five_hour, weekly, unknown: [] })}\n`);
          await $.fs.rename(tmp, file);
        }
      }
    } catch {
      // The next measurement tries again.
    }
    return next(e);
  });
};
