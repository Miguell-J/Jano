import numpy as np
from jano import ephemeris

# JPL Horizons, planet barycenters, heliocentric, ecliptic J2000, 2027-01-01 00:00 TDB (km, km/s).
# Retrieved from https://ssd.jpl.nasa.gov/api/horizons.api on 2026-12-15.
JD = 2461406.5
HORIZONS = {
    "earth": ((-2.541047480590650e7, 1.448936154946475e8, -8.935287214748561e3),
              (-2.982544951504148e1, -5.258485798178566e0, 4.875343952035482e-4)),
    "mars": ((-1.532446117500856e8, 1.927147721956801e8, 7.796052716044843e6),
             (-1.805050209328578e1, -1.301696781950783e1, 1.697758444657609e-1)),
}

def test_elements_against_horizons():
    for body, limit_km in (("earth", 5e3), ("mars", 2.5e4)):
        r, v = ephemeris.state(body, JD)
        assert np.linalg.norm(np.subtract(r, HORIZONS[body][0])) < limit_km
        assert np.linalg.norm(np.subtract(v, HORIZONS[body][1])) < 5e-3

def test_julian_date_round_trip():
    assert ephemeris.julian_date("2027-01-01") == JD
    assert ephemeris.julian_date("2000-01-01") == 2451544.5
    for iso in ("1999-12-31", "2028-02-29", "2028-11-23", "2049-12-31"):
        assert ephemeris.calendar_date(ephemeris.julian_date(iso)) == iso
