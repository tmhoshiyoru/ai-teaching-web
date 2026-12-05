/* 行星風系探索器（AIW-005-R2 候選版）
 * 幾何：螢幕座標 X 向右、Y 向上（黃道北）、Z 朝向觀察者；太陽方向固定為 (-1,0,0)。
 * 地軸在太空中固定：n(λ) = (-sinε·sinλ, cosε, sinε·cosλ)，λ 為公轉位置（春分 = 0°）。
 * 直射點緯度 δ = asin(n·ŝ) = asin(sinε·sinλ)，晨昏線、極晝極夜都由同一組幾何自然得出。
 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const RAD = Math.PI / 180;
  const SUN = [-1, 0, 0];
  const DEFAULTS = Object.freeze({ tilt: 23.5, orbitDeg: 0, orbitPlaying: false, secPerYear: 15, spinPlaying: true, sigma: 0, pitch: 0, mode: 'three', lag: true });
  const st = { ...DEFAULTS, seasonAnim: null };

  // ------------------------------------------------------------ vector helpers
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const rotX = (v, p) => [v[0], v[1] * Math.cos(p) - v[2] * Math.sin(p), v[1] * Math.sin(p) + v[2] * Math.cos(p)];

  function frameOf(s) {
    const eps = s.tilt * RAD, lam = s.orbitDeg * RAD;
    const nW = [-Math.sin(eps) * Math.sin(lam), Math.cos(eps), Math.sin(eps) * Math.cos(lam)];
    // reference meridian fixed in space (projection of the default viewing direction), so changing
    // the view pitch tilts the whole globe rigidly instead of spinning it about its own axis
    const aW = norm([-nW[0] * nW[2], -nW[1] * nW[2], 1 - nW[2] * nW[2]]);
    const bW = cross(nW, aW);
    const n = rotX(nW, s.pitch), a = rotX(aW, s.pitch), b = rotX(bW, s.pitch);
    const c = Math.cos(s.sigma), sn = Math.sin(s.sigma);
    const aS = [a[0] * c + b[0] * sn, a[1] * c + b[1] * sn, a[2] * c + b[2] * sn];
    const bS = [-a[0] * sn + b[0] * c, -a[1] * sn + b[1] * c, -a[2] * sn + b[2] * c];
    const decl = Math.asin(Math.max(-1, Math.min(1, dot(nW, SUN))));
    const lamEff = s.lag ? lam - 30 * RAD : lam;           // circulation lags insolation ~1 month
    const shift = 0.5 * Math.asin(Math.sin(eps) * Math.sin(lamEff));
    return { eps, lam, n, a, b, aS, bS, decl, shift };
  }
  // zonal lesson overlay: longitudes measured from the meridian that faces the default view
  function overlayPoint(F, lat, lon) {
    const cl = Math.cos(lat), sl = Math.sin(lat), c = Math.cos(lon), s = Math.sin(lon);
    return [cl * (c * F.a[0] + s * F.b[0]) + sl * F.n[0], cl * (c * F.a[1] + s * F.b[1]) + sl * F.n[1], cl * (c * F.a[2] + s * F.b[2]) + sl * F.n[2]];
  }

  // ------------------------------------------------------------ canvases & layout
  const stage = $('stage'), glCanvas = $('globe-gl'), ov = $('overlay'), octx = ov.getContext('2d');
  const orbitCanvas = $('orbit-canvas'), sectionCanvas = $('section-canvas');
  let W = 0, H = 0, dpr = 1, dprCap = Math.min(window.devicePixelRatio || 1, 2);
  function layout() {
    const r = stage.getBoundingClientRect();
    const nd = Math.min(window.devicePixelRatio || 1, dprCap);
    if (Math.abs(r.width - W) < .5 && Math.abs(r.height - H) < .5 && nd === dpr) return false;
    W = r.width; H = r.height; dpr = nd;
    for (const c of [glCanvas, ov]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    return true;
  }
  function geom() {
    const narrow = W < 560;
    const R = Math.min(W * (narrow ? .31 : .30), H * .40);
    return { R, cx: narrow ? W - R - 34 : W * .53, cy: H * .5, narrow };
  }
  function sizeAux(c) {
    const r = c.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(r.width * d), h = Math.round(r.height * d);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
    return { g, w: r.width, h: r.height };
  }

  // ------------------------------------------------------------ globe renderer: WebGL (preferred)
  const params = new URLSearchParams(location.search);
  let renderer = null;
  function makeGL() {
    if (params.get('renderer') === 'canvas') return null;
    const gl = glCanvas.getContext('webgl', { premultipliedAlpha: true, antialias: false, alpha: true });
    if (!gl) return null;
    const vs = 'attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }';
    const fs = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec3 uC; uniform vec3 uN; uniform vec3 uA; uniform vec3 uB;
uniform float uShift; uniform float uMode; uniform float uHasTex; uniform sampler2D uTex;
const float PI = 3.14159265;
float band(float L, float c, float h){ return smoothstep(c-h-1.2, c-h+1.2, L) * (1.0 - smoothstep(c+h-1.2, c+h+1.2, L)); }
void main(){
  vec2 q = (gl_FragCoord.xy - uC.xy) / uC.z;
  float r = length(q);
  float px = 1.0 / uC.z;
  if (r > 1.0 + px) discard;
  float edge = 1.0 - smoothstep(1.0 - 1.5 * px, 1.0 + px, r);
  float z = sqrt(max(0.0, 1.0 - r * r));
  vec3 P = vec3(q, z);
  float lat = asin(clamp(dot(P, uN), -1.0, 1.0));
  float lon = atan(dot(P, uB), dot(P, uA));
  vec3 col = uHasTex > 0.5 ? texture2D(uTex, vec2(lon / (2.0 * PI) + 0.5, 0.5 - lat / PI)).rgb : vec3(0.32, 0.45, 0.55);
  float L = degrees(lat), s = uShift;
  float hi, lo;
  if (uMode > 0.5) {
    lo = band(L, s, 10.0) + band(L, 60.0 + s, 7.0) + band(L, -60.0 + s, 7.0);
    hi = band(L, 30.0 + s, 7.0) + band(L, -30.0 + s, 7.0) + band(L, 82.0, 8.0) + band(L, -82.0, 8.0);
  } else {
    lo = band(L, s, 12.0);
    hi = band(L, 78.0, 12.0) + band(L, -78.0, 12.0);
  }
  col = mix(col, vec3(0.95, 0.47, 0.62), 0.34 * clamp(hi, 0.0, 1.0));
  col = mix(col, vec3(0.30, 0.76, 0.95), 0.34 * clamp(lo, 0.0, 1.0));
  float mu = -P.x;                                   // cos(solar zenith angle): Sun is at -X
  float day = smoothstep(-0.07, 0.07, mu);
  float light = 0.15 + 1.05 * day * (0.62 + 0.38 * max(mu, 0.0));
  col = col * light * (0.80 + 0.20 * z) + (1.0 - day) * vec3(0.012, 0.025, 0.07);
  gl_FragColor = vec4(col * edge, edge);
}`;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    let prog;
    try {
      prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    } catch (e) { console.warn('WebGL shader failed, falling back to canvas', e); return null; }
    gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = name => gl.getUniformLocation(prog, name);
    const u = { C: U('uC'), N: U('uN'), A: U('uA'), B: U('uB'), shift: U('uShift'), mode: U('uMode'), has: U('uHasTex'), tex: U('uTex') };
    const tex = gl.createTexture(); let hasTex = false;
    loadTexture(img => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      hasTex = true;
    });
    return {
      kind: 'webgl',
      render(F, G) {
        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform3f(u.C, G.cx * dpr, (H - G.cy) * dpr, G.R * dpr);
        gl.uniform3fv(u.N, F.n); gl.uniform3fv(u.A, F.aS); gl.uniform3fv(u.B, F.bS);
        gl.uniform1f(u.shift, F.shift / RAD); gl.uniform1f(u.mode, st.mode === 'three' ? 1 : 0);
        gl.uniform1f(u.has, hasTex ? 1 : 0); gl.uniform1i(u.tex, 0);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
    };
  }
  function loadTexture(cb) {
    const img = new Image();
    img.onload = () => cb(img);
    img.src = window.EARTH_TEXTURE_2048 || window.EARTH_TEXTURE_DATA || '../../../assets/earth-nasa-blue-marble.jpg';
  }

  // ------------------------------------------------------------ globe renderer: Canvas fallback (per-pixel, adaptive resolution)
  function makeCanvasRenderer() {
    const g = glCanvas.getContext('2d');
    let tex = null, scale = 1;
    const off = document.createElement('canvas');
    loadTexture(img => { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d'); x.drawImage(img, 0, 0); tex = { w: c.width, h: c.height, d: x.getImageData(0, 0, c.width, c.height).data }; });
    return {
      kind: 'canvas',
      setScale(sv) { scale = sv; },
      get scale() { return scale; },
      render(F, G) {
        const res = Math.max(60, Math.round(G.R * dpr * scale)), size = res * 2;
        if (off.width !== size) { off.width = size; off.height = size; }
        const ox = off.getContext('2d'), img = ox.createImageData(size, size), o = img.data;
        const { n, aS, bS } = F, sh = F.shift / RAD, three = st.mode === 'three';
        const band = (L, c, h) => (L > c - h && L < c + h) ? 1 : 0;
        for (let py = 0; py < size; py++) {
          const y = 1 - (py + .5) / res;
          for (let px = 0; px < size; px++) {
            const x = (px + .5) / res - 1, r2 = x * x + y * y;
            if (r2 > 1) continue;
            const z = Math.sqrt(1 - r2);
            const lat = Math.asin(Math.max(-1, Math.min(1, x * n[0] + y * n[1] + z * n[2])));
            const lon = Math.atan2(x * bS[0] + y * bS[1] + z * bS[2], x * aS[0] + y * aS[1] + z * aS[2]);
            let r = 82, gg = 115, b = 140;
            if (tex) { const u = Math.min(tex.w - 1, Math.floor((lon / (2 * Math.PI) + .5) * tex.w)), v = Math.min(tex.h - 1, Math.floor((.5 - lat / Math.PI) * tex.h)); const k = (v * tex.w + u) * 4; r = tex.d[k]; gg = tex.d[k + 1]; b = tex.d[k + 2]; }
            const L = lat / RAD;
            const hi = three ? band(L, 30 + sh, 7) + band(L, -30 + sh, 7) + band(L, 82, 8) + band(L, -82, 8) : band(L, 78, 12) + band(L, -78, 12);
            const lo = three ? band(L, sh, 10) + band(L, 60 + sh, 7) + band(L, -60 + sh, 7) : band(L, sh, 12);
            if (hi) { r += (242 - r) * .34; gg += (120 - gg) * .34; b += (158 - b) * .34; }
            if (lo) { r += (77 - r) * .34; gg += (194 - gg) * .34; b += (242 - b) * .34; }
            const mu = -x, day = Math.min(1, Math.max(0, (mu + .07) / .14)), light = (.15 + 1.05 * day * (.62 + .38 * Math.max(mu, 0))) * (.8 + .2 * z);
            const k = (py * size + px) * 4;
            o[k] = r * light + (1 - day) * 3; o[k + 1] = gg * light + (1 - day) * 6; o[k + 2] = b * light + (1 - day) * 18; o[k + 3] = 255;
          }
        }
        ox.putImageData(img, 0, 0);
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, glCanvas.width, glCanvas.height);
        g.save(); g.beginPath(); g.arc(G.cx * dpr, G.cy * dpr, G.R * dpr, 0, Math.PI * 2); g.clip();
        g.imageSmoothingEnabled = true; g.drawImage(off, (G.cx - G.R) * dpr, (G.cy - G.R) * dpr, G.R * 2 * dpr, G.R * 2 * dpr); g.restore();
      },
    };
  }

  // ------------------------------------------------------------ overlay (2D): sun, lines, winds, labels
  const toS = (G, P) => [G.cx + G.R * P[0], G.cy - G.R * P[1]];
  function latLine(F, lat, steps = 144) { const pts = []; for (let i = 0; i <= steps; i++) pts.push(overlayPoint(F, lat, -Math.PI + i / steps * 2 * Math.PI)); return pts; }
  function strokeLat(G, F, lat, style, width, dash) {
    const pts = latLine(F, lat);
    octx.save(); octx.strokeStyle = style; octx.lineWidth = width; octx.setLineDash(dash || []);
    octx.beginPath(); let on = false;
    for (const P of pts) { if (P[2] < 0) { on = false; continue; } const [x, y] = toS(G, P); on ? octx.lineTo(x, y) : octx.moveTo(x, y); on = true; }
    octx.stroke(); octx.restore();
  }
  function label(G, P, text, color) {
    if (P[2] < 0.18) return;
    const [x, y] = toS(G, P), fs = G.narrow ? 11 : 12;
    octx.save(); octx.font = `700 ${fs}px system-ui,"Noto Sans TC",sans-serif`;
    const w = octx.measureText(text).width + 12;
    octx.fillStyle = 'rgba(255,253,246,.93)'; octx.strokeStyle = color; octx.lineWidth = 1.5;
    octx.beginPath(); octx.roundRect(x - w / 2, y - fs / 2 - 4, w, fs + 8, 9); octx.fill(); octx.stroke();
    octx.fillStyle = '#263a30'; octx.textAlign = 'center'; octx.textBaseline = 'middle'; octx.fillText(text, x, y + .5);
    octx.restore();
  }
  function windArrow(G, F, lat, lon, east, north, color) {
    const P = overlayPoint(F, lat, lon);
    if (P[2] < 0.22) return;
    const E = norm(cross(F.n, P)), N = cross(P, E);
    const d = [east * E[0] + north * N[0], east * E[1] + north * N[1]];
    const L = G.R * 0.14 * (0.55 + 0.45 * P[2]);
    const [x0, y0] = toS(G, P);
    const tip = [x0 + d[0] * L * .5, y0 - d[1] * L * .5], tail = [x0 - d[0] * L * .5, y0 + d[1] * L * .5];
    const ang = Math.atan2(tip[1] - tail[1], tip[0] - tail[0]);
    octx.save(); octx.lineCap = 'round';
    octx.strokeStyle = 'rgba(16,28,22,.85)'; octx.lineWidth = 5.5; octx.beginPath(); octx.moveTo(...tail); octx.lineTo(...tip); octx.stroke();
    octx.strokeStyle = color; octx.lineWidth = 3; octx.beginPath(); octx.moveTo(...tail); octx.lineTo(...tip); octx.stroke();
    octx.translate(...tip); octx.rotate(ang); octx.fillStyle = color; octx.strokeStyle = 'rgba(16,28,22,.85)'; octx.lineWidth = 1.2;
    octx.beginPath(); octx.moveTo(7, 0); octx.lineTo(-5, -5.5); octx.lineTo(-5, 5.5); octx.closePath(); octx.fill(); octx.stroke();
    octx.restore();
  }
  function drawSun(G) {
    const sx = Math.max(30, G.cx - G.R - (G.narrow ? 74 : 140)), sy = G.cy;
    octx.save();
    octx.strokeStyle = 'rgba(255,214,140,.32)'; octx.lineWidth = 1.4;
    for (let k = -3; k <= 3; k++) { if (!k) continue; const y = G.cy + k * G.R * .27; const half = Math.sqrt(Math.max(0, G.R * G.R - (y - G.cy) ** 2)); octx.beginPath(); octx.moveTo(sx + 18, y); octx.lineTo(G.cx - half, y); octx.stroke(); }
    octx.strokeStyle = 'rgba(255,246,200,.95)'; octx.lineWidth = 3; octx.beginPath(); octx.moveTo(sx + 18, sy); octx.lineTo(G.cx - G.R, sy); octx.stroke();
    const halo = octx.createRadialGradient(sx, sy, 2, sx, sy, 32);
    halo.addColorStop(0, '#fffbe2'); halo.addColorStop(.32, 'rgba(255,212,128,.95)'); halo.addColorStop(1, 'rgba(255,170,80,0)');
    octx.fillStyle = halo; octx.beginPath(); octx.arc(sx, sy, 32, 0, Math.PI * 2); octx.fill();
    octx.fillStyle = '#fff4c4'; octx.beginPath(); octx.arc(sx, sy, 10, 0, Math.PI * 2); octx.fill();
    octx.font = '700 11px system-ui,"Noto Sans TC",sans-serif'; octx.textAlign = 'left'; octx.fillStyle = 'rgba(255,236,190,.95)';
    // label sits above the sun, starting at the left edge so it never runs into the globe
    octx.fillText(G.narrow ? '太陽光' : '太陽光（平行光）', Math.max(8, sx - 26), sy - 42);
    octx.restore();
  }
  function drawOverlay(F, G, t) {
    octx.setTransform(dpr, 0, 0, dpr, 0, 0); octx.clearRect(0, 0, W, H);
    // stars (deterministic)
    octx.fillStyle = 'rgba(255,255,255,.5)';
    for (let i = 1; i <= 80; i++) { const hx = Math.sin(i * 12.9898) * 43758.5453, hy = Math.sin(i * 78.233) * 12543.123; const x = (hx - Math.floor(hx)) * W, y = (hy - Math.floor(hy)) * H; if (Math.hypot(x - G.cx, y - G.cy) > G.R + 4) octx.fillRect(x, y, 1.2, 1.2); }
    drawSun(G);
    // atmosphere rim
    const rim = octx.createRadialGradient(G.cx, G.cy, G.R * .98, G.cx, G.cy, G.R * 1.08);
    rim.addColorStop(0, 'rgba(120,180,255,.35)'); rim.addColorStop(1, 'rgba(120,180,255,0)');
    octx.fillStyle = rim; octx.beginPath(); octx.arc(G.cx, G.cy, G.R * 1.08, 0, Math.PI * 2); octx.fill();
    const three = st.mode === 'three', sh = F.shift;
    // reference latitudes
    strokeLat(G, F, 0, 'rgba(255,255,255,.6)', 1.3);
    if (F.eps > 0.004) {
      strokeLat(G, F, F.eps, 'rgba(255,230,160,.5)', 1, [3, 4]); strokeLat(G, F, -F.eps, 'rgba(255,230,160,.5)', 1, [3, 4]);
      strokeLat(G, F, Math.PI / 2 - F.eps, 'rgba(190,225,255,.55)', 1, [2, 4]); strokeLat(G, F, -(Math.PI / 2 - F.eps), 'rgba(190,225,255,.55)', 1, [2, 4]);
    }
    strokeLat(G, F, F.decl, 'rgba(255,212,100,.98)', 2.2, [8, 4]);
    // surface winds
    const c35 = Math.cos(35 * RAD), s35 = Math.sin(35 * RAD);
    const lons = [-52, -20, 12, 44].map(d => d * RAD);
    if (three) {
      for (const s of [1, -1]) for (const lon of lons) {
        windArrow(G, F, s * 15 * RAD + sh, lon, -c35, -s * s35, '#ffe9a6');          // trades: NE (N) / SE (S)
        windArrow(G, F, s * 45 * RAD + sh, lon + .22, c35, s * s35, '#ffc49a');       // westerlies: SW (N) / NW (S)
        windArrow(G, F, s * 72 * RAD + sh, lon, -c35, -s * s35, '#cfe6ff');           // polar easterlies
      }
    } else {
      for (const s of [1, -1]) for (const lat of [66, 42, 20]) for (const lon of lons) windArrow(G, F, s * lat * RAD + sh, lon, 0, -s, '#ffe9a6');
    }
    // labels: pressure (left), winds (right)
    const LP = (lat, text, col) => label(G, overlayPoint(F, lat, -40 * RAD), text, col);
    const LW = (lat, text) => label(G, overlayPoint(F, lat, 36 * RAD), text, '#c9a35a');
    if (three) {
      LP(sh, '赤道低壓', '#3aa2c6'); LP(30 * RAD + sh, '副熱帶高壓', '#d06a8a'); LP(-30 * RAD + sh, '副熱帶高壓', '#d06a8a');
      LP(60 * RAD + sh, '副極地低壓', '#3aa2c6'); LP(-60 * RAD + sh, '副極地低壓', '#3aa2c6');
      LW(15 * RAD + sh, '東北信風'); LW(-15 * RAD + sh, '東南信風'); LW(45 * RAD + sh, '西風'); LW(-45 * RAD + sh, '西風'); LW(72 * RAD + sh, '極地東風'); LW(-72 * RAD + sh, '極地東風');
    } else {
      LP(sh, '赤道低壓', '#3aa2c6'); LP(76 * RAD, '極地高壓', '#d06a8a'); LP(-76 * RAD, '極地高壓', '#d06a8a');
    }
    // axis
    const n = F.n, La = G.R * 1.2;
    octx.save(); octx.strokeStyle = 'rgba(250,248,230,.95)'; octx.lineWidth = 2; octx.setLineDash([6, 5]);
    octx.beginPath(); octx.moveTo(G.cx - n[0] * La, G.cy + n[1] * La); octx.lineTo(G.cx + n[0] * La, G.cy - n[1] * La); octx.stroke(); octx.setLineDash([]);
    octx.fillStyle = '#fff'; octx.font = '700 13px system-ui,sans-serif'; octx.textAlign = 'center'; octx.textBaseline = 'middle';
    octx.fillText('N', G.cx + n[0] * (La + 13), G.cy - n[1] * (La + 13)); octx.fillText('S', G.cx - n[0] * (La + 13), G.cy + n[1] * (La + 13));
    octx.restore();
    // direct point = the point facing the Sun (left limb, centre height): a result of the geometry
    octx.save(); octx.fillStyle = '#fff7d2'; octx.strokeStyle = '#d58a37'; octx.lineWidth = 2.5;
    octx.beginPath(); octx.arc(G.cx - G.R, G.cy, 6.5, 0, Math.PI * 2); octx.fill(); octx.stroke();
    // label outside the globe (below the ray, left of the limb) so it never collides with belt labels
    octx.font = `700 ${G.narrow ? 11 : 12}px system-ui,"Noto Sans TC",sans-serif`; octx.textAlign = 'right'; octx.textBaseline = 'top'; octx.fillStyle = '#ffe7a8';
    octx.fillText('直射點', G.cx - G.R - 6, G.cy + 9);
    octx.restore();
  }

  // ------------------------------------------------------------ auxiliary panels
  function drawOrbit(F) {
    const { g, w, h } = sizeAux(orbitCanvas);
    g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2 + 2, r = Math.min(w, h) * .30;
    g.strokeStyle = 'rgba(200,220,235,.35)'; g.setLineDash([3, 4]); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    const glow = g.createRadialGradient(cx, cy, 1, cx, cy, 16); glow.addColorStop(0, '#fff3c0'); glow.addColorStop(1, 'rgba(255,200,90,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(cx, cy, 16, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffd772'; g.beginPath(); g.arc(cx, cy, 6.5, 0, Math.PI * 2); g.fill();
    g.font = '11px system-ui,"Noto Sans TC",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    // Earth sits opposite the Sun's ecliptic longitude: ψ = λ + 180°
    [['春分', 0], ['夏至', 90], ['秋分', 180], ['冬至', 270]].forEach(([t, d]) => { const q = d * RAD + Math.PI; g.fillStyle = 'rgba(207,224,234,.85)'; g.fillText(t, cx + (r + 22) * Math.cos(q), cy - (r + 16) * Math.sin(q)); });
    const psi = F.lam + Math.PI, ex = cx + r * Math.cos(psi), ey = cy - r * Math.sin(psi);
    // camera: beside the Sun–Earth line, positioned so that the Sun appears on the left
    const s = [-Math.cos(psi), -Math.sin(psi)], cam = [-s[1], s[0]];
    g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 1.2; g.setLineDash([2, 3]);
    g.beginPath(); g.moveTo(ex + cam[0] * 26, ey - cam[1] * 26); g.lineTo(ex + cam[0] * 9, ey - cam[1] * 9); g.stroke(); g.setLineDash([]);
    g.fillStyle = 'rgba(230,240,248,.9)'; g.font = '10px system-ui,"Noto Sans TC",sans-serif'; g.fillText('視角', ex + cam[0] * 34, ey - cam[1] * 34);
    g.fillStyle = '#6fb6e8'; g.beginPath(); g.arc(ex, ey, 6, 0, Math.PI * 2); g.fill();
    if (F.eps > 0.004) {   // axis projection: always toward the June-solstice Sun direction (up)
      const L = 6 + 12 * Math.sin(F.eps) / Math.sin(45 * RAD);
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex, ey - L); g.stroke();
      g.beginPath(); g.moveTo(ex, ey - L - 3); g.lineTo(ex - 3, ey - L + 2); g.lineTo(ex + 3, ey - L + 2); g.closePath(); g.fillStyle = '#fff'; g.fill();
    }
  }

  function drawSection(F, t) {
    const { g, w, h } = sizeAux(sectionCanvas);
    g.clearRect(0, 0, w, h);
    const three = st.mode === 'three', sh = F.shift / RAD;
    const left = 16, right = w - 16, ground = h - 46, top = 14;
    const X = lat => left + (lat + 90) / 180 * (right - left);          // south on the left, north on the right
    // ground
    g.fillStyle = '#2f5b3f'; g.fillRect(left, ground, right - left, 5);
    g.font = '10.5px system-ui,"Noto Sans TC",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = 'rgba(207,224,234,.8)';
    [-90, -60, -30, 0, 30, 60, 90].forEach(l => g.fillText(l === 0 ? '0°' : `${Math.abs(l)}°${l > 0 ? 'N' : 'S'}`, X(l), ground + 26));
    const clampL = l => Math.max(-87, Math.min(87, l));
    const cells = three
      ? [[-90, -60 + sh, 'R', .55, '極地東風'], [-60 + sh, -30 + sh, 'L', .75, '西風'], [-30 + sh, sh, 'R', 1, '東南信風'], [sh, 30 + sh, 'L', 1, '東北信風'], [30 + sh, 60 + sh, 'R', .75, '西風'], [60 + sh, 90, 'L', .55, '極地東風']]
      : [[-90, sh, 'R', 1, '南風'], [sh, 90, 'L', 1, '北風']];
    cells.forEach(([la, lb, rise, ht, name], k) => {
      const xa = X(clampL(la)), xb = X(clampL(lb)), cx = (xa + xb) / 2, rx = (xb - xa) / 2 - 2;
      const ry = (ground - top - 8) * ht / 2, cy = ground - 3 - ry;
      if (rx < 4) return;
      const ferrel = three && (k === 1 || k === 4);
      g.strokeStyle = ferrel ? 'rgba(160,190,255,.85)' : 'rgba(255,190,130,.9)'; g.lineWidth = 1.6;
      g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.stroke();
      // moving parcels: the surface branch flows toward the rising edge
      const dir = rise === 'R' ? -1 : 1, nDots = 7;
      g.fillStyle = ferrel ? '#cfdcff' : '#ffe1bd';
      for (let i = 0; i < nDots; i++) { const ph = (i / nDots) * Math.PI * 2 + dir * t * 0.9; g.beginPath(); g.arc(cx + rx * Math.cos(ph), cy + ry * Math.sin(ph), 2.2, 0, Math.PI * 2); g.fill(); }
      // surface arrow + name
      const ax = cx, ay = ground - 3, ad = rise === 'R' ? 1 : -1;
      g.fillStyle = g.strokeStyle; g.beginPath(); g.moveTo(ax + ad * 7, ay); g.lineTo(ax - ad * 4, ay - 4.5); g.lineTo(ax - ad * 4, ay + 4.5); g.closePath(); g.fill();
      g.fillStyle = 'rgba(235,242,247,.92)'; g.textBaseline = 'top'; g.fillText(name, cx, ground + 8);
      g.textBaseline = 'middle'; g.fillStyle = 'rgba(230,238,244,.75)';
      if (rx > 26) g.fillText(three ? ['極地胞', '費雷爾胞', '哈德里胞', '哈德里胞', '費雷爾胞', '極地胞'][k] : '單一環流', cx, cy);
    });
    // pressure letters at the boundaries
    const marks = three ? [[-90, '高'], [-60 + sh, '低'], [-30 + sh, '高'], [sh, '低'], [30 + sh, '高'], [60 + sh, '低'], [90, '高']] : [[-90, '高'], [sh, '低'], [90, '高']];
    g.font = '700 11px system-ui,"Noto Sans TC",sans-serif'; g.textBaseline = 'middle';
    marks.forEach(([l, s]) => { const x = Math.max(left + 6, Math.min(right - 6, X(clampL(l)))); g.fillStyle = s === '高' ? '#ff9fb8' : '#8fd8f5'; g.fillText(s, x, ground - 9 - (Math.abs(l) > 85 ? 0 : 0)); });
    // subsolar latitude marker
    const xs = X(F.decl / RAD);
    g.fillStyle = '#ffd772'; g.beginPath(); g.arc(xs, top + 2, 4, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,215,114,.5)'; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(xs, top + 6); g.lineTo(xs, ground); g.stroke(); g.setLineDash([]);
  }

  // ------------------------------------------------------------ UI
  const ui = { tilt: $('tilt'), tiltOut: $('tilt-out'), orbit: $('orbit'), orbitOut: $('orbit-out'), orbitPlay: $('orbit-play'), speed: $('orbit-speed'), spinPlay: $('spin-play'), lag: $('lag'), note: $('note') };
  const seasonButtons = [...document.querySelectorAll('.seasons button')];
  const seasonName = d => d < 45 || d >= 315 ? '春分' : d < 135 ? '夏至' : d < 225 ? '秋分' : '冬至';
  function syncUI() {
    ui.tilt.value = String(st.tilt); ui.tiltOut.value = `${st.tilt.toFixed(1)}°`;
    ui.orbit.value = String(Math.round(st.orbitDeg) % 360);          // display only; the state stays continuous
    ui.orbitOut.value = `${seasonName(st.orbitDeg)}附近（${Math.round(st.orbitDeg) % 360}°）`;
    ui.orbitPlay.textContent = st.orbitPlaying ? '⏸ 暫停公轉' : '▶ 播放公轉'; ui.orbitPlay.setAttribute('aria-pressed', String(st.orbitPlaying));
    ui.spinPlay.textContent = st.spinPlaying ? '⏸ 暫停自轉' : '▶ 播放自轉'; ui.spinPlay.setAttribute('aria-pressed', String(st.spinPlaying));
    ui.speed.value = String(st.secPerYear);
    document.querySelectorAll('input[name=mode]').forEach(r => { r.checked = r.value === st.mode; });
    ui.lag.checked = st.lag;
    seasonButtons.forEach(b => { const d = Math.abs(((st.orbitDeg - Number(b.dataset.l)) % 360 + 540) % 360 - 180); b.classList.toggle('is-on', d < 1); });
  }
  function noteText(F) {
    const dd = F.decl / RAD, eps = st.tilt;
    let polar;
    if (eps < 0.25) polar = '地軸垂直於公轉面，全球都沒有極晝或極夜';
    else if (Math.abs(dd) < 0.5) polar = '晨昏線通過南北兩極，全球晝夜幾乎等長';
    else if (dd > 0) polar = `北緯 ${(90 - dd).toFixed(1)}° 以北為極晝、南緯 ${(90 - dd).toFixed(1)}° 以南為極夜`;
    else polar = `北緯 ${(90 + dd).toFixed(1)}° 以北為極夜、南緯 ${(90 + dd).toFixed(1)}° 以南為極晝`;
    const sh = F.shift / RAD;
    const belt = st.mode === 'three'
      ? `氣壓帶與風帶中心偏${sh >= 0 ? '北' : '南'} ${Math.abs(sh).toFixed(1)}°，移動幅度小於直射點${st.lag ? '，而且約落後一個月' : ''}。`
      : '假想地球不自轉時沒有科氏力偏向：地面風由極地高壓直接吹向赤道低壓，每個半球只有一個環流胞。';
    return `直射點在 ${Math.abs(dd).toFixed(1)}°${dd >= 0 ? 'N' : 'S'}（金色虛線）；${polar}。${belt}`;
  }
  function reset() {
    Object.assign(st, DEFAULTS); st.seasonAnim = null; syncUI();
  }
  ui.tilt.addEventListener('input', () => { st.tilt = Number(ui.tilt.value); syncUI(); });
  ui.orbit.addEventListener('input', () => { st.orbitDeg = Number(ui.orbit.value) % 360; st.seasonAnim = null; syncUI(); });
  ui.orbitPlay.addEventListener('click', () => { st.orbitPlaying = !st.orbitPlaying; st.seasonAnim = null; syncUI(); });
  ui.speed.addEventListener('change', () => { st.secPerYear = Number(ui.speed.value); });
  ui.spinPlay.addEventListener('click', () => { st.spinPlaying = !st.spinPlaying; syncUI(); });
  ui.lag.addEventListener('change', () => { st.lag = ui.lag.checked; });
  document.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', () => { if (r.checked) st.mode = r.value; }));
  seasonButtons.forEach(b => b.addEventListener('click', () => {
    const to = Number(b.dataset.l); let delta = ((to - st.orbitDeg) % 360 + 540) % 360 - 180;
    st.orbitPlaying = false; st.seasonAnim = { from: st.orbitDeg, delta, t0: performance.now(), ms: 500 + Math.abs(delta) * 4 }; syncUI();
  }));
  $('reset').addEventListener('click', reset);

  // drag: horizontal = Earth orientation (sigma), vertical = view pitch; never touches orbit or spin state
  let drag = null, lastInput = null;
  ov.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; ov.setPointerCapture(e.pointerId); });
  ov.addEventListener('pointermove', e => {
    if (!drag || drag.id !== e.pointerId) return;
    st.sigma += (e.clientX - drag.x) * 0.008;
    st.pitch = Math.max(-0.7, Math.min(0.7, st.pitch + (e.clientY - drag.y) * 0.005));
    drag.x = e.clientX; drag.y = e.clientY; lastInput = e.timeStamp;
  });
  const endDrag = e => { if (drag && drag.id === e.pointerId) drag = null; };
  ov.addEventListener('pointerup', endDrag); ov.addEventListener('pointercancel', endDrag);

  // ------------------------------------------------------------ loop, metrics, adaptive quality
  const metrics = { intervals: [], work: [], latency: [] };
  const push = (arr, v, max = 900) => { arr.push(v); if (arr.length > max) arr.shift(); };
  let lastT = 0, lastNote = '', adaptChecked = false, startT = 0;
  function frame(t) {
    if (!startT) startT = t;
    const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0;
    if (lastT) push(metrics.intervals, t - lastT);
    lastT = t;
    if (lastInput !== null) { push(metrics.latency, t - lastInput, 300); lastInput = null; }
    const w0 = performance.now();
    layout();
    if (st.spinPlaying && !drag) st.sigma += dt * 0.35;
    if (st.seasonAnim) {
      const k = Math.min(1, (performance.now() - st.seasonAnim.t0) / st.seasonAnim.ms), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      st.orbitDeg = ((st.seasonAnim.from + st.seasonAnim.delta * e) % 360 + 360) % 360;
      if (k >= 1) st.seasonAnim = null;
      syncUI();
    } else if (st.orbitPlaying) {
      st.orbitDeg = (st.orbitDeg + dt * 360 / st.secPerYear) % 360;   // continuous float state
      syncUI();
    }
    const F = frameOf(st), G = geom();
    renderer.render(F, G);
    drawOverlay(F, G, t / 1000);
    drawOrbit(F);
    drawSection(F, t / 1000);
    const txt = noteText(F);
    if (txt !== lastNote) { ui.note.textContent = txt; lastNote = txt; }
    push(metrics.work, performance.now() - w0);
    // adaptive quality after ~2 s: lower the pixel ratio (WebGL) or internal resolution (canvas) if frames are slow
    if (!adaptChecked && t - startT > 2000 && metrics.intervals.length > 30) {
      adaptChecked = true;
      const p90 = pct(metrics.work.slice(-60), 90);
      if (renderer.kind === 'canvas') { if (p90 > 22) renderer.setScale(p90 > 40 ? .55 : .75); }
      else if (p90 > 14 && dprCap > 1) { dprCap = 1; W = 0; }
    }
    requestAnimationFrame(frame);
  }
  const pct = (arr, p) => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))]; };

  renderer = makeGL() || makeCanvasRenderer();
  stage.dataset.renderer = renderer.kind;
  syncUI();
  requestAnimationFrame(frame);

  // test hooks (AIW-005 automated checks)
  window.__winds = {
    state: () => { const F = frameOf(st); return { ...st, seasonAnim: !!st.seasonAnim, declDeg: F.decl / RAD, shiftDeg: F.shift / RAD, n: F.n, renderer: renderer.kind, dprCap, sliderValue: Number(ui.orbit.value) }; },
    set: o => { Object.assign(st, o); st.seasonAnim = null; syncUI(); },
    // screen position (CSS px, relative to the stage) of a lat/lon on the overlay frame, plus whether it is sunlit
    project: (latDeg, lonDeg) => { const F = frameOf(st), G = geom(), P = overlayPoint(F, latDeg * RAD, lonDeg * RAD); const [x, y] = toS(G, P); return { x, y, visible: P[2] > 0, mu: -P[0] }; },
    metrics: () => {
      const iv = metrics.intervals, wk = metrics.work;
      const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
      const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
      return { frames: iv.length, fps: 1000 / mean(iv), intervalMean: mean(iv), intervalSD: sd(iv), p50: pct(iv, 50), p95: pct(iv, 95), p99: pct(iv, 99), max: Math.max(0, ...iv), over33: iv.filter(v => v > 33.4).length / (iv.length || 1), workMean: mean(wk), workP95: pct(wk, 95), latencyMean: mean(metrics.latency), latencyP95: pct(metrics.latency, 95), latencyN: metrics.latency.length };
    },
    resetMetrics: () => { metrics.intervals.length = 0; metrics.work.length = 0; metrics.latency.length = 0; },
  };
})();
