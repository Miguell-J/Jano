# JANO — Autonomous Optimal Spacecraft Navigation

Research software for fuel-optimal spacecraft transfers and feedback guidance.

## Scope
Newtonian translational dynamics, multi-body gravity, variable mass, bounded thrust, terminal orbital constraints. Research prototype, not flight software.

## Roadmap
1. Validate Kepler propagation.
2. Add JPL ephemerides and local spherical harmonic gravity.
3. Solve constrained transfers by direct optimization and Pontryagin.
4. Benchmark reduced-dimensional HJB solvers.
5. Compare neural value functions, RL and MPC under perturbations.

## Setup
```sh
python -m pip install -e '.[dev]'
pytest
```

Mathematical formulation: [docs/model.tex](docs/model.tex).

## Interface prototype
A browser interface lives in [ui/](ui/): pick an origin and a destination among the eight planets, a departure date and a flight time, and inspect the two-impulse Lambert reference transfer over time. It runs entirely in the browser, with planetary data from NASA/JPL (approximate Keplerian elements, DE440 GM values, mean radii). It does not call the Python package yet; the methods of roadmap steps 3 to 5 appear as unavailable.

Open `ui/index.html` in a browser, or serve the folder:
```sh
python -m http.server 8765 --directory ui
```

Checks that need only Node:
```sh
node ui/tools/smoke.cjs
```

Specification, data sources and the proposed result format for the solvers: [docs/ui/SPEC.md](docs/ui/SPEC.md) (in Portuguese).
