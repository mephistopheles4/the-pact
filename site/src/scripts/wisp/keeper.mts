// The keeper: Wisp's work down the page. At each heading and each step of the conversation the reader passes, it walks a
// circle once and closes it. The closed ring stays, so the page fills with what is settled. A ring here is that drawn
// circle; wisp.ring() is the ripple it gives off.
import { ease } from '../../../vendor/wisp/skin.js';
import type { Creature, Goal, Work } from './creature.mts';

/** What the next move depends on, for one ring. */
export interface RingState {
  isPassed: boolean;
  isShut: boolean;
  isSeen: boolean;
}

/**
 * Which ring to close next, and which to shut without it: of several passed in one jump, only the last one on screen is
 * played. A ring being played is kept until another one is due, and is never played twice.
 */
export function nextRing(rings: RingState[], playing = -1): { next: number; shut: number[] } {
  const due = rings.flatMap((r, i) => (r.isPassed && (!r.isShut || i === playing) ? [i] : []));
  const next = due.findLast(i => rings[i].isSeen) ?? -1;
  return { next, shut: due.filter(i => i !== next && !rings[i].isShut) };
}

/** Seconds to walk the circle, and how long it stays gathered inside once it is shut. */
const WALK = 1.5;
const STAY = 1.95;
/** The box a ring is drawn in, in radii: the circle and room for its line. */
const BOX = 2.24;
const NS = 'http://www.w3.org/2000/svg';

interface Ring extends Goal {
  svg: SVGElement;
  isPassed: boolean;
}

export function createKeeper(wisp: Creature): Work {
  const { cos, sin, exp, PI } = Math;
  const add = (host: Element, cls: string, tick = '') => {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', `ring ${cls}`);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', `${-BOX / 2} ${-BOX / 2} ${BOX} ${BOX}`);
    host.classList.add('ringed');
    svg.innerHTML = `<circle pathLength="1" r="1" transform="rotate(-90)"/>${tick}`;
    host.append(svg);
    return svg;
  };
  const onHead = (h: Element) => add(h, 'on-head', '<path pathLength="1" d="M-.38 .04L-.1 .32L.42 -.3"/>');
  const onStep = (step: Element) => {
    const drawing = step.querySelector('svg')!.viewBox.baseVal;
    const svg = add(step, 'on-step');
    svg.style.setProperty('--shape', `${drawing.height / drawing.width}`);
    return svg;
  };

  const placeOf = (svg: SVGElement) => {
    const b = svg.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2, r: b.width / BOX, top: b.top, bottom: b.bottom };
  };
  const isShut = (svg: SVGElement) => svg.classList.contains('shut');
  const shut = (svg: SVGElement) => svg.classList.add('shut');

  const close = (svg: SVGElement, isLast: boolean): Ring => ({
    svg,
    isPassed: false,
    from() {
      const p = placeOf(svg);
      return { x: p.x, y: p.y - p.r };
    },
    // It starts curled round the ring, not lying across the heading.
    tail() {
      const p = placeOf(svg);
      return Array.from({ length: 60 }, (_, i) => ({ x: p.x + cos(-PI / 2 - (i * 6) / p.r) * p.r, y: p.y + sin(-PI / 2 - (i * 6) / p.r) * p.r }));
    },
    play(age) {
      const { x, y, r } = placeOf(svg);
      if (age < WALK) {
        const f = ease(age, 0.2, WALK), turn = f * 2 * PI - PI / 2;
        svg.style.setProperty('--f', `${f}`);
        wisp.pose({ aim: { x: x + cos(turn) * r, y: y + sin(turn) * r }, stiff: 26, gather: 0, girth: r > 40 ? 13 : 8.5, heat: 0.6, pal: 'gate' });
      } else {
        shut(svg);
        const s = age - WALK;
        wisp.first('shut', () => wisp.ring(x, y, isLast ? 1.1 : 0.85, isLast ? 420 : r * 4));
        wisp.at(x, y, { girth: r * 0.75, heat: 0.7, pal: 'done', pinch: 1 - 0.5 * exp(-s * 5) * cos(s * 10) });
      }
      return WALK + STAY;
    },
  });

  // In the order they stand on the page.
  const rings = [...document.querySelectorAll('.th h2, .mom .rail, main .w h2')]
    .map((el, i, all) => close(el.matches('.rail') ? onStep(el) : onHead(el), i === all.length - 1));

  return {
    pick() {
      if (wisp.isHomeNear()) return 'home';
      const root = document.documentElement;
      // At the very end of the page nothing more can be scrolled up to the line, so all that is on screen is passed.
      const line = innerHeight * (scrollY + innerHeight >= root.scrollHeight - 2 ? 1 : 0.62);
      const playing = rings.indexOf(wisp.goal() as Ring);
      const states = rings.map((r, i) => {
        if (r.isPassed && isShut(r.svg) && i !== playing) return { isPassed: true, isShut: true, isSeen: false };
        const p = placeOf(r.svg);
        r.isPassed ||= p.y < line;
        return { isPassed: r.isPassed, isShut: isShut(r.svg), isSeen: p.bottom > innerHeight * 0.04 && p.top < innerHeight * 0.96 };
      });
      const { next, shut: skipped } = nextRing(states, playing);
      for (const i of skipped) shut(rings[i].svg);
      return rings[next] ?? null;
    },
    finish() {
      for (const r of rings) shut(r.svg);
    },
  };
}
