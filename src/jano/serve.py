"""Serve the interface in ui/ and solve transfers when it asks.

    python -m jano.serve              # then open http://127.0.0.1:8765

Besides the static pages, the server answers on the same address:

    GET  /api/status          what the solver accepts
    POST /api/solve           JSON body with the problem; answers {"job": n}
    GET  /api/job?id=n        state of a job, the shot it is on while it runs, and its result when done
    POST /api/cancel?id=n     stop a running job

Each solve runs in a process of its own, so it can be stopped and has a time limit. Exact
solutions are kept in memory and used as starting points for later problems of the same pair.
The server listens only on the local machine unless --host says otherwise.
"""
import argparse
import functools
import http.server
import json
import math
import multiprocessing
import os
import pathlib
import threading
import time
import urllib.parse

# The problems here have 8 unknowns and 14 equations: threads in the linear algebra library bring nothing,
# and each one reserves memory of its own. With many of them, a solver process on a machine short of memory
# stalled inside the library instead of failing. This has to be set before numpy is first imported.
for _name in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_name, "1")

from . import ephemeris
from .export import DIGITS, _round
from .indirect import EPS_SCHEDULE

UI_DIR = pathlib.Path(__file__).resolve().parents[2] / "ui"

# name: (lowest, highest, default); the defaults are the vehicle of ui/data/pontryagin.js
LIMITS = {
    "tof_days": (10.0, 20000.0, 305.0),
    "m0_kg": (1.0, 1e6, 1000.0),
    "m_dry_kg": (0.1, 1e6, 200.0),
    "isp_s": (100.0, 20000.0, 3000.0),
    "f_max_n": (1e-4, 1e6, 0.5),
    "samples": (40, 400, 120),
    "time_limit_s": (5.0, 1800.0, 240.0),
}
SOURCES = ("elements", "horizons")
ATTEMPTS = 20  # random starts tried for the energy problem before giving up


def validate(raw):
    """Check a request and fill in the defaults. Raises ValueError with a message for the user."""
    if not isinstance(raw, dict):
        raise ValueError("the request must be a JSON object")
    p = {}
    for key in ("origin", "target"):
        if raw.get(key) not in ephemeris.NAMES:
            raise ValueError("%s must be one of: %s" % (key, ", ".join(ephemeris.NAMES)))
        p[key] = raw[key]
    if p["origin"] == p["target"]:
        raise ValueError("origin and target must differ")
    try:
        p["departure_jd"] = (float(raw["departure_jd"]) if "departure_jd" in raw
                             else ephemeris.julian_date(str(raw.get("departure", ""))))
    except (TypeError, ValueError):
        raise ValueError("departure must be a date, YYYY-MM-DD") from None
    if not 2378496.5 <= p["departure_jd"] <= 2469807.5:
        raise ValueError("departure must be between 1800 and 2050, where the ephemeris is valid")
    for key, (low, high, default) in LIMITS.items():
        try:
            value = float(raw.get(key, default))
        except (TypeError, ValueError):
            raise ValueError("%s must be a number" % key) from None
        if not math.isfinite(value) or not low <= value <= high:
            raise ValueError("%s must be between %g and %g" % (key, low, high))
        p[key] = int(value) if key == "samples" else value
    if p["m_dry_kg"] >= p["m0_kg"]:
        raise ValueError("the dry mass must be below the initial mass")
    p["source"] = raw.get("source", "elements")
    if p["source"] not in SOURCES:
        raise ValueError("source must be one of: " + ", ".join(SOURCES))
    return p


def shot(problem, info, points=64):
    """What one shot of the solver looks like: its arc, throttle and how far it ends from the target.

    `info` is what jano.indirect.solve passes to `progress`. The miss distances come from the
    solver's own residuals. The arc is integrated again here at a loose tolerance, which is
    enough to draw it. Returns plain data for the interface.
    """
    from .indirect import MID, OFF, _switching, flow

    out = {k: info[k] for k in ("stage", "attempt", "eps", "shots", "step_done")}
    out["thrust_scale"] = scale = float(info.get("thrust_scale", 1.0))  # the shot may be of a problem with more thrust
    out["ok"] = bool(info.get("ok", False))
    out["residual"] = float(info["residual"])
    z, res = info["z"], info["residuals"]
    x0, xf, T, thrust, c = problem.canonical()
    thrust *= scale
    if z[7] <= 1e-9 or res[0] == 1e3:
        return out  # outside the domain of the shooting function; nothing to draw
    out.update(miss_km=sum(v * v for v in res[:3]) ** 0.5 * problem.du_km,
               miss_km_s=sum(v * v for v in res[3:6]) ** 0.5 * problem.vu_km_s)
    try:
        y, pieces = flow(z, info["eps"], x0, T, thrust, c, rtol=1e-7, atol=1e-9, dense=True)
    except (ArithmeticError, ValueError, ZeroDivisionError):
        return out
    xyz, u = [], []
    for t0, t1, regime, dense in pieces:
        if t1 <= t0:
            continue
        for t in [t0 + (t1 - t0) * i / (n - 1) for n in [max(2, int(round(points * (t1 - t0) / T)) + 1)] for i in range(n)]:
            w = dense(t)
            rho = _switching(w, c, z[7])
            xyz.append([round(float(w[i]) * problem.du_km) for i in range(3)])
            u.append(0.0 if regime == OFF else round(min(1.0, max(0.0, 0.5 - rho / (2.0 * info["eps"]))), 3) if regime == MID else 1.0)
    out.update(xyz_km=xyz, throttle=u, t_frac=_fractions(pieces, points, T))
    return out


