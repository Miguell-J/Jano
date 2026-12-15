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
} else console.log('skip Pontryagin checks: ui/data/pontryagin.js has no Earth-Mars results');

if (failed) { console.error(failed + ' check(s) failed'); process.exit(1); }
console.log('all checks passed');
