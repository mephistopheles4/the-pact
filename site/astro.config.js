import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://pact.aymandiab.com',
  // Astro writes the policy into each page, with a hash for each script and style it inlines.
  security: {
    csp: {
      directives: [
        "default-src 'none'",
        "img-src 'self'",
        "font-src 'self'",
        // Where the visit counter posts. Its script is bundled with the site.
        "connect-src https://plausible.io",
        // The example Scriptorium, which carries a stricter policy of its own.
        "frame-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
      ],
    },
  },
});
