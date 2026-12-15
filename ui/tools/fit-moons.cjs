// Builds the moon table of ui/js/jano-core.js from JPL data. Run: node ui/tools/fit-moons.cjs  (Node 18+, network)
//
// Sizes, GM and periods come from the JPL SSD satellite tables (see TABLE below). Orbit orientation and phase come
// from JPL Horizons state vectors relative to the planet's center, ecliptic J2000:
//   - the osculating plane, eccentricity, periapsis and mean anomaly at T0 = 2027-01-01 00:00 TDB;
//   - the mean motion, corrected so the model meets Horizons 2, 40, 800 and 4000 days later.
// The Moon is the exception: its JPL mean elements at J2000 with their node and apsis precession are kept,
// and only its mean motion is corrected against Horizons at T0.
// The result is a fixed ellipse per moon (precessing for the Moon). ui/tools/check-moons.cjs measures its error.
'use strict';
const path = require('path');
const { JanoCore } = require(path.join(__dirname, '..', 'js', 'jano-core.js'));
const core = new JanoCore(), D = Math.PI / 180, T0 = 2461406.5, STAGES = [2, 40, 800, 4000];

// name, Horizons id, planet index, GM km^3/s^2, mean radius km, a km, period d (only a first guess of the mean motion:
// for Io and Europa the table's value is not the sidereal period, and the fit moves it to 1.769 and 3.551 d)
// (JPL SSD: https://ssd.jpl.nasa.gov/sats/elem/ and https://ssd.jpl.nasa.gov/sats/phys_par/, retrieved 2026-12-15)
const TABLE = [
  ['Lua', 301, 2, 4902.800, 1737.4, 384400, 27.322],
  ['Fobos', 401, 3, 0.0007087, 11.08, 9375, 0.3187], ['Deimos', 402, 3, 0.0000962, 6.2, 23457, 1.2625],
  ['Io', 501, 4, 5959.91547, 1821.49, 421800, 1.762732], ['Europa', 502, 4, 3202.71210, 1560.80, 671100, 3.525463],
  ['Ganimedes', 503, 4, 9887.83275, 2631.20, 1070400, 7.155588], ['Calisto', 504, 4, 7179.28340, 2410.30, 1882700, 16.690440],
  ['Mimas', 601, 5, 2.50349, 198.20, 186000, 0.942422], ['Encélado', 602, 5, 7.21037, 252.10, 238400, 1.370218],
  ['Tétis', 603, 5, 41.21353, 531.10, 295000, 1.887802], ['Dione', 604, 5, 73.11607, 561.40, 377700, 2.736916],
  ['Reia', 605, 5, 153.94175, 763.50, 527200, 4.517503], ['Titã', 606, 5, 8978.13710, 2574.76, 1221900, 15.945448],
  ['Jápeto', 608, 5, 120.51511, 734.30, 3561700, 79.331002],
  ['Miranda', 705, 6, 4.3, 235.8, 129846, 1.413479], ['Ariel', 701, 6, 83.5, 578.9, 190929, 2.520379],
  ['Umbriel', 702, 6, 85.1, 584.7, 265986, 4.144177], ['Titânia', 703, 6, 226.9, 788.9, 436298, 8.705869],
  ['Oberon', 704, 6, 205.3, 761.4, 583511, 13.463237],
  ['Tritão', 801, 7, 1428.49546, 1352.60, 354800, 5.8792]
];
// The Moon's JPL mean elements at J2000 (ecliptic): e, arg. periapsis, mean anomaly, inclination, node, apsis and node periods (yr).
const MOON = { e: 0.0554, w: 318.15, M: 135.27, I: 5.16, O: 125.08, Pw: 5.997, Pn: 18.600 };

