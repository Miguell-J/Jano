/* Comparação: every method on the same problem. Only the reference rows are computed for now. */
(function (root) {
  'use strict';
  var JanoCore = root.JanoCore || require('./jano-core.js').JanoCore;

class Comparacao extends JanoCore {
  renderVals() {
    if (!this._r) {
      const t0 = performance.now(), MUS = 132712440041.279419, veh = { cap: true, isp: 450, dry: 200, F: 400 };
      const w = this.bestWindow(2, 3, this.jdOf('2026-12-15'), true), M = this.mission(2, 3, w.jd, w.tof, veh), ms = performance.now() - t0;
      const a1 = this.elem(2, w.jd).a, a2 = this.elem(3, w.jd).a;
      const vi1 = Math.abs(Math.sqrt(MUS / a1) * (Math.sqrt(2 * a2 / (a1 + a2)) - 1)), vi2 = Math.abs(Math.sqrt(MUS / a2) * (1 - Math.sqrt(2 * a1 / (a1 + a2))));
      const dvH = this.dvPark(2, vi1) + this.dvPark(3, vi2);
      this._r = { w: w, M: M, ms: ms, dvH: dvH, fuelH: 1000 * (1 - Math.exp(-dvH / M.ce)), tofH: this.hohmannDays(2, 3, w.jd) };
    }
    const R = this._r, n = (x, d) => x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
    return {
      dep: this.dateOf(R.w.jd), hDv: n(R.dvH, 2), hFuel: n(R.fuelH, 1), hTof: n(R.tofH, 0),
      lDv: n(R.M.L.dv, 2), lFuel: n(R.M.fuel, 1), lTof: n(R.w.tof, 0), lClose: n(R.M.close, 0), lViol: R.M.ok ? '0' : '1', ms: n(R.ms, 0)
    };
  }
}

  if (typeof module !== 'undefined' && module.exports) module.exports = { Comparacao: Comparacao };
  else root.JanoView.mount(document.querySelector('[data-app]'), new Comparacao());
})(typeof window !== 'undefined' ? window : globalThis);
