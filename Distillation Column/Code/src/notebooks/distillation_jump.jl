# %% [markdown]
# # Distillation column digital twin: models and case studies in JuMP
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
# | **Decisions** | MPC moves reflux ratio and reboiler duty every 120 s | Section 5.2: the MPC of the twin, equations (10) and (11). Sections 7 and 8: the closed loop, and optimal control in JuMP as a reference, equation (12) |
# | **Visualization** | 3D column driven by the model, with five views | Plots of the trajectories only. The 3D rendering is not reproduced |
# | **Inference** | MHE estimates all tray compositions and three parameters; anomaly detection from data | Section 5.1: the MHE of the twin, equation (9). Section 9: its accuracy on the plant, and the same problem in JuMP. Section 10: PCA monitoring, equation (13) |
#
# **Two kinds of code.** (i) The plant model, the estimator, the controller and the information flow are written in
# plain Julia, line by line as in the twin, because the twin solves them with its own integrator and its own solvers and
# the aim is to reproduce what the twin does. (ii) The reduced model is also written in JuMP and solved with Ipopt, to
# state the estimation and control problems in a modelling language and to give a reference with a perfect model.
#
# **What to expect when comparing with the twin.** Sections 6 to 9 run the same closed loop as the Case studies page
# (plant = detailed model; estimator and controller = the twin's MHE and MPC on the reduced model; same sampling,
# delays, noise and random seed). Their numbers should agree with the page to four significant digits or better; they are not
# identical to the last digit because the elementary functions (exp, log, powers) of JavaScript and Julia round differently in the
# last bit, and the closed loop carries these differences forward. The parts marked *Reference* use the reduced model as both plant and
# model, so their numbers are not those of the page; each says what differs. Section 10 uses the data files written by
# the twin and reproduces the numbers of the page.
#
# **Run time.** About 4 min on a laptop, most of it compilation and the JuMP parts; the closed loop of Sections 6 to 9 takes about 20 s.
#
# **Requirements.** Julia with the packages JuMP, Ipopt, Plots and JSON (the others used are standard libraries). The closed loop of Sections 3 and 5 to 9 needs only the standard libraries and Plots; Section 10 needs only the standard libraries, JSON and the files downloaded from the page.

# %%
using JuMP, Ipopt, LinearAlgebra, Statistics, DelimitedFiles, Printf
import JSON
using Plots

function solve!(m)
    optimize!(m)
    @assert termination_status(m) in (LOCALLY_SOLVED, ALMOST_LOCALLY_SOLVED) string(termination_status(m))
    return m
end
RESULTS = Pair{String,Any}[]     # numbers collected for the summary at the end

# %% [markdown]
# ## 1. Parameters exported from the twin
#
# The next cell was written by the twin. It holds the values that the twin itself uses: column geometry, operating
# conditions, holdups, feed, thermodynamic constants, sensors, the settings of the information flow, of the MHE and of
# the MPC, and the seeds of the random numbers. Nothing below is typed by hand again, except the coefficients of the
# physical-property correlations in Section 3, which are checked against values computed by the twin.

# %%
P = __PARAMS_JULIA__
N = P["N"]; f_tray = P["feed_tray"]                    # number of trays; feed tray (1 = top)
Mh = Float64.(P["holdup_mol"])                         # molar holdup of stage i is Mh[i+1]: reflux drum, trays 1..N, reboiler
F = P["F_mol_s"]; P_top = P["P_top_Pa"]; LAM = P["lambda_J_mol"]
TH = P["theta"]                                        # eta, E, zF
println("stages: ", N + 2, " | feed tray: ", f_tray, " | feed: ", round(1000 * F, digits=2), " mmol/s")
println("parameters: eta = ", TH["eta"], ", E = ", TH["E"], ", zF = ", TH["zF"], " | ", P["theta_source"])
println("set-points: ", P["sp"], " % ABV (distillate, bottoms)")

# %% [markdown]
# ## 2. Data: the sensors
#
# The twin has {{nsens}} sensors. Each has a sampling period, an internal delay and Gaussian noise. The estimator weights
# each measurement by the standard deviation $\sigma_m$ that it assumes for it. The table below is read from the twin.

# %%
@printf("%-8s %-28s %9s %8s %9s %12s\n", "tag", "measures", "period s", "delay s", "noise sd", "sigma (MHE)")
for s in P["sensors"]
    @printf("%-8s %-28s %9.0f %8.0f %9.4f %12.4f\n", s["tag"], s["name"], s["period"], s["delay"], s["noise"], s["sigma"])
end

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
const TP = let c = P["comp"], a = P["nrtl"], f = Float64
    (MW1=f(c[1]["MW"]), MW2=f(c[2]["MW"]), Cp1=f(c[1]["CpL"]), Cp2=f(c[2]["CpL"]),
     A=(f(c[1]["antoine"]["A"]), f(c[2]["antoine"]["A"])), B=(f(c[1]["antoine"]["B"]), f(c[2]["antoine"]["B"])), C=(f(c[1]["antoine"]["C"]), f(c[2]["antoine"]["C"])),
     Tc=(f(c[1]["Tc"]), f(c[2]["Tc"])), Tb=(f(c[1]["Tb"]), f(c[2]["Tb"])), dH=(f(c[1]["dHvapTb"]), f(c[2]["dHvapTb"])),
     a12=f(a["a12"]), b12=f(a["b12"]), a21=f(a["a21"]), b21=f(a["b21"]), alpha=f(a["alpha"]),
     R=f(P["R_gas"]), Tref=f(P["T_ref"]), rho20=Float64[r[2] for r in P["rho20_table"]], lam=f(P["lambda_J_mol"]), dTdP=f(P["dTdP"]))
end
const GRAV = 9.80665
Psat(i, T) = 10.0^(TP.A[i] - TP.B[i] / (T - 273.15 + TP.C[i])) * 133.322368        # (P5) Antoine, Pa; 1 = ethanol, 2 = water
function dlnPsat(i, T)
    tc = T - 273.15 + TP.C[i]; return log(10.0) * TP.B[i] / (tc * tc)
end
function gamma12(x1, T)                                    # (P6) NRTL
    x2 = 1 - x1; t12 = TP.a12 + TP.b12 / T; t21 = TP.a21 + TP.b21 / T
    G12 = exp(-TP.alpha * t12); G21 = exp(-TP.alpha * t21)
    d1 = x1 + x2 * G21; d2 = x2 + x1 * G12
    return exp(x2 * x2 * (t21 * (G21 / d1)^2 + t12 * G12 / (d2 * d2))), exp(x1 * x1 * (t12 * (G12 / d2)^2 + t21 * G21 / (d1 * d1)))
end
function bubble_T(x1, Pr, T=360.0)                         # (P4) bubble point by Newton iteration; returns T and y*
    for _ in 1:50
        g1, g2 = gamma12(x1, T); p1 = x1 * g1 * Psat(1, T); p2 = (1 - x1) * g2 * Psat(2, T)
        step = (p1 + p2 - Pr) / (p1 * dlnPsat(1, T) + p2 * dlnPsat(2, T))
        T -= clamp(step, -20.0, 20.0)
        abs(step) < 1e-7 && break
    end
    g1, g2 = gamma12(x1, T); p1 = x1 * g1 * Psat(1, T); p2 = (1 - x1) * g2 * Psat(2, T)
    return T, p1 / (p1 + p2)
end
function gE_RT(x1, T)
    g1, g2 = gamma12(x1, T); return x1 * log(g1) + (1 - x1) * log(g2)
end
function h_excess(x1, T)                                   # (P9) excess enthalpy from the Gibbs-Helmholtz relation
    (x1 <= 0 || x1 >= 1) && return 0.0
    return -TP.R * T * T * ((gE_RT(x1, T + 0.01) - gE_RT(x1, T - 0.01)) / (2 * 0.01))
end
h_liq(x1, T) = (x1 * TP.Cp1 + (1 - x1) * TP.Cp2) * (T - TP.Tref) + h_excess(x1, T)                       # (P9)
dh_vap(i, T) = TP.dH[i] * max(0.0, (TP.Tc[i] - T) / (TP.Tc[i] - TP.Tb[i]))^0.38
h_vap(y1, T) = y1 * (TP.Cp1 * (T - TP.Tref) + dh_vap(1, T)) + (1 - y1) * (TP.Cp2 * (T - TP.Tref) + dh_vap(2, T))   # (P9)
molw(x1) = x1 * TP.MW1 + (1 - x1) * TP.MW2
# Physical properties. The coefficients of these correlations are part of the model and are written out here;
# the next cell checks them against values computed by the twin.
function rho_L(x1, T)                                      # liquid density, kg/m3 (ideal mixing of molar volumes)
    r1 = 806.4 - 0.85 * (T - 273.15); r2 = 1000 - 0.0178 * abs(T - 277.15)^1.7
    return molw(x1) / (x1 * TP.MW1 / r1 + (1 - x1) * TP.MW2 / r2)
end
rho_V(y1, T, Pr) = Pr * molw(y1) / (TP.R * T)              # ideal gas
mu_L(x1, T) = exp(x1 * log(1e-3 * exp(-5.641 + 1702.0 / T)) + (1 - x1) * log(1e-3 * exp(-6.023 + 1761.0 / T)) + x1 * (1 - x1) * 1.9)   # liquid viscosity, Pa s (Grunberg-Nissan)
function sigma_L(x1, T)                                    # surface tension, N/m
    sw = (75.83 - 0.1477 * (T - 273.15)) * 1e-3; se = (24.05 - 0.0832 * (T - 273.15)) * 1e-3
    return se + (sw - se) * (1 - x1)^6
end
function rel_vol(x1, T)
    g1, g2 = gamma12(x1, T); return (g1 * Psat(1, T)) / (g2 * Psat(2, T))
end
function abv_of(x1)                                        # % alcohol by volume at 20 C, with the density table of the twin
    m1 = x1 * TP.MW1; w = m1 / (m1 + (1 - x1) * TP.MW2); tab = TP.rho20
    t = min(1.0, max(0.0, w)) / 0.05; k = min(length(tab) - 2, floor(Int, t)); f = t - k
    return 100 * w * (tab[k+1] + f * (tab[k+2] - tab[k+1])) / 789.30
end

# %%
# check of the property functions against values computed by the twin at export
worst = 0.0
for c in P["checks"]
    mine = Dict("bubbleT" => bubble_T(c["x"], c["P"])[1], "ystar" => bubble_T(c["x"], c["P"])[2], "hLiq" => h_liq(c["x"], c["T"]), "hVap" => h_vap(c["x"], c["T"]), "rhoL" => rho_L(c["x"], c["T"]),
        "rhoV" => rho_V(c["x"], c["T"], c["P"]), "muL" => mu_L(c["x"], c["T"]), "sigmaL" => sigma_L(c["x"], c["T"]), "relVol" => rel_vol(c["x"], c["T"]), "abv" => abv_of(c["x"]))
    global worst = max(worst, maximum(abs(v - c[k]) / abs(c[k]) for (k, v) in mine))
end
@printf("largest relative difference to the twin's property values: %.1e\n", worst)
@assert worst < 1e-9

# %% [markdown]
# The column: (P1) to (P3), (P7), (P8) and (P10) to (P18). The geometry, the operating conditions and the controller
# settings are read from the parameter cell.

# %%
numdict(d) = Dict{String,Float64}(k => v for (k, v) in d if v isa Real && !(v isa Bool))
# Detailed plant model: (P1) to (P3), (P7), (P8) and (P10) to (P18). Stage 0 = condenser and reflux splitter, 1..N = trays, N+1 = reboiler;
# stage i is element i+1 of every vector.
mutable struct Plant
    geo::Dict{String,Float64}; op::Dict{String,Float64}; hl::Dict{String,Float64}; lvl::Dict{String,Float64}; insulated::Bool; fixedE::Bool
    N::Int; An::Float64; Aa::Float64; Ah::Float64; lw::Float64; wallA::Float64; t::Float64; nStep::Int
    x::Vector{Float64}; T::Vector{Float64}; Pr::Vector{Float64}; M::Vector{Float64}; y::Vector{Float64}; ystar::Vector{Float64}; h::Vector{Float64}; H::Vector{Float64}
    dhdx::Vector{Float64}; dxdt::Vector{Float64}; dhdt::Vector{Float64}; L::Vector{Float64}; V::Vector{Float64}; E::Vector{Float64}; Qloss::Vector{Float64}
    rhoL::Vector{Float64}; MWL::Vector{Float64}; hcl::Vector{Float64}; how::Vector{Float64}; dM::Vector{Float64}; dMx::Vector{Float64}
    levelInt::Float64; level::Float64; B::Float64; D::Float64; vent::Float64; Vc::Float64; subcool::Float64; Qc::Float64; Qr::Float64; F::Float64; hF::Float64; zF::Float64
    twin::Any
