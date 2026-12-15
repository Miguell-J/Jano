/*
 * The 3D view of the JANO interface: WebGL 1, no dependencies.
 *
 * Coordinates. Everything handed to the scene is already relative to the point the camera looks at
 * and divided by the camera's distance to it ("view units"), computed in double precision by the
 * caller. The camera therefore always sits at distance 1 from the origin, and 32-bit floats are
 * enough at any zoom, from the whole solar system down to a moon.
 *
 * Axes are those of the data: x toward the vernal equinox, z toward the ecliptic north pole.
 * The camera is placed by azimuth and elevation (degrees) and keeps z up.
 *
 * camera(az, el, width, height) is plain math and also runs without a browser.
 */
(function (root) {
  'use strict';
  var FOVY = 30 * Math.PI / 180, TAN = Math.tan(FOVY / 2), NEAR = 0.002, FAR = 1e7;

  function camera(az, el, w, h) {
    var a = az * Math.PI / 180, e = el * Math.PI / 180;
    var eye = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
    // Camera axes: back = eye (toward the camera), right = up x back, with up = z.
    var rl = Math.hypot(eye[0], eye[1]) || 1e-9, right = [-eye[1] / rl, eye[0] / rl, 0];
    var top = [eye[1] * right[2] - eye[2] * right[1], eye[2] * right[0] - eye[0] * right[2], eye[0] * right[1] - eye[1] * right[0]];
    // Column-major 4x4, as WebGL wants them.
    var V = new Float32Array([right[0], top[0], eye[0], 0, right[1], top[1], eye[1], 0, right[2], top[2], eye[2], 0, 0, 0, -1, 1]);
    var f = 1 / TAN, asp = w / h;
    var P = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (FAR + NEAR) / (NEAR - FAR), -1, 0, 0, 2 * FAR * NEAR / (NEAR - FAR), 0]);
    return {
      V: V, P: P, eye: eye, right: right, top: top, w: w, h: h,
      // Pixels per view unit at the distance of the point the camera looks at.
      scale: h / (2 * TAN),
      // View-space position: x right, y up, z toward the camera (negative in front of it).
      view: function (p) {
        return [right[0] * p[0] + right[1] * p[1] + right[2] * p[2], top[0] * p[0] + top[1] * p[1] + top[2] * p[2], eye[0] * p[0] + eye[1] * p[1] + eye[2] * p[2] - 1];
      },
      // Screen position in CSS pixels, with the depth in front of the camera; null behind it.
      project: function (p) {
        var v = this.view(p);
        if (v[2] > -NEAR) return null;
        return [w / 2 + v[0] / -v[2] * this.scale, h / 2 - v[1] / -v[2] * this.scale, -v[2]];
      }
    };
  }

  var LINE_VS = [
    'attribute vec3 aA; attribute vec3 aB; attribute vec2 aK; attribute float aD;',
    'uniform mat4 uV; uniform mat4 uP; uniform vec2 uRes; uniform float uW;',
    'varying float vD;',
    'void main() {',
    '  vec4 a = uV * vec4(aA, 1.0), b = uV * vec4(aB, 1.0); float n = -' + NEAR.toFixed(4) + ';',
    '  if (a.z > n && b.z > n) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }',
    '  if (a.z > n) a = mix(b, a, (n - b.z) / (a.z - b.z)); else if (b.z > n) b = mix(a, b, (n - a.z) / (b.z - a.z));',
    '  vec4 ca = uP * a, cb = uP * b; vec2 d = (cb.xy / cb.w - ca.xy / ca.w) * uRes; float len = length(d);',
    '  vec2 nrm = len > 1e-6 ? vec2(-d.y, d.x) / len : vec2(0.0, 1.0);',
    '  vec4 c = mix(ca, cb, aK.y); c.xy += nrm * aK.x * uW / uRes * c.w;',
    '  gl_Position = c; vD = aD;',
    '}'].join('\n');
  var LINE_FS = [
    'precision mediump float;',
    'uniform vec4 uColor; uniform float uDash; uniform float uPhase; varying float vD;',
    'void main() { if (uDash > 0.0 && fract(vD / uDash - uPhase) > 0.5) discard; gl_FragColor = uColor; }'].join('\n');
  var BODY_VS = [
    'attribute vec3 aC; attribute vec2 aUV; attribute vec4 aCol; attribute vec2 aR;',
    'uniform mat4 uV; uniform mat4 uP; uniform vec2 uRes; uniform vec3 uSun;',
    'varying vec2 vUV; varying vec4 vCol; varying vec3 vL; varying float vPx; varying float vLit;',
    'void main() {',
    '  vec4 c = uV * vec4(aC, 1.0);',
    '  if (c.z > -' + NEAR.toFixed(4) + ') { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }',
    '  vec4 p = uP * c; float truePx = aR.x * uP[1][1] / -c.z * uRes.y * 0.5; float px = max(aR.y, truePx);',
    '  float m = aCol.a > 0.5 ? 3.0 : 1.0;', // the Sun's quad is larger, to hold its glow
    '  p.xy += aUV * m * px * 2.0 / uRes * p.w;',
    '  gl_Position = p; vUV = aUV * m; vCol = aCol; vPx = px; vLit = step(aR.y * 1.5, truePx);',
    '  vL = normalize((uV * vec4(uSun, 1.0)).xyz - c.xyz);',
    '}'].join('\n');
  var BODY_FS = [
    'precision mediump float;',
    'varying vec2 vUV; varying vec4 vCol; varying vec3 vL; varying float vPx; varying float vLit;',
    'void main() {',
    '  float d = length(vUV), edge = 1.0 - smoothstep(1.0 - 1.5 / vPx, 1.0, d);',
    '  if (vCol.a > 0.5) {', // the Sun: a disc and a falloff around it
    '    float g = clamp(1.0 - (d - 1.0) / 2.0, 0.0, 1.0);',
    '    gl_FragColor = mix(vec4(0.95, 0.64, 0.33, g * g * g * 0.5), vec4(vCol.rgb, 1.0), edge); return;',
    '  }',
    '  if (d > 1.0) discard;',
    // A sphere seen as a disc: the normal comes from the position inside the disc, the light from the Sun.
    '  vec3 n = vec3(vUV, sqrt(max(0.0, 1.0 - d * d)));',
    '  float shade = mix(1.0, 0.06 + 0.94 * max(dot(n, vL), 0.0), vLit);',
    '  gl_FragColor = vec4(vCol.rgb * shade, edge);',
    '}'].join('\n');

  function Scene3D(canvas) {
    this.canvas = canvas;
    var gl = this.gl = canvas.getContext('webgl', { alpha: false, antialias: true });
    if (!gl) return;
    var program = function (vs, fs, attrs) {
      var p = gl.createProgram();
      [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (s) {
        var sh = gl.createShader(s[0]); gl.shaderSource(sh, s[1]); gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
        gl.attachShader(p, sh);
      });
      attrs.forEach(function (name, i) { gl.bindAttribLocation(p, i, name); });
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      var u = {}, count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (var i = 0; i < count; i++) { var info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
      return { p: p, u: u };
    };
    this.line = program(LINE_VS, LINE_FS, ['aA', 'aB', 'aK', 'aD']);
    this.body = program(BODY_VS, BODY_FS, ['aC', 'aUV', 'aCol', 'aR']);
    this.buffer = gl.createBuffer();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
  }

  // CSS size of the canvas; also fits the drawing buffer to it.
  Scene3D.prototype.size = function () {
    var c = this.canvas, w = Math.max(1, c.clientWidth), h = Math.max(1, c.clientHeight), r = Math.min(2, root.devicePixelRatio || 1);
    if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
    return [w, h];
  };

  /*
   * frame: { az, el,
   *   lines:  [{ polys: [[x, y, z, x, y, z, ...], ...], color: [r, g, b, a], width: px, dash: view units or 0, march: bool }],
   *   bodies: [{ p: [x, y, z], r: view units, min: px, color: [r, g, b], sun: bool }],
   *   sun: [x, y, z],
   *   bg: [r, g, b] of the ground; dark when absent }
   * phase moves the dashes of the lines marked `march`.
   */
  Scene3D.prototype.draw = function (frame, phase) {
    var gl = this.gl;
    if (!gl) return;
    this.last = frame;
    var size = this.size(), cam = camera(frame.az, frame.el, size[0], size[1]);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const bg = frame.bg || [0.039, 0.029, 0.022];
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);

    var L = this.line;
    gl.useProgram(L.p);
    gl.uniformMatrix4fv(L.u.uV, false, cam.V); gl.uniformMatrix4fv(L.u.uP, false, cam.P); gl.uniform2f(L.u.uRes, size[0], size[1]);
    for (var k = 0; k < 4; k++) gl.enableVertexAttribArray(k);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 24); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 36, 32);
    var CORNERS = [[-1, 0], [1, 0], [-1, 1], [1, 0], [1, 1], [-1, 1]];
    frame.lines.forEach(function (item) {
      var segs = 0;
      item.polys.forEach(function (q) { segs += Math.max(0, q.length / 3 - 1); });
      if (!segs) return;
      var data = new Float32Array(segs * 6 * 9), o = 0;
      item.polys.forEach(function (q) {
        var dist = 0;
        for (var i = 0; i + 5 < q.length; i += 3) {
          var len = Math.hypot(q[i + 3] - q[i], q[i + 4] - q[i + 1], q[i + 5] - q[i + 2]);
          for (var c = 0; c < 6; c++) {
            data[o++] = q[i]; data[o++] = q[i + 1]; data[o++] = q[i + 2]; data[o++] = q[i + 3]; data[o++] = q[i + 4]; data[o++] = q[i + 5];
            data[o++] = CORNERS[c][0]; data[o++] = CORNERS[c][1]; data[o++] = dist + CORNERS[c][1] * len;
          }
          dist += len;
        }
      });
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      gl.uniform4fv(L.u.uColor, item.color); gl.uniform1f(L.u.uW, item.width); gl.uniform1f(L.u.uDash, item.dash || 0); gl.uniform1f(L.u.uPhase, item.march ? (phase || 0) : 0);
      gl.drawArrays(gl.TRIANGLES, 0, segs * 6);
    });

    var B = this.body, n = frame.bodies.length;
    if (!n) return;
    gl.useProgram(B.p);
    gl.uniformMatrix4fv(B.u.uV, false, cam.V); gl.uniformMatrix4fv(B.u.uP, false, cam.P); gl.uniform2f(B.u.uRes, size[0], size[1]); gl.uniform3fv(B.u.uSun, frame.sun);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 44, 0); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 44, 12);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 44, 20); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 44, 36);
    var QUAD = [[-1, -1], [1, -1], [-1, 1], [1, -1], [1, 1], [-1, 1]], buf = new Float32Array(n * 6 * 11), j = 0;
    // Far to near, so that a moon in front of its planet is drawn over it.
    frame.bodies.slice().sort(function (a, b) { return cam.view(a.p)[2] - cam.view(b.p)[2]; }).forEach(function (b) {
      for (var c = 0; c < 6; c++) {
        buf[j++] = b.p[0]; buf[j++] = b.p[1]; buf[j++] = b.p[2]; buf[j++] = QUAD[c][0]; buf[j++] = QUAD[c][1];
        buf[j++] = b.color[0]; buf[j++] = b.color[1]; buf[j++] = b.color[2]; buf[j++] = b.sun ? 1 : 0; buf[j++] = b.r; buf[j++] = b.min;
      }
    });
    gl.bufferData(gl.ARRAY_BUFFER, buf, gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, n * 6);
  };

  var api = { Scene3D: Scene3D, camera: camera, TAN: TAN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.JanoScene = api;
})(typeof window !== 'undefined' ? window : globalThis);
