/**
 * Builds the prototype: the real website from ../src, with a backend that lives in
 * the page. `npm run prototype` writes it to dist-prototype/, ready to be served from
 * any folder. Nothing in src/ knows about it. youssef.ts holds where it differs from the site on purpose.
 */
import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { consentTexts } from './texts.ts';
import { youssef } from './youssef.ts';

const here = import.meta.dirname,
  out = resolve(here, '../dist-prototype');
const site = process.env.PART === 'site';

/** What the site gets in place of its own, and for which file. */
const instead: Record<string, [importer: RegExp, file: string]> = {
  'react-router': [/\/src\/router\.tsx$/, 'in-site.ts'],
  'react-dom/client': [/\/src\/main\.tsx$/, 'in-site-dom.ts'],
  './clips': [/\/src\/uploads\.ts$/, 'in-site-clips.ts'],
};

const swap: Plugin = {
  name: 'swap',
  enforce: 'pre',
  resolveId(id, importer) {
    const [who, file] = instead[id] ?? [];
    return who && importer && who.test(importer) ? resolve(here, file!) : undefined;
  },
};
const texts: Plugin = {
  name: 'texts',
  resolveId: (id) => (id === 'virtual:consent-texts' ? `\0${id}` : undefined),
  load: (id) => (id === '\0virtual:consent-texts' ? `export default ${JSON.stringify(consentTexts())}` : undefined),
};
/** Makes the built site a function of the world it runs in. See run.ts. */
const wrap: Plugin = {
  name: 'wrap',
  enforce: 'post',
  generateBundle(_, files) {
    for (const file of Object.values(files))
      if (file.type === 'chunk') file.code = `window.startSite=function({site,location,history,localStorage,sessionStorage,navigator,fetch}){${file.code}\n};`;
  },
};
const page: Plugin = { name: 'page', closeBundle: () => copyFileSync(resolve(here, 'index.html'), resolve(out, 'index.html')) };

export default defineConfig({
  root: here,
  base: './',
  publicDir: false,
  plugins: site ? [swap, youssef, react(), wrap] : [texts, page],
  experimental: { renderBuiltUrl: (file, { hostType }) => (hostType === 'js' ? file : { relative: true }) },
  build: {
    outDir: out,
    emptyOutDir: site,
    assetsInlineLimit: 0,
    cssCodeSplit: false,
    target: ['chrome107', 'safari16.4', 'firefox115'],
    modulePreload: false,
    chunkSizeWarningLimit: 4000,
    rolldownOptions: {
      checks: { emptyImportMeta: false }, // It is only read for scripts loaded later, and there are none.
      input: resolve(here, site ? '../src/main.tsx' : 'shell.ts'),
      output: { format: 'iife', entryFileNames: site ? 'site.js' : 'shell.js', assetFileNames: site ? 'site/[name][extname]' : 'shell/[name][extname]' },
    },
  },
});
