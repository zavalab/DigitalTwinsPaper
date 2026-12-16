// Tennessee Eastman Process — reduced-order mechanistic dynamic model.
// Components A..H, four gas-phase reactions, reactor / condenser / separator /
// compressor / stripper, decentralized PI control, IDV disturbances, interlocks.
// Units: time h, flow kmol/h, pressure kPa, temperature °C, volume m³, energy MJ.

export const COMP = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
export const MW = [2.0, 25.4, 28.0, 32.0, 46.0, 48.0, 62.0, 76.0];
const RHO = [0, 0, 0, 299, 365, 328, 612, 617];             // kg/m³ (liquid)
const VM = RHO.map((r, i) => (r ? MW[i] / r : 0));          // m³/kmol (liquid)
const ANT = [null, null, null,
  [20.81, -1444, 259], [21.24, -2114, 266], [21.24, -2114, 266],
  [21.32, -2748, 233], [22.10, -3318, 250]];                 // ln P[Pa] = A + B/(T+C)
export const RG = 8.314;                                     // kPa·m³/(kmol·K)
export const KSCMH = 44.62;                                  // kmol/h per kscmh
const CPG = 0.033, CPL = 0.15;                               // MJ/(kmol·K)

export { RHO, VM, ANT, CPG, CPL };
export function psat(i, T) { const a = ANT[i]; return Math.exp(a[0] + a[1] / (T + a[2])) / 1000; }

// ---------- geometry & equipment constants ----------
export const GEO = {
  VR: 36.8, VLRmin: 7.0, VLRmax: 22.0,       // reactor (level 0–100 % spans VLRmin–VLRmax)
  VS: 99.1, VLSmin: 3.0, VLSmax: 10.0,       // separator
  VC: 9.0, VLCmin: 1.0, VLCmax: 7.0,         // stripper base
};
export const K = {
  // reaction rates at reference (T0, partial pressures p0) [kmol/h]
  T0: 393.55, Vv0: 18.55,
  r1: 113.9, E1: 21439, pA0: 736, pC0: 535, pD0: 30, pE0: 479,
  r2: 95.0, E2: 9814,
  r3: 0.35, r4: 0.08, E3: 29944,
  dH: [130, 115, 100, 80],                    // MJ/kmol, exothermic
  kM: 12, gam: 1.0, gamR: 0.974, lam: 30,                  // reactor interphase transfer, activity, latent
  CR: 60, UAR: 485, FcwR: 227, TcwR: 35,      // reactor cooling coil
  Cv7: 175.3,                                 // reactor → condenser
  CS: 25, UAC: 397, FcwC: 400, TcwC: 40,      // condenser / separator
  Fc0: 1648, dPsh: 400, Wc0: 341.43,          // compressor
  Cv9: 0.749,                                 // purge
  F10max: 66.04, F11max: 49.32,               // m³/h
  STmax: 485.4, lamS: 12.8, CSt: 10, NS: 4,     // stripper
  F1max: 1.017, F2max: 5811, F3max: 8354, F4max: 15.25,
};
export const K0 = JSON.parse(JSON.stringify(K));
// Stream compositions of fresh feeds
export const X1 = [0.9999, 0.0001, 0, 0, 0, 0, 0, 0];
export const X2 = [0, 0.0001, 0, 0.9999, 0, 0, 0, 0];
export const X3 = [0, 0, 0, 0, 0.9999, 0.0001, 0, 0];
export const X4 = [0.485, 0.005, 0.510, 0, 0, 0, 0, 0];

export const XMV = [
  { tag: 'XMV1', name: 'D feed', unit: 'kg/h', base: 63.053 },
  { tag: 'XMV2', name: 'E feed', unit: 'kg/h', base: 53.980 },
  { tag: 'XMV3', name: 'A feed', unit: 'kscmh', base: 24.644 },
  { tag: 'XMV4', name: 'A & C feed', unit: 'kscmh', base: 61.302 },
  { tag: 'XMV5', name: 'Compressor recycle valve', unit: '%', base: 22.210 },
  { tag: 'XMV6', name: 'Purge valve', unit: '%', base: 40.064 },
  { tag: 'XMV7', name: 'Separator liquid flow', unit: 'm³/h', base: 38.100 },
  { tag: 'XMV8', name: 'Stripper product flow', unit: 'm³/h', base: 46.534 },
  { tag: 'XMV9', name: 'Stripper steam valve', unit: '%', base: 47.446 },
  { tag: 'XMV10', name: 'Reactor cooling water', unit: '%', base: 41.106 },
  { tag: 'XMV11', name: 'Condenser cooling water', unit: '%', base: 18.114 },
  { tag: 'XMV12', name: 'Agitator speed', unit: '%', base: 50.0 },
];

export const IDV = [
  { id: 1, name: 'A/C feed ratio, B constant', type: 'Step', where: 'feed4' },
  { id: 2, name: 'B composition, A/C ratio constant', type: 'Step', where: 'feed4' },
  { id: 3, name: 'D feed temperature', type: 'Step', where: 'feedD' },
  { id: 4, name: 'Reactor cooling-water inlet temperature', type: 'Step', where: 'reactor' },
  { id: 5, name: 'Condenser cooling-water inlet temperature', type: 'Step', where: 'condenser' },
  { id: 6, name: 'A feed loss', type: 'Step', where: 'feedA' },
  { id: 7, name: 'C header pressure loss (reduced availability)', type: 'Step', where: 'feed4' },
  { id: 8, name: 'A, B, C feed composition', type: 'Random', where: 'feed4' },
  { id: 9, name: 'D feed temperature', type: 'Random', where: 'feedD' },
  { id: 10, name: 'C feed temperature', type: 'Random', where: 'feed4' },
  { id: 11, name: 'Reactor cooling-water inlet temperature', type: 'Random', where: 'reactor' },
  { id: 12, name: 'Condenser cooling-water inlet temperature', type: 'Random', where: 'condenser' },
  { id: 13, name: 'Reaction kinetics', type: 'Slow drift', where: 'reactor' },
  { id: 14, name: 'Reactor cooling-water valve', type: 'Sticking', where: 'reactor' },
  { id: 15, name: 'Condenser cooling-water valve', type: 'Sticking', where: 'condenser' },
];