end
function Plant(cfg)
    z = zeros(0)
    p = Plant(numdict(cfg["geometry"]), numdict(cfg["operation"]), numdict(cfg["heatLoss"]), numdict(cfg["control"]["level"]), cfg["operation"]["insulated"], cfg["operation"]["efficiencyMode"] == "fixed",
        cfg["geometry"]["nTrays"], 0, 0, 0, 0, 0, 0, 0, z, z, z, z, z, z, z, z, z, z, z, z, z, z, z, z, z, z, z, z, z, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, nothing)
    @assert all(cfg["control"][k]["mode"] == "manual" for k in ("tray", "top"))    # the optional PI temperature loops are not coded here
    reset!(p); return p
end
function reset!(p::Plant)
    G, op = p.geo, p.op
    A = pi * G["diameter"]^2 / 4; Ad = G["downcomerAreaFrac"] * A
    lo, hi = 0.0, pi / 2                                   # weir length: chord of the downcomer segment
    for _ in 1:60
        m = 0.5 * (lo + hi)
        if (m - sin(m) * cos(m)) / pi < G["downcomerAreaFrac"]; lo = m; else; hi = m; end
    end
    p.An = A - Ad; p.Aa = A - 2 * Ad; p.Ah = G["holeAreaFrac"] * (A - 2 * Ad); p.lw = G["diameter"] * sin(0.5 * (lo + hi))
    p.wallA = pi * G["diameter"] * G["traySpacing"]
    N = p.N; n = N + 2; z = op["feedX"]; p.t = 0.0; p.nStep = 0
    Tb = bubble_T(z, op["topPressure"])[1]
    p.x = fill(z, n); p.T = fill(Tb, n); p.Pr = fill(op["topPressure"], n); p.M = zeros(n)
    for v in (:y, :ystar, :h, :H, :dhdx, :dxdt, :dhdt, :L, :V, :Qloss, :rhoL, :MWL, :hcl, :how, :dM, :dMx); setfield!(p, v, zeros(n)); end
    p.E = fill(0.6, n); p.levelInt = 0.0
    for i in 1:N; p.M[i+1] = p.Aa * (G["weirHeight"] + 0.0006) * rho_L(z, p.T[i+1]) / molw(z); end     # trays filled just over the weir
    p.M[1] = 1.0
    p.M[n] = G["reboilerVolume"] * op["reboilerLevelSP"] * rho_L(z, p.T[n]) / molw(z)
    p.B = 0.0; p.D = 0.0; p.vent = 0.0; p.subcool = op["refluxSubcool"]; p.Qc = 0.0; p.Qr = op["reboilerDuty"]
    for _ in 1:5; update_algebraic!(p, 0.0); end
    p.twin === nothing || reset!(p.twin)
    return p
end
function feed_state(p::Plant)                              # (P16) feed flow (mol/s), enthalpy and composition
    op = p.op; ft = Int(op["feedTray"]); Pf = p.Pr[ft+1]
    Tbub = bubble_T(op["feedX"], Pf != 0 ? Pf : op["topPressure"])[1]
    rho = rho_L(op["feedX"], min(op["feedT"], 293.15 + 5))
    F = op["feedFlowLph"] / 1000 / 3600 * rho / molw(op["feedX"])
    return F, h_liq(op["feedX"], min(op["feedT"], Tbub)), op["feedX"]
end
function update_algebraic!(p::Plant, dt)
    N, G, op, HL = p.N, p.geo, p.op, p.hl; n = N + 2; reb = N + 2
    x, T, Pr, M, h, H, L, V, y = p.x, p.T, p.Pr, p.M, p.h, p.H, p.L, p.V, p.y
    for i in 1:n                                           # (P4), (P9) phase equilibrium and liquid enthalpy on every stage
        T[i], p.ystar[i] = bubble_T(x[i], Pr[i], T[i]); h[i] = h_liq(x[i], T[i])
    end
    h[1] = h_liq(x[1], T[1] - p.subcool)                   # the reflux leaves the splitter subcooled
    if p.nStep % 20 == 0                                   # slope of the saturated-liquid enthalpy, refreshed every 20 steps
        for i in 1:n
            xa = max(0.0, x[i] - 1e-4); xb = min(1.0, x[i] + 1e-4)
            ta = bubble_T(xa, Pr[i], T[i])[1]; tb = bubble_T(xb, Pr[i], T[i])[1]
            p.dhdx[i] = (h_liq(xb, tb) - h_liq(xa, ta)) / (xb - xa)
        end
    end
    p.nStep += 1
    for i in 1:n; p.dhdt[i] = p.dhdx[i] * p.dxdt[i]; end
    for i in 2:N+1                                         # (P10) liquid over the weir, Francis formula
        rho = rho_L(x[i], T[i]); MW = molw(x[i]); hcl = M[i] * MW / rho / p.Aa; how = max(0.0, hcl - G["weirHeight"])
        Q = 1.84 * p.lw * how^1.5; L[i] = Q * rho / MW
        p.rhoL[i] = rho; p.MWL[i] = MW; p.hcl[i] = hcl; p.how[i] = how
    end
    hw = p.insulated ? HL["hInsulated"] : HL["hBare"]; wallA = get(HL, "wallAreaPerTray", p.wallA)     # (P17) heat losses
    for i in 2:N+1; p.Qloss[i] = hw * wallA * (T[i] - op["ambientT"]); end
    p.Qloss[reb] = get(HL, "rebUA", (p.insulated ? 1.5 : 10) * 0.12) * (T[reb] - op["ambientT"])
    lc = p.lvl                                             # (P14) reboiler level and its PI loop
    p.level = M[reb] * molw(x[reb]) / rho_L(x[reb], T[reb]) / G["reboilerVolume"]
    e = p.level - op["reboilerLevelSP"]
    if dt > 0; p.levelInt = clamp(p.levelInt + e * dt, -2000, 2000); end
    p.B = clamp(lc["Kc"] * (e + p.levelInt / lc["tauI"]) + get(lc, "bias", 0.05), 0, get(lc, "Bmax", 0.5))
    if p.level < 0.05; p.B = 0.0; end
    y[reb] = p.ystar[reb]                                  # (P7) Murphree efficiency, bottom-up
    for i in N+1:-1:2; y[i] = y[i+1] + p.E[i] * (p.ystar[i] - y[i+1]); end
    for i in 2:reb; H[i] = h_vap(y[i], T[i]); end
    p.F, p.hF, p.zF = feed_state(p)
    p.Qr = op["reboilerDuty"]; ft = Int(op["feedTray"]) + 1
    V[reb] = max(0.0, (L[N+1] * (h[N+1] - h[reb]) + p.Qr - p.Qloss[reb] - M[reb] * p.dhdt[reb]) / (H[reb] - h[reb]))     # (P14), (P3) energy balances give the vapour flows, bottom-up
    for i in N+1:-1:2
        Fi = i == ft ? p.F : 0.0
        num = V[i+1] * (H[i+1] - h[i]) + L[i-1] * (h[i-1] - h[i]) + Fi * (p.hF - h[i]) - p.Qloss[i] - M[i] * p.dhdt[i]
        V[i] = max(0.0, num / (H[i] - h[i]))
    end
    condenser!(p); hydraulics!(p)
end
function condenser!(p::Plant)                              # (P15) total condenser with a limited duty, and the reflux splitter
    op = p.op; V1, y1 = p.V[2], p.y[2]
    Tb = bubble_T(y1, op["topPressure"], p.T[2])[1]; Hv = p.H[2]
    Ccw = op["coolingWaterLpm"] / 60 * 4180
    eps = Ccw > 0 ? 1 - exp(-op["condenserUA"] / Ccw) : 0.0
    Qavail = eps * Ccw * max(0.0, Tb - op["coolingWaterT"])
    Qsat = V1 * (Hv - h_liq(y1, Tb)); Trefl = Tb - op["refluxSubcool"]; Qfull = V1 * (Hv - h_liq(y1, Trefl))
    Vc, vent = V1, 0.0
    if Qavail >= Qfull
        Qc = Qfull
    elseif Qavail >= Qsat
        Trefl = Tb - (Qavail - Qsat) / max(1e-9, V1 * (y1 * TP.Cp1 + (1 - y1) * TP.Cp2)); Qc = Qavail
    else
        Vc = Qsat > 0 ? V1 * Qavail / Qsat : 0.0; vent = V1 - Vc; Trefl = Tb; Qc = Qavail
    end
    p.Qc, p.vent, p.Vc = Qc, vent, Vc
    out = p.M[1] / 15.0; R = op["refluxRatio"]             # the condensate drains with a time constant of 15 s
    p.L[1] = out * R / (R + 1); p.D = out / (R + 1)
    p.subcool = max(0.0, Tb - Trefl)
end
function hydraulics!(p::Plant)                             # (P11) pressure drop, (P12), (P13) operating limits, (P8) tray efficiency
    N, G, op = p.N, p.geo, p.op; Pr, x, T = p.Pr, p.x, p.T
    Pr[1] = op["topPressure"]; Pr[2] = op["topPressure"]
    for i in 2:N+1
        Vup, yv, Tv = p.V[i+1], p.y[i+1], T[i+1]
        rhoV = rho_V(yv, Tv, Pr[i+1] != 0 ? Pr[i+1] : Pr[i]); MWV = molw(yv); Qv = Vup * MWV / rhoV
        uh = Qv / p.Ah; uN = Qv / p.An; rhoL = p.rhoL[i]; sigma = sigma_L(x[i], T[i])
        hd = (uh * uh / (2 * GRAV)) * (rhoV / rhoL) / (G["orificeCoeff"]^2)
        ht = hd + p.hcl[i] + 4 * sigma / (rhoL * GRAV * G["holeDiameter"]); dP = rhoL * GRAV * ht
        Lmass = p.L[i] * p.MWL[i]; Vmass = Vup * MWV
        FLV = Vmass > 1e-9 ? (Lmass / Vmass) * sqrt(rhoV / rhoL) : 0.0
        Csb = 0.0105 + 0.1496 * G["traySpacing"]^0.755 * exp(-1.463 * max(FLV, 1e-4)^0.842)
        uFlood = get(G, "floodFactor", 1.0) * Csb * clamp(5 * G["holeAreaFrac"] + 0.5, 0.6, 1.0) * 1.0 * (sigma / 0.020)^0.2 * sqrt((rhoL - rhoV) / rhoV)
        flood = uN / uFlood
        hmm = (G["weirHeight"] + p.how[i]) * 1000
        uhMin = ((31.3 - 3.5 * exp(-hmm / 30)) - 0.90 * (25.4 - G["holeDiameter"] * 1000)) / sqrt(rhoV)
        weep = uh < uhMin ? clamp((uhMin - uh) / uhMin, 0, 1) : 0.0
        psi = clamp(0.4 * flood^5 * (0.05 / max(FLV, 0.005))^0.4, 0, 0.6)
        E0 = p.fixedE ? op["murphreeFixed"] : clamp(0.492 * (rel_vol(x[i], T[i]) * (mu_L(x[i], T[i]) * 1000))^-0.245, 0.2, 0.95)
        E = E0 / (1 + E0 * psi / (1 - psi)); E *= (1 - 0.85 * weep)
        if flood > 1; E *= clamp(1 - (flood - 1) * 3, 0.05, 1); end
        if Vup < 1e-6; E = 0.0; end
        p.E[i] = clamp(E, 0, 1)
        Pr[i+1] = Pr[i] + dP
    end
end
function step!(p::Plant, dt)                               # (P1), (P2) total and component balances; (P18) explicit Euler
    N = p.N; reb = N + 2; x, M, L, V, y, dM, dMx = p.x, p.M, p.L, p.V, p.y, p.dM, p.dMx
    update_algebraic!(p, dt); ft = Int(p.op["feedTray"]) + 1
    dM[1] = p.Vc - L[1] - p.D; dMx[1] = p.Vc * y[2] - (L[1] + p.D) * x[1]
    for i in 2:N+1
        Fi = i == ft ? p.F : 0.0
        dM[i] = L[i-1] + V[i+1] + Fi - L[i] - V[i]
        dMx[i] = L[i-1] * x[i-1] + V[i+1] * y[i+1] + Fi * p.zF - L[i] * x[i] - V[i] * y[i]
    end
    dM[reb] = L[N+1] - V[reb] - p.B; dMx[reb] = L[N+1] * x[N+1] - V[reb] * y[reb] - p.B * x[reb]
    for i in 1:reb
        Mx = M[i] * x[i] + dMx[i] * dt; M[i] = max(1e-4, M[i] + dM[i] * dt)
        xn = clamp(Mx / M[i], 0.0, 1.0); p.dxdt[i] = (xn - x[i]) / dt; x[i] = xn
    end
    p.t += dt
