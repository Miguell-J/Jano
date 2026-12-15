/* Transferência: choose origin, destination, departure and vehicle; inspect a transfer over time.
   Two sources: the Lambert reference computed here, and Pontryagin results, either written by
   `python -m jano.export` or solved on request by `python -m jano.serve`. */
(function (root) {
  'use strict';
  var JanoCore = root.JanoCore || require('./jano-core.js').JanoCore;
  var Scene = root.JanoScene || require('./scene3d.js');

const AU = 149597870.7, MUS = 132712440041.279419, RSUN = 695700; // km, km^3/s^2, km (IAU nominal solar radius)
const IDS = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const RATES = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]; // days of flight per second
const ROOM = 2.3;  // the engine should deliver this many times what Edelbaum's estimate asks
const ease = (k) => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
const still = () => !!root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
const PREFS = ['m0', 'dry', 'isp', 'F', 'h1', 'h2', 'pm0', 'pdry', 'pisp', 'pF', 'src', 'loop', 'moons', 'labels', 'soi', 'vec', 'grid'];
// Colours of the bodies in the 3D view, linear 0 to 1: Mercury to Neptune, then the moons and the Sun.
const TINT = [[0.60, 0.56, 0.51], [0.85, 0.78, 0.63], [0.29, 0.64, 0.87], [0.78, 0.38, 0.23], [0.79, 0.65, 0.49], [0.85, 0.75, 0.54], [0.61, 0.77, 0.79], [0.37, 0.52, 0.78]];
const TINT_MOON = [0.74, 0.71, 0.65], TINT_SUN = [1, 0.85, 0.63];
const VIEWS = { persp: [-60, 38], topo: [-90, 89.5], lado: [-90, 0] }; // azimuth and elevation of the camera, degrees
const STORE = 'jano.transferencia.v1';
// Lowest, highest and step of each vehicle field. The Pontryagin ones repeat LIMITS of src/jano/serve.py.
const FIELDS = { m0: [1, 1e6, 1], dry: [0.1, 1e6, 1], isp: [50, 20000, 1], F: [0.001, 1e7, 1], h1: [0, 1e7, 10], h2: [0, 1e7, 10],
  pm0: [1, 1e6, 1], pdry: [0.1, 1e6, 1], pisp: [100, 20000, 10], pF: [1e-4, 1e6, 0.01] };

// Position between two samples, from their positions and velocities (cubic Hermite), km.
function hermite(A, B, f) {
  const h = B.t - A.t, f2 = f * f, f3 = f2 * f, a = 2 * f3 - 3 * f2 + 1, b = (f3 - 2 * f2 + f) * h, c = 3 * f2 - 2 * f3, d = (f3 - f2) * h;
  return [0, 1, 2].map((j) => a * A.s[j] + b * A.s[j + 3] + c * B.s[j] + d * B.s[j + 3]);
}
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
      cam: pick('cam', 'sun'), z: st.z || null, az: pick('az', VIEWS.persp[0]), el: pick('el', VIEWS.persp[1]), tab: st.tab || 'vista', sel: st.sel || 'missao',
      moons: pick('moons', true), labels: pick('labels', true), soi: pick('soi', false), vec: pick('vec', true), grid: pick('grid', true),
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
  // What the engine delivers if it runs the whole flight, and what going from one orbit to the other asks
  // of continuous thrust, in km/s. The second is Edelbaum's estimate between circular orbits with a change of
  // plane; Lambert's two impulses are no guide here (near half a turn they ask several times more).
  budget(o, d, jd, tof, c) {
    if (!(c.pm0 > c.pdry)) return null;
    const MUS = 132712440041.279419, a = this.elem(o, jd), b = this.elem(d, jd), v1 = Math.sqrt(MUS / a.a), v2 = Math.sqrt(MUS / b.a);
    const ce = c.pisp * 9.80665 / 1000, burnt = Math.min(c.pF * tof * 86400 / (ce * 1000 * c.pm0), 1 - c.pdry / c.pm0);
    return { can: -ce * Math.log(1 - burnt), ask: Math.sqrt(v1 * v1 + v2 * v2 - 2 * v1 * v2 * Math.cos(Math.PI / 2 * Math.abs(a.I - b.I))) };
  }
  // Lambert's best window suits impulses. For continuous thrust the flight is stretched, up to 2.5 times
  // Hohmann's, until the engine has room; if it never has, the duration is left as it was.
  roomy(o, d, jd, tof, c) {
    const top = 2.5 * this.hohmannDays(o, d, jd);
    for (let t = tof; t <= top; t = Math.ceil(t * 1.08)) { const b = this.budget(o, d, jd, t, c); if (b && b.can >= ROOM * b.ask) return t; }
    return tof;
  }
  retarget(o, d, cap) {
    const c = this.cfg(), w = this.bestWindow(o, d, this.jdOf('2026-12-15'), cap, c.h1, c.h2);
    const keep = c.meth === 'pmp' && (this.api || this.results(o, d).length);
    if (keep && this.api && !this.results(o, d).length) w.tof = this.roomy(o, d, w.jd, w.tof, c);
    this.glide({ o: o, d: d, cap: cap, jd: w.jd, tof: w.tof, job: c.job && c.job.state === 'running' ? c.job : null, meth: keep ? 'pmp' : 'lam', pi: -1, z: null, cam: /^\d$/.test(c.cam) ? 'sun' : c.cam, play: false });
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
  timeline(V, n, TW) {
    if (this._tl && this._tl.rec === V.rec && this._tl.TW === TW) return this._tl;
    const rec = V.rec, tof = V.tof, T = tof * 86400, X = (tt) => 70 + tt / T * (TW - 90), on = (q) => q.u > 0.02;
    const all = rec.map((q) => q.r).concat(rec.map((q) => q.ro), rec.map((q) => q.rd)), rLo = Math.min.apply(null, all), rHi = Math.max.apply(null, all), rSpan = (rHi - rLo) || 1;
    const dHi = Math.max.apply(null, rec.map((q) => q.dd)) || 1;
    const curve = (key, y0, span, lo0, range) => 'M' + rec.map((q) => X(q.t).toFixed(1) + ' ' + (y0 + span * (1 - (q[key] - lo0) / range)).toFixed(1)).join('L');
    const step = [5, 10, 20, 30, 50, 100, 200, 365.25, 730.5, 1826.25, 3652.5, 7305, 18262.5].filter((u) => tof / u <= 8)[0] || 36525;
    const ticks = []; let tmarks = '';
    for (let dd = 0; dd <= tof + 1e-6; dd += step) {
      ticks.push({ left: (X(dd * 86400) / TW * 100).toFixed(2) + '%', at: (dd / tof * 100).toFixed(2) + '%', label: dd === 0 ? '0' : step < 365 ? n(dd, 0) + ' d' : n(dd / 365.25, 0) + ' a' });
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
    this._tl = { rec: rec, TW: TW, bands: runs.map((r) => ({ left: (r[0] / T * 100).toFixed(3) + '%', width: ((r[1] - r[0]) / T * 100).toFixed(3) + '%' })), rPath: curve('r', 26, 66, rLo, rSpan), roPath: curve('ro', 26, 66, rLo, rSpan), rdPath: curve('rd', 26, 66, rLo, rSpan), ddPath: curve('dd', 152, 60, 0, dHi),
      rTop: n(rHi / AU, 2) + ' UA', rBot: n(rLo / AU, 2) + ' UA', dTop: n(dHi / 1e6, 0) + ' M km', ticks: ticks, tmarks: tmarks, thrBand: thrBand, rhoPath: rhoPath, runs: runs };
    return this._tl;
  }
  // Half-height of the view in km, at the body the camera looks at, when the zoom is automatic; and its limits.
  frame(c, V) {
    const Q = (i) => { const e = this.elem(i, V.jd); return e.a * (1 + e.e); }, sun = 1.12 * Math.max(Q(c.o), Q(c.d), V.rmax);
    if (c.cam === 'sun') return { auto: sun, min: 5 * RSUN, max: 62 * AU };
    if (c.cam === 'craft') return { auto: 0.2 * sun, min: 2e4, max: 62 * AU };
    const i = +c.cam, ms = this.moonsOf(i), R = this.bodies()[i].R;
    return { auto: ms.length ? 1.25 * Math.max.apply(null, ms.map((m) => m.a * (1 + m.e))) : 1.2 * this.soi(i, V.jd), min: 3 * R, max: 62 * AU };
  }
  zoom(factor, smooth) {
    const c = this.cfg(), fr = this.frame(c, this.flight(c)), patch = { z: clamp((c.z || fr.auto) * factor, fr.min, fr.max) };
    if (smooth) this.glide(patch, 260); else this.setState(patch);
  }
  // Moves the view to the pose that `patch` asks for instead of jumping there: presets, a new center, the zoom buttons.
  glide(patch, ms) {
    const raf = root.requestAnimationFrame;
    if (!raf || !this._pose || still()) { this.setState(patch); return; }
    const g = this._glide = { from: this._pose, k: 0, t0: null, ms: ms || 420 };
    this.setState(patch);
    const step = (ts) => {
      if (this._glide !== g) return;
      if (g.t0 == null) g.t0 = ts;
      g.k = Math.min(1, (ts - g.t0) / g.ms);
      if (g.k >= 1) this._glide = null;
      this.setState({});
      if (this._glide === g) raf(step);
    };
    raf(step);
  }
  // A new solution is drawn in from departure to arrival, once, while its totals count up.
  reveal(ms) {
    const raf = root.requestAnimationFrame;
    if (!raf || still()) return;
    const r = this._reveal = { k: 0, t0: null, ms: ms || 1400 };
    const step = (ts) => {
      if (this._reveal !== r) return;
      if (r.t0 == null) r.t0 = ts;
      r.k = Math.min(1, (ts - r.t0) / r.ms);
      if (r.k >= 1) this._reveal = null;
      this.setState({});
      if (this._reveal === r) raf(step);
    };
    raf(step);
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
    this.march();
    const poll = (id) => root.fetch('api/job?id=' + id).then((r) => r.json()).then((j) => {
      if (j.state === 'running') {
        const old = this.cfg().job, was = old && old.shot, sh = j.shot && j.shot.xyz_km ? j.shot : was;
        if (was && sh !== was) this._ghosts = this._ghosts.concat([was.xyz_km]).slice(-8);
        this.setState({ job: { id: id, state: 'running', elapsed: j.elapsed_s, shot: sh, last: j.shot, steps: j.steps || [] } });
        root.setTimeout(() => poll(id), 200);
        return;
      }
      if (j.state !== 'done') { this.setState({ job: { state: j.state, kind: j.kind, error: j.error, elapsed: j.elapsed_s, limit: this.api.limits.time_limit_s.default } }); return; }
      j.result.live = true;
      this.live = (this.live || []).concat([j.result]);
      const now = this.cfg(), i = this.results(now.o, now.d).indexOf(j.result), job = { state: 'done', elapsed: j.elapsed_s, warm: j.result.metrics.warm_start, eps: j.result.metrics.homotopy_eps };
      this.setState(i >= 0 ? { job: job, meth: 'pmp', pi: i, play: false } : { job: job });
      if (i >= 0) this.reveal();
    }).catch(fail);
    root.fetch('api/solve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json().then((j) => { if (!r.ok) throw new Error(j.error || 'pedido recusado'); poll(j.job); })).catch(fail);
  }
  // While the solver works, the dashes of the shot being tried keep moving.
  march() {
    const raf = root.requestAnimationFrame;
    if (!raf || this._march || (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const step = (ts) => {
      this._march = null;
      const j = this.cfg().job;
      if (!j || j.state !== 'running' || !this.scene) return;
      if (this.cfg().tab === 'vista') this.scene.draw(this._frame, ts / 700);
      this._march = raf(step);
    };
    this._march = raf(step);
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
    const light = !!root.document && root.document.documentElement.getAttribute('data-tema') === 'claro';
    const n = (x, d) => x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
    const de = (i) => (i === 2 ? 'da ' : 'de ') + B[i].nome, em = (i) => (i === 2 ? 'na ' : 'em ') + B[i].nome;
    const V = this.flight(c), pmp = V.pmp, modePmp = c.meth === 'pmp', M = V.M, tof = V.tof, jd0 = V.jd;
    const rec = V.rec, T = tof * 86400, t = T * c.k / 1000, jdc = jd0 + t / 86400;
    const TW = 1200, TL = this.timeline(V, n, TW);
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
    // camera: it looks at the chosen body; `half` km lie between the center and the top edge of the view
    const fr = this.frame(c, V), planetCam = /^\d$/.test(c.cam);
    let half = clamp(c.z || fr.auto, fr.min, fr.max), ctr = c.cam === 'sun' ? [0, 0, 0] : c.cam === 'craft' ? s : this.pos(+c.cam, jdc), az = c.az, el = c.el;
    // A glide in course: the view is somewhere between the pose it left and the one the state asks for.
    const gl = this._glide;
    if (gl) {
      const e = ease(gl.k), a = gl.from, turn = ((az - a.az) % 360 + 540) % 360 - 180;
      az = a.az + turn * e; el = a.el + (el - a.el) * e; half = Math.exp(Math.log(a.half) + (Math.log(half) - Math.log(a.half)) * e);
      ctr = [0, 1, 2].map((i) => a.ctr[i] + (ctr[i] - a.ctr[i]) * e);
    }
    this._pose = { az: az, el: el, half: half, ctr: ctr };
    const range = half / Scene.TAN;
    const size = this.scene && c.tab === 'vista' ? this.scene.size() : this._size || [880, 560], cam = Scene.camera(az, el, size[0], size[1]);
    this._size = size;
    // km to view units: relative to the center of the view, in units of the camera's distance to it
    const U = (p) => [(p[0] - ctr[0]) / range, (p[1] - ctr[1]) / range, (p[2] - ctr[2]) / range];
    const at3 = (p) => cam.project(U(p)), pxAt = (km, q) => km / range * cam.scale / q[2], put = (q) => q[0].toFixed(1) + ' ' + q[1].toFixed(1);
    const seen = (q, pad) => !!q && q[0] > -pad && q[0] < size[0] + pad && q[1] > -pad && q[1] < size[1] + pad;
    // A curve g(u), in km, as a polyline in view units. Pieces are split until each is straight to about 0.3 px
    // as seen from the camera, so orbits and arcs stay smooth at any zoom, near or far.
    const curve3 = (g, a, b, coarse) => {
      const out = [], TOL = 0.3 / cam.scale;
      const walk = (u0, p0, u1, p1, depth) => {
        const um = (u0 + u1) / 2, pm = U(g(um)), dev = Math.hypot(pm[0] - (p0[0] + p1[0]) / 2, pm[1] - (p0[1] + p1[1]) / 2, pm[2] - (p0[2] + p1[2]) / 2);
        const far = Math.max(0.02, Math.hypot(pm[0] - cam.eye[0], pm[1] - cam.eye[1], pm[2] - cam.eye[2]));
        if (depth < 22 && out.length < 18000 && (u1 - u0 > coarse || dev > TOL * far)) { walk(u0, p0, um, pm, depth + 1); walk(um, pm, u1, p1, depth + 1); return; }
        out.push(p1[0], p1[1], p1[2]);
      };
      if (!(b > a)) return out;
      const p0 = U(g(a));
      out.push(p0[0], p0[1], p0[2]); walk(a, p0, b, U(g(b)), 0);
      return out;
    };
    const circle = (o, r, ax, ay) => curve3((w) => [o[0] + r * (Math.cos(w) * ax[0] + Math.sin(w) * ay[0]), o[1] + r * (Math.cos(w) * ax[1] + Math.sin(w) * ay[1]), o[2] + r * (Math.cos(w) * ax[2] + Math.sin(w) * ay[2])], 0, 2 * Math.PI, 0.2);
    // Labels that would cover one already placed are left out; the bodies that matter most are placed first.
    const boxes = [], free = (q, dx, dy, t) => {
      const b = [q[0] + dx - 2, q[1] + dy, q[0] + dx + 6.4 * t.length + 6, q[1] + dy + 16];
      if (boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) return false;
      boxes.push(b);
      return true;
    };
    const tag = (q, dx, dy, t, fill) => ({ pos: 'transform: translate(' + (q[0] + dx).toFixed(1) + 'px, ' + (q[1] + dy).toFixed(1) + 'px); color: ' + fill, t: t });
    // planets, their orbits, moons and spheres of influence
    const others = [], oOrbit = [], dOrbit = [], moonRings = [], soiRings = [], bodies = [], tags = [], picks = [], P = [];
    for (let i = 0; i < 8; i++) {
      const el = this.elem(i, jdc), E0 = this.anom(el), p = this.orb(el, E0), q = at3(p), main = i === c.o || i === c.d;
      (i === c.o ? oOrbit : i === c.d ? dOrbit : others).push(curve3((E) => this.orb(el, E), E0, E0 + 2 * Math.PI, 0.2));
      P.push({ p: p, q: q });
      bodies.push({ p: U(p), r: B[i].R / range, min: main ? 3.6 : 3, color: light ? TINT[i].map((v) => 0.78 * v) : TINT[i] });
      if (!q) continue;
      const r = Math.max(3, pxAt(B[i].R, q));
      if (c.labels && seen(q, 0) && (main || c.cam === String(i) || el.a / range * cam.scale > 46 || half < 0.5 * AU) && (free(q, Math.max(10, r + 6), -Math.max(22, r * 0.7 + 16), B[i].nome) || main))
        picks.push(Object.assign(tag(q, Math.max(10, r + 6), -Math.max(22, r * 0.7 + 16), B[i].nome, 'var(--areia-2)'), { em: em(i), go: () => this.glide({ cam: String(i), z: null }) }));
      const ms = c.moons ? this.moonsOf(i) : [], reach = ms.length ? pxAt(Math.max.apply(null, ms.map((m) => m.a * (1 + m.e))), q) : 0;
      if (reach >= 4 && seen(q, reach)) ms.forEach((m) => {
        if (pxAt(m.a, q) < 3) return;
        const me = this.satElem(m, jdc), w0 = this.orb(me, me.E), mp = [p[0] + w0[0], p[1] + w0[1], p[2] + w0[2]], mq = at3(mp);
        moonRings.push(curve3((E) => { const w = this.orb(me, E); return [p[0] + w[0], p[1] + w[1], p[2] + w[2]]; }, me.E, me.E + 2 * Math.PI, 0.2));
        bodies.push({ p: U(mp), r: m.R / range, min: 1.8, color: light ? TINT_MOON.map((v) => 0.7 * v) : TINT_MOON });
        if (c.labels && seen(mq, 0) && pxAt(m.a, q) >= 16 && free(mq, Math.max(6, pxAt(m.R, mq) + 5), -18, m.nome)) tags.push(tag(mq, Math.max(6, pxAt(m.R, mq) + 5), -18, m.nome, 'var(--duna)'));
      });
      const rs = this.soi(i, jdc), rsPx = pxAt(rs, q);
      if (c.soi && (main || c.cam === String(i)) && rsPx >= 6 && rsPx <= 4000 && seen(q, rsPx)) {
        soiRings.push(circle(p, rs, [1, 0, 0], [0, 1, 0]), circle(p, rs, [1, 0, 0], [0, 0, 1]), circle(p, rs, [0, 1, 0], [0, 0, 1]));
        const top = at3([p[0], p[1], p[2] + rs]);
        if (c.labels && rsPx >= 60 && seen(top, 0)) tags.push(tag(top, 6, -20, 'esfera de influência ' + de(i) + ', ' + dist(rs), 'var(--areia-2)'));
      }
    }
    bodies.push({ p: U([0, 0, 0]), r: RSUN / range, min: 5, color: light ? [0.96, 0.62, 0.12] : TINT_SUN, sun: true });
    const qSun = at3([0, 0, 0]);
    if (c.labels && c.cam !== 'sun' && seen(qSun, 0)) picks.push(Object.assign(tag(qSun, 12, -22, 'Sol', 'var(--especiaria-2)'), { em: 'no Sol', go: () => this.glide({ cam: 'sun', z: null }) }));
    // grid: rings on the plane of the ecliptic around the center of the view, at round distances
    const grid = [];
    let gridStep = 0, gridText = '';
    if (c.grid) {
      const need = 70 / cam.scale * range, km = []; for (let e = 2; e <= 10; e++) [1, 2, 5].forEach((m) => km.push(m * Math.pow(10, e)));
      const au = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20].map((u) => u * AU);
      const inAU = need >= 0.004 * AU, ring = (d) => inAU ? n(d / AU, d < 0.095 * AU ? 2 : d < 0.95 * AU ? 1 : 0) + ' UA' : d >= 1e6 ? n(d / 1e6, 0) + ' M km' : n(d, 0) + ' km';
      gridStep = (inAU ? au : km).filter((u) => u >= need)[0] || 20 * AU; gridText = ring(gridStep);
      const rings = Math.min(12, Math.max(2, Math.ceil(2.2 * half * Math.max(1, size[0] / size[1]) / gridStep)));
      for (let j = 1; j <= rings; j++) {
        grid.push(circle(ctr, j * gridStep, [1, 0, 0], [0, 1, 0]));
        const q = at3([ctr[0] + j * gridStep, ctr[1], ctr[2]]);
        if (c.labels && seen(q, 60) && q[0] < size[0] - 50 && (rings <= 6 || j % 2 === 0) && free(q, 4, -17, ring(j * gridStep))) tags.push(tag(q, 4, -17, ring(j * gridStep), 'var(--areia-2)'));
      }
      for (let j = 0; j < 12; j++) {
        const cs = Math.cos(j * Math.PI / 6), sn = Math.sin(j * Math.PI / 6);
        grid.push(U([ctr[0] + gridStep * cs, ctr[1] + gridStep * sn, ctr[2]]).concat(U([ctr[0] + rings * gridStep * cs, ctr[1] + rings * gridStep * sn, ctr[2]])));
      }
    }
    // the arc: flown, to fly, thrust arcs with the direction of thrust along them
    const g3 = (tt) => { const b = at(tt); return hermite(b.A, b.B, b.f); }, here3 = U(s), here = cam.project(here3);
    // While a new solution is revealed, the arc exists only up to tEnd.
    const shown = this._reveal ? ease(this._reveal.k) : 1, tEnd = shown * T;
    const past = curve3(g3, 0, Math.min(t, tEnd), T / 64), future = tEnd >= t ? curve3(g3, t, tEnd, T / 64) : null, burn = TL.runs.filter((run) => run[0] < tEnd).map((run) => curve3(g3, run[0], Math.min(run[1], tEnd), T / 64));
    const quills = [];
    if (pmp) {
      const lit = rec.filter((q) => q.u > 0.02 && q.t <= tEnd), every = Math.max(1, Math.ceil(lit.length / 70));
      lit.forEach((q, i) => { if (i % every) return; const a = U(q.s); quills.push(a.concat([a[0] + 0.05 * q.u * q.ud[0], a[1] + 0.05 * q.u * q.ud[1], a[2] + 0.05 * q.u * q.ud[2]])); });
    }
    const vv = Math.hypot(s[3], s[4], s[5]) || 1, ud = pmp ? A.ud : [0, 0, 0], busy = !!c.job && c.job.state === 'running', fade = busy ? 0.3 : 1;
    const plume = 0.05 * (0.7 + 0.3 * Math.sin((root.performance ? root.performance.now() : 0) / 45));
    const ev = (p, txt, show) => {
      const q = at3(p), ok3 = seen(q, 10);
      if (ok3 && c.labels && !busy) tags.push(tag(q, 12, 4, txt, 'var(--especiaria-2)'));
      return { p: ok3 ? 'translate(' + put(q) + ')' : '', show: show && ok3 ? 'inline' : 'none' };
    };
    const e1 = ev(V.r1, 'partida ' + this.dateOf(jd0), !pmp), e2 = ev(V.r2, 'chegada ' + this.dateOf(jd0 + tof), !pmp && c.cap);
    // the solver at work: the arc of the shot being tried, the ones before it, and where it had to end
    const shotNow = busy && c.job.shot ? c.job.shot : null, flat = (pts) => { const o = []; pts.forEach((q) => { const u = U(q); o.push(u[0], u[1], u[2]); }); return o; };
    const aim = busy && this._aim ? at3(this._aim.p) : null, endPt = shotNow ? shotNow.xyz_km[shotNow.xyz_km.length - 1] : null;
    // the colours of the theme, for what WebGL draws: ink on paper in the light one
    const SAND = light ? [0.24, 0.21, 0.18] : [0.91, 0.86, 0.78], SPICE = light ? [0.74, 0.35, 0.02] : [0.91, 0.53, 0.17], SPICE2 = light ? [0.60, 0.29, 0.02] : [0.95, 0.64, 0.33],
      IBAD = light ? [0.09, 0.41, 0.67] : [0.29, 0.64, 0.87], DUNA = light ? [0.48, 0.38, 0.18] : [0.85, 0.75, 0.56];
    const lines = [
      { polys: grid, color: SAND.concat(0.075), width: 1 },
      { polys: others, color: SAND.concat(0.24), width: 1 },
      { polys: oOrbit, color: IBAD.concat(0.75), width: 1.2, dash: 0.014 },
      { polys: dOrbit, color: DUNA.concat(0.85), width: 1.2, dash: 0.014 },
      { polys: moonRings, color: DUNA.concat(0.45), width: 1 },
      { polys: soiRings, color: SAND.concat(0.4), width: 1, dash: 0.006 },
      { polys: burn, color: SPICE.concat(0.5 * fade), width: 7 },
      { polys: future ? [future] : [], color: DUNA.concat(0.95 * fade), width: 1.6, dash: 0.007 },
      { polys: [past], color: IBAD.concat(fade), width: 2.4 },
      { polys: c.vec ? quills : [], color: SPICE2.concat(0.9 * fade), width: 1.2 },
      { polys: busy ? (this._ghosts || []).map(flat) : [], color: SPICE2.concat(0.25), width: 1 },
      { polys: shotNow ? [flat(shotNow.xyz_km)] : [], color: SPICE2.concat(1), width: 1.8, dash: 0.012, march: true },
      { polys: shotNow && this._aim ? [flat([endPt, this._aim.p])] : [], color: light ? [0.70, 0.22, 0.16, 1] : [0.94, 0.5, 0.42, 1], width: 1.2, dash: 0.006 },
      { polys: c.vec ? [here3.concat([here3[0] + 0.07 * s[3] / vv, here3[1] + 0.07 * s[4] / vv, here3[2] + 0.07 * s[5] / vv])] : [], color: light ? [0.11, 0.10, 0.09, 1] : [1, 0.96, 0.88, 1], width: 1.4 },
      { polys: c.vec && burning ? [here3.concat([here3[0] + 0.085 * ud[0], here3[1] + 0.085 * ud[1], here3[2] + 0.085 * ud[2]])] : [], color: SPICE.concat(1), width: 3 },
      // the exhaust, opposite to the thrust, flickering while the flight plays
      { polys: burning && c.play && !still() ? [here3.concat([0, 1, 2].map((i) => here3[i] - plume * ud[i]))] : [], color: SPICE2.concat(0.55), width: 6 }
    ];
    const frame = this._frame = { az: az, el: el, lines: lines, bodies: bodies, sun: U([0, 0, 0]), bg: light ? [0.988, 0.984, 0.973] : null };
    if (this.scene && c.tab === 'vista') this.scene.draw(frame, 0);
    const qo = P[c.o].q, qd = P[c.d].q, halo = (i, q) => (Math.max(3.6, pxAt(B[i].R, q)) + 5).toFixed(1);
    // the triad in the corner: where x (vernal equinox), y and z (ecliptic north) point on the screen
    const triad = ['x', 'y', 'z'].map((name, j) => ({ x2: (30 + 21 * cam.right[j]).toFixed(1), y2: (30 - 21 * cam.top[j]).toFixed(1), lx: (30 + 29 * cam.right[j]).toFixed(1), ly: (34 - 29 * cam.top[j]).toFixed(1), t: name, op: (0.55 + 0.45 * Math.max(0, cam.eye[j])).toFixed(2) }));
    // mission sequence: what happens, when, and what it costs
    const massAt = (tt) => { const b = at(tt); return b.A.m + b.f * (b.B.m - b.A.m); }, kOf = (tt) => Math.round(tt / T * 1000);
    const seq = [];
    if (pmp) {
      const cuts = [0]; TL.runs.forEach((r) => { if (r[0] > cuts[cuts.length - 1]) cuts.push(r[0]); if (r[1] > cuts[cuts.length - 1]) cuts.push(r[1]); }); if (T > cuts[cuts.length - 1]) cuts.push(T);
      for (let j = 0; j + 1 < cuts.length; j++) {
        const a = cuts[j], b = cuts[j + 1], lit = TL.runs.some((r) => r[0] <= a + 1 && r[1] >= b - 1);
        seq.push({ tipo: lit ? 'Empuxo' : 'Cruzeiro', dot: lit ? 'var(--especiaria)' : 'transparent', quando: this.dateOf(jd0 + a / 86400), dur: n((b - a) / 86400, 1) + ' d',
          det: lit ? 'propelente ' + n(massAt(a + 1) - massAt(b - 1), 1) + ' kg' : 'motor desligado', massa: n(massAt(b - 1), 1) + ' kg', on: String(t >= a && (t < b || j + 2 === cuts.length)), go: () => this.setState({ k: kOf(a), play: false }) });
      }
    } else {
      seq.push({ tipo: 'Impulso 1', dot: 'var(--especiaria)', quando: this.dateOf(jd0), dur: dur(M.tb1), det: 'Δv ' + n(M.L.dv1, 2) + ' km/s', massa: n(M.m1, 1) + ' kg', on: String(c.k <= 0), go: () => this.setState({ k: 0, play: false }) });
      seq.push({ tipo: 'Cruzeiro', dot: 'transparent', quando: this.dateOf(jd0), dur: n(tof, 0) + ' d', det: 'sem empuxo', massa: n(M.m1, 1) + ' kg', on: String(c.k > 0 && c.k < 1000), go: () => this.setState({ k: 500, play: false }) });
      seq.push({ tipo: c.cap ? 'Impulso 2' : 'Sobrevoo', dot: c.cap ? 'var(--especiaria)' : 'transparent', quando: this.dateOf(jd0 + tof), dur: c.cap ? dur(M.tb2) : 'sem queima', det: c.cap ? 'Δv ' + n(M.L.dv2, 2) + ' km/s' : 'v∞ ' + n(M.L.vi2, 2) + ' km/s', massa: n(V.mT, 1) + ' kg', on: String(c.k >= 1000), go: () => this.setState({ k: 1000, play: false }) });
    }
    // readouts
    const cx = 70 + c.k / 1000 * (TW - 90), edge0 = c.k <= 0, edge1 = c.k >= 1000;
    const mass = pmp ? mix(A.m, Bq.m) : edge0 ? V.m0 : edge1 ? V.mT : M.m1;
    const spent = V.m0 - mass, togo = V.fuel - spent, margin = V.mT - V.dry, ok = margin >= 0;
    const arrY = +this.isoOf(jd0 + tof).slice(0, 4);
    const OK = 'var(--ok)', BAD = 'var(--falha)', el0 = (i) => this.elem(i, jd0), per = (i) => { const d = 2 * Math.PI * Math.sqrt(Math.pow(el0(i).a, 3) / MUS) / 86400; return d < 800 ? n(d, 1) + ' dias' : n(d / 365.25, 2) + ' anos'; };
    let lon = Math.atan2(s[1], s[0]) * 180 / Math.PI; if (lon < 0) lon += 360;
    const tH = this.hohmannDays(c.o, c.d, c.jd);
    const has = V.res.length > 0, arcs = TL.runs.length, burnDays = pmp ? V.K.burn_time_s / 86400 : 0;
    const MET = 'flex: 1 1 210px', ACT = MET + '; border-color: var(--especiaria); background: var(--sel); color: var(--areia); font-weight: 600', IDLE = MET + '; border-color: var(--linha); color: var(--areia); cursor: pointer';
    const TAGON = 'color: var(--especiaria-2); border-color: var(--especiaria)';
    const phase = pmp ? (burning ? 'Empuxo' : 'Cruzeiro') : edge0 ? 'Impulso 1' : edge1 ? (c.cap ? 'Impulso 2' : 'Sobrevoo') : 'Cruzeiro';
    const isBurn = pmp ? burning : edge0 || (edge1 && c.cap);
    // playback
    const auto = RATES.reduce((a, b) => Math.abs(Math.log(b / (tof / 25))) < Math.abs(Math.log(a / (tof / 25))) ? b : a), rate = c.rate || auto;
    this._rate = rate; this._tof = tof;
    const shift = (dir) => () => { const i = RATES.indexOf(rate) + dir; if (i >= 0 && i < RATES.length) this.setState({ rate: RATES[i] }); };
    // Pontryagin: the solved problems of this pair, and whether the form asks for another one
    // What the engine can deliver in this flight against what Lambert's two impulses ask, before any solving.
    const budget = (() => {
      const b = this.budget(c.o, c.d, c.jd, c.tof, c);
      if (!b) return null;
      const base = 'Ir de uma órbita à outra com empuxo contínuo pede cerca de ' + n(b.ask, 1) + ' km/s (estimativa de Edelbaum); com o motor ligado o voo inteiro, a sonda entrega ' + n(b.can, 1) + ' km/s. ';
      return b.can < b.ask ? { m: base + 'O empuxo não deve bastar: aumente a duração ou o empuxo, ou reduza a massa.', c: 'var(--falha)' }
        : b.can < ROOM * b.ask ? { m: base + 'A folga é pequena para empuxo contínuo; pode não haver solução.', c: 'var(--especiaria-2)' } : { m: base.trim(), c: 'var(--areia)' };
    })();
    const canSolve = !!this.api, job = c.job, running = !!job && job.state === 'running', same = pmp && this.matching([V.R], c) === 0;
    const sols = has ? V.res.map((r, i) => { const q = r.problem; return { i: String(i), label: this.dateOf(q.epoch_jd) + ' / ' + n(q.tof_s / 86400, 0) + ' d / ' + n(q.m0_kg, 0) + ' kg / ' + n(q.f_max_n, 2) + ' N / ' + n(q.isp_s, 0) + ' s / propelente ' + n(r.metrics.fuel_kg, 1) + ' kg' + (r.live ? ' (sessão)' : '') }; }) : [{ i: '-1', label: 'Nenhuma solução para este par' }];
    let note = '', noteColor = 'var(--areia-2)';
    // the calculation as it happens: the shot being tried, the homotopy ladder and the throttle of that shot
    const sh = running ? job.shot : null, last = running && job.last || {}, tried = running && job.steps || [], sci = (x) => x.toExponential(1).replace('.', ',').replace('e-', 'e−').replace('e+', 'e');
    const sched = this.api && this.api.schedule || [], reached = tried.filter((q) => q.ok).reduce((a, q) => Math.min(a, q.eps), Infinity);
    const ladder = sched.map((e) => {
      const done = e >= reached - 1e-12, cur = !done && last.eps != null && e === sched.filter((v) => v <= last.eps + 1e-12)[0];
      return { label: e === 0 || e >= 0.001 ? String(e).replace('.', ',') : e.toExponential(0).replace('e-', 'e−'), style: 'flex: 1 1 0; height: 10px; border-radius: 2px; border: 1px solid ' + (done || cur ? 'var(--especiaria)' : 'var(--linha)') + '; background: ' + (done ? 'var(--especiaria)' : cur ? 'var(--sel)' : 'transparent') };
    });
    const stageText = !running ? '' : last.stage === 'warm' ? 'Partindo de uma solução vizinha, direto no problema de combustível (ε = 0)'
      : last.stage === 'primer' ? 'Partida pelo vetor primer da solução de Lambert, no problema de energia (ε = 1)' + (last.thrust_scale > 1 ? ', com ' + n(last.thrust_scale, 0) + ' vezes o empuxo' : '')
      : last.stage === 'thrust' ? 'Baixando o empuxo até o do problema: agora ' + n(c.pF * last.thrust_scale, 2) + ' N (' + n(last.thrust_scale, 2) + ' vezes)'
      : last.stage === 'start' ? 'Partida aleatória ' + last.attempt + ' de ' + (this.api.attempts || 20) + ' no problema de energia (ε = 1)'
      : last.stage === 'homotopy' ? 'Homotopia da energia para o combustível: ε = ' + String(+last.eps.toPrecision(3)).replace('.', ',') : 'Preparando o problema';
    const statText = !running || last.shots == null ? '' : 'tiro ' + n(last.shots, 0) + (last.miss_km != null ? ', erro de chegada ' + (last.miss_km >= 1e6 ? n(last.miss_km / 1e6, 2) + ' M km' : n(last.miss_km, last.miss_km < 10 ? 3 : 0) + ' km') + ' e ' + (last.miss_km_s >= 0.01 ? n(last.miss_km_s, 2) + ' km/s' : sci(last.miss_km_s * 1000) + ' m/s') : ', tiro fora do domínio') + ', resíduo ' + sci(last.residual);
    if (running) note = 'Resolvendo: ' + n(job.elapsed || 0, 0) + ' s. Voos a Marte levam segundos; aos planetas externos, minutos.';
    else if (job && job.state === 'done') { note = 'Resolvido em ' + n(job.elapsed, 1) + ' s' + (job.warm ? ', a partir de uma solução vizinha' : ', partida a frio') + (job.eps > 0 ? '; a homotopia parou em ε = ' + job.eps.toExponential(1) + ', veja a folga de otimalidade.' : '.'); noteColor = OK; }
    else if (job && job.state === 'cancelled') note = 'Cálculo cancelado.';
    else if (job && job.state === 'failed') {
      const low = /below ([0-9.e+-]+) N of thrust/.exec(job.error || '');
      note = low ? 'O empuxo não basta para este voo: o método encontra solução com ' + n(parseFloat(low[1]), 2) + ' N, mas não chegou aos ' + n(c.pF, 2) + ' N da sonda. Aumente a duração ou o empuxo, ou reduza a massa.'
        : job.kind === 'RuntimeError' ? 'O método não convergiu para este problema (' + job.error + '). A causa mais comum é um voo curto demais para o empuxo: aumente a duração ou o empuxo, ou reduza a massa.'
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
    const setView = (name) => () => this.glide({ az: VIEWS[name][0], el: VIEWS[name][1] }, 520);
    const isView = (name) => String(Math.abs(c.el - VIEWS[name][1]) < 0.01 && Math.abs((((c.az - VIEWS[name][0]) % 360) + 540) % 360 - 180) < 0.01);
    seq.forEach((q, i) => { q.n = i + 1; });
    // the workbench: resource tree, output tabs, strips under the view, status and messages
    const TABS = ['vista', 'graf', 'rel', 'luas'];
    const tree = [['Missão'], ['Jornada: ' + B[c.o].nome + ' a ' + B[c.d].nome, 'missao'], ['Veículo'], ['Sonda e motor', 'veiculo'], ['Corpos'], [B[c.o].nome + ', origem', 'origem'], [B[c.d].nome + ', destino', 'destino'], ['Solver'], [modePmp ? 'Pontryagin, empuxo contínuo' : 'Lambert, 2 impulsos', 'solver'], ['Saídas'], ['Vista de órbita', 'vista'], ['Gráficos', 'graf'], ['Relatório de eventos', 'rel'], ['Luas', 'luas']]
      .map((q) => ({ label: q[0], group: !q[1], leaf: !!q[1], on: String(q[1] === c.sel || q[1] === c.tab), go: () => this.setState(TABS.indexOf(q[1]) >= 0 ? { tab: q[1] } : { sel: q[1] }) }));
    const yM = (m) => (8 + 84 * (V.m0 - m) / Math.max(1e-9, V.m0 - V.mT)).toFixed(2);
    const massPath = pmp ? 'M' + rec.map((q) => (100 * q.t / T).toFixed(2) + ' ' + yM(q.m)).join('L') : 'M0 ' + yM(V.m0) + 'V' + yM(M.m1) + 'H100V' + yM(V.mT);
    const failed = !!job && job.state === 'failed';
    const status = running ? 'Resolvendo, ' + n(job.elapsed || 0, 0) + ' s' : !modePmp ? 'Lambert calculado na página' : failed ? 'Sem solução nova' : !pmp ? 'Sem solução para este par' : job && job.state === 'done' ? 'Convergiu em ' + n(job.elapsed, 1) + ' s' : 'Solução gravada';
    const out = {
      tree: tree, selTitle: { missao: 'missão', veiculo: 'sonda e motor', origem: B[c.o].nome, destino: B[c.d].nome, solver: 'solver' }[c.sel],
      pMis: c.sel === 'missao', pVeh: c.sel === 'veiculo', pOri: c.sel === 'origem', pDes: c.sel === 'destino', pSol: c.sel === 'solver',
      isVista: c.tab === 'vista', isGraf: c.tab === 'graf', isRel: c.tab === 'rel', isLuas: c.tab === 'luas',
      isVistaTxt: String(c.tab === 'vista'), isGrafTxt: String(c.tab === 'graf'), isRelTxt: String(c.tab === 'rel'), isLuasTxt: String(c.tab === 'luas'),
      tabVista: () => this.setState({ tab: 'vista' }), tabGraf: () => this.setState({ tab: 'graf' }), tabRel: () => this.setState({ tab: 'rel' }), tabLuas: () => this.setState({ tab: 'luas' }),
      methVal: modePmp ? 'pmp' : 'lam', methName: modePmp ? 'tiro indireto, homotopia' : 'cônicas ligadas',
      setMeth: (e) => { const v = this.renderVals(); if (e.target.value === 'pmp') { v.pickPmp(); if (this.cfg().meth !== 'pmp') e.target.value = 'lam'; } else v.pickLam(); },
      status: status, statusColor: running ? 'var(--especiaria)' : failed ? BAD : modePmp && !pmp ? 'var(--areia-2)' : OK,
      thrTitle: pmp ? 'Empuxo' : 'Impulsos', thrNowText: pmp ? n(uNow * V.F, 2) + ' N' : phase, kPct: (c.k / 10).toFixed(2) + '%', massPath: massPath,
      bands: pmp ? TL.bands : [{ left: '0%', width: '0.6%' }].concat(c.cap ? [{ left: '99.4%', width: '0.6%' }] : []),
      noMoons: focus < 0,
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
      pickPmp: () => { if (!has && !canSolve) return; this.setState(Object.assign({ meth: 'pmp', pi: -1, play: false }, has ? this.asDraft(this.flight(Object.assign({}, c, { meth: 'pmp', pi: -1 })).R) : { tof: this.roomy(c.o, c.d, c.jd, c.tof, c) })); },
      pickSol: (e) => { const i = numOf(e); if (V.res[i]) this.setState(Object.assign({ pi: i, play: false }, this.asDraft(V.res[i]))); },
      setSrc: (e) => this.draft({ src: e.target.value }), src: c.src,
      stageText: stageText, statText: statText, ladder: ladder, hasShot: !!sh,
      thrSpark: sh ? 'M' + sh.t_frac.map((tf, i) => (2 + 316 * tf).toFixed(1) + ' ' + (38 - 32 * sh.throttle[i]).toFixed(1)).join('L') : '',
      aimShow: seen(aim, 20) ? 'inline' : 'none', aimTr: seen(aim, 20) ? 'translate(' + put(aim) + ')' : '', aimText: running && this._aim ? 'alvo: ' + B[this._aim.d].nome + ' em ' + this.dateOf(this._aim.jd) : '',
      solve: () => this.solve(), cancel: () => this.cancel(), sols: sols, solVal: String(pmp ? V.pi : -1), solOff: String(!has),
      solveOff: String(!modePmp || !canSolve || running || same), running: running, solveLabel: running ? 'Resolvendo' : 'Executar', solveNote: note, solveNoteStyle: 'margin: 0; flex: 1 1 100%; color: ' + noteColor,
      modePmp: modePmp, modeLam: !modePmp, isLam: !pmp, isPmp: pmp, capOff: String(modePmp),
      lamStyle: modePmp ? IDLE : ACT, pmpStyle: modePmp ? ACT : has || canSolve ? IDLE : MET, lamPressed: String(!modePmp), pmpPressed: String(modePmp), pmpOff: String(!has && !canSolve),
      lamTag: modePmp ? 'referência' : 'ativo', lamTagStyle: modePmp ? '' : TAGON, pmpTag: modePmp ? 'ativo' : has ? V.res.length + (V.res.length > 1 ? ' soluções' : ' solução') : canSolve ? 'resolver' : 'sem resultado', pmpTagStyle: modePmp ? TAGON : '',
      k: Math.round(c.k), ctx: B[c.o].nome + ' para ' + B[c.d].nome + (pmp ? ', encontro heliocêntrico com empuxo contínuo' : ', órbita de partida a ' + n(c.h1, 0) + ' km' + (c.cap ? ' e de chegada a ' + n(c.h2, 0) + ' km' : ' e sobrevoo no destino')),
      dvTot: n(V.dv * shown, 2), dvNote: pmp ? 'equivalente ao propelente gasto, pela equação do foguete' : 'partida ' + n(M.L.dv1, 2) + ' e chegada ' + n(M.L.dv2, 2) + ' km/s',
      fuelKg: n(V.fuel * shown, 1), fuelColor: ok ? 'var(--areia)' : BAD, fuelDot: ok ? OK : BAD,
      fuelNote: ok ? 'margem de ' + n(margin, 1) + ' kg sobre a massa seca' : 'faltam ' + n(-margin, 1) + ' kg: massa final abaixo da seca',
      tofLabel: n(tof, 0), arrDate: this.dateOf(jd0 + tof),
      k4Label: pmp ? 'Tempo de empuxo' : 'Energia de partida C3', k4Val: pmp ? n(burnDays, 1) : n(M.L.vi1 * M.L.vi1, 2), k4Unit: pmp ? ' dias' : ' km²/s²',
      k4Note: pmp ? arcs + (arcs === 1 ? ' arco' : ' arcos') + ' de empuxo, ' + n(100 * burnDays / tof, 0) + ' % do voo a ' + n(V.F, 2) + ' N' : 'excesso hiperbólico ' + n(M.L.vi1, 2) + ' na partida e ' + n(M.L.vi2, 2) + ' km/s na chegada',
      tb1: pmp ? '' : dur(M.tb1), tb2: pmp ? '' : c.cap ? dur(M.tb2) : 'sem queima', arcsLabel: String(arcs), burnLabel: n(burnDays, 1) + ' dias',
      accel: n(1000 * (modePmp ? c.pF / c.pm0 : c.F / c.m0), modePmp ? 4 : 1), ratio: n((modePmp ? c.pm0 / c.pdry : c.m0 / c.dry), 2),
      vehNote: modePmp ? (canSolve ? 'Veículo do problema de Pontryagin. Depois de mudar um campo, resolva de novo.' : 'Veículo da solução gravada. Para mudá-lo aqui, abra a interface com python -m jano.serve.') : 'Veículo da referência de Lambert. O empuxo só entra na duração estimada das queimas.',
      oN: B[c.o].nome, oGM: n(B[c.o].gm, 3), oR: n(B[c.o].R, 1), oA: n(el0(c.o).a / AU, 4), oE: n(el0(c.o).e, 4), oP: per(c.o), oSoi: dist(this.soi(c.o, jd0)),
      dN: B[c.d].nome, dGM: n(B[c.d].gm, 3), dR: n(B[c.d].R, 1), dA: n(el0(c.d).a / AU, 4), dE: n(el0(c.d).e, 4), dP: per(c.d), dSoi: dist(this.soi(c.d, jd0)),
      hasMoons: focus >= 0, moonRows: moonRows, moonTitle: focus >= 0 ? 'Luas ' + de(focus) : '', moonPlanet: focus >= 0 ? em(focus) : '', moonCamOff: String(c.cam === String(focus)), seeMoons: () => this.setState({ cam: String(focus), z: null, tab: 'vista' }),
      // 3D view
      cam: c.cam, setCam: (e) => this.glide({ cam: e.target.value, z: null }),
      zoomIn: () => this.zoom(1 / 1.6, true), zoomOut: () => this.zoom(1.6, true), zoomFit: () => this.glide({ z: null }), fitOff: String(!c.z),
      wheel: (e) => { e.preventDefault(); this.zoom(Math.exp(clamp(e.deltaY, -240, 240) * 0.0018)); },
      // Drag to turn the camera around the center of the view. A press on a label is left alone, so that its click still arrives.
      orbit: (e) => {
        if (e.type === 'pointerdown') {
          if (e.button !== 0 || (e.target.closest && e.target.closest('button'))) return;
          this._drag = { x: e.clientX, y: e.clientY, az: c.az, el: c.el };
          if (e.currentTarget.setPointerCapture) e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
        if (!this._drag) return;
        if (!(e.buttons & 1)) { this._drag = null; return; }
        this.setState({ az: this._drag.az - (e.clientX - this._drag.x) * 0.35, el: clamp(this._drag.el + (e.clientY - this._drag.y) * 0.35, -89.5, 89.5) });
      },
      keys: (e) => {
        const turn = { ArrowLeft: [5, 0], ArrowRight: [-5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key];
        if (turn) { e.preventDefault(); this.setState({ az: c.az + turn[0], el: clamp(c.el + turn[1], -89.5, 89.5) }); }
        else if (e.key === '+' || e.key === '=') this.zoom(1 / 1.3);
        else if (e.key === '-') this.zoom(1.3);
      },
      viewP: setView('persp'), viewT: setView('topo'), viewS: setView('lado'), onP: isView('persp'), onT: isView('topo'), onS: isView('lado'),
      fov: 'campo de ' + dist(2 * half) + ' de altura', angles: 'azimute ' + n(((c.az % 360) + 360) % 360, 0) + '°, elevação ' + n(c.el, 0).replace('-', '−') + '°',
      gridNote: c.grid ? 'malha na eclíptica, anéis a cada ' + gridText : '', sunNote: c.cam === 'sun' ? '' : 'Sol a ' + dist(Math.hypot(ctr[0], ctr[1], ctr[2])),
      mapTitle: c.cam === 'sun' ? 'Vista 3D, centrada no Sol' : 'Vista 3D, centrada ' + camName,
      mapAria: 'Vista em três dimensões das órbitas dos planetas e das luas, das posições na data do cursor e do arco de transferência; centrada ' + camName + '. Setas giram a câmera, mais e menos aproximam.',
      noGl: !!this.scene && !this.scene.gl,
      moonsOn: String(c.moons), labelsOn: String(c.labels), soiOn: String(c.soi), vecOn: String(c.vec), gridOn: String(c.grid),
      setMoons: (e) => this.setState({ moons: e.target.checked }), setLabels: (e) => this.setState({ labels: e.target.checked }), setSoi: (e) => this.setState({ soi: e.target.checked }),
      setVec: (e) => this.setState({ vec: e.target.checked }), setGrid: (e) => this.setState({ grid: e.target.checked }),
      tags: tags, picks: picks, triad: triad, seq: seq,
      oP2: qo ? 'translate(' + put(qo) + ')' : '', dP2: qd ? 'translate(' + put(qd) + ')' : '', oHalo: qo ? halo(c.o, qo) : '0', dHalo: qd ? halo(c.d, qd) : '0',
      oShow: seen(qo, 12) ? 'inline' : 'none', dShow: seen(qd, 12) ? 'inline' : 'none',
      craft: here ? 'translate(' + put(here) + ')' : '', craftShow: seen(here, 16) ? 'inline' : 'none',
      legImp: pmp ? 'empuxo ligado' : 'impulso', legSw: pmp ? 'width: 18px; height: 4px; background: var(--especiaria)' : 'width: 9px; height: 9px; background: var(--especiaria); transform: rotate(45deg)',
      e1: e1, e2: e2, impShow: pmp ? 'none' : 'inline',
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
    out.log = [{ t: 'problema', m: out.ctx, c: 'var(--areia)' }, { t: 'método', m: out.sbMethod + '. ' + out.sbInteg, c: 'var(--areia)' },
      { t: 'resultado', m: 'Δv ' + out.dvTot + ' km/s, propelente ' + out.fuelKg + ' kg, chegada em ' + out.arrDate + '; ' + out.fuelNote, c: out.fuelColor },
      modePmp && { t: 'solver', m: note, c: noteColor === 'var(--areia-2)' ? 'var(--areia)' : noteColor }, modePmp && !same && !running && budget && { t: 'motor', m: budget.m, c: budget.c }, running && stageText && { t: 'etapa', m: stageText, c: 'var(--especiaria-2)' }, running && statText && { t: 'tiro', m: statText, c: 'var(--especiaria-2)' }].filter(Boolean);
    return out;
  }
}

  if (typeof module !== 'undefined' && module.exports) module.exports = { Transferencia: Transferencia };
  else {
    const view = root.JanoView.mount(document.querySelector('[data-app]'), new Transferencia()), canvas = document.getElementById('gl');
    // The scene needs the canvas, which exists only after the first render; the view is drawn again whenever its size changes.
    try { view.scene = new Scene.Scene3D(canvas); } catch (err) { view.scene = { gl: null, size: () => [880, 560], draw: () => {} }; }
    root.addEventListener('jano:tema', () => view.setState({}));
    if (root.ResizeObserver) new root.ResizeObserver(() => view.setState({})).observe(canvas); else root.addEventListener('resize', () => view.setState({}));
    view.setState({});
    // Opening: the view comes down from further out and to the side, once.
    if (view._pose && view.scene.gl) { const p = view._pose; view._pose = { az: p.az - 40, el: Math.min(80, p.el + 24), half: p.half * 2.4, ctr: p.ctr }; view.glide({}, 1200); }
    view.probe();
  }
})(typeof window !== 'undefined' ? window : globalThis);
