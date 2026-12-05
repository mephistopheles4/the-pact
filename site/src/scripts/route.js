// The route plays once when it comes into view, then waits for the visitor to press the gate.
const stage = document.querySelector('.stage');
const gate = stage.querySelector('.gate');
const label = gate.querySelector('[data-label]');
const say = stage.querySelector('[data-say]');
const button = Object.fromEntries([...stage.querySelectorAll('[data-act]')].map(b => [b.dataset.act, b]));
const still = matchMedia('(prefers-reduced-motion: reduce)');
const waiting = say.textContent;
const RATE = 1.4;
const LENGTH = 11000 / RATE + 100;
let timer, from, left;

const arm = ms => {
  clearTimeout(timer);
  from = performance.now();
  left = ms;
  timer = setTimeout(finish, ms);
};
function finish() {
  clearTimeout(timer);
  // Pause and Skip go away now, so the keyboard's place moves to the button that replaces them.
  const lost = [button.pause, button.skip].includes(document.activeElement);
  stage.classList.remove('wait', 'play', 'paused');
  stage.classList.add('ended');
  if (lost) button.again.focus({ preventScroll: true });
}
function accept(on) {
  stage.classList.toggle('accepted', on);
  gate.setAttribute('aria-disabled', String(on));
  label.textContent = on ? 'Accepted' : 'Accept the work';
  say.textContent = on ? 'Done, because you accepted it.' : waiting;
}
function play() {
  accept(false);
  if (still.matches) return finish();
  stage.classList.remove('wait', 'play', 'paused', 'ended');
  void stage.getBoundingClientRect(); // starts the animations over
  stage.classList.add('play');
  button.pause.textContent = 'Pause';
  stage.getAnimations({ subtree: true }).forEach(a => { a.playbackRate = RATE; });
  arm(LENGTH);
}

button.pause.addEventListener('click', () => {
  const on = stage.classList.toggle('paused');
  button.pause.textContent = on ? 'Carry on' : 'Pause';
  if (on) {
    clearTimeout(timer);
    left -= performance.now() - from;
  } else arm(left);
});
button.skip.addEventListener('click', finish);
button.again.addEventListener('click', () => { play(); if (!still.matches) button.pause.focus(); });
gate.addEventListener('click', () => {
  if (stage.classList.contains('accepted')) return;
  finish();
  requestAnimationFrame(() => accept(true));
});
still.addEventListener('change', () => { if (still.matches) finish(); });

// The gate pulses a few times whenever it comes into view, then rests.
new IntersectionObserver(([e]) => gate.classList.toggle('near', e.isIntersecting), { threshold: 0.6 }).observe(gate);

stage.classList.add('ready');
if (still.matches) finish();
else {
  stage.classList.add('wait');
  // On a phone the route is taller than the screen, so it waits until the visitor has scrolled to it.
  const margin = matchMedia('(max-width: 860px)').matches ? '-55%' : '-18%';
  const first = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    first.disconnect();
    play();
  }, { rootMargin: `0px 0px ${margin} 0px` });
  first.observe(stage);
}