end
function advance!(p::Plant, seconds, dt_max=0.1)
    rem = seconds
    while rem > 1e-9
        dt = min(dt_max, rem); step!(p, dt); rem -= dt
        p.twin === nothing || on_step!(p.twin)
    end
end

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
# JuMP model a polynomial is fitted to the same table so that the function is smooth for the optimizer.
#
# $$w = \frac{x\,M_1}{x\,M_1+(1-x)\,M_2},\qquad \text{ABV}(x) = 100\,\frac{w\,\rho_{20}(w)}{789.3} \tag{6}$$
#
# **Temperature sensors** read the bubble temperature plus an offset $\Delta T_i$ for the pressure drop down the column:
#
# $$T^{meas}_i = T_i + \Delta T_i - 273.15\quad [^\circ\text{C}] \tag{7}$$
#
# **Time discretization.** Two versions are used in this notebook. The twin integrates (2) with explicit Euler, with a
# step of 2 s in the estimator and 4 s in the controller, and reads $y^*$ and $T$ from tables of 801 points computed from
# (4) and (5); this version is in Section 4.2 and is the one used in the closed loop. The JuMP model of Section 4.1 uses
# implicit Euler with a step $h$ = 60 s and the equations (4) and (5) themselves:
#
# $$M_i\,\frac{x_{i,k}-x_{i,k-1}}{h} = \text{right-hand side of (2) at } k \tag{8}$$
#
# What the reduced model leaves out, compared with the plant model of Section 3: tray hydraulics (weeping, flooding),
# varying holdups, energy balances and heat losses, tray-by-tray efficiencies, the condenser and the steam-valve lag.
#
# ### 4.1 The reduced model in JuMP

# %%
# thermodynamic functions, written once and used both with numbers and inside JuMP expressions
ANT = P["antoine"]; NR = P["nrtl"]; MW1, MW2 = P["MW_kg_mol"]; RHO_ETH = P["rho_ethanol"]
psat(j, T) = 133.322368 * exp(log(10.0) * (ANT[j]["A"] - ANT[j]["B"] / (T - 273.15 + ANT[j]["C"])))      # (5)
function gammas(x, T)                                    # NRTL
    x2 = 1 - x; t12 = NR["a12"] + NR["b12"] / T; t21 = NR["a21"] + NR["b21"] / T
    G12 = exp(-NR["alpha"] * t12); G21 = exp(-NR["alpha"] * t21)
    d1 = x + x2 * G21; d2 = x2 + x * G12
    g1 = exp(x2^2 * (t21 * (G21 / d1)^2 + t12 * G12 / d2^2))
    g2 = exp(x^2 * (t12 * (G12 / d2)^2 + t21 * G21 / d1^2))
    return g1, g2
end
function bubble(x; T=360.0)                              # numeric solution of (4), used for initial guesses and plots
    res(T) = (g = gammas(x, T); x * g[1] * psat(1, T) + (1 - x) * g[2] * psat(2, T) - P_top)
    for _ in 1:60
        fT = res(T); step = fT / ((res(T + 1e-3) - fT) / 1e-3); T -= clamp(step, -20.0, 20.0)
        abs(step) < 1e-9 && break
    end
    g1, _ = gammas(x, T)
    return T, x * g1 * psat(1, T) / P_top
end
polyval(c, w) = foldl((acc, ci) -> acc * w + ci, c; init=0.0)
function abv(x)                                          # (6); works with numbers and with JuMP expressions
    w = x * MW1 / (x * MW1 + (1 - x) * MW2)
    rho = 0.0
    for c in RHO_C; rho = rho * w + c; end
    return 100 * w * rho / RHO_ETH
end
function interp(w, xs, ys)
    w <= xs[1] && return ys[1]; w >= xs[end] && return ys[end]
    i = searchsortedlast(xs, w); return ys[i] + (ys[i+1] - ys[i]) * (w - xs[i]) / (xs[i+1] - xs[i])
end
function abv_table(x)                                    # the twin's own interpolation, for comparison
    w = x * MW1 / (x * MW1 + (1 - x) * MW2)
    return 100 * w * interp(w, wtab, rtab) / RHO_ETH
end

# %%
# density polynomial for (6), fitted to the table of the twin
tab = reduce(vcat, permutedims.(P["rho20_table"])); wtab = Float64.(tab[:, 1]); rtab = Float64.(tab[:, 2])
RHO_C = [w^p for w in wtab, p in 6:-1:0] \ rtab
xs = range(0, 0.9, length=181)
@printf("largest error of the density polynomial on the table: %.2f kg/m3\n", maximum(abs.(polyval.(Ref(RHO_C), wtab) .- rtab)))
@printf("largest difference between the polynomial and the table in ABV(x), 0 <= x <= 0.9: %.3f %% ABV\n", maximum(abs.(abv.(xs) .- abv_table.(xs))))

# %%
H_STEP = 60.0                                            # s, time step h of (8)
TS = P["Ts"]                                             # s, control interval of the twin
HOLD = round(Int, TS / H_STEP)                           # time steps per control move
MPCP = P["mpc"]

"""Reduced column model on K time steps of H_STEP seconds: equations (1) to (8).
x0: initial compositions (fixed unless free_x0). R, Q: one value per control move (Q in kW) or scalars.
zF: feed mole fraction per time step (vector, entry k+1 for step k) or nothing for theta["zF"]."""
function column_model(K; x0=nothing, R=6.0, Q=10.0, theta=TH, zF=nothing, free_inputs=false, free_x0=false, free_theta=false)
    nm = max(1, ceil(Int, K / HOLD))
    xg = x0 === nothing ? collect(range(0.65, 0.001, length=N + 2)) : Float64.(x0)
    Tg = [bubble(v) for v in xg]
    Rv = R isa Number ? fill(float(R), nm) : Float64.(R); Qv = Q isa Number ? fill(float(Q), nm) : Float64.(Q)
    m = Model(Ipopt.Optimizer); set_silent(m); set_optimizer_attribute(m, "max_iter", 3000); set_optimizer_attribute(m, "tol", 1e-8)
    @variable(m, 1e-9 <= x[i=0:N+1, k=0:K] <= 1.0, start = xg[i+1])
    @variable(m, 330.0 <= T[i=1:N+1, k=0:K] <= 380.0, start = Tg[i+1][1])
    @variable(m, 0.0 <= y[i=1:N+1, k=0:K] <= 1.0, start = Tg[i+1][2])
    @variable(m, Rm[j=0:nm-1], start = Rv[j+1]); @variable(m, Qm[j=0:nm-1], start = Qv[j+1])     # Qm in kW
    if free_inputs
        set_lower_bound.(Rm, MPCP["umin"][1]); set_upper_bound.(Rm, MPCP["umax"][1]); set_lower_bound.(Qm, MPCP["umin"][2]); set_upper_bound.(Qm, MPCP["umax"][2])
    else
        for j in 0:nm-1; fix(Rm[j], Rv[j+1]); fix(Qm[j], Qv[j+1]); end
    end
    @variable(m, eta, start = theta["eta"]); @variable(m, E, start = theta["E"]); @variable(m, zFv, start = theta["zF"])
    if free_theta
        pb = P["mhe"]["pbox"]
        for (v, k) in ((eta, "eta"), (E, "E"), (zFv, "zF")); set_lower_bound(v, pb[k][1]); set_upper_bound(v, pb[k][2]); end
    else
        fix(eta, theta["eta"]); fix(E, theta["E"]); fix(zFv, theta["zF"])
    end
    zFk(k) = zF === nothing ? zFv : zF[k+1]
    mv(k) = min(nm - 1, max(0, (k - 1) ÷ HOLD))                           # control move that acts during time step k
    # (1) flows
    @expression(m, V[k=0:K], eta * Qm[mv(k)] * 1000.0 / LAM)
    @expression(m, D[k=0:K], V[k] / (Rm[mv(k)] + 1.0))
    @expression(m, L[k=0:K], V[k] - D[k])
    # (4), (5) bubble point and equilibrium vapour
    ystar(i, k) = (g = gammas(x[i, k], T[i, k]); x[i, k] * g[1] * psat(1, T[i, k]) / P_top)
    @constraint(m, bubblepoint[i=1:N+1, k=0:K], (x[i, k] * gammas(x[i, k], T[i, k])[1] * psat(1, T[i, k]) + (1 - x[i, k]) * gammas(x[i, k], T[i, k])[2] * psat(2, T[i, k])) / P_top == 1.0)
    # (3) Murphree efficiency
    @constraint(m, [k=0:K], y[N+1, k] == ystar(N + 1, k))
    @constraint(m, murphree[i=1:N, k=0:K], y[i, k] == y[i+1, k] + E * (ystar(i, k) - y[i+1, k]))
    # (2), (8) balances, implicit Euler
    @constraint(m, [k=1:K], Mh[1] * (x[0, k] - x[0, k-1]) / H_STEP == V[k] * (y[1, k] - x[0, k]))
    for i in 1:N, k in 1:K
        Lin = i <= f_tray ? L[k] : L[k] + F; Lout = i < f_tray ? L[k] : L[k] + F
        feed = i == f_tray ? F * zFk(k) : 0.0
        @constraint(m, Mh[i+1] * (x[i, k] - x[i, k-1]) / H_STEP == Lin * x[i-1, k] + V[k] * y[i+1, k] - Lout * x[i, k] - V[k] * y[i, k] + feed)
    end
    @constraint(m, [k=1:K], Mh[N+2] * (x[N+1, k] - x[N+1, k-1]) / H_STEP == (L[k] + F) * x[N, k] - V[k] * y[N+1, k] - (F - D[k]) * x[N+1, k])
    if !free_x0
        for i in 0:N+1; fix(x[i, 0], xg[i+1]; force=true); end
    end
    @expression(m, abvD[k=0:K], abv(x[0, k]))                             # (6)
    @expression(m, abvB[k=0:K], abv(x[N+1, k]))
    return m
end
xval(m) = [value(m[:x][i, k]) for k in axes(m[:x], 2), i in 0:N+1]         # matrix [time step + 1, stage + 1]
moves(m) = (value.(m[:Rm]).data, value.(m[:Qm]).data)
log10e(v) = log(v) / log(10.0)

"""Steady state of the model. With sp = (distillate, bottoms) in % ABV, R and Q are found so that both are met."""
function steady_state(; R=5.0, Q=9.0, theta=TH, sp=nothing, guess=nothing)
    if sp !== nothing && guess === nothing; guess, _, _ = steady_state(R=5.0, Q=9.0, theta=theta); end      # a first profile to start from
    m = column_model(1; x0=guess, R=R, Q=Q, theta=theta, free_x0=true)
    @constraint(m, [i=0:N+1], m[:x][i, 1] == m[:x][i, 0])
    if sp !== nothing
        unfix(m[:Rm][0]); unfix(m[:Qm][0]); set_lower_bound(m[:Rm][0], 0.2); set_upper_bound(m[:Rm][0], MPCP["umax"][1]); set_lower_bound(m[:Qm][0], 1.0); set_upper_bound(m[:Qm][0], MPCP["umax"][2])
        @constraint(m, m[:abvD][1] == sp[1]); @constraint(m, log10e(m[:abvB][1]) == log10(sp[2]))
    end
    solve!(m)
    return xval(m)[2, :], value(m[:Rm][0]), value(m[:Qm][0])
end

# %% [markdown]
# ### 4.2 The reduced model as the twin integrates it
#
# Equations (1) to (3), (6) and (7) with explicit Euler and the equilibrium tables. The constant holdups $M_i$ and the
# offsets $\Delta T_i$ are taken from the plant at start-up, as the twin does. The twin limits $D$ to 98 % of the feed and
# keeps $V$ and $B$ non-negative; these safeguards are included.

# %%
# Model inside the estimator and the controller: (1) to (3), (6) and (7), integrated with explicit Euler.
struct ReducedModel
    N::Int; f::Int; ty::Vector{Float64}; tT::Vector{Float64}; M::Vector{Float64}; dT::Vector{Float64}
