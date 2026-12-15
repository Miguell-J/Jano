import numpy as np
import pytest
from scipy.integrate import solve_ivp

from jano.lambert import lambert, primer


def kepler(r, v, t):
    def rhs(_, w):
        return np.concatenate([w[3:], -w[:3] / np.linalg.norm(w[:3]) ** 3])
    w = solve_ivp(rhs, (0.0, t), np.concatenate([r, v]), method="DOP853", rtol=1e-12, atol=1e-13).y[:, -1]
    return w[:3], w[3:]


@pytest.mark.parametrize("r, v, t", [
    ([1.0, 0.0, 0.0], [0.0, 1.1, 0.1], 2.0),      # less than half a turn
    ([1.0, 0.0, 0.1], [0.0, 0.9, 0.05], 0.6),     # a short arc
    ([1.0, 0.0, 0.0], [0.1, 1.25, 0.0], 5.0),     # past half a turn of an eccentric ellipse
    ([1.0, 0.0, 0.0], [0.0, 1.4, 0.2], 9.0),      # most of a turn
    ([1.0, 0.0, 0.0], [0.0, 1.5, 0.1], 3.0),      # a hyperbola
])
def test_lambert_recovers_the_orbit(r, v, t):
    r, v = np.array(r), np.array(v)
    r2, v2 = kepler(r, v, t)
    v_start, v_end = lambert(r, r2, t)
    np.testing.assert_allclose(v_start, v, atol=1e-9)
    np.testing.assert_allclose(v_end, v2, atol=1e-9)


def test_lambert_refuses_aligned_positions():
    with pytest.raises(ValueError):
        lambert([1.0, 0.0, 0.0], [-2.0, 0.0, 0.0], 3.0)


def test_primer_meets_both_ends_and_follows_the_variational_equation():
    r, v, t = np.array([1.0, 0.0, 0.0]), np.array([0.1, 1.2, 0.1]), 4.0
    a, b = np.array([0.0, 1.0, 0.0]), np.array([0.6, 0.0, 0.8])
    rate, times, norms = primer(r, v, t, a, b)
    assert times[0] == 0.0 and times[-1] == t
    np.testing.assert_allclose([norms[0], norms[-1]], [1.0, 1.0], atol=1e-9)
    # The primer is a variation of the orbit: shifting the start by (h a, h rate) shifts the end position by h b.
    h = 1e-6
    shifted, _ = kepler(r + h * a, v + h * rate, t)
    base, _ = kepler(r, v, t)
    np.testing.assert_allclose((shifted - base) / h, b, atol=1e-4)
