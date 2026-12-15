"""Fuel-optimal transfers by Pontryagin's principle (indirect shooting).

The problem is the one in docs/model.tex with fixed final time and a rendezvous
target, here under the gravity of one central body:

    r' = v,   v' = -mu r/|r|^3 + (F_max u / m) alpha,   m' = -F_max u / c_e,
    0 <= u <= 1,  |alpha| = 1,  minimize the propellant m(0) - m(T).

The costates are the gradient of the HJB value function along the optimal
trajectory. With rho = 1 - (c_e |lam_v| / m + lam_m) / lam_0 (the switching
function, equal to c_e (b - |p|) / lam_0 in the notation of model.tex), thrust
points along -lam_v, is off for rho > 0 and at F_max for rho < 0.

Bang-bang control makes plain shooting fragile, so the cost is deformed:

    J_eps = (F_max / c_e) * integral of [u - eps u (1 - u)] dt.

eps = 1 is the smooth "energy" problem, eps = 0 the fuel problem; the solver
walks eps from 1 to 0 (Bertrand and Epenoy). The costates and the multiplier
lam_0 of the cost are normalized to unit length, so initial guesses can be
drawn on a sphere (Jiang, Baoyin and Li).

Inside this module everything is in canonical units: length DU, time
TU = sqrt(DU^3 / mu), mass m(0). The public interface uses km, km/s, s, kg, N.
"""
from dataclasses import dataclass
import math
import time

import numpy as np
from scipy.integrate import solve_ivp
from scipy.optimize import root

from .ephemeris import AU_KM, GM_SUN

G0 = 9.80665
OFF, MID, ON = 0, 1, 2
EPS_SCHEDULE = (1.0, 0.6, 0.35, 0.2, 0.1, 0.05, 0.02, 0.01, 0.004, 0.001, 0.0)


@dataclass(frozen=True)
class Problem:
    r0: tuple       # km
    v0: tuple       # km/s
    rf: tuple       # km
    vf: tuple       # km/s
    tof_s: float
    m0_kg: float
    m_dry_kg: float
    isp_s: float
    f_max_n: float
    mu: float = GM_SUN  # km^3/s^2
    du_km: float = AU_KM

    @property
    def tu_s(self):
        return math.sqrt(self.du_km ** 3 / self.mu)

    @property
    def vu_km_s(self):
        return self.du_km / self.tu_s

    def canonical(self):
        """(x0, xf, T, thrust, exhaust velocity) in canonical units."""
        du, vu = self.du_km, self.vu_km_s
        x0 = [x / du for x in self.r0] + [x / vu for x in self.v0]
        xf = [x / du for x in self.rf] + [x / vu for x in self.vf]
        accel_unit = du * 1000.0 / self.tu_s ** 2  # m/s^2
        return x0, xf, self.tof_s / self.tu_s, self.f_max_n / self.m0_kg / accel_unit, self.isp_s * G0 / (vu * 1000.0)


def _switching(y, c, lam0):
    lv = math.sqrt(y[10] * y[10] + y[11] * y[11] + y[12] * y[12])
    return 1.0 - (c * lv / y[6] + y[13]) / lam0


def _throttle(rho, eps):
    if rho > eps:
        return 0.0
    if rho < -eps:
        return 1.0
    return 0.5 - rho / (2.0 * eps)


def _rhs(regime, eps, thrust, c, lam0):
    def f(t, y):
        rx, ry, rz, vx, vy, vz, m, lrx, lry, lrz, lvx, lvy, lvz, lm = y.tolist()
        r2 = rx * rx + ry * ry + rz * rz
        r3 = r2 * math.sqrt(r2)
        lv = math.sqrt(lvx * lvx + lvy * lvy + lvz * lvz)
        if regime == OFF:
            u = 0.0
        elif regime == ON:
            u = 1.0
        else:
            u = 0.5 - (1.0 - (c * lv / m + lm) / lam0) / (2.0 * eps)
        k = -thrust * u / (m * lv) if lv > 0.0 else 0.0
        d = 3.0 * (rx * lvx + ry * lvy + rz * lvz) / (r2 * r3)
        return [vx, vy, vz,
                -rx / r3 + k * lvx, -ry / r3 + k * lvy, -rz / r3 + k * lvz,
                -thrust * u / c,
                lvx / r3 - d * rx, lvy / r3 - d * ry, lvz / r3 - d * rz,
                -lrx, -lry, -lrz,
                -thrust * u * lv / (m * m)]
    return f


