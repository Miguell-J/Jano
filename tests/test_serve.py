import json
import threading
import urllib.error
import urllib.request

import pytest
from jano import ephemeris
from jano.indirect import solve
from jano.serve import LIMITS, make_server, shot, solve_request, validate
from jano.transfer import rendezvous

BASE = {"origin": "earth", "target": "mars", "departure": "2028-11-23"}


def test_validate_fills_defaults():
    p = validate(dict(BASE))
    assert p["departure_jd"] == ephemeris.julian_date("2028-11-23")
    assert p["m0_kg"] == LIMITS["m0_kg"][2] and p["source"] == "elements"


@pytest.mark.parametrize("change", [
    {"target": "earth"},                 # same as the origin
    {"target": "pluto"},
    {"departure": "next year"},
    {"departure": "2100-01-01"},         # outside the ephemeris
    {"m0_kg": 100, "m_dry_kg": 200},     # dry mass above the initial mass
    {"f_max_n": 0},
    {"isp_s": "fast"},
    {"source": "almanac"},
])
def test_validate_rejects(change):
    with pytest.raises(ValueError):
        validate(dict(BASE, **change))


def test_progress_only_observes():
    jd = ephemeris.julian_date("2028-11-23")
    problem = rendezvous("earth", "mars", jd, 305.0)
    seen = []
    watched = solve(problem, progress=seen.append)
    plain = solve(problem)
    assert watched.propellant_kg == plain.propellant_kg
    assert seen[-1]["step_done"] and seen[-1]["ok"] and seen[-1]["eps"] == 0.0
    assert {s["stage"] for s in seen} == {"primer", "homotopy"} and {s["thrust_scale"] for s in seen} == {1.0}
    assert seen[-1]["shots"] == sum(1 for s in seen if not s["step_done"])
    # The last shot, as the interface draws it: an arc that ends on the target.
    last = shot(problem, seen[-1])
    assert last["miss_km"] < 1.0 and len(last["xyz_km"]) == len(last["throttle"]) == len(last["t_frac"]) and len(last["xyz_km"][0]) == 3
    assert set(last["throttle"]) <= {0.0, 1.0}
    # A warm start from that solution reports a single stage.
    again = []
    near = solve(rendezvous("earth", "mars", jd, 308.0), guess=watched.z, progress=again.append)
    assert near.warm and {s["stage"] for s in again} == {"warm"}


def test_solve_request_changes_with_initial_mass():
    reports = []
    light, z = solve_request(validate(dict(BASE, tof_days=305, m0_kg=700)), report=reports.append)
    assert z is not None and light["problem"]["m0_kg"] == 700 and light["problem"]["ephemeris"] == "elements"
    assert light["metrics"]["terminal_error_m"] < 1e3
    assert 100 < light["metrics"]["fuel_kg"] < 216.9   # less mass to move than the 1000 kg case
    assert reports and reports[-1]["step_done"] and reports[-1]["ok"]


@pytest.fixture()
def server():
    srv = make_server(port=0)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield "http://127.0.0.1:%d" % srv.server_address[1]
    srv.shutdown()
    srv.server_close()


def _get(url):
    with urllib.request.urlopen(url, timeout=10) as r:
        return r.status, r.read()


def test_server_status_pages_and_errors(server):
    code, body = _get(server + "/api/status")
    status = json.loads(body)
    assert code == 200 and status["solver"] == "pontryagin" and status["schedule"][0] == 1.0 and status["schedule"][-1] == 0.0
    code, body = _get(server + "/index.html")
    assert code == 200 and b"JANO" in body
    for request in (urllib.request.Request(server + "/api/solve", data=b'{"origin": "earth", "target": "earth"}', method="POST"),
                    urllib.request.Request(server + "/api/solve", data=b"not json", method="POST"),
                    urllib.request.Request(server + "/api/job?id=99")):
        with pytest.raises(urllib.error.HTTPError) as err:
            urllib.request.urlopen(request, timeout=10)
        assert err.value.code in (400, 404) and "error" in json.loads(err.value.read())