def _fractions(pieces, points, T):
    out = []
    for t0, t1, _, _ in pieces:
        if t1 <= t0:
            continue
        n = max(2, int(round(points * (t1 - t0) / T)) + 1)
        out.extend(round((t0 + (t1 - t0) * i / (n - 1)) / T, 5) for i in range(n))
    return out


def solve_request(p, guess=None, report=None, interval=0.1):
    """Solve a validated request. Returns (result in the format of docs/ui/SPEC.md, z or None).

    `report`, if given, receives shot(...) for the shots of the solver, at most one every
    `interval` seconds plus the last one of each root search.
    """
    from .indirect import solve
    from .transfer import rendezvous, result

    problem = rendezvous(p["origin"], p["target"], p["departure_jd"], p["tof_days"], p["m0_kg"], p["m_dry_kg"],
                         p["isp_s"], p["f_max_n"], p["source"])
    last = [0.0]

    def progress(info):
        now = time.perf_counter()
        if info["step_done"] or now - last[0] >= interval:
            last[0] = now
            report(shot(problem, info))

    s = solve(problem, guess=guess, attempts=ATTEMPTS, progress=progress if report else None)
    r = result(s, p["origin"], p["target"], p["departure_jd"], p["samples"])
    r["samples"] = {k: _round(v, DIGITS[k]) for k, v in r["samples"].items()}
    r["switch_times_s"] = _round(r["switch_times_s"], 1)
    r["problem"]["ephemeris"] = p["source"]
    return r, (list(map(float, s.z)) if s.eps == 0.0 else None)


def _work(p, guess, pipe):
    try:
        r, z = solve_request(p, guess, report=lambda s: pipe.send({"shot": s}))
        pipe.send({"result": r, "z": z})
    except Exception as err:  # the message goes to the interface
        pipe.send({"error": "%s" % err, "kind": type(err).__name__})
    finally:
        pipe.close()