def _event(offset, direction, c, lam0):
    def g(t, y):
        return _switching(y, c, lam0) - offset
    g.terminal = True
    g.direction = direction
    return g


def _extremum(t, y):
    # d(rho)/dt has the sign of lam_v . lam_r, whatever the thrust, so this vanishes at the extrema of rho.
    return y[10] * y[7] + y[11] * y[8] + y[12] * y[9]


def _consistent(regime, rho, eps, slack=1e-12):
    if regime == OFF:
        return rho >= eps - slack
    if regime == ON:
        return rho <= -eps + slack
    return -eps - slack <= rho <= eps + slack


def flow(z, eps, x0, T, thrust, c, rtol=1e-11, atol=1e-13, dense=False):
    """Integrate states and costates from t = 0 to T for the unknowns z = (lam_r, lam_v, lam_m, lam_0).

    Integration stops and restarts at every change of thrust regime, so no step straddles a kink.
    It also stops at every extremum of the switching function: if rho is then on the wrong side
    of a threshold, a short thrust or coast arc was stepped over, and the last step is redone
    finely to find it. Without this the result would jump as arcs appear and disappear.

    Returns the final 14-vector, or (final, pieces) with dense=True, where each piece is
    (t_start, t_end, regime, dense solution). Consecutive pieces may share a regime.
    """
    lam0 = z[7]
    y = np.array(list(x0) + [1.0] + list(z[:7]), dtype=float)
    rho = _switching(y, c, lam0)
    regime = OFF if rho > eps else ON if rho < -eps else MID
    if eps == 0.0 and regime == MID:
        regime = OFF
    t, pieces, ext_dir = 0.0, [], 0
    for _ in range(1000):
        if regime == OFF:
            events, after = [_event(eps, -1, c, lam0)], [MID if eps > 0.0 else ON]
        elif regime == ON:
            events, after = [_event(-eps, 1, c, lam0)], [MID if eps > 0.0 else OFF]
        else:
            events, after = [_event(eps, 1, c, lam0), _event(-eps, -1, c, lam0)], [OFF, ON]
        g0 = _extremum(t, y)
        if abs(g0) > 1e-12:
            ext_dir = -1 if g0 > 0.0 else 1

        def extremum(s, w):
            return _extremum(s, w)
        extremum.terminal, extremum.direction = True, ext_dir
        rhs = _rhs(regime, eps, thrust, c, lam0)
        sol = solve_ivp(rhs, (t, T), y, method="DOP853", rtol=rtol, atol=atol,
                        events=events + [extremum], dense_output=dense)
        if sol.status < 0:
            raise ArithmeticError(sol.message)
        t_end, y_end = sol.t[-1], sol.y[:, -1]
        if sol.status == 0:
            pieces.append((t, t_end, regime, sol.sol))
            return (y_end, pieces) if dense else y_end
        fired = [i for i, te in enumerate(sol.t_events) if len(te)][0]
        if fired < len(after):
            pieces.append((t, t_end, regime, sol.sol))
            regime, t, y = after[fired], t_end, y_end
            continue
        # Stopped at an extremum of rho.
        if _consistent(regime, _switching(y_end, c, lam0), eps) or len(sol.t) < 2:
            pieces.append((t, t_end, regime, sol.sol))
            t, y, ext_dir = t_end, y_end, -ext_dir
            continue
        a, ya = sol.t[-2], sol.y[:, -2]
        redo = solve_ivp(rhs, (a, t_end), ya, method="DOP853", rtol=rtol, atol=atol, events=events,
                         dense_output=dense, max_step=(t_end - a) / 16.0)
        if redo.status < 0:
            raise ArithmeticError(redo.message)
        if a > t:
            pieces.append((t, a, regime, sol.sol))
        pieces.append((a, redo.t[-1], regime, redo.sol))
        t, y = redo.t[-1], redo.y[:, -1]
        if redo.status == 1:
            regime = after[[i for i, te in enumerate(redo.t_events) if len(te)][0]]
        else:
            ext_dir = -ext_dir
    raise ArithmeticError("too many thrust switches")


def _residual(z, eps, x0, xf, T, thrust, c):
    if z[7] <= 1e-9:
        return [1e3] * 8
    try:
        y = flow(z, eps, x0, T, thrust, c)
    except (ArithmeticError, ValueError, ZeroDivisionError):
        return [1e3] * 8
    return [y[i] - xf[i] for i in range(6)] + [y[13], float(np.dot(z, z)) - 1.0]


