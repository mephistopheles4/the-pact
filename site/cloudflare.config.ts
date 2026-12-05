// How Cloudflare serves the site: the built files, with no code of ours running on a request.
// Without this file `cf` would set the project up itself, inside the build, and could change how the site is served.
import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'the-pact-site',
    compatibilityDate: '2026-11-19',
    assets: { notFoundHandling: '404-page' },
    // Each deploy creates this address for the Worker and keeps it; it serves production only.
    domains: ['pact.aymandiab.com'],
    // A preview build gets its own link on workers.dev; the site itself stays off workers.dev.
    workersDev: false,
    previewUrls: true,
  },
});
