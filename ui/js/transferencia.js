/* Transferência: choose origin, destination and departure; inspect a transfer over time.
   Two sources: the Lambert reference computed here, and Pontryagin results written by `python -m jano.export`. */
(function (root) {
  'use strict';
  var JanoCore = root.JanoCore || require('./jano-core.js').JanoCore;

class Transferencia extends JanoCore {
  cfg() {
    const st = this.state || {};
    if (!this._def) this._def = this.bestWindow(2, 3, this.jdOf('2026-12-15'), true);
    const pick = (k, v) => st[k] == null ? v : st[k];
    return { o: pick('o', 2), d: pick('d', 3), jd: pick('jd', this._def.jd), tof: pick('tof', this._def.tof), cap: pick('cap', true),
      isp: pick('isp', 450), dry: pick('dry', 200), F: pick('F', 400), k: pick('k', 300), meth: pick('meth', 'lam'), pi: pick('pi', 0) };
  }
  retarget(o, d, cap) {
    const w = this.bestWindow(o, d, this.jdOf('2026-12-15'), cap);
    this.setState({ o: o, d: d, cap: cap, jd: w.jd, tof: w.tof, meth: 'lam' });
  }
  // One shape for both sources: samples with state, mass and throttle, plus the summary numbers.
  flight(c) {
    const res = this.results(c.o, c.d);
    if (c.meth === 'pmp' && res.length) {
      const F = this.flown(res[Math.min(c.pi, res.length - 1)]);
      return { pmp: true, res: res, pi: Math.min(c.pi, res.length - 1), jd: F.jd, tof: F.tof, rec: F.rec, r1: F.r1, r2: F.r2, rmin: F.rmin, rmax: F.rmax,
        m0: F.P.m0_kg, dry: F.P.m_dry_kg, isp: F.P.isp_s, F: F.P.f_max_n, fuel: F.fuel, mT: F.mT, dv: F.dv, K: F.K };
    }
    let tof = c.tof, M = this.mission(c.o, c.d, c.jd, tof, c);
    for (let i = 0; i < 12 && !M; i++) { tof += 1; M = this.mission(c.o, c.d, c.jd, tof, c); }
    return { pmp: false, res: res, jd: c.jd, tof: tof, rec: M.rec, r1: M.L.r1, r2: M.L.r2, rmin: M.rmin, rmax: M.rmax,
      m0: 1000, dry: c.dry, isp: c.isp, F: c.F, fuel: M.fuel, mT: M.mT, dv: M.L.dv, M: M };
  }
  renderVals() {
    const c = this.cfg(), B = this.bodies(), AU = 149597870.7, MUS = 132712440041.279419;
    const V = this.flight(c), pmp = V.pmp, M = V.M, tof = V.tof, jd0 = V.jd;
    const rec = V.rec, T = tof * 86400, t = T * c.k / 1000, jdc = jd0 + t / 86400;
    const n = (x, d) => x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
    const dur = (s) => s < 3600 ? n(s / 60, 0) + ' min' : s < 172800 ? Math.floor(s / 3600) + ' h ' + Math.round(s % 3600 / 60) + ' min' : n(s / 86400, 1) + ' dias';
    // state at cursor
    let lo = 0, hi = rec.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (rec[mid].t <= t) lo = mid; else hi = mid; }
    const A = rec[lo], Bq = rec[hi], f = Bq.t > A.t ? (t - A.t) / (Bq.t - A.t) : 0, mix = (a, b) => a + f * (b - a);
    const s = A.s.map((x, j) => mix(x, Bq.s[j]));
    const on = (q) => q.u > 0.02, uNow = pmp ? mix(A.u, Bq.u) : 0, burning = uNow > 0.02;
    // map
    const el = (i) => this.elem(i, jd0), Q = (i) => { const e = el(i); return e.a * (1 + e.e); };
    const fit = 1.12 * Math.max(Q(c.o), Q(c.d), V.rmax), sc = 262 / fit;
    const PX = (p) => (300 + p[0] * sc).toFixed(1) + ' ' + (300 - p[1] * sc).toFixed(1);
    const ring = (i) => { const e = el(i); let q = ''; for (let j = 0; j <= 96; j++) q += (j ? 'L' : 'M') + PX(this.orb(e, j * Math.PI / 48)); return q; };
    let others = '', dots = '';
    const labs = [];
    for (let i = 0; i < 8; i++) {
      const shown = Q(i) * sc <= 284, p = this.pos(i, jdc), x = 300 + p[0] * sc, y = 300 - p[1] * sc, main = i === c.o || i === c.d;
      if (shown && !main) { others += ring(i); dots += 'M' + (x - 3).toFixed(1) + ' ' + y.toFixed(1) + 'a3 3 0 1 0 6 0a3 3 0 1 0 -6 0'; }
      labs.push({ x: (x + 11).toFixed(1), y: (y - 9).toFixed(1), t: shown && (main || el(i).a * sc > 46) ? B[i].nome : '' });
    }
    const po = this.pos(c.o, jdc), pd = this.pos(c.d, jdc), here = PX(s), sx = 300 + s[0] * sc, sy = 300 - s[1] * sc, vv = Math.hypot(s[3], s[4]);
    const past = 'M' + rec.slice(0, lo + 1).map((q) => PX(q.s)).concat([here]).join('L');
    const future = 'M' + [here].concat(rec.slice(hi).map((q) => PX(q.s))).join('L');
    let burnMap = '';
    if (pmp) for (let i = 0; i + 1 < rec.length; i++) if (on(rec[i]) && on(rec[i + 1]) && rec[i + 1].t > rec[i].t) burnMap += 'M' + PX(rec[i].s) + 'L' + PX(rec[i + 1].s);
    const ud = pmp ? A.ud : [0, 0, 0], un = Math.hypot(ud[0], ud[1]) || 1;
    const ev = (p, txt) => { const x = 300 + p[0] * sc, y = 300 - p[1] * sc, r = Math.hypot(x - 300, y - 300) || 1, k = (r + 20) / r; return { x: (300 + (x - 300) * k).toFixed(1), y: (300 + (y - 300) * k + 4).toFixed(1), a: x >= 300 ? 'start' : 'end', t: txt, p: 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')' }; };
    const e1 = ev(V.r1, 'partida ' + this.dateOf(jd0)), e2 = ev(V.r2, 'chegada ' + this.dateOf(jd0 + tof));
    const bar = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10].filter((u) => u * AU * sc <= 96).pop() || 0.05, barW = bar * AU * sc;
    let spokes = '', bezel = '';
    for (let i = 0; i < 72; i++) {
      const cs = Math.cos(i * Math.PI / 36), sn = Math.sin(i * Math.PI / 36), r2 = i % 6 === 0 ? 296 : 290.5;
      bezel += 'M' + (300 + 285.7 * cs).toFixed(1) + ' ' + (300 + 285.7 * sn).toFixed(1) + 'L' + (300 + r2 * cs).toFixed(1) + ' ' + (300 + r2 * sn).toFixed(1);
      if (i % 6 === 0) spokes += 'M' + (300 + 24 * cs).toFixed(1) + ' ' + (300 + 24 * sn).toFixed(1) + 'L' + (300 + 285.7 * cs).toFixed(1) + ' ' + (300 + 285.7 * sn).toFixed(1);
    }
    // timeline
    const X = (tt) => 70 + tt / T * 1110, cx = 70 + c.k / 1000 * 1110;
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
    let thrBand = '', rhoPath = '', arcs = 0;
    if (pmp) {
      // The coast values of rho are small next to the thrust ones, so the curve is compressed with tanh: sign and zero crossings are exact.
      const rhoRef = Math.max.apply(null, rec.map((q) => q.rho)) > 0 ? Math.max.apply(null, rec.map((q) => q.rho)) : Math.max.apply(null, rec.map((q) => Math.abs(q.rho))) || 1;
      rhoPath = 'M' + rec.map((q) => X(q.t).toFixed(1) + ' ' + (123 - 19 * Math.tanh(q.rho / rhoRef)).toFixed(1)).join('L');
      for (let i = 0, a = -1; i <= rec.length; i++) {
        const lit = i < rec.length && on(rec[i]);
        if (lit && a < 0) a = i;
        if (!lit && a >= 0) { thrBand += 'M' + X(rec[a].t).toFixed(1) + ' 102H' + X(rec[i - 1].t).toFixed(1) + 'V144H' + X(rec[a].t).toFixed(1) + 'Z'; arcs++; a = -1; }
      }
    }
    // readouts
    const edge0 = c.k === 0, edge1 = c.k === 1000;
    const mass = pmp ? mix(A.m, Bq.m) : edge0 ? V.m0 : edge1 ? V.mT : M.m1;
    const spent = V.m0 - mass, togo = V.fuel - spent, margin = V.mT - V.dry, ok = margin >= 0;
    const arrY = +this.isoOf(jd0 + tof).slice(0, 4);
    const OK = '#86C29A', BAD = '#F0806A', per = (i) => { const d = 2 * Math.PI * Math.sqrt(Math.pow(el(i).a, 3) / MUS) / 86400; return d < 800 ? n(d, 1) + ' dias' : n(d / 365.25, 2) + ' anos'; };
    let lon = Math.atan2(s[1], s[0]) * 180 / Math.PI; if (lon < 0) lon += 360;
    const tH = this.hohmannDays(c.o, c.d, c.jd);
    const num = (e) => +e.target.value;
    const has = V.res.length > 0, burnDays = pmp ? V.K.burn_time_s / 86400 : 0;
    const MET = 'flex: 1 1 210px', ACT = MET + '; border-color: #E8872B; background: rgba(232,135,43,.16); color: #E8DCC8; font-weight: 600', IDLE = MET + '; border-color: rgba(232,220,200,.22); color: #E8DCC8; cursor: pointer';
    const TAGON = 'color: #F2A455; border-color: rgba(232,135,43,.6)';
    const nearest = () => { let b = 0; V.res.forEach((r, i) => { if (Math.abs(r.problem.tof_s / 86400 - tof) < Math.abs(V.res[b].problem.tof_s / 86400 - tof)) b = i; }); return b; };
    const phase = pmp ? (burning ? 'Empuxo' : 'Cruzeiro') : edge0 ? 'Impulso 1' : edge1 ? (c.cap ? 'Impulso 2' : 'Sobrevoo') : 'Cruzeiro';
    const isBurn = pmp ? burning : edge0 || (edge1 && c.cap);
    return {
      o: String(c.o), d: String(c.d), capVal: c.cap ? '1' : '0', dateIso: this.isoOf(jd0),
      tof: pmp ? V.pi : tof, tofMin: pmp ? 0 : Math.max(10, Math.round(tH * 0.4)), tofMax: pmp ? V.res.length - 1 : Math.round(tH * 1.6), tofStep: pmp ? 1 : Math.max(1, Math.round(tH / 400)),
      setO: (e) => { const o = num(e); this.retarget(o, o === c.d ? c.o : c.d, c.cap); },
      setD: (e) => { const d = num(e); this.retarget(d === c.o ? c.d : c.o, d, c.cap); },
      setCap: (e) => this.retarget(c.o, c.d, e.target.value === '1'),
      setDate: (e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) this.setState({ jd: this.jdOf(e.target.value), meth: 'lam' }); },
      setTof: (e) => this.setState(pmp ? { pi: num(e) } : { tof: num(e) }), best: () => this.retarget(c.o, c.d, c.cap),
      setIsp: (e) => this.setState({ isp: num(e) }), setDry: (e) => this.setState({ dry: num(e) }), setF: (e) => this.setState({ F: num(e) }),
      setK: (e) => this.setState({ k: num(e) }),
      scrub: (e) => {
        if (e.type === 'pointermove' && !(e.buttons & 1)) return;
        const b = e.currentTarget.getBoundingClientRect(), fx = (e.clientX - b.left) / b.width * 1200;
        this.setState({ k: Math.round(Math.max(0, Math.min(1, (fx - 70) / 1110)) * 1000) });
      },
      go0: () => this.setState({ k: 0 }), go5: () => this.setState({ k: 500 }), goT: () => this.setState({ k: 1000 }),
      pickLam: () => this.setState({ meth: 'lam' }), pickPmp: () => { if (has) this.setState({ meth: 'pmp', pi: nearest() }); },
      isLam: !pmp, isPmp: pmp, capOff: String(pmp), lamStyle: pmp ? IDLE : ACT, pmpStyle: pmp ? ACT : has ? IDLE : MET, lamPressed: String(!pmp), pmpPressed: String(pmp), pmpOff: String(!has),
      lamTag: pmp ? 'referência' : 'ativo', lamTagStyle: pmp ? '' : TAGON, pmpTag: pmp ? 'ativo' : has ? V.res.length + (V.res.length > 1 ? ' soluções' : ' solução') : 'sem resultado', pmpTagStyle: pmp ? TAGON : '',
      k: c.k, ctx: B[c.o].nome + ' para ' + B[c.d].nome + (pmp ? ', encontro heliocêntrico com empuxo contínuo' : c.cap ? ', órbitas de estacionamento a 300 km' : ', partida de órbita a 300 km e sobrevoo no destino'),
      dvTot: n(V.dv, 2), dvNote: pmp ? 'equivalente ao propelente gasto, pela equação do foguete' : 'partida ' + n(M.L.dv1, 2) + ' e chegada ' + n(M.L.dv2, 2) + ' km/s',
      fuelKg: n(V.fuel, 1), fuelColor: ok ? '#E8DCC8' : BAD, fuelDot: ok ? OK : BAD,
      fuelNote: ok ? 'margem de ' + n(margin, 1) + ' kg sobre a massa seca' : 'faltam ' + n(-margin, 1) + ' kg: massa final abaixo da seca',
      tofLabel: n(tof, 0), arrDate: this.dateOf(jd0 + tof),
      k4Label: pmp ? 'Tempo de empuxo' : 'Energia de partida C3', k4Val: pmp ? n(burnDays, 1) : n(M.L.vi1 * M.L.vi1, 2), k4Unit: pmp ? ' dias' : ' km²/s²',
      k4Note: pmp ? arcs + (arcs === 1 ? ' arco' : ' arcos') + ' de empuxo, ' + n(100 * burnDays / tof, 0) + ' % do voo a ' + n(V.F, 1) + ' N' : 'excesso hiperbólico ' + n(M.L.vi1, 2) + ' na partida e ' + n(M.L.vi2, 2) + ' km/s na chegada',
      ispLabel: n(V.isp, 0), dryLabel: n(V.dry, 0), FLabel: n(V.F, pmp ? 1 : 0), isp: c.isp, dry: c.dry, F: c.F, m0Label: n(V.m0, 0),
      tb1: pmp ? '' : dur(M.tb1), tb2: pmp ? '' : c.cap ? dur(M.tb2) : 'sem queima', arcsLabel: String(arcs), burnLabel: n(burnDays, 1) + ' dias',
      oN: B[c.o].nome, oGM: n(B[c.o].gm, 3), oR: n(B[c.o].R, 1), oA: n(el(c.o).a / AU, 4), oE: n(el(c.o).e, 4), oP: per(c.o),
      dN: B[c.d].nome, dGM: n(B[c.d].gm, 3), dR: n(B[c.d].R, 1), dA: n(el(c.d).a / AU, 4), dE: n(el(c.d).e, 4), dP: per(c.d),
      spokes: spokes, bezel: bezel, others: others, dots: dots, oOrbit: ring(c.o), dOrbit: ring(c.d),
      oP2: 'translate(' + PX(po) + ')', dP2: 'translate(' + PX(pd) + ')', craft: 'translate(' + here + ')',
      L0: labs[0], L1: labs[1], L2: labs[2], L3: labs[3], L4: labs[4], L5: labs[5], L6: labs[6], L7: labs[7],
      past: past, future: future, burnMap: burnMap, vx: (sx + s[3] / vv * 30).toFixed(1), vy: (sy - s[4] / vv * 30).toFixed(1), sx: sx.toFixed(1), sy: sy.toFixed(1),
      tx: (sx + ud[0] / un * 34).toFixed(1), ty: (sy - ud[1] / un * 34).toFixed(1), thrOp: burning ? '1' : '0', impShow: pmp ? 'none' : 'inline',
      legImp: pmp ? 'empuxo ligado' : 'impulso', legSw: pmp ? 'width: 18px; height: 4px; background: #E8872B' : 'width: 9px; height: 9px; background: #E8872B; transform: rotate(45deg)',
      e1: e1, e2: e2, barPath: 'M16 588v-6M16 585h' + barW.toFixed(1) + 'M' + (16 + barW).toFixed(1) + ' 588v-6', barLabel: n(bar, bar < 1 ? 2 : 0) + ' UA',
      dateLabel: this.dateOf(jdc), tplus: 'T+ ' + n(t / 86400, 0) + ' d', phase: phase, isBurn: isBurn, isCoast: !isBurn,
      rAU: n(Math.hypot(s[0], s[1], s[2]) / AU, 4), vKms: n(Math.hypot(s[3], s[4], s[5]), 2), odM: n(mix(A.od, Bq.od) / 1e6, 2), ddM: n(mix(A.dd, Bq.dd) / 1e6, 2),
      mKg: n(mass, 1), lon: n(lon, 1), thrN: pmp ? n(uNow * V.F, 2) : '', rhoNow: pmp ? n(mix(A.rho, Bq.rho), 4).replace('-', '−') : '',
      spentFlex: Math.max(spent, 0.001).toFixed(3), togoFlex: Math.max(togo, 0.001).toFixed(3), spentKg: n(spent, 1), togoKg: n(Math.max(togo, 0), 1),
      c1: ok ? OK : BAD, v1: ok ? 'margem ' + n(margin, 1) + ' kg' : 'faltam ' + n(-margin, 1) + ' kg',
      closeLabel: pmp ? 'Erro terminal em dynamics.py' : 'Erro de fechamento', closeVal: pmp ? n(V.K.terminal_error_m, 1) : n(M.close, 0), closeUnit: pmp ? ' m' : ' km', rminAU: n(V.rmin / AU, 3),
      hDrift: pmp ? V.K.hamiltonian_drift.toExponential(1).replace('-', '−') : '', gap: pmp ? (V.K.homotopy_eps > 0 ? 'até ' + n(V.K.optimality_gap_kg, 3) + ' kg' : 'bang-bang exato') : '',
      c4: arrY <= 2050 ? OK : BAD, v4: arrY <= 2050 ? 'dentro de 1800 a 2050' : 'chegada em ' + arrY + ', extrapolado',
      cx: cx.toFixed(1), pastW: (cx - 70).toFixed(1), futW: (1180 - cx).toFixed(1),
      rPath: curve('r', 26, 66, rLo, rSpan), roPath: curve('ro', 26, 66, rLo, rSpan), rdPath: curve('rd', 26, 66, rLo, rSpan), ddPath: curve('dd', 152, 60, 0, dHi),
      rTop: n(rHi / AU, 2) + ' UA', rBot: n(rLo / AU, 2) + ' UA', dTop: n(dHi / 1e6, 0) + ' M km', ticks: ticks, tmarks: tmarks, thrBand: thrBand, rhoPath: rhoPath,
      ev1: pmp ? 'função de comutação (escala comprimida): abaixo de zero, empuxo ligado' : 'impulso 1: ' + n(M.L.dv1, 2) + ' km/s, cerca de ' + dur(M.tb1) + ' a ' + n(c.F, 0) + ' N',
      ev2: pmp ? arcs + (arcs === 1 ? ' arco' : ' arcos') + ' de empuxo, ' + n(burnDays, 1) + ' dias a ' + n(V.F, 1) + ' N' : c.cap ? 'impulso 2: ' + n(M.L.dv2, 2) + ' km/s, cerca de ' + dur(M.tb2) : 'sobrevoo a ' + n(M.L.vi2, 2) + ' km/s, sem impulso',
      cruise: pmp ? '' : 'cruzeiro sem empuxo, ' + n(tof, 0) + ' dias',
      sbMethod: pmp ? 'Pontryagin: tiro indireto com homotopia, calculado em Python' : 'Lambert de 2 impulsos, cônicas ligadas',
      sbInteg: pmp ? 'Gravidade só do Sol; conferido no propagador de dynamics.py' : 'RK4 de passo variável'
    };
  }
}

  if (typeof module !== 'undefined' && module.exports) module.exports = { Transferencia: Transferencia };
  else root.JanoView.mount(document.querySelector('[data-app]'), new Transferencia());
})(typeof window !== 'undefined' ? window : globalThis);
