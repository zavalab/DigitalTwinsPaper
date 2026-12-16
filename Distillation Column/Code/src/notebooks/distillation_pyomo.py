# %% [markdown]
# # Distillation column digital twin: model and case studies in Pyomo
#
# This notebook was exported from the Case studies page of the distillation column digital twin. It contains the
# reduced column model that the twin's estimator and controller use, written in Pyomo, with the parameter values of
# the twin at the time of export, and the four questions of the Case studies page.
#
# **What the twin is.** An off-line digital twin of a pilot-scale ethanol-water tray column. In the twin, a detailed
# dynamic model plays the plant; sensors, a network, a moving horizon estimator (MHE) and a model predictive
# controller (MPC) run around it. It is not connected to a real column.
#
# **The five elements of a digital twin, and where they are in this notebook**
#
# | Element | In the twin | In this notebook |
# |---|---|---|
# | **Data** | 11 sensors with sampling period, delay and noise; a network; a historian | Section 2 (sensor list and noise from the twin); synthetic measurements in Section 7; the fault data set written by the twin in Section 8 |
# | **Physics** | Plant: detailed tray-by-tray model with hydraulics and energy balances. Estimator and controller: a reduced model | Section 3: the reduced model, equations (1) to (8). The detailed plant model is not reproduced |
# | **Decisions** | MPC moves reflux ratio and reboiler duty every 120 s | Sections 5 and 6: optimal control with the same objective, limits and move size as the MPC, equations (9) and (10) |
# | **Visualization** | 3D column driven by the model, with five views | Plots of the trajectories only. The 3D rendering is not reproduced |
# | **Inference** | MHE estimates all tray compositions and three parameters; anomaly detection from data | Section 7: moving horizon estimation, equation (11). Section 8: PCA monitoring, equation (12) |
#
# **What to expect when comparing with the twin.** The Case studies page runs the whole closed loop on the detailed
# plant model, with sensor delays, noise and an estimator that does not know the plant exactly. Sections 5 to 7 use
# the reduced model as both plant and model, so their numbers are not the same as those on the page; each section
# says what differs. Section 8 uses the data files written by the twin and reproduces the numbers of the page.
#
# **Requirements.** Python 3 with pyomo, numpy and matplotlib, and the solver Ipopt on the path
# (for example from conda-forge). Section 8 needs only numpy and the files downloaded from the page.

# %%
import json, math, os, shutil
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
# The next cell was written by the twin. It holds the values that the twin itself uses: column size, holdups, feed,
# thermodynamic constants, sensors, and the settings of the MHE and the MPC. Nothing below is typed by hand again.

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
# The twin has 11 sensors. Each has a sampling period, an internal delay and Gaussian noise. The estimator weights
# each measurement by the standard deviation $\sigma_m$ that it assumes for it. The table below is read from the twin.

# %%
print(f"{'tag':8s} {'measures':28s} {'period s':>9s} {'delay s':>8s} {'noise sd':>9s} {'sigma (MHE)':>12s}")
for s in P["sensors"]:
    print(f"{s['tag']:8s} {s['name']:28s} {s['period']:9.0f} {s['delay']:8.0f} {s['noise']:9.4f} {s['sigma']:12.4f}")

