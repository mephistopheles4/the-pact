# The pact's website

Plain static pages, built with [Astro](https://astro.build). `PRODUCT.md` says what the site is for and what it must never claim.

```
cd site
npm ci
npm run dev      # work on it
npm run build    # write dist/
npm run preview  # look at dist/
```

It needs Node 24 or later.

- **Pages** are in `src/pages/`: the main page, the install page, the example Scriptorium, and the page for a wrong address.
- **The example Scriptorium** is built from this repository by `src/pages/scriptorium/example.html.js`, so a build needs the whole repository, not this folder alone.
- **Two pictures are screenshots** and go out of date: `src/assets/scriptorium.webp`, of the example Scriptorium, and `public/og.png`, of the main page's opening, for link previews. Take them again when those change.
- **The install page** repeats what `node gate/install.mjs` prints. When the install changes, run the dry run and compare.
- **Vellum** is copied into `vendor/vellum/`, whose README names the commit.
- **`public/_headers`** holds response headers in Cloudflare's format.
