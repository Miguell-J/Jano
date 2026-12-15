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
  pos(i, jd) {
    const el = this.elem(i, jd);
    let M = el.M % (2 * Math.PI); if (M > Math.PI) M -= 2 * Math.PI; if (M < -Math.PI) M += 2 * Math.PI;
    let E = M + el.e * Math.sin(M);
    for (let k = 0; k < 12; k++) E -= (E - el.e * Math.sin(E) - M) / (1 - el.e * Math.cos(E));
    return this.orb(el, E);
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
  dvPark(i, vinf) {
    const b = this.bodies()[i], rp = b.R + 300;
    return Math.sqrt(vinf * vinf + 2 * b.gm / rp) - Math.sqrt(b.gm / rp);
  }
  leg(o, d, jd, tof, cap) {
    const r1 = this.pos(o, jd), r2 = this.pos(d, jd + tof), L = this.lambert(r1, r2, tof * 86400);
    if (!L) return null;
    const vo = this.vel(o, jd), vd = this.vel(d, jd + tof);
    const vi1 = Math.hypot(L.v1[0] - vo[0], L.v1[1] - vo[1], L.v1[2] - vo[2]), vi2 = Math.hypot(L.v2[0] - vd[0], L.v2[1] - vd[1], L.v2[2] - vd[2]);
    const dv1 = this.dvPark(o, vi1), dv2 = cap ? this.dvPark(d, vi2) : 0;
    return { r1: r1, r2: r2, v1: L.v1, vi1: vi1, vi2: vi2, dv1: dv1, dv2: dv2, dv: dv1 + dv2 };
  }
  hohmannDays(o, d, jd) {
    const at = (this.elem(o, jd).a + this.elem(d, jd).a) / 2;
    return Math.PI * Math.sqrt(at * at * at / 132712440041.279419) / 86400;
  }
  bestWindow(o, d, jd0, cap) {
    const MUS = 132712440041.279419, P = (i) => 2 * Math.PI * Math.sqrt(Math.pow(this.elem(i, jd0).a, 3) / MUS) / 86400;
    const syn = 1 / Math.abs(1 / P(o) - 1 / P(d)), tH = this.hohmannDays(o, d, jd0);
    const span = Math.max(60, Math.min(1.05 * syn, 2469807.5 - jd0, 7305)), N = 240;
    let best = null;
    for (let i = 0; i <= N; i++) {
      const jd = Math.round(jd0 + span * i / N);
      for (let f = 0.55; f <= 1.46; f += 0.07) {
        const tof = Math.round(tH * f), L = this.leg(o, d, jd, tof, cap);
        if (L && (!best || L.dv < best.dv)) best = { jd: jd, tof: tof, dv: L.dv };
      }
    }
    return best || { jd: jd0, tof: Math.round(tH) };
  }
  mission(o, d, jd, tof, veh) {
    const key = [o, d, jd, tof, veh.cap, veh.isp, veh.dry, veh.F].join('|');
    if (this._mk === key) return this._m;
    const MUS = 132712440041.279419, L = this.leg(o, d, jd, tof, veh.cap);
    this._mk = key;
    if (!L) { this._m = null; return null; }
    const ce = veh.isp * 9.80665 / 1000, m1 = 1000 * Math.exp(-L.dv1 / ce), mT = m1 * Math.exp(-L.dv2 / ce);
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
    this._m = { L: L, rec: rec, ce: ce, m1: m1, mT: mT, fuel: 1000 - mT, ok: mT >= veh.dry, close: Math.hypot(e[0] - L.r2[0], e[1] - L.r2[1], e[2] - L.r2[2]),
      rmin: Math.min.apply(null, rec.map((q) => q.r)), rmax: Math.max.apply(null, rec.map((q) => q.r)), tb1: (1000 - m1) * ce * 1000 / veh.F, tb2: (m1 - mT) * ce * 1000 / veh.F };
    return this._m;
  }
  // Results written by `python -m jano.export` (ui/data/pontryagin.js), for one origin and destination, by flight time.
  results(o, d) {
    const ids = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'], doc = root.JANO_RESULTS;
    if (!doc || !doc.results) return [];
    return doc.results.filter((r) => r.method === 'pontryagin' && r.problem.origin === ids[o] && r.problem.target === ids[d]).sort((a, b) => a.problem.tof_s - b.problem.tof_s);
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
