/* 畢氏定理探索館｜面積重排證明（AIW-005-R3）
 * 邊長 a+b 的正方形框內放四個全等直角三角形（直角邊 a、b，斜邊 c）。
 * 排列一：三角形放在四個角 → 中間剩下邊長 c 的正方形（c²）。
 * 排列二：三角形兩兩拼成長方形 → 剩下邊長 a、b 的兩個正方形（a² + b²）。
 * 兩種排列之間，每個三角形都「只平移、不旋轉」，所以重排動畫能完整呈現同一批三角形的移動。
 */
(() => {
  'use strict';
  const COL = { a2: '#5aa6dc', b2: '#62bd7d', c2: '#f3b847', alpha: '#7448c4', beta: '#b5481a', ink: '#1f3029', frame: '#26372f' };
  const TRI_FILL = ['#d9d2ee', '#f0d6e2', '#d3dfec', '#e8dcc6'];
  const S = 10;                                    // a + b, the frame side
  const ORDER_AB = [3, 2, 0], ORDER_BA = [0, 2, 3]; // move order that avoids needless crossings (triangle 1 never moves)
  const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  const rot = (k, x, y) => [[x, y], [-y, x], [-x, -y], [y, -x]][k];

  function createRearrangeProof(root) {
    const canvas = root.querySelector('[data-ra-canvas]'), ctx = canvas.getContext('2d');
    const el = n => root.querySelector(`[data-ra="${n}"]`);
    const playBtn = el('play'), resetBtn = el('reset'), ratio = el('ratio'), ratioOut = el('ratio-out'), nextBtn = el('next'), caption = el('caption'), stepsEl = el('steps'), eqEl = el('eq');
    let a = 3, b = 7, c = Math.hypot(a, b);
    let W = 0, H = 0, dpr = 1, active = true, raf = 0, dirty = true;
    let step = 0, compare = false;
    // each triangle: rotation k (fixed) and the current position of its right-angle vertex
    const tris = [0, 1, 2, 3].map(k => ({ k, x: 0, y: 0, anim: null }));
    let drag = null, playing = false, queue = [];
    const metrics = { intervals: [], last: 0 };

    const slotsA = () => [[0, 0], [S, 0], [S, S], [0, S]];
    const slotsB = () => [[0, a], [S, 0], [a, S], [a, a]];
    const verts = t => { const p = [[0, 0], [a, 0], [0, b]]; return p.map(([x, y]) => { const [rx, ry] = rot(t.k, x, y); return [t.x + rx, t.y + ry]; }); };
    const at = (t, p) => Math.hypot(t.x - p[0], t.y - p[1]) < 1e-6;
    function arrangement() {
      const A = slotsA(), B = slotsB();
      if (tris.every((t, i) => !t.anim && at(t, A[i]))) return 'A';
      if (tris.every((t, i) => !t.anim && at(t, B[i]))) return 'B';
      return 'mixed';
    }
    function place(which) { const P = which === 'A' ? slotsA() : slotsB(); tris.forEach((t, i) => { t.x = P[i][0]; t.y = P[i][1]; t.anim = null; }); }

    // ------------------------------------------------------------ view
    function layout() {
      const r = canvas.getBoundingClientRect(), nd = Math.min(devicePixelRatio || 1, 2);
      if (!r.width || !r.height) return;
      if (Math.abs(r.width - W) < .5 && Math.abs(r.height - H) < .5 && nd === dpr) return;
      W = r.width; H = r.height; dpr = nd; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); dirty = true;
    }
    function frames() {
      const pad = W < 520 ? 34 : 50;
      if (!compare) { const k = Math.min(W - 2 * pad, H - 2 * pad - 10) / S; return [{ k, ox: (W - k * S) / 2, oy: (H + k * S) / 2 + 4 }]; }
      const wide = W > H * 1.15;
      if (wide) { const k = Math.min((W - 3 * pad - 30) / 2, H - 2 * pad - 50) / S, gap = W - 2 * k * S; return [{ k, ox: gap / 3, oy: (H + k * S) / 2 - 12 }, { k, ox: 2 * gap / 3 + k * S, oy: (H + k * S) / 2 - 12 }]; }
      // stacked: frame, its caption (2 lines), '=', frame, caption
      const capH = 52, eqH = 34, k = Math.min(W - 2 * pad, (H - 24 - 2 * capH - eqH) / 2) / S, used = 2 * k * S + 2 * capH + eqH, top = (H - used) / 2;
      const oy1 = top + k * S, oy2 = oy1 + capH + eqH + k * S;
      return [{ k, ox: (W - k * S) / 2, oy: oy1, eqY: oy1 + capH + eqH / 2 }, { k, ox: (W - k * S) / 2, oy: oy2 }];
    }
    const sc = (F, x, y) => [F.ox + x * F.k, F.oy - y * F.k];
    function poly(F, pts) { ctx.beginPath(); pts.forEach(([x, y], i) => { const [X, Y] = sc(F, x, y); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }); ctx.closePath(); }
    function text(t, X, Y, size, color, weight = 700) { ctx.font = `${weight} ${size}px system-ui,"Noto Sans TC","Microsoft JhengHei",sans-serif`; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, X, Y); }
    function areaLabel(F, t, x, y, color, minSide) {
      const size = Math.max(16, Math.min(30, minSide * F.k * .34));
      const [X, Y] = sc(F, x, y);
      ctx.save(); ctx.font = `800 ${size}px system-ui,sans-serif`; const w = ctx.measureText(t).width + 14;
      ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.beginPath(); ctx.roundRect(X - w / 2, Y - size * .7, w, size * 1.4, 8); ctx.fill();
      ctx.restore(); text(t, X, Y + 1, size, color === COL.c2 ? '#8a5a00' : color === COL.a2 ? '#1d5e8c' : '#1f6a37', 800);
    }
    function sideLabels(F, v) {
      if (F.k < 21) return;                              // frame too small: side letters would only clutter
      const size = Math.max(14, Math.min(19, F.k * .62)), cx = (v[0][0] + v[1][0] + v[2][0]) / 3, cy = (v[0][1] + v[1][1] + v[2][1]) / 3;
      [[0, 1, 'a'], [0, 2, 'b'], [1, 2, 'c']].forEach(([i, j, s]) => {
        const mx = (v[i][0] + v[j][0]) / 2, my = (v[i][1] + v[j][1]) / 2, len = Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1]);
        if (len * F.k < 26) return;
        const d = Math.hypot(cx - mx, cy - my) || 1, pull = Math.min(.42, (size * .95 / F.k) / d);
        const [X, Y] = sc(F, mx + (cx - mx) * pull, my + (cy - my) * pull);
        text(s, X, Y, size, '#2a3b33', 700);
      });
    }
    function drawFrame(F, which, live) {
      const A = which === 'A';
      // remaining area underneath
      poly(F, [[0, 0], [S, 0], [S, S], [0, S]]); ctx.fillStyle = '#fffdf7'; ctx.fill();
      const arr = live ? arrangement() : which;
      const showA = arr === 'A' && (step >= 1 || !live), showB = arr === 'B' && (step >= 2 || !live);
      if (showA) { poly(F, [[a, 0], [S, a], [b, S], [0, b]]); ctx.fillStyle = COL.c2; ctx.fill(); }
      if (showB) { poly(F, [[0, 0], [a, 0], [a, a], [0, a]]); ctx.fillStyle = COL.a2; ctx.fill(); poly(F, [[a, a], [S, a], [S, S], [a, S]]); ctx.fillStyle = COL.b2; ctx.fill(); }
      // triangles (moving / dragged one last)
      const list = live ? tris.map((t, i) => ({ t, i, v: verts(t) })) : (A ? slotsA() : slotsB()).map((p, i) => ({ t: { k: i, x: p[0], y: p[1] }, i, v: verts({ k: i, x: p[0], y: p[1] }) }));
      const top = live ? list.filter(o => o.t.anim || (drag && drag.i === o.i)) : [];
      list.filter(o => !top.includes(o)).concat(top).forEach(o => {
        const lifted = top.includes(o);
        ctx.save();
        if (lifted) { ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 5; }
        poly(F, o.v); ctx.fillStyle = TRI_FILL[o.i]; ctx.globalAlpha = lifted ? .93 : 1; ctx.fill(); ctx.restore();
        poly(F, o.v); ctx.lineWidth = 2; ctx.strokeStyle = '#3d4f46'; ctx.lineJoin = 'round'; ctx.stroke();
        sideLabels(F, o.v);
        const [X, Y] = sc(F, (o.v[0][0] * 1.4 + o.v[1][0] + o.v[2][0]) / 3.4, (o.v[0][1] * 1.4 + o.v[1][1] + o.v[2][1]) / 3.4);
        if (Math.min(a, b) * F.k > 46) { ctx.beginPath(); ctx.arc(X, Y, Math.max(10, F.k * .38), 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fill(); text(String(o.i + 1), X, Y + 1, Math.max(13, F.k * .44), '#45365f', 800); }
      });
      if (showA) areaLabel(F, 'c²', S / 2, S / 2, COL.c2, c * .7);
      else if (arr === 'A' && live && step === 0) areaLabel(F, '?', S / 2, S / 2, COL.c2, c * .7);
      if (showB) { areaLabel(F, 'a²', a / 2, a / 2, COL.a2, a); areaLabel(F, 'b²', a + b / 2, a + b / 2, COL.b2, b); }
      // right-angle reasoning at one corner of the inner square (step 1)
      if (live && step === 1 && arr === 'A') angleMarks(F);
      poly(F, [[0, 0], [S, 0], [S, S], [0, S]]); ctx.lineWidth = 3.5; ctx.strokeStyle = COL.frame; ctx.stroke();
    }
    function angleMarks(F) {
      const P = [a, 0], r = Math.min(.95, a * .4, b * .4), [X, Y] = sc(F, P[0], P[1]), R = r * F.k;
      const ang = (x, y) => Math.atan2(-(y - P[1]), x - P[0]);       // screen angle
      const dirL = Math.PI, dirUL = ang(0, b), dirUR = ang(S, a), dirR = 0;
      const arc = (from, to, color, label) => {
        let d = to - from; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;   // always the short way round
        ctx.beginPath(); ctx.moveTo(X, Y); ctx.arc(X, Y, R, from, from + d, d < 0); ctx.closePath();
        ctx.fillStyle = color + '55'; ctx.fill(); ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke();
        const m = from + d / 2; text(label, X + Math.cos(m) * (R + 13), Y + Math.sin(m) * (R + 13), 17, color, 800);
      };
      arc(dirUL, dirL, COL.beta, 'β'); arc(dirR, dirUR, COL.alpha, 'α');
      // right angle of the inner square
      const q = Math.min(R * .55, 16), u1 = [Math.cos(dirUL), Math.sin(dirUL)], u2 = [Math.cos(dirUR), Math.sin(dirUR)];
      ctx.beginPath(); ctx.moveTo(X + u1[0] * q, Y + u1[1] * q); ctx.lineTo(X + (u1[0] + u2[0]) * q, Y + (u1[1] + u2[1]) * q); ctx.lineTo(X + u2[0] * q, Y + u2[1] * q);
      ctx.strokeStyle = COL.ink; ctx.lineWidth = 2; ctx.stroke();
    }
    function draw() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const F = frames();
      if (!compare) { drawFrame(F[0], null, true); }
      else {
        drawFrame(F[0], 'A', false); drawFrame(F[1], 'B', false);
        const lab = (Fr, t1, t2) => { const [X, Y] = sc(Fr, S / 2, 0); text(t1, X, Y + 22, 15, '#5d6f66', 700); text(t2, X, Y + 44, 17, COL.ink, 800); };
        lab(F[0], '排列一', '剩下：c²'); lab(F[1], '排列二', '剩下：a² + b²');
        const wide = F[1].ox > F[0].ox + 1;
        const [X, Y] = wide ? [(F[0].ox + S * F[0].k + F[1].ox) / 2, F[0].oy - S * F[0].k / 2] : [W / 2, F[0].eqY];
        text('=', X, Y, 34, COL.ink, 800);
      }
      dirty = false;
    }

    // ------------------------------------------------------------ animation
    function moveTo(i, p, ms, delay = 0) {
      const t = tris[i]; const now = performance.now();
      if (Math.hypot(t.x - p[0], t.y - p[1]) < 1e-9) { t.x = p[0]; t.y = p[1]; t.anim = null; return; }
      t.anim = { fx: t.x, fy: t.y, tx: p[0], ty: p[1], t0: now + delay, ms };
    }
    function play() {
      if (compare) return;
      if (step === 0) step = 1;
      const toB = arrangement() !== 'B';
      const P = toB ? slotsB() : slotsA();
      (toB ? ORDER_AB : ORDER_BA).forEach((i, n) => moveTo(i, P[i], 1000, n * 650));
      moveTo(1, P[1], 400);
      playing = true; kick(); syncUI();
    }
    function tick(t) {
      raf = 0;
      if (!active) return;
      layout();
      if (metrics.last) { metrics.intervals.push(t - metrics.last); if (metrics.intervals.length > 600) metrics.intervals.shift(); }
      let moving = false;
      for (const tr of tris) {
        if (!tr.anim) continue;
        const k = Math.max(0, Math.min(1, (t - tr.anim.t0) / tr.anim.ms)), e = ease(k);
        tr.x = tr.anim.fx + (tr.anim.tx - tr.anim.fx) * e; tr.y = tr.anim.fy + (tr.anim.ty - tr.anim.fy) * e;
        if (k >= 1) { tr.x = tr.anim.tx; tr.y = tr.anim.ty; tr.anim = null; } else moving = true;
        dirty = true;
      }
      if (!moving && playing) { playing = false; onSettled(); }
      if (dirty) draw();
      if (moving || drag) { metrics.last = t; raf = requestAnimationFrame(tick); } else metrics.last = 0;
    }
    const kick = () => { dirty = true; if (!raf && active) raf = requestAnimationFrame(tick); };
    function onSettled() {
      const arr = arrangement();
      if (arr === 'B' && step === 1) step = 2;
      syncUI();
    }

    // ------------------------------------------------------------ text & steps
    const CAPTIONS = [
      () => '四個一模一樣的直角三角形，放在邊長 a + b 的正方形框裡。中間空出的「?」是什麼形狀？',
      () => '中間是邊長 c 的正方形：每個角都等於 180° − (α + β) = 90°，面積是 c²。現在按「播放重排」，或直接拖曳三角形。',
      () => '同樣四個三角形只是平移，外框也沒變；空白變成邊長 a 和 b 的兩個正方形：a² + b²。',
      () => '外框面積都是 (a + b)²，都放了同樣四個三角形，所以剩下的面積一定相等。',
    ];
    function syncUI() {
      const arr = arrangement();
      caption.textContent = step === 1 && arr === 'mixed' && !playing ? '三角形還沒排好。繼續拖曳，或按「播放重排」讓它們自動就位。' : CAPTIONS[step]();
      [...stepsEl.children].forEach((li, k) => { li.classList.toggle('is-current', k === step); li.classList.toggle('is-done', k < step); });
      nextBtn.hidden = step === 3 || (step === 1);
      nextBtn.textContent = step === 0 ? '看答案' : '為什麼相等？';
      playBtn.disabled = compare; root.classList.toggle('ra-compare', compare);
      playBtn.textContent = arr === 'B' ? '▶ 排回排列一' : '▶ 播放重排';
      eqEl.hidden = step !== 3;
      if (step === 3) {
        const f = v => (Math.round(v * 100) / 100).toString();
        eqEl.innerHTML = `<div class="eq-row">排列一：<b class="tc">c²</b> = (a + b)² − 4 × ½ab</div>`
          + `<div class="eq-row">排列二：<b class="ta">a²</b> + <b class="tb">b²</b> = (a + b)² − 4 × ½ab</div>`
          + `<div class="eq-final">c² = a² + b²</div>`
          + `<div class="eq-check">目前的三角形：c² = ${f(c * c)}，a² + b² = ${f(a * a)} + ${f(b * b)} = ${f(a * a + b * b)}</div>`;
      }
      ratioOut.textContent = `a = ${f1(a)}、b = ${f1(b)}、c ≈ ${c.toFixed(2)}`;
      kick();
    }
    const f1 = v => (Math.round(v * 10) / 10).toString();
    nextBtn.addEventListener('click', () => {
      if (step === 0) { if (arrangement() !== 'A') { tris.forEach((t, i) => moveTo(i, slotsA()[i], 500)); playing = true; } step = 1; }
      else if (step === 2) { step = 3; compare = true; }
      syncUI();
    });
    playBtn.addEventListener('click', play);
    function reset() { step = 0; compare = false; drag = null; playing = false; place('A'); syncUI(); }
    resetBtn.addEventListener('click', reset);
    ratio.addEventListener('input', () => {
      const arr = arrangement();
      a = Number(ratio.value) / 2; b = S - a; c = Math.hypot(a, b);
      place(arr === 'B' ? 'B' : 'A');                  // a shape change re-seats the triangles in their slots
      syncUI();
    });

    // ------------------------------------------------------------ dragging
    function toModel(e) { const r = canvas.getBoundingClientRect(), F = frames()[0]; return [(e.clientX - r.left - F.ox) / F.k, (F.oy - (e.clientY - r.top)) / F.k]; }
    function inside(v, x, y) {
      const s = (p, q) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
      const d1 = s(v[0], v[1]), d2 = s(v[1], v[2]), d3 = s(v[2], v[0]);
      return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
    }
    canvas.addEventListener('pointerdown', e => {
      if (compare) return;
      const [x, y] = toModel(e);
      for (let i = 3; i >= 0; i--) {
        const t = tris[i]; if (t.anim) continue;
        if (inside(verts(t), x, y)) {
          drag = { i, id: e.pointerId, dx: t.x - x, dy: t.y - y, moved: false };
          canvas.setPointerCapture(e.pointerId); canvas.classList.add('is-dragging');
          if (step === 0) step = 1;
          syncUI(); kick(); e.preventDefault(); return;
        }
      }
    });
    canvas.addEventListener('pointermove', e => {
      if (!drag || drag.id !== e.pointerId) { if (!compare) { const [x, y] = toModel(e); canvas.style.cursor = tris.some(t => inside(verts(t), x, y)) ? 'grab' : 'default'; } return; }
      const [x, y] = toModel(e), t = tris[drag.i];
      t.x = Math.max(-2, Math.min(S + 2, x + drag.dx)); t.y = Math.max(-2, Math.min(S + 2, y + drag.dy)); drag.moved = true;
      metrics.lastInput = e.timeStamp; kick();
    });
    const endDrag = e => {
      if (!drag || drag.id !== e.pointerId) return;
      const i = drag.i, t = tris[i], A = slotsA()[i], B = slotsB()[i];
      const dA = Math.hypot(t.x - A[0], t.y - A[1]), dB = Math.hypot(t.x - B[0], t.y - B[1]);
      drag = null; canvas.classList.remove('is-dragging');
      moveTo(i, dA <= dB ? A : B, 320); playing = true; kick();
    };
    canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
    new ResizeObserver(() => { layout(); kick(); }).observe(canvas);

    ratio.value = String(a * 2);
    reset();
    return {
      setActive(v) { active = v; if (v) { W = 0; kick(); } },
      play, reset, next: () => nextBtn.click(),
      setA(v) { ratio.value = String(v * 2); ratio.dispatchEvent(new Event('input')); },
      state: () => ({ a, b, c, step, compare, arrangement: arrangement(), animating: tris.some(t => t.anim) || !!drag, triangles: tris.map(t => verts(t)), frame: S }),
      // screen position of a triangle's centroid (for automated drag tests)
      screenOf(i) { const r = canvas.getBoundingClientRect(), F = frames()[0], v = verts(tris[i]); const cx = (v[0][0] + v[1][0] + v[2][0]) / 3, cy = (v[0][1] + v[1][1] + v[2][1]) / 3; const [X, Y] = sc(F, cx, cy); return { x: r.left + X, y: r.top + Y }; },
      slotScreen(i, which) { const r = canvas.getBoundingClientRect(), F = frames()[0], p = (which === 'A' ? slotsA() : slotsB())[i]; const v = verts({ k: i, x: p[0], y: p[1] }); const cx = (v[0][0] + v[1][0] + v[2][0]) / 3, cy = (v[0][1] + v[1][1] + v[2][1]) / 3; const [X, Y] = sc(F, cx, cy); return { x: r.left + X, y: r.top + Y }; },
      metrics: () => { const iv = metrics.intervals; const s = [...iv].sort((p, q) => p - q); const mean = iv.reduce((p, q) => p + q, 0) / (iv.length || 1); return { frames: iv.length, fps: 1000 / mean, p95: s[Math.floor(s.length * .95)] || 0, max: s[s.length - 1] || 0 }; },
      resetMetrics() { metrics.intervals.length = 0; },
    };
  }
  window.createRearrangeProof = createRearrangeProof;
})();
