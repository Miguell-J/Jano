/* Transferência: choose origin, destination, departure and vehicle; inspect a transfer over time.
   Two sources: the Lambert reference computed here, and Pontryagin results, either written by
   `python -m jano.export` or solved on request by `python -m jano.serve`. */
(function (root) {
  'use strict';
  var JanoCore = root.JanoCore || require('./jano-core.js').JanoCore;

const AU = 149597870.7, MUS = 132712440041.279419, RSUN = 695700; // km, km^3/s^2, km (IAU nominal solar radius)
const IDS = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const RATES = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]; // days of flight per second
const PREFS = ['m0', 'dry', 'isp', 'F', 'h1', 'h2', 'pm0', 'pdry', 'pisp', 'pF', 'src', 'loop', 'moons', 'labels', 'soi', 'vec'];
const STORE = 'jano.transferencia.v1';
// Lowest, highest and step of each vehicle field. The Pontryagin ones repeat LIMITS of src/jano/serve.py.
const FIELDS = { m0: [1, 1e6, 1], dry: [0.1, 1e6, 1], isp: [50, 20000, 1], F: [0.001, 1e7, 1], h1: [0, 1e7, 10], h2: [0, 1e7, 10],
  pm0: [1, 1e6, 1], pdry: [0.1, 1e6, 1], pisp: [100, 20000, 10], pF: [1e-4, 1e6, 0.01] };

// Position between two samples, from their positions and velocities (cubic Hermite), km.
function hermite(A, B, f) {
  const h = B.t - A.t, f2 = f * f, f3 = f2 * f, a = 2 * f3 - 3 * f2 + 1, b = (f3 - 2 * f2 + f) * h, c = 3 * f2 - 2 * f3, d = (f3 - f2) * h;
  return [0, 1, 2].map((j) => a * A.s[j] + b * A.s[j + 3] + c * B.s[j] + d * B.s[j + 3]);
}
// Screen path of the curve g(u), u from a to b. Pieces are split until they are straight to 0.3 px, and kept
// only where they can cross the 600 px frame. `coarse` is the largest step in u accepted without looking.
function adaptive(g, a, b, coarse) {
  let d = '', pen = false;
  const put = (p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1);
  const walk = (u0, p0, u1, p1, depth) => {
    const um = (u0 + u1) / 2, pm = g(um), cx = (p0[0] + p1[0]) / 2, cy = (p0[1] + p1[1]) / 2, dev = Math.hypot(pm[0] - cx, pm[1] - cy);
    const seen = Math.hypot(cx - 300, cy - 300) < Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 2 + dev + 430;
    if (depth < 26 && (u1 - u0 > coarse || (seen && dev > 0.3))) { walk(u0, p0, um, pm, depth + 1); walk(um, pm, u1, p1, depth + 1); return; }
    if (seen) { d += (pen ? 'L' : 'M' + put(p0) + 'L') + put(p1); pen = true; } else pen = false;
  };
  if (b > a) walk(a, g(a), b, g(b), 0);
  return d;
}
const disc = (x, y, r) => 'M' + (x - r).toFixed(1) + ' ' + y.toFixed(1) + 'a' + r.toFixed(1) + ' ' + r.toFixed(1) + ' 0 1 0 ' + (2 * r).toFixed(1) + ' 0a' + r.toFixed(1) + ' ' + r.toFixed(1) + ' 0 1 0 ' + (-2 * r).toFixed(1) + ' 0';
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

class Transferencia extends JanoCore {
  cfg() {
    if (!this._init) { this._init = true; this.state = Object.assign({}, this.loadPrefs(), this.state); }
    const st = this.state;
    if (!this._def) this._def = this.bestWindow(2, 3, this.jdOf('2026-12-15'), true);
    const pick = (k, v) => st[k] == null ? v : st[k];
    return { o: pick('o', 2), d: pick('d', 3), jd: pick('jd', this._def.jd), tof: pick('tof', this._def.tof), cap: pick('cap', true),
      m0: pick('m0', 1000), dry: pick('dry', 200), isp: pick('isp', 450), F: pick('F', 400), h1: pick('h1', 300), h2: pick('h2', 300),
      pm0: pick('pm0', 1000), pdry: pick('pdry', 200), pisp: pick('pisp', 3000), pF: pick('pF', 0.5), src: pick('src', 'elements'),
      k: pick('k', 300), meth: pick('meth', 'lam'), pi: pick('pi', 0), play: pick('play', false), rate: st.rate || null, loop: pick('loop', false),
      cam: pick('cam', 'sun'), z: st.z || null, moons: pick('moons', true), labels: pick('labels', true), soi: pick('soi', false), vec: pick('vec', true),
      job: st.job || null };
  }
  loadPrefs() {
    try {
      const raw = JSON.parse(root.localStorage.getItem(STORE) || '{}'), out = {};
      PREFS.forEach((k) => { if (typeof raw[k] === (k in FIELDS ? 'number' : k === 'src' ? 'string' : 'boolean')) out[k] = raw[k]; });
      return out;
    } catch (e) { return {}; }
  }
  setState(patch) {
    super.setState(patch);
    if (!Object.keys(patch).some((k) => PREFS.indexOf(k) >= 0)) return;
    try { const out = {}; PREFS.forEach((k) => { if (this.state[k] != null) out[k] = this.state[k]; }); root.localStorage.setItem(STORE, JSON.stringify(out)); } catch (e) { /* storage is optional */ }
  }
  // Does the local solver answer? Only when the pages come from `python -m jano.serve`.
  probe() {
    if (!root.fetch || !root.location || !/^https?:$/.test(root.location.protocol)) return;
    root.fetch('api/status').then((r) => r.ok ? r.json() : null).then((j) => { if (j && j.solver === 'pontryagin') { this.api = j; this.setState({}); } }).catch(() => {});
  }
  retarget(o, d, cap) {
    const c = this.cfg(), w = this.bestWindow(o, d, this.jdOf('2026-12-15'), cap, c.h1, c.h2);
    const keep = c.meth === 'pmp' && (this.api || this.results(o, d).length);
    this.setState({ o: o, d: d, cap: cap, jd: w.jd, tof: w.tof, meth: keep ? 'pmp' : 'lam', pi: -1, z: null, cam: /^\d$/.test(c.cam) ? 'sun' : c.cam, play: false });
  }
  // The problem a result solved, in the names of the form fields.
  asDraft(R) {
    const P = R.problem;
    return { jd: P.epoch_jd, tof: P.tof_s / 86400, pm0: P.m0_kg, pdry: P.m_dry_kg, pisp: P.isp_s, pF: P.f_max_n, src: P.ephemeris || 'elements' };
  }
  // Index of the result that solved exactly the problem in the form, or -1.
  matching(res, c) {
    const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
    for (let i = 0; i < res.length; i++) {
      const q = this.asDraft(res[i]);
      if (Math.abs(q.jd - c.jd) < 1e-6 && Math.abs(q.tof - c.tof) < 1e-6 && near(q.pm0, c.pm0) && near(q.pdry, c.pdry) && near(q.pisp, c.pisp) && near(q.pF, c.pF) && q.src === c.src) return i;
    }
    return -1;
  }
  // Change the form; in Pontryagin mode, show the result that matches it if there is one.
  draft(patch) {
    const c = Object.assign(this.cfg(), patch);
    if (c.meth === 'pmp') { const i = this.matching(this.results(c.o, c.d), c); if (i >= 0) patch = Object.assign({ pi: i }, patch); }
    this.setState(patch);
  }
  // One shape for both sources: samples with state, mass and throttle, plus the summary numbers.
  flight(c) {
    const res = this.results(c.o, c.d);
    if (c.meth === 'pmp' && res.length) {
      let pi = c.pi;
      if (pi < 0 || pi >= res.length) { pi = 0; res.forEach((r, i) => { if (Math.abs(r.problem.tof_s / 86400 - c.tof) < Math.abs(res[pi].problem.tof_s / 86400 - c.tof)) pi = i; }); }
      const F = this.flown(res[pi]);
      return { pmp: true, res: res, pi: pi, R: res[pi], jd: F.jd, tof: F.tof, rec: F.rec, r1: F.r1, r2: F.r2, rmin: F.rmin, rmax: F.rmax,
        m0: F.P.m0_kg, dry: F.P.m_dry_kg, isp: F.P.isp_s, F: F.P.f_max_n, fuel: F.fuel, mT: F.mT, dv: F.dv, K: F.K };
    }
    let tof = c.tof, M = this.mission(c.o, c.d, c.jd, tof, c);
    for (let i = 0; i < 12 && !M; i++) { tof += 1; M = this.mission(c.o, c.d, c.jd, tof, c); }
    return { pmp: false, res: res, pi: -1, jd: c.jd, tof: tof, rec: M.rec, r1: M.L.r1, r2: M.L.r2, rmin: M.rmin, rmax: M.rmax,
      m0: c.m0, dry: c.dry, isp: c.isp, F: c.F, fuel: M.fuel, mT: M.mT, dv: M.L.dv, M: M };
  }
  // Everything on the timeline that does not depend on the cursor; rebuilt only when the flight changes.
  timeline(V, n) {
    if (this._tl && this._tl.rec === V.rec) return this._tl;
    const rec = V.rec, tof = V.tof, T = tof * 86400, X = (tt) => 70 + tt / T * 1110, on = (q) => q.u > 0.02;
    const all = rec.map((q) => q.r).concat(rec.map((q) => q.ro), rec.map((q) => q.rd)), rLo = Math.min.apply(null, all), rHi = Math.max.apply(null, all), rSpan = (rHi - rLo) || 1;
    const dHi = Math.max.apply(null, rec.map((q) => q.dd)) || 1;
    const curve = (key, y0, span, lo0, range) => 'M' + rec.map((q) => X(q.t).toFixed(1) + ' ' + (y0 + span * (1 - (q[key] - lo0) / range)).toFixed(1)).join('L');
    const step = [5, 10, 20, 30, 50, 100, 200, 365.25, 730.5, 1826.25, 3652.5, 7305, 18262.5].filter((u) => tof / u <= 8)[0] || 36525;
    const ticks = []; let tmarks = '';
    for (let dd = 0; dd <= tof + 1e-6; dd += step) {
      ticks.push({ left: (X(dd * 86400) / 12).toFixed(2) + '%', label: dd === 0 ? '0' : step < 365 ? n(dd, 0) + ' d' : n(dd / 365.25, 0) + ' a' });
      tmarks += 'M' + X(dd * 86400).toFixed(1) + ' 238v-9';
    }
    // thrust arcs and switching function (Pontryagin only)
    let thrBand = '', rhoPath = ''; const runs = [];
    if (V.pmp) {
      // The coast values of rho are small next to the thrust ones, so the curve is compressed with tanh: sign and zero crossings are exact.
      const top = Math.max.apply(null, rec.map((q) => q.rho)), rhoRef = top > 0 ? top : Math.max.apply(null, rec.map((q) => Math.abs(q.rho))) || 1;
      rhoPath = 'M' + rec.map((q) => X(q.t).toFixed(1) + ' ' + (123 - 19 * Math.tanh(q.rho / rhoRef)).toFixed(1)).join('L');
      for (let i = 0, a = -1; i <= rec.length; i++) {
        const lit = i < rec.length && on(rec[i]);
        if (lit && a < 0) a = i;
        if (!lit && a >= 0) { thrBand += 'M' + X(rec[a].t).toFixed(1) + ' 102H' + X(rec[i - 1].t).toFixed(1) + 'V144H' + X(rec[a].t).toFixed(1) + 'Z'; runs.push([rec[a].t, rec[i - 1].t]); a = -1; }
      }
    }
    this._tl = { rec: rec, rPath: curve('r', 26, 66, rLo, rSpan), roPath: curve('ro', 26, 66, rLo, rSpan), rdPath: curve('rd', 26, 66, rLo, rSpan), ddPath: curve('dd', 152, 60, 0, dHi),
      rTop: n(rHi / AU, 2) + ' UA', rBot: n(rLo / AU, 2) + ' UA', dTop: n(dHi / 1e6, 0) + ' M km', ticks: ticks, tmarks: tmarks, thrBand: thrBand, rhoPath: rhoPath, runs: runs };
    return this._tl;
  }
  // The compass around the map never changes.
  compass() {
    if (this._cp) return this._cp;
    let spokes = '', bezel = '';
    for (let i = 0; i < 72; i++) {
      const cs = Math.cos(i * Math.PI / 36), sn = Math.sin(i * Math.PI / 36), r2 = i % 6 === 0 ? 296 : 290.5;
      bezel += 'M' + (300 + 285.7 * cs).toFixed(1) + ' ' + (300 + 285.7 * sn).toFixed(1) + 'L' + (300 + r2 * cs).toFixed(1) + ' ' + (300 + r2 * sn).toFixed(1);
      if (i % 6 === 0) spokes += 'M' + (300 + 24 * cs).toFixed(1) + ' ' + (300 + 24 * sn).toFixed(1) + 'L' + (300 + 285.7 * cs).toFixed(1) + ' ' + (300 + 285.7 * sn).toFixed(1);
    }
    return (this._cp = { spokes: spokes, bezel: bezel });
  }
  // Half-width of the map in km when the zoom is automatic, and its limits.
  frame(c, V) {
    const Q = (i) => { const e = this.elem(i, V.jd); return e.a * (1 + e.e); }, sun = 1.12 * Math.max(Q(c.o), Q(c.d), V.rmax);
    if (c.cam === 'sun') return { auto: sun, min: 5 * RSUN, max: 62 * AU };
    if (c.cam === 'craft') return { auto: 0.2 * sun, min: 2e4, max: 62 * AU };
    const i = +c.cam, ms = this.moonsOf(i), R = this.bodies()[i].R;
    return { auto: ms.length ? 1.25 * Math.max.apply(null, ms.map((m) => m.a * (1 + m.e))) : 1.2 * this.soi(i, V.jd), min: 3 * R, max: 62 * AU };
  }
  zoom(factor) {
    const c = this.cfg(), fr = this.frame(c, this.flight(c));
    this.setState({ z: clamp((c.z || fr.auto) * factor, fr.min, fr.max) });
  }
  // Playback: the cursor advances `rate` days of flight per second of wall clock.
  run() {
    const raf = root.requestAnimationFrame;
    if (!raf || this._raf) return;
    let last = null;
    const step = (ts) => {
      this._raf = null;
      const c = this.cfg();
      if (!c.play) return;
      const dt = last == null ? 0 : Math.min(0.1, (ts - last) / 1000); last = ts;
      let k = c.k + this._rate * dt / this._tof * 1000, play = true;
      if (k >= 1000) { if (c.loop) k = 0; else { k = 1000; play = false; } }
      this.setState({ k: k, play: play });
      if (play) this._raf = raf(step);
    };
    this._raf = raf(step);
  }
  solve() {
    const c = this.cfg();
    if (!this.api || (c.job && c.job.state === 'running')) return;
    if (c.pdry >= c.pm0) { this.setState({ job: { state: 'failed', kind: 'Form', error: 'a massa seca precisa ficar abaixo da massa inicial' } }); return; }
    const body = { origin: IDS[c.o], target: IDS[c.d], departure_jd: c.jd, tof_days: c.tof, m0_kg: c.pm0, m_dry_kg: c.pdry, isp_s: c.pisp, f_max_n: c.pF, source: c.src, samples: 160 };
    const fail = (e) => this.setState({ job: { state: 'failed', kind: 'Request', error: String(e && e.message || e) } });
    // While it runs, the map shows the shots of the solver: the arc of each trial and where it had to end.
    this._ghosts = []; this._aim = { p: this.pos(c.d, c.jd + c.tof), d: c.d, jd: c.jd + c.tof };
    this.setState({ job: { state: 'running', elapsed: 0 }, play: false });
    const poll = (id) => root.fetch('api/job?id=' + id).then((r) => r.json()).then((j) => {
      if (j.state === 'running') {
        const old = this.cfg().job, was = old && old.shot, sh = j.shot && j.shot.xy_km ? j.shot : was;
        if (was && sh !== was) this._ghosts = this._ghosts.concat([was.xy_km]).slice(-8);
        this.setState({ job: { id: id, state: 'running', elapsed: j.elapsed_s, shot: sh, last: j.shot, steps: j.steps || [] } });
        root.setTimeout(() => poll(id), 200);
        return;
      }
      if (j.state !== 'done') { this.setState({ job: { state: j.state, kind: j.kind, error: j.error, elapsed: j.elapsed_s, limit: this.api.limits.time_limit_s.default } }); return; }
      j.result.live = true;
      this.live = (this.live || []).concat([j.result]);
      const now = this.cfg(), i = this.results(now.o, now.d).indexOf(j.result), job = { state: 'done', elapsed: j.elapsed_s, warm: j.result.metrics.warm_start, eps: j.result.metrics.homotopy_eps };
      this.setState(i >= 0 ? { job: job, meth: 'pmp', pi: i, play: false } : { job: job });
    }).catch(fail);
    root.fetch('api/solve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json().then((j) => { if (!r.ok) throw new Error(j.error || 'pedido recusado'); poll(j.job); })).catch(fail);
  }
  cancel() {
    const j = this.cfg().job;
    if (j && j.id && j.state === 'running') root.fetch('api/cancel?id=' + j.id, { method: 'POST' }).catch(() => {});
  }
  save(name, text, type) {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: type }));
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    root.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  // The trajectory on screen as a table: heliocentric, ecliptic of J2000, km and km/s.
  csv(c, V) {
    const B = this.bodies(), L = [
      '# JANO: ' + B[c.o].nome + ' para ' + B[c.d].nome + ', ' + (V.pmp ? 'Pontryagin, encontro heliocentrico com empuxo continuo, gravidade so do Sol' : 'Lambert de 2 impulsos, conicas ligadas'),
      '# partida JD ' + V.jd + ' TDB (' + this.isoOf(V.jd) + '), duracao ' + V.tof + ' dias',
      '# massa inicial ' + V.m0 + ' kg, massa seca ' + V.dry + ' kg, impulso especifico ' + V.isp + ' s, empuxo maximo ' + V.F + ' N',
      '# propelente ' + V.fuel.toFixed(4) + ' kg, massa final ' + V.mT.toFixed(4) + ' kg; heliocentrico, ecliptica J2000',
      't_s,jd_tdb,x_km,y_km,z_km,vx_km_s,vy_km_s,vz_km_s' + (V.pmp ? ',m_kg,aceleracao_frac,ux,uy,uz,comutacao' : '')
    ];
    V.rec.forEach((q) => L.push([q.t, (V.jd + q.t / 86400).toFixed(6)].concat(q.s, V.pmp ? [q.m, q.u].concat(q.ud, [q.rho]) : []).join(',')));
    return L.join('\n') + '\n';
  }
  renderVals() {
    const c = this.cfg(), B = this.bodies();
    const n = (x, d) => x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
    const de = (i) => (i === 2 ? 'da ' : 'de ') + B[i].nome, em = (i) => (i === 2 ? 'na ' : 'em ') + B[i].nome;
    const V = this.flight(c), pmp = V.pmp, modePmp = c.meth === 'pmp', M = V.M, tof = V.tof, jd0 = V.jd;
    const rec = V.rec, T = tof * 86400, t = T * c.k / 1000, jdc = jd0 + t / 86400, TL = this.timeline(V, n);
    const dur = (s) => s < 3600 ? n(s / 60, 0) + ' min' : s < 172800 ? Math.floor(s / 3600) + ' h ' + Math.round(s % 3600 / 60) + ' min' : n(s / 86400, 1) + ' dias';
    const dist = (km) => km >= 0.01 * AU ? n(km / AU, km >= 10 * AU ? 1 : km >= AU ? 2 : 3) + ' UA' : n(km, 0) + ' km';
    // state at the cursor
    const at = (tt) => {
      let lo = 0, hi = rec.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (rec[mid].t <= tt) lo = mid; else hi = mid; }
      const A = rec[lo], Bq = rec[hi];
      return { A: A, B: Bq, f: Bq.t > A.t ? clamp((tt - A.t) / (Bq.t - A.t), 0, 1) : 0 };
    };
    const now = at(t), A = now.A, Bq = now.B, f = now.f, mix = (a, b) => a + f * (b - a);
    const s = hermite(A, Bq, f).concat([3, 4, 5].map((j) => mix(A.s[j], Bq.s[j])));
    const uNow = pmp ? mix(A.u, Bq.u) : 0, burning = uNow > 0.02;
    // camera
    const fr = this.frame(c, V), half = clamp(c.z || fr.auto, fr.min, fr.max), sc = 262 / half, planetCam = /^\d$/.test(c.cam);
    const ctr = c.cam === 'sun' ? [0, 0, 0] : c.cam === 'craft' ? s : this.pos(+c.cam, jdc);
    const XY = (p) => [300 + (p[0] - ctr[0]) * sc, 300 - (p[1] - ctr[1]) * sc], put = (q) => q[0].toFixed(1) + ' ' + q[1].toFixed(1);
    const inFrame = (q, pad) => Math.abs(q[0] - 300) < 290 + pad && Math.abs(q[1] - 300) < 290 + pad;
    // planets, their orbits, moons and spheres of influence
    let others = '', dots = '', oOrbit = '', dOrbit = '', moonRings = '';
    const labs = [], moonDots = [], sois = [], P = [];
    for (let i = 0; i < 8; i++) {
      const el = this.elem(i, jdc), E0 = this.anom(el), p = this.orb(el, E0), q = XY(p), main = i === c.o || i === c.d, r = Math.max(3, B[i].R * sc);
      const ring = adaptive((E) => XY(this.orb(el, E)), E0, E0 + 2 * Math.PI, 0.2);
      P.push({ p: p, q: q });
      if (i === c.o) oOrbit = ring; else if (i === c.d) dOrbit = ring; else others += ring;
      if (!main && inFrame(q, r)) dots += disc(q[0], q[1], r);
      if (c.labels && inFrame(q, 0) && (main || c.cam === String(i) || el.a * sc > 46 || half < 0.5 * AU))
        labs.push({ x: (q[0] + Math.max(11, r + 6)).toFixed(1), y: (q[1] - Math.max(9, r * 0.7 + 4)).toFixed(1), t: B[i].nome, fill: '#A89880' });
      const ms = c.moons ? this.moonsOf(i) : [], reach = ms.length ? Math.max.apply(null, ms.map((m) => m.a * (1 + m.e))) * sc : 0;
      if (reach >= 4 && inFrame(q, reach)) ms.forEach((m) => {
        if (m.a * sc < 3) return;
        const me = this.satElem(m, jdc), mp = this.orb(me, me.E), mq = XY([p[0] + mp[0], p[1] + mp[1], 0]), mr = Math.max(1.8, m.R * sc);
        moonRings += adaptive((E) => { const w = this.orb(me, E); return XY([p[0] + w[0], p[1] + w[1], 0]); }, me.E, me.E + 2 * Math.PI, 0.2);
        if (!inFrame(mq, mr)) return;
        moonDots.push({ cx: mq[0].toFixed(1), cy: mq[1].toFixed(1), r: mr.toFixed(1) });
        if (c.labels && m.a * sc >= 16) labs.push({ x: (mq[0] + mr + 5).toFixed(1), y: (mq[1] - mr - 3).toFixed(1), t: m.nome, fill: '#D9BE8E' });
      });
      const rs = this.soi(i, jdc) * sc;
      if (c.soi && (main || c.cam === String(i)) && rs >= 6 && rs <= 3000 && inFrame(q, rs))
        sois.push({ cx: q[0].toFixed(1), cy: q[1].toFixed(1), r: rs.toFixed(1), lx: q[0].toFixed(1), ly: (q[1] - rs - 6).toFixed(1), t: rs >= 60 ? 'esfera de influência ' + de(i) + ', ' + dist(this.soi(i, jdc)) : '' });
    }
    const qo = P[c.o].q, qd = P[c.d].q, mainR = (i) => Math.max(3.2, B[i].R * sc);
    const qs = XY([0, 0, 0]), sunR = Math.max(5, RSUN * sc), sunSeen = inFrame(qs, sunR + 12), sunAng = Math.atan2(qs[1] - 300, qs[0] - 300);
    // the arc: flown, to fly, and thrust
    const here = XY(s), g = (tt) => { const b = at(tt); return XY(hermite(b.A, b.B, b.f)); };
    const past = adaptive(g, 0, t, T / 64), future = adaptive(g, t, T, T / 64);
    let burnMap = '';
    TL.runs.forEach((run) => { burnMap += adaptive(g, run[0], run[1], T / 64); });
    const vv = Math.hypot(s[3], s[4]) || 1, ud = pmp ? A.ud : [0, 0, 0], un = Math.hypot(ud[0], ud[1]) || 1;
    const ev = (p, txt) => {
      const q = XY(p), dx = q[0] - qs[0], dy = q[1] - qs[1], r = Math.hypot(dx, dy) || 1;
      return { x: (q[0] + dx / r * 20).toFixed(1), y: (q[1] + dy / r * 20 + 4).toFixed(1), a: dx >= 0 ? 'start' : 'end', t: c.labels && !planetCam && !(c.job && c.job.state === 'running') && inFrame(q, 0) ? txt : '', p: 'translate(' + put(q) + ')', show: !pmp && inFrame(q, 10) ? 'inline' : 'none' };
    };
    const e1 = ev(V.r1, 'partida ' + this.dateOf(jd0)), e2 = ev(V.r2, 'chegada ' + this.dateOf(jd0 + tof));
    // scale bar: astronomical units while one fits, kilometres below that
    const steps = []; for (let e = 2; e <= 10; e++) [1, 2, 5].forEach((m) => steps.push(m * Math.pow(10, e)));
    const useAU = 0.01 * AU * sc <= 96, barKm = (useAU ? [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20].map((u) => u * AU) : steps).filter((u) => u * sc <= 96).pop() || 100, barW = barKm * sc;
    // readouts
    const cx = 70 + c.k / 1000 * 1110, edge0 = c.k <= 0, edge1 = c.k >= 1000;
    const mass = pmp ? mix(A.m, Bq.m) : edge0 ? V.m0 : edge1 ? V.mT : M.m1;
    const spent = V.m0 - mass, togo = V.fuel - spent, margin = V.mT - V.dry, ok = margin >= 0;
    const arrY = +this.isoOf(jd0 + tof).slice(0, 4);
    const OK = '#86C29A', BAD = '#F0806A', el0 = (i) => this.elem(i, jd0), per = (i) => { const d = 2 * Math.PI * Math.sqrt(Math.pow(el0(i).a, 3) / MUS) / 86400; return d < 800 ? n(d, 1) + ' dias' : n(d / 365.25, 2) + ' anos'; };
    let lon = Math.atan2(s[1], s[0]) * 180 / Math.PI; if (lon < 0) lon += 360;
    const tH = this.hohmannDays(c.o, c.d, c.jd);
    const has = V.res.length > 0, arcs = TL.runs.length, burnDays = pmp ? V.K.burn_time_s / 86400 : 0;
    const MET = 'flex: 1 1 210px', ACT = MET + '; border-color: #E8872B; background: rgba(232,135,43,.16); color: #E8DCC8; font-weight: 600', IDLE = MET + '; border-color: rgba(232,220,200,.22); color: #E8DCC8; cursor: pointer';
    const TAGON = 'color: #F2A455; border-color: rgba(232,135,43,.6)';
    const phase = pmp ? (burning ? 'Empuxo' : 'Cruzeiro') : edge0 ? 'Impulso 1' : edge1 ? (c.cap ? 'Impulso 2' : 'Sobrevoo') : 'Cruzeiro';
    const isBurn = pmp ? burning : edge0 || (edge1 && c.cap);
    // playback
    const auto = RATES.reduce((a, b) => Math.abs(Math.log(b / (tof / 25))) < Math.abs(Math.log(a / (tof / 25))) ? b : a), rate = c.rate || auto;
    this._rate = rate; this._tof = tof;
    const shift = (dir) => () => { const i = RATES.indexOf(rate) + dir; if (i >= 0 && i < RATES.length) this.setState({ rate: RATES[i] }); };
    // Pontryagin: the solved problems of this pair, and whether the form asks for another one
    const canSolve = !!this.api, job = c.job, running = !!job && job.state === 'running', same = pmp && this.matching([V.R], c) === 0;
    const sols = has ? V.res.map((r, i) => { const q = r.problem; return { i: String(i), label: this.dateOf(q.epoch_jd) + ' / ' + n(q.tof_s / 86400, 0) + ' d / ' + n(q.m0_kg, 0) + ' kg / ' + n(q.f_max_n, 2) + ' N / ' + n(q.isp_s, 0) + ' s / propelente ' + n(r.metrics.fuel_kg, 1) + ' kg' + (r.live ? ' (sessão)' : '') }; }) : [{ i: '-1', label: 'Nenhuma solução para este par' }];
    let note = '', noteColor = '#A89880';
    // the calculation as it happens: the shot being tried, the homotopy ladder and the throttle of that shot
    const sh = running ? job.shot : null, last = running && job.last || {}, tried = running && job.steps || [], sci = (x) => x.toExponential(1).replace('.', ',').replace('e-', 'e−').replace('e+', 'e');
    const poly = (pts) => 'M' + pts.map((q) => put(XY(q))).join('L'), aim = running && this._aim ? XY(this._aim.p) : null;
    const sched = this.api && this.api.schedule || [], reached = tried.filter((q) => q.ok).reduce((a, q) => Math.min(a, q.eps), Infinity);
    const ladder = sched.map((e) => {
      const done = e >= reached - 1e-12, cur = !done && last.eps != null && e === sched.filter((v) => v <= last.eps + 1e-12)[0];
      return { label: String(e).replace('.', ','), style: 'flex: 1 1 0; height: 10px; border-radius: 2px; border: 1px solid ' + (done || cur ? '#E8872B' : 'rgba(232,220,200,.22)') + '; background: ' + (done ? '#E8872B' : cur ? 'rgba(232,135,43,.3)' : 'transparent') };
    });
    const stageText = !running ? '' : last.stage === 'warm' ? 'Partindo de uma solução vizinha, direto no problema de combustível (ε = 0)'
      : last.stage === 'start' ? 'Partida aleatória ' + last.attempt + ' de ' + (this.api.attempts || 20) + ' no problema de energia (ε = 1)'
      : last.stage === 'homotopy' ? 'Homotopia da energia para o combustível: ε = ' + String(+last.eps.toPrecision(3)).replace('.', ',') : 'Preparando o problema';
    const statText = !running || last.shots == null ? '' : 'tiro ' + n(last.shots, 0) + (last.miss_km != null ? ', erro de chegada ' + (last.miss_km >= 1e6 ? n(last.miss_km / 1e6, 2) + ' M km' : n(last.miss_km, last.miss_km < 10 ? 3 : 0) + ' km') + ' e ' + (last.miss_km_s >= 0.01 ? n(last.miss_km_s, 2) + ' km/s' : sci(last.miss_km_s * 1000) + ' m/s') : ', tiro fora do domínio') + ', resíduo ' + sci(last.residual);
    if (running) note = 'Resolvendo: ' + n(job.elapsed || 0, 0) + ' s. Partidas a frio levam de 10 a 100 s.';
    else if (job && job.state === 'done') { note = 'Resolvido em ' + n(job.elapsed, 1) + ' s' + (job.warm ? ', a partir de uma solução vizinha' : ', partida a frio') + (job.eps > 0 ? '; a homotopia parou em ε = ' + job.eps.toExponential(1) + ', veja a folga de otimalidade.' : '.'); noteColor = OK; }
    else if (job && job.state === 'cancelled') note = 'Cálculo cancelado.';
    else if (job && job.state === 'failed') {
      note = job.kind === 'RuntimeError' ? 'O método não convergiu para este problema (' + job.error + '). A causa mais comum é um voo curto demais para o empuxo: aumente a duração ou o empuxo, ou reduza a massa.'
        : job.kind === 'Timeout' ? 'Sem solução em ' + n(job.limit || 0, 0) + ' s; o cálculo foi interrompido.' : job.kind === 'Form' ? 'Corrija os campos: ' + job.error + '.' : 'O pedido falhou: ' + job.error;
      noteColor = BAD;
    } else if (!canSolve) note = 'Soluções gravadas por python -m jano.export. Para resolver outros problemas daqui, abra a interface com python -m jano.serve.';
    else if (!has) note = 'Nenhuma solução para este par. O mapa mostra a referência de Lambert até você resolver.';
    else if (!same) note = 'Os campos diferem da solução exibida. Resolva para atualizar.';
    else note = 'A solução exibida corresponde aos campos.';
    // vehicle fields: the Lambert vehicle, or the one of the Pontryagin problem
    const key = (name) => modePmp ? 'p' + name : name, numOf = (e) => +e.target.value;
    const field = (name) => (e) => {
      const lim = FIELDS[name], raw = parseFloat(String(e.target.value).replace(',', '.')), v = isFinite(raw) ? clamp(raw, lim[0], lim[1]) : c[name];
      e.target.value = v;
      this.draft({ [name]: v });
    };
    const vehOff = String(modePmp && !canSolve);
    // moons of the planet in focus
    const focus = planetCam && this.moonsOf(+c.cam).length ? +c.cam : this.moonsOf(c.d).length ? c.d : this.moonsOf(c.o).length ? c.o : -1;
    const moonRows = focus < 0 ? [] : this.moonsOf(focus).map((m) => {
      const mp = this.satPos(m, jdc), pp = P[focus].p;
      return { nome: m.nome, a: n(m.a, 0), per: n(m.per, m.per < 10 ? 3 : 2), R: n(m.R, 1), gm: m.gm >= 1 ? n(m.gm, 1) : m.gm.toPrecision(3).replace('.', ','), d: dist(Math.hypot(s[0] - pp[0] - mp[0], s[1] - pp[1] - mp[1], s[2] - pp[2] - mp[2])) };
    });
    const camName = c.cam === 'sun' ? 'no Sol' : c.cam === 'craft' ? 'na nave' : em(+c.cam);
    return {
      o: String(c.o), d: String(c.d), capVal: c.cap ? '1' : '0', dateIso: this.isoOf(c.jd),
      tof: c.tof, tofNum: c.tof, tofMin: Math.max(10, Math.round(tH * 0.4)), tofMax: Math.max(Math.round(tH * (modePmp ? 2.5 : 1.6)), Math.ceil(c.tof)), tofStep: Math.max(1, Math.round(tH / 400)),
      setO: (e) => { const o = numOf(e); this.retarget(o, o === c.d ? c.o : c.d, c.cap); },
      setD: (e) => { const d = numOf(e); this.retarget(d === c.o ? c.d : c.o, d, c.cap); },
      setCap: (e) => this.retarget(c.o, c.d, e.target.value === '1'),
      setDate: (e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) this.draft({ jd: this.jdOf(e.target.value) }); },
      setTof: (e) => this.draft({ tof: numOf(e) }),
      setTofNum: (e) => { const v = isFinite(parseFloat(e.target.value)) ? clamp(Math.round(parseFloat(e.target.value)), 10, 20000) : c.tof; e.target.value = v; this.draft({ tof: v }); },
      best: () => this.retarget(c.o, c.d, c.cap),
      setM0: field(key('m0')), setDry: field(key('dry')), setIsp: field(key('isp')), setF: field(key('F')), setH1: field('h1'), setH2: field('h2'),
      vm0: c[key('m0')], vdry: c[key('dry')], visp: c[key('isp')], vF: c[key('F')], h1: c.h1, h2: c.h2, vehOff: vehOff, fStep: modePmp ? '0.01' : '1',
      setK: (e) => this.setState({ k: numOf(e), play: false }),
      scrub: (e) => {
        if (e.type === 'pointermove' && !(e.buttons & 1)) return;
        const b = e.currentTarget.getBoundingClientRect(), fx = (e.clientX - b.left) / b.width * 1200;
        this.setState({ k: Math.round(clamp((fx - 70) / 1110, 0, 1) * 1000), play: false });
      },
      go0: () => this.setState({ k: 0, play: false }), go5: () => this.setState({ k: 500, play: false }), goT: () => this.setState({ k: 1000, play: false }),
      togglePlay: () => { if (c.play) this.setState({ play: false }); else { this.setState({ play: true, k: c.k >= 1000 ? 0 : c.k }); this.run(); } },
      slower: shift(-1), faster: shift(1), setLoop: (e) => this.setState({ loop: e.target.checked }),
      playLabel: c.play ? 'Pausar' : 'Reproduzir', playPressed: String(c.play), loopOn: String(c.loop),
      rateLabel: n(rate, rate < 1 ? 1 : 0) + (rate === 1 ? ' dia/s' : ' dias/s'), rateNote: 'voo inteiro em ' + (tof / rate < 90 ? n(tof / rate, 0) + ' s' : n(tof / rate / 60, 1) + ' min'),
      slowOff: String(RATES.indexOf(rate) <= 0), fastOff: String(RATES.indexOf(rate) >= RATES.length - 1),
      pickLam: () => this.setState({ meth: 'lam', play: false }),
      pickPmp: () => { if (!has && !canSolve) return; this.setState(Object.assign({ meth: 'pmp', pi: -1, play: false }, has ? this.asDraft(this.flight(Object.assign({}, c, { meth: 'pmp', pi: -1 })).R) : {})); },
      pickSol: (e) => { const i = numOf(e); if (V.res[i]) this.setState(Object.assign({ pi: i, play: false }, this.asDraft(V.res[i]))); },
      setSrc: (e) => this.draft({ src: e.target.value }), src: c.src,
      stageText: stageText, statText: statText, ladder: ladder, hasShot: !!sh,
      thrSpark: sh ? 'M' + sh.t_frac.map((tf, i) => (2 + 316 * tf).toFixed(1) + ' ' + (38 - 32 * sh.throttle[i]).toFixed(1)).join('L') : '',
      shotShow: running ? 'inline' : 'none', arcOp: running ? '0.3' : '1', shotPath: sh ? poly(sh.xy_km) : '', ghostPath: running ? (this._ghosts || []).map(poly).join('') : '',
      missPath: sh && aim ? 'M' + put(XY(sh.xy_km[sh.xy_km.length - 1])) + 'L' + put(aim) : '', aimTr: aim ? 'translate(' + put(aim) + ')' : '',
      aimX: aim ? (aim[0] + 14).toFixed(1) : '0', aimY: aim ? (aim[1] + 16).toFixed(1) : '0', aimText: running && this._aim ? 'alvo: ' + B[this._aim.d].nome + ' em ' + this.dateOf(this._aim.jd) : '',
      solve: () => this.solve(), cancel: () => this.cancel(), sols: sols, solVal: String(pmp ? V.pi : -1), solOff: String(!has),
      solveOff: String(!canSolve || running || same), running: running, solveLabel: running ? 'Resolvendo' : 'Resolver com Pontryagin', solveNote: note, solveNoteStyle: 'margin: 0; flex: 1 1 100%; color: ' + noteColor,
      modePmp: modePmp, modeLam: !modePmp, isLam: !pmp, isPmp: pmp, capOff: String(modePmp),
      lamStyle: modePmp ? IDLE : ACT, pmpStyle: modePmp ? ACT : has || canSolve ? IDLE : MET, lamPressed: String(!modePmp), pmpPressed: String(modePmp), pmpOff: String(!has && !canSolve),
      lamTag: modePmp ? 'referência' : 'ativo', lamTagStyle: modePmp ? '' : TAGON, pmpTag: modePmp ? 'ativo' : has ? V.res.length + (V.res.length > 1 ? ' soluções' : ' solução') : canSolve ? 'resolver' : 'sem resultado', pmpTagStyle: modePmp ? TAGON : '',
      k: Math.round(c.k), ctx: B[c.o].nome + ' para ' + B[c.d].nome + (pmp ? ', encontro heliocêntrico com empuxo contínuo' : ', órbita de partida a ' + n(c.h1, 0) + ' km' + (c.cap ? ' e de chegada a ' + n(c.h2, 0) + ' km' : ' e sobrevoo no destino')),
      dvTot: n(V.dv, 2), dvNote: pmp ? 'equivalente ao propelente gasto, pela equação do foguete' : 'partida ' + n(M.L.dv1, 2) + ' e chegada ' + n(M.L.dv2, 2) + ' km/s',
      fuelKg: n(V.fuel, 1), fuelColor: ok ? '#E8DCC8' : BAD, fuelDot: ok ? OK : BAD,
      fuelNote: ok ? 'margem de ' + n(margin, 1) + ' kg sobre a massa seca' : 'faltam ' + n(-margin, 1) + ' kg: massa final abaixo da seca',
      tofLabel: n(tof, 0), arrDate: this.dateOf(jd0 + tof),
      k4Label: pmp ? 'Tempo de empuxo' : 'Energia de partida C3', k4Val: pmp ? n(burnDays, 1) : n(M.L.vi1 * M.L.vi1, 2), k4Unit: pmp ? ' dias' : ' km²/s²',
      k4Note: pmp ? arcs + (arcs === 1 ? ' arco' : ' arcos') + ' de empuxo, ' + n(100 * burnDays / tof, 0) + ' % do voo a ' + n(V.F, 2) + ' N' : 'excesso hiperbólico ' + n(M.L.vi1, 2) + ' na partida e ' + n(M.L.vi2, 2) + ' km/s na chegada',
      tb1: pmp ? '' : dur(M.tb1), tb2: pmp ? '' : c.cap ? dur(M.tb2) : 'sem queima', arcsLabel: String(arcs), burnLabel: n(burnDays, 1) + ' dias',
      accel: n(1000 * (modePmp ? c.pF / c.pm0 : c.F / c.m0), modePmp ? 4 : 1), ratio: n((modePmp ? c.pm0 / c.pdry : c.m0 / c.dry), 2),
      vehNote: modePmp ? (canSolve ? 'Veículo do problema de Pontryagin. Depois de mudar um campo, resolva de novo.' : 'Veículo da solução gravada. Para mudá-lo aqui, abra a interface com python -m jano.serve.') : 'Veículo da referência de Lambert. O empuxo só entra na duração estimada das queimas.',
      oN: B[c.o].nome, oGM: n(B[c.o].gm, 3), oR: n(B[c.o].R, 1), oA: n(el0(c.o).a / AU, 4), oE: n(el0(c.o).e, 4), oP: per(c.o), oSoi: dist(this.soi(c.o, jd0)),
      dN: B[c.d].nome, dGM: n(B[c.d].gm, 3), dR: n(B[c.d].R, 1), dA: n(el0(c.d).a / AU, 4), dE: n(el0(c.d).e, 4), dP: per(c.d), dSoi: dist(this.soi(c.d, jd0)),
      hasMoons: focus >= 0, moonRows: moonRows, moonTitle: focus >= 0 ? 'Luas ' + de(focus) : '', moonPlanet: focus >= 0 ? em(focus) : '', moonCamOff: String(c.cam === String(focus)), seeMoons: () => this.setState({ cam: String(focus), z: null }),
      // map
      cam: c.cam, setCam: (e) => this.setState({ cam: e.target.value, z: null }),
      zoomIn: () => this.zoom(1 / 1.6), zoomOut: () => this.zoom(1.6), zoomFit: () => this.setState({ z: null }), fitOff: String(!c.z),
      // Ctrl + wheel, which is also what a pinch on a trackpad sends; a plain wheel keeps scrolling the page.
      wheel: (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); this.zoom(Math.exp(clamp(e.deltaY, -240, 240) * 0.0018)); },
      fov: 'campo de ' + dist(2 * half * 600 / 524), mapTitle: c.cam === 'sun' ? 'Sistema solar, plano da eclíptica' : 'Vista centrada ' + camName + ', plano da eclíptica',
      mapAria: 'Órbitas dos planetas e das luas, posições na data do cursor e arco de transferência; vista centrada ' + camName,
      moonsOn: String(c.moons), labelsOn: String(c.labels), soiOn: String(c.soi), vecOn: String(c.vec),
      setMoons: (e) => this.setState({ moons: e.target.checked }), setLabels: (e) => this.setState({ labels: e.target.checked }), setSoi: (e) => this.setState({ soi: e.target.checked }), setVec: (e) => this.setState({ vec: e.target.checked }),
      spokes: this.compass().spokes, bezel: this.compass().bezel, others: others, dots: dots, oOrbit: oOrbit, dOrbit: dOrbit, moonRings: moonRings, moonDots: moonDots, labs: labs, sois: sois,
      sunTr: 'translate(' + put(qs) + ')', sunR: sunR.toFixed(1), sunGlow: (sunR + 7).toFixed(1), sunShow: sunSeen ? 'inline' : 'none',
      sunDirTr: 'translate(' + (300 + 268 * Math.cos(sunAng)).toFixed(1) + ' ' + (300 + 268 * Math.sin(sunAng)).toFixed(1) + ')', sunDirShow: sunSeen ? 'none' : 'inline',
      sunDirText: 'Sol, ' + dist(Math.hypot(ctr[0], ctr[1], ctr[2])), sunDirAnchor: Math.cos(sunAng) > 0 ? 'end' : 'start', sunDirDx: Math.cos(sunAng) > 0 ? '-10' : '10',
      oP2: 'translate(' + put(qo) + ')', dP2: 'translate(' + put(qd) + ')', oDisc: mainR(c.o).toFixed(1), dDisc: mainR(c.d).toFixed(1), oHalo: (mainR(c.o) + 4.8).toFixed(1), dHalo: (mainR(c.d) + 4.8).toFixed(1),
      oShow: inFrame(qo, mainR(c.o) + 6) ? 'inline' : 'none', dShow: inFrame(qd, mainR(c.d) + 6) ? 'inline' : 'none',
      craft: 'translate(' + put(here) + ')', craftShow: inFrame(here, 16) ? 'inline' : 'none',
      past: past, future: future, burnMap: burnMap, vx: (here[0] + s[3] / vv * 30).toFixed(1), vy: (here[1] - s[4] / vv * 30).toFixed(1), sx: here[0].toFixed(1), sy: here[1].toFixed(1),
      tx: (here[0] + ud[0] / un * 34).toFixed(1), ty: (here[1] - ud[1] / un * 34).toFixed(1), thrOp: burning && c.vec ? '1' : '0', velOp: c.vec ? '1' : '0',
      legImp: pmp ? 'empuxo ligado' : 'impulso', legSw: pmp ? 'width: 18px; height: 4px; background: #E8872B' : 'width: 9px; height: 9px; background: #E8872B; transform: rotate(45deg)',
      e1: e1, e2: e2, impShow: pmp ? 'none' : 'inline', barPath: 'M16 588v-6M16 585h' + barW.toFixed(1) + 'M' + (16 + barW).toFixed(1) + ' 588v-6', barLabel: useAU ? n(barKm / AU, barKm < 0.1 * AU ? 2 : barKm < AU ? 1 : 0) + ' UA' : n(barKm, 0) + ' km',
      // instant
      dateLabel: this.dateOf(jdc), tplus: 'T+ ' + n(t / 86400, tof < 60 ? 1 : 0) + ' d', phase: phase, isBurn: isBurn, isCoast: !isBurn,
      rAU: n(Math.hypot(s[0], s[1], s[2]) / AU, 4), vKms: n(Math.hypot(s[3], s[4], s[5]), 2), odM: n(Math.hypot(s[0] - P[c.o].p[0], s[1] - P[c.o].p[1], s[2] - P[c.o].p[2]) / 1e6, 2), ddM: n(Math.hypot(s[0] - P[c.d].p[0], s[1] - P[c.d].p[1], s[2] - P[c.d].p[2]) / 1e6, 2),
      mKg: n(mass, 1), lon: n(lon, 1), thrN: pmp ? n(uNow * V.F, 2) : '', rhoNow: pmp ? n(mix(A.rho, Bq.rho), 4).replace('-', '−') : '',
      spentFlex: Math.max(spent, 0.001).toFixed(3), togoFlex: Math.max(togo, 0.001).toFixed(3), spentKg: n(spent, 1), togoKg: n(Math.max(togo, 0), 1),
      c1: ok ? OK : BAD, v1: ok ? 'margem ' + n(margin, 1) + ' kg' : 'faltam ' + n(-margin, 1) + ' kg',
      closeLabel: pmp ? 'Erro terminal em dynamics.py' : 'Erro de fechamento', closeVal: pmp ? n(V.K.terminal_error_m, 1) : n(M.close, 0), closeUnit: pmp ? ' m' : ' km', rminAU: n(V.rmin / AU, 3),
      hDrift: pmp ? V.K.hamiltonian_drift.toExponential(1).replace('-', '−') : '', gap: pmp ? (V.K.homotopy_eps > 0 ? 'até ' + n(V.K.optimality_gap_kg, 3) + ' kg' : 'bang-bang exato') : '',
      c4: arrY <= 2050 ? OK : BAD, v4: arrY <= 2050 ? 'dentro de 1800 a 2050' : 'chegada em ' + arrY + ', extrapolado',
      // timeline
      cx: cx.toFixed(1), pastW: (cx - 70).toFixed(1), futW: (1180 - cx).toFixed(1),
      rPath: TL.rPath, roPath: TL.roPath, rdPath: TL.rdPath, ddPath: TL.ddPath, rTop: TL.rTop, rBot: TL.rBot, dTop: TL.dTop, ticks: TL.ticks, tmarks: TL.tmarks, thrBand: TL.thrBand, rhoPath: TL.rhoPath,
      ev1: pmp ? 'função de comutação (escala comprimida): abaixo de zero, empuxo ligado' : 'impulso 1: ' + n(M.L.dv1, 2) + ' km/s, cerca de ' + dur(M.tb1) + ' a ' + n(c.F, 0) + ' N',
      ev2: pmp ? arcs + (arcs === 1 ? ' arco' : ' arcos') + ' de empuxo, ' + n(burnDays, 1) + ' dias a ' + n(V.F, 2) + ' N' : c.cap ? 'impulso 2: ' + n(M.L.dv2, 2) + ' km/s, cerca de ' + dur(M.tb2) : 'sobrevoo a ' + n(M.L.vi2, 2) + ' km/s, sem impulso',
      cruise: pmp ? '' : 'cruzeiro sem empuxo, ' + n(tof, 0) + ' dias',
      saveCsv: () => this.save('jano-' + IDS[c.o] + '-' + IDS[c.d] + '-' + this.isoOf(jd0) + '-' + Math.round(tof) + 'd.csv', this.csv(c, V), 'text/csv'),
      saveJson: () => { if (pmp) this.save('jano-' + IDS[c.o] + '-' + IDS[c.d] + '-' + this.isoOf(jd0) + '-' + Math.round(tof) + 'd.json', JSON.stringify(V.R, (k2, v) => k2 === '_flown' || k2 === 'live' ? undefined : v), 'application/json'); },
      jsonOff: String(!pmp),
      sbMethod: pmp ? 'Pontryagin: tiro indireto com homotopia, calculado em Python' : 'Lambert de 2 impulsos, cônicas ligadas',
      sbInteg: pmp ? 'Gravidade só do Sol; conferido no propagador de dynamics.py' : 'RK4 de passo variável',
      sbSolver: canSolve ? 'Solver local ativo' : 'Solver local inativo'
    };
  }
}

  if (typeof module !== 'undefined' && module.exports) module.exports = { Transferencia: Transferencia };
  else { const view = root.JanoView.mount(document.querySelector('[data-app]'), new Transferencia()); view.probe(); }
})(typeof window !== 'undefined' ? window : globalThis);