class Jobs:
    """Runs one solve at a time and remembers exact solutions as starting points."""

    NEAR = 1.0  # e.g. 200 days of departure, or a factor e in thrust acceleration

    def __init__(self):
        self.lock = threading.Lock()
        self.jobs = {}
        self.known = []  # (request, z)
        self.count = 0

    def _guess(self, p):
        """z of the nearest exact solution for the same pair, if one is near; all distances are relative.

        A far neighbour can lead the shooting to a different local solution than a cold start,
        so beyond NEAR the problem starts cold.
        """
        best, best_d = None, self.NEAR
        for q, z in self.known:
            if (q["origin"], q["target"], q["source"]) != (p["origin"], p["target"], p["source"]):
                continue
            d = (abs(q["departure_jd"] - p["departure_jd"]) / 200.0 + abs(q["tof_days"] / p["tof_days"] - 1.0)
                 + abs(math.log(q["f_max_n"] / q["m0_kg"]) - math.log(p["f_max_n"] / p["m0_kg"]))
                 + abs(math.log(q["isp_s"] / p["isp_s"])))
            if d < best_d:
                best, best_d = z, d
        return best

    def busy(self):
        return any(j["state"] == "running" for j in self.jobs.values())

    def start(self, p):
        with self.lock:
            if self.busy():
                raise RuntimeError("another problem is being solved")
            self.count += 1
            ctx = multiprocessing.get_context("spawn")
            recv, send = ctx.Pipe(duplex=False)
            guess = self._guess(p)
            proc = ctx.Process(target=_work, args=(p, guess, send), daemon=True)
            job = {"id": self.count, "state": "running", "started": time.time(), "request": p, "process": proc,
                   "warm_guess": guess is not None, "shot": None, "steps": []}
            self.jobs[job["id"]] = job
            proc.start()
            send.close()
        threading.Thread(target=self._watch, args=(job, recv), daemon=True).start()
        return job["id"]

    def _watch(self, job, recv):
        deadline = job["started"] + job["request"]["time_limit_s"]
        message = None
        while job["state"] == "running":
            try:
                if recv.poll(0.2):
                    message = recv.recv()
                    if "shot" not in message:
                        break
                    job["shot"], message = message["shot"], None
                    if job["shot"]["step_done"]:  # one line per root search: what was tried and whether it held
                        job["steps"].append({k: job["shot"][k] for k in ("stage", "attempt", "eps", "residual", "ok")})
                    continue
            except (EOFError, OSError):
                break
            if time.time() > deadline:
                job["process"].terminate()
                with self.lock:
                    if job["state"] == "running":
                        job.update(state="failed", error="no solution within %g s" % job["request"]["time_limit_s"],
                                   kind="Timeout")
                break
        job["process"].join(5)
        with self.lock:
            job["elapsed_s"] = time.time() - job["started"]
            if job["state"] != "running":
                return
            if message is None:
                job.update(state="failed", error="the solver process ended without an answer", kind="Crash")
            elif "error" in message:
                job.update(state="failed", error=message["error"], kind=message["kind"])
            else:
                job.update(state="done", result=message["result"])
                if message["z"] is not None:
                    self.known.append((job["request"], message["z"]))

    def cancel(self, job_id):
        with self.lock:
            job = self.jobs.get(job_id)
            if job is None:
                return False
            if job["state"] == "running":
                job.update(state="cancelled", elapsed_s=time.time() - job["started"])
                job["process"].terminate()
            return True

    def view(self, job_id):
        job = self.jobs.get(job_id)
        if job is None:
            return None
        out = {"id": job["id"], "state": job["state"], "warm_guess": job["warm_guess"],
               "elapsed_s": job.get("elapsed_s", time.time() - job["started"])}
        for key in ("result", "error", "kind"):
            if key in job:
                out[key] = job[key]
        if job["state"] == "running":
            out.update(shot=job["shot"], steps=list(job["steps"]))
        return out


class Handler(http.server.SimpleHTTPRequestHandler):
    jobs = None  # set by make_server
    server_version = "jano"

    def log_message(self, fmt, *args):
        if self.path.startswith("/api/job"):
            return  # polled once a second
        super().log_message(fmt, *args)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, code, body):
        data = json.dumps(body, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _id(self):
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        try:
            return int(query.get("id", [""])[0])
        except ValueError:
            return -1

    def do_GET(self):
        path = urllib.parse.urlsplit(self.path).path
        if path == "/api/status":
            return self._json(200, {"solver": "pontryagin", "busy": self.jobs.busy(), "bodies": list(ephemeris.NAMES),
                                    "sources": list(SOURCES), "known": len(self.jobs.known),
                                    "schedule": list(EPS_SCHEDULE), "attempts": ATTEMPTS,
                                    "limits": {k: {"min": v[0], "max": v[1], "default": v[2]} for k, v in LIMITS.items()}})
        if path == "/api/job":
            job = self.jobs.view(self._id())
            return self._json(200, job) if job else self._json(404, {"error": "no such job"})
        if path.startswith("/api/"):
            return self._json(404, {"error": "no such endpoint"})
        return super().do_GET()

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        if path == "/api/cancel":
            return self._json(200, {"cancelled": True}) if self.jobs.cancel(self._id()) else self._json(404, {"error": "no such job"})
        if path != "/api/solve":
            return self._json(404, {"error": "no such endpoint"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 65536:
                raise ValueError("the request needs a JSON body of at most 64 kB")
            request = validate(json.loads(self.rfile.read(length).decode("utf-8")))
        except (ValueError, UnicodeDecodeError) as err:
            return self._json(400, {"error": str(err)})
        try:
            return self._json(202, {"job": self.jobs.start(request)})
        except RuntimeError as err:
            return self._json(409, {"error": str(err)})


def make_server(host="127.0.0.1", port=8765, directory=UI_DIR):
    handler = functools.partial(Handler, directory=str(directory))
    Handler.jobs = Jobs()
    return http.server.ThreadingHTTPServer((host, port), handler)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--host", default="127.0.0.1", help="address to listen on; the default accepts only this machine")
    ap.add_argument("--port", type=int, default=8765)
    a = ap.parse_args(argv)
    server = make_server(a.host, a.port)
    print("JANO at http://%s:%d  (Ctrl+C to stop)" % (a.host, server.server_address[1]))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
