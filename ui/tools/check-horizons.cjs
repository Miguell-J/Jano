// Compares the embedded approximate ephemeris with JPL Horizons.
// Run: node ui/tools/check-horizons.cjs [YYYY-MM-DD]   (needs Node 18+ and network access)
// Queries heliocentric state vectors of the planet barycenters, ecliptic J2000, from
// https://ssd.jpl.nasa.gov/api/horizons.api and prints the error of each body.
'use strict';
const path = require('path');
const { JanoCore } = require(path.join(__dirname, '..', 'js', 'jano-core.js'));

const date = process.argv[2] || '2027-01-01';
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { console.error('date must be YYYY-MM-DD'); process.exit(2); }
const core = new JanoCore(), jd = core.jdOf(date), next = core.isoOf(jd + 1), AU = 149597870.7;

async function horizons(id) {
  const q = new URLSearchParams({
    format: 'text', COMMAND: "'" + id + "'", OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'VECTORS'",
    CENTER: "'500@10'", START_TIME: "'" + date + "'", STOP_TIME: "'" + next + "'", STEP_SIZE: "'1d'",
    VEC_TABLE: "'2'", REF_PLANE: "'ECLIPTIC'", REF_SYSTEM: "'ICRF'", OUT_UNITS: "'KM-S'", CSV_FORMAT: "'YES'"
  });
  const res = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + q);
  if (!res.ok) throw new Error('Horizons answered ' + res.status + ' for body ' + id);
  const text = await res.text(), block = text.split('$$SOE')[1];
  if (!block) throw new Error('Horizons returned no vectors for body ' + id + ':\n' + text.slice(0, 400));
  const f = block.split('\n')[1].split(',').map((s) => s.trim());
  return { r: [+f[2], +f[3], +f[4]], v: [+f[5], +f[6], +f[7]] };
}

(async () => {
  const rows = [];
  for (let i = 0; i < 8; i++) {
    const h = await horizons(i + 1), p = core.pos(i, jd), v = core.vel(i, jd);
    const err = Math.hypot(p[0] - h.r[0], p[1] - h.r[1], p[2] - h.r[2]), r = Math.hypot(h.r[0], h.r[1], h.r[2]);
    rows.push({
      corpo: core.bodies()[i].nome, 'r (UA)': (r / AU).toFixed(4), 'erro (km)': Math.round(err),
      'erro (arcsec)': Math.round(err / r * 206265), 'erro v (m/s)': (Math.hypot(v[0] - h.v[0], v[1] - h.v[1], v[2] - h.v[2]) * 1000).toFixed(1)
    });
  }
  console.log('Embedded JPL approximate elements vs Horizons, ' + date + ' 00:00 TDB');
  console.table(rows);
})().catch((e) => { console.error(e.message); process.exit(1); });