async function horizons(id, jds) {
  const q = new URLSearchParams({
    format: 'text', COMMAND: "'" + id + "'", OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'VECTORS'",
    CENTER: "'500@" + (Math.floor(id / 100) * 100 + 99) + "'", TLIST: "'" + jds.map((j) => j.toFixed(6)).join(' ') + "'", TLIST_TYPE: "'JD'",
    TIME_TYPE: "'TDB'", VEC_TABLE: "'2'", REF_PLANE: "'ECLIPTIC'", REF_SYSTEM: "'ICRF'", OUT_UNITS: "'KM-S'", CSV_FORMAT: "'YES'"
  });
  const res = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + q);
  if (!res.ok) throw new Error('Horizons answered ' + res.status + ' for body ' + id);
  const text = await res.text(), block = (text.split('$$SOE')[1] || '').split('$$EOE')[0];
  const rows = block.trim().split('\n').filter((l) => l.trim()).map((l) => l.split(',').map((s) => s.trim())).map((f) => ({ r: [+f[2], +f[3], +f[4]], v: [+f[5], +f[6], +f[7]] }));
  if (rows.length !== jds.length) throw new Error('Horizons returned ' + rows.length + ' rows for body ' + id + ':\n' + text.slice(0, 400));
  return rows;
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = (a) => Math.sqrt(dot(a, a));
const wrap = (x) => { x = ((x + 180) % 360 + 360) % 360 - 180; return x; };

// Osculating elements (degrees) from a state vector.
function elements(r, v, mu) {
  const h = cross(r, v), n = [-h[1], h[0], 0], rn = norm(r);
  const ev = cross(v, h).map((x, k) => x / mu - r[k] / rn), e = norm(ev);
  const I = Math.acos(h[2] / norm(h)), O = Math.atan2(n[1], n[0]);
  let w = Math.acos(Math.max(-1, Math.min(1, dot(n, ev) / (norm(n) * e)))); if (ev[2] < 0) w = 2 * Math.PI - w;
  let nu = Math.acos(Math.max(-1, Math.min(1, dot(ev, r) / (e * rn)))); if (dot(r, v) < 0) nu = 2 * Math.PI - nu;
  const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
  return { e: e, I: I / D, O: O / D, w: w / D, M: (E - e * Math.sin(E)) / D };
}
// Signed angle from the model position to the Horizons position, about the model orbit normal.
function lag(model, jd, r) {
  const p = core.satPos(model, jd), q = core.satPos(model, jd + model.per / 4), nrm = cross(p, q);
  const s = dot(cross(p, r), nrm) / norm(nrm), c = dot(p, r);
  return Math.atan2(s, c) / D;
}

(async () => {
  const B = core.bodies(), out = [];
  for (const [nome, id, p, gm, R, a, per] of TABLE) {
    const moon = id === 301, t0 = moon ? 2451545.0 : T0;
    const jds = [T0].concat(STAGES.map((d) => T0 + d)), H = await horizons(id, jds);
    let m;
    if (moon) {
      const Od = -360 / (MOON.Pn * 365.25), wd = 360 / (MOON.Pw * 365.25);
      m = { nome, id, p, gm, R, a, per, t0, e: MOON.e, I: MOON.I, O: MOON.O, w: MOON.w, M: MOON.M, Od, wd, Md: 360 / per - Od - wd };
      // One correction over the 27 years to T0, averaged over the five dates to damp the periodic terms.
      const mean = jds.map((jd, k) => lag(m, jd, H[k].r)).reduce((x, y) => x + y, 0) / jds.length;
      m.Md += mean / (T0 + 1000 - t0);
    } else {
      const o = elements(H[0].r, H[0].v, B[p].gm + gm);
      m = { nome, id, p, gm, R, a, per, t0, e: o.e, I: o.I, O: o.O, w: o.w, M: o.M, Od: 0, wd: 0, Md: 360 / per };
      STAGES.forEach((d, k) => { m.Md += wrap(lag(m, T0 + d, H[k + 1].r)) / d; });
    }
    out.push(m);
    console.error(nome.padEnd(10), 'e', m.e.toFixed(4), 'I', m.I.toFixed(2), 'period', (360 / (m.Md + m.Od + m.wd)).toFixed(6), 'd (table ' + per + ')');
  }
  const f = (x, d) => String(+x.toFixed(d));
  console.log(out.map((m) => "      ['" + m.nome + "', " + [m.id, m.p, m.gm, m.R, m.a].join(', ') + ', ' + m.t0 + ', ['
    + [f(m.e, 5), f(m.I, 4), f(m.O, 4), f(m.w, 4), f(m.M, 4)].join(', ') + '], [' + [f(m.Od, 9), f(m.wd, 9), f(m.Md, 9)].join(', ') + ']]').join(',\n'));
})().catch((e) => { console.error(e.message); process.exit(1); });
