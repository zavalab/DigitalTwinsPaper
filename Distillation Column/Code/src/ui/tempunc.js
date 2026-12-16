// "Temperature" view on the MHE tab: inferred profile with its uncertainty, sensors, and per-stage reliability.
import { mt } from './tex.js';
import { UMIN, UMAX, uncColor } from '../scene/thermal.js';
const f = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));
export function tempUncView(twin, col, W, H) {
  const R = twin.tempReliability(); if (!R) return '<p class="dt-intro">Waiting for the first MHE solution.</p>';
  const n = R.length, m = { l: 54, r: 12, t: 12, b: 40 }, X = (i) => m.l + i / (n - 1) * (W - m.l - m.r), Y = (v) => H - m.b - (Math.min(105, Math.max(75, v)) - 75) / 30 * (H - m.t - m.b);
  const line = (a, cls) => `<path d="M${a.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('L')}" class="${cls}"/>`;
  const band = (k, cls) => `<path d="M${R.map((q, i) => `${X(i).toFixed(1)},${Y(q.T + 2 * q[k]).toFixed(1)}`).join('L')}L${R.map((q, i) => `${X(i).toFixed(1)},${Y(q.T - 2 * q[k]).toFixed(1)}`).reverse().join('L')}Z" class="${cls}"/>`;
  let g = '';
  for (let v = 75; v <= 105; v += 5) g += `<path d="M${m.l},${Y(v)} H${W - m.r}" class="gr"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  R.forEach((q, i) => { g += `<text x="${X(i)}" y="${H - m.b + 15}" text-anchor="middle">${i === 0 ? 'drum' : i === n - 1 ? 'reb.' : i}</text>`; });
  g += `<text x="${(m.l + W - m.r) / 2}" y="${H - 5}" text-anchor="middle" class="axt">Stage</text><text transform="translate(13 ${(m.t + H - m.b) / 2}) rotate(-90)" text-anchor="middle" class="axt">Temperature, °C</text>`;
  g += band('total', 'b90') + band('sd', 'b50') + line(Array.from(col.T, (k) => k - 273.15), 'trueT') + line(R.map((q) => q.T), 'es');
  for (const q of R) if (q.meas != null) g += `<circle cx="${X(q.i)}" cy="${Y(q.meas)}" r="4" class="ms2"/>`;
  // per-stage bars on a fixed log scale
  const h2 = 150, lg = (v) => Math.max(0, Math.min(1, Math.log(Math.max(v, 1e-9) / UMIN) / Math.log(UMAX / UMIN))), Y2 = (v) => h2 - 34 - lg(v) * (h2 - 44), bw = (W - m.l - m.r) / (n - 1) * 0.32;
  let b = '';
  for (const v of [0.01, 0.1, 1]) b += `<path d="M${m.l},${Y2(v)} H${W - m.r}" class="gr"/><text x="${m.l - 6}" y="${Y2(v) + 4}" text-anchor="end">${v}</text>`;
  R.forEach((q, i) => { const x = Math.min(W - m.r - bw, Math.max(m.l + bw, X(i))); b += `<rect x="${x - bw}" y="${Y2(q.sd)}" width="${bw}" height="${h2 - 34 - Y2(q.sd)}" fill="#8a929b"/><rect x="${x}" y="${Y2(q.total)}" width="${bw}" height="${h2 - 34 - Y2(q.total)}" fill="${uncColor(q.total)}" stroke="#555" stroke-width=".5"/><text x="${x}" y="${h2 - 19}" text-anchor="middle">${i === 0 ? 'drum' : i === n - 1 ? 'reb.' : i}</text>`; });
  b += `<text transform="translate(13 ${(h2 - 30) / 2}) rotate(-90)" text-anchor="middle" class="axt">s.d., K</text>`;
  const near = (q) => (q.sensed ? 'sensor here' : R.some((p) => p.sensed && Math.abs(p.i - q.i) === 1) ? 'next to a sensor' : 'model only');
  const rows = R.map((q) => `<tr><td>${q.i === 0 ? 'drum' : q.i === n - 1 ? 'reboiler' : q.i}</td><td>${f(q.T, 1)}</td><td>${f(q.meas, 1)}</td><td>${f(q.prior)}</td><td>${f(q.sd, 3)}</td><td>${f(q.mis)}</td><td><i class="usw" style="background:${uncColor(q.total)}"></i><b>${f(q.total)}</b></td><td>${near(q)}</td></tr>`).join('');
  return `<div class="fc-g tu"><div>
    <div class="kh fc-l"><i class="l-es"></i>inferred by MHE <i class="l-b5"></i>± 2 s.d., MHE <i class="l-b9"></i>± 2 s.d. with mismatch <i class="l-ms"></i>measured <i class="l-tr"></i>plant (simulation only)</div>
    <svg class="kp" viewBox="0 0 ${W} ${H}">${g}</svg>
    <div class="kc-h"><b>Uncertainty by stage</b><div>grey: MHE only, coloured: with mismatch</div></div><svg class="kp" viewBox="0 0 ${W} ${h2}">${b}</svg></div>
  <div class="fc-r"><div class="fm"><h6>Reliability by stage</h6><table class="dt-t"><tr><th>stage</th><th>inferred</th><th>meas.</th><th>prior s.d.</th><th>MHE s.d.</th><th>mismatch</th><th>total</th><th>basis</th></tr>${rows}</table></div>
    <div class="fm"><p class="dt-note"><b>MHE s.d.</b> ${mt('$\\sqrt{G\\,(J^TJ)^{-1}G^T}$')}, with ${mt('$G=\\partial T/\\partial(x_s,\\theta)$')}. It falls from the prior as data arrive, but assumes the model is right. <b>Mismatch</b> is the mean measured minus inferred over 30 min at live sensors, interpolated between them. <b>Total</b> combines both. Stages far from a live sensor can still be worse than shown.</p></div></div></div>`;
}
