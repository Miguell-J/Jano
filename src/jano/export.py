"""Solve a transfer for several flight times and write the results for the interface in ui/.

    python -m jano.export --origin earth --target mars --departure 2028-11-23 --tof 305 340

The output is a script that sets the global JANO_RESULTS, so the pages can read it when
opened straight from disk. The format of each result is described in docs/ui/SPEC.md.
"""
import argparse
import datetime
import json
import pathlib
import sys

from . import ephemeris
from .transfer import rendezvous, result
from .indirect import solve

DEFAULT_OUT = pathlib.Path(__file__).resolve().parents[2] / "ui" / "data" / "pontryagin.js"
DIGITS = {"t_s": 1, "r_m": 0, "v_m_s": 4, "m_kg": 4, "u_n": 6, "switching": 6}


def _round(value, digits):
    if isinstance(value, list):
        return [_round(v, digits) for v in value]
    return int(round(value)) if digits == 0 else round(value, digits)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--origin", default="earth", choices=ephemeris.NAMES)
    ap.add_argument("--target", default="mars", choices=ephemeris.NAMES)
    ap.add_argument("--departure", default="2028-11-23", help="YYYY-MM-DD, 00:00 TDB")
    ap.add_argument("--tof", type=float, nargs="+", default=[305, 280, 260, 320, 340, 360, 380, 400, 420, 440],
                    help="flight times in days; the first is solved from a cold start")
    ap.add_argument("--m0", type=float, default=1000.0, help="initial mass, kg")
    ap.add_argument("--dry", type=float, default=200.0, help="dry mass, kg")
    ap.add_argument("--isp", type=float, default=3000.0, help="specific impulse, s")
    ap.add_argument("--thrust", type=float, default=0.5, help="maximum thrust, N")
    ap.add_argument("--horizons", action="store_true", help="planet states from JPL Horizons (needs network)")
    ap.add_argument("--samples", type=int, default=120)
    ap.add_argument("--out", type=pathlib.Path, default=DEFAULT_OUT)
    a = ap.parse_args(argv)

    jd = ephemeris.julian_date(a.departure)
    source = "horizons" if a.horizons else "elements"
    results, solved = [], {}
    for tof in a.tof:
        problem = rendezvous(a.origin, a.target, jd, tof, a.m0, a.dry, a.isp, a.thrust, source)
        # Start from the nearest flight time already solved exactly, if any; the first one starts cold.
        guess = solved[min(solved, key=lambda t: abs(t - tof))] if solved else None
        try:
            s = solve(problem, guess=guess)
        except RuntimeError as err:
            print("%6.1f d  no solution (%s)" % (tof, err), file=sys.stderr)
            continue
        if s.eps == 0.0:
            solved[tof] = s.z
        r = result(s, a.origin, a.target, jd, a.samples)
        m = r["metrics"]
        print("%6.1f d  propellant %8.3f kg  thrust arcs %d  eps %-8.2g  terminal error %8.1f m  %5.1f s %s"
              % (tof, m["fuel_kg"], m["thrust_arcs"], m["homotopy_eps"], m["terminal_error_m"], m["runtime_s"],
                 "warm" if m["warm_start"] else "cold"))
        r["samples"] = {k: _round(v, DIGITS[k]) for k, v in r["samples"].items()}
        r["switch_times_s"] = _round(r["switch_times_s"], 1)
        r["problem"]["ephemeris"] = source
        results.append(r)
    results.sort(key=lambda r: r["problem"]["tof_s"])
    if not results:
        print("nothing solved; no file written", file=sys.stderr)
        return 1
    doc = {
        "generated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "generator": "python -m jano.export",
        "ephemeris": ("JPL Horizons, planet barycenters, ecliptic J2000" if a.horizons
                      else "JPL SSD approximate Keplerian elements, valid 1800 to 2050"),
        "results": results,
    }
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text("// Written by `python -m jano.export`; do not edit by hand.\n(typeof window !== 'undefined' ? window : globalThis).JANO_RESULTS = "
                     + json.dumps(doc, separators=(",", ":")) + ";\n", encoding="utf-8", newline="\n")
    print("wrote %s (%d results, %d kB)" % (a.out, len(results), a.out.stat().st_size // 1024))
    return 0


if __name__ == "__main__":
    sys.exit(main())
