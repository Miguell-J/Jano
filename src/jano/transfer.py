"""Planet-to-planet rendezvous problems, their verification and the result format read by ui/.

The transfer is heliocentric: the spacecraft leaves with the position and velocity of the
origin planet and must arrive with those of the target planet. Escape from and capture at
the planets are outside this model.
"""
import math

import numpy as np

from . import ephemeris
from .dynamics import propagate
from .indirect import G0, Problem, solve


def rendezvous(origin, target, departure_jd, tof_days, m0_kg=1000.0, m_dry_kg=200.0, isp_s=3000.0, f_max_n=0.5,
               source="elements"):
    """Problem of going from `origin` at `departure_jd` to `target` `tof_days` later.

    source="elements" uses the embedded JPL approximate elements; "horizons" asks JPL Horizons.
    """
    state = ephemeris.horizons_state if source == "horizons" else ephemeris.state
    r0, v0 = state(origin, departure_jd)
    rf, vf = state(target, departure_jd + tof_days)
    return Problem(r0, v0, rf, vf, tof_days * 86400.0, m0_kg, m_dry_kg, isp_s, f_max_n)


def replay(solution, rtol=1e-11, atol=1e-3):
    """Fly the thrust command of `solution` through jano.dynamics, in SI units.

    This is an independent check: it uses the propagator of dynamics.py and only the control,
    not the costates. Returns (position error m, velocity error m/s, final mass kg).
    """
    p = solution.problem
    x = np.r_[np.array(p.r0) * 1e3, np.array(p.v0) * 1e3, p.m0_kg]

    def sun(t):
        return [[0.0, 0.0, 0.0]], [p.mu * 1e9]

    for index, (t0, t1, _, _) in enumerate(solution.segments):
        if t1 <= t0:
            continue
        sol = propagate(x, (t0 * p.tu_s, t1 * p.tu_s), sun, lambda t, _x, i=index: solution.thrust(t, i),
                        p.isp_s, p.m_dry_kg, p.f_max_n, rtol=rtol, atol=atol, method="DOP853")
        if not sol.success or sol.status != 0:
            raise RuntimeError("replay stopped early: " + str(sol.message))
        x = sol.y[:, -1]
    return (float(np.linalg.norm(x[:3] - np.array(p.rf) * 1e3)),
            float(np.linalg.norm(x[3:6] - np.array(p.vf) * 1e3)), float(x[6]))


def sweep(origin, target, departure_jd, tofs_days, **vehicle):
    """Solve the same departure for several flight times. Returns {tof_days: Solution or None}.

    Each solve first tries the nearest fuel-optimal neighbour as a start, then a cold start.
    None marks a flight time with no solution found (too short for the thrust, as a rule).
    """
    out = {}
    for tof in tofs_days:
        near = [t for t, s in out.items() if s is not None and s.eps == 0.0]
        guess = out[min(near, key=lambda t: abs(t - tof))].z if near else None
        try:
            out[tof] = solve(rendezvous(origin, target, departure_jd, tof, **vehicle), guess=guess)
        except RuntimeError:
            out[tof] = None
    return out


def result(solution, origin, target, departure_jd, samples=160, check=True):
    """The solution as plain data, in the format described in docs/ui/SPEC.md (SI units)."""
    p = solution.problem
    d = solution.sample(samples)
    H = d["hamiltonian"]
    ce = p.isp_s * G0
    thrust_n = d["direction"] * (d["throttle"] * p.f_max_n)[:, None]
    metrics = {
        "fuel_kg": solution.propellant_kg,
        "final_mass_kg": solution.final_mass_kg,
        "delta_v_m_s": ce * math.log(p.m0_kg / solution.final_mass_kg),
        "burn_time_s": solution.burn_time_s,
        "thrust_arcs": solution.thrust_arcs,
        "constraint_violations": int(solution.final_mass_kg < p.m_dry_kg),
        "runtime_s": solution.runtime_s,
        "warm_start": solution.warm,
        "evaluations": solution.evaluations,
        "homotopy_eps": solution.eps,
        "optimality_gap_kg": solution.optimality_gap_kg,
        "shooting_residual": solution.residual,
        "hamiltonian_drift": float((H.max() - H.min()) / max(abs(H.mean()), 1e-300)),
    }
    if check:
        dr, dv, m = replay(solution)
        metrics.update(terminal_error_m=dr, terminal_velocity_error_m_s=dv, replay_final_mass_kg=m)
    return {
        "method": "pontryagin",
        "problem": {"origin": origin, "target": target, "epoch_jd": departure_jd, "tof_s": p.tof_s,
                    "m0_kg": p.m0_kg, "m_dry_kg": p.m_dry_kg, "isp_s": p.isp_s, "f_max_n": p.f_max_n,
                    "boundary": "heliocentric rendezvous, zero relative velocity at both planets",
                    "gravity": "Sun only"},
        "samples": {"t_s": d["t_s"].tolist(), "r_m": (d["r_km"] * 1e3).tolist(), "v_m_s": (d["v_km_s"] * 1e3).tolist(),
                    "m_kg": d["m_kg"].tolist(), "u_n": thrust_n.tolist(), "switching": d["switching"].tolist()},
        "switch_times_s": solution.switch_times_s,
        "metrics": metrics,
    }

