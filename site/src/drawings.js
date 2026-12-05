// The drawn parts, as SVG text. Each stands on 0,0.
const slab = (y, ink, extra = '') =>
  `<g ${extra}><path class="${ink}" d="M-56 ${y}v18L0 ${y + 44}V${y + 26}Z"/><path class="${ink} sh" d="M56 ${y}v18L0 ${y + 44}V${y + 26}Z"/><path class="${ink}" d="M0 ${y - 26}L56 ${y}L0 ${y + 26}L-56 ${y}Z"/></g>`;

// The same slab as a drafter's lines, each drawn after the one before.
const wire = y =>
  `<path class="mask" d="M0 ${y - 26}L56 ${y}v18L0 ${y + 44}L-56 ${y + 18}v-18Z"/><path class="draw" pathLength="1" d="M-56 ${y}L0 ${y - 26}L56 ${y}L0 ${y + 26}Z"/><path class="draw" pathLength="1" d="M-56 ${y}v18L0 ${y + 44}L56 ${y + 18}v-18"/><path class="draw" pathLength="1" d="M0 ${y + 26}v18"/>`;

const stack = () => slab(-48, 'pine') + slab(-74, 'blue') + slab(-100, 'paper');

const lens = (extra = '') =>
  `<g ${extra}><circle class="glass" r="42"/><path class="ink" d="M30 30l30 30" stroke-width="6"/><path class="hair" d="M-42 0h84M0 -42v84"/></g>`;

export const art = {
  you: `<g class="pop"><path class="paper" d="M-80 -134H80V-46H14L0 -24L-14 -46H-80Z"/><text class="q" text-anchor="middle" y="-101">Add a --json option</text><text class="q" text-anchor="middle" y="-78">to the list command.</text></g>`,
  plan: `<g class="wire">${wire(-48) + wire(-74) + wire(-100)}<path class="draw size" pathLength="1" d="M-64 -100H-82M-73 -100V-30M-64 -30H-82"/></g>`,
  build: slab(-48, 'pine', 'class="drop"') + slab(-74, 'blue', 'class="drop k2"') + slab(-100, 'paper', 'class="drop k3"'),
  test: `${stack()}<g transform="translate(6 -84)">${lens('class="scan"')}</g>`,
  gate: `<path class="ink" d="M-46 0V-84M46 0V-60"/><g class="arm"><path class="armp" d="M-46 -76H50v14H-46Z"/><path class="stripe" d="M-28 -76l-10 14M-4 -76l-10 14M20 -76l-10 14M44 -76l-10 14"/></g><circle class="paper" cx="-46" cy="-69" r="7"/>`,
  done: `<g class="ghost">${slab(-48, 'none') + slab(-74, 'none') + slab(-100, 'none')}</g>${slab(-48, 'pine', 'class="land"') + slab(-74, 'blue', 'class="land land2"') + slab(-100, 'paper', 'class="land land3"')}<path class="tick" pathLength="1" d="M-16 -100l11 13l22 -28"/>`,
};

/** The speech sheet without its words, for the conversation's rail. */
export const sheet = '<path class="paper" d="M-70 -120H70V-40H14L0 -18L-14 -40H-70Z"/><path class="ink" d="M-48 -92H48M-48 -68H16"/>';

/** A tier: how many slabs it stacks, and whether the two security lenses stand on it. */
export const tier = (slabs, secured = false) =>
  Array.from({ length: slabs }, (_, i) => slab(-48 - i * 24, ['pine', 'blue', 'paper', 'blue'][i])).join('') +
  (secured ? `<g transform="translate(-34 -84) scale(.62)">${lens()}</g><g transform="translate(28 -62) scale(.62)">${lens()}</g>` : '');
