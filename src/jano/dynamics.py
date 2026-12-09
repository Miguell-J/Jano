"""Point-mass gravity and ideal variable-mass thrust."""
import numpy as np
from scipy.integrate import solve_ivp

G0 = 9.80665

def gravity(r, positions, mu):
    r = np.asarray(r, dtype=float)
    d = r - np.asarray(positions, dtype=float)
    radii = np.linalg.norm(d, axis=1)
    if np.any(radii == 0):
        raise ValueError("Point-mass singularity")
    return -np.sum(np.asarray(mu)[:, None] * d / radii[:, None]**3, axis=0)

def rhs(t, x, ephemeris, thrust, isp, dry_mass, max_thrust):
    r, v, m = x[:3], x[3:6], x[6]
    if m <= 0 or isp <= 0:
        raise ValueError("Mass and specific impulse must be positive")
    positions, mu = ephemeris(t)
    u = np.asarray(thrust(t, x), dtype=float)
    norm = np.linalg.norm(u)
    if norm > max_thrust + 1e-10:
        raise ValueError("Thrust limit exceeded")
    if m <= dry_mass:
        u = np.zeros(3)
        norm = 0.0
    return np.r_[v, gravity(r, positions, mu) + u/m, -norm/(isp*G0)]

def propagate(x0, span, ephemeris, thrust, isp, dry_mass, max_thrust, **kwargs):
    if x0[6] < dry_mass or dry_mass <= 0:
        raise ValueError("Invalid initial mass")
    def depleted(t, x):
        return x[6] - dry_mass
    depleted.terminal = True
    depleted.direction = -1
    return solve_ivp(lambda t,x: rhs(t,x,ephemeris,thrust,isp,dry_mass,max_thrust),
                     span, x0, events=depleted, **kwargs)
