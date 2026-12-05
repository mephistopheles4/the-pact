// The conversation follows the visitor's own scrolling. What has been revealed stays.
const talk = document.querySelector('.talk');
const still = matchMedia('(prefers-reduced-motion: reduce)');
const moments = [...talk.querySelectorAll('.mom')].map(el => ({ el, say: el.querySelector('.say'), shown: 0, rail: 0 }));
const clamp = v => Math.min(1, Math.max(0, v));
let due = false;

/** Cuts a line into words, each with its place in the moment's 0 to 1. */
const cut = (el, start, span) => {
  if (!el) return;
  const words = el.textContent.split(' ');
  el.replaceChildren(...words.flatMap((w, i) => {
    const s = document.createElement('span');
    s.className = 'wd';
    s.style.setProperty('--w', (start + (span * i) / words.length).toFixed(3));
    s.textContent = w;
    return i ? [' ', s] : [s];
  }));
};
for (const { el } of moments) {
  cut(el.querySelector('.ln > span'), 0, 0.34);
  cut(el.querySelector('.mo'), 0.24, 0.3);
}

const look = () => {
  due = false;
  talk.classList.toggle('live', !still.matches);
  if (still.matches) return;
  const H = innerHeight;
  const at = moments.map(m => [m.say.getBoundingClientRect().top, m.el.getBoundingClientRect()]);
  moments.forEach((m, i) => {
    const [y, box] = at[i];
    m.shown = Math.max(m.shown, clamp((H * 0.9 - y) / (H * 0.5)));
    m.rail = Math.max(m.rail, clamp((H * 0.62 - box.top) / box.height));
    m.el.style.setProperty('--p', m.shown.toFixed(3));
    m.el.style.setProperty('--r', m.rail.toFixed(3));
  });
};
const ask = () => {
  if (due) return;
  due = true;
  requestAnimationFrame(look);
};
addEventListener('scroll', ask, { passive: true });
addEventListener('resize', ask);
still.addEventListener('change', ask);
look();
