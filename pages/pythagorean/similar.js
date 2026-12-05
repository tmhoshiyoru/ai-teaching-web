/* 畢氏定理探索館｜相似三角形證明（AIW-005-R3）
 * 直角三角形 ABC（∠C = 90°），從 C 向斜邊 AB 作高 CD。
 * △ACD、△CBD 都與 △ABC 相似（且是鏡像相似，所以疊合時要「翻面」）。
 * 由相似得 BD : a = a : c、AD : b = b : c ⇒ a² = c·BD、b² = c·AD ⇒ a² + b² = c(AD + BD) = c²。
 * 模型座標：A = (0,0)、B = (1,0)，斜邊長 1；畫面上的數值以 c = 10 顯示。
 */
(() => {
  'use strict';
  const COL = { a2: '#5aa6dc', b2: '#62bd7d', c2: '#f3b847', alpha: '#7448c4', beta: '#b5481a', ink: '#1f3029', hyp: '#94600a', opp: '#2f6fb6' };
  const FILL = { big: '#f8e5b8', p1: '#cfe9d6', p2: '#cfe3f4' };
  const STEPS = ['原三角形', '作高', '拆開', '疊合', '藍色比例', '綠色比例', '相加'];
  const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  const lerp = (p, q, t) => p + (q - p) * t;
  const angLerp = (p, q, t) => { let d = q - p; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return p + d * t; };

  function geometry(al) {
    const a = Math.sin(al), b = Math.cos(al), d = b * b;
    const A = [0, 0], B = [1, 0], C = [d, a * b], D = [d, 0];
    return { al, a, b, d, A, B, C, D,
      pieces: {
        big: { v: [A, B, C], names: ['A', 'B', 'C'], ang: ['α', 'β', 'R'], anchor: A },
        p1: { v: [A, C, D], names: ['A', 'C', 'D'], ang: ['α', 'β', 'R'], anchor: A },
        p2: { v: [C, B, D], names: ['C', 'B', 'D'], ang: ['α', 'β', 'R'], anchor: C },
        copy: { v: [A, B, C], names: ['A', 'B', 'C'], ang: ['α', 'β', 'R'], anchor: A },
      } };
  }
  // linear part M = [v1 v2][u1 u2]^-1, written as R(rot)·diag(s, s·f)
  function poseFrom(anchor, u1, u2, target, v1, v2) {
    const det = u1[0] * u2[1] - u2[0] * u1[1];
    const inv = [[u2[1] / det, -u2[0] / det], [-u1[1] / det, u1[0] / det]];
    const M = [[v1[0] * inv[0][0] + v2[0] * inv[1][0], v1[0] * inv[0][1] + v2[0] * inv[1][1]], [v1[1] * inv[0][0] + v2[1] * inv[1][0], v1[1] * inv[0][1] + v2[1] * inv[1][1]]];
    const s = Math.hypot(M[0][0], M[1][0]), f = Math.sign(M[0][0] * M[1][1] - M[0][1] * M[1][0]);
    return { ax: anchor[0], ay: anchor[1], tx: target[0], ty: target[1], rot: Math.atan2(M[1][0], M[0][0]), f, s };
  }
  const ident = (anchor, shift = [0, 0]) => ({ ax: anchor[0], ay: anchor[1], tx: anchor[0] + shift[0], ty: anchor[1] + shift[1], rot: 0, f: 1, s: 1 });
  function apply(P, p) {
    const x = (p[0] - P.ax) * P.s, y = (p[1] - P.ay) * P.s * P.f, c = Math.cos(P.rot), s = Math.sin(P.rot);
    return [P.tx + c * x - s * y, P.ty + s * x + c * y];
  }

  // target layout of every step, as a function of the shape
  function layoutFor(step, G) {
    const { a, b, d, al, A, B, C, D } = G, gap = .14;
    const L = { poses: {}, alt: step >= 1 ? 1 : 0, split: step >= 1 ? 1 : 0, copy: step >= 2 && step <= 5 ? 1 : 0, sq: step === 6 ? 1 : 0, dim1: step === 4 ? 1 : 0, dim2: step === 5 ? 1 : 0 };
    L.poses.copy = ident(A);
    if (step <= 1 || step === 6) { L.poses.p1 = ident(A); L.poses.p2 = ident(C); }
    else if (step === 2) { L.poses.p1 = ident(A, [-(d + gap), 0]); L.poses.p2 = ident(C, [1 - d + gap, 0]); }
    else {
      const dirAC = [Math.cos(al), Math.sin(al)];
      // △ACD → A stays, D onto AC, C onto AB (mirror image)
      // steps 4 / 5 put the piece being compared beside the big triangle (same orientation) instead of inside it
      const at1 = step === 5 ? [-b - gap, 0] : A, at2 = step === 4 ? [-a - gap, 0] : A;
      L.poses.p1 = poseFrom(A, [C[0] - A[0], C[1] - A[1]], [D[0] - A[0], D[1] - A[1]], at1, [b, 0], [d * dirAC[0], d * dirAC[1]]);
      // △CBD → C onto A, B onto AB, D onto AC (mirror image)
      L.poses.p2 = poseFrom(C, [B[0] - C[0], B[1] - C[1]], [D[0] - C[0], D[1] - C[1]], at2, [a, 0], [a * b * dirAC[0], a * b * dirAC[1]]);
    }
    return L;
  }

  function createSimilarProof(root) {
    const canvas = root.querySelector('[data-sim-canvas]'), ctx = canvas.getContext('2d');
    const el = n => root.querySelector(`[data-sim="${n}"]`);
    const prevBtn = el('prev'), nextBtn = el('next'), resetBtn = el('reset'), shape = el('shape'), shapeOut = el('shape-out'), caption = el('caption'), stepsEl = el('steps'), eqEl = el('eq');
    let al = 37 * Math.PI / 180, G = geometry(al), step = 0;
    let from = null, t0 = 0, dur = 1, cur = layoutFor(0, G);
    let W = 0, H = 0, dpr = 1, active = true, raf = 0, dirty = true, cam = null, drag = null, lastT = 0;
    const metrics = { intervals: [] };

    STEPS.forEach((name, i) => { const li = document.createElement('li'); const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = name; btn.addEventListener('click', () => go(i)); li.appendChild(btn); stepsEl.appendChild(li); });

    function snapshot() { return JSON.parse(JSON.stringify(cur)); }
    function go(n) {
      n = Math.max(0, Math.min(STEPS.length - 1, n));
      if (n === step && !from) return;
      from = snapshot(); t0 = performance.now(); dur = (n === 3 || step === 3 && n < 3) ? 1500 : 1000; step = n; syncUI(); kick();
    }
    function interp(now) {
      const target = layoutFor(step, G);
      if (!from) { cur = target; return false; }
      const k = Math.min(1, (now - t0) / dur), e = ease(k);
      const out = { poses: {} };
      for (const key of ['alt', 'split', 'copy', 'sq', 'dim1', 'dim2']) out[key] = lerp(from[key], target[key], e);
      for (const key of Object.keys(target.poses)) {
        const p = from.poses[key], q = target.poses[key];
        out.poses[key] = { ax: q.ax, ay: q.ay, tx: lerp(p.tx, q.tx, e), ty: lerp(p.ty, q.ty, e), rot: angLerp(p.rot, q.rot, e), f: lerp(p.f, q.f, e), s: lerp(p.s, q.s, e) };
      }
      cur = out;
      if (k >= 1) { from = null; cur = target; }
      return k < 1;
    }

    // ------------------------------------------------------------ view
    function layout() {
      const r = canvas.getBoundingClientRect(), nd = Math.min(devicePixelRatio || 1, 2);
      if (!r.width || !r.height) return;
      if (Math.abs(r.width - W) < .5 && Math.abs(r.height - H) < .5 && nd === dpr) return;
      W = r.width; H = r.height; dpr = nd; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); cam = null; dirty = true;
    }
    function contentBox() {
      const pts = [];
      const add = (P, v) => v.forEach(p => pts.push(apply(P, p)));
      add(cur.poses.p1, G.pieces.p1.v); add(cur.poses.p2, G.pieces.p2.v);
      if (cur.copy > .02) add(cur.poses.copy, G.pieces.copy.v);
      if (cur.dim1 > .98) pts.splice(0, 3); if (cur.dim2 > .98) pts.splice(cur.dim1 > .98 ? 0 : 3, 3);
      if (step <= 1 || step === 6) pts.push([0, .52], [1, .52]);              // room for the Thales arc
      if (cur.sq > .02) { const { a, b, A, B, C } = G; pts.push([0, -cur.sq], [1, -cur.sq]); squaresOnLegs().forEach(q => q.forEach(p => pts.push([lerp(C[0], p[0], cur.sq), lerp(C[1], p[1], cur.sq)]))); }
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      pts.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
      return { x0, y0, x1, y1 };
    }
    function camTarget() {
      const B = contentBox(), pad = W < 520 ? 34 : 54;
      const k = Math.min((W - 2 * pad) / Math.max(.3, B.x1 - B.x0), (H - 2 * pad) / Math.max(.3, B.y1 - B.y0));
      return { k: Math.min(k, W < 520 ? 560 : 640), cx: (B.x0 + B.x1) / 2, cy: (B.y0 + B.y1) / 2 };
    }
    const sc = (x, y) => [W / 2 + (x - cam.cx) * cam.k, H / 2 - (y - cam.cy) * cam.k];
    function text(t, X, Y, size, color, weight = 700, align = 'center') { ctx.font = `${weight} ${size}px system-ui,"Noto Sans TC","Microsoft JhengHei",sans-serif`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(t, X, Y); }
    function haloText(t, X, Y, size, color, weight = 800) {
      ctx.save(); ctx.font = `${weight} ${size}px system-ui,"Noto Sans TC",sans-serif`; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineJoin = 'round'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.strokeText(t, X, Y); ctx.restore();
      text(t, X, Y, size, color, weight);
    }
    function squaresOnLegs() {
      const { A, B, C } = G;
      const outward = (P, Q) => { const ex = Q[0] - P[0], ey = Q[1] - P[1]; return [[P[0], P[1]], [Q[0], Q[1]], [Q[0] - ey, Q[1] + ex], [P[0] - ey, P[1] + ex]]; };
      return [outward(C, B) /* on a: B→C turned outward */, outward(A, C)];
    }

    // ------------------------------------------------------------ drawing
    function screenVerts(key) { const P = cur.poses[key]; return G.pieces[key].v.map(p => sc(...apply(P, p))); }
    function pathS(v) { ctx.beginPath(); v.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); }
    function angleMarks(v, tags, alphaMul = 1) {
      const minSide = Math.min(...[0, 1, 2].map(i => Math.hypot(v[i][0] - v[(i + 1) % 3][0], v[i][1] - v[(i + 1) % 3][1])));
      for (let i = 0; i < 3; i++) {
        const P = v[i], Q1 = v[(i + 1) % 3], Q2 = v[(i + 2) % 3];
        const a1 = Math.atan2(Q1[1] - P[1], Q1[0] - P[0]), a2 = Math.atan2(Q2[1] - P[1], Q2[0] - P[0]);
        let dlt = a2 - a1; while (dlt > Math.PI) dlt -= 2 * Math.PI; while (dlt < -Math.PI) dlt += 2 * Math.PI;
        if (!tags[i]) continue;
        ctx.save(); ctx.globalAlpha = alphaMul;
        if (tags[i] === 'R') {
          const q = Math.min(14, minSide * .18), u = [Math.cos(a1), Math.sin(a1)], w = [Math.cos(a2), Math.sin(a2)];
          ctx.beginPath(); ctx.moveTo(P[0] + u[0] * q, P[1] + u[1] * q); ctx.lineTo(P[0] + (u[0] + w[0]) * q, P[1] + (u[1] + w[1]) * q); ctx.lineTo(P[0] + w[0] * q, P[1] + w[1] * q);
          ctx.strokeStyle = COL.ink; ctx.lineWidth = 2; ctx.stroke();
        } else {
          const R = Math.max(12, Math.min(30, minSide * .26)), color = tags[i] === 'α' ? COL.alpha : COL.beta;
          ctx.beginPath(); ctx.moveTo(P[0], P[1]); ctx.arc(P[0], P[1], R, a1, a1 + dlt, dlt < 0); ctx.closePath();
          ctx.fillStyle = color + '40'; ctx.fill(); ctx.beginPath(); ctx.arc(P[0], P[1], R, a1, a1 + dlt, dlt < 0); ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke();
          const m = a1 + dlt / 2; haloText(tags[i], P[0] + Math.cos(m) * (R + 12), P[1] + Math.sin(m) * (R + 12), 17, color);
        }
        ctx.restore();
      }
    }
    function vertexNames(v, names, alphaMul = 1) {
      const cx = (v[0][0] + v[1][0] + v[2][0]) / 3, cy = (v[0][1] + v[1][1] + v[2][1]) / 3;
      ctx.save(); ctx.globalAlpha = alphaMul;
      v.forEach((p, i) => { const dx = p[0] - cx, dy = p[1] - cy, L = Math.hypot(dx, dy) || 1; haloText(names[i], p[0] + dx / L * 17, p[1] + dy / L * 17, 17, COL.ink); });
      ctx.restore();
    }
    function sideLabel(v, i, j, t, color, size = 17, bold = false) {
      const cx = (v[0][0] + v[1][0] + v[2][0]) / 3, cy = (v[0][1] + v[1][1] + v[2][1]) / 3;
      const mx = (v[i][0] + v[j][0]) / 2, my = (v[i][1] + v[j][1]) / 2;
      let nx = -(v[j][1] - v[i][1]), ny = v[j][0] - v[i][0]; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
      if (nx * (mx - cx) + ny * (my - cy) < 0) { nx = -nx; ny = -ny; }
      if (bold) { ctx.beginPath(); ctx.moveTo(...v[i]); ctx.lineTo(...v[j]); ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke(); }
      haloText(t, mx + nx * (size * .9 + 4), my + ny * (size * .9 + 4), size, color);
    }
    function drawPiece(key, fill, alphaMul, outline = true) {
      const v = screenVerts(key);
      ctx.save(); ctx.globalAlpha = alphaMul; pathS(v); ctx.fillStyle = fill; ctx.fill();
      if (outline) { ctx.lineWidth = 2.2; ctx.strokeStyle = '#33443c'; ctx.lineJoin = 'round'; ctx.stroke(); }
      ctx.restore(); return v;
    }
    function mix(c1, c2, t) { const p = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)); const x = p(c1), y = p(c2); return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], t))).join(',')})`; }
    function draw() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const L = cur, nested = step >= 3 && step <= 5 && !from;
      const showShape = step <= 1 || step === 6;
      // Thales semicircle + handle (shape can be dragged here)
      if (showShape && !from) {
        const [cx, cy] = sc(.5, 0); ctx.beginPath(); ctx.arc(cx, cy, .5 * cam.k, Math.PI, 2 * Math.PI); ctx.setLineDash([5, 7]); ctx.strokeStyle = 'rgba(60,80,70,.35)'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
      }
      // squares (step 6)
      if (L.sq > .01) {
        const g = L.sq, { A, B, C, D } = G;
        const rectL = [[0, 0], [G.d, 0], [G.d, -g], [0, -g]], rectR = [[G.d, 0], [1, 0], [1, -g], [G.d, -g]];
        ctx.save(); ctx.globalAlpha = Math.min(1, g * 1.3);
        pathS(rectL.map(p => sc(...p))); ctx.fillStyle = COL.b2; ctx.fill(); pathS(rectR.map(p => sc(...p))); ctx.fillStyle = COL.a2; ctx.fill();
        squaresOnLegs().forEach((q, i) => { pathS(q.map(p => sc(lerp(C[0], p[0], g), lerp(C[1], p[1], g)))); ctx.fillStyle = i ? COL.b2 : COL.a2; ctx.fill(); ctx.strokeStyle = '#33443c'; ctx.lineWidth = 2; ctx.stroke(); });
        pathS([[0, 0], [1, 0], [1, -g], [0, -g]].map(p => sc(...p))); ctx.strokeStyle = '#33443c'; ctx.lineWidth = 2; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(...sc(G.d, 0)); ctx.lineTo(...sc(G.d, -g)); ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
        if (g > .9) {
          const big = Math.max(18, Math.min(30, cam.k * .07));
          const lab = (t, x, y, col) => haloText(t, ...sc(x, y), big, col);
          lab('b²', G.d / 2, -.42, '#1f6a37'); lab('a²', (G.d + 1) / 2, -.42, '#1d5e8c');
          if (G.d * cam.k > 70) haloText('c × AD', ...sc(G.d / 2, -.62), 15, '#1f6a37', 700);
          if ((1 - G.d) * cam.k > 70) haloText('c × BD', ...sc((G.d + 1) / 2, -.62), 15, '#1d5e8c', 700);
          const [qa, qb] = squaresOnLegs(), ctr = q => [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2];
          lab('a²', ...ctr(qa), '#1d5e8c'); lab('b²', ...ctr(qb), '#1f6a37');
          // AD / BD under the square
          haloText('AD', ...sc(G.d / 2, -1).map((v, i) => i ? v + 16 : v), 15, COL.ink, 700); haloText('BD', ...sc((G.d + 1) / 2, -1).map((v, i) => i ? v + 16 : v), 15, COL.ink, 700);
        }
        ctx.restore();
      }
      // reference copy of the big triangle
      let vc = null;
      if (L.copy > .01) { vc = drawPiece('copy', FILL.big, L.copy); }
      // the two pieces (split = their own colours; before the altitude they read as one triangle)
      const f1 = mix(FILL.big, FILL.p1, L.split), f2 = mix(FILL.big, FILL.p2, L.split);
      const a1 = 1 - L.dim1, a2 = 1 - L.dim2;
      const order = nested && G.a > G.b ? ['p2', 'p1'] : ['p1', 'p2'];        // bigger piece underneath
      const vs = {};
      order.forEach(k => { vs[k] = drawPiece(k, k === 'p1' ? f1 : f2, (nested || step === 3 ? .88 : 1) * (k === 'p1' ? a1 : a2), L.split > .5 || from); });
      if (L.split <= .5 && !from) { pathS([vs.p1[0], vs.p2[1], vs.p1[1]]); ctx.lineWidth = 2.2; ctx.strokeStyle = '#33443c'; ctx.lineJoin = 'round'; ctx.stroke(); }
      // altitude CD drawing itself (step 1)
      if (L.alt > .01 && (step <= 1 || step === 6)) {
        const [cx, cy] = sc(...G.C), [dx, dy] = sc(...G.D);
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(lerp(cx, dx, L.alt), lerp(cy, dy, L.alt)); ctx.strokeStyle = '#1f3029'; ctx.lineWidth = 2.6; ctx.stroke();
      }
      // marks & labels per step
      const big = [vs.p1[0], vs.p2[1], vs.p1[1]];
      if (!from) {
        if (step === 0) { angleMarks(big, [null, null, 'R']); sideLabel(big, 1, 2, 'a', COL.ink); sideLabel(big, 0, 2, 'b', COL.ink); sideLabel(big, 0, 1, 'c', COL.ink); vertexNames(big, ['A', 'B', 'C']); }
        if (step === 1) { angleMarks(vs.p1, G.pieces.p1.ang); angleMarks(vs.p2, G.pieces.p2.ang); sideLabel(big, 1, 2, 'a', COL.ink); sideLabel(big, 0, 2, 'b', COL.ink); sideLabel(big, 0, 1, 'c', COL.ink); vertexNames(big, ['A', 'B', 'C']); haloText('D', vs.p1[2][0], vs.p1[2][1] + 18, 17, COL.ink); }
        if (step === 2) { angleMarks(vc, G.pieces.copy.ang); angleMarks(vs.p1, G.pieces.p1.ang); angleMarks(vs.p2, G.pieces.p2.ang); vertexNames(vc, G.pieces.copy.names); vertexNames(vs.p1, G.pieces.p1.names); vertexNames(vs.p2, G.pieces.p2.names); }
        if (step === 3) { angleMarks(vc, G.pieces.copy.ang); angleMarks(vs.p1, [null, null, 'R']); angleMarks(vs.p2, [null, null, 'R']); sideLabel(vc, 0, 1, 'c', COL.hyp); sideLabel(vs.p1, 0, 1, 'b', '#1f6a37'); sideLabel(vs.p2, 0, 1, 'a', '#1d5e8c'); }
        if (step === 4) {
          angleMarks(vc, G.pieces.copy.ang, .6); angleMarks(vs.p2, G.pieces.p2.ang, .6);
          sideLabel(vc, 0, 1, 'c', COL.hyp, 18, true); sideLabel(vc, 1, 2, 'a', COL.opp, 18, true);
          sideLabel(vs.p2, 0, 1, 'a', COL.hyp, 18, true); sideLabel(vs.p2, 1, 2, 'BD', COL.opp, 17, true);
        }
        if (step === 5) {
          angleMarks(vc, G.pieces.copy.ang, .6); angleMarks(vs.p1, G.pieces.p1.ang, .6);
          sideLabel(vc, 0, 1, 'c', COL.hyp, 18, true); sideLabel(vc, 0, 2, 'b', COL.opp, 18, true);
          sideLabel(vs.p1, 0, 1, 'b', COL.hyp, 18, true); sideLabel(vs.p1, 0, 2, 'AD', COL.opp, 17, true);
        }
        if (step === 6) { sideLabel(big, 1, 2, 'a', COL.ink); sideLabel(big, 0, 2, 'b', COL.ink); vertexNames(big, ['A', 'B', 'C']); }
      }
      // handle on C
      if (showShape && !from) { const [x, y] = sc(...G.C); ctx.beginPath(); ctx.arc(x, y, drag ? 11 : 9, 0, Math.PI * 2); ctx.fillStyle = '#2f6b4f'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke(); }
      dirty = false;
    }

    // ------------------------------------------------------------ loop
    function tick(t) {
      raf = 0; if (!active) return;
      layout();
      if (lastT) { metrics.intervals.push(t - lastT); if (metrics.intervals.length > 600) metrics.intervals.shift(); }
      const dt = lastT ? Math.min(.05, (t - lastT) / 1000) : 1 / 60;
      const animating = interp(t);
      const T = camTarget();
      if (!cam) cam = T;
      else { const k = 1 - Math.exp(-dt * 7); cam = { k: lerp(cam.k, T.k, k), cx: lerp(cam.cx, T.cx, k), cy: lerp(cam.cy, T.cy, k) }; }
      const camMoving = Math.abs(cam.k - T.k) / T.k > .002 || Math.abs(cam.cx - T.cx) * cam.k > .5 || Math.abs(cam.cy - T.cy) * cam.k > .5;
      draw();
      if (animating || camMoving || drag) { lastT = t; raf = requestAnimationFrame(tick); } else lastT = 0;
    }
    const kick = () => { dirty = true; if (!raf && active) raf = requestAnimationFrame(tick); };

    // ------------------------------------------------------------ text
    const num = v => (Math.round(v * 100) / 100).toFixed(2);
    function syncUI() {
      const { a, b, d } = G, C10 = 10, A10 = a * 10, B10 = b * 10, AD = d * 10, BD = (1 - d) * 10;
      const caps = [
        '直角三角形 ABC，∠C 是直角。拖曳 C 點或滑桿可以改變形狀。',
        '從直角頂點 C 向斜邊作高 CD，大三角形被分成兩塊。注意每一塊的角：α、β 和直角。',
        '拆成兩塊，旁邊再放一個原本的大三角形。三個三角形的角，有什麼共同點？',
        '把兩塊「翻面」再旋轉，疊到大三角形的 α 角上：每個角都對齊了。三個三角形形狀相同（相似），只是大小不同。',
        '藍色 △CBD 和大三角形相似。對應邊：斜邊 a ↔ c（橘），α 的對邊 BD ↔ a（藍）。',
        '綠色 △ACD 和大三角形相似。對應邊：斜邊 b ↔ c（橘），α 旁的直角邊 AD ↔ b（藍）。',
        '放回原位：D 把斜邊分成 AD 和 BD。把兩個結果相加。',
      ];
      caption.textContent = caps[step];
      const eq = [
        '', '', '', '',
        `<div class="eq-row">BD : a = a : c</div><div class="eq-final">a² = c × BD</div><div class="eq-check">${num(A10)}² = ${num(A10 * A10)}；${C10} × ${num(BD)} = ${num(C10 * BD)}</div>`,
        `<div class="eq-row">AD : b = b : c</div><div class="eq-final">b² = c × AD</div><div class="eq-check">${num(B10)}² = ${num(B10 * B10)}；${C10} × ${num(AD)} = ${num(C10 * AD)}</div>`,
        `<div class="eq-row">a² + b² = c × BD + c × AD</div><div class="eq-row">= c × (BD + AD) = c × c</div><div class="eq-final">a² + b² = c²</div><div class="eq-check">${num(A10 * A10)} + ${num(B10 * B10)} = ${num(A10 * A10 + B10 * B10)} = ${C10}²</div>`,
      ][step];
      eqEl.innerHTML = eq; eqEl.hidden = !eq;
      [...stepsEl.children].forEach((li, k) => { li.classList.toggle('is-current', k === step); li.classList.toggle('is-done', k < step); li.firstChild.setAttribute('aria-current', k === step ? 'step' : 'false'); });
      prevBtn.disabled = step === 0; nextBtn.disabled = step === STEPS.length - 1;
      nextBtn.textContent = step === STEPS.length - 1 ? '完成' : `下一步：${STEPS[step + 1]} ▶`;
      shapeOut.textContent = `∠A = ${Math.round(al * 180 / Math.PI)}°（c = 10，a ≈ ${num(A10)}，b ≈ ${num(B10)}）`;
      canvas.style.cursor = step <= 1 || step === 6 ? '' : 'default';
      kick();
    }
    function setAngle(deg) {
      deg = Math.max(15, Math.min(75, deg)); al = deg * Math.PI / 180; G = geometry(al); shape.value = String(Math.round(deg)); syncUI();
    }
    prevBtn.addEventListener('click', () => go(step - 1));
    nextBtn.addEventListener('click', () => go(step + 1));
    resetBtn.addEventListener('click', () => { from = null; step = 0; setAngle(37); cur = layoutFor(0, G); cam = null; syncUI(); });
    shape.addEventListener('input', () => setAngle(Number(shape.value)));

    // drag C along the Thales semicircle (when the triangle is shown whole)
    const toModel = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left - W / 2) / cam.k + cam.cx, -(e.clientY - r.top - H / 2) / cam.k + cam.cy]; };
    canvas.addEventListener('pointerdown', e => {
      if (!cam || !(step <= 1 || step === 6) || from) return;
      const [x, y] = toModel(e), [cx, cy] = G.C;
      if (Math.hypot(x - cx, y - cy) * cam.k > 34) return;
      drag = { id: e.pointerId }; canvas.setPointerCapture(e.pointerId); e.preventDefault(); kick();
    });
    canvas.addEventListener('pointermove', e => {
      if (!cam) return;
      if (!drag || drag.id !== e.pointerId) {
        if (step <= 1 || step === 6) { const [x, y] = toModel(e); canvas.style.cursor = Math.hypot(x - G.C[0], y - G.C[1]) * cam.k < 34 ? 'grab' : 'default'; }
        return;
      }
      const [x, y] = toModel(e); setAngle(Math.atan2(Math.max(.01, y), x) * 180 / Math.PI); metrics.lastInput = e.timeStamp;
    });
    const end = e => { if (drag && drag.id === e.pointerId) { drag = null; kick(); } };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    new ResizeObserver(() => { layout(); kick(); }).observe(canvas);

    setAngle(37);
    return {
      setActive(v) { active = v; if (v) { W = 0; kick(); } },
      go, setAngle, reset: () => resetBtn.click(),
      state: () => ({ step, animating: !!from, alphaDeg: al * 180 / Math.PI, a: G.a, b: G.b, AD: G.d, BD: 1 - G.d, C: G.C, D: G.D,
        pieces: Object.fromEntries(['p1', 'p2', 'copy'].map(k => [k, G.pieces[k].v.map(p => apply(cur.poses[k], p))])) }),
      handleScreen() { const r = canvas.getBoundingClientRect(), [x, y] = sc(...G.C); return { x: r.left + x, y: r.top + y }; },
      metrics: () => { const iv = metrics.intervals; const s = [...iv].sort((p, q) => p - q); const mean = iv.reduce((p, q) => p + q, 0) / (iv.length || 1); return { frames: iv.length, fps: 1000 / mean, p95: s[Math.floor(s.length * .95)] || 0, max: s[s.length - 1] || 0 }; },
      resetMetrics() { metrics.intervals.length = 0; },
    };
  }
  window.createSimilarProof = createSimilarProof;
})();
