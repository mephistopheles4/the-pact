# Website

When to use: Designing or redesigning a website, page or section, with its copy and metadata; not app screens or bugs.

> Shared rules hold across every workflow: `The moves`, `How much checking`, `Lenses`, `Qualities`, `Cost limits`, and `Guards` in the loaded rules file. Follow `A skill I can't invoke.` and `Skill order.` for every skill below.

## Stages

- **Design**: Who it's for, what must not change, and a direction I pick. Then, if the look changes, a sketch with its real text; I say yes before page code.
- **Build**: The approved sketch, in the site's own stack, with its words and metadata.
- **Check**: The built site, never the development server, against the sketch and the ask. When a form, analytics, a tracker or an embed changes: what the page collects, where it goes, and that the privacy page is still true.
- **Ship**: Get it ready: checks green, a preview to look at, and how to undo it. The go-ahead is mine. Then you ship it and look at the live site.

**Sensitive work:** auth, crypto and data migrations, and any label under "Sensitive work" in the project's instructions. It means work directly on them, not work that only touches them. When the work matches, say which label and why in the tier proposal, and recommend the sensitive route, at the Thorough tier; I take it or not.

| Stage | Quick | Standard | Thorough | Sensitive route | Lenses offered, and when | Skills, and when | Other ways out |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Design | one line in chat; the section sketched if its look changes | short brief, 2 or 3 directions; the changed page or section sketched, desktop and phone | as Standard, for the whole site or a new look, plus an inner page | use Software Delivery for that part | none | `impeccable`'s `shape` command: used, standard and above; `grilling`: offered, when the brief is vague; `impeccable`: used, when there is a sketch | |
| Build | the section | the page or section | the whole site or new look | use Software Delivery for that part | none | `impeccable`: used, at every tier; `humanizer`: used, on changed copy; `seo-audit`: offered, when titles, descriptions or addresses change; `impeccable`'s `document` command: offered, after the look changes | back to Design when the look has to change |
| Check | the section, phone and desktop | the pages touched: hover, focus, motion, phone and desktop, Safari and Firefox | as Standard, on every page | use Software Delivery for that part | `behaviour-lens`: every build; `integrity-lens`: standard and above; `adversarial-lens`, `data-lens`: once, when the change matches the list and the sensitive route wasn't taken | `impeccable`'s `critique` command: used, standard and above, run by a subagent; `impeccable`'s `audit` command: used, at every tier; `browser-testing-with-devtools`: offered, when a check needs a real browser | back to Design when the look has to change; back to Build when a check fails |
| Ship | you prepare and carry it out; the go-ahead is mine | you prepare and carry it out; the go-ahead is mine | you prepare and carry it out; the go-ahead is mine | use Software Delivery for that part | none | `pr`: used, when the site ships by pull request | back to Design when a new change starts |

## Optional skill packs

- pbakaus/impeccable (`impeccable`)
- `humanizer` (optional)
- coreyhaines31/marketingskills (`seo-audit`, optional)
