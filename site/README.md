# The pact's website

Plain static pages, built with [Astro](https://astro.build). `PRODUCT.md` says what the site is for and what it must never claim.

```sh
cd site
npm ci --ignore-scripts
npm run dev      # work on it
npm run build    # write dist/
npm run preview  # look at dist/
npm test         # run the unit tests; needs no npm ci. CI's gate job runs those named *.test.*
```

It needs Node 24.22 or a later 24.

- **Pages** are in `src/pages/`: the main page, the documentation pages (install, first task, the four moves, workflows, tiers, lenses, commands, make it your own, optional tools, agent identity), the example Scriptorium, and the page for a wrong address.
- **What is the pact's own** is in `src/site.js`: the name, header links, footer and the documentation menu. Another site can reuse `src/layouts/`, `src/components/` and `src/styles/doc.css` by writing its own `site.js` and pages. A documentation page uses `layouts/Doc.astro`, and its menu entry goes in `DOC_MENU`.
- **The documentation pages** describe the pact as it installs: `pact/rules.md`, `pact/commands/`, `pact/workflows/`, `pact/tools/` and `builder/default-config/`. When those change, check the page that describes them.
- **The example Scriptorium** is built from this repository by `src/pages/scriptorium/example.html.js`, so a build needs the whole repository, not this folder alone. The builder loads packages from `pact/deps`, so `npm run build` installs them first, in its `prebuild` step.
- **Two pictures are screenshots** and go out of date: `src/assets/scriptorium.webp`, of the example Scriptorium, and `public/og.png`, of the main page's opening, for link previews. Take them again when those change.
- **The install page** repeats what `node gates/install.mjs` prints. When the install changes, run the dry run and compare.
- **Visits** are counted with Plausible, through `src/scripts/analytics.js`. It counts page views, how long a page was read and how far it was scrolled, and copies of the clone command as `Copy Install Command`. Only `pact.aymandiab.com` sends anything. The domain, and a goal with that name, have to exist in the Plausible account.
- **Vellum** is copied into `vendor/vellum/`, whose README names the commit.
- **`public/_headers`** holds response headers in Cloudflare's format.
- **A package** is added or updated only to a version at least 7 days old. Dependabot proposes new versions once a week, in one pull request: look at its preview before the merge. The wait may not cover the packages those packages bring, so look at the lock file's versions too. By hand, use `npm install --ignore-scripts --before=<date>`. `ws` is held at a fixed version in `overrides` because the one `cf` asks for has a known flaw. Drop it when `cf` asks for 8.23.0 or later. `css-select` is held at 7.0.0 because the 6 that `svgo` asks for brings a `domutils` with a known flaw. Drop it when `svgo` asks for 7 or later.

## Deploying

The site is served at `pact.aymandiab.com` by Cloudflare Workers, as static files, with no code running on a request. It has no workers.dev address of its own. Cloudflare's own git connection, Workers Builds, does the deploying with Cloudflare's `cf` tool, which is a release candidate. `cloudflare.config.ts` holds the settings.

- A merge to `main` that touches `site/`, `builder/` or `pact/` deploys. It doesn't wait for this repository's checks.
- A push to another branch that touches `site/` gets a preview link, on the pull request too. Anyone with the link can open it, and visits to it aren't counted.

`npm run build` and then `npm run deploy:check` is a dry run. It needs no account and uploads nothing.

The owner enters these on Cloudflare, under the Worker's Settings, then Build:

| Setting | Value |
| --- | --- |
| Worker name | `the-pact-site`, as in `cloudflare.config.ts` |
| Git branch | `main` |
| Root directory | `site` |
| Build command | `npm run build` |
| Deploy command | `npm run deploy` |
| Enable Preview Builds | on |
| Preview command | `npm run deploy:preview`, which builds the site itself, since Cloudflare runs no build command for a preview branch |
| Build watch paths for `main`, include | `site/*`, `builder/*`, `pact/*` |
| Build watch paths for previews, include | `site/*` |
| Build variable, for the Node version | `NODE_VERSION` = `24` |
| Build variable, to send Cloudflare no usage data | `CF_SEND_TELEMETRY` = `false` |

The example Scriptorium is built from `builder/` and `pact/`, so a merge that changes either deploys it too. A branch that touches only those gets no preview link.

The first deploy settled some of what Cloudflare's docs don't:

- Workers Builds signs `cf` in, as it does Wrangler.
- The build sees the whole repository, with `site` as its root directory.
- The first deploy that names `pact.aymandiab.com` under `domains` creates it.
- A missing file under `/_astro/` is cached for a year as a 404. Built files there have new names each time, so no real file is hidden by it.

Still to check:

- that watch paths count from the repository's root, as the include paths assume
- that `pact.aymandiab.com` stays after later deploys
- that a pull request's preview build posts a working link
