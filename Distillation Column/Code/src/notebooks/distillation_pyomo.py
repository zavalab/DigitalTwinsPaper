# %% [markdown]
# # Distillation column digital twin: models and case studies in Pyomo
#
# This notebook was exported from the Case studies page of the distillation column digital twin. It contains the two
# models of the twin with the parameter values of the twin at the time of export, the estimator, the controller and
# the information flow of the twin, and the four questions of the Case studies page.
#
# **What the twin is.** An off-line digital twin of a pilot-scale ethanol-water tray column. In the twin, a detailed
# dynamic model plays the plant; sensors, a network, a moving horizon estimator (MHE) and a model predictive
# controller (MPC) run around it. It is not connected to a real column.
#
# **The five elements of a digital twin, and where they are in this notebook**
#
# | Element | In the twin | In this notebook |
# |---|---|---|
# | **Data** | {{nsens}} sensors with sampling period, delay and noise; a network; a historian | Section 2 (sensor list); Section 5.3 (sampling, noise, network and historian as in the twin); the anomaly data set written by the twin in Section 10 |
# | **Physics** | Plant: detailed tray-by-tray model with hydraulics and energy balances. Estimator and controller: a reduced model | Section 3: the plant model, equations (P1) to (P18). Section 4: the reduced model, equations (1) to (8) |
# | **Decisions** | MPC moves reflux ratio and reboiler duty every 120 s | Section 5.2: the MPC of the twin, equations (10) and (11). Sections 7 and 8: the closed loop, and optimal control in Pyomo as a reference, equation (12) |
# | **Visualization** | 3D column driven by the model, with five views | Plots of the trajectories only. The 3D rendering is not reproduced |
# | **Inference** | MHE estimates all tray compositions and three parameters; anomaly detection from data | Section 5.1: the MHE of the twin, equation (9). Section 9: its accuracy on the plant, and the same problem in Pyomo. Section 10: PCA monitoring, equation (13) |
#
# **Two kinds of code.** (i) The plant model, the estimator, the controller and the information flow are written in
# plain Python (the plant with the standard library, the estimator and the controller with NumPy), line by line as in the twin, because the twin solves them with its own integrator and its own solvers and
# the aim is to reproduce what the twin does. (ii) The reduced model is also written in Pyomo and solved with Ipopt, to
# state the estimation and control problems in a modelling language and to give a reference with a perfect model.
#
# **What to expect when comparing with the twin.** Sections 6 to 9 run the same closed loop as the Case studies page
# (plant = detailed model; estimator and controller = the twin's MHE and MPC on the reduced model; same sampling,
# delays, noise and random seed). Their numbers should agree with the page to four significant digits or better; they are not
# identical to the last digit because the elementary functions (exp, log, powers) of JavaScript and Python round differently in the
# last bit, and the closed loop carries these differences forward. The parts marked *Reference* use the reduced model as both plant and
# model, so their numbers are not those of the page; each says what differs. Section 10 uses the data files written by
# the twin and reproduces the numbers of the page.
#
# **Run time.** About 7 min on a laptop: about 2 min for the baseline of Section 6, about 4 min for the experiments of Sections 7 to 9, and less than 1 min for the Pyomo parts.
#
# **Requirements.** Python 3 with pyomo, numpy and matplotlib, and the solver Ipopt on the path (for example from conda-forge). Sections 3, 5 to 9 (closed loop) need only numpy and matplotlib; Section 10 needs only numpy and the files downloaded from the page.

# %%
import copy, json, math, os, random, shutil, time
from math import exp, log, sqrt
import numpy as np
import matplotlib.pyplot as plt
import pyomo.environ as pyo

IPOPT = os.environ.get("IPOPT_EXECUTABLE") or shutil.which("ipopt")   # set IPOPT_EXECUTABLE if Ipopt is not on the path
def solve(m, tee=False):
    opt = pyo.SolverFactory("ipopt", executable=IPOPT)
    opt.options["max_iter"] = 3000; opt.options["tol"] = 1e-8; opt.options["print_level"] = 5 if tee else 0
    res = opt.solve(m, tee=tee)
    assert res.solver.termination_condition == pyo.TerminationCondition.optimal, res.solver.termination_condition
    return res
RESULTS = {}     # numbers collected for the summary at the end

# %% [markdown]
# ## 1. Parameters exported from the twin
#
# The next cell was written by the twin. It holds the values that the twin itself uses: column geometry, operating
# conditions, holdups, feed, thermodynamic constants, sensors, the settings of the information flow, of the MHE and of
# the MPC, and the seeds of the random numbers. Nothing below is typed by hand again, except the coefficients of the
# physical-property correlations in Section 3, which are checked against values computed by the twin.

# %%
P = json.loads(r'''__PARAMS_JSON__''')
N, f_tray = P["N"], P["feed_tray"]                 # number of trays; feed tray (1 = top)
Mh = np.array(P["holdup_mol"])                     # molar holdup of stage 0 (reflux drum), trays 1..N, stage N+1 (reboiler)
F, P_top, LAM = P["F_mol_s"], P["P_top_Pa"], P["lambda_J_mol"]
TH = dict(P["theta"])                              # eta, E, zF
print("stages:", N + 2, "| feed tray:", f_tray, "| feed:", round(1000 * F, 2), "mmol/s")
print("parameters:", TH, "|", P["theta_source"])
print("set-points:", P["sp"], "% ABV (distillate, bottoms)")

# %% [markdown]
# ## 2. Data: the sensors
#
# The twin has {{nsens}} sensors. Each has a sampling period, an internal delay and Gaussian noise. The estimator weights
# each measurement by the standard deviation $\sigma_m$ that it assumes for it. The table below is read from the twin.

# %%
print(f"{'tag':8s} {'measures':28s} {'period s':>9s} {'delay s':>8s} {'noise sd':>9s} {'sigma (MHE)':>12s}")
for s in P["sensors"]:
    print(f"{s['tag']:8s} {s['name']:28s} {s['period']:9.0f} {s['delay']:8.0f} {s['noise']:9.4f} {s['sigma']:12.4f}")

# %% [markdown]
# ## 3. Physics: the plant model
#
# This is the model that plays the real column in the twin: a dynamic tray-by-tray model with material, equilibrium,
# summation and energy equations (MESH). The blocks below follow the blocks of the *Model equations* page of the twin.
# Stages: $i=0$ is the condenser and reflux splitter, $i=1,\dots,N$ the trays from the top, $i=N+1$ the reboiler.
# Units: mol, J, W, Pa, K, m, s. Component 1 is ethanol, component 2 water; $x_i$, $y_i$ are mole fractions of ethanol.
#
# **1 · Stage balances.** States: the molar holdup $M_i$ and the ethanol holdup $M_ix_i$ of every stage. $L_i$, $V_i$ are
# the liquid and vapour flows leaving stage $i$ (mol/s), $F_i$ the feed (zero except on the feed tray), $h$, $H$ the
# liquid and vapour molar enthalpies.
#
# $$\frac{dM_i}{dt} = L_{i-1} + V_{i+1} + F_i - L_i - V_i \tag{P1}$$
# $$\frac{d(M_i x_i)}{dt} = L_{i-1}x_{i-1} + V_{i+1}y_{i+1} + F_i z_F - L_i x_i - V_i y_i \tag{P2}$$
#
# The energy balance is used in quasi-steady form to compute the vapour flow. The vapour holdup is neglected and the
# liquid is at its bubble point; the holdup term uses the slope of the saturated-liquid enthalpy with composition:
#
# $$V_i\,(H_i - h_i) = V_{i+1}(H_{i+1}-h_i) + L_{i-1}(h_{i-1}-h_i) + F_i(h_F-h_i) - Q_{loss,i} - M_i\,\frac{\partial h^{sat}}{\partial x}\,\frac{dx_i}{dt} \tag{P3}$$
#
# **2 · Phase equilibrium.** Modified Raoult's law. The bubble temperature $T_i$ at the stage pressure $P_i$ is found by
# Newton iteration; $y^*_i$ is the vapour in equilibrium with the liquid.
#
# $$\sum_k x_k\,\gamma_k(x,T_i)\,P_k^{sat}(T_i) = P_i,\qquad y_i^{*} = \frac{x_i\gamma_1P_1^{sat}(T_i)}{P_i} \tag{P4}$$
# $$\log_{10}\frac{P^{sat}_k}{133.322\ \text{Pa}} = A_k - \frac{B_k}{T - 273.15 + C_k} \tag{P5}$$
# $$\ln\gamma_1 = x_2^2\left[\tau_{21}\left(\frac{G_{21}}{x_1+x_2G_{21}}\right)^2+\frac{\tau_{12}G_{12}}{(x_2+x_1G_{12})^2}\right],\quad
# \ln\gamma_2 = x_1^2\left[\tau_{12}\left(\frac{G_{12}}{x_2+x_1G_{12}}\right)^2+\frac{\tau_{21}G_{21}}{(x_1+x_2G_{21})^2}\right],\quad
# \tau_{ij} = a_{ij} + \frac{b_{ij}}{T},\quad G_{ij} = e^{-\alpha\tau_{ij}} \tag{P6}$$
#
# **3 · Tray efficiency.** Murphree vapour efficiency, tray by tray; the reboiler is an equilibrium stage.
#
# $$y_i = y_{i+1} + E_i\,(y_i^{*} - y_{i+1}) \tag{P7}$$
#
# $E_i$ comes from the O'Connell correlation with the relative volatility $\alpha_{12}=\gamma_1P_1^{sat}/(\gamma_2P_2^{sat})$ and the
# liquid viscosity $\mu_L$ in cP, limited to 0.2 to 0.95, then corrected for entrainment (fraction $\psi$) and weeping
# (fraction $W$, block 6). Above 100 % of flooding the efficiency is reduced further.
#
# $$E_0 = 0.492\,(\alpha_{12}\,\mu_L)^{-0.245},\qquad E_a = \frac{E_0}{1 + E_0\,\psi/(1-\psi)},\qquad E_i = E_a\,(1 - 0.85\,W) \tag{P8}$$
#
# **4 · Enthalpies.** Reference: the pure liquids at $T_{ref}$ = 298.15 K. $h^E$ is the excess enthalpy from the NRTL
# model, $\Delta H_{vap,k}$ follows the Watson relation.
#
# $$h = \Big(\sum_k x_k C_{p,k}^{L}\Big)(T - T_{ref}) + h^{E},\quad h^{E} = -RT^2\,\frac{\partial (g^E/RT)}{\partial T},\quad
# H = \sum_k y_k\left[C_{p,k}^{L}(T-T_{ref}) + \Delta H_{vap,k}(T_{b,k})\Big(\frac{T_{c,k}-T}{T_{c,k}-T_{b,k}}\Big)^{0.38}\right] \tag{P9}$$
#
# **5 · Tray hydraulics.** The liquid flow leaving a tray follows from its holdup (Francis weir formula): $h_{cl}$ is the
# clear-liquid height, $h_w$ the weir height, $l_w$ the weir length, $A_a$ the active area, $\overline{MW}$ the molar mass.
#
# $$h_{cl} = \frac{M_i\,\overline{MW}}{\rho_L A_a},\qquad h_{ow} = \max(0,\,h_{cl} - h_w),\qquad L_i = 1.84\,l_w\,h_{ow}^{1.5}\,\frac{\rho_L}{\overline{MW}} \tag{P10}$$
#
# The pressure rises down the column by the pressure drop of each tray: dry-hole drop, liquid head and surface tension
# ($u_h$ is the vapour velocity through the holes, $C_o$ the orifice coefficient, $d_h$ the hole diameter).
#
# $$h_d = \frac{u_h^2}{2g}\,\frac{\rho_V}{\rho_L}\,\frac{1}{C_o^2},\qquad h_\sigma = \frac{4\sigma}{\rho_L g\,d_h},\qquad P_{i+1} = P_i + \rho_L g\,(h_d + h_{cl} + h_\sigma) \tag{P11}$$
#
# **6 · Operating limits.** Fraction of flooding (Fair's correlation in the form of Lygeros and Magoulas; $S$ is the tray
# spacing, $u_N$ the vapour velocity on the net area, $f_h$ a factor for the hole area), and weeping (weep-point
# correlation, $K_2$ depends on $h_w+h_{ow}$):
#
# $$F_{LV} = \frac{L\,\overline{MW}_L}{V\,\overline{MW}_V}\sqrt{\frac{\rho_V}{\rho_L}},\quad C_{sb} = 0.0105 + 0.1496\,S^{0.755}e^{-1.463F_{LV}^{0.842}},\quad
# u_f = C_{sb}\,f_h\Big(\frac{\sigma}{0.020}\Big)^{0.2}\sqrt{\frac{\rho_L-\rho_V}{\rho_V}},\quad \phi = \frac{u_N}{u_f} \tag{P12}$$
# $$u_{h,min} = \frac{K_2 - 0.90\,(25.4 - d_h[\text{mm}])}{\sqrt{\rho_V}},\quad W = \max\Big(0,\ \frac{u_{h,min}-u_h}{u_{h,min}}\Big),\quad
# \psi = \min\!\Big(0.6,\ 0.4\,\phi^5\Big(\frac{0.05}{\max(F_{LV},0.005)}\Big)^{0.4}\Big) \tag{P13}$$
#
# The twin also computes the froth height and the downcomer backup for its displays; they do not act on the balances
# and are left out here.
#
# **7 · Reboiler, condenser, feed, heat loss.** The reboiler is an equilibrium stage heated with the duty $Q_R$; its
# level $\ell$ (fraction of the volume) is held by a PI controller that moves the bottoms flow $B$:
#
# $$V_{N+1}(H_{N+1} - h_{N+1}) = L_N(h_N - h_{N+1}) + Q_R - Q_{loss,N+1} - M_{N+1}\frac{dh_{N+1}}{dt},\qquad
# B = K_c\Big(e + \frac{1}{\tau_I}\int e\,dt\Big) + B_0,\quad e = \ell - \ell_{sp} \tag{P14}$$
#
# Total condenser with a limited duty (effectiveness-NTU with the cooling water), and a reflux splitter that drains the
# condensate holdup $M_0$ with a time constant $\tau$ = 15 s. If the available duty is below the duty needed to condense
# all the vapour, the rest is vented.
#
# $$\varepsilon = 1 - e^{-UA/(\dot m c_p)_{cw}},\quad Q_{avail} = \varepsilon\,(\dot m c_p)_{cw}\,(T_{bub}(y_1) - T_{cw}),\quad
# L_0 = \frac{R}{R+1}\,\frac{M_0}{\tau},\quad D = \frac{1}{R+1}\,\frac{M_0}{\tau} \tag{P15}$$
#
# The feed enters as a liquid at the feed temperature (or at its bubble point if that is lower), with enthalpy $h_F$
# from (P9) (P16). Heat is lost through the wall of every tray and from the reboiler:
#
# $$Q_{loss,i} = h_{wall}\,\pi d\,S\,(T_i - T_{amb}),\qquad Q_{loss,N+1} = (UA)_{reb}\,(T_{N+1} - T_{amb}) \tag{P17}$$
#
# **Integration.** Explicit Euler with a step of 0.1 s on the states $M_i$ and $M_ix_i$; everything else is algebraic and is
# recomputed at every step (P18).
#
# **Physical properties.** Liquid density from ideal mixing of the molar volumes of the pure liquids; vapour density from
# the ideal-gas law; liquid viscosity from the Grunberg-Nissan mixing rule; surface tension from a mixing rule on the
# pure-component values. The first cell below holds these functions and (P4) to (P6) and (P9); the second cell checks
# them against values that the twin computed with its own functions when it wrote this notebook.

