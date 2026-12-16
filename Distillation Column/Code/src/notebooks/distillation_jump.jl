# %% [markdown]
# # Distillation column digital twin: model and case studies in JuMP
#
# This notebook was exported from the Case studies page of the distillation column digital twin. It contains the
# reduced column model that the twin's estimator and controller use, written in JuMP (Julia), with the parameter values of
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
# **Requirements.** Julia with the packages JuMP, Ipopt, Plots and JSON (the others used are standard libraries).
# Section 8 needs only the standard libraries, JSON and the files downloaded from the page.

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
# The next cell was written by the twin. It holds the values that the twin itself uses: column size, holdups, feed,
# thermodynamic constants, sensors, and the settings of the MHE and the MPC. Nothing below is typed by hand again.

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
# The twin has 11 sensors. Each has a sampling period, an internal delay and Gaussian noise. The estimator weights
# each measurement by the standard deviation $\sigma_m$ that it assumes for it. The table below is read from the twin.

# %%
@printf("%-8s %-28s %9s %8s %9s %12s\n", "tag", "measures", "period s", "delay s", "noise sd", "sigma (MHE)")
for s in P["sensors"]
    @printf("%-8s %-28s %9.0f %8.0f %9.4f %12.4f\n", s["tag"], s["name"], s["period"], s["delay"], s["noise"], s["sigma"])
end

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
# ## 4. Baseline: the operating point at the set-points
#
# The twin starts every case study from a column that the MPC has held at the set-points for 8 h. Here the same
# point is found directly: the steady state of equations (1) to (6) for which the distillate and the bottoms are at
# their set-points. The two unknown inputs are $R$ and $Q$. If the baseline duty is below the lower limit of the MPC,
# the optimal-control problems below use the baseline value as the lower limit instead, so that the baseline is allowed.

# %%
SP = P["sp"]
X0, R0, Q0 = steady_state(sp=SP)
@printf("baseline: R = %.3f, Q = %.3f kW\n", R0, Q0)
@printf("distillate %.2f %% ABV, bottoms %.4f %% ABV\n", abv_table(X0[1]), abv_table(X0[end]))
push!(RESULTS, "baseline R" => R0, "baseline Q kW" => Q0)
p1 = plot(0:N+1, 100 .* X0, marker=:circle, xlabel="stage (0 = reflux drum)", ylabel="ethanol in the liquid, mol %", legend=false)
p2 = plot(1:N+1, [bubble(v)[1] - 273.15 for v in X0[2:end]], marker=:circle, xlabel="stage", ylabel="bubble temperature, °C", legend=false)
plot(p1, p2, layout=(1, 2), size=(900, 320))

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
BAND = P["band"]; RUN_MIN = P["run_min"]; K_RUN = round(Int, RUN_MIN * 60 / H_STEP)
tmin = collect(0:K_RUN) .* H_STEP ./ 60.0

function optimal_control(sp; x0=X0, zF=nothing, u_prev=(R0, Q0))
    m = column_model(K_RUN; x0=x0, R=u_prev[1], Q=u_prev[2], zF=zF, free_inputs=true)
    Rm, Qm = m[:Rm], m[:Qm]; nm = length(Rm); cD, cB = sp[1], log10(sp[2])
    set_lower_bound.(Qm, min(MPCP["umin"][2], u_prev[2])); set_lower_bound.(Rm, min(MPCP["umin"][1], u_prev[1]))      # the baseline itself must be allowed
    dR(j) = Rm[j] - (j > 0 ? Rm[j-1] : u_prev[1]); dQ(j) = Qm[j] - (j > 0 ? Qm[j-1] : u_prev[2])
    @objective(m, Min, sum((H_STEP / TS) * (MPCP["w"][1] / MPCP["P"] * (m[:abvD][k] - cD)^2 + MPCP["w"][2] / MPCP["P"] * (log10e(m[:abvB][k]) - cB)^2) for k in 1:K_RUN)
        + sum(MPCP["r"][1] * dR(j)^2 + MPCP["r"][2] * dQ(j)^2 for j in 0:nm-1))                                             # (9)
    @constraint(m, [j=0:nm-1], -MPCP["dumax"][1] <= dR(j) <= MPCP["dumax"][1])                                            # (10)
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
    push!(RESULTS, @sprintf("Q1 settle min, step %+.1f", step) => Q1[step].settle)