# %% [markdown]
# ## 3. Physics: the reduced column model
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
# **Murphree efficiency.** The reboiler is an equilibrium stage.
#
# $$y_i = y_{i+1} + E\,[\,y^*(x_i) - y_{i+1}\,],\quad i=1,\dots,N;\qquad y_{N+1} = y^*(x_{N+1}) \tag{3}$$
#
# **Vapour-liquid equilibrium** at the top pressure $P$ (Pa), modified Raoult's law with NRTL activity coefficients
# (1 = ethanol, 2 = water). $T_i$ is the bubble temperature (K).
#
# $$x_i\gamma_1 P^{sat}_1(T_i) + (1-x_i)\gamma_2 P^{sat}_2(T_i) = P,\qquad y^*(x_i) = \frac{x_i\gamma_1 P^{sat}_1(T_i)}{P} \tag{4}$$
# $$\ln\gamma_1 = x_2^2\left[\tau_{21}\left(\frac{G_{21}}{x_1+x_2G_{21}}\right)^2+\frac{\tau_{12}G_{12}}{(x_2+x_1G_{12})^2}\right],\quad
# \ln\gamma_2 = x_1^2\left[\tau_{12}\left(\frac{G_{12}}{x_2+x_1G_{12}}\right)^2+\frac{\tau_{21}G_{21}}{(x_1+x_2G_{21})^2}\right]$$
# $$\tau_{ij} = a_{ij} + b_{ij}/T,\qquad G_{ij} = \exp(-\alpha\,\tau_{ij})$$
#
# **Vapour pressure**, Antoine equation with $T$ in K and the result in Pa:
#
# $$\log_{10}\frac{P^{sat}_j}{133.322\ \text{Pa}} = A_j - \frac{B_j}{T - 273.15 + C_j} \tag{5}$$
#
# The NRTL parameters are the Aspen Plus VLE-IG values and the Antoine constants are in mmHg and degrees Celsius, as in the twin.
#
# **Outputs.** Product strength in % alcohol by volume at 20 °C, from the mass fraction $w$ and the density of the
# mixture $\rho_{20}(w)$ (kg/m³); 789.3 kg/m³ is the density of ethanol. The twin interpolates a density table; here a
# polynomial is fitted to the same table so that the function is smooth for the optimizer.
#
# $$w = \frac{x\,M_1}{x\,M_1+(1-x)\,M_2},\qquad \text{ABV}(x) = 100\,\frac{w\,\rho_{20}(w)}{789.3} \tag{6}$$
#
# **Temperature sensors** read the bubble temperature plus an offset $\Delta T_i$ for the pressure drop down the column:
#
# $$T^{meas}_i = T_i + \Delta T_i - 273.15\quad [^\circ\text{C}] \tag{7}$$
#
# **Time discretization.** Implicit Euler with step $h$ = 60 s (the twin uses explicit Euler with 2 to 4 s steps):
#
# $$M_i\,\frac{x_{i,k}-x_{i,k-1}}{h} = \text{right-hand side of (2) at } k \tag{8}$$
#
# What the reduced model leaves out, compared with the plant model of the twin: tray hydraulics (weeping, flooding),
# varying holdups, energy balances and heat losses, tray-by-tray efficiencies, the condenser and the steam-valve lag.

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
# ## 4. Baseline: the operating point at the set-points
#
# The twin starts every case study from a column that the MPC has held at the set-points for 8 h. Here the same
# point is found directly: the steady state of equations (1) to (6) for which the distillate and the bottoms are at
# their set-points. The two unknown inputs are $R$ and $Q$. If the baseline duty is below the lower limit of the MPC,
# the optimal-control problems below use the baseline value as the lower limit instead, so that the baseline is allowed.

# %%
SP = P["sp"]
X0, R0, Q0 = steady_state(sp=SP)
print("baseline: R = %.3f, Q = %.3f kW" % (R0, Q0))
print("distillate %.2f %% ABV, bottoms %.4f %% ABV" % (abv_table(X0[0]), abv_table(X0[-1])))
RESULTS["baseline R"] = R0; RESULTS["baseline Q kW"] = Q0
fig, ax = plt.subplots(1, 2, figsize=(9, 3.2))
ax[0].plot(range(N + 2), 100 * X0, "o-"); ax[0].set_xlabel("stage (0 = reflux drum)"); ax[0].set_ylabel("ethanol in the liquid, mol %")
ax[1].plot(range(1, N + 2), [bubble(float(v))[0] - 273.15 for v in X0[1:]], "o-"); ax[1].set_xlabel("stage"); ax[1].set_ylabel("bubble temperature, °C")
plt.tight_layout(); plt.show()

