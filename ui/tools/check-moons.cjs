// Compares the embedded moon orbits (see ui/tools/fit-moons.cjs) with JPL Horizons.
// Run: node ui/tools/check-moons.cjs [YYYY-MM-DD ...]   (needs Node 18+ and network access)
// For each moon and date it asks Horizons for the position relative to the planet's center, ecliptic J2000,
// and prints the angle between that and the embedded position, plus the largest difference in distance.
// The default dates are the ones in the table of ui/validacao.html; none of them was used in the fit.
'use strict';
const path = require('path');
const { JanoCore } = require(path.join(__dirname, '..', 'js', 'jano-core.js'));
const DATES = ['2012-03-15', '2029-06-01', '2033-09-10', '2045-02-20'];

async function horizons(id, jds) {
  const q = new URLSearchParams({
    format: 'text', COMMAND: "'" + id + "'", OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'VECTORS'",
    CENTER: "'500@" + (Math.floor(id / 100) * 100 + 99) + "'", TLIST: "'" + jds.map((j) => j.toFixed(6)).join(' ') + "'", TLIST_TYPE: "'JD'",
    TIME_TYPE: "'TDB'", VEC_TABLE: "'2'", REF_PLANE: "'ECLIPTIC'", REF_SYSTEM: "'ICRF'", OUT_UNITS: "'KM-S'", CSV_FORMAT: "'YES'"
  });
  const res = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + q);
  if (!res.ok) throw new Error('Horizons answered ' + res.status + ' for body ' + id);
  const text = await res.text(), block = (text.split('$$SOE')[1] || '').split('$$EOE')[0];
  const rows = block.trim().split('\n').filter((l) => l.trim()).map((l) => l.split(',').map((s) => s.trim())).map((f) => [+f[2], +f[3], +f[4]]);
  if (rows.length !== jds.length) throw new Error('Horizons returned ' + rows.length + ' rows for body ' + id + ':\n' + text.slice(0, 400));
  return rows;
}

// [{ nome, planeta, angles: [deg per date], range: largest |r - r Horizons| / a }]
async function measure(dates) {
  const core = new JanoCore(), jds = dates.map((d) => core.jdOf(d)), out = [];
  for (const m of core.moons()) {
    const H = await horizons(m.id, jds), row = { nome: m.nome, planeta: core.bodies()[m.p].nome, angles: [], range: 0 };
    jds.forEach((jd, k) => {
      const h = H[k], p = core.satPos(m, jd), nh = Math.hypot(h[0], h[1], h[2]), np = Math.hypot(p[0], p[1], p[2]);
      const cos = (h[0] * p[0] + h[1] * p[1] + h[2] * p[2]) / (nh * np);
      row.angles.push(Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI);
      row.range = Math.max(row.range, Math.abs(np - nh) / m.a);
    });
    out.push(row);
  }
  return out;
}

if (require.main === module) {
  const dates = process.argv.slice(2).length ? process.argv.slice(2) : DATES;
  if (dates.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d))) { console.error('dates must be YYYY-MM-DD'); process.exit(2); }
  measure(dates).then((rows) => {
    console.log('Embedded moon orbits vs Horizons, 00:00 TDB, relative to the planet: angle between the two positions, degrees');
    console.table(rows.map((r) => Object.assign({ lua: r.nome, planeta: r.planeta }, Object.fromEntries(dates.map((d, k) => [d, +r.angles[k].toFixed(1)])), { 'distância, % de a': +(100 * r.range).toFixed(1) })));
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
module.exports = { measure: measure, DATES: DATES };