end
plot(pa, pb, pc, layout=(1, 3), size=(1250, 330), left_margin=5Plots.mm, bottom_margin=5Plots.mm)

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
push!(RESULTS, "Q2 fixed inputs: distillate at the end, % ABV" => Q2["inputs held fixed"].Dend, "Q2 controlled: largest deviation, % ABV" => Q2["inputs re-optimised"].dev, "Q2 controlled: reflux ratio at the end" => Q2["inputs re-optimised"].R1)
plot(pa, pb, pc, layout=(1, 3), size=(1250, 330), left_margin=5Plots.mm, bottom_margin=5Plots.mm)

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

function mhe_objective!(m, c, xbar, thbar)                  # (11) for the window of samples c-HW .. c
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
push!(RESULTS, "Q3 RMS error, trays without a sensor, mol %" => rms(unsensed), "Q3 RMS error, trays with a thermometer, mol %" => rms(sensed))
for k in ("eta", "E", "zF"); push!(RESULTS, "Q3 mean estimate of " * k => mean(e.th[k] for e in est)); end
pa = bar(0:N+1, rmse, color=[i in unsensed ? :firebrick : :steelblue for i in 0:N+1], xlabel="stage (red: tray without a sensor)", ylabel="RMS error, mol %", legend=false)
pb = scatter(0:N+1, 100 .* est[end].truth, color=:black, label="true", xlabel="stage", ylabel="ethanol, mol %"); plot!(pb, 0:N+1, 100 .* est[end].x, color=:firebrick, label="estimate")
tt = [e.t for e in est]; pc = plot(xlabel="minutes")
for (k, col) in (("eta", :steelblue), ("E", :seagreen)); plot!(pc, tt, [e.th[k] for e in est], color=col, label=k); hline!(pc, [TH[k]], color=col, ls=:dash, lw=0.7, label=""); end
plot(pa, pb, pc, layout=(1, 3), size=(1250, 330), left_margin=5Plots.mm, bottom_margin=5Plots.mm)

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
# **Detector: PCA monitoring.** This is linear algebra, so Julia's LinearAlgebra is used and no optimizer is needed. The columns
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
loadcsv(name) = (split(strip(readline(name)), ","), readdlm(name, ',', Float64; skipstart=1))
function pca_fit(TR, cols)                                    # PCA model from the training data
    mu = mean(TR[:, cols], dims=1); sd = std(TR[:, cols], dims=1); Z = (TR[:, cols] .- mu) ./ sd
    eg = eigen(Symmetric(Z' * Z ./ (size(Z, 1) - 1))); order = sortperm(eg.values, rev=true); lam = eg.values[order]; vecs = eg.vectors[:, order]
    a = searchsortedfirst(cumsum(lam) ./ sum(lam), FDP["varExplained"] - 1e-12)
    return (mu=mu, sd=sd, Pa=vecs[:, 1:a], La=lam[1:a], lam=lam, a=a, cols=cols)
end
function statistics(X, pm, ifit)                              # (12)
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
# ## 9. Summary of the numbers computed in this notebook

# %%
for (k, v) in RESULTS; @printf("%-55s %s\n", k, v === nothing ? "not within the run" : @sprintf("%.4f", v)); end
open("results_jump.json", "w") do io; JSON.print(io, Dict(k => (v isa Number && isnan(v) ? nothing : v) for (k, v) in RESULTS), 1); end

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
