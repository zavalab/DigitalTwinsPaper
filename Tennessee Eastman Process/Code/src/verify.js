// Verification checks that the twin runs on copies of itself: conservation, limiting cases with known answers,
// steady state, time-step convergence, and the sign of known responses. Used by the Equations panel and by tests.
import { flash, kremser, K } from './sim.js';

const rel = (a, b) => Math.abs(a - b) / Math.max(1e-12, Math.abs(b));
const KEY = [6, 7, 8, 10, 11, 14, 16, 17];   // XMEAS indices compared in steady-state and step-size checks

export async function runChecks(Plant, init, onProgress = () => {}) {
  const out = [];
  const add = (name, what, value, pass, note) => { out.push({ name, what, value, pass, note }); onProgress(out.length); };
  const yieldNow = () => new Promise((r) => setTimeout(r, 0));
  const fresh = () => { const q = new Plant(init); q.noiseOff = true; return q; };

  // 1 · total mass balance while the plant moves (set-point steps + random disturbance)
  { const q = new Plant(init); q.auditReset(); q.setSP(8, 60); q.setSP(7, 24.5); q.setIDV(8, true); q.advance(4 * 3600); const a = q.audit();
    add('Mass balance, whole plant', '4 h after G/H 60/40, production 24.5 m³/h and IDV(8): accumulation vs (in − out)', `${a.acc.toFixed(1)} kg vs ${a.net.toFixed(1)} kg · residual ${a.rel.toExponential(1)} of mass fed`, Math.abs(a.rel) < 1e-9 && !q.tripped,
      'Reactions conserve mass (Σ νᵢMᵢ = 0 for all four), so the residual is round-off.'); }
  await yieldNow();

  // 2 · closed plant: no feed, no purge, no product → mass constant
  { const q = fresh(); q.interlocks = () => false; q.ctrl.forEach((k) => (k.mode = 'MAN')); for (const i of [0, 1, 2, 3, 5, 7]) q.cmd[i] = 0; q.advance(600); q.auditReset();
    const M0 = q.massHoldup(); q.advance(0.5 * 3600); const d = (q.massHoldup() - M0) / M0;
    add('Limiting case: closed plant', 'all feeds, purge and product valves shut for 0.5 h (interlocks bypassed)', `relative mass change ${d.toExponential(1)}`, Math.abs(d) < 1e-10, 'Reactions continue and pressure falls, but the mass inside cannot change.'); }
  await yieldNow();

  // 3 · no catalyst → no reaction
  { const q = fresh(); q.deg.cat = 0; q.compute(); const r = q.c.r;
    add('Limiting case: no catalyst', 'catalyst activity set to 0', `r₁…r₄ = ${r.map((x) => x.toFixed(3)).join(', ')} kmol/h`, r.every((x) => x === 0), ''); }

  // 4 · Kremser limits
  { const N = K.NS, a = kremser(1e-9, N), b = kremser(1, N), c = kremser(1e4, N);
    add('Limiting case: Kremser stripping', `N = ${N}: S → 0, S = 1, S → ∞`, `φ = ${a.toExponential(1)}, ${b.toFixed(4)} (N/(N+1) = ${(N / (N + 1)).toFixed(4)}), ${c.toFixed(6)}`, a < 1e-8 && Math.abs(b - N / (N + 1)) < 1e-9 && c > 0.9999, ''); }

  // 5 · flash limits
  { const g = flash([10, 5, 8, 0, 0, 0, 0, 0], 80, 2600, 1), l = flash([0, 0, 0, 0, 0, 0, 10, 10], 50, 2600, 1);
    add('Limiting case: Rachford–Rice flash', 'only A, B, C (non-condensable); only G, H at 50 °C', `β = ${g.beta.toFixed(3)} and ${l.beta.toFixed(3)}`, g.beta === 1 && l.beta === 0, 'Vapour fraction 1 and 0, as it must be.'); }

  // 6 · steady state of the base case
  { const q = fresh(); q.measure(true); const m0 = q.meas.slice(); q.advance(2 * 3600); q.measure(true); const m1 = q.meas;
    const dev = Math.max(...KEY.map((i) => rel(m1[i], m0[i])));
    add('Steady state', 'base case left alone for 2 h (noise off): largest change of 8 key measurements', `${(dev * 100).toFixed(3)} %`, dev < 0.005 && !q.tripped, ''); }
  await yieldNow();

  // 7 · time-step convergence
  { const run = (h) => { const q = fresh(); q.setSP(8, 60); q.advance(3600, h); q.measure(true); return q.meas; };
    const a = run(0.5), b = run(0.25), dev = Math.max(...KEY.map((i) => rel(a[i], b[i])));
    add('Time-step convergence', 'explicit Euler, Δt = 0.5 s vs 0.25 s, 1 h after a G/H step', `largest relative difference ${(dev * 100).toFixed(4)} %`, dev < 1e-3, ''); }
  await yieldNow();

  // 8 · signs of known responses (engineering judgment, automated)
  { const q = fresh(); q.compute(); const r0 = q.c.r[0] / q.c.r[1], T0 = q.TR + 273.15; q.TR += 2; q.compute(); const r1 = q.c.r[0] / q.c.r[1];
    const exp = Math.exp((K.E1 - K.E2) * (1 / T0 - 1 / (T0 + 2))) * Math.pow((T0 + 2) / T0, 1.08 + 0.311 + 0.874 - 1.15 - 0.370 - 1);
    add('Known answer: selectivity vs temperature', 'reactor 2 K hotter with the same contents: r₁/r₂ must change by exp[(E₁−E₂)/R·(1/T − 1/(T+2))]·((T+2)/T)^(Σa₁−Σa₂), since every partial pressure rises by (T+2)/T', `×${(r1 / r0).toFixed(4)} (expected ×${exp.toFixed(4)})`, Math.abs(r1 / r0 / exp - 1) < 1e-9, 'Raising the temperature favours G over H at the reactor; the product split itself is set mainly by the D and E feeds.'); }
  await yieldNow();
  { const q = fresh(); q.ctrl[8].mode = 'MAN'; q.compute(); const g0 = q.c.prodAn[3]; q.cmd[0] *= 1.05; q.advance(4 * 3600); const g1 = q.c.prodAn[3];
    add('Sign: more D feed, more G', 'AC-140 in MAN, D feed valve +5 % for 4 h', `product G ${g0.toFixed(2)} → ${g1.toFixed(2)} mol %`, g1 > g0 + 0.5 && !q.tripped, ''); }
  await yieldNow();
  { const q = fresh(); q.setIDV(6, true); let t = 0; while (!q.tripped && t < 12) { q.advance(600); t += 1 / 6; }
    add('Sign: A feed loss', 'IDV(6) from the base case', q.tripped ? `trip after ${t.toFixed(1)} h: ${q.tripped}` : 'no trip in 12 h', !!q.tripped && /pressure/.test(q.tripped), 'Unreacted C accumulates and the reactor pressure rises to its shutdown limit.'); }
  return out;
}
