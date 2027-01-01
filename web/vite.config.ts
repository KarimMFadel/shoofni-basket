import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { siteName } from './src/name';

// The browser must see the site and the API as one address: the session cookie
// and the server's check for foreign sites both depend on it.
const proxy = Object.fromEntries(['/v1', '/schemas', '/openapi', '/docs'].map((path) => [path, process.env.API_URL ?? 'http://localhost:8080']));

export default defineConfig({
  plugins: [react(), { name: 'site-name', transformIndexHtml: (html) => html.replaceAll('%NAME%', siteName).replaceAll('%SITE_URL%', process.env.SITE_URL ?? '') }],
  server: { proxy },
  preview: { proxy },
  build: { target: ['chrome107', 'safari16.4', 'firefox115'] },
  test: { include: ['src/**/*.test.ts'] },
});
