/**
 * Puts everything in dist-prototype/ into one HTML file that opens from a disk or
 * a chat, without a connection. `npm run prototype:file` builds and then runs this.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const out = resolve(import.meta.dirname, '../dist-prototype');
const read = (file: string) => readFileSync(resolve(out, file));
const types: Record<string, string> = { svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2', mp4: 'video/mp4' };
const typeOf = (file: string) => {
  const type = types[file.split('.').pop()!];
  if (!type) throw new Error(`what is ${file}?`);
  return type;
};
const data = (file: string) => `data:${typeOf(file)};base64,${read(file).toString('base64')}`;

const style = (file: string) => read(file).toString().replace(/url\(\.\/([\w.-]+)\)/g, (_, name: string) => `url(${data(file.replace(/[^/]+$/, name))})`);
const script = (file: string) =>
  read(file)
    .toString()
    // A phone's browser plays a clip from a blob, and often not from a data address.
    .replace(/(["'`])((?:site|shell)\/[\w.-]+\.mp4)\1/g, (_, __, clip: string) => `window.clipOf("${read(clip).toString('base64')}")`)
    .replace(/(["'`])((?:site|shell)\/[\w.-]+\.(?:svg|webp))\1/g, (_, __, picture: string) => JSON.stringify(data(picture)))
    .replaceAll('</script', '<\\/script');

/** A page opened from a file isn't always a "secure" one, and then the browser has no randomUUID. */
const before = `
window.clipOf = (b) => URL.createObjectURL(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], { type: 'video/mp4' }));
if (!crypto.randomUUID) crypto.randomUUID = () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16));
`;
/** What shows where scripts don't run, such as the preview of a file in a chat on an iPhone. */
const waiting = `<div style="max-width:28rem;margin:auto;padding:4rem 1.5rem;line-height:1.9;text-align:center">
<h1>شوفني باسكت</h1>
<p>لو الصفحة فضلت كده، يبقى البرنامج ده بيعرض الملف من غير ما يشغّله. افتح الملف من متصفح زي Chrome، أو اطلب لينك النموذج.</p>
</div>`;

let html = read('index.html')
  .toString()
  .replace(/<link rel="stylesheet" href="([^"]+)" \/>/g, (_, file: string) => `<style>${style(file)}</style>`)
  .replace('<div id="root"></div>', () => `<div id="root">${waiting}</div>\n    <script>${before}</script>`)
  .replace(/<script src="([^"]+)"><\/script>/g, (_, file: string) => `<script>${script(file)}</script>`);

const left = html.match(/["'`(](?:\.\/)?(?:site|shell)\/[\w.-]+/g);
if (left) throw new Error(`still outside the file: ${[...new Set(left)].join(' ')}`);
// Nothing may come from anywhere else, whatever the page does.
html = html.replace(
  '<meta name="viewport"',
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:" />\n    <meta name="viewport"`,
);
const file = resolve(out, 'shoofni-basket-prototype.html');
writeFileSync(file, html);
console.log(file, `${(html.length / 2 ** 20).toFixed(1)} MB`);
