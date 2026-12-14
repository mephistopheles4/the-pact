// What is particular to the pact, in one place. Another site keeps the layouts, components and doc.css, and writes its own of this file.
import mark from '../../docs/brand/pact/pact-mark.svg?raw';

export const GITHUB = 'https://github.com/mephistopheles4/the-pact';
export const DOCS = `${GITHUB}/blob/main/docs/`;
export const RULES = `${GITHUB}/blob/main/pact/rules.md`;

/** The header, the link previews and the footer. `footer` is trusted HTML, one paragraph each. */
export const SITE = {
  name: 'the pact',
  mark,
  theme: '#f4f6f1',
  cardAlt: 'Your agent does the work. You say when it’s done.',
  nav: [
    { href: '/install/', name: 'Install' },
    { href: '/scriptorium/', name: 'Scriptorium' },
    { href: GITHUB, name: 'GitHub' },
  ],
  footer: [
    'The pact is made by <a href="https://aymandiab.com">Ayman Diab</a> and shared under the MIT licence. <a href="https://aymandiab.com/work/engineering-workflow-playbook">Read the thinking behind it</a>.',
    'Visits are counted with <a href="https://plausible.io/data-policy">Plausible</a>, without cookies.',
  ],
};

/** The documentation menu: groups of pages, in reading order. */
export const DOC_MENU = [
  { heading: 'Start here', pages: [{ href: '/install/', name: 'Install the pact' }] },
  {
    heading: 'Using the pact',
    pages: [
      { href: '/first-task/', name: 'Your first task' },
      { href: '/moves/', name: 'The four moves' },
      { href: '/workflows/', name: 'Workflows' },
      { href: '/tiers/', name: 'Tiers' },
      { href: '/lenses/', name: 'Lenses' },
      { href: '/commands/', name: 'Commands' },
      { href: '/own/', name: 'Make it your own' },
    ],
  },
  {
    heading: 'Off until you turn it on',
    pages: [
      { href: '/tools/', name: 'Optional tools' },
      { href: '/identity/', name: 'Agent identity' },
    ],
  },
];