end
const NG = 801
function ReducedModel(p::Plant)
    N = p.N; ty = zeros(NG); tT = zeros(NG); Tg = 373.0    # equilibrium tables y*(x) and T_bub(x) at the top pressure
    for k in 1:NG
        Tg, yk = bubble_T((k - 1) / (NG - 1), p.op["topPressure"], Tg); ty[k] = yk; tT[k] = Tg
    end
    tray = 0.0
    for i in 2:N+1; tray += p.M[i]; end                    # constant holdups, taken from the plant at start-up
    tray /= N
    return ReducedModel(N, Int(p.op["feedTray"]), ty, tT, vcat(max(0.5, p.M[1]), fill(tray, N), p.M[N+2]), [TP.dTdP * (v - p.Pr[1]) for v in p.Pr])
end
function tab_interp(tab, x)
    s = min(max(x, 0.0), 1.0) * (NG - 1); i = min(NG - 2, floor(Int, s)); f = s - i
    return tab[i+1] + f * (tab[i+2] - tab[i+1])
end
function rm_flows(R, Q, F, eta)                            # (1); Q in W
    V = max(1e-4, (eta * Q) / TP.lam); D = min(V / (R + 1), 0.98 * max(F, 1e-6)); L = V - D
    return V, D, L, L + F, max(0.0, F - D)
end
"""Integrate (2) with (3) over `seconds` with the inputs held; the state x is overwritten."""
function rm_simulate!(m::ReducedModel, x, R, Q, F, eta, E, zF, seconds, h=2.0)
    N, f, M = m.N, m.f, m.M; n = N + 2; V, D, L, Ls, B = rm_flows(R, Q, F, eta); y = zeros(n); dx = zeros(n); t = 0.0
    while t < seconds - 1e-9
        dt = min(h, seconds - t)
        y[n] = tab_interp(m.ty, x[n])
        for i in N:-1:1; yn = y[i+2]; y[i+1] = yn + E * (tab_interp(m.ty, x[i+1]) - yn); end           # (3) tray efficiency, bottom-up
        dx[1] = (V * (y[2] - x[1])) / M[1]                                                             # (2) condenser and reflux drum
        for i in 1:N
            s = (i <= f ? L : Ls) * x[i] + V * y[i+2] - (i < f ? L : Ls) * x[i+1] - V * y[i+1]         # (2) trays
            if i == f; s += F * zF; end
            dx[i+1] = s / M[i+1]
        end
        dx[n] = (Ls * x[N+1] - V * y[n] - B * x[n]) / M[n]                                             # (2) reboiler
        for i in 1:n; x[i] = min(1.0, max(0.0, x[i] + dt * dx[i])); end
        t += dt
    end
    return x
end
rm_simulate(m::ReducedModel, x0, R, Q, F, eta, E, zF, seconds, h=2.0) = rm_simulate!(m, copy(x0), R, Q, F, eta, E, zF, seconds, h)
function rm_measure(m::ReducedModel, x, R, Q, F, eta, kind::String, stage::Int)                       # what a sensor would read for the state x
    if kind == "T"; return tab_interp(m.tT, x[stage+1]) + m.dT[stage+1] - 273.15; end                  # (7)
    if kind == "abvD"; return abv_of(x[1]); end
    if kind == "abvB"; return abv_of(x[m.N+2]); end
    V, D, L, Ls, B = rm_flows(R, Q, F, eta)
    return kind == "flowL" ? L : D
end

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
mutable struct Mulberry; a::UInt32; end                    # the seeded generator used by the Case studies page (mulberry32)
function next!(g::Mulberry)
    g.a += 0x6D2B79F5; a = g.a
    t = (a ⊻ (a >> 15)) * (0x00000001 | a); t = (t + (t ⊻ (t >> 7)) * (0x0000003d | t)) ⊻ t
    return Float64(t ⊻ (t >> 14)) / 4294967296
end
const GEN = Ref(Mulberry(0))                               # the generator in use; every run sets its own
rnd() = next!(GEN[])
function gauss2()                                          # standard normal number, as drawn by the sensors
    u = 0.0; v = 0.0
    while u == 0; u = rnd(); end
    while v == 0; v = rnd(); end
    return sqrt(-2 * log(u)) * cos(2 * pi * v)
end
function gauss1()                                          # as drawn by the estimator for its posterior samples
    u = 0.0
    while u == 0; u = rnd(); end
    return sqrt(-2 * log(u)) * cos(2 * pi * rnd())
end
function chol_lower(A)
    n = size(A, 1); Lc = zeros(n, n)
    for i in 1:n, j in 1:i
        s = A[i, j]
        for k in 1:j-1; s -= Lc[i, k] * Lc[j, k]; end
        if i == j
            s > 0 || return nothing
            Lc[i, i] = sqrt(s)
        else
            Lc[i, j] = s / Lc[j, j]
        end
    end
    return Lc
end
function solve_sym(A, b)
    Lc = chol_lower(A); Lc === nothing && return nothing
    n = length(b); yv = zeros(n); xv = zeros(n)
    for i in 1:n
        s = b[i]
        for k in 1:i-1; s -= Lc[i, k] * yv[k]; end
        yv[i] = s / Lc[i, i]
    end
    for i in n:-1:1
        s = yv[i]
        for k in i+1:n; s -= Lc[k, i] * xv[k]; end
        xv[i] = s / Lc[i, i]
    end
    return xv
end
const Theta = NTuple{3,Float64}                            # (eta, E, zF)
mutable struct Sensor; id::String; kind::String; stage::Int; period::Float64; delay::Float64; noise::Float64; sigma::Float64; next::Float64; end
struct Window; times::Vector{Float64}; u::Vector{NTuple{2,Float64}}; meas::Vector{Dict{String,Float64}}; sensors::Vector{Sensor}; F::Float64; end
# Moving horizon estimator: problem (9), solved as in the twin (single shooting, Gauss-Newton with
# Levenberg-Marquardt damping, finite-difference Jacobian, bounds by clipping).
mutable struct MHE; m::ReducedModel; H::Int; sigX::Float64; maxIt::Int; psig::Theta; lo::Theta; hi::Theta; px::Vector{Float64}; pth::Theta; end
function MHE(m::ReducedModel)
    c = P["mhe"]; k = ("eta", "E", "zF"); f = Float64
    return MHE(m, c["H"], c["sigX"], P["mhe_maxIt"], Tuple(f(c["psig"][s]) for s in k), Tuple(f(c["pbox"][s][1]) for s in k), Tuple(f(c["pbox"][s][2]) for s in k), zeros(m.N + 2), (0.0, 0.0, 0.0))
end
# residual vector for the decision vector z = (x at the window start, eta, E, zF), and the state at the end of the window
function mhe_resid(e::MHE, win::Window, zPrior, wsc, ym, has, z)
    m = e.m; n = m.N + 2; nt = length(win.times); ns = length(win.sensors); eta, E, zF = z[n+1], z[n+2], z[n+3]
    r = zeros(n + 3 + nt * ns); x = z[1:n]
    for i in 1:n+3; r[i] = (z[i] - zPrior[i]) / wsc[i]; end
    for j in 1:nt
        if j > 1; rm_simulate!(m, x, win.u[j-1][1], win.u[j-1][2], win.F, eta, E, zF, win.times[j] - win.times[j-1]); end
        u = win.u[min(j, nt - 1)]
        for (a, s) in enumerate(win.sensors)
            if has[j, a]; r[n+3+(j-1)*ns+a] = (ym[j, a] - rm_measure(m, x, u[1], u[2], win.F, eta, s.kind, s.stage)) / s.sigma; end
        end
    end
    return r, x
end
function mhe_clamp!(e::MHE, z)
    n = length(z) - 3
    for i in 1:n; z[i] = min(1.0, max(0.0, z[i])); end
    for i in 1:3; z[n+i] = min(e.hi[i], max(e.lo[i], z[n+i])); end
    return z
end
function mhe_jac(e::MHE, win, zPrior, wsc, ym, has, z, r)   # row c: derivative of the residuals with respect to z_c
    nv = length(z); n = nv - 3; J = zeros(nv, length(r))
    for c in 1:nv
        hc = c <= n ? 1e-4 : 1e-3; zp = copy(z); zp[c] += hc
        J[c, :] .= (mhe_resid(e, win, zPrior, wsc, ym, has, zp)[1] .- r) ./ hc
    end
    return J
end
ssq(r) = (s = 0.0; for v in r; s += v * v; end; s)
function mhe_solve!(e::MHE, win::Window)
    m = e.m; n = m.N + 2; nt = length(win.times); nv = n + 3; ns = length(win.sensors)
    zPrior = vcat(e.px, collect(e.pth)); z = copy(zPrior)
    ym = zeros(nt, ns); has = falses(nt, ns)
    for j in 1:nt, (a, s) in enumerate(win.sensors)
        if haskey(win.meas[j], s.id); ym[j, a] = win.meas[j][s.id]; has[j, a] = true; end
    end
    wsc = vcat(fill(e.sigX, n), collect(e.psig))
    r, xEnd = mhe_resid(e, win, zPrior, wsc, ym, has, z); f = ssq(r); f0 = f; lam = 1e-2; it = 0; conv = false
    while it < e.maxIt && !conv
        J = mhe_jac(e, win, zPrior, wsc, ym, has, z, r); A = J * J'; g = J * r
        improved = false; tries = 0
        while tries < 6 && !improved
            tries += 1
            Ad = copy(A)
            for i in 1:nv; Ad[i, i] += lam * (A[i, i] + 1e-9); end
            d = solve_sym(Ad, -g)
            if d === nothing; lam *= 10; continue; end
            zn = mhe_clamp!(e, z .+ d); rn, xn = mhe_resid(e, win, zPrior, wsc, ym, has, zn); fn = ssq(rn)
            if fn < f
                z, r, xEnd = zn, rn, xn; df = f - fn; f = fn; lam = max(1e-6, lam / 5); improved = true
                if df < 1e-6 * f0; conv = true; end
            else
                lam *= 10
            end
        end
        it += 1
        if !improved; conv = true; break; end
    end
    ok = isfinite(f) && all(isfinite, r); theta = (z[n+1], z[n+2], z[n+3])
    if ok                                                  # arrival cost of the next window: the window start moved one sample forward
        e.px = rm_simulate(m, z[1:n], win.u[1][1], win.u[1][2], win.F, theta..., win.times[2] - win.times[1]); e.pth = theta
    end
    ens = Tuple{Vector{Float64},Theta}[]
    if ok                                                  # 40 draws from the Gaussian approximation of the posterior
        J = mhe_jac(e, win, zPrior, wsc, ym, has, z, r); A = J * J'
        for i in 1:nv; A[i, i] += 1e-9; end
        Lc = chol_lower(A)
        if Lc !== nothing
            for q in 1:40
                d = zeros(nv)
                for i in nv:-1:1
                    s = gauss1()
                    for k in i+1:nv; s -= Lc[k, i] * d[k]; end
                    d[i] = s / Lc[i, i]
                end
                zq = mhe_clamp!(e, z .+ d)
                push!(ens, (mhe_resid(e, win, zPrior, wsc, ym, has, zq)[2], (zq[n+1], zq[n+2], zq[n+3])))
            end
        end
    end
    return (ok=ok, status=!ok ? "fail" : conv ? "ok" : "nc", x=xEnd, theta=theta, iters=it, fit=f / max(1, count(has)), ens=ens)
end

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
# Model predictive controller: problem (10) and (11), solved as in the twin (successive linearization with finite-difference
# step responses, then a quadratic program by an accelerated projected-gradient method).
struct MPC; m::ReducedModel; Ts::Float64; p::Int; blocks::Vector{Int}; w::Vector{Float64}; r::Vector{Float64}; umin::Vector{Float64}; umax::Vector{Float64}; dumax::Vector{Float64}; maxIt::Int; tol::Float64; end
function MPC(m::ReducedModel)
    c = P["mpc"]; f = v -> Float64.(v)
    return MPC(m, P["Ts"], c["P"], Int.(c["blocks"]), f(c["w"]), f(c["r"]), f(c["umin"]), f(c["umax"]), f(c["dumax"]), P["mpc_maxIt"], P["mpc_tol"])
