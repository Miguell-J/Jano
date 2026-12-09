import numpy as np
from jano.dynamics import gravity, propagate

def test_gravity():
    np.testing.assert_allclose(gravity([2,0,0], [[0,0,0]], [4]), [-1,0,0])

def test_circular_orbit():
    mu, r = 3.986004355e14, 7e6
    v = np.sqrt(mu/r)
    x = np.array([r,0,0,0,v,0,1000.])
    T = 2*np.pi*r/v
    sol = propagate(x, (0,T), lambda t: ([[0,0,0]],[mu]),
                    lambda t,x: np.zeros(3), 300, 500, 10,
                    rtol=1e-10, atol=1e-8)
    assert sol.success
    np.testing.assert_allclose(sol.y[:3,-1], x[:3], atol=0.1)
    assert sol.y[6,-1] == x[6]