# %% [markdown]
# ## 5. Question 1. How long does it take to make a set-point change in the distillate purity?
#
# **Decisions.** The MPC of the twin minimises, every 120 s and over a horizon of $P_h$ samples, the deviation of the
# two controlled outputs $c_1$ = distillate ABV and $c_2 = \log_{10}$(bottoms ABV) from their set-points, plus a penalty on
# input moves, subject to limits on the inputs and on the size of each move. Here the same objective is minimised once
# over the whole run of {{run_min}} min, with a new move $u_m=(R_m,Q_m)$ every 120 s and the reduced model as the plant:
#
# $$\min_{u_0,\dots,u_{n-1}}\ \sum_{k}\frac{h}{T_s}\sum_{j=1}^{2}\frac{w_j}{P_h}\left(c_{j,k}-c_j^{sp}\right)^2+\sum_{m}\sum_{j=1}^{2} r_j\,(u_{j,m}-u_{j,m-1})^2 \tag{9}$$
# $$u^{min}\le u_m\le u^{max},\qquad |u_m-u_{m-1}|\le \Delta u^{max},\qquad u_{-1}=\text{baseline inputs} \tag{10}$$
#
# subject to the model (1) to (8). $w$, $r$, the limits and $\Delta u^{max}$ are those of the twin; $Q$ is in kW in (9) and (10).
#
# **Criterion.** The time after which the distillate stays within ±{{band}} % ABV of the new set-point until the end of the run.
#
# **How to read the result.** The times are not expected to equal those of the Case studies page, and they can be
# longer or shorter. Three things differ. (i) The plant: here the reduced model, in the twin the detailed model. (ii) The
# starting point: here the distillate starts exactly at its set-point; the twin's baseline is where its MPC holds the
# detailed plant, which is not exactly on the set-point, so a small step can start close to the edge of the band.
# (iii) The controller: here one problem is solved for the whole run with the state known exactly; the twin solves a
# new problem every 120 s over the next 80 min, from an estimate, with analysers that report 4 to 7 min late. What can
# be compared is the order of magnitude, the size of the input moves, and which limit becomes active. If a step is not
# completed, look at the inputs: a limit is active.

# %%
MPCP = P["mpc"]; BAND = P["band"]; RUN_MIN = P["run_min"]; K_RUN = int(RUN_MIN * 60 / H_STEP)
tmin = np.arange(K_RUN + 1) * H_STEP / 60.0

def optimal_control(sp, x0=X0, zF=None, u_prev=(R0, Q0)):
    m = column_model(K_RUN, x0=x0, R=u_prev[0], Q=u_prev[1], zF=zF, free_inputs=True)
    m.Q.setlb(min(MPCP["umin"][1], u_prev[1])); m.R.setlb(min(MPCP["umin"][0], u_prev[0]))      # the baseline itself must be allowed
    cD, cB = sp[0], math.log10(sp[1])
    track = sum((H_STEP / TS) * (MPCP["w"][0] / MPCP["P"] * (m.abvD[k] - cD) ** 2 + MPCP["w"][1] / MPCP["P"] * (pyo.log10(m.abvB[k]) - cB) ** 2) for k in m.K1)
    dR = lambda j: m.R[j] - (m.R[j - 1] if j > 0 else u_prev[0]); dQ = lambda j: m.Q[j] - (m.Q[j - 1] if j > 0 else u_prev[1])
    m.obj = pyo.Objective(expr=track + sum(MPCP["r"][0] * dR(j) ** 2 + MPCP["r"][1] * dQ(j) ** 2 for j in m.MV))           # (9)
    m.rateR = pyo.Constraint(m.MV, rule=lambda m, j: (-MPCP["dumax"][0], dR(j), MPCP["dumax"][0]))                        # (10)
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
    RESULTS["Q1 settle min, step %+.1f" % step] = Q1[step]["settle"]
ax[0].set_ylabel("distillate, % ABV"); ax[1].set_ylabel("reflux ratio"); ax[2].set_ylabel("reboiler duty, kW"); ax[0].legend(title="step, % ABV")
for a in ax: a.set_xlabel("minutes after the change")
plt.tight_layout(); plt.show()

