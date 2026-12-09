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