def _solve_eps(z, eps, args, tol, watch=None):
    fun = _residual
    if watch is not None:
        def fun(zz, *a):
            res = _residual(zz, *a)
            watch(zz, eps, res)
            return res
    # "eps" is MINPACK's estimate of the relative noise in the residual; it sets the finite-difference step.
    sol = root(fun, z, args=(eps,) + args, method="hybr", tol=1e-13, options={"eps": 1e-10, "maxfev": 400})
    x, err, nfev = sol.x, float(np.max(np.abs(sol.fun))), sol.nfev
    if tol <= err < 1e-4:
        # Close but stuck: Levenberg-Marquardt copes better with a nearly singular Jacobian.
        lm = root(fun, x, args=(eps,) + args, method="lm", options={"eps": 1e-5, "xtol": 1e-14, "ftol": 1e-14, "maxiter": 400})
        lm_err = float(np.max(np.abs(lm.fun)))
        nfev += lm.nfev
        if lm_err < err:
            x, err = lm.x, lm_err
    return x, err, nfev, err < tol


@dataclass
class Solution:
    problem: Problem
    z: np.ndarray            # converged unknowns, canonical
    eps: float               # 0 for the fuel-optimal solution
    residual: float          # largest shooting residual, canonical units
    evaluations: int         # shooting-function evaluations, all homotopy steps
    runtime_s: float
    history: list            # (eps, residual, evaluations) per homotopy step
    warm: bool               # True if it converged straight from the `guess` of a neighbour
    segments: list           # (t0, t1, regime, dense solution), canonical; neighbours may share a regime

    def sample(self, n=240):
        """States, costates and control on a time grid that contains every switching time.

        Returns a dict of arrays: t_s, r_km, v_km_s, m_kg, throttle, direction, switching,
        hamiltonian. At a switch the time appears twice, once on each side.
        """
        p = self.problem
        x0, xf, T, thrust, c = p.canonical()
        lam0 = self.z[7]
        out = {k: [] for k in ("t_s", "r_km", "v_km_s", "m_kg", "throttle", "direction", "switching", "hamiltonian")}
        for t0, t1, regime, dense in self.segments:
            k = max(2, int(round(n * (t1 - t0) / T)) + 1)
            for t in np.linspace(t0, t1, k):
                y = dense(t)
                rho = _switching(y, c, lam0)
                u = 0.0 if regime == OFF else 1.0 if regime == ON else min(1.0, max(0.0, 0.5 - rho / (2.0 * self.eps)))
                lv = float(np.linalg.norm(y[10:13]))
                r = float(np.linalg.norm(y[:3]))
                H = (float(np.dot(y[7:10], y[3:6])) - float(np.dot(y[10:13], y[:3])) / r ** 3
                     - thrust * u * lv / y[6] - y[13] * thrust * u / c
                     + lam0 * thrust / c * (u - self.eps * u * (1.0 - u)))
                out["t_s"].append(t * p.tu_s)
                out["r_km"].append(y[:3] * p.du_km)
                out["v_km_s"].append(y[3:6] * p.vu_km_s)
                out["m_kg"].append(y[6] * p.m0_kg)
                out["throttle"].append(u)
                out["direction"].append(-y[10:13] / lv)
                out["switching"].append(rho)
                out["hamiltonian"].append(H)
        return {k: np.array(v) for k, v in out.items()}

    @property
    def final_mass_kg(self):
        return float(self.segments[-1][3](self.segments[-1][1])[6] * self.problem.m0_kg)

    @property
    def propellant_kg(self):
        return self.problem.m0_kg - self.final_mass_kg

    @property
    def switch_times_s(self):
        """Times at which the thrust regime changes."""
        seg = self.segments
        return [seg[i][1] * self.problem.tu_s for i in range(len(seg) - 1) if seg[i][2] != seg[i + 1][2]]

    @property
    def thrust_arcs(self):
        """Number of separate thrust arcs."""
        regimes = [seg[2] != OFF for seg in self.segments if seg[1] > seg[0]]
        return sum(1 for i, on in enumerate(regimes) if on and (i == 0 or not regimes[i - 1]))

    @property
    def optimality_gap_kg(self):
        """Upper bound on propellant above the fuel optimum: eps F_max T / (4 c_e). Zero when eps = 0."""
        p = self.problem
        return self.eps * p.f_max_n * p.tof_s / (4.0 * p.isp_s * G0)

    @property
    def burn_time_s(self):
        """Thrusting time, counted at full thrust: the integral of the throttle."""
        p = self.problem
        return self.propellant_kg * p.isp_s * G0 / p.f_max_n

    def thrust(self, t_s, piece=None):
        """Thrust vector in newtons at time t_s: the open-loop command of this solution.

        `piece` selects an entry of `segments`; give it at a switching time, where the
        command is two-valued.
        """
        p = self.problem
        t = min(max(t_s / p.tu_s, 0.0), self.segments[-1][1])
        if piece is None:
            piece = next(i for i, seg in enumerate(self.segments) if t <= seg[1])
        _, _, regime, dense = self.segments[piece]
        if regime == OFF:
            return np.zeros(3)
        y = dense(t)
        c = p.canonical()[4]
        u = 1.0 if regime == ON else min(1.0, max(0.0, 0.5 - _switching(y, c, self.z[7]) / (2.0 * self.eps)))
        return -p.f_max_n * u * y[10:13] / np.linalg.norm(y[10:13])