# %% [markdown]
# ## 6. Question 2. What happens when the feed gets weaker and nobody measures it?
#
# The feed mole fraction $z_F$ drops by {{feed_drop}} (mole fraction) at time zero. Two runs with the model (1) to (8):
#
# 1. **Inputs held fixed** at the baseline values. This is a simulation: all inputs are given and the equations are solved.
# 2. **Inputs re-optimised** with the objective (9) and the limits (10), for the unchanged set-points.
#
# **Criterion.** Largest deviation of the distillate from its set-point, time outside ±{{band}} % ABV, and the value at the end.
#
# **How to read the result.** Run 2 assumes that the controller knows the new feed composition at once. In the twin
# nothing measures the feed: the MHE has to infer it from the other sensors, which takes time, so the deviation on the
# Case studies page is larger than here. Run 1 can be compared with the twin's run with fixed inputs; the two differ
# because the models differ (reduced model here, detailed plant in the twin) and because the fixed inputs are the
# baseline inputs of each model, which are not the same.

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
RESULTS["Q2 fixed inputs: distillate at the end, % ABV"] = Q2["inputs held fixed"]["Dend"]
RESULTS["Q2 controlled: largest deviation, % ABV"] = Q2["inputs re-optimised"]["dev"]
RESULTS["Q2 controlled: reflux ratio at the end"] = Q2["inputs re-optimised"]["R1"]

# %% [markdown]
# ## 7. Question 3. How well can the compositions that no sensor measures be estimated?
#
# **Inference.** The MHE of the twin estimates the composition on every stage at the start of a window of $H$ samples,
# $x_s$, and three parameters $\theta=(\eta,E,z_F)$, from the measurements $y_{m,j}$ in the window:
#
# $$\min_{x_s,\theta}\ \frac{\lVert x_s-\bar x_s\rVert^2}{\sigma_x^2}+\sum_{p}\frac{(\theta_p-\bar\theta_p)^2}{\sigma_p^2}+\sum_{j=0}^{H}\sum_{m\in\mathcal A_j}\frac{\left(y_{m,j}-h_m(x_j,u_j,\theta)\right)^2}{\sigma_m^2} \tag{11}$$
#
# subject to the model (1) to (8) inside the window, $0\le x_s\le 1$ and bounds on $\theta$. The measurement functions
# $h_m$ are: tray temperatures (7); the two analysers, ABV of the distillate and of the bottoms (6); the reflux flow $L$
# and the distillate flow $D$ (1). $\mathcal A_j$ is the set of sensors with a sample at time $j$. $\bar x_s,\bar\theta$ are the
# previous solution moved one sample forward (arrival cost). $\sigma_x$, $\sigma_p$, $\sigma_m$, $H$ and the bounds are those of the twin.
#
# **The experiment here.** The "plant" is the reduced model with the exported parameters, following the trajectory of
# question 1 for the step of +1.0 % ABV. Measurements are taken from it every 120 s with the noise of the twin's sensors
# (the random numbers were drawn by the twin with its seed, so the two notebooks use the same ones). The analysers give
# a value every 300 s and 600 s; their delays are not modelled. The estimator starts with wrong parameters
# ($\eta$ +3 %, $E$ +15 %, $z_F$ +5 %) and with the steady state that those parameters give.
#
# **Criterion.** Root-mean-square difference between the estimated and the true mole fraction on each stage, over all
# estimation cycles, in mol %; and the estimated parameters against the true ones.
#
# **How to read the result.** Here the estimator's model is exactly the model that generated the data, so the error
# comes from the noise and the wrong start only. In the twin the data come from the detailed plant model, and the
# difference between the two models adds an error that does not average out; the errors on the Case studies page are
# therefore larger. This notebook does not compute the 90 % band of the estimate that the page reports.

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
        + sum(m.wt[j, a] * (m.ym[j, a] - h(m, j, a)) ** 2 / SENS[a]["sigma"] ** 2 for j in m.W for a in m.S))               # (11)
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
RESULTS["Q3 RMS error, trays without a sensor, mol %"] = rms(unsensed); RESULTS["Q3 RMS error, trays with a thermometer, mol %"] = rms(sensed)
for k in ("eta", "E", "zF"): RESULTS["Q3 mean estimate of " + k] = float(np.mean([e[k] for e in est]))
fig, ax = plt.subplots(1, 3, figsize=(13, 3.4))
ax[0].bar(range(N + 2), rmse, color=["C3" if i in unsensed else "C0" for i in range(N + 2)]); ax[0].set_xlabel("stage (red: tray without a sensor)"); ax[0].set_ylabel("RMS error, mol %")
ax[1].plot(range(N + 2), 100 * est[-1]["truth"], "ko", label="true"); ax[1].plot(range(N + 2), 100 * est[-1]["x"], "C3-", label="estimate"); ax[1].set_xlabel("stage"); ax[1].set_ylabel("ethanol, mol %"); ax[1].legend()
tt = [e["t"] for e in est]
for k, c in (("eta", "C0"), ("E", "C2")): ax[2].plot(tt, [e[k] for e in est], c, label=k); ax[2].axhline(TH[k], color=c, ls="--", lw=0.7)
ax[2].set_xlabel("minutes"); ax[2].legend(); plt.tight_layout(); plt.show()

