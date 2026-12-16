// Builds the twin as one self-contained HTML page: ../Distillation_Column_Digital_Twin.html
// (the public version: default column, no lab data). Usage: npm run build:single
import { build } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(here, 'dist-single');
const out = path.join(here, '..', 'Distillation_Column_Digital_Twin.html');
process.env.VITE_SHARE = '1';

await build({ root: here, base: './', publicDir: false, logLevel: 'warn',
  build: { outDir: tmp, emptyOutDir: true, rollupOptions: { output: { inlineDynamicImports: true } } } });

let html = fs.readFileSync(path.join(tmp, 'index.html'), 'utf8');
const cssTag = html.match(/<link rel="stylesheet"[^>]*href="\.\/(assets\/[^"]+\.css)">/);
const jsTag = html.match(/<script type="module"[^>]*src="\.\/(assets\/[^"]+\.js)"><\/script>/);
if (!cssTag || !jsTag) throw new Error('build output not recognized');
let css = fs.readFileSync(path.join(tmp, cssTag[1]), 'utf8');
const js = fs.readFileSync(path.join(tmp, jsTag[1]), 'utf8');

// fonts: keep the woff2 source of every @font-face and inline it as a data URI
css = css.replace(/@font-face\{[^}]+\}/g, (blk) => blk
  .replace(/,\s*url\([^)]+\)\s*format\("(?:woff|truetype)"\)/g, '')
  .replace(/url\(([^)]+)\)/g, (m, u) => {
    const v = u.trim().replace(/^["']|["']$/g, '');
    if (v.startsWith('data:')) return m;
    return `url(data:font/woff2;base64,${fs.readFileSync(path.join(tmp, 'assets', path.basename(v))).toString('base64')})`;
  }));
if (/url\(\.?\//.test(css) || css.includes('assets/')) throw new Error('an asset was not inlined');
if (js.replaceAll('<\\/script', '').includes('</script')) throw new Error('script contains a closing tag');

html = html.replace(cssTag[0], '').replace(jsTag[0], '')
  .replace(/<title>[^<]*<\/title>/, '<title>Distillation Column Digital Twin</title>')
  .replace('</head>', () => `<style>${css}</style>\n</head>`);
const i = html.lastIndexOf('</body>');
html = html.slice(0, i) + '<script type="module">' + js + '</script>\n' + html.slice(i);
fs.writeFileSync(out, html);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`wrote ${path.relative(process.cwd(), out)} (${(html.length / 1e6).toFixed(2)} MB)`);
