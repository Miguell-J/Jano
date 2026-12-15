"""Lambert's problem and the primer vector of its two-impulse solution.

`lambert` finds the conic through two positions in a given time, for less than one revolution
(universal variables; Bate, Mueller and White, section 5.3). `primer` integrates Lawden's primer
vector along that conic: the direction an optimal thrust would take, which is what the costate of
velocity is, up to sign and scale. `jano.indirect` uses it to start the shooting.

Any consistent units; mu defaults to 1 (canonical units).
"""
import math

import numpy as np
from scipy.integrate import solve_ivp
from scipy.optimize import brentq


def _stumpff(z):
    """C(z) and S(z)."""
    if z > 1e-6:
        s = math.sqrt(z)
        return (1.0 - math.cos(s)) / z, (s - math.sin(s)) / (s * z)
    if z < -1e-6:
        s = math.sqrt(-z)
        return (math.cosh(s) - 1.0) / -z, (math.sinh(s) - s) / (s * -z)
    return 0.5 - z / 24.0, 1.0 / 6.0 - z / 120.0


def lambert(r1, r2, tof, mu=1.0, prograde=True):
    """Velocities at r1 and r2 of the conic that joins them in `tof`, in less than one revolution.

    prograde=True takes the arc that turns counterclockwise seen from +z, as the planets do.
    Raises ValueError when the two positions are aligned with the centre (the plane is undefined).
    """
    r1, r2 = np.asarray(r1, dtype=float), np.asarray(r2, dtype=float)
    n1, n2 = float(np.linalg.norm(r1)), float(np.linalg.norm(r2))
    cos_t = float(np.dot(r1, r2)) / (n1 * n2)
    theta = math.acos(max(-1.0, min(1.0, cos_t)))
    if (np.cross(r1, r2)[2] < 0.0) == prograde:
        theta = 2.0 * math.pi - theta
    if abs(math.sin(theta)) < 1e-9:
        raise ValueError("the positions are aligned with the centre")
    a = math.sin(theta) * math.sqrt(n1 * n2 / (1.0 - math.cos(theta)))

    def y(z):
        c, s = _stumpff(z)
        return n1 + n2 + a * (z * s - 1.0) / math.sqrt(c)

    def f(z):
        c, s = _stumpff(z)
        yy = y(z)
        return (yy / c) ** 1.5 * s + a * math.sqrt(yy) - math.sqrt(mu) * tof

    # f grows with z, from -sqrt(mu) tof where the time of flight tends to zero up to infinity at one revolution.
    hi = 4.0 * math.pi ** 2 - 1e-6
    lo = -4.0 * math.pi ** 2
    if y(lo) <= 0.0:
        # Arc shorter than half a turn: y vanishes at some z, and the time of flight with it.
        below, above = lo, hi
        for _ in range(200):
            mid = 0.5 * (below + above)
            if y(mid) > 0.0:
                above = mid
            else:
                below = mid
        lo = above
    else:
        while f(lo) > 0.0:
            lo *= 4.0
            if lo < -1e7 or y(lo) <= 0.0:
                raise ValueError("no conic joins the positions in this time")
    if f(lo) > 0.0:
        raise ValueError("no conic joins the positions in this time")
    z = brentq(f, lo, hi, xtol=1e-14, rtol=1e-14, maxiter=200)
    yy = y(z)
    ff, g, gdot = 1.0 - yy / n1, a * math.sqrt(yy / mu), 1.0 - yy / n2
    return (r2 - ff * r1) / g, (gdot * r2 - r1) / g


def primer(r1, v1, tof, p_start, p_end, mu=1.0, samples=200):
    """Primer vector along the coast arc from (r1, v1), with the given values at its two ends.

    The primer obeys p'' = G(r) p, with G the gravity gradient. Returns (p'(0), times, |p| at
    those times).
    """
    def rhs(t, w):
        r = w[:3]
        d2 = float(np.dot(r, r))
        d = math.sqrt(d2)
        grad = (3.0 * np.outer(r, r) / d2 - np.eye(3)) * (mu / (d2 * d))
        basis = w[6:].reshape(6, 6)  # columns: the six solutions of (p, p') started from the identity
        top, bottom = basis[3:], grad @ basis[:3]
        return np.concatenate([w[3:6], -mu * r / (d2 * d), np.vstack([top, bottom]).ravel()])

    w0 = np.concatenate([np.asarray(r1, dtype=float), np.asarray(v1, dtype=float), np.eye(6).ravel()])
    sol = solve_ivp(rhs, (0.0, tof), w0, method="DOP853", rtol=1e-10, atol=1e-12, dense_output=True)
    if sol.status != 0:
        raise ArithmeticError(sol.message)
    end = sol.y[6:, -1].reshape(6, 6)
    p_start, p_end = np.asarray(p_start, dtype=float), np.asarray(p_end, dtype=float)
    rate = np.linalg.solve(end[:3, 3:], p_end - end[:3, :3] @ p_start)
    times = np.linspace(0.0, tof, samples)
    start = np.concatenate([p_start, rate])
    norms = np.array([float(np.linalg.norm((sol.sol(t)[6:].reshape(6, 6) @ start)[:3])) for t in times])
    return rate, times, norms