# %%
# property functions of the plant model: (P4) to (P6), (P9) and the physical properties
clamp = lambda v, a, b: max(a, min(b, v))
COMP = P["comp"]; NR = P["nrtl"]; RGAS = P["R_gas"]; T_REF = P["T_ref"]; GRAV = 9.80665
MW1, MW2 = COMP[0]["MW"], COMP[1]["MW"]; CPL1, CPL2 = COMP[0]["CpL"], COMP[1]["CpL"]
ANT = [(c["antoine"]["A"], c["antoine"]["B"], c["antoine"]["C"]) for c in COMP]
LN10 = math.log(10.0)
def Psat(i, T):                                           # (P5) Antoine, Pa
    A, B, C = ANT[i]; return 10.0 ** (A - B / (T - 273.15 + C)) * 133.322368
def dlnPsat(i, T):
    A, B, C = ANT[i]; tc = T - 273.15 + C; return LN10 * B / (tc * tc)
def gamma12(x1, T):                                        # (P6) NRTL
    x2 = 1 - x1; t12 = NR["a12"] + NR["b12"] / T; t21 = NR["a21"] + NR["b21"] / T
    G12 = exp(-NR["alpha"] * t12); G21 = exp(-NR["alpha"] * t21)
    d1 = x1 + x2 * G21; d2 = x2 + x1 * G12
    return (exp(x2 * x2 * (t21 * (G21 / d1) ** 2 + t12 * G12 / (d2 * d2))), exp(x1 * x1 * (t12 * (G12 / d2) ** 2 + t21 * G21 / (d1 * d1))))
def bubble_T(x1, Pr, T=360.0):                            # (P4) bubble point by Newton iteration; returns T and y*
    for _ in range(50):
        g1, g2 = gamma12(x1, T); p1 = x1 * g1 * Psat(0, T); p2 = (1 - x1) * g2 * Psat(1, T)
        step = (p1 + p2 - Pr) / (p1 * dlnPsat(0, T) + p2 * dlnPsat(1, T))
        T -= max(-20.0, min(20.0, step))
        if abs(step) < 1e-7: break
    g1, g2 = gamma12(x1, T); p1 = x1 * g1 * Psat(0, T); p2 = (1 - x1) * g2 * Psat(1, T)
    return T, p1 / (p1 + p2)
def gE_RT(x1, T):
    g1, g2 = gamma12(x1, T); return x1 * log(g1) + (1 - x1) * log(g2)
def h_excess(x1, T):                                      # (P9) excess enthalpy from the Gibbs-Helmholtz relation
    if x1 <= 0 or x1 >= 1: return 0.0
    return -RGAS * T * T * ((gE_RT(x1, T + 0.01) - gE_RT(x1, T - 0.01)) / (2 * 0.01))
def h_liq(x1, T): return (x1 * CPL1 + (1 - x1) * CPL2) * (T - T_REF) + h_excess(x1, T)                  # (P9)
def dh_vap(i, T):
    c = COMP[i]; return c["dHvapTb"] * max(0.0, (c["Tc"] - T) / (c["Tc"] - c["Tb"])) ** 0.38
def h_vap(y1, T): return y1 * (CPL1 * (T - T_REF) + dh_vap(0, T)) + (1 - y1) * (CPL2 * (T - T_REF) + dh_vap(1, T))   # (P9)
def molw(x1): return x1 * MW1 + (1 - x1) * MW2
# Physical properties. The coefficients of these correlations are part of the model and are written out here;
# the next cell checks them against values computed by the twin.
def rho_L(x1, T):                                         # liquid density, kg/m3 (ideal mixing of molar volumes)
    r1 = 806.4 - 0.85 * (T - 273.15); r2 = 1000 - 0.0178 * abs(T - 277.15) ** 1.7
    return molw(x1) / (x1 * MW1 / r1 + (1 - x1) * MW2 / r2)
def rho_V(y1, T, Pr): return Pr * molw(y1) / (RGAS * T)     # ideal gas
def mu_L(x1, T):                                          # liquid viscosity, Pa s (Grunberg-Nissan)
    return exp(x1 * log(1e-3 * exp(-5.641 + 1702.0 / T)) + (1 - x1) * log(1e-3 * exp(-6.023 + 1761.0 / T)) + x1 * (1 - x1) * 1.9)
def sigma_L(x1, T):                                       # surface tension, N/m
    sw = (75.83 - 0.1477 * (T - 273.15)) * 1e-3; se = (24.05 - 0.0832 * (T - 273.15)) * 1e-3
    return se + (sw - se) * (1 - x1) ** 6
def rel_vol(x1, T):
    g1, g2 = gamma12(x1, T); return (g1 * Psat(0, T)) / (g2 * Psat(1, T))
RHO20 = [r[1] for r in P["rho20_table"]]
def abv_of(x1):                                           # % alcohol by volume at 20 C, with the density table of the twin
    m1 = x1 * MW1; w = m1 / (m1 + (1 - x1) * MW2)
    t = min(1.0, max(0.0, w)) / 0.05; k = min(len(RHO20) - 2, int(math.floor(t))); f = t - k
    return 100 * w * (RHO20[k] + f * (RHO20[k + 1] - RHO20[k])) / 789.30

# %%
# check of the property functions against values computed by the twin at export
worst = 0.0
for c in P["checks"]:
    mine = dict(bubbleT=bubble_T(c["x"], c["P"])[0], ystar=bubble_T(c["x"], c["P"])[1], hLiq=h_liq(c["x"], c["T"]), hVap=h_vap(c["x"], c["T"]), rhoL=rho_L(c["x"], c["T"]),
                rhoV=rho_V(c["x"], c["T"], c["P"]), muL=mu_L(c["x"], c["T"]), sigmaL=sigma_L(c["x"], c["T"]), relVol=rel_vol(c["x"], c["T"]), abv=abv_of(c["x"]))
    worst = max(worst, max(abs(mine[k] - c[k]) / abs(c[k]) for k in mine))
print("largest relative difference to the twin's property values: %.1e" % worst)
assert worst < 1e-9

# %% [markdown]
# The column: (P1) to (P3), (P7), (P8) and (P10) to (P18). The geometry, the operating conditions and the controller
# settings are read from the parameter cell.

# %%
class Plant:
    """Detailed plant model: (P1) to (P3), (P7), (P8) and (P10) to (P18). Stage 0 = condenser and reflux splitter, 1..N = trays, N+1 = reboiler."""
    def __init__(self, cfg):
        self.cfg = copy.deepcopy(cfg); self.twin = None
        assert all(self.cfg["control"][k]["mode"] == "manual" for k in ("tray", "top"))    # the optional PI temperature loops are not coded here
        self.reset()
    def reset(self):
        G, op = self.cfg["geometry"], self.cfg["operation"]
        A = math.pi * G["diameter"] ** 2 / 4; Ad = G["downcomerAreaFrac"] * A
        lo, hi = 0.0, math.pi / 2                           # weir length: chord of the downcomer segment
        for _ in range(60):
            m = 0.5 * (lo + hi)
            if (m - math.sin(m) * math.cos(m)) / math.pi < G["downcomerAreaFrac"]: lo = m
            else: hi = m
        self.An = A - Ad; self.Aa = A - 2 * Ad; self.Ah = G["holeAreaFrac"] * (A - 2 * Ad); self.lw = G["diameter"] * math.sin(0.5 * (lo + hi))
        self.wallA = math.pi * G["diameter"] * G["traySpacing"]
        N = self.N = G["nTrays"]; n = N + 2; z = op["feedX"]
        self.t = 0.0; self.nStep = 0
        Tb = bubble_T(z, op["topPressure"])[0]
        self.x = [z] * n; self.T = [Tb] * n; self.P = [op["topPressure"]] * n; self.M = [0.0] * n
        self.y = [0.0] * n; self.ystar = [0.0] * n; self.h = [0.0] * n; self.H = [0.0] * n; self.dhdx = [0.0] * n; self.dxdt = [0.0] * n; self.dhdt = [0.0] * n
        self.L = [0.0] * n; self.V = [0.0] * n; self.E = [0.6] * n; self.Qloss = [0.0] * n
        self.rhoL = [0.0] * n; self.MWL = [0.0] * n; self.hcl = [0.0] * n; self.how = [0.0] * n; self.QL = [0.0] * n
        self.levelInt = 0.0
        for i in range(1, N + 1): self.M[i] = self.Aa * (G["weirHeight"] + 0.0006) * rho_L(z, self.T[i]) / molw(z)   # trays filled just over the weir
        self.M[0] = 1.0
        self.M[N + 1] = G["reboilerVolume"] * op["reboilerLevelSP"] * rho_L(z, self.T[N + 1]) / molw(z)
        self.B = 0.0; self.D = 0.0; self.vent = 0.0; self.subcool = op["refluxSubcool"]; self.Qc = 0.0; self.Qr = op["reboilerDuty"]
        for _ in range(5): self.update_algebraic(0.0)
        if self.twin is not None: self.twin.reset()
    def feed_state(self):                                   # (P16) feed flow (mol/s), enthalpy and composition
        op = self.cfg["operation"]
        Tbub = bubble_T(op["feedX"], self.P[op["feedTray"]] or op["topPressure"])[0]
        rho = rho_L(op["feedX"], min(op["feedT"], 293.15 + 5))
        F = op["feedFlowLph"] / 1000 / 3600 * rho / molw(op["feedX"])
        return F, h_liq(op["feedX"], min(op["feedT"], Tbub)), op["feedX"]
    def update_algebraic(self, dt):
        N, G, op, HL = self.N, self.cfg["geometry"], self.cfg["operation"], self.cfg["heatLoss"]; n = N + 2; reb = N + 1
        x, T, Pr, M, h, H, L, V, y = self.x, self.T, self.P, self.M, self.h, self.H, self.L, self.V, self.y
        for i in range(n):                                  # (P4), (P9) phase equilibrium and liquid enthalpy on every stage
            T[i], self.ystar[i] = bubble_T(x[i], Pr[i], T[i]); h[i] = h_liq(x[i], T[i])
        h[0] = h_liq(x[0], T[0] - self.subcool)             # the reflux leaves the splitter subcooled
        if self.nStep % 20 == 0:                            # slope of the saturated-liquid enthalpy, refreshed every 20 steps
            for i in range(n):
                xa = max(0.0, x[i] - 1e-4); xb = min(1.0, x[i] + 1e-4)
                ta = bubble_T(xa, Pr[i], T[i])[0]; tb = bubble_T(xb, Pr[i], T[i])[0]
                self.dhdx[i] = (h_liq(xb, tb) - h_liq(xa, ta)) / (xb - xa)
        self.nStep += 1
        for i in range(n): self.dhdt[i] = self.dhdx[i] * self.dxdt[i]
        for i in range(1, N + 1):                           # (P10) liquid over the weir, Francis formula
            rho = rho_L(x[i], T[i]); MW = molw(x[i]); hcl = M[i] * MW / rho / self.Aa; how = max(0.0, hcl - G["weirHeight"])
            Q = 1.84 * self.lw * how ** 1.5; L[i] = Q * rho / MW
            self.rhoL[i] = rho; self.MWL[i] = MW; self.hcl[i] = hcl; self.how[i] = how; self.QL[i] = Q
        hw = HL["hInsulated"] if op["insulated"] else HL["hBare"]; wallA = HL.get("wallAreaPerTray", self.wallA)   # (P17) heat losses
        for i in range(1, N + 1): self.Qloss[i] = hw * wallA * (T[i] - op["ambientT"])
        self.Qloss[reb] = HL.get("rebUA", (1.5 if op["insulated"] else 10) * 0.12) * (T[reb] - op["ambientT"])
        lc = self.cfg["control"]["level"]                   # (P14) reboiler level and its PI loop
        self.level = M[reb] * molw(x[reb]) / rho_L(x[reb], T[reb]) / G["reboilerVolume"]
        e = self.level - op["reboilerLevelSP"]
        if dt > 0: self.levelInt = clamp(self.levelInt + e * dt, -2000, 2000)
        self.B = clamp(lc["Kc"] * (e + self.levelInt / lc["tauI"]) + lc.get("bias", 0.05), 0, lc.get("Bmax", 0.5))
        if self.level < 0.05: self.B = 0.0
        y[reb] = self.ystar[reb]                            # (P7) Murphree efficiency, bottom-up
        for i in range(N, 0, -1): y[i] = y[i + 1] + self.E[i] * (self.ystar[i] - y[i + 1])
        for i in range(1, reb + 1): H[i] = h_vap(y[i], T[i])
        self.F, self.hF, self.zF = self.feed_state()
        self.Qr = op["reboilerDuty"]
        V[reb] = max(0.0, (L[N] * (h[N] - h[reb]) + self.Qr - self.Qloss[reb] - M[reb] * self.dhdt[reb]) / (H[reb] - h[reb]))     # (P14), (P3) energy balances give the vapour flows, bottom-up
        for i in range(N, 0, -1):
            Fi = self.F if i == op["feedTray"] else 0.0
            num = V[i + 1] * (H[i + 1] - h[i]) + L[i - 1] * (h[i - 1] - h[i]) + Fi * (self.hF - h[i]) - self.Qloss[i] - M[i] * self.dhdt[i]
            V[i] = max(0.0, num / (H[i] - h[i]))
        self.condenser(); self.hydraulics()
    def condenser(self):                                    # (P15) total condenser with a limited duty, and the reflux splitter
        op = self.cfg["operation"]; V1, y1 = self.V[1], self.y[1]
        Tb = bubble_T(y1, op["topPressure"], self.T[1])[0]; Hv = self.H[1]
        Ccw = op["coolingWaterLpm"] / 60 * 4180
        eps = 1 - exp(-op["condenserUA"] / Ccw) if Ccw > 0 else 0.0
        Qavail = eps * Ccw * max(0.0, Tb - op["coolingWaterT"])
        Qsat = V1 * (Hv - h_liq(y1, Tb)); Trefl = Tb - op["refluxSubcool"]; Qfull = V1 * (Hv - h_liq(y1, Trefl))
        Vc, vent = V1, 0.0
        if Qavail >= Qfull: Qc = Qfull
        elif Qavail >= Qsat:
            Trefl = Tb - (Qavail - Qsat) / max(1e-9, V1 * (y1 * CPL1 + (1 - y1) * CPL2)); Qc = Qavail
        else:
            Vc = V1 * Qavail / Qsat if Qsat > 0 else 0.0; vent = V1 - Vc; Trefl = Tb; Qc = Qavail
        self.Qc, self.vent, self.Vc = Qc, vent, Vc
        out = self.M[0] / 15.0; R = op["refluxRatio"]       # the condensate drains with a time constant of 15 s
        self.L[0] = out * R / (R + 1); self.D = out / (R + 1)
        self.subcool = max(0.0, Tb - Trefl)
    def hydraulics(self):                                   # (P11) pressure drop, (P12), (P13) operating limits, (P8) tray efficiency
        N, G, op = self.N, self.cfg["geometry"], self.cfg["operation"]; Pr, x, T = self.P, self.x, self.T
        Pr[0] = op["topPressure"]; Pr[1] = op["topPressure"]
        for i in range(1, N + 1):
            Vup, yv, Tv = self.V[i + 1], self.y[i + 1], T[i + 1]
            rhoV = rho_V(yv, Tv, Pr[i + 1] or Pr[i]); MWV = molw(yv); Qv = Vup * MWV / rhoV
            uh = Qv / self.Ah; uN = Qv / self.An; rhoL = self.rhoL[i]; sigma = sigma_L(x[i], T[i])
            hd = (uh * uh / (2 * GRAV)) * (rhoV / rhoL) / (G["orificeCoeff"] ** 2)
            ht = hd + self.hcl[i] + 4 * sigma / (rhoL * GRAV * G["holeDiameter"]); dP = rhoL * GRAV * ht
            Lmass = self.L[i] * self.MWL[i]; Vmass = Vup * MWV
            FLV = (Lmass / Vmass) * sqrt(rhoV / rhoL) if Vmass > 1e-9 else 0.0
            Csb = 0.0105 + 0.1496 * G["traySpacing"] ** 0.755 * exp(-1.463 * max(FLV, 1e-4) ** 0.842)
            uFlood = G.get("floodFactor", 1) * Csb * clamp(5 * G["holeAreaFrac"] + 0.5, 0.6, 1.0) * 1.0 * (sigma / 0.020) ** 0.2 * sqrt((rhoL - rhoV) / rhoV)
            flood = uN / uFlood
            hmm = (G["weirHeight"] + self.how[i]) * 1000
            uhMin = ((31.3 - 3.5 * exp(-hmm / 30)) - 0.90 * (25.4 - G["holeDiameter"] * 1000)) / sqrt(rhoV)
            weep = clamp((uhMin - uh) / uhMin, 0, 1) if uh < uhMin else 0.0
            psi = clamp(0.4 * flood ** 5 * (0.05 / max(FLV, 0.005)) ** 0.4, 0, 0.6)
            E0 = op["murphreeFixed"] if op["efficiencyMode"] == "fixed" else clamp(0.492 * (rel_vol(x[i], T[i]) * (mu_L(x[i], T[i]) * 1000)) ** -0.245, 0.2, 0.95)
            E = E0 / (1 + E0 * psi / (1 - psi)); E *= (1 - 0.85 * weep)
            if flood > 1: E *= clamp(1 - (flood - 1) * 3, 0.05, 1)
            if Vup < 1e-6: E = 0.0
            self.E[i] = clamp(E, 0, 1)
            Pr[i + 1] = Pr[i] + dP
    def step(self, dt):                                     # (P1), (P2) total and component balances; (P18) explicit Euler
        N, op = self.N, self.cfg["operation"]; reb = N + 1; x, M, L, V, y = self.x, self.M, self.L, self.V, self.y
        self.update_algebraic(dt)
        dM = [0.0] * (N + 2); dMx = [0.0] * (N + 2)
        dM[0] = self.Vc - L[0] - self.D; dMx[0] = self.Vc * y[1] - (L[0] + self.D) * x[0]
        for i in range(1, N + 1):
            Fi = self.F if i == op["feedTray"] else 0.0
            dM[i] = L[i - 1] + V[i + 1] + Fi - L[i] - V[i]
            dMx[i] = L[i - 1] * x[i - 1] + V[i + 1] * y[i + 1] + Fi * self.zF - L[i] * x[i] - V[i] * y[i]
        dM[reb] = L[N] - V[reb] - self.B; dMx[reb] = L[N] * x[N] - V[reb] * y[reb] - self.B * x[reb]
        for i in range(reb + 1):
            Mx = M[i] * x[i] + dMx[i] * dt; M[i] = max(1e-4, M[i] + dM[i] * dt)
            xn = clamp(Mx / M[i], 0.0, 1.0); self.dxdt[i] = (xn - x[i]) / dt; x[i] = xn
        self.t += dt
    def advance(self, seconds, dt_max=0.1):
        rem = seconds
        while rem > 1e-9:
            dt = min(dt_max, rem); self.step(dt); rem -= dt
            if self.twin is not None: self.twin.on_step()

