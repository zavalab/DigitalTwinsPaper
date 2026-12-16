import * as esbuild from 'esbuild';
import fs from 'fs';
// strip non-woff2 font sources from KaTeX css
const kc = fs.readFileSync('node_modules/katex/dist/katex.min.css', 'utf8').replace(/,url\(fonts\/[^)]+\.woff\) format\("woff"\),url\(fonts\/[^)]+\.ttf\) format\("truetype"\)/g, '');
fs.writeFileSync('node_modules/katex/dist/katex.slim.css', kc);
const css0 = fs.readFileSync('src/style.css', 'utf8').replace("@import 'katex/dist/katex.min.css';", "@import 'katex/dist/katex.slim.css';");
fs.writeFileSync('src/_style.css', css0);
const c = await esbuild.build({ entryPoints: ['src/_style.css'], bundle: true, minify: true, write: false, loader: { '.woff2': 'dataurl' } });
const j = await esbuild.build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'esm', write: false, target: 'es2020', legalComments: 'none' });
let js = j.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = c.outputFiles[0].text;
const body = fs.readFileSync('src/body.html', 'utf8');
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Tennessee Eastman Digital Twin</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Red+Hat+Display:wght@500;700;800&family=Red+Hat+Mono:wght@500;600&family=Red+Hat+Text:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${css}</style>
</head>
<body>
${body}
<script type="module">${js}</script>
</body>
</html>`;
// the published page is one level up, next to USER_GUIDE.md
fs.writeFileSync('../Tennessee_Eastman_Digital_Twin.html', html);
console.log('size', (html.length / 1024).toFixed(0), 'KB');
