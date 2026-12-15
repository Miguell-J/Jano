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

## Fuel-optimal transfers
`jano.indirect` solves the fixed-time, minimum-propellant rendezvous of `docs/model.tex` by Pontryagin's principle: single shooting on the costates, with a homotopy from the energy-optimal to the bang-bang fuel-optimal control. Gravity is the Sun's only, for now. `jano.ephemeris` holds the JPL planetary data and `jano.transfer` builds planet-to-planet problems and replays a solution's thrust command through `jano.dynamics` as an independent check.

```sh
python -m jano.export --origin earth --target mars --departure 2028-11-23 --tof 305 340
```

solves those flight times and writes `ui/data/pontryagin.js`, which the interface reads. Add `--horizons` to take the planet states from JPL Horizons.

## Interface prototype
A browser interface lives in [ui/](ui/): pick an origin and a destination among the eight planets, a departure date and a flight time, and inspect the two-impulse Lambert reference transfer over time. Planetary data come from NASA/JPL (approximate Keplerian elements, DE440 GM values, mean radii). For Earth to Mars it also shows the fuel-optimal continuous-thrust transfers computed by this package; the other methods of the roadmap appear as unavailable.

Open `ui/index.html` in a browser, or serve the folder:
```sh
python -m http.server 8765 --directory ui
```

Checks that need only Node:
```sh
node ui/tools/smoke.cjs
```

Specification, data sources and the proposed result format for the solvers: [docs/ui/SPEC.md](docs/ui/SPEC.md) (in Portuguese).