def solve(problem, guess=None, seed=0, attempts=20, tol=1e-9, schedule=EPS_SCHEDULE, accept_eps=1e-3, progress=None):
    """Solve the transfer by homotopy from the energy problem (eps = 1) to the fuel problem (eps = 0).

    `guess` is the converged z of a fuel-optimal neighbour (another flight time, say); it is
    tried first. Otherwise random starts on the unit sphere are tried for the energy problem
    and eps is walked down `schedule`.

    If the walk stalls at some eps <= accept_eps, that solution is returned with its eps
    recorded: its propellant exceeds the optimum by at most `Solution.optimality_gap_kg`.
    Raises RuntimeError if no start converges (typically: the flight time is too short for
    the thrust available) or the walk stalls earlier.

    `progress`, if given, is called with a dict after every shot (one integration of the
    trajectory) and at the end of every root search: stage ("warm", "start" or "homotopy"),
    attempt (random start number), eps, z (the unknowns of that shot), residual (largest
    component), residuals (all eight: final position, final velocity, lam_m(T), |z| - 1, in
    canonical units), shots (count so far), step_done and, when step_done, ok. It only observes.
    """
    start = time.perf_counter()
    x0, xf, T, thrust, c = problem.canonical()
    args = (x0, xf, T, thrust, c)
    history, evaluations = [], 0
    where = {"stage": "warm", "attempt": 0, "shots": 0}

    def watch(zz, e, res):
        where["shots"] += 1
        progress(dict(where, eps=e, z=np.array(zz, dtype=float), residual=float(np.max(np.abs(res))),
                      residuals=[float(v) for v in res], step_done=False))

    def search(z0, e):
        out = _solve_eps(z0, e, args, tol, watch if progress else None)
        if progress:
            progress(dict(where, eps=e, z=np.array(out[0], dtype=float), residual=out[1],
                          residuals=[float(v) for v in _residual(out[0], e, *args)], step_done=True, ok=out[3]))
        return out

    def finish(z, eps, err, warm=False):
        _, segments = flow(z, eps, x0, T, thrust, c, dense=True)
        return Solution(problem, np.array(z), eps, err, evaluations, time.perf_counter() - start, history, warm, segments)

    if guess is not None:
        z, err, nfev, ok = search(np.array(guess, dtype=float), 0.0)
        evaluations += nfev
        if ok:
            history.append((0.0, err, nfev))
            return finish(z, 0.0, err, warm=True)

    rng = np.random.default_rng(seed)
    z = None
    for attempt in range(attempts):
        where.update(stage="start", attempt=attempt + 1)
        trial = rng.normal(size=8)
        trial[7] = abs(trial[7])
        trial /= np.linalg.norm(trial)
        cand, err, nfev, ok = search(trial, schedule[0])
        evaluations += nfev
        if ok:
            z = cand
            history.append((schedule[0], err, nfev))
            break
    if z is None:
        raise RuntimeError("no random start converged for the energy problem")

    eps = schedule[0]
    where["stage"] = "homotopy"
    for target in schedule[1:]:
        while eps > target:
            step = eps - target
            for _ in range(5):
                cand, err, nfev, ok = search(z, eps - step)
                evaluations += nfev
                if ok:
                    z, eps = cand, eps - step
                    history.append((eps, err, nfev))
                    break
                step *= 0.5
            else:
                if eps <= accept_eps:
                    return finish(z, eps, history[-1][1])
                raise RuntimeError("homotopy stalled at eps = %g" % eps)
    return finish(z, eps, history[-1][1])
