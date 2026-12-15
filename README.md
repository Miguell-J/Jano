# JANO — Autonomous Optimal Spacecraft Navigation

Research software for fuel-optimal spacecraft transfers and feedback guidance.

## Scope
Newtonian translational dynamics, multi-body gravity, variable mass, bounded thrust, terminal orbital constraints. Research prototype, not flight software.

## Roadmap
The numerical core is planned in Rust. What exists today is the Python package and the browser interface below, which serve as the reference for the port.

1. **JANO 0.1, Astrodynamics Core.** Multi-revolution Lambert, planetary ephemerides, porkchop plots, Keplerian and numerical propagation, launch-window search, mass and propellant budget.
2. **JANO 0.2, High-Fidelity Dynamics.** N-body gravity, spherical harmonics, solar radiation pressure, atmospheric drag, relativistic perturbations, finite thrust and variable mass.
3. **JANO 0.3, Trajectory Optimization.** Direct optimization, multiple shooting, direct collocation, Pontryagin's maximum principle, multi-objective optimization, low-thrust transfers.
4. **JANO 0.4, Advanced Mission Design.** Gravity assists, multi-target missions, halo and Lissajous orbits, Lagrange points, invariant manifolds, ballistic capture, low-energy transfers.
5. **JANO 0.5, Optimal Feedback Control.** Hamilton-Jacobi-Bellman, LQR and nonlinear control, model predictive control, neural approximation of the value function, autonomous trajectory correction.
6. **JANO 0.6, Autonomous Navigation.** EKF and UKF, optical navigation, sensor simulation, uncertainty propagation, robust and stochastic control, real-time replanning.
7. **JANO 0.7, Spacecraft Digital Twin.** Rigid-body dynamics, attitude control, reaction wheels and thrusters, power budget, interplanetary communications, thermal constraints, fault simulation.
8. **JANO 1.0, Integrated Mission Platform.** Mission configuration language, Python API, parallel simulation runs, automatic scientific reports, benchmarks against real missions, mathematical and computational documentation.

## Setup
```sh
python -m pip install -e '.[dev]'
pytest
```

Mathematical formulation: [docs/model.tex](docs/model.tex).

## Fuel-optimal transfers
`jano.indirect` solves the fixed-time, minimum-propellant rendezvous of `docs/model.tex` by Pontryagin's principle: single shooting on the costates, with a homotopy from the energy-optimal to the bang-bang fuel-optimal control. The shooting starts from Lawden's primer vector along the two-impulse Lambert solution (`jano.lambert`), which is what lets it reach Jupiter; Saturn and beyond, and durations far from the Lambert window, do not converge yet. Gravity is the Sun's only, for now. `jano.ephemeris` holds the JPL planetary data and `jano.transfer` builds planet-to-planet problems and replays a solution's thrust command through `jano.dynamics` as an independent check.

```sh
python -m jano.export --origin earth --target mars --departure 2028-11-23 --tof 305 340
```

solves those flight times and writes `ui/data/pontryagin.js`, which the interface reads. Add `--horizons` to take the planet states from JPL Horizons.

## Interface prototype
A browser interface lives in [ui/](ui/): pick an origin and a destination among the eight planets, a departure date, a flight time and a vehicle (initial and dry mass, specific impulse, thrust, parking orbits), and inspect the transfer over time in a 3D view of the solar system with the 20 major moons, a camera that orbits any planet or the spacecraft, a mission sequence, and playback at an adjustable speed. The page is laid out as a workbench in the manner of GMAT and EMTG (resource tree, mission sequence, orbit view, event report, message window), with a dark and a light theme. Planetary and satellite data come from NASA/JPL (approximate Keplerian elements, DE440 GM values, mean radii, satellite tables, Horizons vectors).

Two methods are available: the two-impulse Lambert reference, computed in the page, and the fuel-optimal continuous-thrust transfers of this package. To solve new problems from the page, with the solver's shots drawn as it works, start the local server:
```sh
python -m jano.serve        # then open http://127.0.0.1:8765
```
It uses only the standard library and listens on this machine only. Without it (`ui/index.html` opened from disk, or `python -m http.server 8765 --directory ui`) the page still shows the Lambert reference and the solutions written by `python -m jano.export`.

Checks that need only Node:
```sh
node ui/tools/smoke.cjs
```

Specification, data sources and the proposed result format for the solvers: [docs/ui/SPEC.md](docs/ui/SPEC.md) (in Portuguese).
