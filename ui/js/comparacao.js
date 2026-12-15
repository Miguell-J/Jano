/* Comparação: every method on the same problem, a heliocentric rendezvous. Hohmann and Lambert are
   computed here; Pontryagin comes from `python -m jano.export`. */
(function (root) {
  'use strict';
  var JanoCore = root.JanoCore || require('./jano-core.js').JanoCore;

class Comparacao extends JanoCore {
  renderVals() {
    if (!this._r) {
      const MUS = 132712440041.279419, O = 2, D = 3, res = this.results(O, D);
      const w = this.bestWindow(O, D, this.jdOf('2026-12-15'), true);
      // The row shown for Pontryagin is the result closest to the Lambert window.
      let R = null; res.forEach((r) => { if (!R || Math.abs(r.problem.tof_s / 86400 - w.tof) < Math.abs(R.problem.tof_s / 86400 - w.tof)) R = r; });
      const P = R ? R.problem : { epoch_jd: w.jd, tof_s: w.tof * 86400, m0_kg: 1000, m_dry_kg: 200, isp_s: 3000, f_max_n: 0.5 };
      const jd = P.epoch_jd, tof = P.tof_s / 86400, ce = P.isp_s * 9.80665 / 1000, fuel = (dv) => P.m0_kg * (1 - Math.exp(-dv / ce));
      // Impulsive rendezvous: the two impulses are the hyperbolic excess speeds themselves.
      const t0 = performance.now(), L = this.leg(O, D, jd, tof, false), M = this.mission(O, D, jd, tof, { cap: false, isp: P.isp_s, dry: P.m_dry_kg, F: P.f_max_n }), ms = performance.now() - t0;
      const a1 = this.elem(O, jd).a, a2 = this.elem(D, jd).a;
      const dvH = Math.abs(Math.sqrt(MUS / a1) * (Math.sqrt(2 * a2 / (a1 + a2)) - 1)) + Math.abs(Math.sqrt(MUS / a2) * (1 - Math.sqrt(2 * a1 / (a1 + a2))));
      const sweep = res.map((r) => { const d = r.problem.tof_s / 86400, l = this.leg(O, D, jd, d, false); return { r: r, d: d, dvL: l ? l.vi1 + l.vi2 : null }; });
      this._r = { R: R, P: P, jd: jd, tof: tof, dvL: L.vi1 + L.vi2, close: M.close, ms: ms, dvH: dvH, tofH: this.hohmannDays(O, D, jd), fuel: fuel, sweep: sweep, src: root.JANO_RESULTS };
    }
    const Q = this._r, R = Q.R, P = Q.P, K = R ? R.metrics : null, n = (x, d) => x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
    const secs = (s) => s < 1 ? n(s * 1000, 0) + ' ms' : n(s, 1) + ' s';
    return {
      problem: 'Terra para Marte, partida em ' + this.dateOf(Q.jd) + ', encontro heliocêntrico: sai com a velocidade da Terra e chega com a de Marte. Veículo de ' + n(P.m0_kg, 0) + ' kg, ' + n(P.m_dry_kg, 0) + ' kg de massa seca, ' + n(P.isp_s, 0) + ' s e ' + n(P.f_max_n, 1) + ' N',
      hDv: n(Q.dvH, 2), hFuel: n(Q.fuel(Q.dvH), 1), hTof: n(Q.tofH, 0),
      lDv: n(Q.dvL, 2), lFuel: n(Q.fuel(Q.dvL), 1), lTof: n(Q.tof, 0), lClose: n(Q.close, 0), ms: n(Q.ms, 0),
      pBg: R ? 'background: var(--sel)' : '', pName: R ? 'font-weight: 600' : 'font-weight: 400; color: var(--areia-2)',
      pSit: R ? 'calculado em Python' : 'sem resultado', pSitStyle: R ? 'color: var(--especiaria-2)' : 'color: var(--areia-2)',
      pDv: R ? n(K.delta_v_m_s / 1000, 2) + ' km/s' : '', pFuel: R ? n(K.fuel_kg, 1) + ' kg' : '', pTof: R ? n(Q.tof, 0) + ' d' : '',
      pErr: R ? n(K.terminal_error_m, 1) + ' m' : '', pViol: R ? String(K.constraint_violations) : '',
      pTime: R ? secs(K.runtime_s) + (K.warm_start ? ', a quente' : '') : '', pRob: R ? 'sem ensaio' : '',
      hasSweep: Q.sweep.length > 0, noSweep: Q.sweep.length === 0,
      sweepNote: Q.src ? 'gerado em ' + Q.src.generated.slice(0, 10).split('-').reverse().join('/') + ', efemérides: ' + (/Horizons/.test(Q.src.ephemeris) ? 'JPL Horizons' : 'elementos do JPL') : '',
      rows: Q.sweep.map((s) => {
        const k = s.r.metrics, fL = s.dvL == null ? null : Q.fuel(s.dvL);
        return { d: n(s.d, 0) + ' d', arr: this.dateOf(Q.jd + s.d), dvL: s.dvL == null ? '' : n(s.dvL, 2) + ' km/s', fL: fL == null ? '' : n(fL, 1) + ' kg',
          dvP: n(k.delta_v_m_s / 1000, 2) + ' km/s', fP: n(k.fuel_kg, 1) + ' kg', extra: fL == null ? '' : (k.fuel_kg >= fL ? '+' : '−') + n(Math.abs(k.fuel_kg - fL), 1) + ' kg',
          burn: n(k.burn_time_s / 86400, 1) + ' d em ' + k.thrust_arcs, err: n(k.terminal_error_m, 1) + ' m', gap: k.homotopy_eps > 0 ? 'até ' + n(k.optimality_gap_kg, 3) + ' kg' : 'exata',
          bg: s.r === R ? 'background: var(--sel)' : '' };
      })
    };
  }
}

  if (typeof module !== 'undefined' && module.exports) module.exports = { Comparacao: Comparacao };
  else root.JanoView.mount(document.querySelector('[data-app]'), new Comparacao());
})(typeof window !== 'undefined' ? window : globalThis);