// XMEAS definitions: [tag, name, unit, decimals, group]
export const MEAS = [
  ['XMEAS1', 'A feed (stream 1)', 'kscmh', 4, 'feeds'],
  ['XMEAS2', 'D feed (stream 2)', 'kg/h', 0, 'feeds'],
  ['XMEAS3', 'E feed (stream 3)', 'kg/h', 0, 'feeds'],
  ['XMEAS4', 'A & C feed (stream 4)', 'kscmh', 3, 'feeds'],
  ['XMEAS5', 'Recycle flow (stream 8)', 'kscmh', 2, 'compressor'],
  ['XMEAS6', 'Reactor feed rate (stream 6)', 'kscmh', 2, 'reactor'],
  ['XMEAS7', 'Reactor pressure', 'kPa', 1, 'reactor'],
  ['XMEAS8', 'Reactor level', '%', 1, 'reactor'],
  ['XMEAS9', 'Reactor temperature', '°C', 2, 'reactor'],
  ['XMEAS10', 'Purge rate (stream 9)', 'kscmh', 4, 'purge'],
  ['XMEAS11', 'Separator temperature', '°C', 2, 'separator'],
  ['XMEAS12', 'Separator level', '%', 1, 'separator'],
  ['XMEAS13', 'Separator pressure', 'kPa', 1, 'separator'],
  ['XMEAS14', 'Separator underflow (stream 10)', 'm³/h', 2, 'separator'],
  ['XMEAS15', 'Stripper level', '%', 1, 'stripper'],
  ['XMEAS16', 'Stripper pressure', 'kPa', 1, 'stripper'],
  ['XMEAS17', 'Stripper underflow (stream 11)', 'm³/h', 2, 'stripper'],
  ['XMEAS18', 'Stripper temperature', '°C', 2, 'stripper'],
  ['XMEAS19', 'Stripper steam flow', 'kg/h', 1, 'stripper'],
  ['XMEAS20', 'Compressor work', 'kW', 1, 'compressor'],
  ['XMEAS21', 'Reactor CW outlet temperature', '°C', 2, 'reactor'],
  ['XMEAS22', 'Condenser CW outlet temperature', '°C', 2, 'condenser'],
];
['A', 'B', 'C', 'D', 'E', 'F'].forEach((c, i) => MEAS.push([`XMEAS${23 + i}`, `Reactor feed ${c}`, 'mol %', 3, 'analyzer']));
['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].forEach((c, i) => MEAS.push([`XMEAS${29 + i}`, `Purge ${c}`, 'mol %', 3, 'analyzer']));
['D', 'E', 'F', 'G', 'H'].forEach((c, i) => MEAS.push([`XMEAS${37 + i}`, `Product ${c}`, 'mol %', 3, 'analyzer']));
export const NOISE = [0.0012, 1.0, 1.0, 0.004, 0.02, 0.02, 0.4, 0.2, 0.01, 0.0005, 0.01, 0.2, 0.4, 0.03, 0.2, 0.4, 0.03, 0.01, 0.2, 0.15, 0.01, 0.01];

export const NOISE_SD = NOISE.map((x) => 0.5 * x);          // measurement noise standard deviations (assumed)

// ---------- where every number comes from ----------
// DV: Downs & Vogel (1993), tables of the problem statement. TE: the original TE simulation code that accompanied the problem.
// BC: computed from the D&V Mode 1 base case (base flow divided by base valve position). FIT: tuned so that the closed-loop
// steady state of this reduced model reproduces the base case. ASM: assumed for this twin (illustrative).
export const SRC = {
  DV: 'Downs & Vogel (1993)',
  TE: 'original TE simulation code (Downs & Vogel, 1993)',
  BC: 'from the D&V Mode 1 base case',
  FIT: 'tuned to the D&V base case',
  ASM: 'assumed (illustrative)',
};
const fmt = (v, d) => (typeof v === 'number' ? (d == null ? String(+v.toPrecision(5)) : v.toFixed(d)) : v);
// [group, symbol (TeX), description, value(), unit, source]
export const PARAMS = [
  ['Components', 'M_i', 'molecular weights A … H', () => MW.join(', '), 'kg/kmol', 'DV'],
  ['Components', '\\rho_i', 'liquid densities D … H', () => RHO.slice(3).join(', '), 'kg/m³', 'DV'],
  ['Components', 'A_i, B_i, C_i', 'Antoine constants D … H, ln P[Pa] = A + B/(T[°C] + C)', () => ANT.slice(3).map((a) => `(${a.join(', ')})`).join(' '), '–', 'DV'],
  ['Components', 'c_p^V,\\;c_p^L', 'molar heat capacities of gas and liquid (single values)', () => `${CPG}, ${CPL}`, 'MJ/(kmol·K)', 'ASM'],
  ['Feeds', 'x_1 … x_4', 'compositions of streams 1–4 (A 99.99 %; D 99.99 %; E 99.99 %; A 48.5 / B 0.5 / C 51 %)', () => 'see text', 'mol %', 'DV'],
  ['Feeds', 'F_1^{max} … F_4^{max}', 'ranges of XMV1–4 (A, D, E, A & C feeds)', () => `${K.F1max} kscmh, ${K.F2max} kg/h, ${K.F3max} kg/h, ${K.F4max} kscmh`, '–', 'DV'],
  ['Feeds', 'T_D,\\;T_4', 'feed temperatures', () => '45, 45', '°C', 'ASM'],
  ['Valves', 'x_j^{0}', 'base-case positions of XMV1–12', () => XMV.map((m) => m.base).join(', '), '%', 'DV'],
  ['Valves', 'F_{10}^{max}, F_{11}^{max}, \\dot m_s^{max}', 'ranges of XMV7, XMV8 and XMV9 (base flow ÷ base position)', () => `${K.F10max} m³/h, ${K.F11max} m³/h, ${K.STmax} kg/h`, '–', 'BC'],
  ['Valves', '\\tau_v', 'valve actuator time constant', () => '10', 's', 'ASM'],
  ['Kinetics', 'a_{1A},a_{1C},a_{1D}', 'reaction orders of r₁ in pA, pC, pD', () => '1.08, 0.311, 0.874', '–', 'TE'],
  ['Kinetics', 'a_{2A},a_{2C},a_{2E}', 'reaction orders of r₂ in pA, pC, pE', () => '1.15, 0.370, 1', '–', 'TE'],
  ['Kinetics', 'E_k/R', 'activation energies over R for r₁, r₂, r₃ and r₄', () => `${K.E1}, ${K.E2}, ${K.E3}, ${K.E3}`, 'K', 'TE'],
  ['Kinetics', 'r_k^0', 'rates at the reference state (base case)', () => `${K.r1}, ${K.r2}, ${K.r3}, ${K.r4}`, 'kmol/h', 'FIT'],
  ['Kinetics', 'T_0,\\;p_i^0,\\;V_v^0', 'reference state: reactor temperature, partial pressures of A, C, D, E, vapour volume', () => `${K.T0} K; ${K.pA0}, ${K.pC0}, ${K.pD0}, ${K.pE0} kPa; ${K.Vv0} m³`, '–', 'BC'],
  ['Kinetics', '-\\Delta H_k', 'heats of reaction', () => K.dH.join(', '), 'MJ/kmol', 'ASM'],
  ['Reactor', 'V_R', 'reactor volume (1300 ft³)', () => GEO.VR, 'm³', 'TE'],
  ['Reactor', 'V_L^{min},V_L^{max}', 'liquid volumes at 0 and 100 % level', () => `${GEO.VLRmin}, ${GEO.VLRmax}`, 'm³', 'ASM'],
  ['Reactor', 'k_M,\\;\\gamma_R', 'interphase transfer coefficient; activity factor of the reactor liquid', () => `${K.kM}, ${K.gamR}`, 'kmol/(h·kPa), –', 'FIT'],
  ['Reactor', '\\lambda', 'latent heat of G and H (single value)', () => K.lam, 'MJ/kmol', 'ASM'],
  ['Reactor', 'C_R', 'heat capacity of reactor contents and wall', () => K.CR, 'MJ/K', 'ASM'],
  ['Reactor', 'UA_R', 'cooling-coil conductance (clean, agitator at 50 %)', () => K.UAR, 'MJ/(h·K)', 'FIT'],
  ['Reactor', 'F_{cw,R}^{max}', 'reactor cooling-water flow at XMV10 = 100 %', () => K.FcwR, 'm³/h', 'DV'],
  ['Reactor', 'T_{cw,R}', 'reactor cooling-water inlet temperature', () => K.TcwR, '°C', 'TE'],
  ['Gas loop', 'C_{v7}', 'reactor → condenser flow coefficient', () => K.Cv7, 'kmol/(h·kPa^½)', 'FIT'],
  ['Gas loop', 'F_c^0,\\;\\Delta P_{sh},\\;W_c^0', 'compressor curve: flow at zero head, shut-off head, base work', () => `${K.Fc0} kmol/h, ${K.dPsh} kPa, ${K.Wc0} kW`, '–', 'FIT'],
  ['Gas loop', 'C_{v9}', 'purge valve coefficient', () => K.Cv9, 'kmol/(h·kPa^½)', 'FIT'],
  ['Separator', 'V_S', 'separator volume (3500 ft³)', () => GEO.VS, 'm³', 'TE'],
  ['Separator', 'V_{L,S}^{min},V_{L,S}^{max}', 'liquid volumes at 0 and 100 % level', () => `${GEO.VLSmin}, ${GEO.VLSmax}`, 'm³', 'ASM'],
  ['Separator', 'C_S,\\;UA_C', 'separator heat capacity; condenser conductance', () => `${K.CS} MJ/K, ${K.UAC} MJ/(h·K)`, '–', 'FIT'],
  ['Separator', 'F_{cw,C}^{max}', 'condenser cooling-water flow at XMV11 = 100 %', () => K.FcwC, 'm³/h', 'ASM'],
  ['Separator', 'T_{cw,C}', 'condenser cooling-water inlet temperature', () => K.TcwC, '°C', 'TE'],
  ['Stripper', 'N', 'ideal stages (Kremser); drawn as N trays', () => K.NS, '–', 'ASM'],
  ['Stripper', 'V_C,\\;V_{L,C}^{min},V_{L,C}^{max}', 'base volume; liquid volumes at 0 and 100 % level', () => `${GEO.VC}, ${GEO.VLCmin}, ${GEO.VLCmax}`, 'm³', 'ASM'],
  ['Stripper', 'C_C,\\;\\lambda_S', 'stripper heat capacity; heat of stripping', () => `${K.CSt} MJ/K, ${K.lamS} MJ/kmol`, '–', 'ASM'],
  ['Measurements', '\\sigma_j', 'noise standard deviations of XMEAS 1–22', () => 'sensor table', '–', 'ASM'],
  ['Measurements', 'T_s,\\;\\theta', 'analyzer sampling: feed and purge 0.1 h, product 0.25 h; each reports one sample late', () => '0.1, 0.25', 'h', 'DV'],
  ['Control', 'K_c,\\;\\tau_I', 'PI tunings of the 11 loops', () => 'loop table', '–', 'ASM'],
  ['Safety', '—', 'shutdown limits: P_R > 3000 kPa, V_L,R ∉ [2, 24] m³, T_R > 175 °C, V_L,S ∉ [1, 12] m³, V_L,C ∉ [1, 8] m³; alarm at 2895 kPa', () => '', '–', 'DV'],
  ['Economics', 'c_i', 'cost coefficients: A 2.206, C 6.177, D 22.06, E 14.56, F 17.89, G 30.44, H 22.94 $/kmol; power 0.0536 $/kWh; steam 0.0318 $/kg', () => '', '–', 'DV'],
  ['Disturbances', '—', 'IDV 1–15: magnitudes, time constants and drift period chosen for this twin', () => '', '–', 'ASM'],
];
// Published Mode 1 base case (Downs & Vogel, 1993): XMEAS 1–41, for the calibration table
export const PUB = [0.25052, 3664.0, 4509.3, 9.3477, 26.902, 42.339, 2705.0, 75.000, 120.40, 0.33712, 80.109, 50.000, 2633.7, 25.160, 50.000, 3102.2, 22.949, 65.731, 230.31, 341.43, 94.599, 77.297,
  32.188, 8.8933, 26.383, 6.8820, 18.776, 1.6567, 32.958, 13.823, 23.978, 1.2565, 18.579, 2.2633, 4.8436, 2.2986, 0.01787, 0.83570, 0.09858, 53.724, 43.828];
// where each continuous measurement sits on the flowsheet (for the sensor table)
export const SENSOR_AT = ['stream 1', 'stream 2', 'stream 3', 'stream 4', 'stream 8', 'stream 6', 'R-101', 'R-101', 'R-101', 'stream 9', 'V-101', 'V-101', 'V-101', 'stream 10', 'C-101', 'C-101', 'stream 11', 'C-101', 'C-101 reboiler', 'K-101', 'R-101 CW return', 'E-101 CW return'];
export const SENSOR_FAULTS = { bias: 'bias', drift: 'drift (per hour)', stuck: 'stuck at last value', zero: 'failed (reads 0)' };

const sum = (a) => a.reduce((s, v) => s + v, 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function gauss(rng) { let u = 0, v = 0; while (!u) u = rng(); while (!v) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
export function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Rachford–Rice flash of a molar flow vector f at T, P; A,B,C non-condensable.
export function flash(f, T, P, gam) {
  const F = sum(f); if (F <= 1e-12) return { v: f.map(() => 0), l: f.map(() => 0), beta: 1 };
  const z = f.map((x) => x / F);
  const Kv = f.map((_, i) => (i < 3 ? 1e7 : gam * psat(i, T) / P));
  const g = (b) => { let s = 0; for (let i = 0; i < 8; i++) s += z[i] * (Kv[i] - 1) / (1 + b * (Kv[i] - 1)); return s; };
  let beta;
  if (g(1) >= 0) beta = 1;          // all vapour
  else if (g(0) <= 0) beta = 0;     // (never with A,B,C present)
  else { let lo = 0, hi = 1; for (let k = 0; k < 44; k++) { const m = 0.5 * (lo + hi); if (g(m) > 0) lo = m; else hi = m; } beta = 0.5 * (lo + hi); }
  const l = z.map((zi, i) => F * (1 - beta) * zi / (1 + beta * (Kv[i] - 1)));
  const v = f.map((fi, i) => Math.max(0, fi - l[i]));
  return { v, l, beta };
}
export function kremser(S, N) { if (Math.abs(S - 1) < 1e-6) return N / (N + 1); const sn = Math.pow(S, N + 1); return (sn - S) / (sn - 1); }

export const CTRL_DEFS = [
  // pv = XMEAS index (0-based); mv = XMV index, or casc = index of controller whose set-point is the output
  // kc in %(or SP units) per PV unit, ti in hours, dir +1: PV up → output up
  { tag: 'TC-101', name: 'Reactor temperature', pv: 8, sp: 120.40, mv: 9, kc: 8.0, ti: 0.10, dir: 1, unit: '°C', lo: 100, hi: 150 },
  { tag: 'PC-101', name: 'Reactor pressure', pv: 6, sp: 2705.0, mv: 3, kc: 0.06, ti: 0.5, dir: -1, unit: 'kPa', lo: 2500, hi: 2950 },
  { tag: 'LC-101', name: 'Reactor level', pv: 7, sp: 75.0, casc: 3, kc: 0.15, ti: 1.5, dir: -1, unit: '%', lo: 50, hi: 100, olo: 65, ohi: 95 },
  { tag: 'TC-102', name: 'Separator temperature', pv: 10, sp: 80.10, mv: 10, kc: 4.0, ti: 0.10, dir: 1, unit: '°C', lo: 65, hi: 95 },
  { tag: 'LC-102', name: 'Separator level', pv: 11, sp: 50.0, mv: 6, kc: 1.5, ti: 0.5, dir: 1, unit: '%', lo: 10, hi: 90 },
  { tag: 'LC-103', name: 'Stripper level', pv: 14, sp: 50.0, mv: 7, kc: 2.0, ti: 0.5, dir: 1, unit: '%', lo: 10, hi: 90 },
  { tag: 'TC-103', name: 'Stripper temperature', pv: 17, sp: 65.73, mv: 8, kc: 4.0, ti: 0.15, dir: -1, unit: '°C', lo: 40, hi: 90 },
  { tag: 'FC-111', name: 'Production rate (stream 11)', pv: 16, sp: 22.95, mv: 1, kc: 2.0, ti: 1.0, dir: -1, unit: 'm³/h', lo: 15, hi: 30 },
  { tag: 'AC-140', name: 'Product G (mol %)', pv: 39, sp: 53.72, mv: 0, kc: 1.0, ti: 1.5, dir: -1, unit: 'mol %', lo: 30, hi: 80 },
  { tag: 'AC-123', name: 'Reactor feed A (mol %)', pv: 22, sp: 32.19, mv: 2, kc: 3.0, ti: 1.0, dir: -1, unit: 'mol %', lo: 20, hi: 45 },
  { tag: 'AC-130', name: 'Purge B (mol %)', pv: 29, sp: 13.82, mv: 5, kc: 3.0, ti: 2.0, dir: 1, unit: 'mol %', lo: 5, hi: 30 },
];

export class Plant {
  constructor(init) { this.init = init || null; this.reset(); }

  reset() {
    this.t = 0; this.rng = mulberry(12345);
    const I = this.init;
    if (I) {
      Object.assign(this, JSON.parse(JSON.stringify(I.state)));
    } else {
      const yR = [0.272, 0.114, 0.198, 0.011, 0.177, 0.0215, 0.119, 0.082];
      const nR = 2705 * 18.55 / (RG * 393.55);
      this.ng = yR.map((y) => y * nR);
      const xR = [0, 0, 0, 0.001, 0.06, 0.01, 0.43, 0.499];
      this.nl = xR.map((x) => x * 161);
      this.TR = 120.4;
      const yS = [0.3296, 0.1382, 0.2398, 0.0126, 0.1858, 0.0226, 0.0484, 0.0230];
      this.sg = yS.map((y) => y * 2634 * 92.6 / (RG * 353.25));
      const xS = [0, 0, 0, 0.002, 0.13, 0.016, 0.47, 0.382];
      this.sl = xS.map((x) => x * 58);
      this.TS = 80.1;
      const xC = [0, 0, 0, 0.0002, 0.0084, 0.001, 0.537, 0.4535];
      this.cl = xC.map((x) => x * 37);
      this.TC = 65.73;
      this.valve = XMV.map((m) => m.base);
    }
    this.cmd = this.valve.slice();
    this.ctrl = CTRL_DEFS.map((d) => ({ ...d, mode: 'AUTO', out: d.casc != null ? CTRL_DEFS[d.casc].sp : this.valve[d.mv], e1: null }));
    if (I && I.ctrl) I.ctrl.forEach((c, k) => { this.ctrl[k].sp = c.sp; this.ctrl[k].out = c.out; });
    this.idv = new Array(16).fill(false);
    this.deg = { cat: 1, foul: 1, cfoul: 1, catRate: 0, foulRate: 0 };
    this.structure = 'A'; this.softPV = NaN; this.hooks = this.hooks || [];
    this.ctrl.forEach((k) => { k.iae = 0; k.useSoft = false; k.disabled = false; });
    this.dist = { ou: new Array(8).fill(0), kin: 1, kinT: 0 };
    this.anFeed = null; this.anPurge = null; this.anProd = null; this.anPend = {};
    this.tripped = null; this.events = []; this.hist = []; this.histT = -1e9;
    this.alarmState = {};
    this.sfault = {}; this.net = { delay: 0, loss: 0, q: [], sent: 0, lost: 0, age: 0 }; this.netRng = mulberry(777);
    this.prodVol = 0;
    this.compute();
    this.anFeed = this.c.feedAn.slice(); this.anPurge = this.c.purgeAn.slice(); this.anProd = this.c.prodAn.slice();
    this.anPend = { feed: this.anFeed.slice(), purge: this.anPurge.slice(), prod: this.anProd.slice() };
    this.measure(true); this.rx = this.meas;
    this.aud = { mIn: 0, mOut: 0, m0: this.massHoldup(), t0: this.t };
    this.record(true);
  }

  // total mass held in the plant (kg); reactions conserve mass, so dM/dt = mass in − mass out
  massHoldup() { let s = 0; for (let i = 0; i < 8; i++) s += MW[i] * (this.ng[i] + this.nl[i] + this.sg[i] + this.sl[i] + this.cl[i]); return s; }
  auditReset() { this.aud = { mIn: 0, mOut: 0, m0: this.massHoldup(), t0: this.t }; }
  audit() { const a = this.aud, M = this.massHoldup(), acc = M - a.m0, net = a.mIn - a.mOut; return { hours: this.t - a.t0, M, acc, net, res: acc - net, rel: (acc - net) / Math.max(1, a.mIn) }; }

  log(msg, kind = 'info') { this.events.unshift({ t: this.t, msg, kind }); if (this.events.length > 300) this.events.pop(); }

  // ----- disturbances -----
  distVals() {
    const d = this.idv, o = this.dist.ou;
    const x4 = X4.slice();
    if (d[1]) { x4[0] = 0.485 - 0.03; x4[2] = 0.510 + 0.03; }
    if (d[2]) { x4[1] = 0.005 + 0.004; x4[0] -= 0.002; x4[2] -= 0.002; }
    if (d[8]) { x4[0] += 0.02 * o[0]; x4[1] = Math.max(0, x4[1] + 0.004 * o[1]); x4[2] = 1 - x4[0] - x4[1]; }
    return {
      x4,
      TcwR: K.TcwR + (d[4] ? 5 : 0) + (d[11] ? 3.0 * o[2] : 0),
      TcwC: K.TcwC + (d[5] ? 5 : 0) + (d[12] ? 3.0 * o[3] : 0),
      TD: 45 + (d[3] ? 5 : 0) + (d[9] ? 3.0 * o[4] : 0),
      T4: 45 + (d[10] ? 4.0 * o[5] : 0),
      aLoss: d[6] ? 0 : 1,
      cAvail: d[7] ? 0.8 : 1,
      kin: this.dist.kin,
    };
  }

  // ----- algebraic part: flows, rates, heats -----
  compute() {
    const v = this.valve, D = this.distVals(), c = {};
    c.D = D;
    // geometry
    const VLR = this.nl.reduce((s, n, i) => s + n * VM[i], 0);
    const VvR = Math.max(1.0, GEO.VR - VLR);
    const TRK = this.TR + 273.15;
    const nG = sum(this.ng);
    const PR = nG * RG * TRK / VvR;
    const yR = this.ng.map((n) => n / nG);
    const pp = yR.map((y) => y * PR);
    const VLS = this.sl.reduce((s, n, i) => s + n * VM[i], 0);
    const VvS = Math.max(1.0, GEO.VS - VLS);
    const TSK = this.TS + 273.15;
    const nS = sum(this.sg);
    const PS = nS * RG * TSK / VvS;
    const yS = this.sg.map((n) => n / nS);
    const VLC = this.cl.reduce((s, n, i) => s + n * VM[i], 0);
    Object.assign(c, { VLR, VvR, PR, yR, pp, VLS, VvS, PS, yS, VLC });

    // fresh feeds
    const F1 = K.F1max * v[2] / 100 * KSCMH * D.aLoss;
    const F2 = K.F2max * v[0] / 100 / MW[3];
    const F3 = K.F3max * v[1] / 100 / MW[4];
    const F4 = Math.min(K.F4max * v[3] / 100, K.F4max * D.cAvail) * KSCMH;
    Object.assign(c, { F1, F2, F3, F4 });

    // reactor → condenser
    const F7 = K.Cv7 * Math.sqrt(Math.max(0, PR - PS));
    // compressor / recycle
    const head = Math.max(0, PR - PS);
    const Fcomp = K.Fc0 * Math.max(0, 1 - head / K.dPsh);
    const F8 = Fcomp * (1 - 0.5 * v[4] / 100);
    const W = K.Wc0 * (Fcomp / 1335.6) * (0.55 + 0.45 * head / 71.3);
    const F9 = K.Cv9 * v[5] / 100 * Math.sqrt(Math.max(0, PS - 101));
    // separator liquid
    const nSL = sum(this.sl), xS = this.sl.map((n) => n / Math.max(nSL, 1e-9));
    const vmS = xS.reduce((s, x, i) => s + x * VM[i], 0) || 0.11;
    const Q10 = VLS > 0.05 ? K.F10max * v[6] / 100 : 0;
    const F10 = Q10 / vmS;
    // stripper
    const nCL = sum(this.cl), xC = this.cl.map((n) => n / Math.max(nCL, 1e-9));
    const vmC = xC.reduce((s, x, i) => s + x * VM[i], 0) || 0.11;
    const Q11 = VLC > 0.05 ? K.F11max * v[7] / 100 : 0;
    const F11 = Q11 / vmC;
    const steam = K.STmax * v[8] / 100;
    const F5gas = D.x4.map((x) => x * F4);
    const PC = PR + 397 * Math.pow(Math.max(0.05, (F4 + 40) / (417.1 + 40)), 2);
    const VL = F4 / Math.max(F10, 1);
    const phi = xS.map((_, i) => (i < 3 ? 1 : kremser(K.gam * psat(i, this.TC) / PC * VL, K.NS)));
    const F10v = xS.map((x) => x * F10);
    const strip = F10v.map((f, i) => phi[i] * f);
    const F5 = F5gas.map((g, i) => g + strip[i]);
    Object.assign(c, { F7, F8, F9, W, head, Fcomp, F10, Q10, F11, Q11, steam, F5, PC, phi, xS, xC, strip, F10v });

    // reactor feed (stream 6)
    const F6v = new Array(8).fill(0);
    for (let i = 0; i < 8; i++) F6v[i] = X1[i] * F1 + X2[i] * F2 + X3[i] * F3 + F5[i] + yS[i] * F8;
    c.F6v = F6v; c.F6 = sum(F6v);
    c.feedAn = F6v.map((f) => 100 * f / c.F6);
    c.purgeAn = yS.map((y) => 100 * y);
    const xC5 = xC.slice(3); const s5 = sum(xC5) || 1;
    c.prodAn = xC5.map((x) => 100 * x / s5);
    const Trec = this.TS + 25 * (0.4 + 0.6 * head / 71.3);
    c.Tfeed = (F8 * Trec + sum(F5) * this.TC + F1 * 45 + F2 * D.TD + F3 * 45 + 0 * D.T4) / Math.max(c.F6, 1);
    c.Trec = Trec;

    // kinetics
    const fT = (E) => Math.exp(-E * (1 / TRK - 1 / K.T0));
    const vf = VvR / K.Vv0;
    const pos = (p, p0) => Math.max(0, p) / p0;
    const cat = this.deg.cat;
    const r1 = K.r1 * cat * D.kin * vf * fT(K.E1) * Math.pow(pos(pp[0], K.pA0), 1.08) * Math.pow(pos(pp[2], K.pC0), 0.311) * Math.pow(pos(pp[3], K.pD0), 0.874);
    const r2 = K.r2 * cat * D.kin * vf * fT(K.E2) * Math.pow(pos(pp[0], K.pA0), 1.15) * Math.pow(pos(pp[2], K.pC0), 0.370) * pos(pp[4], K.pE0);
    const r3 = K.r3 * cat * vf * fT(K.E3) * pos(pp[0], K.pA0) * pos(pp[4], K.pE0);
    const r4 = K.r4 * cat * vf * fT(K.E3) * pos(pp[0], K.pA0) * pos(pp[3], K.pD0);
    c.r = [r1, r2, r3, r4];
    c.Qrxn = K.dH[0] * r1 + K.dH[1] * r2 + K.dH[2] * r3 + K.dH[3] * r4;

    // interphase transfer in reactor (positive = condensation)
    const nLR = sum(this.nl);
    const N = new Array(8).fill(0);
    for (let i = 3; i < 8; i++) {
      const x = nLR > 1e-6 ? this.nl[i] / nLR : 0;
      N[i] = K.kM * (pp[i] - x * K.gamR * psat(i, this.TR));
      if (N[i] < 0 && this.nl[i] <= 1e-6) N[i] = 0;
    }
    c.N = N; c.xR = this.nl.map((n) => n / Math.max(nLR, 1e-9));

    // reactor cooling coil
    const agit = clamp(v[11], 0, 100) / 50;
    const mcpR = K.FcwR * 1000 * 4.18e-3 * v[9] / 100;
    const UAR = this.deg.foul * K.UAR * Math.pow(Math.max(agit, 0.05), 0.3);
    const ntuR = mcpR > 1e-3 ? UAR / mcpR : 50;
    const ToutR = this.TR - (this.TR - D.TcwR) * Math.exp(-ntuR);
    c.Qcw = mcpR * (ToutR - D.TcwR); c.TcwRout = mcpR > 1e-3 ? ToutR : this.TR; c.mcpR = mcpR; c.FcwR = K.FcwR * v[9] / 100;

    // condenser + separator flash of stream 7
    const f7 = yR.map((y) => y * F7);
    const fl = flash(f7, this.TS, PS, K.gam);
    c.fl = fl; c.f7 = f7;
    const mcpC = K.FcwC * 1000 * 4.18e-3 * v[10] / 100;
    const ntuC = mcpC > 1e-3 ? this.deg.cfoul * K.UAC / mcpC : 50;
    const ToutC = this.TS - (this.TS - D.TcwC) * Math.exp(-ntuC);
    c.Qcond = mcpC * (ToutC - D.TcwC); c.TcwCout = mcpC > 1e-3 ? ToutC : this.TS; c.FcwC = K.FcwC * v[10] / 100;
    c.Lcond = sum(fl.l);

    // derived displays
    c.levR = 100 * (VLR - GEO.VLRmin) / (GEO.VLRmax - GEO.VLRmin);
    c.levS = 100 * (VLS - GEO.VLSmin) / (GEO.VLSmax - GEO.VLSmin);
    c.levC = 100 * (VLC - GEO.VLCmin) / (GEO.VLCmax - GEO.VLCmin);
    c.prodG = c.prodAn[3]; c.prodH = c.prodAn[4];
    c.prodKgh = this.cl.reduce((s, n, i) => s + n * MW[i], 0) / Math.max(nCL, 1e-9) * F11;
    this.c = c;
    return c;
  }

  // ----- one explicit step (dt in hours) -----
  deriv(dt) {
    const c = this.c, D = c.D;
    { // mass audit: flows across the plant boundary during this step
      const nS0 = sum(this.sg), nC0 = Math.max(sum(this.cl), 1e-9); let mi = 0, mo = 0;
      for (let i = 0; i < 8; i++) { mi += MW[i] * (X1[i] * c.F1 + X2[i] * c.F2 + X3[i] * c.F3 + D.x4[i] * c.F4); mo += MW[i] * (c.F9 * this.sg[i] / nS0 + c.F11 * this.cl[i] / nC0); }
      this.aud.mIn += dt * mi; this.aud.mOut += dt * mo;
    }
    // reactor vapour & liquid
    const nG = sum(this.ng);
    const nu = [[-1, 0, -1, -1, 0, 0, 1, 0], [-1, 0, -1, 0, -1, 0, 0, 1], [-1, 0, 0, 0, -1, 1, 0, 0], [0, 0, 0, -3, 0, 2, 0, 0]];
    for (let i = 0; i < 8; i++) {
      let g = c.F6v[i] - c.F7 * this.ng[i] / nG - c.N[i];
      for (let k = 0; k < 4; k++) g += nu[k][i] * c.r[k];
      this.ng[i] = Math.max(1e-9, this.ng[i] + dt * g);
      this.nl[i] = Math.max(0, this.nl[i] + dt * c.N[i]);
    }
    const Nnet = sum(c.N);
    const dTR = (c.Qrxn - c.Qcw - c.F6 * CPG * (this.TR - c.Tfeed) + K.lam * Nnet) / K.CR;
    // separator
    const nS = sum(this.sg), nSL = sum(this.sl);
    const Fout = c.F8 + c.F9 + 0;      // compressor suction + purge
    for (let i = 0; i < 8; i++) {
      this.sg[i] = Math.max(1e-9, this.sg[i] + dt * (c.fl.v[i] - Fout * this.sg[i] / nS));
      this.sl[i] = Math.max(0, this.sl[i] + dt * (c.fl.l[i] - c.F10 * this.sl[i] / Math.max(nSL, 1e-9)));
    }
    const dTS = (c.F7 * CPG * (this.TR - this.TS) + c.Lcond * K.lam - c.Qcond) / K.CS;
    // stripper
    const nCL = sum(this.cl);
    for (let i = 0; i < 8; i++) {
      const inn = c.F10v[i] - c.strip[i];
      this.cl[i] = Math.max(0, this.cl[i] + dt * (inn - c.F11 * this.cl[i] / Math.max(nCL, 1e-9)));
    }
    const Qs = c.steam * 2.0;
    const dTC = ((c.F10) * CPL * (this.TS - this.TC) + c.F4 * CPG * (D.T4 - this.TC) + Qs - K.lamS * sum(c.strip.slice(3)) - 0.5 * (this.TC - 25)) / K.CSt;
    this.TR += dt * dTR; this.TS += dt * dTS; this.TC += dt * dTC;
  }

  // ----- measurements (with noise & analyzer sampling) -----
  measure(quiet) {
    const c = this.c, v = this.valve, nz = (k) => (quiet || this.noiseOff ? 0 : NOISE[k] * gauss(this.rng) * 0.5);
    const m = [
      c.F1 / KSCMH, c.F2 * MW[3], c.F3 * MW[4], c.F4 / KSCMH, c.F8 / KSCMH, c.F6 / KSCMH,
      c.PR, c.levR, this.TR, c.F9 / KSCMH, this.TS, c.levS, c.PS, c.Q10, c.levC, c.PC, c.Q11, this.TC, c.steam, c.W, c.TcwRout, c.TcwCout,
    ].map((x, k) => x + nz(k));
    for (let i = 0; i < 6; i++) m.push(this.anFeed[i]);
    for (let i = 0; i < 8; i++) m.push(this.anPurge[i]);
    for (let i = 0; i < 5; i++) m.push(this.anProd[i]);
    for (const k in this.sfault) {   // faulty transmitters report a wrong value
      const f = this.sfault[k], i = +k;
      if (f.type === 'bias') m[i] += f.mag;
      else if (f.type === 'drift') m[i] += f.mag * (this.t - f.t0);
      else if (f.type === 'stuck') { if (f.held == null) f.held = this.meas ? this.meas[i] : m[i]; m[i] = f.held; }
      else if (f.type === 'zero') m[i] = 0;
    }
    this.meas = m;
    return m;
  }

  // communication network between the field and the control system: each 0.5 s packet of measurements
  // arrives after a latency or is lost; controllers, alarms and the twin act on what has arrived (this.rx)
  transmit() {
    const N = this.net;
    if (!N.delay && !N.loss) { N.q.length = 0; this.rx = this.meas; N.age = 0; return; }
    N.sent++;
    if (this.netRng() < N.loss) N.lost++; else N.q.push({ t: this.t + N.delay / 3600, s: this.t, m: this.meas.slice() });
    while (N.q.length && N.q[0].t <= this.t + 1e-12) { const pk = N.q.shift(); this.rx = pk.m; this.rxT = pk.s; }
    N.age = (this.t - (this.rxT ?? this.t)) * 3600;
  }

  analyzers(tPrev) {
    const cross = (Ts) => Math.floor(this.t / Ts) > Math.floor(tPrev / Ts);
    if (cross(0.1)) { this.anFeed = this.anPend.feed; this.anPend.feed = this.c.feedAn.slice(); this.anPurge = this.anPend.purge; this.anPend.purge = this.c.purgeAn.slice(); }
    if (cross(0.25)) { this.anProd = this.anPend.prod; this.anPend.prod = this.c.prodAn.slice(); }
  }

  controllers(dt) {
    const m = this.rx;
    for (const k of this.ctrl) {
      if (k.mode !== 'AUTO' || k.disabled) { k.e1 = null; continue; }
      const pv = k.useSoft && Number.isFinite(this.softPV) ? this.softPV : m[k.pv];
      const e = pv - k.sp;
      k.iae += Math.abs(e) * dt;
      if (k.e1 === null) k.e1 = e;
      // analyzer loops act on fresh samples only
      const lo = k.casc != null ? k.olo : 0, hi = k.casc != null ? k.ohi : 100;
      k.out = clamp(k.out + k.dir * k.kc * ((e - k.e1) + dt / k.ti * e), lo, hi);
      k.e1 = e;
      if (k.casc != null) this.ctrl[k.casc].sp = k.out; else this.cmd[k.mv] = k.out;
    }
  }

  valves(dt) {
    for (let i = 0; i < 12; i++) {
      const tgt = clamp(this.cmd[i], 0, 100);
      const sticky = (i === 9 && this.idv[14]) || (i === 10 && this.idv[15]);
      if (sticky) { if (Math.abs(tgt - this.valve[i]) > 2.5) this.valve[i] = tgt; continue; }
      const tau = 10 / 3600; // 10 s actuator lag
      this.valve[i] += (tgt - this.valve[i]) * Math.min(1, dt / tau);
    }
  }

  stepOU(dt) {
    const g = this.deg;
    if (g.catRate) g.cat = Math.max(0.3, g.cat - g.catRate / 100 * dt);
    if (g.foulRate) g.foul = Math.max(0.3, g.foul - g.foulRate / 100 * dt);
    const o = this.dist.ou, tau = 0.5;
    for (let i = 0; i < o.length; i++) o[i] += -o[i] * dt / tau + Math.sqrt(2 * dt / tau) * gauss(this.rng);
    if (this.idv[13]) { this.dist.kinT += dt; this.dist.kin = 1 - 0.04 * Math.sin(this.dist.kinT * 2 * Math.PI / 6) - 0.02 * o[6]; }
    else this.dist.kin += (1 - this.dist.kin) * Math.min(1, dt / 0.2);
  }

  interlocks() {
    const c = this.c;
    const L = [
      [c.PR > 3000, 'Reactor pressure high (> 3000 kPa)'],
      [c.VLR > 24, 'Reactor level high (> 24 m³ liquid)'],
      [c.VLR < 2, 'Reactor level low (< 2 m³ liquid)'],
      [this.TR > 175, 'Reactor temperature high (> 175 °C)'],
      [c.VLS > 12, 'Separator level high (> 12 m³)'],
      [c.VLS < 1, 'Separator level low (< 1 m³)'],
      [c.VLC > 8, 'Stripper level high (> 8 m³)'],
      [c.VLC < 1, 'Stripper level low (< 1 m³)'],
    ];
    for (const [hit, why] of L) if (hit) { this.tripped = why; this.log(`EMERGENCY SHUTDOWN — ${why}`, 'trip'); return true; }
    return false;
  }

  alarms() {
    const m = this.rx, A = [];
    const on = (id) => !!this.alarmState[id];
    const chk = (id, cond, txt, sev) => { if (cond) A.push({ id, txt, sev }); };
    const band = (id, v, lo, hi, db) => (on(id) ? v > hi - db || v < lo + db : v > hi || v < lo);
    chk('PR', on('PR') ? m[6] > 2870 : m[6] > 2895, `Reactor P ${m[6].toFixed(0)} kPa`, m[6] > 2950 ? 'bad' : 'warn');
    chk('TR', band('TR', m[8], 112, 128, 1), `Reactor T ${m[8].toFixed(1)} °C`, m[8] > 140 ? 'bad' : 'warn');
    chk('LR', band('LR', m[7], 55, 90, 2), `Reactor level ${m[7].toFixed(0)} %`, 'warn');
    chk('LS', band('LS', m[11], 15, 85, 2), `Separator level ${m[11].toFixed(0)} %`, 'warn');
    chk('LC', band('LC', m[14], 15, 85, 2), `Stripper level ${m[14].toFixed(0)} %`, 'warn');
    chk('A', m[0] < 0.05, 'A feed lost', 'bad');
    chk('CW', this.valve[9] > 95, 'Reactor CW valve saturated', 'warn');
    chk('G', Math.abs(m[39] - this.ctrl[8].sp) > (on('G') ? 3 : 4), `Product G ${m[39].toFixed(1)} %`, 'warn');
    if (this.tripped) A.unshift({ id: 'TRIP', txt: 'PLANT TRIPPED', sev: 'bad' });
    for (const a of A) if (!this.alarmState[a.id]) this.log(`Alarm: ${a.txt}`, a.sev === 'bad' ? 'bad' : 'warn');
    for (const id in this.alarmState) if (!A.find((a) => a.id === id)) this.log(`Cleared: ${this.alarmState[id]}`, 'ok');
    this.alarmState = Object.fromEntries(A.map((a) => [a.id, a.txt]));
    this.alarmList = A;
    return A;
  }

  record(force) {
    if (!force && this.t - this.histT < 20 / 3600) return;
    this.histT = this.t;
    const c = this.c, m = this.meas;
    this.hist.push({ t: this.t, m: m.slice(), v: this.valve.slice(), r: c.r.slice(), Qcw: c.Qcw, Qcond: c.Qcond, ToG: c.prodG });
    if (this.hist.length > 9000) this.hist.splice(0, 1000);
  }

  step(dtSec) {
    if (this.tripped) return;
    const dt = dtSec / 3600, tPrev = this.t;
    this.stepOU(dt);
    this.compute();
    this.deriv(dt);
    this.t += dt;
    this.prodVol += this.c.Q11 * dt;
    this.compute();
    this.analyzers(tPrev);
    this.measure(false);
    this.transmit();
    this.controllers(dt);
    this.valves(dt);
    if (this.interlocks()) { this.alarms(); this.record(true); return; }
    if (Math.floor(this.t * 360) > Math.floor(tPrev * 360)) this.alarms(); // every 10 s
    for (const h of this.hooks) h(this, dt);
    this.record(false);
  }

  advance(seconds, h = 0.5) {
    const n = Math.max(1, Math.round(seconds / h));
    for (let k = 0; k < n && !this.tripped; k++) this.step(seconds / n);
  }

  setSensorFault(i, type, mag) {
    if (!type || type === 'none') { delete this.sfault[i]; this.log(`${MEAS[i][0]} ${MEAS[i][1]} sensor restored`, 'ok'); return; }
    this.sfault[i] = { type, mag, t0: this.t, held: null };
    this.log(`Sensor fault: ${MEAS[i][0]} ${MEAS[i][1]} — ${SENSOR_FAULTS[type]}${type === 'bias' || type === 'drift' ? ' ' + mag + ' ' + MEAS[i][2] : ''}`, 'warn');
  }
  setNet(delay, loss) {
    const N = this.net; if (N.delay === delay && N.loss === loss) return;
    if (!N.delay && !N.loss) this.rxT = this.t;   // the control system holds the data it had when the network degraded
    N.delay = delay; N.loss = loss; N.sent = 0; N.lost = 0;
    this.log(`Network: latency ${delay} s, packet loss ${(loss * 100).toFixed(0)} %`, delay || loss ? 'warn' : 'ok');
  }
  setIDV(i, on) { this.idv[i] = on; this.log(`IDV(${i}) ${IDV[i - 1].name} — ${on ? 'ON' : 'off'}`, on ? 'warn' : 'info'); }
  setSP(k, sp) { const c = this.ctrl[k]; this.log(`${c.tag} set-point ${c.sp.toFixed(2)} → ${sp.toFixed(2)} ${c.unit}`, 'sp'); c.sp = sp; }
  setMode(k, mode) { const c = this.ctrl[k]; c.mode = mode; c.out = c.casc != null ? this.ctrl[c.casc].sp : this.cmd[c.mv]; c.e1 = null; this.log(`${c.tag} → ${mode}`, 'sp'); }
  setXMV(i, val) {
    const k = this.ctrl.findIndex((c) => c.mv === i && c.casc == null && c.mode === 'AUTO' && !c.disabled);
    if (k >= 0) this.setMode(k, 'MAN');
    this.cmd[i] = val; this.log(`${XMV[i].tag} ${XMV[i].name} → ${val.toFixed(1)} %`, 'sp');
  }

  clone() {
    const q = Object.create(Plant.prototype);
    for (const [k, v] of Object.entries(this)) {
      if (k === 'hooks') q.hooks = [];
      else if (k === 'rng') q.rng = mulberry((Math.random() * 1e9) | 0);
      else if (k === 'netRng') q.netRng = mulberry((Math.random() * 1e9) | 0);
      else if (k === 'hist' || k === 'events') q[k] = [];
      else if (k === 'init') q.init = v;
      else q[k] = structuredClone(v);
    }
    q.ctrl.forEach((c) => (c.useSoft = false));
    return q;
  }

  // Control structure: A = plant-wide scheme used by default; B = pairing drawn on the textbook P&ID
  setStructure(name, quiet) {
    const byTag = (t) => this.ctrl.find((c) => c.tag === t);
    const pc = byTag('PC-101'), lc = byTag('LC-101'), fc = byTag('FC-111'), ac = byTag('AC-130');
    const D = Object.fromEntries(CTRL_DEFS.map((d) => [d.tag, d]));
    if (name === 'B') {
      Object.assign(pc, { mv: 5, dir: 1, kc: 0.25, ti: 0.4, casc: undefined });
      Object.assign(lc, { mv: 1, dir: -1, kc: 0.8, ti: 1.0, casc: undefined });
      Object.assign(fc, { mv: 3, dir: -1, kc: 1.0, ti: 1.0 });
      ac.disabled = true;
    } else {
      for (const k of [pc, lc, fc]) { const d = D[k.tag]; Object.assign(k, { mv: d.mv, dir: d.dir, kc: d.kc, ti: d.ti, casc: d.casc, olo: d.olo, ohi: d.ohi }); }
      ac.disabled = false;
    }
    for (const k of [pc, lc, fc, ac]) { k.e1 = null; k.out = k.casc != null ? this.ctrl[k.casc].sp : this.cmd[k.mv]; }
    this.structure = name;
    if (!quiet) this.log(`Control structure → ${name === 'B' ? 'B (P&ID pairing: level→E feed, pressure→purge, rate→A&C)' : 'A (plant-wide: level→separator T, pressure→A&C, rate→E feed)'}`, 'sp');
  }

  snapshot() {
    const S = {}; for (const k of ['ng', 'nl', 'TR', 'sg', 'sl', 'TS', 'cl', 'TC', 'valve']) S[k] = this[k];
    return { state: JSON.parse(JSON.stringify(S)), ctrl: this.ctrl.map((c) => ({ sp: c.sp, out: c.out })) };
  }
}
