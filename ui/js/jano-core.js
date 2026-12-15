/*
 * JANO core for the interface: JPL constants, approximate planetary ephemeris,
 * Lambert solver and the two-impulse reference mission.
 * Units: km, km/s, s. Frame: heliocentric, mean ecliptic and equinox of J2000.
 *
 * Data sources (retrieved 2026-12-15):
 *   Keplerian elements and rates: JPL SSD, "Approximate Positions of the Planets", Table 1 (valid 1800 AD to 2050 AD)
 *     https://ssd.jpl.nasa.gov/planets/approx_pos.html
 *   GM of the Sun and planets: JPL DE440, https://ssd.jpl.nasa.gov/astro_par.html
 *   Mean radii: JPL SSD planetary physical parameters, https://ssd.jpl.nasa.gov/planets/phys_par.html
 */
(function (root) {
  'use strict';
  var View = (root.JanoView || require('./view.js')).View;

class JanoCore extends View {
  bodies() {
    if (this._B) return this._B;
    // Keplerian elements and rates: JPL SSD "Approximate Positions of the Planets", Table 1 (1800-2050),
    // mean ecliptic and equinox of J2000. GM: JPL DE440. Mean radius: JPL SSD planetary physical parameters.
    const T = [
      ['Mercúrio', 22031.868551, 2439.4, [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593], [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
      ['Vênus', 324858.592, 6051.8, [0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255], [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418]],
      ['Terra', 398600.435507, 6371.0084, [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0], [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0]],
      ['Marte', 42828.375816, 3389.5, [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891], [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
      ['Júpiter', 126712764.1, 69911, [5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
      ['Saturno', 37940584.8418, 58232, [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], [-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
      ['Urano', 5794556.4, 25362, [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503], [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
      ['Netuno', 6836527.10058, 24622, [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]]
    ];
    this._B = T.map((q) => ({ nome: q[0], gm: q[1], R: q[2], el: q[3], rt: q[4] }));
    return this._B;
  }
  elem(i, jd) {
    const b = this.bodies()[i], T = (jd - 2451545.0) / 36525, D = Math.PI / 180;
    const v = b.el.map((x, k) => x + b.rt[k] * T);
    return { a: v[0] * 149597870.7, e: v[1], I: v[2] * D, M: (v[3] - v[4]) * D, w: (v[4] - v[5]) * D, O: v[5] * D };
  }
  orb(el, E) {
    const xp = el.a * (Math.cos(E) - el.e), yp = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);
    const cw = Math.cos(el.w), sw = Math.sin(el.w), cO = Math.cos(el.O), sO = Math.sin(el.O), cI = Math.cos(el.I), sI = Math.sin(el.I);
    return [(cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp, (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp, sw * sI * xp + cw * sI * yp];
  }
  // Eccentric anomaly of a planet at a date.
  anom(el) {
    let M = el.M % (2 * Math.PI); if (M > Math.PI) M -= 2 * Math.PI; if (M < -Math.PI) M += 2 * Math.PI;
    let E = M + el.e * Math.sin(M);
    for (let k = 0; k < 12; k++) E -= (E - el.e * Math.sin(E) - M) / (1 - el.e * Math.cos(E));
    return E;
  }
  pos(i, jd) {
    const el = this.elem(i, jd);
    return this.orb(el, this.anom(el));
  }
  vel(i, jd) {
    const a = this.pos(i, jd - 0.25), b = this.pos(i, jd + 0.25);
    return [0, 1, 2].map((k) => (b[k] - a[k]) / 43200);
  }
  lambert(r1, r2, dt) {
    const MUS = 132712440041.279419, n1 = Math.hypot(r1[0], r1[1], r1[2]), n2 = Math.hypot(r2[0], r2[1], r2[2]);
    let th = Math.acos(Math.max(-1, Math.min(1, (r1[0] * r2[0] + r1[1] * r2[1] + r1[2] * r2[2]) / (n1 * n2))));
    if (r1[0] * r2[1] - r1[1] * r2[0] < 0) th = 2 * Math.PI - th;
    const A = Math.sin(th) * Math.sqrt(n1 * n2 / (1 - Math.cos(th)));
    if (!(Math.abs(A) > 1e-3)) return null;
    const C = (z) => z > 1e-6 ? (1 - Math.cos(Math.sqrt(z))) / z : z < -1e-6 ? (Math.cosh(Math.sqrt(-z)) - 1) / -z : 0.5 - z / 24;
    const S = (z) => { if (z > 1e-6) { const s = Math.sqrt(z); return (s - Math.sin(s)) / (s * s * s); } if (z < -1e-6) { const s = Math.sqrt(-z); return (Math.sinh(s) - s) / (s * s * s); } return 1 / 6 - z / 120; };
    const Y = (z) => n1 + n2 + A * (z * S(z) - 1) / Math.sqrt(C(z));
    const F = (z) => { const y = Y(z); return y < 0 ? NaN : Math.pow(y / C(z), 1.5) * S(z) + A * Math.sqrt(y) - Math.sqrt(MUS) * dt; };
    let lo = -39, hi = 39.4;
    for (let k = 0; k < 60 && !(Y(lo) > 0); k++) lo += (hi - lo) / 40;
    let flo = F(lo), fhi = F(hi);
    if (!(flo < 0) || !(fhi > 0)) return null;
    for (let k = 0; k < 70; k++) { const mid = (lo + hi) / 2, fm = F(mid); if (fm > 0 || fm !== fm) { if (fm !== fm) lo = mid; else hi = mid; } else lo = mid; }
    const z = (lo + hi) / 2, y = Y(z), f = 1 - y / n1, g = A * Math.sqrt(y / MUS), gd = 1 - y / n2;
    return { v1: [0, 1, 2].map((k) => (r2[k] - f * r1[k]) / g), v2: [0, 1, 2].map((k) => (gd * r2[k] - r1[k]) / g) };
  }
  // Impulse to leave or enter a circular parking orbit at altitude `alt` km, for a hyperbolic excess speed vinf.
  dvPark(i, vinf, alt) {
    const b = this.bodies()[i], rp = b.R + (alt == null ? 300 : alt);
    return Math.sqrt(vinf * vinf + 2 * b.gm / rp) - Math.sqrt(b.gm / rp);
  }
  leg(o, d, jd, tof, cap, h1, h2) {
    const r1 = this.pos(o, jd), r2 = this.pos(d, jd + tof), L = this.lambert(r1, r2, tof * 86400);
    if (!L) return null;
    const vo = this.vel(o, jd), vd = this.vel(d, jd + tof);
    const vi1 = Math.hypot(L.v1[0] - vo[0], L.v1[1] - vo[1], L.v1[2] - vo[2]), vi2 = Math.hypot(L.v2[0] - vd[0], L.v2[1] - vd[1], L.v2[2] - vd[2]);
    const dv1 = this.dvPark(o, vi1, h1), dv2 = cap ? this.dvPark(d, vi2, h2) : 0;
    return { r1: r1, r2: r2, v1: L.v1, vi1: vi1, vi2: vi2, dv1: dv1, dv2: dv2, dv: dv1 + dv2 };
  }
  hohmannDays(o, d, jd) {
    const at = (this.elem(o, jd).a + this.elem(d, jd).a) / 2;
    return Math.PI * Math.sqrt(at * at * at / 132712440041.279419) / 86400;
  }
  bestWindow(o, d, jd0, cap, h1, h2) {
    const MUS = 132712440041.279419, P = (i) => 2 * Math.PI * Math.sqrt(Math.pow(this.elem(i, jd0).a, 3) / MUS) / 86400;
    const syn = 1 / Math.abs(1 / P(o) - 1 / P(d)), tH = this.hohmannDays(o, d, jd0);
    const span = Math.max(60, Math.min(1.05 * syn, 2469807.5 - jd0, 7305)), N = 240;
    let best = null;
    for (let i = 0; i <= N; i++) {
      const jd = Math.round(jd0 + span * i / N);
      for (let f = 0.55; f <= 1.46; f += 0.07) {
        const tof = Math.round(tH * f), L = this.leg(o, d, jd, tof, cap, h1, h2);
        if (L && (!best || L.dv < best.dv)) best = { jd: jd, tof: tof, dv: L.dv };
      }
    }
    return best || { jd: jd0, tof: Math.round(tH) };
  }
  mission(o, d, jd, tof, veh) {
    const m0 = veh.m0 == null ? 1000 : veh.m0, key = [o, d, jd, tof, veh.cap, veh.isp, veh.dry, veh.F, m0, veh.h1, veh.h2].join('|');
    if (this._mk === key) return this._m;
    const MUS = 132712440041.279419, L = this.leg(o, d, jd, tof, veh.cap, veh.h1, veh.h2);
    this._mk = key;
    if (!L) { this._m = null; return null; }
    const ce = veh.isp * 9.80665 / 1000, m1 = m0 * Math.exp(-L.dv1 / ce), mT = m1 * Math.exp(-L.dv2 / ce);
    const TT = tof * 86400, rec = [];
    const der = (s) => { const r = Math.hypot(s[0], s[1], s[2]), k = -MUS / (r * r * r); return [s[3], s[4], s[5], k * s[0], k * s[1], k * s[2]]; };
    const add = (s, q, f) => s.map((x, i) => x + f * q[i]);
    let s = L.r1.concat(L.v1), t = 0;
    for (let i = 0; i < 4000; i++) {
      const r = Math.hypot(s[0], s[1], s[2]), pd = this.pos(d, jd + t / 86400), po = this.pos(o, jd + t / 86400);
      rec.push({ t: t, s: s, r: r, dd: Math.hypot(s[0] - pd[0], s[1] - pd[1], s[2] - pd[2]), od: Math.hypot(s[0] - po[0], s[1] - po[1], s[2] - po[2]), rd: Math.hypot(pd[0], pd[1], pd[2]), ro: Math.hypot(po[0], po[1], po[2]) });
      if (t >= TT - 1e-6) break;
      const h = Math.min(Math.PI / 100 * Math.sqrt(r * r * r / MUS), TT / 160, TT - t);
      const k1 = der(s), k2 = der(add(s, k1, h / 2)), k3 = der(add(s, k2, h / 2)), k4 = der(add(s, k3, h));
      s = s.map((x, j) => x + h / 6 * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j])); t += h;
    }
    const e = s;
    this._m = { L: L, rec: rec, ce: ce, m0: m0, m1: m1, mT: mT, fuel: m0 - mT, ok: mT >= veh.dry, close: Math.hypot(e[0] - L.r2[0], e[1] - L.r2[1], e[2] - L.r2[2]),
      rmin: Math.min.apply(null, rec.map((q) => q.r)), rmax: Math.max.apply(null, rec.map((q) => q.r)), tb1: (m0 - m1) * ce * 1000 / veh.F, tb2: (m1 - mT) * ce * 1000 / veh.F };
    return this._m;
  }
  moons() {
    if (this._S) return this._S;
    // Written by ui/tools/fit-moons.cjs; its header says how. Sizes, GM and periods: JPL SSD satellite tables.
    // Orientation and phase: JPL Horizons vectors (JPL mean elements for the Moon). Ecliptic of J2000.
    // Columns: name, Horizons id, planet index, GM km^3/s^2, mean radius km, a km, epoch JD,
    // [e, inclination, node, arg. periapsis, mean anomaly (deg)], rates of [node, arg. periapsis, mean anomaly] (deg/day).
    const T = [
      ['Lua', 301, 2, 4902.8, 1737.4, 384400, 2451545, [0.0554, 5.16, 125.08, 318.15, 135.27], [-0.05299066, 0.164353224, 13.065011075]],
      ['Fobos', 401, 3, 0.0007087, 11.08, 9375, 2461406.5, [0.01537, 25.7697, 84.0504, 316.5809, 40.1938], [0, 0, 1128.845369832]],
      ['Deimos', 402, 3, 0.0000962, 6.2, 23457, 2461406.5, [0.00038, 24.0938, 81.6816, 34.1417, 348.6837], [0, 0, 285.161827417]],
      ['Io', 501, 4, 5959.91547, 1821.49, 421800, 2461406.5, [0.00394, 2.2337, -21.6733, 341.276, 124.9393], [0, 0, 203.488812625]],
      ['Europa', 502, 4, 3202.7121, 1560.8, 671100, 2461406.5, [0.00924, 2.0545, -33.7029, 168.853, 64.444], [0, 0, 101.374569823]],
      ['Ganimedes', 503, 4, 9887.83275, 2631.2, 1070400, 2461406.5, [0.00232, 2.3448, -20.9728, 359.4611, 8.6035], [0, 0, 50.317590165]],
      ['Calisto', 504, 4, 7179.2834, 2410.3, 1882700, 2461406.5, [0.00743, 1.9524, -23.2308, 33.8848, 31.6483], [0, 0, 21.57107893]],
      ['Mimas', 601, 5, 2.50349, 198.2, 186000, 2461406.5, [0.01711, 29.6238, 169.344, 256.0555, 180.8434], [0, 0, 381.999943827]],
      ['Encélado', 602, 5, 7.21037, 252.1, 238400, 2461406.5, [0.00526, 28.0455, 169.5403, 209.4989, 303.023], [0, 0, 262.731950448]],
      ['Tétis', 603, 5, 41.21353, 531.1, 295000, 2461406.5, [0.00083, 28.4625, 171.6613, 76.2732, 359.771], [0, 0, 190.697651816]],
      ['Dione', 604, 5, 73.11607, 561.4, 377700, 2461406.5, [0.00218, 28.0266, 169.5559, 274.224, 274.445], [0, 0, 131.534926998]],
      ['Reia', 605, 5, 153.94175, 763.5, 527200, 2461406.5, [0.00096, 28.2823, 169.9471, 177.1639, 178.0629], [0, 0, 79.690038372]],
      ['Titã', 606, 5, 8978.1371, 2574.76, 1221900, 2461406.5, [0.0286, 27.7043, 169.0813, 178.8177, 312.0246], [0, 0, 22.576989156]],
      ['Jápeto', 608, 5, 120.51511, 734.3, 3561700, 2461406.5, [0.02933, 16.9712, 138.8572, 231.2982, 318.2061], [0, 0, 4.53791369]],
      ['Miranda', 705, 6, 4.3, 235.8, 129846, 2461406.5, [0.00132, 97.6502, 163.1811, 77.0042, 158.3624], [0, 0, 254.690301812]],
      ['Ariel', 701, 6, 83.5, 578.9, 190929, 2461406.5, [0.00051, 97.7189, 167.6661, 247.6888, 204.1176], [0, 0, 142.835702614]],
      ['Umbriel', 702, 6, 85.1, 584.7, 265986, 2461406.5, [0.00331, 97.7153, 167.7256, 58.9193, 44.6902], [0, 0, 86.868895006]],
      ['Titânia', 703, 6, 226.9, 788.9, 436298, 2461406.5, [0.00077, 97.7617, 167.6443, 245.0316, 298.3962], [0, 0, 41.351477232]],
      ['Oberon', 704, 6, 205.3, 761.4, 583511, 2461406.5, [0.00195, 97.9058, 167.7077, 216.144, 302.7956], [0, 0, 26.739515968]],
      ['Tritão', 801, 7, 1428.49546, 1352.6, 354800, 2461406.5, [0.00009, 129.1208, -137.0746, 236.3857, 212.3693], [0, 0, 61.257366236]]
    ];
    this._S = T.map((q) => ({ nome: q[0], id: q[1], p: q[2], gm: q[3], R: q[4], a: q[5], t0: q[6], e: q[7][0], I: q[7][1], O: q[7][2], w: q[7][3], M: q[7][4], Od: q[8][0], wd: q[8][1], Md: q[8][2], per: 360 / (q[8][0] + q[8][1] + q[8][2]) }));
    return this._S;
  }
  // Elements of a moon at a date, radians, with its eccentric anomaly E. orb(el, E) traces the orbit.
  satElem(m, jd) {
    const D = Math.PI / 180, dt = jd - m.t0, el = { a: m.a, e: m.e, I: m.I * D, O: (m.O + m.Od * dt) * D, w: (m.w + m.wd * dt) * D };
    let M = ((m.M + m.Md * dt) * D) % (2 * Math.PI), E = M + m.e * Math.sin(M);
    for (let k = 0; k < 8; k++) E -= (E - m.e * Math.sin(E) - M) / (1 - m.e * Math.cos(E));
    el.E = E;
    return el;
  }
  // Position of a moon relative to its planet, km, ecliptic of J2000.
  satPos(m, jd) { const el = this.satElem(m, jd); return this.orb(el, el.E); }
  moonsOf(i) { return this.moons().filter((m) => m.p === i); }
  // Radius of the sphere of influence of a planet, km (Laplace).
  soi(i, jd) { return this.elem(i, jd).a * Math.pow(this.bodies()[i].gm / 132712440041.279419, 0.4); }
  // Pontryagin results for one origin and destination, by flight time: those written by `python -m jano.export`
  // (ui/data/pontryagin.js) and those solved in this session through `python -m jano.serve` (this.live).
  results(o, d) {
    const ids = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'], doc = root.JANO_RESULTS;
    return (doc && doc.results || []).concat(this.live || []).filter((r) => r.method === 'pontryagin' && r.problem.origin === ids[o] && r.problem.target === ids[d]).sort((a, b) => a.problem.tof_s - b.problem.tof_s);
  }
  // A result in the units and shape of mission(): km, km/s, with planet distances at each sample.
  flown(R) {
    if (R._flown) return R._flown;
    const ids = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'], P = R.problem, S = R.samples;
    const o = ids.indexOf(P.origin), d = ids.indexOf(P.target), rec = [];
    for (let i = 0; i < S.t_s.length; i++) {
      const s = S.r_m[i].map((x) => x / 1000).concat(S.v_m_s[i].map((x) => x / 1000)), t = S.t_s[i], jd = P.epoch_jd + t / 86400;
      const pd = this.pos(d, jd), po = this.pos(o, jd), un = Math.hypot(S.u_n[i][0], S.u_n[i][1], S.u_n[i][2]);
      rec.push({ t: t, s: s, r: Math.hypot(s[0], s[1], s[2]), dd: Math.hypot(s[0] - pd[0], s[1] - pd[1], s[2] - pd[2]), od: Math.hypot(s[0] - po[0], s[1] - po[1], s[2] - po[2]),
        rd: Math.hypot(pd[0], pd[1], pd[2]), ro: Math.hypot(po[0], po[1], po[2]), m: S.m_kg[i], u: un / P.f_max_n, ud: un > 0 ? S.u_n[i].map((x) => x / un) : [0, 0, 0], rho: S.switching[i] });
    }
    const last = rec[rec.length - 1];
    R._flown = { rec: rec, o: o, d: d, jd: P.epoch_jd, tof: P.tof_s / 86400, P: P, K: R.metrics, fuel: R.metrics.fuel_kg, mT: R.metrics.final_mass_kg, dv: R.metrics.delta_v_m_s / 1000,
      r1: rec[0].s.slice(0, 3), r2: last.s.slice(0, 3), rmin: Math.min.apply(null, rec.map((q) => q.r)), rmax: Math.max.apply(null, rec.map((q) => q.r)) };
    return R._flown;
  }
  jdOf(iso) { const p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000 + 2440587.5; }
  isoOf(jd) { return new Date((jd - 2440587.5) * 86400000).toISOString().slice(0, 10); }
  dateOf(jd) { const p = this.isoOf(jd).split('-'); return +p[2] + ' ' + ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][+p[1] - 1] + ' ' + p[0]; }
}

  if (typeof module !== 'undefined' && module.exports) module.exports = { JanoCore: JanoCore };
  root.JanoCore = JanoCore;
})(typeof window !== 'undefined' ? window : globalThis);