end
function mpc_traj(c::MPC, x0, z, F, theta::Theta, bias, wd, blockOf)   # outputs over the horizon for the moves z (R and Q in kW per block)
    m = c.m; x = copy(x0); c1 = zeros(c.p); c2 = zeros(c.p)
    for t in 1:c.p
        j = blockOf[min(t, length(blockOf))]
        rm_simulate!(m, x, z[2j-1], z[2j] * 1000, F, theta..., c.Ts, 4.0)
        if wd !== nothing
            for i in eachindex(x); x[i] = min(1.0, max(0.0, x[i] + wd[i])); end
        end
        c1[t] = abv_of(x[1]) + bias[1]; c2[t] = log10(max(abv_of(x[end]), 1e-4)) + bias[2]
    end
    return c1, c2
end
function mpc_solve(c::MPC, x0, u0, F, theta::Theta, sp, bias, wd)
    nb = length(c.blocks); nz = 2nb; Pn = c.p
    spc = (sp[1], log10(max(sp[2], 1e-4))); uPrev = (u0[1], u0[2] / 1000)
    blockOf = [j for (j, b) in enumerate(c.blocks) for _ in 1:b]
    zBase = repeat([uPrev[1], uPrev[2]], nb); hstep = repeat([0.2, 0.5], nb)
    c0 = mpc_traj(c, x0, zBase, F, theta, bias, wd, blockOf)
    G = (zeros(Pn, nz), zeros(Pn, nz))                     # step responses: G[k][t, move]
    for a in 1:nz
        zp = copy(zBase); zp[a] += hstep[a]; ca = mpc_traj(c, x0, zp, F, theta, bias, wd, blockOf)
        for k in 1:2; G[k][:, a] .= (ca[k] .- c0[k]) ./ hstep[a]; end
    end
    Hq = zeros(nz, nz); g = zeros(nz)
    for k in 1:2
        wk = c.w[k] / Pn; e = c0[k] .- spc[k]
        g .+= 2 * wk .* (G[k]' * e); Hq .+= 2 * wk .* (G[k]' * G[k])
    end
    for j in 1:nb, i in 1:2
        a = 2 * (j - 1) + i; rw = 2 * c.r[i]; Hq[a, a] += rw
        if j > 1; b = a - 2; Hq[b, b] += rw; Hq[a, b] -= rw; Hq[b, a] -= rw; end
    end
    lo = repeat(c.umin, nb) .- zBase; hi = repeat(c.umax, nb) .- zBase
    step = 1 / max(maximum(sum(abs.(Hq), dims=2)), 1e-9)
    function project(v)                                    # limits, then the largest change per move, move by move
        v = min.(hi, max.(lo, v))
        for j in 1:nb, i in 1:2
            a = 2 * (j - 1) + i; prev = j > 1 ? zBase[a-2] + v[a-2] : uPrev[i]
            v[a] = min(prev + c.dumax[i], max(prev - c.dumax[i], zBase[a] + v[a])) - zBase[a]
        end
        return v
    end
    dz = zeros(nz); yv = copy(dz); tk = 1.0; pgn = Inf; gScale = 1 + sqrt(g' * g); it = 0
    while it < c.maxIt
        xn = project(yv .- step .* (g .+ Hq * yv)); tn = (1 + sqrt(1 + 4 * tk * tk)) / 2
        yv = xn .+ ((tk - 1) / tn) .* (xn .- dz); pgn = sqrt(sum((xn .- dz) .^ 2)) / step
        dz = xn; tk = tn
        if it % 25 == 24; tk = 1.0; yv = copy(dz); end
        pgn < c.tol * gScale && break
        it += 1
    end
    zf = zBase .+ dz; finite = isfinite(pgn) && all(isfinite, zf)
    return (ok=finite && pgn < c.tol * gScale * 10, u=(zf[1], zf[2] * 1000))
end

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
struct Packet; id::String; ts::Float64; v::Float64; ta::Float64; end
mutable struct Estimate; t::Float64; x::Vector{Float64}; theta::Theta; ok::Bool; open::Bool; ens::Vector{Tuple{Vector{Float64},Theta}}; end
struct EstLog; t::Float64; x::Vector{Float64}; theta::Theta; truthX::Vector{Float64}; truthTheta::Theta; ok::Bool; fit::Float64; end
mutable struct Busy; t0::Float64; stage::Symbol; res::Any; fail::Bool; truthX::Vector{Float64}; truthTheta::Theta; mheEnd::Float64; mpcEnd::Float64; mres::Any; act::Float64; end
# Sensors, network, historian and the control cycle, in plant time (called after every plant step).
mutable struct Twin
    col::Plant; cfg::Dict{String,Float64}; mode::String; weather::Bool; market::Bool; sp::Vector{Float64}
    model::ReducedModel; mhe::MHE; mpc::MPC; sensors::Vector{Sensor}; hist::Dict{String,Vector{Packet}}; inflight::Vector{Packet}
    uLog::Vector{NTuple{3,Float64}}; estLog::Vector{EstLog}; busy::Union{Nothing,Busy}; uCmd::NTuple{2,Float64}; bias::Vector{Float64}; wd::Union{Nothing,Vector{Float64}}
    cycles::Int; overruns::Int; nextCycle::Float64; nextExt::Float64; nextT::Float64; est::Estimate
    function Twin(col::Plant)
        c = P["twin"]; @assert c["mheFailP"] == 0 && c["mpcFailP"] == 0 && c["delayComp"] && !c["feedDrift"]   # the settings this code covers
        t = new(col, numdict(c), c["mode"], c["weather"], c["market"], Float64.(c["sp"])); reset!(t); return t
    end
end
function reset!(t::Twin)
    col = t.col; N = col.N; op = col.op
    t.model = ReducedModel(col); t.mhe = MHE(t.model); t.mpc = MPC(t.model)
    t.sensors = [Sensor(s["id"], s["kind"], s["stage"], s["period"], s["delay"], s["noise"], s["sigma"], 0.0) for s in P["sensors"]]
    t.hist = Dict{String,Vector{Packet}}(); t.inflight = Packet[]; t.uLog = NTuple{3,Float64}[]; t.estLog = EstLog[]; t.busy = nothing
    t.uCmd = (op["refluxRatio"], op["reboilerDuty"]); t.bias = [0.0, 0.0]; t.wd = nothing; t.cycles = 0; t.overruns = 0
    t.nextCycle = ceil((col.t + 1) / t.cfg["Ts"]) * t.cfg["Ts"]; t.nextExt = col.t; t.nextT = col.t
    th0 = (0.95, 0.5, op["feedX"])                         # prior of the MHE: steady state of the reduced model at nominal parameters
    xs = rm_simulate(t.model, fill(0.05, N + 2), t.uCmd[1], t.uCmd[2], feed_state(col)[1], th0..., 4 * 3600)
    t.mhe.px = xs; t.mhe.pth = th0; t.est = Estimate(col.t, xs, th0, true, true, [])
    return t
end
function sensor_truth(t::Twin, s::Sensor)
    c = t.col; k = s.kind
    return k == "T" ? c.T[s.stage+1] - 273.15 : k == "flowL" ? c.L[1] : k == "flowD" ? c.D : k == "abvD" ? abv_of(c.x[1]) : abv_of(c.x[end])
end
function set_mode!(t::Twin, mode)
    t.mode = mode
    if mode == "auto"; t.uCmd = (t.col.op["refluxRatio"], t.col.op["reboilerDuty"]); end
    t.nextT = t.col.t; t.nextCycle = ceil((t.col.t + 1) / t.cfg["Ts"]) * t.cfg["Ts"]
end
jit(t::Twin, tau) = max(0.0, tau * (1 + t.cfg["computeJitter"] * (2 * rnd() - 1)))
function u_at(t::Twin, time)
    u = isempty(t.uLog) ? (0.0, 4.0, 1e4) : t.uLog[1]
    for e in t.uLog
        if e[1] <= time + 1e-6; u = e; else; break; end
    end
    return (u[2], u[3])
end
function on_step!(t::Twin)
    c = t.col; time = c.t; op = c.op; cfg = t.cfg
    if t.mode == "auto"; op["reboilerDuty"] += min(1.0, 0.1 / cfg["valveTau"]) * (t.uCmd[2] - op["reboilerDuty"]); end     # steam-valve lag
    time < t.nextT && return
    if time >= t.nextExt                                   # external data once a minute: weather and electricity price
        hour = (time / 3600) % 24; t.nextExt = time + 60
        if t.weather
            amb = 21 + 5 * sin(2 * pi * (hour - 9) / 24) + 0.3 * gauss2()
            op["ambientT"] = amb + 273.15; op["coolingWaterT"] = (13 + 0.35 * (amb - 21)) + 273.15
        end
        if t.market; gauss2(); end                         # the price is drawn and not used (its weight in the MPC is zero)
    end
    for s in t.sensors                                     # sampling: noise, then the network
        time < s.next && continue
        s.next = time + s.period
        v = sensor_truth(t, s); v += s.noise * gauss2() + 0 + 0 * (time - 0)
        if s.kind == "abvB"; v = max(0.0, v); end
        rnd() < cfg["loss"] && continue
        push!(t.inflight, Packet(s.id, time, v, time + s.delay + cfg["netLatency"] + cfg["jitter"] * rnd()))
    end
    if !isempty(t.inflight)                                # deliveries to the historian
        keep = Packet[]
        for pk in t.inflight
            if pk.ta <= time; push!(get!(t.hist, pk.id, Packet[]), pk); else; push!(keep, pk); end
        end
        t.inflight = keep
        for hh in values(t.hist)
            while !isempty(hh) && hh[1].ts < time - 4 * 3600; popfirst!(hh); end
        end
    end
    if isempty(t.uLog) || time - t.uLog[end][1] >= cfg["Ts"] - 1e-6; push!(t.uLog, (time, op["refluxRatio"], op["reboilerDuty"])); end
    length(t.uLog) > 400 && popfirst!(t.uLog)
    t.busy === nothing || advance_pipeline!(t, time)
    if time >= t.nextCycle
        if t.busy !== nothing; t.overruns += 1; else; start_cycle!(t, time); end      # if the previous cycle is still computing, this one is skipped
        t.nextCycle += cfg["Ts"]
    end
    t.nextT = time + 1
end
function window(t::Twin, time)                             # measurements that have ARRIVED by now, on the grid of the last H samples
    H, Ts = t.mhe.H, t.cfg["Ts"]; times = [time - j * Ts for j in H:-1:0]; meas = Dict{String,Float64}[]
    for tj in times
        mj = Dict{String,Float64}()
        for s in t.sensors
            hh = get(t.hist, s.id, nothing); (hh === nothing || isempty(hh)) && continue
            tolr = max(s.period / 2 + 1, startswith(s.kind, "abv") ? Ts / 2 : 3.0); best = nothing
            for i in length(hh):-1:1
                pk = hh[i]; pk.ta > time && continue
                if abs(pk.ts - tj) <= tolr && (best === nothing || abs(pk.ts - tj) < abs(best.ts - tj)); best = pk; end
                pk.ts < tj - tolr && break
            end
            if best !== nothing; mj[s.id] = best.v; end
        end
        push!(meas, mj)
    end
    return Window(times, [u_at(t, times[j]) for j in 1:length(times)-1], meas, t.sensors, feed_state(t.col)[1])
end
function truth_theta(t::Twin)
    c = t.col; N = c.N; sE = 0.0
    for i in 2:N+1; sE += c.E[i]; end
    return (c.Qr > 0 ? c.V[N+2] * TP.lam / c.Qr : 0.0, sE / N, c.op["feedX"])
end
function start_cycle!(t::Twin, time)                       # inference: the MHE runs on the data that has arrived
    t.cycles += 1
    win = window(t, time); rnd()                           # (the twin draws a number here for its random-failure setting, which is zero)
    res = mhe_solve!(t.mhe, win)
    t.busy = Busy(time, :mhe, res, !res.ok, copy(t.col.x), truth_theta(t), time + jit(t, t.cfg["tauMHE"]), 0.0, nothing, 0.0)
end
function advance_pipeline!(t::Twin, time)
    b = t.busy; cfg = t.cfg; m = t.model; op = t.col.op
    if b.stage == :mhe && time >= b.mheEnd                 # the estimate is published; then the MPC starts
        F = feed_state(t.col)[1]; t0 = b.t0; res = b.res
        if !b.fail
            e = t.est
            if !e.open && t0 > e.t && t0 - e.t <= 3 * cfg["Ts"]                    # state disturbance for offset-free control
                u = u_at(t, e.t); dt = t0 - e.t
                xp = rm_simulate(m, e.x, u[1], u[2], F, e.theta..., dt)
                if t.wd === nothing; t.wd = zeros(length(xp)); end
                t.wd = t.wd .+ 0.1 .* ((res.x .- xp) .* (cfg["Ts"] / dt) .- t.wd)
            end
            t.est = Estimate(t0, res.x, res.theta, true, false, res.ens)
        else                                               # fallback: open-loop prediction from the last estimate
            e = t.est; u = u_at(t, t0)
            t.est = Estimate(t0, rm_simulate(m, e.x, u[1], u[2], F, e.theta..., max(0.0, t0 - e.t)), e.theta, false, true, [])
        end
        push!(t.estLog, EstLog(t0, copy(t.est.x), t.est.theta, b.truthX, b.truthTheta, t.est.ok, res.fit))
        length(t.estLog) > 400 && popfirst!(t.estLog)
        for (sid, j) in (("AD", 1), ("AB", 2))             # output bias: latest analyser result minus the estimate at its sample time
            hh = get(t.hist, sid, nothing); (hh === nothing || isempty(hh)) && continue
            pk = hh[end]; e = nothing
            for r in t.estLog
                if abs(r.t - pk.ts) <= cfg["Ts"]; e = r; end
            end
            e === nothing && continue
            d = j == 1 ? pk.v - abv_of(e.x[1]) : log10(max(pk.v, 1e-4)) - log10(max(abv_of(e.x[end]), 1e-4))
            t.bias[j] += 0.3 * (clamp(d, -15.0, 15.0) - t.bias[j])
        end
        tAct = b.mheEnd + cfg["tauMPC"] + cfg["cmdLatency"]; uNow = (op["refluxRatio"], op["reboilerDuty"]); th = t.est.theta
        x0 = rm_simulate(m, t.est.x, uNow[1], uNow[2], F, th..., max(0.0, tAct - t0))                 # delay compensation
        frac = (tAct - t0) / cfg["Ts"]
        if t.wd !== nothing && frac > 0; x0 = min.(1.0, max.(0.0, x0 .+ frac .* t.wd)); end
        rnd()
        b.mres = mpc_solve(t.mpc, x0, t.mode == "auto" ? t.uCmd : uNow, F, th, t.sp, t.bias, t.wd)
        for _ in 1:max(1, length(t.est.ens)); gauss2(); gauss2(); end              # the twin draws these for its forecast bands (not computed here)
        b.mpcEnd = b.mheEnd + jit(t, cfg["tauMPC"]); b.stage = :mpc
    end
    if b.stage == :mpc && time >= b.mpcEnd
        if !b.mres.ok; t.busy = nothing; return; end       # not converged: the valves keep their values
        if t.mode == "auto"
            rnd(); b.act = b.mpcEnd + cfg["cmdLatency"]; b.stage = :net; return
        end
        t.busy = nothing; return                           # 'observe': advice only
    end
    if b.stage == :net && time >= b.act                    # the command reaches the valves
        t.uCmd = b.mres.u; op["refluxRatio"] = b.mres.u[1]; t.busy = nothing
    end
end
println("information flow: ", Dict(k => P["twin"][k] for k in ("Ts", "netLatency", "jitter", "loss", "tauMHE", "tauMPC", "computeJitter", "cmdLatency", "valveTau")))

# %% [markdown]
# ### 5.4 The experiments
#
# Every question starts from the same baseline: the default column, started from its initial state and run for
# {{settle_h}} h with the MPC in control at the default set-points. An experiment is a copy of that baseline: {{pre_min}} min more at
# the baseline, then a change, then {{run_min}} min more. The true plant values are recorded every 30 s.

# %%
function make_baseline()                                   # the default column, settled SETTLE_H hours with the MPC in control
    GEN[] = Mulberry(UInt32(P["case_seeds"]["baseline"]))
    col = Plant(P["plant"]); twin = Twin(col); col.twin = twin
    reset!(col); set_mode!(twin, "auto")
    for _ in 1:(P["settle_h"]*6); advance!(col, 600, 0.1); end
    return col, twin
end
# PRE_MIN minutes at the baseline, then `change`, then `minutes` more; the true plant is recorded every 30 s.
function experiment(base, seed; change=nothing, setup=nothing, minutes=P["run_min"], on_cycle=nothing)
    pre = P["pre_min"]; col, twin = deepcopy(base); GEN[] = Mulberry(UInt32(seed)); rec = []; changed = false
    setup === nothing || setup(col, twin)
    n_est = isempty(twin.estLog) ? -1.0 : twin.estLog[end].t
    for s in 0:30:((pre+minutes)*60-30)
        if !changed && s >= pre * 60
            change === nothing || change(col, twin); changed = true
        end
        advance!(col, 30, 0.1)
        push!(rec, (t=(s + 30 - pre * 60) / 60, D=abv_of(col.x[1]), B=abv_of(col.x[end]), R=col.op["refluxRatio"], Q=col.Qr / 1000, zFest=twin.est.theta[3]))
        if !isempty(twin.estLog) && twin.estLog[end].t != n_est
            n_est = twin.estLog[end].t
            on_cycle === nothing || on_cycle(twin, twin.estLog[end])
        end
    end
    return rec, twin
end
function settling(rec, target, band)                       # minutes after which the distillate stays inside the band until the end
    after = [r for r in rec if r.t > 0]; last_out = nothing
    for r in after
        if abs(r.D - target) > band; last_out = r.t; end
    end
    last_out === nothing && return 0.0
    return last_out >= after[end].t - 1e-9 ? nothing : last_out + 0.5
end
between(rec, a, b) = [r for r in rec if a < r.t <= b]

# %% [markdown]
# ## 6. Baseline: the operating point at the set-points
#
# The closed loop is run for {{settle_h}} h. This is the longest computation of the notebook.

# %%
t_wall = time()
BASE = make_baseline()
b_col, b_twin = BASE; sp0 = b_twin.sp[1]; PRE = P["pre_min"]; RUN = P["run_min"]; BAND_CL = P["band"]
@printf("baseline after %d h under MPC: distillate %.2f %% ABV, bottoms %.3f %% ABV, R = %.2f, Q = %.2f kW   (%.0f s)\n",
    P["settle_h"], abv_of(b_col.x[1]), abv_of(b_col.x[end]), b_col.op["refluxRatio"], b_col.Qr / 1000, time() - t_wall)
push!(RESULTS, "baseline, twin loop: distillate, % ABV" => abv_of(b_col.x[1]), "baseline, twin loop: bottoms, % ABV" => abv_of(b_col.x[end]),
    "baseline, twin loop: reflux ratio" => b_col.op["refluxRatio"], "baseline, twin loop: duty, kW" => b_col.Qr / 1000)

# %% [markdown]
# **Reference: the same point for the reduced model.** For the JuMP problems below, the steady state of equations
# (1) to (6) is computed for which the distillate and the bottoms are at their set-points. The two unknown inputs are $R$ and $Q$.
# They are not the inputs of the baseline above, because the reduced model is not the plant. If the baseline duty is
# below the lower limit of the MPC, the optimal-control problems below use the baseline value as the lower limit
# instead, so that the baseline is allowed.

# %%
SP = P["sp"]
X0, R0, Q0 = steady_state(sp=SP)
@printf("reference steady state: R = %.3f, Q = %.3f kW\n", R0, Q0)
@printf("distillate %.2f %% ABV, bottoms %.4f %% ABV\n", abv_table(X0[1]), abv_table(X0[end]))
push!(RESULTS, "reference steady state (reduced model): reflux ratio" => R0, "reference steady state (reduced model): duty, kW" => Q0)
p1 = plot(0:N+1, 100 .* X0, marker=:circle, xlabel="stage (0 = reflux drum)", ylabel="ethanol in the liquid, mol %", legend=false)
p2 = plot(1:N+1, [bubble(v)[1] - 273.15 for v in X0[2:end]], marker=:circle, xlabel="stage", ylabel="bubble temperature, °C", legend=false)
plot(p1, p2, layout=(1, 2), size=(900, 320))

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
show_min(v) = v === nothing ? "not within the run" : @sprintf("%.1f min", v)
CL1 = []
for (i, step) in enumerate(P["steps"])
    sp = sp0 + step
    rec, tw = experiment(BASE, P["case_seeds"]["q1"][i]; change=(col, twin) -> (twin.sp = [sp, twin.sp[2]]))
    pre = between(rec, -PRE, 0); en = between(rec, RUN - 30, RUN); D0 = mean(r.D for r in pre)
    i90 = findfirst(r -> r.t > 0 && (r.D - D0) / (sp - D0) >= 0.9, rec)
    push!(CL1, (step=step, sp=sp, D0=D0, settle=settling(rec, sp, BAND_CL), t90=i90 === nothing ? nothing : rec[i90].t, Dend=mean(r.D for r in en),
        R0=mean(r.R for r in pre), R1=mean(r.R for r in en), Q0=mean(r.Q for r in pre), Q1=mean(r.Q for r in en),
        B0=mean(r.B for r in pre), B1=mean(r.B for r in en), Bmax=maximum(r.B for r in rec if r.t > 0), overruns=tw.overruns - b_twin.overruns, rec=rec))
    q = CL1[end]
    @printf("step %+.1f %% ABV: inside the band after %s, 90 %% of the change after %s, end %.2f %% ABV, R %.2f -> %.2f, Q %.2f -> %.2f kW\n",
        step, show_min(q.settle), show_min(q.t90), q.Dend, q.R0, q.R1, q.Q0, q.Q1)
end
pa = plot(xlabel="minutes after the change", ylabel="distillate (plant), % ABV", legendtitle="step, % ABV"); pb = plot(xlabel="minutes after the change", ylabel="reflux ratio", legend=false); pc = plot(xlabel="minutes after the change", ylabel="reboiler duty, kW", legend=false)
for q in CL1
    t = [r.t for r in q.rec]
    plot!(pa, t, [r.D for r in q.rec], label=@sprintf("%+.1f", q.step)); hline!(pa, [q.sp], color=:gray, ls=:dash, lw=0.6, label="")
    plot!(pb, t, [r.R for r in q.rec]); plot!(pc, t, [r.Q for r in q.rec])
    for (key, lab) in ((:settle, "min until inside the band"), (:t90, "min to 90 % of the change"), (:Dend, "distillate at the end, % ABV"), (:R1, "reflux ratio at the end"), (:Q1, "duty at the end, kW"), (:Bmax, "bottoms peak, % ABV"))
        push!(RESULTS, @sprintf("Q1 twin loop, step %+.1f: %s", q.step, lab) => getfield(q, key))
    end
end
plot(pa, pb, pc, layout=(1, 3), size=(1250, 330), left_margin=5Plots.mm, bottom_margin=5Plots.mm)

# %% [markdown]
# ### Reference: optimal control with the reduced model in JuMP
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
BAND = P["band"]; RUN_MIN = P["run_min"]; K_RUN = round(Int, RUN_MIN * 60 / H_STEP)
tmin = collect(0:K_RUN) .* H_STEP ./ 60.0

function optimal_control(sp; x0=X0, zF=nothing, u_prev=(R0, Q0))
    m = column_model(K_RUN; x0=x0, R=u_prev[1], Q=u_prev[2], zF=zF, free_inputs=true)
    Rm, Qm = m[:Rm], m[:Qm]; nm = length(Rm); cD, cB = sp[1], log10(sp[2])
    set_lower_bound.(Qm, min(MPCP["umin"][2], u_prev[2])); set_lower_bound.(Rm, min(MPCP["umin"][1], u_prev[1]))      # the baseline itself must be allowed
    dR(j) = Rm[j] - (j > 0 ? Rm[j-1] : u_prev[1]); dQ(j) = Qm[j] - (j > 0 ? Qm[j-1] : u_prev[2])
    @objective(m, Min, sum((H_STEP / TS) * (MPCP["w"][1] / MPCP["P"] * (m[:abvD][k] - cD)^2 + MPCP["w"][2] / MPCP["P"] * (log10e(m[:abvB][k]) - cB)^2) for k in 1:K_RUN)
        + sum(MPCP["r"][1] * dR(j)^2 + MPCP["r"][2] * dQ(j)^2 for j in 0:nm-1))                                             # (12)
    @constraint(m, [j=0:nm-1], -MPCP["dumax"][1] <= dR(j) <= MPCP["dumax"][1])                                            # (11)
    @constraint(m, [j=0:nm-1], -MPCP["dumax"][2] <= dQ(j) <= MPCP["dumax"][2])
    return solve!(m)
end
function settle_time(t, v, target, band)
    out = [ti for (ti, vi) in zip(t, v) if ti > 0 && abs(vi - target) > band]
    isempty(out) && return 0.0
    return out[end] >= t[end] - 1e-9 ? nothing : out[end] + H_STEP / 120.0
end
fmt(v) = v === nothing ? "not within the run" : @sprintf("after %.0f min", v)
tail_mean(v) = mean(v[end-29:end])

# %%
Q1 = Dict{Float64,Any}()
pa = plot(xlabel="minutes after the change", ylabel="distillate, % ABV", legendtitle="step, % ABV"); pb = plot(xlabel="minutes after the change", ylabel="reflux ratio", legend=false); pc = plot(xlabel="minutes after the change", ylabel="reboiler duty, kW", legend=false)
for step in P["steps"]
    sp = [SP[1] + step, SP[2]]
    m = optimal_control(sp)
    X = xval(m); Rm, Qm = moves(m); D = abv_table.(X[:, 1]); B = abv_table.(X[:, end])
    Q1[step] = (settle=settle_time(tmin, D, sp[1], BAND), Dend=tail_mean(D), R1=Rm[end], Q1=Qm[end], Bmax=maximum(B), X=X, R=Rm, Q=Qm)
    @printf("step %+.1f %% ABV: within ±%.2f: %s | end %.2f %% ABV | R %.2f -> %.2f | Q %.2f -> %.2f kW\n", step, BAND, fmt(Q1[step].settle), Q1[step].Dend, R0, Rm[end], Q0, Qm[end])
    plot!(pa, tmin, D, label=@sprintf("%+.1f", step)); hline!(pa, [sp[1]], color=:gray, ls=:dash, lw=0.6, label="")
    tm = (0:length(Rm)-1) .* TS ./ 60.0; plot!(pb, tm, Rm, seriestype=:steppost); plot!(pc, tm, Qm, seriestype=:steppost)
    push!(RESULTS, @sprintf("Q1 reference (optimal control, reduced model), step %+.1f: min until inside the band", step) => Q1[step].settle)
end
plot(pa, pb, pc, layout=(1, 3), size=(1250, 330), left_margin=5Plots.mm, bottom_margin=5Plots.mm)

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
z0 = b_col.op["feedX"]; z1 = max(0.02, z0 - P["feed_drop"])
weaker_feed(col, twin) = (col.op["feedX"] = z1)
hold_inputs(col, twin) = (twin.mode = "observe")
CL2 = []
for (i, (name, setup)) in enumerate((("MPC in control", nothing), ("Inputs held fixed", hold_inputs)))
    rec, tw = experiment(BASE, P["case_seeds"]["q2"][i]; change=weaker_feed, setup=setup)
    pre = between(rec, -PRE, 0); en = between(rec, RUN - 30, RUN); after = [r for r in rec if r.t > 0]
    push!(CL2, (name=name, D0=mean(r.D for r in pre), Dend=mean(r.D for r in en), devMax=maximum(abs(r.D - sp0) for r in after),
        outMin=0.5 * count(r -> abs(r.D - sp0) > BAND_CL, after), settle=settling(rec, sp0, BAND_CL),
        B0=mean(r.B for r in pre), Bend=mean(r.B for r in en), R0=mean(r.R for r in pre), R1=mean(r.R for r in en),
        Q0=mean(r.Q for r in pre), Q1=mean(r.Q for r in en), zEnd=mean(r.zFest for r in en), rec=rec))
    q = CL2[end]
    @printf("%-18s largest deviation %.2f %% ABV, %.1f min outside the band, end %.2f %% ABV, bottoms %.4f %% ABV, inferred feed %.2f mol %%\n",
        name * ":", q.devMax, q.outMin, q.Dend, q.Bend, 100 * q.zEnd)
end
pa = plot(xlabel="minutes after the change", ylabel="distillate (plant), % ABV"); pb = plot(xlabel="minutes after the change", ylabel="bottoms (plant), % ABV", yscale=:log10, legend=false); pc = plot(xlabel="minutes after the change", ylabel="reflux ratio", legend=false)
for q in CL2
    t = [r.t for r in q.rec]
    plot!(pa, t, [r.D for r in q.rec], label=q.name); plot!(pb, t, [max(r.B, 1e-6) for r in q.rec]); plot!(pc, t, [r.R for r in q.rec])
    for (key, lab) in ((:devMax, "largest deviation, % ABV"), (:outMin, "min outside the band"), (:Dend, "distillate at the end, % ABV"), (:Bend, "bottoms at the end, % ABV"), (:R1, "reflux ratio at the end"), (:zEnd, "inferred feed at the end, mole fraction"))
        push!(RESULTS, string("Q2 twin loop, ", q.name, ": ", lab) => getfield(q, key))
    end
end
hline!(pa, [sp0], color=:gray, ls=:dash, lw=0.6, label="")
plot(pa, pb, pc, layout=(1, 3), size=(1250, 330), left_margin=5Plots.mm, bottom_margin=5Plots.mm)

# %% [markdown]
# ### Reference: the same disturbance on the reduced model in JuMP
#
# 1. **Inputs held fixed** at the reference steady state. This is a simulation: all inputs are given and the equations are solved.
# 2. **Inputs re-optimised** with the objective (12) and the limits (11), for the unchanged set-points.
#
# **How to read the result.** Run 2 assumes that the controller knows the new feed composition at once, so its deviation
# is smaller than that of the closed loop above. Run 1 differs from the closed-loop run with fixed inputs because the
# models differ and because the fixed inputs are the baseline inputs of each model, which are not the same.

# %%
zF1 = TH["zF"] - P["feed_drop"]; zprof = fill(zF1, K_RUN + 1)
mfix = solve!(column_model(K_RUN; x0=X0, R=R0, Q=Q0, zF=zprof))
mopt = optimal_control(SP; zF=zprof)
Q2 = Dict{String,Any}()
pa = plot(xlabel="minutes after the change", ylabel="distillate, % ABV"); pb = plot(xlabel="minutes after the change", ylabel="bottoms, % ABV", yscale=:log10, legend=false); pc = plot(xlabel="minutes after the change", ylabel="reflux ratio", legend=false)
for (name, m) in (("inputs held fixed", mfix), ("inputs re-optimised", mopt))
    X = xval(m); Rm, Qm = moves(m); D = abv_table.(X[:, 1]); B = abv_table.(X[:, end])
    Q2[name] = (Dend=tail_mean(D), dev=maximum(abs.(D[2:end] .- SP[1])), out=sum(abs.(D[2:end] .- SP[1]) .> BAND) * H_STEP / 60, Bend=tail_mean(B), R1=Rm[end], Q1=Qm[end])
    @printf("%-20s distillate ends at %.2f %% ABV | largest deviation %.2f | outside the band %.0f min | bottoms ends at %.4f | R %.2f, Q %.2f kW\n", name, Q2[name].Dend, Q2[name].dev, Q2[name].out, Q2[name].Bend, Rm[end], Qm[end])
    plot!(pa, tmin, D, label=name); plot!(pb, tmin, B); plot!(pc, (0:length(Rm)-1) .* TS ./ 60.0, Rm, seriestype=:steppost)
end
hline!(pa, [SP[1]], color=:gray, ls=:dash, lw=0.6, label="")
push!(RESULTS, "Q2 reference (reduced model), fixed inputs: distillate at the end, % ABV" => Q2["inputs held fixed"].Dend, "Q2 reference (reduced model), re-optimised: largest deviation, % ABV" => Q2["inputs re-optimised"].dev, "Q2 reference (reduced model), re-optimised: reflux ratio at the end" => Q2["inputs re-optimised"].R1)
plot(pa, pb, pc, layout=(1, 3), size=(1250, 330), left_margin=5Plots.mm, bottom_margin=5Plots.mm)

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
quant(v, p) = (s = sort(v); s[min(length(s), max(1, floor(Int, p * (length(s) - 1) + 0.5) + 1))])       # order statistic used by the page
mutable struct Q3Acc; se::Vector{Float64}; inside::Vector{Float64}; half::Vector{Float64}; cycles::Int; band::Int; par::Vector{Tuple{Theta,Theta}}; par_in::Vector{Int}; profile::Any; end
function q3_cycle!(acc::Q3Acc, twin, lg)
    lg.ok || return
    acc.cycles += 1; n = length(lg.x)
    ens = twin.est.t == lg.t ? twin.est.ens : []
    acc.se .+= (lg.x .- lg.truthX) .^ 2
    lo = hi = nothing
    if length(ens) > 5
        acc.band += 1
        lo = [quant([s[1][i] for s in ens], 0.05) for i in 1:n]; hi = [quant([s[1][i] for s in ens], 0.95) for i in 1:n]
        acc.inside .+= (lg.truthX .>= lo) .& (lg.truthX .<= hi); acc.half .+= (hi .- lo) ./ 2
        for k in 1:3
            v = [s[2][k] for s in ens]
            if quant(v, 0.05) <= lg.truthTheta[k] <= quant(v, 0.95); acc.par_in[k] += 1; end
        end
    end
    push!(acc.par, (lg.theta, lg.truthTheta))
    acc.profile = (est=copy(lg.x), truth=copy(lg.truthX), lo=lo, hi=hi)
end

# %%
n_st = b_col.N + 2
acc = Q3Acc(zeros(n_st), zeros(n_st), zeros(n_st), 0, 0, [], [0, 0, 0], nothing)
sp3 = sp0 + 1
rec3, _ = experiment(BASE, P["case_seeds"]["q3"]; change=(col, twin) -> (twin.sp = [sp3, twin.sp[2]]), on_cycle=(twin, lg) -> q3_cycle!(acc, twin, lg))
has_thermo = Set(s["stage"] for s in P["sensors"] if s["kind"] == "T")
rmse_cl = 100 .* sqrt.(acc.se ./ max(1, acc.cycles)); cover_cl = acc.inside ./ max(1, acc.band); half_cl = 100 .* acc.half ./ max(1, acc.band)
grp(idx) = (n=length(idx), rmse=sqrt(mean(rmse_cl[idx.+1] .^ 2)), cover=mean(cover_cl[idx.+1]), half=mean(half_cl[idx.+1]))
CL3 = (cycles=acc.cycles, stage_rmse=rmse_cl, stage_cover=cover_cl, unsensed=grp([i for i in 1:n_st-2 if !(i in has_thermo)]), sensed=grp([i for i in 1:n_st-2 if i in has_thermo]), all=grp(collect(0:n_st-1)),
    pars=[(k=k, est=mean(p[1][j] for p in acc.par), truth=mean(p[2][j] for p in acc.par), cover=acc.par_in[j] / max(1, acc.band)) for (j, k) in enumerate(("eta", "E", "zF"))])
@printf("%d estimates. RMS error of the liquid mole fraction (mol %%): %.2f on the %d trays without a sensor, %.2f on the %d trays with a thermometer, %.2f over all stages\n",
    CL3.cycles, CL3.unsensed.rmse, CL3.unsensed.n, CL3.sensed.rmse, CL3.sensed.n, CL3.all.rmse)
@printf("the true value is inside the 90 %% band in %.0f %% of the cases (all stages)\n", 100 * CL3.all.cover)
for q in CL3.pars; @printf("  %-3s estimate %.3f, plant %.3f, inside the band %.0f %%\n", q.k, q.est, q.truth, 100 * q.cover); end
push!(RESULTS, "Q3 twin loop: number of estimates" => CL3.cycles)
for (g, lab) in ((CL3.unsensed, "trays without a sensor"), (CL3.sensed, "trays with a thermometer"), (CL3.all, "all stages")); push!(RESULTS, string("Q3 twin loop: RMS error, ", lab, ", mol %") => g.rmse); end
push!(RESULTS, "Q3 twin loop: share of the true values inside the 90 % band, all stages" => CL3.all.cover)
for q in CL3.pars; push!(RESULTS, string("Q3 twin loop: mean estimate of ", q.k) => q.est, string("Q3 twin loop: mean plant value of ", q.k) => q.truth); end
pf = acc.profile
pa = bar(0:n_st-1, rmse_cl, color=[(i in has_thermo || i in (0, n_st - 1)) ? :steelblue : :firebrick for i in 0:n_st-1], xlabel="stage (red: tray without a sensor)", ylabel="RMS error, mol %", legend=false)
pb = scatter(0:n_st-1, 100 .* pf.truth, color=:black, label="plant", xlabel="stage", ylabel="ethanol in the liquid, mol % (last estimate)")
if pf.lo !== nothing; plot!(pb, 0:n_st-1, 100 .* pf.lo, fillrange=100 .* pf.hi, color=:firebrick, alpha=0.25, lw=0, label="90 % band"); end
plot!(pb, 0:n_st-1, 100 .* pf.est, color=:firebrick, label="estimate")
plot(pa, pb, layout=(1, 2), size=(950, 330), left_margin=5Plots.mm, bottom_margin=5Plots.mm)

# %% [markdown]
# ### Reference: the estimation problem (9) in JuMP, with data from the reduced model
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
truth = haskey(Q1, 1.0) ? Q1[1.0] : Q1[P["steps"][1]]
Xtrue, Rtrue, Qtrue = truth.X, truth.R, truth.Q
nS = K_RUN ÷ HOLD                                           # number of samples after time zero
dTs = Float64.(P["dT_K"]); NOISE = P["noise"]
function h_true(xr, R, Q, s)                                # what sensor s reads for the state xr (numbers)
    V = TH["eta"] * Q * 1000 / LAM; D = V / (R + 1); k = s["kind"]
    k == "T" && return bubble(xr[s["stage"]+1])[1] + dTs[s["stage"]+1] - 273.15
    return k == "abvD" ? abv_table(xr[1]) : k == "abvB" ? abv_table(xr[end]) : k == "flowL" ? V - D : D
end

# %%
# measurements at the samples j = 0..nS (time j*TS); the input acting before sample j is move j-1
meas = fill(NaN, nS + 1, length(SENS))
for j in 0:nS, (a, s) in enumerate(SENS)
    mvj = max(0, j - 1)
    if (j * TS) % max(s["period"], TS) == 0
        meas[j+1, a] = h_true(Xtrue[j*HOLD+1, :], Rtrue[mvj+1], Qtrue[mvj+1], s) + s["noise"] * NOISE[j%length(NOISE)+1][a]
    end
end

function mhe_objective!(m, c, xbar, thbar)                  # (9) for the window of samples c-HW .. c
    ps = P["mhe"]["psig"]; x = m[:x]
    terms = Any[]
    for j in 0:HW, (a, s) in enumerate(SENS)
        v = meas[c-HW+j+1, a]; isnan(v) && continue
        k = j * HOLD; mvk = max(0, j - 1); kind = s["kind"]
        V = m[:eta] * m[:Qm][mvk] * 1000.0 / LAM; D = V / (m[:Rm][mvk] + 1.0)
        h = kind == "T" ? m[:T][s["stage"], k] + dTs[s["stage"]+1] - 273.15 : kind == "abvD" ? m[:abvD][k] : kind == "abvB" ? m[:abvB][k] : kind == "flowL" ? V - D : D
        push!(terms, (v - h)^2 / s["sigma"]^2)
    end
    @objective(m, Min, sum((x[i, 0] - xbar[i+1])^2 for i in 0:N+1) / P["mhe"]["sigX"]^2
        + (m[:eta] - thbar["eta"])^2 / ps["eta"]^2 + (m[:E] - thbar["E"])^2 / ps["E"]^2 + (m[:zFv] - thbar["zF"])^2 / ps["zF"]^2 + sum(t for t in terms))
end

# %%
th0 = Dict("eta" => 1.03 * TH["eta"], "E" => 1.15 * TH["E"], "zF" => 1.05 * TH["zF"])           # wrong start
xbar, _, _ = steady_state(R=R0, Q=Q0, theta=th0, guess=X0)
thbar = copy(th0); me = column_model(KW; x0=X0, R=R0, Q=Q0, free_x0=true, free_theta=true); est = []
for c in HW:nS                                              # window: samples c-HW .. c
    for j in 0:HW-1; fix(me[:Rm][j], Rtrue[c-HW+j+1]); fix(me[:Qm][j], Qtrue[c-HW+j+1]); end
    mhe_objective!(me, c, xbar, thbar)
    solve!(me)
    Xw = xval(me); global thbar = Dict("eta" => value(me[:eta]), "E" => value(me[:E]), "zF" => value(me[:zFv])); global xbar = Xw[HOLD+1, :]      # arrival cost for the next window
    push!(est, (t=c * TS / 60.0, x=Xw[end, :], truth=Xtrue[c*HOLD+1, :], th=thbar))
    vars = all_variables(me); vals = value.(vars); set_start_value.(vars, vals)                                                          # start the next window from this solution
end
err = reduce(vcat, [permutedims(e.x .- e.truth) for e in est]); rmse = 100 .* sqrt.(vec(mean(err .^ 2, dims=1)))
has_T = Set(s["stage"] for s in SENS if s["kind"] == "T")
unsensed = [i for i in 1:N if !(i in has_T)]; sensed = [i for i in 1:N if i in has_T]
rms(idx) = sqrt(mean(rmse[idx.+1] .^ 2))
println("estimation cycles: ", length(est))
@printf("RMS error, trays without a sensor: %.3f mol %% | trays with a thermometer: %.3f mol %%\n", rms(unsensed), rms(sensed))
for k in ("eta", "E", "zF"); @printf("%-4s start %.4f | mean estimate %.4f | true %.4f\n", k, th0[k], mean(e.th[k] for e in est), TH[k]); end
push!(RESULTS, "Q3 reference (data from the reduced model): RMS error, trays without a sensor, mol %" => rms(unsensed), "Q3 reference (data from the reduced model): RMS error, trays with a thermometer, mol %" => rms(sensed))
for k in ("eta", "E", "zF"); push!(RESULTS, "Q3 reference (data from the reduced model): mean estimate of " * k => mean(e.th[k] for e in est)); end
pa = bar(0:N+1, rmse, color=[i in unsensed ? :firebrick : :steelblue for i in 0:N+1], xlabel="stage (red: tray without a sensor)", ylabel="RMS error, mol %", legend=false)
pb = scatter(0:N+1, 100 .* est[end].truth, color=:black, label="true", xlabel="stage", ylabel="ethanol, mol %"); plot!(pb, 0:N+1, 100 .* est[end].x, color=:firebrick, label="estimate")
tt = [e.t for e in est]; pc = plot(xlabel="minutes")
for (k, col) in (("eta", :steelblue), ("E", :seagreen)); plot!(pc, tt, [e.th[k] for e in est], color=col, label=k); hline!(pc, [TH[k]], color=col, ls=:dash, lw=0.7, label=""); end
plot(pa, pb, pc, layout=(1, 3), size=(1250, 330), left_margin=5Plots.mm, bottom_margin=5Plots.mm)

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
# **Detector: PCA monitoring.** This is linear algebra, so Julia's LinearAlgebra is used and no optimizer is needed. The columns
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
loadcsv(name) = (split(strip(readline(name)), ","), readdlm(name, ',', Float64; skipstart=1))
function pca_fit(TR, cols)                                    # PCA model from the training data
    mu = mean(TR[:, cols], dims=1); sd = std(TR[:, cols], dims=1); Z = (TR[:, cols] .- mu) ./ sd
    eg = eigen(Symmetric(Z' * Z ./ (size(Z, 1) - 1))); order = sortperm(eg.values, rev=true); lam = eg.values[order]; vecs = eg.vectors[:, order]
    a = searchsortedfirst(cumsum(lam) ./ sum(lam), FDP["varExplained"] - 1e-12)
    return (mu=mu, sd=sd, Pa=vecs[:, 1:a], La=lam[1:a], lam=lam, a=a, cols=cols)
end
function statistics(X, pm, ifit)                              # (13)
    z = (X[:, pm.cols] .- pm.mu) ./ pm.sd; t = z * pm.Pa
    return vec(sum(t .^ 2 ./ pm.La', dims=2)), vec(sum((z .- t * pm.Pa') .^ 2, dims=2)), X[:, ifit]
end
alarm(over, nc=FDP["consecutive"]) = [i >= nc && all(over[i-nc+1:i]) for i in eachindex(over)]
function score_runs(TE, pm, ifit, lim, GT)                    # score the detector against the ground-truth file
    truth_runs = Dict(r["run"] => r for r in GT["runs"])
    score = Dict(k => Dict{String,Any}("det" => 0, "delays" => Float64[], "fa" => 0, "normal" => 0) for k in ("pca", "mhe_fit")); nF = 0
    runs = sort(unique(Int.(TE[:, 1]))); plots = []
    @printf("%-4s %-32s %-22s %-22s\n", "run", "fault (from the ground-truth file)", "PCA", "MHE fit statistic")
    for r in runs
        X = TE[TE[:, 1].==r, :]; t = X[:, 2]; t2, spe, fit = statistics(X, pm, ifit); g = truth_runs[r]; onset = g["onset_min"]
        al = Dict("pca" => alarm((t2 .> lim[1]) .| (spe .> lim[2])), "mhe_fit" => alarm(fit .> lim[3]))
        active = onset === nothing ? falses(length(t)) : t .> onset; nF += onset !== nothing; txt = String[]
        for k in ("pca", "mhe_fit")
            score[k]["normal"] += sum(.!active); score[k]["fa"] += sum(al[k][.!active])
            hit = t[active.&al[k]]
            if onset === nothing
                push!(txt, any(al[k]) ? "false alarm" : "no alarm")
            elseif !isempty(hit)
                score[k]["det"] += 1; push!(score[k]["delays"], hit[1] - onset); push!(txt, @sprintf("detected after %.0f min", hit[1] - onset))
            else
                push!(txt, "NOT detected")
            end
        end
        @printf("%-4d %-32s %-22s %-22s\n", r, g["fault_name"], txt...)
        pr = plot(t, max.(t2 ./ lim[1], 1e-3), yscale=:log10, label="T2 / limit", title=string("run ", r, ": ", g["fault_name"]), titlefontsize=7, xlabel="minutes", legend=(r == runs[1] ? :bottomright : false), legendfontsize=5)
        plot!(pr, t, max.(spe ./ lim[2], 1e-3), label="SPE / limit"); plot!(pr, t, max.(fit ./ lim[3], 1e-3), label="MHE fit / limit"); hline!(pr, [1.0], color=:black, ls=:dash, lw=0.7, label="")
        onset !== nothing && vline!(pr, [onset], color=:gray, ls=:dot, label="")
        push!(plots, pr)
    end
    return score, nF, plots
end

# %%
HAVE_FILES = all(isfile(FILES[k]) for k in ("train", "blind", "truth"))
if !HAVE_FILES
    println("Data files not found. Download them from the Case studies page (question 4) into this folder: ", [FILES[k] for k in ("train", "blind", "truth")])
else
    head, TR = loadcsv(FILES["train"]); _, TE = loadcsv(FILES["blind"])
    cols = [i for (i, h) in enumerate(head) if !(h in ("run", "time_min", "mhe_fit"))]; ifit = findfirst(==("mhe_fit"), head)
    pm = pca_fit(TR, cols)
    lim = [quantile(s, FDP["conf"]) for s in statistics(TR, pm, ifit)]
    @printf("components kept: %d of %d (%.1f %% of the variance) | limits: T2 %.3f, SPE %.3f, MHE fit %.4f\n", pm.a, length(cols), 100 * sum(pm.La) / sum(pm.lam), lim...)
    GT = JSON.parsefile(FILES["truth"])
    score, nF, plots = score_runs(TE, pm, ifit, lim, GT)
    println()
    for k in ("pca", "mhe_fit")
        s = score[k]; b = GT["baseline"][k]; delay = isempty(s["delays"]) ? NaN : mean(s["delays"])
        @printf("%-8s detection rate %.3f (twin %.3f) | mean delay %.2f min (twin %s) | false-alarm rate %.4f (twin %.4f)\n", k, s["det"] / nF, b["rate"], delay, string(b["delay"]), s["fa"] / s["normal"], b["far"])
        push!(RESULTS, string("Q4 ", k, " detection rate") => s["det"] / nF, string("Q4 ", k, " mean delay, min") => delay, string("Q4 ", k, " false-alarm rate") => s["fa"] / s["normal"])
    end
    display(plot(plots..., layout=(2, ceil(Int, length(plots) / 2)), size=(1300, 520)))
end

# %% [markdown]
# ## 11. Summary of the numbers computed in this notebook
#
# The numbers are also written to a JSON file, with all the closed-loop quantities of Sections 7 to 9.

# %%
for (k, v) in RESULTS; @printf("%-76s %s\n", k, v === nothing ? "not within the run" : @sprintf("%.4f", v)); end
no_rec(runs) = [Dict{String,Any}(String(k) => v for (k, v) in pairs(q) if k != :rec) for q in runs]
open("results_jump.json", "w") do io
    out = Dict{String,Any}(k => (v isa Number && isnan(v) ? nothing : v) for (k, v) in RESULTS)
    out["closed loop, all numbers"] = Dict("q1" => no_rec(CL1), "q2" => no_rec(CL2), "q3" => CL3)
    JSON.print(io, out, 1)
end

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
