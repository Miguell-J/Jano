import numpy as np
import pytest
from jano import ephemeris
from jano.indirect import solve
from jano.transfer import rendezvous, replay

JD = ephemeris.julian_date("2028-11-23")

@pytest.fixture(scope="module")
def earth_mars():
    return solve(rendezvous("earth", "mars", JD, 305.0))

def test_fuel_optimal_solution_converges(earth_mars):
    s = earth_mars
    assert s.eps == 0.0
    assert s.residual < 1e-9
    assert s.thrust_arcs == 2
    np.testing.assert_allclose(s.propellant_kg, 216.9885, atol=1e-3)

def test_necessary_conditions(earth_mars):
    d = earth_mars.sample(200)
    # Bang-bang: the throttle is 0 or 1, and follows the sign of the switching function.
    assert set(np.unique(d["throttle"])) <= {0.0, 1.0}
    inside = np.abs(d["switching"]) > 1e-6
    assert np.all((d["switching"][inside] < 0) == (d["throttle"][inside] == 1.0))
    # Sun-only gravity does not depend on time, so the Hamiltonian is a constant of the motion.
    H = d["hamiltonian"]
    assert (H.max() - H.min()) < 1e-8 * abs(H.mean())
    assert d["m_kg"].min() >= earth_mars.problem.m_dry_kg
    assert np.all(np.diff(d["m_kg"]) <= 1e-9)

def test_control_reaches_target_in_independent_propagator(earth_mars):
    dr, dv, mass = replay(earth_mars)
    assert dr < 1e3      # m, over a 5e11 m flight
    assert dv < 1e-3     # m/s
    np.testing.assert_allclose(mass, earth_mars.final_mass_kg, atol=1e-6)

def test_too_short_a_flight_is_reported():
    with pytest.raises(RuntimeError):
        solve(rendezvous("earth", "mars", JD, 150.0), attempts=3)

def test_outer_planet_from_the_lambert_primer():
    # Random starts never converged for this flight; the start built on Lambert's solution does at once.
    s = solve(rendezvous("earth", "jupiter", 2461745.0, 1317.0), attempts=0)  # noon of 5 Dec 2027
    assert s.eps == 0.0 and s.residual < 1e-9 and s.thrust_arcs == 3
    np.testing.assert_allclose(s.propellant_kg, 418.075, atol=1e-2)
    dr, dv, _ = replay(s)
    assert dr < 1e4 and dv < 1e-2  # m and m/s, over a 2e12 m flight

def test_thrust_short_of_the_flight_is_named():
    # In 193 days the default engine cannot reach Venus; the method finds the transfer with a little more thrust and says so.
    with pytest.raises(RuntimeError, match=r"no solution below 0\.5\d+ N of thrust"):
        solve(rendezvous("earth", "venus", 2461788.0, 193.0), attempts=4)
