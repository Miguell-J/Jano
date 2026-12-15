// Headless sanity checks for the interface logic. Run: node ui/tools/smoke.cjs
// Exits with a non-zero status if any check fails. No network access.
'use strict';
const path = require('path');
const { JanoCore } = require(path.join(__dirname, '..', 'js', 'jano-core.js'));
const { Transferencia } = require(path.join(__dirname, '..', 'js', 'transferencia.js'));
const { Comparacao } = require(path.join(__dirname, '..', 'js', 'comparacao.js'));
const { Validacao } = require(path.join(__dirname, '..', 'js', 'validacao.js'));

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (detail ? '  (' + detail + ')' : ''));
  if (!ok) failed++;
}

const core = new JanoCore();
const fs = require('fs'), dataFile = path.join(__dirname, '..', 'data', 'pontryagin.js');
if (fs.existsSync(dataFile)) require(dataFile);

// Ephemeris against a JPL Horizons vector retrieved on 2026-12-15:
// Mars barycenter, heliocentric, ecliptic J2000, 2027-01-01 00:00 TDB, km.
const horizonsMars = [-1.532446117500856e8, 1.927147721956801e8, 7.796052716044843e6];
const mars = core.pos(3, core.jdOf('2027-01-01'));
const marsErr = Math.hypot(mars[0] - horizonsMars[0], mars[1] - horizonsMars[1], mars[2] - horizonsMars[2]);
check('Mars position within 25,000 km of Horizons', marsErr < 25000, marsErr.toFixed(0) + ' km');

// Earth to Mars reference transfer.
const veh = { cap: true, isp: 450, dry: 200, F: 400 };
const win = core.bestWindow(2, 3, core.jdOf('2026-12-15'), true);
const mis = core.mission(2, 3, win.jd, win.tof, veh);
check('Earth-Mars window found', !!mis, core.isoOf(win.jd) + ', ' + win.tof + ' d');
check('Earth-Mars total delta-v between 5 and 7 km/s', mis.L.dv > 5 && mis.L.dv < 7, mis.L.dv.toFixed(3) + ' km/s');
check('Integrated arc closes on the planet within 1,000 km', mis.close < 1000, mis.close.toFixed(1) + ' km');
check('Mass decreases and stays positive', mis.mT > 0 && mis.mT < mis.m1 && mis.m1 < 1000, mis.mT.toFixed(1) + ' kg');

// Flyby must cost no arrival burn.
const fly = core.leg(2, 4, win.jd, 900, false);
check('Flyby has zero arrival delta-v', fly && fly.dv2 === 0);

// Every origin and destination pair must produce a transfer.
let pairs = 0, solved = 0;
for (let o = 0; o < 8; o++) for (let d = 0; d < 8; d++) {
  if (o === d) continue;
  pairs++;
  const w = core.bestWindow(o, d, core.jdOf('2026-12-15'), false);
  if (core.mission(o, d, w.jd, w.tof, { cap: false, isp: 450, dry: 200, F: 400 })) solved++;
}
check('All ' + pairs + ' planet pairs solve', solved === pairs, solved + ' solved');

// The reference scales with the initial mass and depends on the parking altitudes.
{
  const w = core.bestWindow(2, 3, core.jdOf('2026-12-15'), true), veh = { cap: true, isp: 450, dry: 200, F: 400 };
  const a = core.mission(2, 3, w.jd, w.tof, Object.assign({ m0: 1000 }, veh)), b = core.mission(2, 3, w.jd, w.tof, Object.assign({ m0: 2500 }, veh));
  check('Propellant scales with the initial mass', Math.abs(b.fuel / a.fuel - 2.5) < 1e-9 && Math.abs(b.L.dv - a.L.dv) < 1e-12, a.fuel.toFixed(1) + ' kg at 1000 kg, ' + b.fuel.toFixed(1) + ' kg at 2500 kg');
  const hi = core.leg(2, 3, w.jd, w.tof, true, 35786, 300);
  check('A higher departure orbit changes the departure impulse', Math.abs(hi.dv1 - a.L.dv1) > 0.5, a.L.dv1.toFixed(2) + ' km/s from 300 km, ' + hi.dv1.toFixed(2) + ' km/s from 35786 km');
}

// Moons: 20 of them, each on an orbit of the size in the JPL table and with the period the fit found.
{
  const moons = core.moons(), jd = core.jdOf('2030-01-01');
  const sizes = moons.every((m) => { const r = Math.hypot.apply(null, core.satPos(m, jd)); return r > m.a * (1 - m.e) * 0.999999 && r < m.a * (1 + m.e) * 1.000001; });
  check('Moons: ' + moons.length + ' with positions inside their orbits', moons.length === 20 && sizes);
  const m = moons[0], p0 = core.satPos(m, jd), p1 = core.satPos(m, jd + m.per);
  check('The Moon returns after one sidereal period', Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) < 0.02 * m.a, m.per.toFixed(4) + ' d');
  check('Sphere of influence of the Earth', Math.abs(core.soi(2, jd) - 924650) < 2000, Math.round(core.soi(2, jd)) + ' km');
}

// Views render without a DOM.
const t = new Transferencia().renderVals();
check('Transferência renders', typeof t.dvTot === 'string' && t.ticks.length > 1, t.ctx);
const c = new Comparacao().renderVals();
check('Comparação renders', typeof c.lDv === 'string', 'Lambert ' + c.lDv + ' km/s, Hohmann ' + c.hDv + ' km/s');
const v = new Validacao();
check('Validação: orbit closes at a 10 s step', v.renderVals().closeOk === true);
v.setState({ h: 60 });
check('Validação: orbit fails to close at a 60 s step', v.renderVals().closeBad === true);

