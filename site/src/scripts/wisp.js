// Wisp on the main page (PACT-206, PACT-487). The skin is grimoire's creature, copied into vendor/wisp/skin.js. Wisp
// reads the banner and changes none of it.
//
//   banner  it works behind each action as the route plays, waits behind the gate and pulses with it,
//           implodes when the gate is pressed, then helps the stack down at done
//   page    past the banner it closes a ring at each checkpoint the reader passes (wisp/keeper.mts)
//   hand    its tail comes to the link or the button the pointer rests on (wisp/creature.mts)
import { clamp, ease, inkOf, mix } from '../../vendor/wisp/skin.js';
import { createCreature } from './wisp/creature.mts';
import { createKeeper } from './wisp/keeper.mts';

const stage = document.querySelector('.stage');
const gate = stage?.querySelector('.gate');
const plate = gate?.querySelector('.plate');
const talk = document.querySelector('.talk');
const wisp = plate && talk
  ? createCreature({ home: stage, night: talk, softest: inkOf(getComputedStyle(talk.querySelector('.who') ?? talk).color), own: '.gate' })
  : null;

if (wisp) start();

function start() {
  const { cos, exp, hypot, max } = Math;
  const { body, want, appear, ring, swellOf } = wisp;
  const centre = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

  let token = null, tokenSpeed = 0;
  let lastRing = 0;
  let acceptedAt = null;
  let pulseIter = null;
  let heartAt = 0;
  let landed = [false, false, false, false];
  let imploded = false;

  const padded = (r, p) => ({ left: r.left - p, top: r.top - p, right: r.right + p, bottom: r.bottom + p });

  function readRoute() {
    const route = [...stage.querySelectorAll('.route')].find(r => r.getBoundingClientRect().width > 0);
    if (!route) return null;
    const tk = centre(route.querySelector('.tk').getBoundingClientRect());
    const stops = ['you', 'plan', 'build', 'test', 'gate', 'done'].map(k => {
      const g = route.querySelector(`.at-${k}`);
      return { k, node: centre(g.querySelector('.node').getBoundingClientRect()), art: g.querySelector('.art').getBoundingClientRect(), g };
    });
    return { tk, stops };
  }

  function banner(dt) {
    const now = readRoute();
    if (!now) return;
    const cls = stage.classList;
    const page = { x: now.tk.x, y: now.tk.y + scrollY };
    if (token) tokenSpeed = mix(tokenSpeed, hypot(page.x - token.x, page.y - token.y) / max(dt, 1e-3), 0.25);
    token = page;
    const moving = tokenSpeed > 14;
    const dist = s => hypot(s.node.x - now.tk.x, s.node.y - now.tk.y);
    const near = now.stops.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    const atNear = dist(near) < 90;
    const done = now.stops[5];
    const g0 = clamp(now.stops[1].art.width * 0.3, 24, 46);
    Object.assign(want, { stiff: 10, squash: 1, lift: 0, pinch: null, swell: 0, ampRate: 3, focus: null, home: null });

    if (cls.contains('wait')) {
      Object.assign(want, { amp: 0, aim: null });
      return;
    }
    want.amp = 1;
    if (body.amp < 0.03 && acceptedAt === null) {
      const you = now.stops[0].art;
      appear(you.left + you.width / 2, you.bottom - 8);
      body.focus = centre(you);
      body.gather = 1;
    }

    if (cls.contains('accepted')) {
      if (acceptedAt === null) { acceptedAt = wisp.time(); imploded = false; landed = [false, false, false, false]; }
      return deploy(wisp.time() - acceptedAt, now, done, g0);
    }
    acceptedAt = null;

    if (cls.contains('ended') || (near.k === 'gate' && atNear && !moving)) return atGate(g0);

    if (moving || !atNear || near.k === 'done') {
      Object.assign(want, { aim: now.tk, stiff: 11, gather: 0.12, girth: g0 * 0.78, heat: 0.4, pal: 'free' });
      return;
    }
    // Working on one step: it gathers behind the drawing and gives off rings.
    const a = near.art;
    const isYou = near.k === 'you';
    const f = centre(a);
    Object.assign(want, { aim: f, focus: f, gather: 1, girth: isYou ? g0 * 0.85 : g0, heat: isYou ? 0.35 : 1, pal: isYou ? 'free' : 'work', home: padded(a, 14) });
    if (!isYou && wisp.time() - lastRing > 0.85 && body.amp > 0.5) {
      lastRing = wisp.time();
      ring(f.x, f.y, 0.55, 120);
    }
  }

  function atGate(g0) {
    const p = plate.getBoundingClientRect();
    const f = { x: p.left + p.width / 2, y: p.top + p.height * 0.55 };
    const narrow = innerWidth < 600;
    Object.assign(want, { aim: f, focus: f, gather: 1, girth: clamp(p.width * 0.24, 24, g0) * (narrow ? 0.8 : 1), squash: narrow ? 1.35 : 1.8, heat: 0.85, pal: 'gate', home: padded(p, 22) });
    // It pulses with the button's own pulses, and keeps a slower beat once they have stopped.
    const anim = gate.getAnimations({ subtree: true }).find(a => a.animationName === 'pulse');
    const timing = anim?.effect?.getComputedTiming();
    if (timing && timing.progress !== null) {
      if (timing.currentIteration !== pulseIter) {
        pulseIter = timing.currentIteration;
        ring(f.x, f.y, 0.8, 170);
        heartAt = wisp.time();
      }
      want.swell = 0.32 * swellOf(wisp.time() - heartAt);
    } else {
      pulseIter = null;
      if (wisp.time() - heartAt > 3.4) { heartAt = wisp.time(); ring(f.x, f.y, 0.4, 120); }
      want.swell = 0.16 * swellOf(wisp.time() - heartAt, 0.4);
    }
    if (gate.matches(':hover')) { want.heat = 1; want.swell += 0.08; }
  }

  function deploy(a, now, done, g0) {
    const p = plate.getBoundingClientRect();
    const at = { x: p.left + p.width / 2, y: p.top + p.height * 0.55 };
    const stack = done.art;
    const ghosts = [...done.g.querySelectorAll('.ghost > g')].map(s => centre(s.getBoundingClientRect()));
    const g = clamp(stack.width * 0.3, 22, g0);
    if (a < 0.3) {
      // It implodes: in on itself, then out in one ring.
      Object.assign(want, { aim: at, focus: at, gather: 1, girth: clamp(p.width * 0.24, 24, g0), squash: 1.8, heat: 1, pal: 'gate', home: padded(p, 22) });
      if (a < 0.2) want.pinch = mix(1, 0.3, ease(a, 0, 0.2));
      else {
        if (!imploded) { imploded = true; ring(at.x, at.y, 1.2, 420); }
        const s = a - 0.2;
        want.pinch = 1 - 0.7 * exp(-s * 6) * cos(s * 11);
      }
      return;
    }
    if (a < 0.95) {
      Object.assign(want, { aim: now.tk, stiff: 10, gather: 0.3, girth: g, heat: 0.7, pal: 'done' });
      return;
    }
    // It hovers over the stack, and each slab drops out of it and lands with a ring.
    const over = { x: stack.left + stack.width / 2, y: stack.top + stack.height * 0.12 };
    const settle = ease(a, 2.5, 3.4);
    const f = { x: over.x, y: mix(over.y - g * 0.5, stack.top + stack.height * 0.5, settle) };
    let lift = 0;
    [0.85, 1.13, 1.41].forEach((k, i) => {
      lift += 14 * swellOf(a - k, 0.12);
      if (!landed[i] && a > k + 0.29) {
        landed[i] = true;
        const slab = ghosts[i] ?? over;
        ring(slab.x, slab.y, 0.7, 130);
        heartAt = wisp.time();
      }
    });
    if (!landed[3] && a > 2.25) { landed[3] = true; ring(over.x, stack.top + stack.height * 0.3, 0.6, 180); }
    Object.assign(want, {
      aim: f, focus: f, gather: 1, girth: g * mix(0.9, 1.05, settle), squash: mix(1.35, 1.1, settle), lift,
      heat: mix(0.9, 0.5, settle), pal: 'done', home: padded(stack, 12), swell: 0.2 * swellOf(wisp.time() - heartAt, 0.18),
    });
  }

  wisp.start({
    banner,
    isPaused: () => stage.classList.contains('paused'),
    // Waiting, behind the gate or behind done, with nothing left to happen.
    still() {
      if (stage.classList.contains('wait') || !readRoute()) return false;
      acceptedAt = stage.classList.contains('accepted') ? wisp.time() - 9 : null;
      landed = [true, true, true, true];
      imploded = true;
      banner(0);
      return true;
    },
    work: createKeeper(wisp),
  });
  new MutationObserver(wisp.refresh).observe(stage, { attributes: true, attributeFilter: ['class'] });
}