# %% [markdown]
# ## 8. Question 4. Can we detect anomalies from the data?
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
# (11 sensors as delivered to the control system and the two commanded inputs) are standardised with the training
# mean and standard deviation, $z$. With $\Lambda_a$ the $a$ largest eigenvalues of the correlation matrix of the
# training data and $P_a$ their eigenvectors:
#
# $$T^2 = z^\top P_a \Lambda_a^{-1} P_a^\top z,\qquad \text{SPE} = \lVert (I - P_aP_a^\top)\,z\rVert^2 \tag{12}$$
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
    def statistics(X):                                        # (12)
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
# ## 9. Summary of the numbers computed in this notebook

# %%
for k, v in RESULTS.items(): print("%-55s %s" % (k, "not within the run" if v is None else "%.4f" % v))
with open("results_pyomo.json", "w") as fh: json.dump(RESULTS, fh, indent=1)

# %% [markdown]
# ## 10. Assumptions, and what this notebook does not reproduce
#
# - **Model.** The reduced model of Section 3 is the model inside the twin's estimator and controller, not the plant
#   model of the twin. The plant model (hydraulics, energy balances, varying holdups, tray-by-tray efficiencies,
#   condenser, steam-valve lag) is not in this notebook.
# - **Parameters.** All values come from the parameter cell written by the twin. $\eta$, $E$ and $z_F$ are the MHE
#   estimates at the twin's baseline (8 h with the MPC in control), not the values of the plant model.
# - **Numerics.** Implicit Euler with a 60 s step and Ipopt, instead of explicit Euler with 2 to 4 s steps and the
#   twin's own solvers. The ABV function uses a polynomial fit of the density table inside the optimizer; reported
#   ABV values use the table.
# - **Flow limits.** The twin limits $D$ to 98 % of the feed and keeps $V$ and $B$ non-negative; these safeguards are not
#   needed at the conditions used here and are left out.
# - **Questions 1 and 2** are solved as one optimal-control problem with a perfect model and full knowledge of the
#   state and of the feed. The twin runs a receding-horizon MPC with move blocking, an estimator, sensor delays and
#   noise, on the detailed plant. The numbers are therefore not expected to match; each section says what differs.
# - **Question 3** uses data generated by the reduced model. The 90 % band of the estimate is not computed here.
# - **Question 4** uses the data files written by the twin and reproduces its scores.
# - **Visualization.** The 3D rendering of the twin is not reproduced.
# - Nothing here was fitted to data from a real column.
