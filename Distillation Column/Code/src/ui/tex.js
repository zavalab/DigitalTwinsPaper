// KaTeX for every variable: mt('text $x_D$ text') for HTML, svgT() for a line of SVG text, texDOM() to convert
// plain-text variable names (z_F, τ<sub>MHE</sub>, x̂ …) in rendered panels.
import katex from 'katex';
const cache = new Map();
export const tx = (s) => { let h = cache.get(s); if (!h) { h = katex.renderToString(s, { throwOnError: false, output: 'html' }); cache.set(s, h); } return h; };
export const mt = (s) => String(s).split(/(\$[^$]+\$)/g).map((p) => (p.length > 2 && p[0] === '$' ? tx(p.slice(1, -1)) : p)).join('');
// a line of SVG text; lines holding $…$ become a foreignObject that liftMath() moves to an HTML layer
export function svgT(x, y, s, cls = 'ts', anchor = 'start', extra = '', size = 0) {
  if (!String(s).includes('$')) return `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}" ${extra}>${s}</text>`;
  const w = 340, x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  return `<foreignObject x="${x0}" y="${y - 14}" width="${w}" height="20" class="fw"><div xmlns="http://www.w3.org/1999/xhtml" class="fl ${cls} fa-${anchor}" ${size ? `style="font-size:${size}px"` : ''}><span>${mt(s)}</span></div></foreignObject>`;
}
const G = { 'τ': '\\tau', 'η': '\\eta', 'θ': '\\theta', 'σ': '\\sigma' };
const sym = (a, b) => `${G[a] || a}_{${b.length > 1 ? `\\mathrm{${b}}` : b}}`;
const RULES = [
  [/([τTzEuhFAxc])_(\{?)(MHE|MPC|MV|LV|ow|h,min|net|s|F|v|h|a|D|B)\b\}?/g, (m) => sym(m[1], m[3])],
  [/x̂/g, () => '\\hat x'], [/θ̂/g, () => '\\hat\\theta'], [/χ²\/n/g, () => '\\chi^2/n'], [/Δ[Pp]\b/g, () => '\\Delta P'],
  [/L₀/g, () => 'L_0'], [/E₀/g, () => 'E_0'], [/y\*/g, () => 'y^*'], [/[ητθαψλ]/g, (m) => ({ 'η': '\\eta', 'τ': '\\tau', 'θ': '\\theta', 'α': '\\alpha', 'ψ': '\\psi', 'λ': '\\lambda' })[m[0]]],
  [/(?<=\b(?:Liquid|Vapour|leaving|Boil-up|Distillate|Bottoms|Feed|moves|penalty:|change\/move) )(?:R, Q|[xyLVDBqRQ])(?=$|[\s,:(])/g, (m) => m[0]],
  [/(?<=^|[·,(] ?)[RQE](?= ?\d| ?=| \[|$)/g, (m) => m[0]],
];
const SKIP = 'svg,.katex,script,option,select,button,textarea';
export function texDOM(root) {
  root.querySelectorAll('sub').forEach((el) => {
    if (el.closest(SKIP)) return; const p = el.previousSibling, b = el.textContent.trim(); if (!p || p.nodeType !== 3) return;
    const m = p.data.match(/([A-Za-zτηθσ]̂?)$/u); if (!m) return;
    const s = document.createElement('span'); s.innerHTML = tx(sym(m[1], b)); p.data = p.data.slice(0, -m[1].length); el.replaceWith(s);
  });
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
  for (const n of nodes) {
    if (!n.data.trim() || n.parentElement.closest(SKIP)) continue;
    let parts = [n.data], hit = false;
    for (const [re, f] of RULES) parts = parts.flatMap((p) => {
      if (typeof p !== 'string') return [p]; const out = []; let i = 0;
      for (const m of p.matchAll(re)) { out.push(p.slice(i, m.index), { t: f(m) }); i = m.index + m[0].length; hit = true; }
      out.push(p.slice(i)); return out;
    });
    if (!hit) continue;
    const fr = document.createDocumentFragment();
    for (const p of parts) { if (typeof p === 'string') { if (p) fr.append(p); } else { const s = document.createElement('span'); s.innerHTML = tx(p.t); fr.append(s); } }
    n.replaceWith(fr);
  }
}

// WebKit misplaces positioned HTML (KaTeX) inside <foreignObject>, so every foreignObject is moved to an HTML layer
// laid over its diagram, at the same place and scale. Call after inserting the SVG and when the layout changes.
export function liftMath(root) {
  root.querySelectorAll('svg.dg').forEach((svg) => {
    const fos = [...svg.querySelectorAll('foreignObject')], host = svg.parentElement;
    if (fos.length) {
      host.querySelectorAll(':scope > .dg.ov').forEach((o) => o.remove());
      host.style.position = 'relative';
      const ov = document.createElement('div'); ov.className = `${svg.getAttribute('class')} ov`;
      for (const fo of fos) {
        const d = document.createElement('div'), n = fo.closest('.n'); d.className = `ovb ${n ? n.getAttribute('class') : ''}`;
        d.dataset.b = ['x', 'y', 'width', 'height'].map((k) => fo.getAttribute(k)).join(' ');
        d.append(...fo.childNodes); ov.append(d); fo.remove();
      }
      host.append(ov);
    }
    const ov = host.querySelector(':scope > .dg.ov'); if (!ov) return;
    const r = svg.getBoundingClientRect(), o = ov.getBoundingClientRect(), [vx, vy, vw, vh] = svg.getAttribute('viewBox').split(/[ ,]+/).map(Number);
    if (!r.width) return;
    const k = Math.min(r.width / vw, r.height / vh), x0 = r.left - o.left + (r.width - k * vw) / 2, y0 = r.top - o.top + (r.height - k * vh) / 2;
    for (const d of ov.children) { const [x, y, w, h] = d.dataset.b.split(' ').map(Number); d.style.cssText = `width:${w}px;height:${h}px;transform:translate(${x0 + k * (x - vx)}px,${y0 + k * (y - vy)}px) scale(${k})`; }
  });
}
