// Packs the pages into the function, so nothing is ever served without a sign-in check
import { readFileSync as read, writeFileSync as write, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const files = {}, add = (n, body, type) => files[n] = { body, type, tag: createHash('sha256').update(body).digest('hex').slice(0, 20) };
for (const n of ['login.html', 'setup.html', 'index.html']) add(n, read('app/' + n, 'utf8'), 'text/html; charset=utf-8');
for (const n of ['detect.js', 'search.js', 'zip.js', 'faces.js', 'live.js']) add(n, read('app/' + n, 'utf8'), 'text/javascript; charset=utf-8');
for (const w of [400, 700]) add(`font${w}.woff2`, read(`node_modules/@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-${w}-normal.woff2`).toString('base64'), 'font');
add('title.woff2', read('node_modules/@fontsource/yesteryear/files/yesteryear-latin-400-normal.woff2').toString('base64'), 'font');
mkdirSync('netlify/lib', { recursive: true }); write('netlify/lib/assets.mjs', 'export const files = ' + JSON.stringify(files) + ';\n');
