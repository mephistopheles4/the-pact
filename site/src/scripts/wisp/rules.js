// Wisp's rules that need no page: when it leaves the banner, how it follows the reader, when it passes by,
// and how strong it may glow under the conversation's words. wisp.js runs them; rules.test.js checks them.
import { light, mix } from '../../../vendor/wisp/skin.js';

/** It leaves the banner once the banner is mostly out of view, or, with a mouse, once the reader has scrolled on. */
export function isLeaving(stage, height, isFine, scrolled) {
  if (stage.bottom < height * 0.4 || stage.top > height) return true;
  return isFine && scrolled > 120;
}

/**
 * The follower: crawl to the pointer, then hover and fade where it caught up, whatever the pointer does then.
 * A new scroll while it fades or after it has gone sends it crawling again. Answers the next state.
 */
export function follow(state, { head, pointer, girth, amp, now, scrolled }) {
  let { phase, restAt, since } = state;
  if (scrolled && (phase === 'fade' || phase === 'idle')) ({ phase, restAt, since } = { phase: 'crawl', restAt: null, since: now });
  if (phase === 'crawl' && Math.hypot(pointer.x - head.x, pointer.y - head.y) < Math.max(16, girth * 0.6)) {
    ({ phase, restAt, since } = { phase: 'hover', restAt: { ...head }, since: now });
  }
  if (phase === 'hover' && now - since > 1.8) ({ phase, since } = { phase: 'fade', since: now });
  if (phase === 'fade' && amp < 0.012) ({ phase, since } = { phase: 'idle', since: now });
  const aim = phase === 'crawl' ? pointer : restAt ?? head;
  return { phase, restAt, since, aim };
}

/**
 * The website's passes, in seconds: the first after the fade, the wait between two, and how long one lasts; and how
 * many it makes before it stays still, so that the motion ends on its own (WCAG 2.2.2) until the next scroll.
 */
export const PASSES = { first: [3, 6], between: [8, 28], lasts: [10, 13], most: 3 };

/** Whether one more pass is due: not past the last one, and not while the install steps are on screen. */
export const isPassDue = (made, isInstallSeen) => made < PASSES.most && !isInstallSeen;

/**
 * Whether a scroll, once it has gone, brings it back: with a mouse at once, and on touch only once the reader has
 * stopped scrolling for a second, so that it does not sit on the words being read.
 */
export const isBackDue = (isFine, sinceScroll) => isFine || sinceScroll >= 1;
export const within = ([least, most], chance) => least + chance * (most - least);

/**
 * How strong it may glow on a dark ground under text: as strong as looks right, and no stronger than leaves the
 * text 4.5 to 1 on each colour of every skin it may show there: it can still be turning from the banner's skins
 * as it crosses the words. Grimoire's rule for the night.
 */
export function glowUnder(text, ground, skins) {
  const own = light(text);
  const colours = skins.flatMap(skin => [0, 3, 6, 9].map(i => skin.slice(i, i + 3)));
  const isReadable = strength => colours.every(colour => {
    const under = light(colour.map((part, i) => Math.min(1, mix(ground[i], 1.08 * mix(part * part, part, 0.28), strength))));
    return (Math.max(own, under) + 0.05) / (Math.min(own, under) + 0.05) >= 4.5;
  });
  let strength = 0.34;
  while (strength > 0.04 && !isReadable(strength)) strength -= 0.01;
  return strength;
}
