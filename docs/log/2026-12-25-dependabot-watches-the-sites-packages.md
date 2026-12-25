# Dependabot watches the site's packages

PACT-489. The site stayed on one Astro version for five weeks, because nothing told anyone of a newer one. It moves from 7.4.13 to 7.5.2, and Dependabot now watches `site/` as it does `pact/deps`: one pull request a week, a new version waiting 7 days. That wait may not cover the packages those packages bring, so an update's lock file is worth a look.

- **The pages are the same.** Built with the old and the new version, all of them match but for the names of the bundled scripts.
- **CI doesn't build the site.** Cloudflare's preview build does, on every branch that touches `site/`, so that is what to look at on an update.

## Record

- PACT-489: the plan, the review and the Test record.