# %% [markdown]
# ## 4. Physics: the reduced model
#
# This is the model inside the estimator and the controller of the twin. It is much smaller than the plant model and it
# is not the same model: that difference is part of what the twin has to cope with.
#
# States: the liquid mole fraction of ethanol $x_i$ on stage $i$, with $i=0$ the reflux drum, $i=1,\dots,N$ the trays
# from the top, and $i=N+1$ the reboiler. Inputs: reflux ratio $R$ (dimensionless) and reboiler duty $Q$ (W).
# Parameters: boil-up efficiency $\eta$ (dimensionless), Murphree tray efficiency $E$ (dimensionless) and feed
# mole fraction $z_F$. These are the equations on the *Internal model* card of the MHE and MPC pages of the twin
# (tray balance, Murphree, flows, measurements); that card does not number them, so the numbers here are local.
#
# **Flows, constant molar overflow** (mol/s). $\lambda$ = 40 kJ/mol is the latent heat used by the twin, $F$ the feed flow.
#
# $$V = \frac{\eta\,Q}{\lambda},\qquad D = \frac{V}{R+1},\qquad L = V - D,\qquad L_s = L + F,\qquad B = F - D \tag{1}$$
#
# **Component balances.** $M_i$ is the molar holdup (mol), constant; $y_i$ the vapour mole fraction leaving stage $i$;
# $f$ the feed tray. Above the feed the liquid flow is $L$, from the feed tray down it is $L_s$.
#
# $$M_0\,\dot x_0 = V\,(y_1 - x_0)$$
# $$M_i\,\dot x_i = L^{in}_i x_{i-1} + V y_{i+1} - L^{out}_i x_i - V y_i + \delta_{if}\,F z_F,\qquad i=1,\dots,N \tag{2}$$
# $$M_{N+1}\,\dot x_{N+1} = L_s x_N - V y_{N+1} - B\,x_{N+1}$$
#
# **Murphree efficiency.** One value $E$ for all trays. The reboiler is an equilibrium stage.
#
# $$y_i = y_{i+1} + E\,[\,y^*(x_i) - y_{i+1}\,],\quad i=1,\dots,N;\qquad y_{N+1} = y^*(x_{N+1}) \tag{3}$$
#
# **Vapour-liquid equilibrium** at the top pressure $P$ (Pa), modified Raoult's law with NRTL activity coefficients
# (1 = ethanol, 2 = water), as (P4) and (P6) but at one pressure for all stages. $T_i$ is the bubble temperature (K).
#
# $$x_i\gamma_1 P^{sat}_1(T_i) + (1-x_i)\gamma_2 P^{sat}_2(T_i) = P,\qquad y^*(x_i) = \frac{x_i\gamma_1 P^{sat}_1(T_i)}{P} \tag{4}$$
#
# **Vapour pressure**, Antoine equation with $T$ in K and the result in Pa:
#
# $$\log_{10}\frac{P^{sat}_j}{133.322\ \text{Pa}} = A_j - \frac{B_j}{T - 273.15 + C_j} \tag{5}$$
#
# The NRTL parameters are the Aspen Plus VLE-IG values and the Antoine constants are in mmHg and degrees Celsius, as in the twin.
#
# **Outputs.** Product strength in % alcohol by volume at 20 °C, from the mass fraction $w$ and the density of the
# mixture $\rho_{20}(w)$ (kg/m³); 789.3 kg/m³ is the density of ethanol. The twin interpolates a density table; in the
# Pyomo model a polynomial is fitted to the same table so that the function is smooth for the optimizer.
#
# $$w = \frac{x\,M_1}{x\,M_1+(1-x)\,M_2},\qquad \text{ABV}(x) = 100\,\frac{w\,\rho_{20}(w)}{789.3} \tag{6}$$
#
# **Temperature sensors** read the bubble temperature plus an offset $\Delta T_i$ for the pressure drop down the column:
#
# $$T^{meas}_i = T_i + \Delta T_i - 273.15\quad [^\circ\text{C}] \tag{7}$$
#
# **Time discretization.** Two versions are used in this notebook. The twin integrates (2) with explicit Euler, with a
# step of 2 s in the estimator and 4 s in the controller, and reads $y^*$ and $T$ from tables of 801 points computed from
# (4) and (5); this version is in Section 4.2 and is the one used in the closed loop. The Pyomo model of Section 4.1 uses
# implicit Euler with a step $h$ = 60 s and the equations (4) and (5) themselves:
#
# $$M_i\,\frac{x_{i,k}-x_{i,k-1}}{h} = \text{right-hand side of (2) at } k \tag{8}$$
#
# What the reduced model leaves out, compared with the plant model of Section 3: tray hydraulics (weeping, flooding),
# varying holdups, energy balances and heat losses, tray-by-tray efficiencies, the condenser and the steam-valve lag.
#
# ### 4.1 The reduced model in Pyomo

# %%
# thermodynamic functions, written once and used both with numbers (numpy) and inside Pyomo expressions
A1, B1, C1 = (P["antoine"][0][k] for k in "ABC"); A2, B2, C2 = (P["antoine"][1][k] for k in "ABC")
NR = P["nrtl"]; MW1, MW2 = P["MW_kg_mol"]; RHO_ETH = P["rho_ethanol"]
def psat(j, T, pw=lambda a, b: a ** b):                  # (5)
    A, B, C = (A1, B1, C1) if j == 1 else (A2, B2, C2)
    return 133.322368 * 10 ** (A - B / (T - 273.15 + C))
def gammas(x, T, exp=np.exp):                            # NRTL
    x2 = 1 - x; t12 = NR["a12"] + NR["b12"] / T; t21 = NR["a21"] + NR["b21"] / T
    G12 = exp(-NR["alpha"] * t12); G21 = exp(-NR["alpha"] * t21)
    d1 = x + x2 * G21; d2 = x2 + x * G12
    g1 = exp(x2 ** 2 * (t21 * (G21 / d1) ** 2 + t12 * G12 / d2 ** 2))
    g2 = exp(x ** 2 * (t12 * (G12 / d2) ** 2 + t21 * G21 / d1 ** 2))
    return g1, g2
def bubble(x, T=360.0):                                  # numeric solution of (4), used for initial guesses and plots
    for _ in range(60):
        g1, g2 = gammas(x, T); fT = x * g1 * psat(1, T) + (1 - x) * g2 * psat(2, T) - P_top
        dT = 1e-3; g1b, g2b = gammas(x, T + dT); fb = x * g1b * psat(1, T + dT) + (1 - x) * g2b * psat(2, T + dT) - P_top
        step = fT / ((fb - fT) / dT); T -= max(-20.0, min(20.0, step))
        if abs(step) < 1e-9: break
    g1, g2 = gammas(x, T)
    return T, x * g1 * psat(1, T) / P_top
# density polynomial for (6), fitted to the table of the twin
tab = np.array(P["rho20_table"]); RHO_C = np.polyfit(tab[:, 0], tab[:, 1], 6)
print("largest error of the density polynomial on the table: %.2f kg/m3" % np.max(np.abs(np.polyval(RHO_C, tab[:, 0]) - tab[:, 1])))
def abv(x):                                              # (6); works with numbers and with Pyomo expressions
    w = x * MW1 / (x * MW1 + (1 - x) * MW2)
    rho = 0
    for c in RHO_C: rho = rho * w + c
    return 100 * w * rho / RHO_ETH
def abv_table(x):                                        # the twin's own interpolation, for comparison
    w = x * MW1 / (x * MW1 + (1 - x) * MW2)
    return 100 * w * np.interp(w, tab[:, 0], tab[:, 1]) / RHO_ETH
xs = np.linspace(0, 0.9, 181)
print("largest difference between the polynomial and the table in ABV(x), 0 <= x <= 0.9: %.3f %% ABV" % np.max(np.abs(abv(xs) - abv_table(xs))))

# %%
H_STEP = 60.0                                            # s, time step h of (8)
TS = P["Ts"]                                             # s, control interval of the twin
HOLD = int(round(TS / H_STEP))                           # time steps per control move

