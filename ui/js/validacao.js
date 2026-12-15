/* Validação: two-body propagation checks that mirror tests/test_dynamics.py. */
(function (root) {
  'use strict';
  var View = (root.JanoView || require('./view.js')).View;

class Validacao extends View {
  run(h) {
    if (!this._c) this._c = {};
    if (this._c[h]) return this._c[h];
    const MU = 3.986004355e14, r0 = 7e6, v0 = Math.sqrt(MU / r0), P = 2 * Math.PI * r0 / v0;
    const d = (s) => { const r = Math.hypot(s[0], s[1]), r3 = r * r * r; return [s[2], s[3], -MU * s[0] / r3, -MU * s[1] / r3]; };
    const add = (s, k, f) => s.map((x, i) => x + f * k[i]);
    const E0 = v0 * v0 / 2 - MU / r0, H0 = r0 * v0;
    let s = [r0, 0, 0, v0], t = 0, eMax = 0, hMax = 0, rMax = 0;
    const pts = [{ t: 0, e: 0, r: 0 }];
    while (t < P - 1e-9) {
      const hh = Math.min(h, P - t);
      const k1 = d(s), k2 = d(add(s, k1, hh / 2)), k3 = d(add(s, k2, hh / 2)), k4 = d(add(s, k3, hh));
      s = s.map((x, i) => x + hh / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])); t += hh;
      const r = Math.hypot(s[0], s[1]);
      const e = ((s[2] * s[2] + s[3] * s[3]) / 2 - MU / r) / E0 - 1, hm = (s[0] * s[3] - s[1] * s[2]) / H0 - 1;
      eMax = Math.max(eMax, Math.abs(e)); hMax = Math.max(hMax, Math.abs(hm)); rMax = Math.max(rMax, Math.abs(r - r0));
      pts.push({ t: t, e: e, r: r - r0 });
    }
    const X = (tt) => (96 + tt / P * 644).toFixed(1);
    const out = {
      closure: Math.hypot(s[0] - r0, s[1]), eMax: eMax, hMax: hMax, rMax: rMax,
      ePath: 'M' + pts.map((q) => X(q.t) + ' ' + (110 - 66 * q.e / eMax).toFixed(1)).join('L'),
      rPath: 'M' + pts.map((q) => X(q.t) + ' ' + (320 - 66 * q.r / rMax).toFixed(1)).join('L')
    };
    this._c[h] = out;
    return out;
  }
  renderVals() {
    const st = this.state || {}, h = st.h == null ? 10 : st.h, R = this.run(h);
    const sci = (x) => x.toExponential(2).replace('.', ',').replace('e-', 'e−').replace('e+', 'e');
    const n = (x, d) => x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
    const ok = R.closure <= 0.1;
    return {
      steps: [60, 30, 10, 5].map((v) => ({
        label: v + ' s', on: v === h ? 'true' : 'false', pick: () => this.setState({ h: v }),
        bg: v === h ? 'var(--especiaria)' : 'transparent', fg: v === h ? 'var(--sobre)' : 'var(--areia)', w: v === h ? 600 : 400
      })),
      summary: ok ? '2 de 2 com limite passam' : '1 de 2 com limite falha',
      closure: R.closure >= 1 ? n(R.closure, 1) : n(R.closure, 4), closeOk: ok, closeBad: !ok,
      eMax: sci(R.eMax), hMax: sci(R.hMax), rMax: R.rMax >= 1 ? n(R.rMax, 1) : n(R.rMax, 4),
      ePath: R.ePath, rPath: R.rPath
    };
  }
}

  if (typeof module !== 'undefined' && module.exports) module.exports = { Validacao: Validacao };
  else root.JanoView.mount(document.querySelector('[data-app]'), new Validacao());
})(typeof window !== 'undefined' ? window : globalThis);
