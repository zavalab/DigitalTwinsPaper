// Progress of the current control cycle in plant time: estimator -> controller -> command.
// Bars are drawn as <rect data-pb="mhe" data-w="80"> and resized every frame by tickProgress().
export function progress(twin, t) {
  const c = twin.cycles.filter((x) => !x.skipped).slice(-1)[0], z = { v: 0, st: 'wait', a: null, b: null };
  if (!c || twin.cfg.mode === 'off') return { mhe: z, mpc: z, cmd: z };
  const part = (a, b, bad) => {
    if (a == null || b == null || t < a) return { ...z, a: a == null ? null : a - c.t0 };
    const v = Math.min(1, (t - a) / Math.max(1e-6, b - a));
    return { v, st: v < 1 ? 'run' : bad ? 'bad' : 'done', a: a - c.t0, b: b - c.t0 };
  };
  return {
    mhe: part(c.t0, c.mheEnd, c.status.mhe === 'fail'),
    mpc: part(c.mheEnd, c.mpcEnd, c.status.mpc === 'nc'),
    cmd: c.status.cmd === 'lost' && t >= c.mpcEnd ? { v: 1, st: 'bad', a: c.mpcEnd - c.t0, b: null } : part(c.mpcEnd, c.act, false),
  };
}
export const bar = (k, x, y, w, p, h = 5) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" class="pb0"/><rect x="${x}" y="${y}" width="${(w * p[k].v).toFixed(1)}" height="${h}" rx="${h / 2}" class="pb ${p[k].st}" data-pb="${k}" data-w="${w}"/>`;
export const span = (q) => (q.b == null ? 'waiting' : `${q.a.toFixed(0)} to ${q.b.toFixed(0)} s`);
export function tickProgress(twin, t) {
  const els = document.querySelectorAll('[data-pb]'); if (!els.length) return;
  const p = progress(twin, t);
  els.forEach((el) => { const q = p[el.dataset.pb]; el.setAttribute('width', (el.dataset.w * q.v).toFixed(1)); el.setAttribute('class', `pb ${q.st}`); });
}
