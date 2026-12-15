"""Planetary constants and approximate ephemerides from NASA/JPL.

Positions come from the Keplerian elements and rates of JPL SSD, "Approximate
Positions of the Planets", Table 1 (valid 1800 AD to 2050 AD):
https://ssd.jpl.nasa.gov/planets/approx_pos.html

GM values are those of JPL DE440 (https://ssd.jpl.nasa.gov/astro_par.html) and
mean radii those of https://ssd.jpl.nasa.gov/planets/phys_par.html.

Frame: heliocentric, mean ecliptic and equinox of J2000. Units: km, km/s, days
(Julian dates, TDB). "earth" is the Earth-Moon barycenter, as in the JPL table.

These elements are good to a few thousand km for the inner planets and to
hundreds of thousands of km for Jupiter and Saturn. `horizons_state` asks JPL
Horizons for a precise state instead; it needs network access.
"""
import math

AU_KM = 149597870.7
GM_SUN = 132712440041.279419  # km^3/s^2, DE440
J2000 = 2451545.0

# name: (GM km^3/s^2, mean radius km, Horizons barycenter id,
#        [a au, e, I deg, L deg, long.peri deg, long.node deg], rates per Julian century)
BODIES = {
    "mercury": (22031.868551, 2439.4, 1,
                (0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593),
                (0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081)),
    "venus": (324858.592, 6051.8, 2,
              (0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255),
              (0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418)),
    "earth": (398600.435507, 6371.0084, 3,
              (1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0),
              (0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0)),
    "mars": (42828.375816, 3389.5, 4,
             (1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891),
             (0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343)),
    "jupiter": (126712764.1, 69911.0, 5,
                (5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909),
                (-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106)),
    "saturn": (37940584.8418, 58232.0, 6,
               (9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448),
               (-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794)),
    "uranus": (5794556.4, 25362.0, 7,
               (19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503),
               (-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589)),
    "neptune": (6836527.10058, 24622.0, 8,
                (30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574),
                (0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664)),
}
NAMES = tuple(BODIES)


def gm(body):
    return BODIES[body][0]


def radius(body):
    return BODIES[body][1]


def position(body, jd):
    """Heliocentric position in km at Julian date `jd` (TDB)."""
    _, _, _, el, rate = BODIES[body]
    T = (jd - J2000) / 36525.0
    a, e, inc, L, lp, node = (x + dx * T for x, dx in zip(el, rate))
    a *= AU_KM
    inc, node = math.radians(inc), math.radians(node)
    w = math.radians(lp) - node
    M = math.remainder(math.radians(L - lp), 2.0 * math.pi)
    E = M + e * math.sin(M)
    for _ in range(12):
        E -= (E - e * math.sin(E) - M) / (1.0 - e * math.cos(E))
    xp, yp = a * (math.cos(E) - e), a * math.sqrt(1.0 - e * e) * math.sin(E)
    cw, sw, cn, sn, ci, si = math.cos(w), math.sin(w), math.cos(node), math.sin(node), math.cos(inc), math.sin(inc)
    return ((cw * cn - sw * sn * ci) * xp + (-sw * cn - cw * sn * ci) * yp,
            (cw * sn + sw * cn * ci) * xp + (-sw * sn + cw * cn * ci) * yp,
            sw * si * xp + cw * si * yp)


def state(body, jd):
    """Heliocentric position (km) and velocity (km/s). Velocity is a central difference over half a day."""
    r = position(body, jd)
    a, b = position(body, jd - 0.25), position(body, jd + 0.25)
    return r, tuple((q - p) / 43200.0 for p, q in zip(a, b))


def julian_date(iso):
    """Julian date at 00:00 of a calendar date given as 'YYYY-MM-DD'."""
    y, m, d = (int(s) for s in iso.split("-"))
    a = (14 - m) // 12
    yy, mm = y + 4800 - a, m + 12 * a - 3
    return d + (153 * mm + 2) // 5 + 365 * yy + yy // 4 - yy // 100 + yy // 400 - 32045 - 0.5


def calendar_date(jd):
    """Calendar date 'YYYY-MM-DD' of a Julian date (the day that contains it)."""
    n = int(math.floor(jd + 0.5))
    a = n + 32044
    b = (4 * a + 3) // 146097
    c = a - 146097 * b // 4
    d = (4 * c + 3) // 1461
    e = c - 1461 * d // 4
    m = (5 * e + 2) // 153
    return "%04d-%02d-%02d" % (100 * b + d - 4800 + m // 10, m + 3 - 12 * (m // 10), e - (153 * m + 2) // 5 + 1)


def horizons_state(body, jd, timeout=30.0):
    """Heliocentric state from JPL Horizons (planet barycenter, ecliptic J2000). Needs network access."""
    from urllib.parse import urlencode
    from urllib.request import Request, urlopen

    q = {"format": "text", "COMMAND": "'%d'" % BODIES[body][2], "OBJ_DATA": "'NO'", "MAKE_EPHEM": "'YES'",
         "EPHEM_TYPE": "'VECTORS'", "CENTER": "'500@10'", "TLIST": "'%.6f'" % jd, "TLIST_TYPE": "'JD'",
         "TIME_TYPE": "'TDB'", "VEC_TABLE": "'2'", "REF_PLANE": "'ECLIPTIC'", "REF_SYSTEM": "'ICRF'",
         "OUT_UNITS": "'KM-S'", "CSV_FORMAT": "'YES'"}
    req = Request("https://ssd.jpl.nasa.gov/api/horizons.api?" + urlencode(q), headers={"User-Agent": "jano-navigation"})
    with urlopen(req, timeout=timeout) as res:
        text = res.read().decode("utf-8", "replace")
    if "$$SOE" not in text:
        raise RuntimeError("Horizons returned no vectors for %s: %s" % (body, text[:300]))
    f = [s.strip() for s in text.split("$$SOE")[1].strip().splitlines()[0].split(",")]
    return tuple(float(x) for x in f[2:5]), tuple(float(x) for x in f[5:8])