// Results written by `python -m jano.export`, if present.
const res = core.results(2, 3);
if (res.length) {
  const view = new Transferencia();
  view.renderVals().pickPmp();
  const p = view.renderVals();
  check('Pontryagin results load and render', p.isPmp === true && p.rhoPath.length > 100 && p.thrBand.length > 10, res.length + ' flight times, showing ' + p.tofLabel + ' d, ' + p.fuelKg + ' kg');
  const F = core.flown(res[0]), last = F.rec[F.rec.length - 1];
  check('Pontryagin arc ends at the destination of this ephemeris', last.dd < 1, last.dd.toFixed(4) + ' km');
  check('Every result reports its independent terminal error', res.every((r) => r.metrics.terminal_error_m < 1000), 'largest ' + Math.max.apply(null, res.map((r) => r.metrics.terminal_error_m)).toFixed(1) + ' m');
  view.renderVals().setD({ target: { value: '4' } });
  check('Leaving the solved pair returns to Lambert', view.renderVals().isLam === true);
  // The 3D view: every camera builds a finite frame, and the moons appear when the view is on their planet.
  const cams = new Transferencia(), { camera } = require('../js/scene3d.js');
  const finite = (f) => f.bodies.every((b) => b.p.concat([b.r]).every(isFinite)) && f.lines.every((l) => l.polys.every((q) => q.length % 3 === 0 && q.every(isFinite)));
  const arcOf = (f) => f.lines[7].polys[0].length + f.lines[8].polys[0].length;
  let drawn = 0;
  ['sun', 'craft', '0', '1', '2', '3', '4', '5', '6', '7'].forEach((cam) => { cams.renderVals().setCam({ target: { value: cam } }); cams.renderVals(); if (finite(cams._frame) && arcOf(cams._frame) > 60) drawn++; });
  check('All 10 centers of the 3D view build a finite frame with the arc', drawn === 10, drawn + ' of 10');
  cams.renderVals().setCam({ target: { value: '5' } });
  const sat = cams.renderVals(), satMoons = cams._frame.bodies.filter((b) => b.min === 1.8).length;
  check('Centered on Saturn, its seven moons are drawn', satMoons === 7 && sat.moonRows.length === 7, sat.fov);
  cams.renderVals().zoomIn();
  check('Zoom narrows the field', cams.renderVals().fov !== sat.fov, sat.fov + ' to ' + cams.renderVals().fov);
  // The camera: the point it looks at lands in the middle of the view, and from the top x points right and y up.
  const top = camera(-90, 89.5, 800, 600), mid3 = top.project([0, 0, 0]), px = top.project([0.1, 0, 0]), py = top.project([0, 0.1, 0]);
  check('Camera: center, and x right and y up seen from the top', Math.abs(mid3[0] - 400) < 1e-6 && Math.abs(mid3[1] - 300) < 1e-6 && px[0] > 400 && Math.abs(px[1] - 300) < 1 && py[1] < 300 && Math.abs(py[0] - 400) < 1e-6 && top.project([0, 0, 2]) === null);
  const side = camera(-90, 0, 800, 600), up = side.project([0, 0, 0.1]);
  check('Camera: from the side the ecliptic north points up, one unit is ' + side.scale.toFixed(0) + ' px at the center', up[1] < 300 && Math.abs(up[0] - 400) < 1e-6 && Math.abs((300 - up[1]) - 0.1 * side.scale) < 1e-6);
  // The view is truly three-dimensional: the orbit of Mercury leaves the plane of the ecliptic by about 7 degrees.
  cams.renderVals().setCam({ target: { value: 'sun' } });
  cams.renderVals().setO({ target: { value: '0' } });
  cams.renderVals();
  const ring = cams._frame.lines[2].polys[0];
  let zmax = 0, rmax = 0;
  for (let i = 0; i < ring.length; i += 3) { zmax = Math.max(zmax, Math.abs(ring[i + 2])); rmax = Math.max(rmax, Math.hypot(ring[i], ring[i + 1])); }
  check('The orbit of Mercury is drawn out of the ecliptic', zmax / rmax > 0.08 && zmax / rmax < 0.13, 'largest height ' + (100 * zmax / rmax).toFixed(1) + ' % of the largest radius');
  const seqV = cams.renderVals();
  check('Mission sequence lists the events in order', seqV.seq.length >= 3 && seqV.seq.every((q) => q.tipo && q.quando && q.massa), seqV.seq.map((q) => q.tipo).join(', '));
  // The cursor between two samples lies on the Hermite arc, far closer to the truth than a straight chord.
  const fine = new Transferencia(); fine.renderVals().pickPmp();
  fine.setState({ k: 333.3 }); const mid = fine.renderVals();
  check('State between samples is finite', !/NaN/.test(mid.rAU + mid.vKms + mid.mKg), mid.rAU + ' UA, ' + mid.mKg + ' kg');
  // The trajectory as a table.
  const csvView = new Transferencia(); csvView.renderVals().pickPmp();
  const table = csvView.csv(csvView.cfg(), csvView.flight(csvView.cfg())).trim().split('\n'), head = table.filter((l) => l[0] !== '#')[0].split(',');
  check('CSV export has a header and one row per sample', head.length === 14 && table[table.length - 1].split(',').length === 14, table.length + ' lines, ' + head.length + ' columns');
} else console.log('skip Pontryagin checks: ui/data/pontryagin.js has no Earth-Mars results');

if (failed) { console.error(failed + ' check(s) failed'); process.exit(1); }
console.log('all checks passed');