def column_model(K, x0=None, R=None, Q=None, theta=TH, zF=None, free_inputs=False, free_x0=False):
    """Reduced column model on K time steps of H_STEP seconds: equations (1) to (8).
    x0: initial compositions (fixed unless free_x0). R, Q: one value per control move (Q in kW) or scalars.
    zF: feed mole fraction per time step (array) or None for theta['zF']."""
    m = pyo.ConcreteModel()
    nm = max(1, math.ceil(K / HOLD))
    m.I = pyo.RangeSet(0, N + 1); m.J = pyo.RangeSet(1, N + 1); m.K = pyo.RangeSet(0, K); m.K1 = pyo.RangeSet(1, K); m.MV = pyo.RangeSet(0, nm - 1)
    xg = np.array(x0) if x0 is not None else np.linspace(0.65, 0.001, N + 2)
    Tg = [bubble(float(v)) for v in xg]
    m.x = pyo.Var(m.I, m.K, bounds=(1e-9, 1.0), initialize=lambda m, i, k: float(xg[i]))
    m.T = pyo.Var(m.J, m.K, bounds=(330.0, 380.0), initialize=lambda m, i, k: Tg[i][0])
    m.y = pyo.Var(m.J, m.K, bounds=(0.0, 1.0), initialize=lambda m, i, k: Tg[i][1])
    arr = lambda v: np.full(nm, float(v)) if np.ndim(v) == 0 else np.array(v, dtype=float)
    m.R = pyo.Var(m.MV, bounds=(P["mpc"]["umin"][0], P["mpc"]["umax"][0]), initialize=lambda m, j: arr(R)[j])
    m.Q = pyo.Var(m.MV, bounds=(P["mpc"]["umin"][1], P["mpc"]["umax"][1]), initialize=lambda m, j: arr(Q)[j])     # kW
    if not free_inputs:
        m.R.setlb(None); m.R.setub(None); m.Q.setlb(None); m.Q.setub(None); m.R.fix(); m.Q.fix()
    pb = P["mhe"]["pbox"]
    m.eta = pyo.Var(bounds=tuple(pb["eta"]), initialize=theta["eta"]); m.E = pyo.Var(bounds=tuple(pb["E"]), initialize=theta["E"]); m.zF = pyo.Var(bounds=tuple(pb["zF"]), initialize=theta["zF"])
    m.eta.fix(); m.E.fix(); m.zF.fix()
    zFk = (lambda k: m.zF) if zF is None else (lambda k: float(zF[k]))
    mv = lambda k: min(nm - 1, max(0, (k - 1) // HOLD))                      # control move that acts during time step k
    # (1) flows
    V = lambda k: m.eta * m.Q[mv(k)] * 1000.0 / LAM
    D = lambda k: V(k) / (m.R[mv(k)] + 1.0)
    L = lambda k: V(k) - D(k)
    # (4), (5) bubble point and equilibrium vapour
    def ystar(i, k):
        g1, g2 = gammas(m.x[i, k], m.T[i, k], exp=pyo.exp)
        return m.x[i, k] * g1 * psat(1, m.T[i, k]) / P_top
    def bub(m, i, k):
        g1, g2 = gammas(m.x[i, k], m.T[i, k], exp=pyo.exp)
        return (m.x[i, k] * g1 * psat(1, m.T[i, k]) + (1 - m.x[i, k]) * g2 * psat(2, m.T[i, k])) / P_top == 1.0
    m.bubble = pyo.Constraint(m.J, m.K, rule=bub)
    # (3) Murphree efficiency
    m.murphree = pyo.Constraint(m.J, m.K, rule=lambda m, i, k: m.y[i, k] == ystar(i, k) if i == N + 1 else m.y[i, k] == m.y[i + 1, k] + m.E * (ystar(i, k) - m.y[i + 1, k]))
    # (2), (8) balances, implicit Euler
    def bal(m, i, k):
        acc = Mh[i] * (m.x[i, k] - m.x[i, k - 1]) / H_STEP
        if i == 0: return acc == V(k) * (m.y[1, k] - m.x[0, k])
        if i == N + 1: return acc == (L(k) + F) * m.x[N, k] - V(k) * m.y[N + 1, k] - (F - D(k)) * m.x[N + 1, k]
        Lin = L(k) if i <= f_tray else L(k) + F; Lout = L(k) if i < f_tray else L(k) + F
        return acc == Lin * m.x[i - 1, k] + V(k) * m.y[i + 1, k] - Lout * m.x[i, k] - V(k) * m.y[i, k] + (F * zFk(k) if i == f_tray else 0.0)
    m.balance = pyo.Constraint(m.I, m.K1, rule=bal)
    if not free_x0:
        for i in m.I: m.x[i, 0].fix(float(xg[i]))
    m.abvD = pyo.Expression(m.K, rule=lambda m, k: abv(m.x[0, k]))          # (6)
    m.abvB = pyo.Expression(m.K, rule=lambda m, k: abv(m.x[N + 1, k]))
    m.nm = nm
    return m

def steady_state(R=None, Q=None, theta=TH, sp=None, guess=None):
    """Steady state of the model. With sp = (distillate, bottoms) in % ABV, R and Q are found so that both are met."""
    if sp is not None and guess is None: guess, _, _ = steady_state(R=5.0, Q=9.0, theta=theta)       # a first profile to start from
    m = column_model(1, x0=guess, R=5.0 if R is None else R, Q=9.0 if Q is None else Q, theta=theta, free_x0=True)
    m.ss = pyo.Constraint(m.I, rule=lambda m, i: m.x[i, 1] == m.x[i, 0])
    if sp is not None:
        m.R.unfix(); m.Q.unfix(); m.R.setlb(0.2); m.R.setub(P["mpc"]["umax"][0]); m.Q.setlb(1.0); m.Q.setub(P["mpc"]["umax"][1])
        m.spD = pyo.Constraint(expr=m.abvD[1] == sp[0]); m.spB = pyo.Constraint(expr=pyo.log10(m.abvB[1]) == math.log10(sp[1]))
    m.obj = pyo.Objective(expr=0.0)
    solve(m)
    return np.array([pyo.value(m.x[i, 1]) for i in m.I]), pyo.value(m.R[0]), pyo.value(m.Q[0])
xval = lambda m: np.array([[pyo.value(m.x[i, k]) for i in m.I] for k in m.K])     # [time step, stage]
moves = lambda m: (np.array([pyo.value(m.R[j]) for j in m.MV]), np.array([pyo.value(m.Q[j]) for j in m.MV]))

# %% [markdown]
# ### 4.2 The reduced model as the twin integrates it
#
# Equations (1) to (3), (6) and (7) with explicit Euler and the equilibrium tables. The constant holdups $M_i$ and the
# offsets $\Delta T_i$ are taken from the plant at start-up, as the twin does. The twin limits $D$ to 98 % of the feed and
# keeps $V$ and $B$ non-negative; these safeguards are included.

# %%
np.seterr(divide="ignore", over="ignore", invalid="ignore")   # some BLAS builds raise spurious floating-point warnings in matrix products; results are checked with isfinite
class ReducedModel:
    """Model inside the estimator and the controller: (1) to (3), (6) and (7), integrated with explicit Euler.
    All functions work on a batch of states: x has shape (batch, N+2); eta, E, zF and the inputs have shape (batch,)."""
    NG = 801
    def __init__(self, col):
        op = col.cfg["operation"]; N = self.N = col.N; self.f = op["feedTray"]; self.Ptop = op["topPressure"]
        ty, tT = [], []; Tg = 373.0                         # equilibrium tables y*(x) and T_bub(x) at the top pressure
        for k in range(self.NG):
            Tg, yk = bubble_T(k / (self.NG - 1), self.Ptop, Tg); ty.append(yk); tT.append(Tg)
        self.ty = np.array(ty); self.tT = np.array(tT)
        tray = sum(col.M[1:N + 1]) / N                      # constant holdups, taken from the plant at start-up
        self.M = np.array([max(0.5, col.M[0])] + [tray] * N + [col.M[N + 1]])
        self.dT = np.array([P["dTdP"] * (p - col.P[0]) for p in col.P])
        self.rho20 = np.array(RHO20)
    def interp(self, tab, x):
        s = np.minimum(np.maximum(x, 0.0), 1.0) * (self.NG - 1); i = np.minimum(self.NG - 2, np.floor(s)).astype(int); f = s - i
        return tab[i] + f * (tab[i + 1] - tab[i])
    def abv(self, x):
        m1 = x * MW1; w = m1 / (m1 + (1 - x) * MW2); t = np.minimum(1.0, np.maximum(0.0, w)) / 0.05
        k = np.minimum(len(RHO20) - 2, np.floor(t)).astype(int); f = t - k
        return 100 * w * (self.rho20[k] + f * (self.rho20[k + 1] - self.rho20[k])) / 789.30
    def flows(self, R, Q, F, eta):                          # (1); Q in W
        V = np.maximum(1e-4, (eta * Q) / P["lambda_J_mol"]); D = np.minimum(V / (R + 1), 0.98 * max(F, 1e-6))
        L = V - D; return V, D, L, L + F, np.maximum(0.0, F - D)
    def simulate(self, x0, R, Q, F, eta, E, zF, seconds, h=2.0):
        """Integrate (2) with (3) over `seconds` with the inputs held; returns a new array."""
        N, f, M = self.N, self.f, self.M; x = np.array(x0, dtype=float, ndmin=2).copy()
        col = lambda v: np.reshape(np.asarray(v, dtype=float), (-1, 1))       # one row per member of the batch
        V, D, L, Ls, B = (col(v) for v in self.flows(R, Q, F, eta)); E = col(E); FzF = (F * col(zF))[:, 0]
        k = np.arange(1, N + 1); Lin = np.where(k <= f, L, Ls); Lout = np.where(k < f, L, Ls)     # liquid entering and leaving each tray
        y = np.zeros_like(x); dx = np.zeros_like(x); t = 0.0
        while t < seconds - 1e-9:
            dt = min(h, seconds - t)
            ys = self.interp(self.ty, x)
            y[:, N + 1] = ys[:, N + 1]
            for i in range(N, 0, -1): y[:, i] = y[:, i + 1] + E[:, 0] * (ys[:, i] - y[:, i + 1])        # (3) tray efficiency, bottom-up
            dx[:, 0] = (V[:, 0] * (y[:, 1] - x[:, 0])) / M[0]                                              # (2) condenser and reflux drum
            s = Lin * x[:, 0:N] + V * y[:, 2:N + 2] - Lout * x[:, 1:N + 1] - V * y[:, 1:N + 1]            # (2) trays
            s[:, f - 1] = s[:, f - 1] + FzF
            dx[:, 1:N + 1] = s / M[1:N + 1]
            dx[:, N + 1] = (Ls[:, 0] * x[:, N] - V[:, 0] * y[:, N + 1] - B[:, 0] * x[:, N + 1]) / M[N + 1]   # (2) reboiler
            x = np.minimum(1.0, np.maximum(0.0, x + dt * dx)); t += dt
        return x
    def temp(self, x): return self.interp(self.tT, x) + self.dT - 273.15                                  # (7), all stages
    def measure(self, x, R, Q, F, eta, sensors):            # what each sensor would read for the state x
        V, D, L, Ls, B = self.flows(R, Q, F, eta); Tm = self.temp(x); out = []
        for s in sensors:
            k = s["kind"]
            out.append(Tm[:, s["stage"]] if k == "T" else self.abv(x[:, 0]) if k == "abvD" else self.abv(x[:, self.N + 1]) if k == "abvB" else (L if k == "flowL" else D) + 0 * x[:, 0])
        return np.stack(out, axis=1)                        # (batch, sensors)

# %% [markdown]
# ## 5. Inference and decisions: the estimator, the controller and the information flow of the twin
#
# ### 5.1 Inference: moving horizon estimation
#
# Every $T_s$ = 120 s the MHE estimates the composition on every stage at the start of a window of $H$ samples, $x_s$,
# and three parameters $\theta=(\eta,E,z_F)$, from the measurements $y_{m,j}$ that have arrived:
#
# $$\min_{x_s,\theta}\ \frac{\lVert x_s-\bar x_s\rVert^2}{\sigma_x^2}+\sum_{p}\frac{(\theta_p-\bar\theta_p)^2}{\sigma_p^2}+\sum_{j=0}^{H}\sum_{m\in\mathcal A_j}\frac{\left(y_{m,j}-h_m(x_j,u_j,\theta)\right)^2}{\sigma_m^2} \tag{9}$$
#
# subject to the reduced model (1) to (3) inside the window, $0\le x_s\le 1$ and bounds on $\theta$. The measurement functions
# $h_m$ are: tray temperatures (7); the two analysers, ABV of the distillate and of the bottoms (6); the reflux flow $L$
# and the distillate flow $D$ (1). $\mathcal A_j$ is the set of sensors with a sample that has arrived for time $j$.
# $\bar x_s,\bar\theta$ are the previous solution moved one sample forward (arrival cost). $\sigma_x$, $\sigma_p$, $\sigma_m$, $H$ and the
# bounds are in the parameter cell.
#
# **How the twin solves (9).** Single shooting: the unknowns are $z=(x_s,\theta)$ and the model is integrated through the
# window for every evaluation. Gauss-Newton steps with Levenberg-Marquardt damping, a Jacobian by forward differences,
# bounds by clipping, at most 15 iterations. The value reported as *fit* is the cost divided by the number of measurements.
#
# **Uncertainty.** With $J$ the Jacobian of the weighted residuals at the solution, the twin draws 40 samples
# $z^{(q)} = \hat z + (J^\top J)^{-1/2}\xi^{(q)}$, $\xi^{(q)}\sim\mathcal N(0,I)$, and integrates each through the window. The 90 % band
# of an estimate is the range between the 5 % and 95 % points of the 40 values.

# %%
PAR = ("eta", "E", "zF"); PBOX = P["mhe"]["pbox"]; PSIG = P["mhe"]["psig"]
RAND = random.random                                        # replaced by the seeded generator during a run
def gauss2():                                               # standard normal number, as drawn by the sensors
    u = 0.0; v = 0.0
    while u == 0: u = RAND()
    while v == 0: v = RAND()
    return sqrt(-2 * log(u)) * math.cos(2 * math.pi * v)
def gauss1():                                               # as drawn by the estimator for its posterior samples
    u = 0.0
    while u == 0: u = RAND()
    return sqrt(-2 * log(u)) * math.cos(2 * math.pi * RAND())
def chol(A):
    n = len(A); Lc = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1):
            s = A[i][j]
            for k in range(j): s -= Lc[i][k] * Lc[j][k]
            if i == j:
                if not s > 0: return None
                Lc[i][i] = sqrt(s)
            else: Lc[i][j] = s / Lc[j][j]
    return Lc
def solve_sym(A, b):
    Lc = chol(A)
    if Lc is None: return None
    n = len(b); yv = [0.0] * n; xv = [0.0] * n
    for i in range(n):
        s = b[i]
        for k in range(i): s -= Lc[i][k] * yv[k]
        yv[i] = s / Lc[i][i]
    for i in range(n - 1, -1, -1):
        s = yv[i]
        for k in range(i + 1, n): s -= Lc[k][i] * xv[k]
        xv[i] = s / Lc[i][i]
    return np.array(xv)
class MHE:
    """Moving horizon estimator: problem (9), solved as in the twin (single shooting, Gauss-Newton with
    Levenberg-Marquardt damping, finite-difference Jacobian, bounds by clipping)."""
    def __init__(self, model):
        self.m = model; self.H = P["mhe"]["H"]; self.sigX = P["mhe"]["sigX"]; self.maxIt = P["mhe_maxIt"]; self.prior = None
    def init(self, x, theta): self.prior = (np.array(x, dtype=float), dict(theta))
    def solve(self, win):
        m = self.m; n = m.N + 2; nt = len(win["times"]); nv = n + 3; sens = win["sensors"]; ns = len(sens)
        zPrior = np.concatenate([self.prior[0], [self.prior[1][k] for k in PAR]]); z = zPrior.copy()
        sig = np.array([s["sigma"] for s in sens]); F = win["F"]
        ym = np.zeros((nt, ns)); has = np.zeros((nt, ns))
        for j in range(nt):
            for a, s in enumerate(sens):
                if s["id"] in win["meas"][j]: ym[j, a] = win["meas"][j][s["id"]]; has[j, a] = 1.0
        wsc = np.concatenate([np.full(n, self.sigX), [PSIG[k] for k in PAR]])
        def resid(Z):                                       # residual vector for each row of Z, and the state at the end of the window
            Z = np.array(Z, ndmin=2); eta, E, zF = Z[:, n], Z[:, n + 1], Z[:, n + 2]
            r = [(Z - zPrior) / wsc]; x = Z[:, :n]
            for j in range(nt):
                if j > 0: x = m.simulate(x, win["u"][j - 1]["R"], win["u"][j - 1]["Q"], F, eta, E, zF, win["times"][j] - win["times"][j - 1])
                u = win["u"][min(j, nt - 2)]
                r.append(has[j] * (ym[j] - m.measure(x, u["R"], u["Q"], F, eta, sens)) / sig)
            return np.concatenate(r, axis=1), x
        def clampZ(zz):
            zz[:n] = np.minimum(1.0, np.maximum(0.0, zz[:n]))
            for i, k in enumerate(PAR): zz[n + i] = min(PBOX[k][1], max(PBOX[k][0], zz[n + i]))
            return zz
        ssq = lambda r: float(sum(v * v for v in r.tolist()))
        hs = np.array([1e-4] * n + [1e-3] * 3)
        rr, xe = resid(z); r, xEnd = rr[0], xe[0]; f = ssq(r); f0 = f; lam = 1e-2; it = 0; conv = False
        while it < self.maxIt and not conv:
            J = (resid(z + np.diag(hs))[0] - r) / hs[:, None]                                    # row c: derivative with respect to z_c
            A = J @ J.T; g = J @ r
            improved = False; tries = 0
            while tries < 6 and not improved:
                tries += 1
                Ad = A.copy(); Ad[np.diag_indices(nv)] += lam * (np.diag(A) + 1e-9)
                d = solve_sym(Ad.tolist(), (-g).tolist())
                if d is None: lam *= 10; continue
                zn = clampZ(z + d); rn, xn = resid(zn); fn = ssq(rn[0])
                if fn < f:
                    z, r, xEnd = zn, rn[0], xn[0]; df = f - fn; f = fn; lam = max(1e-6, lam / 5); improved = True
                    if df < 1e-6 * f0: conv = True
                else: lam *= 10
            it += 1
            if not improved: conv = True; break
        ok = math.isfinite(f) and bool(np.all(np.isfinite(r)))
        theta = dict(eta=float(z[n]), E=float(z[n + 1]), zF=float(z[n + 2]))
        if ok:                                              # arrival cost of the next window: the window start moved one sample forward
            xs2 = m.simulate(z[:n], win["u"][0]["R"], win["u"][0]["Q"], F, z[n], z[n + 1], z[n + 2], win["times"][1] - win["times"][0])[0]
            self.prior = (xs2, dict(theta))
        nMeas = int(has.sum())
        ens = self.ensemble(z, r, resid, clampZ, n, hs) if ok else []
        return dict(ok=ok, status="fail" if not ok else "ok" if conv else "nc", x=xEnd.copy(), theta=theta, iters=it, fit=f / max(1, nMeas), ens=ens)
    def ensemble(self, z, r, resid, clampZ, n, hs, Ns=40):  # 40 draws from the Gaussian approximation of the posterior
        nv = len(z); J = (resid(z + np.diag(hs))[0] - r) / hs[:, None]
        Lc = chol((J @ J.T + 1e-9 * np.eye(nv)).tolist())
        if Lc is None: return []
        Zs = []
        for q in range(Ns):
            d = [0.0] * nv
            for i in range(nv - 1, -1, -1):
                s = gauss1()
                for k in range(i + 1, nv): s -= Lc[k][i] * d[k]
                d[i] = s / Lc[i][i]
            Zs.append(clampZ(z + np.array(d)))
        Zs = np.array(Zs); xe = resid(Zs)[1]
        return [dict(x=xe[q].copy(), theta=dict(eta=float(Zs[q, n]), E=float(Zs[q, n + 1]), zF=float(Zs[q, n + 2]))) for q in range(Ns)]

# %% [markdown]
# ### 5.2 Decisions: model predictive control
#
# Every cycle, after the estimate, the MPC chooses the next moves of $u=(R,Q)$. The controlled outputs are
# $c_1$ = distillate ABV and $c_2=\log_{10}$(bottoms ABV). Over a horizon of $P_h$ samples of $T_s$, with $n_b$ moves held
# over blocks of samples (the last one to the end of the horizon):
#
# $$\min_{u_1,\dots,u_{n_b}}\ \sum_{t=1}^{P_h}\sum_{j=1}^{2}\frac{w_j}{P_h}\left(c_{j,t}+b_j-c_j^{sp}\right)^2+\sum_{m=1}^{n_b}\sum_{j=1}^{2} r_j\,(u_{j,m}-u_{j,m-1})^2 \tag{10}$$
# $$u^{min}\le u_m\le u^{max},\qquad |u_m-u_{m-1}|\le \Delta u^{max},\qquad u_0=\text{last command} \tag{11}$$
#
# The prediction $c_{j,t}$ comes from the reduced model (1) to (3) with the estimated parameters, started from the
# estimate moved forward to the time at which the new move will reach the valves (delay compensation). Two corrections
# make the control offset-free although the model is not the plant: an output bias $b_j$, the filtered difference
# between the latest analyser value and the estimate at the time of that sample; and a state disturbance $d$, the
# filtered one-sample prediction error of the estimator, added to the predicted state at every sample. $Q$ is in kW in
# (10) and (11). $w$, $r$, the limits, $\Delta u^{max}$, $P_h$ and the blocks are in the parameter cell.
#
# **How the twin solves (10) and (11).** The outputs are linearized around the last command held over the horizon,
# $c\approx c^0+G\,\Delta u$, with the step responses $G$ from finite differences of the model (steps of 0.2 in $R$ and 0.5 kW
# in $Q$). This gives a quadratic program, solved by an accelerated projected-gradient method. Only the first move is sent.

# %%
class MPC:
    """Model predictive controller: problem (10) and (11), solved as in the twin (successive linearization with finite-difference
    step responses, then a quadratic program by an accelerated projected-gradient method)."""
    def __init__(self, model):
        self.m = model; c = P["mpc"]; self.Ts = P["Ts"]; self.p = c["P"]; self.blocks = c["blocks"]; self.w = c["w"]; self.r = c["r"]
        self.umin = list(c["umin"]); self.umax = list(c["umax"]); self.dumax = c["dumax"]; self.maxIt = P["mpc_maxIt"]; self.tol = P["mpc_tol"]
    def solve(self, x0, u0, F, theta, sp, bias, wd):
        m = self.m; nb = len(self.blocks); nz = 2 * nb; Pn = self.p; N = m.N
        spc = [sp[0], math.log10(max(sp[1], 1e-4))]; uPrev = [u0["R"], u0["Q"] / 1000]
        blockOf = [j for j, b in enumerate(self.blocks) for _ in range(b)]
        def traj(Z):                                        # outputs over the horizon for each row of Z (moves per block)
            x = np.repeat(np.array(x0, ndmin=2), len(Z), axis=0); c1, c2 = [], []
            for t in range(Pn):
                j = blockOf[min(t, len(blockOf) - 1)]
                x = m.simulate(x, Z[:, 2 * j], Z[:, 2 * j + 1] * 1000, F, theta["eta"], theta["E"], theta["zF"], self.Ts, 4.0)
                if wd is not None: x = np.minimum(1.0, np.maximum(0.0, x + wd))
                c1.append(m.abv(x[:, 0]) + bias[0]); c2.append(np.log10(np.maximum(m.abv(x[:, N + 1]), 1e-4)) + bias[1])
            return np.array(c1).T, np.array(c2).T           # (rows, P)
        zBase = np.array(uPrev * nb); hstep = np.array([0.2, 0.5] * nb)
        C1, C2 = traj(np.vstack([zBase, zBase + np.diag(hstep)]))
        c0 = [C1[0], C2[0]]; G = [((C1[1:] - C1[0]) / hstep[:, None]).T, ((C2[1:] - C2[0]) / hstep[:, None]).T]    # G[k][t, move]
        Hq = np.zeros((nz, nz)); g = np.zeros(nz)
        for k in range(2):
            wk = self.w[k] / Pn; e = c0[k] - spc[k]
            g += 2 * wk * (G[k].T @ e); Hq += 2 * wk * (G[k].T @ G[k])
        for j in range(nb):
            for i in range(2):
                a = 2 * j + i; rw = 2 * self.r[i]; Hq[a, a] += rw
                if j > 0: b = 2 * (j - 1) + i; Hq[b, b] += rw; Hq[a, b] -= rw; Hq[b, a] -= rw
        lo = np.array(self.umin * nb) - zBase; hi = np.array(self.umax * nb) - zBase
        step = 1 / max(float(np.max(np.sum(np.abs(Hq), axis=1))), 1e-9)
        def project(v):                                     # limits, then the largest change per move, move by move
            v = np.minimum(hi, np.maximum(lo, v)).tolist()
            for j in range(nb):
                for i in range(2):
                    a = 2 * j + i; prev = zBase[2 * (j - 1) + i] + v[2 * (j - 1) + i] if j > 0 else uPrev[i]
                    v[a] = min(prev + self.dumax[i], max(prev - self.dumax[i], zBase[a] + v[a])) - zBase[a]
            return np.array(v)
        dz = np.zeros(nz); yv = dz.copy(); tk = 1.0; pgn = math.inf; gScale = 1 + sqrt(float(g @ g)); it = 0
        while it < self.maxIt:
            xn = project(yv - step * (g + Hq @ yv)); tn = (1 + sqrt(1 + 4 * tk * tk)) / 2
            yv = xn + ((tk - 1) / tn) * (xn - dz); pgn = sqrt(float(np.sum((xn - dz) ** 2))) / step
            dz = xn; tk = tn
            if it % 25 == 24: tk = 1.0; yv = dz.copy()
            if pgn < self.tol * gScale: break
            it += 1
        zf = zBase + dz; finite = math.isfinite(pgn) and bool(np.all(np.isfinite(zf)))
        ok = finite and pgn < self.tol * gScale * 10
        return dict(ok=ok, status="fail" if not finite else "ok" if ok else "nc", plan=[dict(hold=b, R=float(zf[2 * j]), Q=float(zf[2 * j + 1]) * 1000) for j, b in enumerate(self.blocks)],
                    u=dict(R=float(zf[0]), Q=float(zf[1]) * 1000))

# %% [markdown]
# ### 5.3 Data and information flow
#
# What happens around the plant, in plant time, as in the twin:
#
# - **Sensors.** Each sensor samples the plant at its period and adds Gaussian noise. The sample reaches the historian
#   after the sensor's own delay (the analysers take minutes), a network latency and a random jitter.
# - **Cycle.** Every $T_s$ the MHE is run on the measurements that have *arrived* by then, placed on the grid of the last
#   $H$ samples. The MHE result is available after a computing time, the MPC result after a further computing time, and
#   the command reaches the plant after a command latency. If a cycle is still computing when the next is due, the next is skipped.
# - **Actuators.** The reflux ratio changes when the command arrives. The reboiler duty follows its command through a
#   first-order lag (the steam valve).
# - **External data.** Once a minute the ambient temperature changes (daily cycle plus noise); it sets the wall heat loss
#   and the cooling-water temperature.
# - **Random numbers.** The twin draws all of them from one generator. The Case studies page seeds it (mulberry32), and
#   this code draws the same numbers in the same order, including a few that the twin draws for displays that are not
#   reproduced here.
#
# The values (latencies, jitter, computing times, valve time constant) are printed below from the parameter cell.

# %%
class Twin:
    """Sensors, network, historian and the control cycle, in plant time (called after every plant step)."""
    def __init__(self, col):
        self.col = col; self.cfg = copy.deepcopy(P["twin"]); c = self.cfg
        assert c["mheFailP"] == 0 and c["mpcFailP"] == 0 and c["delayComp"] and not c["feedDrift"]    # the settings this code covers
        self.reset()
    def reset(self):
        col = self.col; N = col.N; op = col.cfg["operation"]
        self.model = ReducedModel(col); self.mhe = MHE(self.model); self.mpc = MPC(self.model)
        self.sensors = [dict(s, next=0.0, last=None, lastT=None) for s in P["sensors"]]
        self.hist = {}; self.inflight = []; self.uLog = []; self.estLog = []; self.busy = None; self.fits = []
        self.uCmd = dict(R=op["refluxRatio"], Q=op["reboilerDuty"]); self.bias = [0.0, 0.0]; self.wd = None
        self.stats = dict(cycles=0, overruns=0, mheFail=0, mheNC=0, mpcNC=0)
        self.nextCycle = math.ceil((col.t + 1) / self.cfg["Ts"]) * self.cfg["Ts"]; self.nextExt = col.t; self.nextT = col.t
        th0 = dict(eta=0.95, E=0.5, zF=op["feedX"])         # prior of the MHE: steady state of the reduced model at nominal parameters
        xs = self.model.simulate([0.05] * (N + 2), self.uCmd["R"], self.uCmd["Q"], col.feed_state()[0], th0["eta"], th0["E"], th0["zF"], 4 * 3600)[0]
        self.mhe.init(xs, th0); self.est = dict(t=col.t, x=xs, theta=dict(th0), ok=True, open=True, ens=[])
    def truth(self, s):
        c = self.col; k = s["kind"]
        return c.T[s["stage"]] - 273.15 if k == "T" else c.L[0] if k == "flowL" else c.D if k == "flowD" else abv_of(c.x[0]) if k == "abvD" else abv_of(c.x[c.N + 1])
    def set_mode(self, mode):
        op = self.col.cfg["operation"]; self.cfg["mode"] = mode
        if mode == "auto": self.uCmd = dict(R=op["refluxRatio"], Q=op["reboilerDuty"])
        self.nextT = self.col.t; self.nextCycle = math.ceil((self.col.t + 1) / self.cfg["Ts"]) * self.cfg["Ts"]
    def on_step(self):
        c = self.col; t = c.t; op = c.cfg["operation"]; cfg = self.cfg
        if cfg["mode"] == "auto": op["reboilerDuty"] += min(1.0, 0.1 / cfg["valveTau"]) * (self.uCmd["Q"] - op["reboilerDuty"])     # steam-valve lag
        if t < self.nextT: return
        if t >= self.nextExt:                               # external data once a minute: weather and electricity price
            hour = (t / 3600) % 24; self.nextExt = t + 60
            if cfg["weather"]:
                amb = 21 + 5 * math.sin(2 * math.pi * (hour - 9) / 24) + 0.3 * gauss2()
                op["ambientT"] = amb + 273.15; op["coolingWaterT"] = (13 + 0.35 * (amb - 21)) + 273.15
            if cfg["market"]: gauss2()                      # the price is drawn and not used (its weight in the MPC is zero)
        for s in self.sensors:                              # sampling: noise, then the network
            if t < s["next"]: continue
            s["next"] = t + s["period"]
            v = self.truth(s); v += s["noise"] * gauss2() + 0 + 0 * (t - 0)
            if s["kind"] == "abvB": v = max(0.0, v)
            if RAND() < cfg["loss"]: continue
            self.inflight.append(dict(id=s["id"], ts=t, v=v, ta=t + s["delay"] + cfg["netLatency"] + cfg["jitter"] * RAND()))
        if self.inflight:                                   # deliveries to the historian
            keep = []
            for pk in self.inflight:
                if pk["ta"] <= t:
                    self.hist.setdefault(pk["id"], []).append(pk)
                    s = next(q for q in self.sensors if q["id"] == pk["id"]); s["last"] = pk["v"]; s["lastT"] = pk["ts"]
                else: keep.append(pk)
            self.inflight = keep
            for hh in self.hist.values():
                while hh and hh[0]["ts"] < t - 4 * 3600: hh.pop(0)
        if not self.uLog or t - self.uLog[-1]["t"] >= cfg["Ts"] - 1e-6: self.uLog.append(dict(t=t, R=op["refluxRatio"], Q=op["reboilerDuty"]))
        if len(self.uLog) > 400: self.uLog.pop(0)
        if self.busy: self.advance_pipeline(t)
        if t >= self.nextCycle:
            if self.busy: self.stats["overruns"] += 1       # the previous cycle is still computing: this one is skipped
            else: self.start_cycle(t)
            self.nextCycle += cfg["Ts"]
        self.nextT = t + 1
    def jit(self, tau): return max(0.0, tau * (1 + self.cfg["computeJitter"] * (2 * RAND() - 1)))
    def u_at(self, t):
        u = self.uLog[0] if self.uLog else dict(R=4, Q=1e4)
        for e in self.uLog:
            if e["t"] <= t + 1e-6: u = e
            else: break
        return dict(R=u["R"], Q=u["Q"])
    def window(self, t):                                    # measurements that have ARRIVED by now, on the grid of the last H samples
        H, Ts = self.mhe.H, self.cfg["Ts"]; times = [t - j * Ts for j in range(H, -1, -1)]; meas = []
        for tj in times:
            mj = {}
            for s in self.sensors:
                hh = self.hist.get(s["id"])
                if not hh: continue
                tolr = max(s["period"] / 2 + 1, Ts / 2 if s["kind"].startswith("abv") else 3); best = None
                for i in range(len(hh) - 1, -1, -1):
                    pk = hh[i]
                    if pk["ta"] > t: continue
                    if abs(pk["ts"] - tj) <= tolr and (best is None or abs(pk["ts"] - tj) < abs(best["ts"] - tj)): best = pk
                    if pk["ts"] < tj - tolr: break
                if best is not None: mj[s["id"]] = best["v"]
            meas.append(mj)
        return dict(times=times, u=[self.u_at(times[j]) for j in range(len(times) - 1)], meas=meas, sensors=self.sensors, F=self.col.feed_state()[0])
    def truth_theta(self):
        c = self.col; N = c.N
        return dict(eta=c.V[N + 1] * P["lambda_J_mol"] / c.Qr if c.Qr > 0 else 0.0, E=sum(c.E[1:N + 1]) / N, zF=c.cfg["operation"]["feedX"])
    def start_cycle(self, t):                               # inference: the MHE runs on the data that has arrived
        self.stats["cycles"] += 1
        win = self.window(t); RAND()                        # (the twin draws a number here for its random-failure setting, which is zero)
        res = self.mhe.solve(win); fail = not res["ok"]
        if not fail and res["status"] == "nc": self.stats["mheNC"] += 1
        self.busy = dict(t0=t, stage="mhe", res=res, fail=fail, truthX=list(self.col.x), truthTheta=self.truth_theta(), mheEnd=t + self.jit(self.cfg["tauMHE"]))
    def add_drift(self, x, frac):
        return np.minimum(1.0, np.maximum(0.0, x + frac * self.wd)) if (self.wd is not None and frac > 0) else x
    def advance_pipeline(self, t):
        b = self.busy; cfg = self.cfg; m = self.model; op = self.col.cfg["operation"]
        if b["stage"] == "mhe" and t >= b["mheEnd"]:        # the estimate is published; then the MPC starts
            F = self.col.feed_state()[0]; t0 = b["t0"]; res = b["res"]
            if not b["fail"]:
                e = self.est
                if not e["open"] and t0 > e["t"] and t0 - e["t"] <= 3 * cfg["Ts"]:              # state disturbance for offset-free control
                    u = self.u_at(e["t"]); th = e["theta"]; dt = t0 - e["t"]
                    xp = m.simulate(e["x"], u["R"], u["Q"], F, th["eta"], th["E"], th["zF"], dt)[0]
                    if self.wd is None: self.wd = np.zeros(len(xp))
                    self.wd = self.wd + 0.1 * ((res["x"] - xp) * (cfg["Ts"] / dt) - self.wd)
                self.est = dict(t=t0, x=res["x"], theta=res["theta"], ok=True, open=False, ens=res["ens"])
            else:                                           # fallback: open-loop prediction from the last estimate
                e = self.est; u = self.u_at(t0); th = e["theta"]
                self.est = dict(t=t0, x=m.simulate(e["x"], u["R"], u["Q"], F, th["eta"], th["E"], th["zF"], max(0.0, t0 - e["t"]))[0], theta=th, ok=False, open=True, ens=[])
                self.stats["mheFail"] += 1
            self.estLog.append(dict(t=t0, x=np.array(self.est["x"]), theta=dict(self.est["theta"]), truthX=b["truthX"], truthTheta=b["truthTheta"], ok=self.est["ok"], fit=res["fit"]))
            if len(self.estLog) > 400: self.estLog.pop(0)
            for sid, j in (("AD", 0), ("AB", 1)):           # output bias: latest analyser result minus the estimate at its sample time
                hh = self.hist.get(sid)
                if not hh: continue
                pk = hh[-1]; e = None
                for r in self.estLog:
                    if abs(r["t"] - pk["ts"]) <= cfg["Ts"]: e = r
                if e is None: continue
                if j == 0: d = pk["v"] - abv_of(float(e["x"][0]))
                else: d = math.log10(max(pk["v"], 1e-4)) - math.log10(max(abv_of(float(e["x"][m.N + 1])), 1e-4))
                self.bias[j] += 0.3 * (max(-15.0, min(15.0, d)) - self.bias[j])
            tAct = b["mheEnd"] + cfg["tauMPC"] + cfg["cmdLatency"]; uNow = dict(R=op["refluxRatio"], Q=op["reboilerDuty"]); th = self.est["theta"]
            x0 = self.add_drift(m.simulate(self.est["x"], uNow["R"], uNow["Q"], F, th["eta"], th["E"], th["zF"], max(0.0, tAct - t0))[0], (tAct - t0) / cfg["Ts"])   # delay compensation
            RAND()
            mres = self.mpc.solve(x0, self.uCmd if cfg["mode"] == "auto" else uNow, F, th, cfg["sp"], self.bias, self.wd)
            for _ in range(max(1, len(self.est["ens"]))): gauss2(); gauss2()     # the twin draws these for its forecast bands (not computed here)
            b["mpcEnd"] = b["mheEnd"] + self.jit(cfg["tauMPC"]); b["stage"] = "mpc"; b["mres"] = mres
        if b["stage"] == "mpc" and t >= b["mpcEnd"]:
            mres = b["mres"]
            if not mres["ok"]: self.stats["mpcNC"] += 1; self.busy = None; return              # not converged: the valves keep their values
            if cfg["mode"] == "auto":
                RAND(); b["cmd"] = mres["u"]; b["act"] = b["mpcEnd"] + cfg["cmdLatency"]; b["stage"] = "net"; return
            self.busy = None; return                        # 'observe': advice only
        if b["stage"] == "net" and t >= b["act"]:            # the command reaches the valves
            self.uCmd = dict(b["cmd"]); op["refluxRatio"] = b["cmd"]["R"]; self.busy = None
print("information flow:", {k: P["twin"][k] for k in ("Ts", "netLatency", "jitter", "loss", "tauMHE", "tauMPC", "computeJitter", "cmdLatency", "valveTau")})

# %% [markdown]
# ### 5.4 The experiments
#
# Every question starts from the same baseline: the default column, started from its initial state and run for
# {{settle_h}} h with the MPC in control at the default set-points. An experiment is a copy of that baseline: {{pre_min}} min more at
# the baseline, then a change, then {{run_min}} min more. The true plant values are recorded every 30 s.

# %%
def mulberry32(seed):                                       # the seeded generator used by the Case studies page
    a = [seed & 0xFFFFFFFF]
    def imul(p, q): return (p * q) & 0xFFFFFFFF
    def gen():
        a[0] = (a[0] + 0x6D2B79F5) & 0xFFFFFFFF; v = a[0]
        tt = imul(v ^ (v >> 15), 1 | v); tt = ((tt + imul(tt ^ (tt >> 7), 61 | tt)) & 0xFFFFFFFF) ^ tt
        return ((tt ^ (tt >> 14)) & 0xFFFFFFFF) / 4294967296
    return gen
def run_seeded(gen, fn):
    global RAND
    old = RAND; RAND = gen
    try: return fn()
    finally: RAND = old
def make_baseline():                                        # the default column, settled SETTLE_H hours with the MPC in control
    col = Plant(P["plant"]); twin = Twin(col); col.twin = twin; gen = mulberry32(P["case_seeds"]["baseline"])
    run_seeded(gen, lambda: (col.reset(), twin.set_mode("auto")))
    for _ in range(0, P["settle_h"] * 3600, 600): run_seeded(gen, lambda: col.advance(600, 0.1))
    return col, twin
def experiment(base, seed, change=None, setup=None, minutes=None, on_cycle=None):
    """PRE_MIN minutes at the baseline, then `change`, then `minutes` more; the true plant is recorded every 30 s."""
    minutes = P["run_min"] if minutes is None else minutes; pre = P["pre_min"]
    col, twin = copy.deepcopy(base); gen = mulberry32(seed); op = col.cfg["operation"]; N = col.N; rec = []; changed = False
    if setup: setup(col, twin)
    n_est = twin.estLog[-1]["t"] if twin.estLog else -1
    for s in range(0, (pre + minutes) * 60, 30):
        if not changed and s >= pre * 60:
            if change: change(col, twin)
            changed = True
        run_seeded(gen, lambda: col.advance(30, 0.1))
        rec.append(dict(t=(s + 30 - pre * 60) / 60, D=abv_of(col.x[0]), B=abv_of(col.x[N + 1]), R=op["refluxRatio"], Q=col.Qr / 1000, zFest=twin.est["theta"]["zF"]))
        last = twin.estLog[-1] if twin.estLog else None
        if last is not None and last["t"] != n_est:
            n_est = last["t"]
            if on_cycle: on_cycle(twin, last)
    return rec, twin
mean = lambda v: sum(v) / len(v) if len(v) else float("nan")
def settling(rec, target, band):                         # minutes after which the distillate stays inside the band until the end
    after = [r for r in rec if r["t"] > 0]; last_out = None
    for r in after:
        if abs(r["D"] - target) > band: last_out = r["t"]
    if last_out is None: return 0.0
    return None if last_out >= after[-1]["t"] - 1e-9 else last_out + 0.5

# %% [markdown]
# ## 6. Baseline: the operating point at the set-points
#
# The closed loop is run for {{settle_h}} h. This is the longest computation of the notebook.

# %%
t_wall = time.time()
BASE = make_baseline()
b_col, b_twin = BASE; sp0 = b_twin.cfg["sp"][0]; BAND = P["band"]; RUN = P["run_min"]; PRE = P["pre_min"]
print("baseline after %d h under MPC: distillate %.2f %% ABV, bottoms %.3f %% ABV, R = %.2f, Q = %.2f kW   (%.0f s)" % (
    P["settle_h"], abv_of(b_col.x[0]), abv_of(b_col.x[-1]), b_col.cfg["operation"]["refluxRatio"], b_col.Qr / 1000, time.time() - t_wall))
RESULTS["baseline, twin loop: distillate, % ABV"] = abv_of(b_col.x[0]); RESULTS["baseline, twin loop: bottoms, % ABV"] = abv_of(b_col.x[-1])
RESULTS["baseline, twin loop: reflux ratio"] = b_col.cfg["operation"]["refluxRatio"]; RESULTS["baseline, twin loop: duty, kW"] = b_col.Qr / 1000

# %% [markdown]
# **Reference: the same point for the reduced model.** For the Pyomo problems below, the steady state of equations
# (1) to (6) is computed for which the distillate and the bottoms are at their set-points. The two unknown inputs are $R$ and $Q$.
# They are not the inputs of the baseline above, because the reduced model is not the plant. If the baseline duty is
# below the lower limit of the MPC, the optimal-control problems below use the baseline value as the lower limit
# instead, so that the baseline is allowed.

# %%
SP = P["sp"]
X0, R0, Q0 = steady_state(sp=SP)
print("reference steady state: R = %.3f, Q = %.3f kW" % (R0, Q0))
print("distillate %.2f %% ABV, bottoms %.4f %% ABV" % (abv_table(X0[0]), abv_table(X0[-1])))
RESULTS["reference steady state (reduced model): reflux ratio"] = R0; RESULTS["reference steady state (reduced model): duty, kW"] = Q0
fig, ax = plt.subplots(1, 2, figsize=(9, 3.2))
ax[0].plot(range(N + 2), 100 * X0, "o-"); ax[0].set_xlabel("stage (0 = reflux drum)"); ax[0].set_ylabel("ethanol in the liquid, mol %")
ax[1].plot(range(1, N + 2), [bubble(float(v))[0] - 273.15 for v in X0[1:]], "o-"); ax[1].set_xlabel("stage"); ax[1].set_ylabel("bubble temperature, °C")
plt.tight_layout(); plt.show()

# %% [markdown]
# ## 7. Question 1. How long does it take to make a set-point change in the distillate purity?
#
# The distillate set-point is changed by each of the steps in the parameter cell, with the twin in control (Section 5)
# of the plant (Section 3).
#
# **Criterion.** The time after which the true distillate strength stays within ±{{band}} % ABV of the new set-point until the
# end of the run of {{run_min}} min. Also reported: the time to complete 90 % of the change, the inputs before and at the end
# (means over the {{pre_min}} min before the change and over the last 30 min), and the peak of the bottoms.
#
# **How to read the result.** If a step is not completed within the run, look at the inputs: a limit of (11) is active.
# These numbers are the ones of the Case studies page (question 1).

# %%
between = lambda rec, a, b: [r for r in rec if a < r["t"] <= b]
show_min = lambda v: "not within the run" if v is None else "%.1f min" % v
CL1 = []
for i, step in enumerate(P["steps"]):
    sp = sp0 + step
    def change(col, twin, sp=sp): twin.cfg["sp"] = [sp, twin.cfg["sp"][1]]
    rec, tw = experiment(BASE, P["case_seeds"]["q1"][i], change=change)
    pre = between(rec, -PRE, 0); end = between(rec, RUN - 30, RUN); D0 = mean([r["D"] for r in pre])
    t90 = next((r["t"] for r in rec if r["t"] > 0 and (r["D"] - D0) / (sp - D0) >= 0.9), None)
    CL1.append(dict(step=step, sp=sp, D0=D0, settle=settling(rec, sp, BAND), t90=t90, Dend=mean([r["D"] for r in end]),
                   R0=mean([r["R"] for r in pre]), R1=mean([r["R"] for r in end]), Q0=mean([r["Q"] for r in pre]), Q1=mean([r["Q"] for r in end]),
                   B0=mean([r["B"] for r in pre]), B1=mean([r["B"] for r in end]), Bmax=max(r["B"] for r in rec if r["t"] > 0),
                   overruns=tw.stats["overruns"] - b_twin.stats["overruns"], rec=rec))
    q = CL1[-1]
    print("step %+.1f %% ABV: inside the band after %s, 90 %% of the change after %s, end %.2f %% ABV, R %.2f -> %.2f, Q %.2f -> %.2f kW" % (
        step, show_min(q["settle"]), show_min(q["t90"]), q["Dend"], q["R0"], q["R1"], q["Q0"], q["Q1"]))
fig, ax = plt.subplots(1, 3, figsize=(13, 3.4))
for q in CL1:
    t = [r["t"] for r in q["rec"]]
    ax[0].plot(t, [r["D"] for r in q["rec"]], label="%+.1f" % q["step"]); ax[0].axhline(q["sp"], color="gray", lw=0.6, ls="--")
    ax[1].plot(t, [r["R"] for r in q["rec"]]); ax[2].plot(t, [r["Q"] for r in q["rec"]])
    for key, lab in (("settle", "min until inside the band"), ("t90", "min to 90 % of the change"), ("Dend", "distillate at the end, % ABV"), ("R1", "reflux ratio at the end"), ("Q1", "duty at the end, kW"), ("Bmax", "bottoms peak, % ABV")):
        RESULTS["Q1 twin loop, step %+.1f: %s" % (q["step"], lab)] = q[key]
ax[0].set_ylabel("distillate (plant), % ABV"); ax[1].set_ylabel("reflux ratio"); ax[2].set_ylabel("reboiler duty, kW"); ax[0].legend(title="step, % ABV")
for a in ax: a.set_xlabel("minutes after the change")
plt.tight_layout(); plt.show()

# %% [markdown]
# ### Reference: optimal control with the reduced model in Pyomo
#
# How fast could the change be made with a perfect model? The objective (10) is minimised once over the whole run of
# {{run_min}} min, with a new move $u_m=(R_m,Q_m)$ every 120 s, the reduced model (1) to (8) as the plant, no bias and no
# blocking, and the limits (11) with $u_0$ = the inputs of the reference steady state:
#
# $$\min_{u_1,\dots,u_{n}}\ \sum_{k}\frac{h}{T_s}\sum_{j=1}^{2}\frac{w_j}{P_h}\left(c_{j,k}-c_j^{sp}\right)^2+\sum_{m}\sum_{j=1}^{2} r_j\,(u_{j,m}-u_{j,m-1})^2 \tag{12}$$
#
# **How to read the result.** The times are not those of the closed loop above, and they can be longer or shorter. Three
# things differ. (i) The plant: here the reduced model. (ii) The starting point: here the distillate starts exactly at its
# set-point; the baseline of the closed loop is where the MPC holds the detailed plant, which is not exactly on the
# set-point, so a small step can start close to the edge of the band. (iii) The controller: here one problem is solved
# for the whole run with the state known exactly; the twin solves a new problem every 120 s over the next 80 min, from an
# estimate, with analysers that report minutes late. What can be compared is the order of magnitude, the size of the
# input moves, and which limit becomes active.

# %%
MPCP = P["mpc"]; BAND = P["band"]; RUN_MIN = P["run_min"]; K_RUN = int(RUN_MIN * 60 / H_STEP)
tmin = np.arange(K_RUN + 1) * H_STEP / 60.0

def optimal_control(sp, x0=X0, zF=None, u_prev=(R0, Q0)):
    m = column_model(K_RUN, x0=x0, R=u_prev[0], Q=u_prev[1], zF=zF, free_inputs=True)
    m.Q.setlb(min(MPCP["umin"][1], u_prev[1])); m.R.setlb(min(MPCP["umin"][0], u_prev[0]))      # the baseline itself must be allowed
    cD, cB = sp[0], math.log10(sp[1])
    track = sum((H_STEP / TS) * (MPCP["w"][0] / MPCP["P"] * (m.abvD[k] - cD) ** 2 + MPCP["w"][1] / MPCP["P"] * (pyo.log10(m.abvB[k]) - cB) ** 2) for k in m.K1)
    dR = lambda j: m.R[j] - (m.R[j - 1] if j > 0 else u_prev[0]); dQ = lambda j: m.Q[j] - (m.Q[j - 1] if j > 0 else u_prev[1])
    m.obj = pyo.Objective(expr=track + sum(MPCP["r"][0] * dR(j) ** 2 + MPCP["r"][1] * dQ(j) ** 2 for j in m.MV))           # (12)
    m.rateR = pyo.Constraint(m.MV, rule=lambda m, j: (-MPCP["dumax"][0], dR(j), MPCP["dumax"][0]))                        # (11)
    m.rateQ = pyo.Constraint(m.MV, rule=lambda m, j: (-MPCP["dumax"][1], dQ(j), MPCP["dumax"][1]))
    solve(m)
    return m
def settle_time(t, v, target, band):
    out = [ti for ti, vi in zip(t, v) if ti > 0 and abs(vi - target) > band]
    if not out: return 0.0
    return None if out[-1] >= t[-1] - 1e-9 else out[-1] + H_STEP / 120.0
fmt = lambda v: "not within the run" if v is None else "after %.0f min" % v

Q1 = {}
fig, ax = plt.subplots(1, 3, figsize=(13, 3.4))
for step in P["steps"]:
    sp = [SP[0] + step, SP[1]]
    m = optimal_control(sp)
    X = xval(m); Rm, Qm = moves(m); D = abv_table(X[:, 0]); B = abv_table(X[:, -1])
    Q1[step] = dict(settle=settle_time(tmin, D, sp[0], BAND), Dend=float(np.mean(D[-30:])), R1=float(Rm[-1]), Q1=float(Qm[-1]), Bmax=float(B.max()), X=X, R=Rm, Q=Qm)
    print("step %+.1f %% ABV: within ±%.2f: %s | end %.2f %% ABV | R %.2f -> %.2f | Q %.2f -> %.2f kW" % (step, BAND, fmt(Q1[step]["settle"]), Q1[step]["Dend"], R0, Rm[-1], Q0, Qm[-1]))
    ax[0].plot(tmin, D, label="%+.1f" % step); ax[0].axhline(sp[0], color="gray", lw=0.6, ls="--")
    tm = np.arange(len(Rm)) * TS / 60.0; ax[1].step(tm, Rm, where="post"); ax[2].step(tm, Qm, where="post")
    RESULTS["Q1 reference (optimal control, reduced model), step %+.1f: min until inside the band" % step] = Q1[step]["settle"]
ax[0].set_ylabel("distillate, % ABV"); ax[1].set_ylabel("reflux ratio"); ax[2].set_ylabel("reboiler duty, kW"); ax[0].legend(title="step, % ABV")
for a in ax: a.set_xlabel("minutes after the change")
plt.tight_layout(); plt.show()

# %% [markdown]
# ## 8. Question 2. What happens when the feed gets weaker and nobody measures it?
#
# The feed mole fraction $z_F$ of the plant drops by {{feed_drop}} (mole fraction) at time zero. No sensor measures it. Two runs
# of the closed loop: with the MPC in control, and with the inputs held at their baseline values (the twin still
# estimates, but its commands are not applied).
#
# **Criterion.** Largest deviation of the true distillate strength from its set-point, time outside ±{{band}} % ABV, the
# values at the end, and the feed composition that the MHE infers.
#
# **How to read the result.** With the MPC in control the deviation is limited by how fast the MHE infers the new feed
# composition from the other sensors and by the late analyser values. These numbers are the ones of the Case studies
# page (question 2).

# %%
z0 = b_col.cfg["operation"]["feedX"]; z1 = max(0.02, z0 - P["feed_drop"])
def weaker_feed(col, twin): col.cfg["operation"]["feedX"] = z1
def hold_inputs(col, twin): twin.cfg["mode"] = "observe"
CL2 = []
for i, (name, setup) in enumerate([("MPC in control", None), ("Inputs held fixed", hold_inputs)]):
    rec, tw = experiment(BASE, P["case_seeds"]["q2"][i], change=weaker_feed, setup=setup)
    pre = between(rec, -PRE, 0); end = between(rec, RUN - 30, RUN); after = [r for r in rec if r["t"] > 0]
    CL2.append(dict(name=name, D0=mean([r["D"] for r in pre]), Dend=mean([r["D"] for r in end]), devMax=max(abs(r["D"] - sp0) for r in after),
                   outMin=0.5 * sum(1 for r in after if abs(r["D"] - sp0) > BAND), settle=settling(rec, sp0, BAND),
                   B0=mean([r["B"] for r in pre]), Bend=mean([r["B"] for r in end]), R0=mean([r["R"] for r in pre]), R1=mean([r["R"] for r in end]),
                   Q0=mean([r["Q"] for r in pre]), Q1=mean([r["Q"] for r in end]), zEnd=mean([r["zFest"] for r in end]), rec=rec))
    q = CL2[-1]
    print("%-18s largest deviation %.2f %% ABV, %.1f min outside the band, end %.2f %% ABV, bottoms %.4f %% ABV, inferred feed %.2f mol %%" % (
        name + ":", q["devMax"], q["outMin"], q["Dend"], q["Bend"], 100 * q["zEnd"]))
fig, ax = plt.subplots(1, 3, figsize=(13, 3.4))
for q in CL2:
    t = [r["t"] for r in q["rec"]]
    ax[0].plot(t, [r["D"] for r in q["rec"]], label=q["name"]); ax[1].semilogy(t, [r["B"] for r in q["rec"]]); ax[2].plot(t, [r["R"] for r in q["rec"]])
    for key, lab in (("devMax", "largest deviation, % ABV"), ("outMin", "min outside the band"), ("Dend", "distillate at the end, % ABV"), ("Bend", "bottoms at the end, % ABV"), ("R1", "reflux ratio at the end"), ("zEnd", "inferred feed at the end, mole fraction")):
        RESULTS["Q2 twin loop, %s: %s" % (q["name"], lab)] = q[key]
ax[0].axhline(sp0, color="gray", lw=0.6, ls="--"); ax[0].set_ylabel("distillate (plant), % ABV"); ax[1].set_ylabel("bottoms (plant), % ABV"); ax[2].set_ylabel("reflux ratio"); ax[0].legend()
for a in ax: a.set_xlabel("minutes after the change")
plt.tight_layout(); plt.show()

# %% [markdown]
# ### Reference: the same disturbance on the reduced model in Pyomo
#
# 1. **Inputs held fixed** at the reference steady state. This is a simulation: all inputs are given and the equations are solved.
# 2. **Inputs re-optimised** with the objective (12) and the limits (11), for the unchanged set-points.
#
# **How to read the result.** Run 2 assumes that the controller knows the new feed composition at once, so its deviation
# is smaller than that of the closed loop above. Run 1 differs from the closed-loop run with fixed inputs because the
# models differ and because the fixed inputs are the baseline inputs of each model, which are not the same.

# %%
zF1 = TH["zF"] - P["feed_drop"]; zprof = np.full(K_RUN + 1, zF1)
mfix = column_model(K_RUN, x0=X0, R=R0, Q=Q0, zF=zprof); mfix.obj = pyo.Objective(expr=0.0); solve(mfix)
mopt = optimal_control(SP, zF=zprof)
Q2 = {}
fig, ax = plt.subplots(1, 3, figsize=(13, 3.4))
for name, m in (("inputs held fixed", mfix), ("inputs re-optimised", mopt)):
    X = xval(m); Rm, Qm = moves(m); D = abv_table(X[:, 0]); B = abv_table(X[:, -1])
    Q2[name] = dict(Dend=float(np.mean(D[-30:])), dev=float(np.max(np.abs(D[1:] - SP[0]))), out=float(np.sum(np.abs(D[1:] - SP[0]) > BAND) * H_STEP / 60), Bend=float(np.mean(B[-30:])), R1=float(Rm[-1]), Q1=float(Qm[-1]))
    print("%-20s distillate ends at %.2f %% ABV | largest deviation %.2f | outside the band %.0f min | bottoms ends at %.4f | R %.2f, Q %.2f kW" % (name, Q2[name]["Dend"], Q2[name]["dev"], Q2[name]["out"], Q2[name]["Bend"], Rm[-1], Qm[-1]))
    ax[0].plot(tmin, D, label=name); ax[1].semilogy(tmin, B); ax[2].step(np.arange(len(Rm)) * TS / 60.0, Rm, where="post")
ax[0].axhline(SP[0], color="gray", lw=0.6, ls="--"); ax[0].set_ylabel("distillate, % ABV"); ax[1].set_ylabel("bottoms, % ABV"); ax[2].set_ylabel("reflux ratio"); ax[0].legend()
for a in ax: a.set_xlabel("minutes after the change")
plt.tight_layout(); plt.show()
RESULTS["Q2 reference (reduced model), fixed inputs: distillate at the end, % ABV"] = Q2["inputs held fixed"]["Dend"]
RESULTS["Q2 reference (reduced model), re-optimised: largest deviation, % ABV"] = Q2["inputs re-optimised"]["dev"]
RESULTS["Q2 reference (reduced model), re-optimised: reflux ratio at the end"] = Q2["inputs re-optimised"]["R1"]

# %% [markdown]
# ## 9. Question 3. How well can the compositions that no sensor measures be estimated?
#
# The set-point of the distillate is raised by 1 % ABV, so that the column moves, and every estimate of the MHE
# (Section 5.1) is compared with the true state of the plant at the time of the estimate.
#
# **Criterion.** Root-mean-square difference between the estimated and the true liquid mole fraction on each stage over all
# estimates, in mol %, for the trays with and without a thermometer; the share of the estimates for which the true value is inside
# the 90 % band of Section 5.1; and the estimated parameters against the values of the plant (for $\eta$: boil-up of the
# plant times $\lambda$ over the duty; for $E$: the mean of the tray efficiencies; for $z_F$: the feed composition).
#
# **How to read the result.** The estimator's model is not the plant, so part of the error does not average out, and the
# band, which accounts for measurement noise only, covers the truth less often than 90 %. These numbers are the ones of
# the Case studies page (question 3).

# %%
n_st = b_col.N + 2
acc = dict(se=np.zeros(n_st), inside=np.zeros(n_st), half=np.zeros(n_st), cycles=0, band=0, par={k: [] for k in PAR}, par_in={k: 0 for k in PAR}, profile=None)
def quant(v, p):                                             # order statistic used by the page
    s = sorted(v); return s[min(len(s) - 1, max(0, int(math.floor(p * (len(s) - 1) + 0.5))))]
def on_cycle(twin, log):
    if not log["ok"]: return
    acc["cycles"] += 1
    ens = twin.est["ens"] if twin.est["t"] == log["t"] else []
    acc["se"] += (log["x"] - np.array(log["truthX"])) ** 2
    lo = hi = None
    if len(ens) > 5:
        acc["band"] += 1
        lo = np.array([quant([s["x"][i] for s in ens], 0.05) for i in range(n_st)]); hi = np.array([quant([s["x"][i] for s in ens], 0.95) for i in range(n_st)])
        tx = np.array(log["truthX"]); acc["inside"] += (tx >= lo) & (tx <= hi); acc["half"] += (hi - lo) / 2
        for k in PAR:
            v = [s["theta"][k] for s in ens]
            if quant(v, 0.05) <= log["truthTheta"][k] <= quant(v, 0.95): acc["par_in"][k] += 1
    for k in PAR: acc["par"][k].append((log["theta"][k], log["truthTheta"][k]))
    acc["profile"] = dict(est=log["x"].copy(), truth=np.array(log["truthX"]), lo=lo, hi=hi)
sp3 = sp0 + 1
def change3(col, twin): twin.cfg["sp"] = [sp3, twin.cfg["sp"][1]]
rec3, _ = experiment(BASE, P["case_seeds"]["q3"], change=change3, on_cycle=on_cycle)
has_thermo = {s["stage"] for s in P["sensors"] if s["kind"] == "T"}
rmse_cl = 100 * np.sqrt(acc["se"] / max(1, acc["cycles"])); cover_cl = acc["inside"] / max(1, acc["band"]); half_cl = 100 * acc["half"] / max(1, acc["band"])
trays = range(1, n_st - 1)
grp = lambda idx: dict(n=len(idx), rmse=float(np.sqrt(np.mean(rmse_cl[idx] ** 2))), cover=float(np.mean(cover_cl[idx])), half=float(np.mean(half_cl[idx])))
CL3 = dict(cycles=acc["cycles"], unsensed=grp([i for i in trays if i not in has_thermo]), sensed=grp([i for i in trays if i in has_thermo]), all=grp(list(range(n_st))),
          stage_rmse=rmse_cl.tolist(), stage_cover=cover_cl.tolist(),
          pars=[dict(k=k, est=mean([p[0] for p in acc["par"][k]]), truth=mean([p[1] for p in acc["par"][k]]), cover=acc["par_in"][k] / max(1, acc["band"])) for k in PAR])
print("%d estimates. RMS error of the liquid mole fraction (mol %%): %.2f on the %d trays without a sensor, %.2f on the %d trays with a thermometer, %.2f over all stages" % (
    CL3["cycles"], CL3["unsensed"]["rmse"], CL3["unsensed"]["n"], CL3["sensed"]["rmse"], CL3["sensed"]["n"], CL3["all"]["rmse"]))
print("the true value is inside the 90 %% band in %.0f %% of the cases (all stages)" % (100 * CL3["all"]["cover"]))
for q in CL3["pars"]: print("  %-3s estimate %.3f, plant %.3f, inside the band %.0f %%" % (q["k"], q["est"], q["truth"], 100 * q["cover"]))
RESULTS["Q3 twin loop: number of estimates"] = CL3["cycles"]
for g, lab in (("unsensed", "trays without a sensor"), ("sensed", "trays with a thermometer"), ("all", "all stages")): RESULTS["Q3 twin loop: RMS error, %s, mol %%" % lab] = CL3[g]["rmse"]
RESULTS["Q3 twin loop: share of the true values inside the 90 % band, all stages"] = CL3["all"]["cover"]
for q in CL3["pars"]: RESULTS["Q3 twin loop: mean estimate of %s" % q["k"]] = q["est"]; RESULTS["Q3 twin loop: mean plant value of %s" % q["k"]] = q["truth"]
fig, ax = plt.subplots(1, 2, figsize=(10, 3.4)); st = np.arange(n_st); pf = acc["profile"]
ax[0].bar(st, rmse_cl, color=["C0" if (i in has_thermo or i in (0, n_st - 1)) else "C3" for i in st]); ax[0].set_xlabel("stage (red: tray without a sensor)"); ax[0].set_ylabel("RMS error, mol %")
ax[1].plot(st, 100 * pf["truth"], "ko", label="plant"); ax[1].plot(st, 100 * pf["est"], "C3-", label="estimate")
if pf["lo"] is not None: ax[1].fill_between(st, 100 * pf["lo"], 100 * pf["hi"], color="C3", alpha=0.25, label="90 % band")
ax[1].set_xlabel("stage"); ax[1].set_ylabel("ethanol in the liquid, mol % (last estimate)"); ax[1].legend(); plt.tight_layout(); plt.show()

# %% [markdown]
# ### Reference: the estimation problem (9) in Pyomo, with data from the reduced model
#
# **The experiment.** The "plant" is the reduced model with the exported parameters, following the reference trajectory of
# question 1 for the step of +1.0 % ABV. Measurements are taken from it every 120 s with the noise of the twin's sensors
# (the random numbers were drawn by the twin with its seed, so the two notebooks use the same ones). The analysers give
# a value every 300 s and 600 s; their delays are not modelled. The estimator starts with wrong parameters
# ($\eta$ +3 %, $E$ +15 %, $z_F$ +5 %) and with the steady state that those parameters give. Problem (9) is solved with
# Ipopt on the model (1) to (8).
#
# **How to read the result.** Here the estimator's model is exactly the model that generated the data, so the error
# comes from the noise and the wrong start only, and it is smaller than in the closed loop above. The difference
# between the two is the effect of the mismatch between the reduced model and the plant.

# %%
SENS = P["sensors"]; HW = P["mhe"]["H"]; KW = HW * HOLD
truth = Q1[1.0] if 1.0 in Q1 else Q1[P["steps"][0]]
Xtrue, Rtrue, Qtrue = truth["X"], truth["R"], truth["Q"]
nS = K_RUN // HOLD                                          # number of samples after time zero
dTs = np.array(P["dT_K"]); NOISE = np.array(P["noise"])
def h_true(x, R, Q, s):                                     # what sensor s reads for state x (numbers)
    V = TH["eta"] * Q * 1000 / LAM; D = V / (R + 1)
    if s["kind"] == "T": return bubble(float(x[s["stage"]]))[0] + dTs[s["stage"]] - 273.15
    return {"abvD": abv_table(x[0]), "abvB": abv_table(x[-1]), "flowL": V - D, "flowD": D}[s["kind"]]
# measurements at the samples j = 0..nS (time j*TS); the input acting before sample j is move j-1
meas = np.full((nS + 1, len(SENS)), np.nan)
for j in range(nS + 1):
    mvj = max(0, j - 1)
    for a, s in enumerate(SENS):
        if (j * TS) % max(s["period"], TS) == 0:
            meas[j, a] = h_true(Xtrue[j * HOLD], Rtrue[mvj], Qtrue[mvj], s) + s["noise"] * NOISE[j % len(NOISE)][a]

def mhe_model():
    m = column_model(KW, x0=X0, R=R0, Q=Q0, free_x0=True)
    m.eta.unfix(); m.E.unfix(); m.zF.unfix()
    m.S = pyo.RangeSet(0, len(SENS) - 1); m.W = pyo.RangeSet(0, HW)
    m.ym = pyo.Param(m.W, m.S, mutable=True, initialize=0.0); m.wt = pyo.Param(m.W, m.S, mutable=True, initialize=0.0)
    m.xbar = pyo.Param(m.I, mutable=True, initialize=0.0); m.thbar = pyo.Param(["eta", "E", "zF"], mutable=True, initialize=0.0)
    def h(m, j, a):                                         # measurement functions h_m
        s = SENS[a]; k = j * HOLD; mvk = max(0, j - 1)
        V = m.eta * m.Q[mvk] * 1000.0 / LAM; D = V / (m.R[mvk] + 1.0)
        if s["kind"] == "T": return m.T[s["stage"], k] + float(dTs[s["stage"]]) - 273.15
        return {"abvD": m.abvD[k], "abvB": m.abvB[k], "flowL": V - D, "flowD": D}[s["kind"]]
    ps = P["mhe"]["psig"]
    m.obj = pyo.Objective(expr=sum((m.x[i, 0] - m.xbar[i]) ** 2 for i in m.I) / P["mhe"]["sigX"] ** 2
        + (m.eta - m.thbar["eta"]) ** 2 / ps["eta"] ** 2 + (m.E - m.thbar["E"]) ** 2 / ps["E"] ** 2 + (m.zF - m.thbar["zF"]) ** 2 / ps["zF"] ** 2
        + sum(m.wt[j, a] * (m.ym[j, a] - h(m, j, a)) ** 2 / SENS[a]["sigma"] ** 2 for j in m.W for a in m.S))               # (9)
    return m

th0 = dict(eta=1.03 * TH["eta"], E=1.15 * TH["E"], zF=1.05 * TH["zF"])           # wrong start
xbar, _, _ = steady_state(R=R0, Q=Q0, theta=th0, guess=X0)
thbar = dict(th0); me = mhe_model(); est = []
for c in range(HW, nS + 1):                                # window: samples c-HW .. c
    for j in range(HW + 1):
        for a in range(len(SENS)):
            v = meas[c - HW + j, a]; me.wt[j, a] = 0.0 if np.isnan(v) else 1.0; me.ym[j, a] = 0.0 if np.isnan(v) else float(v)
    for j in range(me.nm): me.R[j].fix(float(Rtrue[c - HW + j])); me.Q[j].fix(float(Qtrue[c - HW + j]))
    for i in me.I: me.xbar[i] = float(xbar[i])
    for k in thbar: me.thbar[k] = thbar[k]
    solve(me)
    Xw = xval(me); thbar = dict(eta=pyo.value(me.eta), E=pyo.value(me.E), zF=pyo.value(me.zF)); xbar = Xw[HOLD]            # arrival cost for the next window
    est.append(dict(t=c * TS / 60.0, x=Xw[-1], truth=Xtrue[c * HOLD], **thbar))
err = np.array([e["x"] - e["truth"] for e in est]); rmse = 100 * np.sqrt(np.mean(err ** 2, axis=0))
has_T = {s["stage"] for s in SENS if s["kind"] == "T"}
unsensed = [i for i in range(1, N + 1) if i not in has_T]; sensed = [i for i in range(1, N + 1) if i in has_T]
rms = lambda idx: float(np.sqrt(np.mean(rmse[idx] ** 2)))
print("estimation cycles:", len(est))
print("RMS error, trays without a sensor: %.3f mol %% | trays with a thermometer: %.3f mol %%" % (rms(unsensed), rms(sensed)))
for k in ("eta", "E", "zF"): print("%-4s start %.4f | mean estimate %.4f | true %.4f" % (k, th0[k], np.mean([e[k] for e in est]), TH[k]))
RESULTS["Q3 reference (data from the reduced model): RMS error, trays without a sensor, mol %"] = rms(unsensed); RESULTS["Q3 reference (data from the reduced model): RMS error, trays with a thermometer, mol %"] = rms(sensed)
for k in ("eta", "E", "zF"): RESULTS["Q3 reference (data from the reduced model): mean estimate of " + k] = float(np.mean([e[k] for e in est]))
fig, ax = plt.subplots(1, 3, figsize=(13, 3.4))
ax[0].bar(range(N + 2), rmse, color=["C3" if i in unsensed else "C0" for i in range(N + 2)]); ax[0].set_xlabel("stage (red: tray without a sensor)"); ax[0].set_ylabel("RMS error, mol %")
ax[1].plot(range(N + 2), 100 * est[-1]["truth"], "ko", label="true"); ax[1].plot(range(N + 2), 100 * est[-1]["x"], "C3-", label="estimate"); ax[1].set_xlabel("stage"); ax[1].set_ylabel("ethanol, mol %"); ax[1].legend()
tt = [e["t"] for e in est]
for k, c in (("eta", "C0"), ("E", "C2")): ax[2].plot(tt, [e[k] for e in est], c, label=k); ax[2].axhline(TH[k], color=c, ls="--", lw=0.7)
ax[2].set_xlabel("minutes"); ax[2].legend(); plt.tight_layout(); plt.show()

# %% [markdown]
# ## 10. Question 4. Can we detect anomalies from the data?
#
# This section uses the data set written by the Case studies page (question 4, the download buttons). Put these files
# in the folder of the notebook:
#
# - the training file: {{train_min}} min of normal operation, one row per minute;
# - the BLIND test file: the test runs without labels;
# - the ground-truth file (JSON): for every run the fault, what was changed, type, magnitude and onset; the data
#   dictionary; the metrics; and the scores of the two detectors of the page.
#
# The file names are in the parameter cell (P["fd"]["files"]). The data are simulated by the twin and are meant for
# comparing anomaly-detection algorithms on the same runs. They are not an established benchmark.
#
# **Detector: PCA monitoring.** This is linear algebra, so plain numpy is used and no optimizer is needed. The columns
# ({{nsens}} sensors as delivered to the control system and the two commanded inputs) are standardised with the training
# mean and standard deviation, $z$. With $\Lambda_a$ the $a$ largest eigenvalues of the correlation matrix of the
# training data and $P_a$ their eigenvectors:
#
# $$T^2 = z^\top P_a \Lambda_a^{-1} P_a^\top z,\qquad \text{SPE} = \lVert (I - P_aP_a^\top)\,z\rVert^2 \tag{13}$$
#
# $a$ is the smallest number of components that explains the stated share of the variance. The limit of each statistic
# is its {{conf}} % quantile on the training run. A row is in alarm when $T^2$ or SPE has been above its limit in {{consecutive}}
# consecutive rows. A second detector uses the column mhe_fit (cost per measurement of the twin's MHE) with the same rule.
#
# **Metrics.** Detection rate: share of the faults with an alarm after the onset. Detection delay: minutes from the
# onset to the first alarm. False-alarm rate: share of fault-free test rows (the normal test run and the rows up to
# each onset) in alarm.
#
# **How to read the result.** The detector sees only the blind file. The ground-truth file is used afterwards to
# score it, and the scores are compared with those that the twin computed for the same files. To test another
# algorithm, replace the function `statistics` and keep the scoring.

# %%
FDP = P["fd"]; FILES = FDP["files"]
if not all(os.path.exists(FILES[k]) for k in ("train", "blind", "truth")):
    print("Data files not found. Download them from the Case studies page (question 4) into this folder:", [FILES[k] for k in ("train", "blind", "truth")])
else:
    def load(name):
        with open(name) as fh: head = fh.readline().strip().split(",")
        return head, np.loadtxt(name, delimiter=",", skiprows=1)
    head, TR = load(FILES["train"]); _, TE = load(FILES["blind"])
    cols = [i for i, h in enumerate(head) if h not in ("run", "time_min", "mhe_fit")]; ifit = head.index("mhe_fit")
    mu = TR[:, cols].mean(axis=0); sd = TR[:, cols].std(axis=0, ddof=1); Z = (TR[:, cols] - mu) / sd
    lam, vec = np.linalg.eigh(Z.T @ Z / (len(Z) - 1)); order = np.argsort(lam)[::-1]; lam, vec = lam[order], vec[:, order]
    a = int(np.searchsorted(np.cumsum(lam) / lam.sum(), FDP["varExplained"] - 1e-12) + 1); Pa, La = vec[:, :a], lam[:a]
    def statistics(X):                                        # (13)
        z = (X[:, cols] - mu) / sd; t = z @ Pa
        return np.sum(t ** 2 / La, axis=1), np.sum((z - t @ Pa.T) ** 2, axis=1), X[:, ifit]
    lim = [np.quantile(s, FDP["conf"]) for s in statistics(TR)]
    print("components kept: %d of %d (%.1f %% of the variance) | limits: T2 %.3f, SPE %.3f, MHE fit %.4f" % (a, len(cols), 100 * La.sum() / lam.sum(), *lim))
    def alarm(over, n=FDP["consecutive"]):
        return np.array([i >= n - 1 and over[i - n + 1:i + 1].all() for i in range(len(over))])
    with open(FILES["truth"]) as fh: GT = json.load(fh)
    truth_runs = {r["run"]: r for r in GT["runs"]}
    score = {k: dict(det=0, delays=[], fa=0, normal=0) for k in ("pca", "mhe_fit")}; nF = 0
    runs = sorted(set(TE[:, 0].astype(int)))
    fig, axs = plt.subplots(2, math.ceil(len(runs) / 2), figsize=(14, 5), sharey=True); axs = axs.ravel()
    print("%-4s %-32s %-22s %-22s" % ("run", "fault (from the ground-truth file)", "PCA", "MHE fit statistic"))
    for n, r in enumerate(runs):
        X = TE[TE[:, 0] == r]; t = X[:, 1]; t2, spe, fit = statistics(X); g = truth_runs[r]; onset = g["onset_min"]
        al = {"pca": alarm((t2 > lim[0]) | (spe > lim[1])), "mhe_fit": alarm(fit > lim[2])}
        active = (t > onset) if onset is not None else np.zeros(len(t), bool); nF += onset is not None; txt = []
        for k in al:
            score[k]["normal"] += int((~active).sum()); score[k]["fa"] += int(al[k][~active].sum())
            hit = t[active & al[k]]
            if onset is None: txt.append("false alarm" if al[k].any() else "no alarm")
            elif len(hit): score[k]["det"] += 1; score[k]["delays"].append(hit[0] - onset); txt.append("detected after %.0f min" % (hit[0] - onset))
            else: txt.append("NOT detected")
        print("%-4d %-32s %-22s %-22s" % (r, g["fault_name"], *txt))
        axs[n].semilogy(t, t2 / lim[0], label="T2 / limit"); axs[n].semilogy(t, spe / lim[1], label="SPE / limit"); axs[n].semilogy(t, fit / lim[2], label="MHE fit / limit"); axs[n].axhline(1, color="k", ls="--", lw=0.7)
        if onset is not None: axs[n].axvline(onset, color="gray", ls=":")
        axs[n].set_title("run %d: %s" % (r, g["fault_name"]), fontsize=8); axs[n].set_xlabel("minutes")
    axs[0].legend(fontsize=7); plt.tight_layout(); plt.show()
    print()
    for k in score:
        s = score[k]; b = GT["baseline"][k]; delay = float(np.mean(s["delays"])) if s["delays"] else float("nan")
        print("%-8s detection rate %.3f (twin %.3f) | mean delay %.2f min (twin %s) | false-alarm rate %.4f (twin %.4f)" % (k, s["det"] / nF, b["rate"], delay, b["delay"], s["fa"] / s["normal"], b["far"]))
        RESULTS["Q4 %s detection rate" % k] = s["det"] / nF; RESULTS["Q4 %s mean delay, min" % k] = delay; RESULTS["Q4 %s false-alarm rate" % k] = s["fa"] / s["normal"]

# %% [markdown]
# ## 11. Summary of the numbers computed in this notebook
#
# The numbers are also written to a JSON file, with all the closed-loop quantities of Sections 7 to 9.

# %%
for k, v in RESULTS.items(): print("%-76s %s" % (k, "not within the run" if v is None else "%.4f" % v))
no_rec = lambda runs: [{k: v for k, v in q.items() if k != "rec"} for q in runs]
with open("results_pyomo.json", "w") as fh: json.dump(dict(RESULTS, **{"closed loop, all numbers": dict(q1=no_rec(CL1), q2=no_rec(CL2), q3=CL3)}), fh, indent=1)

# %% [markdown]
# ## 12. Assumptions, and what this notebook does not reproduce
#
# - **Plant model.** Section 3 is the plant model of the twin with its default settings. Not included: the twin's
#   optional PI temperature loops (they are off when the MPC is in control), the fault and scenario switches of the
#   live twin, and quantities that the twin computes only for its displays (froth height, downcomer backup).
# - **Information flow.** Section 5.3 covers the default settings of the twin: no random failures of the estimator or of
#   the controller, delay compensation on. The measurement faults of question 4 are not coded here; that question uses
#   the files written by the twin.
# - **Parameters.** All values come from the parameter cell written by the twin. In the *Reference* parts, $\eta$, $E$
#   and $z_F$ of the reduced model are the MHE estimates at the twin's baseline, not values of the plant model.
# - **Agreement with the twin.** The closed loop of Sections 6 to 9 follows the twin statement by statement and uses the
#   same random numbers. It is not identical to the last digit, because elementary functions round differently between
#   languages and the closed loop carries the differences forward.
# - **Reference parts.** Implicit Euler with a 60 s step and Ipopt, instead of explicit Euler with 2 to 4 s steps and
#   the twin's own solvers; a polynomial fit of the density table inside the optimizer (reported ABV values use the
#   table); the limits on $D$, $V$ and $B$ of Section 4.2 are not needed at these conditions and are left out. One
#   optimal-control problem with a perfect model and full knowledge of the state and of the feed; estimation with data
#   generated by the reduced model.
# - **Question 4** uses the data files written by the twin and reproduces its scores.
# - **Visualization.** The 3D rendering of the twin is not reproduced.
# - Nothing here was fitted to data from a real column.
