/* 畢氏定理探索館｜水流實驗（AIW-005-R4 候選版：R3 物理不變，僅精修視覺）
 * 混合式模型：流動過程以 FLIP 粒子流體在「容器座標系」中計算；水靜止後淡入以多邊形精確計算的靜水面。
 * - 畫質分級：網格解析度分 4 級，載入時實測模擬耗時自動選擇；執行中若持續掉幀再降低迭代次數。
 * - 畫面水量：每幀調整等值線門檻，使畫出的水面積恆等於 a²+b²（粒子壓縮不會讓水看起來變少）。
 * - 閘門：閘板由斜邊端收回到直角頂點（緩動 0.8 秒）；關閘時各區的水原地保留，不會瞬移。
 */
(() => {
  'use strict';
  const TRIPLES = [[3, 4, 5], [5, 12, 13], [8, 15, 17], [7, 24, 25]];
  const TIERS = [52, 42, 34, 27];               // grid cells along the hypotenuse length c
  const add = (p, q) => ({ x: p.x + q.x, y: p.y + q.y });
  const polygonArea = poly => { let s = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; s += p.x * q.y - q.x * p.y; } return Math.abs(s) / 2; };
  function insidePoly(poly, x, y) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const p = poly[i], q = poly[j]; if ((p.y > y) !== (q.y > y) && x < (q.x - p.x) * (y - p.y) / (q.y - p.y) + p.x) c = !c; } return c; }
  const heightAt = (x, y, ang) => x * Math.sin(ang) + y * Math.cos(ang);
  function clipBelow(poly, level, ang) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], hp = heightAt(p.x, p.y, ang), hq = heightAt(q.x, q.y, ang);
      const pIn = hp <= level, qIn = hq <= level;
      if (pIn) out.push(p);
      if (pIn !== qIn) { const t = (level - hp) / (hq - hp); out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); }
    }
    return out;
  }
  function solveLevel(polys, ang, want) {
    const hs = polys.flatMap(r => r.map(p => heightAt(p.x, p.y, ang)));
    let lo = Math.min(...hs), hi = Math.max(...hs);
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; const ar = polys.reduce((s, r) => s + polygonArea(clipBelow(r, m, ang)), 0); if (ar < want) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }
  function makeGeometry(a, b) {
    const A = { x: 0, y: 0 }, B = { x: a, y: 0 }, C = { x: 0, y: b }, out = { x: b, y: a };
    const D = add(B, out), E = add(C, out);
    const outline = [A, { x: 0, y: -a }, { x: a, y: -a }, B, D, E, C, { x: -b, y: b }, { x: -b, y: 0 }];
    const xs = outline.map(p => p.x), ys = outline.map(p => p.y);
    const pivot = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    return {
      A, B, C, D, E, outline, pivot,
      legA: [A, B, { x: a, y: -a }, { x: 0, y: -a }], legB: [A, C, { x: -b, y: b }, { x: -b, y: 0 }],
      hyp: [C, B, D, E], main: [A, B, D, E, C], triangle: [A, B, C],
      radius: Math.max(...outline.map(p => Math.hypot(p.x - pivot.x, p.y - pivot.y))),
    };
  }

  function createFluidLab(root) {
    const canvas = root.querySelector('[data-fluid-canvas]'), ctx = canvas.getContext('2d');
    const el = name => root.querySelector(`[data-fluid="${name}"]`);
    const gateBtn = el('gate'), tipBtn = el('tip'), resetBtn = el('reset'), angleOut = el('angle'), noteEl = el('note'), stepsEl = el('steps'), statsEl = el('stats'), triplesEl = el('triples');
    const params = new URLSearchParams(location.search);
    const DEBUG = params.has('debug'), NO_BUBBLE = params.has('nobubble');
    const coarse = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
    const SIM_BUDGET = coarse ? 13 : 11;          // ms of simulation per frame we allow
    let forcedTier = params.has('q') ? Math.max(0, Math.min(3, Number(params.get('q')))) : null;

    let dims, geo, sim, tier = forcedTier ?? (coarse ? 2 : 1);
    let angle = 0, lastAngle = 0, angVel = 0, angAcc = 0;
    let gateTarget = 1, gateLin = 1, gateP = 1;
    let exactAlpha = 1, exactTarget = 1, exact = null, asleep = true, idle = 0, settleClock = 0;
    let held = null, tipAnim = null, drag = null, lastInput = null, dirty = true, interacted = false;
    let W = 0, H = 0, dpr = 1, lastT = 0, active = true, everOpened = false;
    const metrics = { intervals: [], work: [], sim: [], latency: [] };
    // preallocated scratch buffers: no per-frame allocations in the hot paths (avoids GC pauses on phones)
    const scratch = { xs: new Float64Array(8), ys: new Float64Array(8), cx: new Float64Array(4), cy: new Float64Array(4), cf: new Float64Array(4), bins: new Uint32Array(150), recent: new Float64Array(30) };
    const push = (arr, v, max = 900) => { arr.push(v); if (arr.length > max) arr.shift(); };

    // ---------------------------------------------------------- simulation setup
    function createSim(a, b, c, N) {
      const h = c / N;
      const ix = Math.ceil(b / h) + 1, jy = Math.ceil(a / h) + 1;       // grid origin chosen so that A = (0,0) is a grid node
      const ox = -ix * h, oy = -jy * h;
      const nx = ix + Math.ceil((a + b) / h) + 2, ny = jy + Math.ceil((a + b) / h) + 2;
      const S = ny + 1, Ncell = (nx + 1) * (ny + 1);
      const s = new Float32Array(Ncell);
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) if (insidePoly(geo.outline, ox + (i + .5) * h, oy + (j + .5) * h)) s[i * S + j] = 1;
      const r = 0.3 * h, px = [], py = [];
      const dx = 2 * r, dy = Math.sqrt(3) * r;
      const fill = (x0, x1, y0, y1) => { let row = 0; for (let y = y0 + r; y <= y1 - r + 1e-9; y += dy, row++) for (let x = x0 + r + (row % 2 ? r : 0); x <= x1 - r + 1e-9; x += dx) { px.push(x); py.push(y); } };
      fill(0, a, -a, 0); const nA = px.length; fill(-b, 0, 0, b);
      const n = px.length;
      // each particle carries an exact share of its starting square's area, so per-compartment volumes
      // computed from particles always add up to exactly a² + b²
      const mass = new Float32Array(n); for (let p = 0; p < n; p++) mass[p] = p < nA ? a * a / nA : b * b / (n - nA);
      const sm = {
        a, b, c, h, N, ox, oy, nx, ny, S, Ncell, s, r, n, iA: ix, jA: jy, mass,
        x: Float32Array.from(px), y: Float32Array.from(py), vx: new Float32Array(n), vy: new Float32Array(n),
        pxPrev: new Float32Array(n), pyPrev: new Float32Array(n),
        u: new Float32Array(Ncell), v: new Float32Array(Ncell), du: new Float32Array(Ncell), dv: new Float32Array(Ncell),
        prevU: new Float32Array(Ncell), prevV: new Float32Array(Ncell), su: new Float32Array(Ncell), sv: new Float32Array(Ncell),
        density: new Float32Array(Ncell), type: new Uint8Array(Ncell), field: new Float32Array(Ncell), tmp: new Float32Array(Ncell),
        fluidList: new Int32Array(Ncell), fluidCount: 0, openList: null,
        restDensity: 1, G: 7 * c, flip: 0.92, damp: 0, pressureIters: 36, sepIters: 2,
        hs: 2.2 * r, hnx: 0, hny: 0, cellCount: null, cellStart: null, cellEntries: new Int32Array(n), cellOfP: new Int32Array(n),
        targetCells: (a * a + b * b) / (h * h), iso: 0.4, rms: 0,
      };
      // cheaper solver settings for the lower tiers (the area-preserving iso hides the extra compression)
      const tierIdx = TIERS.indexOf(N);
      sm.pressureIters = [36, 34, 30, 26][tierIdx] ?? 30; sm.sepIters = tierIdx >= 3 ? 1 : 2;
      sm.maxSub = tierIdx >= 2 ? 2 : 3; sm.maxDt = tierIdx >= 2 ? 1 / 40 : 1 / 30;
      const open = []; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) if (s[i * S + j]) open.push(i * S + j);
      sm.openList = Int32Array.from(open);
      sm.hnx = Math.ceil(nx * h / sm.hs) + 1; sm.hny = Math.ceil(ny * h / sm.hs) + 1;
      sm.cellCount = new Int32Array(sm.hnx * sm.hny + 1); sm.cellStart = new Int32Array(sm.hnx * sm.hny + 1);
      updateFaces(sm); computeDensity(sm);
      let sum = 0, cnt = 0; for (let k = 0; k < sm.fluidCount; k++) { sum += sm.density[sm.fluidList[k]]; cnt++; }
      sm.restDensity = cnt ? sum / cnt : 1;
      return sm;
    }
    function updateFaces(sm) {
      const { nx, ny, S, s, su, sv, iA, jA, h, a, b } = sm;
      su.fill(0); sv.fill(0);
      for (let i = 1; i < nx; i++) for (let j = 0; j < ny; j++) su[i * S + j] = s[(i - 1) * S + j] * s[i * S + j];
      for (let i = 0; i < nx; i++) for (let j = 1; j < ny; j++) sv[i * S + j] = s[i * S + j - 1] * s[i * S + j];
      // gates lie on the grid lines y = 0 (x ∈ [0,a]) and x = 0 (y ∈ [0,b]); the shutter retracts toward A
      const closedA = gateP * a, closedB = gateP * b;
      for (let m = 0; (m + .5) * h < a; m++) if ((m + .5) * h < closedA) sv[(iA + m) * S + jA] = 0;
      for (let m = 0; (m + .5) * h < b; m++) if ((m + .5) * h < closedB) su[iA * S + jA + m] = 0;
    }
    function integrate(sm, dt) {
      const { n, x, y, vx, vy, pxPrev, pyPrev, G } = sm;
      const c = Math.cos(angle), sn = Math.sin(angle), gx = -G * sn, gy = -G * c;
      // rotating-frame forces, softened (a hand-turned tank is turned gently; full-strength centrifugal force
      // at our drag speeds would tear large voids into the water)
      const K = 0.35, w = Math.max(-2.5, Math.min(2.5, angVel)), al = Math.max(-12, Math.min(12, angAcc));
      const cx = geo.pivot.x, cy = geo.pivot.y, keep = Math.exp(-sm.damp * dt);
      for (let p = 0; p < n; p++) {
        let ux = vx[p] * keep, uy = vy[p] * keep;
        const rx = x[p] - cx, ry = y[p] - cy;
        ux += (gx + K * (w * w * rx + 2 * w * uy + al * ry)) * dt;
        uy += (gy + K * (w * w * ry - 2 * w * ux - al * rx)) * dt;
        vx[p] = ux; vy[p] = uy;
        pxPrev[p] = x[p]; pyPrev[p] = y[p];
        x[p] += ux * dt; y[p] += uy * dt;
      }
    }
    function separate(sm, iters) {
      const { n, x, y, ox, oy, hs, hnx, hny, cellCount, cellStart, cellEntries, cellOfP, r } = sm;
      const minD = 2 * r, minD2 = minD * minD;
      cellCount.fill(0);
      for (let p = 0; p < n; p++) {
        let ci = ((x[p] - ox) / hs) | 0, cj = ((y[p] - oy) / hs) | 0;
        ci = ci < 0 ? 0 : ci >= hnx ? hnx - 1 : ci; cj = cj < 0 ? 0 : cj >= hny ? hny - 1 : cj;
        const q = ci * hny + cj; cellOfP[p] = q; cellCount[q]++;
      }
      let start = 0; for (let q = 0; q < hnx * hny; q++) { start += cellCount[q]; cellStart[q] = start; }
      cellStart[hnx * hny] = start;
      for (let p = 0; p < n; p++) { const q = cellOfP[p]; cellStart[q]--; cellEntries[cellStart[q]] = p; }
      for (let it = 0; it < iters; it++) {
        for (let p = 0; p < n; p++) {
          const q0 = cellOfP[p], ci = (q0 / hny) | 0, cj = q0 - ci * hny;
          const i0 = ci > 0 ? ci - 1 : 0, i1 = ci < hnx - 1 ? ci + 1 : ci, j0 = cj > 0 ? cj - 1 : 0, j1 = cj < hny - 1 ? cj + 1 : cj;
          let xp = x[p], yp = y[p];
          for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
            const q = i * hny + j, e1 = cellStart[q + 1];
            for (let e = cellStart[q]; e < e1; e++) {
              const o = cellEntries[e]; if (o <= p) continue;           // each pair once
              const dx = x[o] - xp, dy = y[o] - yp, d2 = dx * dx + dy * dy;
              if (d2 > minD2 || d2 === 0) continue;
              const d = Math.sqrt(d2), sft = 0.5 * (minD - d) / d;
              xp -= dx * sft; yp -= dy * sft; x[o] += dx * sft; y[o] += dy * sft;
            }
          }
          x[p] = xp; y[p] = yp;
        }
      }
    }
    function collide(sm) {
      const { n, x, y, vx, vy, pxPrev, pyPrev, a, b, r } = sm;
      const out = geo.outline, m = out.length, eps = 0.35 * r, closedA = gateP * a, closedB = gateP * b;
      for (let p = 0; p < n; p++) {
        if (closedA > 0 && (pyPrev[p] < 0) !== (y[p] < 0) && x[p] >= -r && x[p] <= closedA + r) { y[p] = pyPrev[p] < 0 ? -eps : eps; vy[p] = 0; }
        if (closedB > 0 && (pxPrev[p] < 0) !== (x[p] < 0) && y[p] >= -r && y[p] <= closedB + r) { x[p] = pxPrev[p] < 0 ? -eps : eps; vx[p] = 0; }
        if (insidePoly(out, x[p], y[p])) continue;
        let best = Infinity, bx = 0, by = 0, nxw = 0, nyw = 0;
        for (let i = 0; i < m; i++) {
          const P = out[i], Q = out[(i + 1) % m], ex = Q.x - P.x, ey = Q.y - P.y, L2 = ex * ex + ey * ey;
          const t = Math.max(0, Math.min(1, ((x[p] - P.x) * ex + (y[p] - P.y) * ey) / L2));
          const qx = P.x + ex * t, qy = P.y + ey * t, d2 = (x[p] - qx) ** 2 + (y[p] - qy) ** 2;
          if (d2 < best) { best = d2; bx = qx; by = qy; const L = Math.sqrt(L2); nxw = -ey / L; nyw = ex / L; }
        }
        if (!insidePoly(out, bx + nxw * eps, by + nyw * eps)) { nxw = -nxw; nyw = -nyw; }
        x[p] = bx + nxw * eps; y[p] = by + nyw * eps;
        const vn = vx[p] * nxw + vy[p] * nyw; if (vn < 0) { vx[p] -= vn * nxw; vy[p] -= vn * nyw; }
      }
    }
    function computeDensity(sm) {
      const { n, x, y, ox, oy, h, nx, ny, S, density, type, s, fluidList } = sm;
      density.fill(0); type.fill(0); let fc = 0;
      for (let p = 0; p < n; p++) {
        const gx = (x[p] - ox) / h - .5, gy = (y[p] - oy) / h - .5, i0 = Math.floor(gx), j0 = Math.floor(gy), fx = gx - i0, fy = gy - j0;
        if (i0 >= 0 && j0 >= 0 && i0 < nx - 1 && j0 < ny - 1) {
          const c0 = i0 * S + j0;
          density[c0] += (1 - fx) * (1 - fy); density[c0 + S] += fx * (1 - fy); density[c0 + 1] += (1 - fx) * fy; density[c0 + S + 1] += fx * fy;
        }
        const ci = Math.floor((x[p] - ox) / h), cj = Math.floor((y[p] - oy) / h);
        if (ci >= 0 && cj >= 0 && ci < nx && cj < ny) { const c = ci * S + cj; if (s[c] && !type[c]) { type[c] = 1; fluidList[fc++] = c; } }
      }
      sm.fluidCount = fc; sm.bubbleCount = 0;
    }
    // Trapped air pockets: a 2-D FLIP liquid has no air phase, so an enclosed void never rises out and can linger
    // as a big "hole". Each air pocket that is not the main air space of its chamber is collapsed gently by asking
    // the pressure solve for a small net inflow (a buoyancy stand-in); the main air space is left alone.
    function markBubbles(sm) {
      const { S, su, sv, type, openList, fluidList } = sm;
      const lab = sm.lab || (sm.lab = new Int32Array(sm.Ncell)), order = sm.order || (sm.order = new Int32Array(sm.Ncell));
      const cham = sm.cham || (sm.cham = new Int32Array(sm.Ncell));
      const flood = (seed, id, accept, labels, at) => {
        let head = at, tail = at; labels[seed] = id; order[tail++] = seed;
        while (head < tail) {
          const c = order[head++];
          if (su[c] && !labels[c - S] && accept(c - S)) { labels[c - S] = id; order[tail++] = c - S; }
          if (su[c + S] && !labels[c + S] && accept(c + S)) { labels[c + S] = id; order[tail++] = c + S; }
          if (sv[c] && !labels[c - 1] && accept(c - 1)) { labels[c - 1] = id; order[tail++] = c - 1; }
          if (sv[c + 1] && !labels[c + 1] && accept(c + 1)) { labels[c + 1] = id; order[tail++] = c + 1; }
        }
        return tail;
      };
      // chambers (separated by closed gates)
      cham.fill(0); let nCh = 0; const chSize = [0];
      for (let k = 0; k < openList.length; k++) { const c = openList[k]; if (cham[c]) continue; nCh++; chSize.push(flood(c, nCh, () => true, cham, 0)); }
      // air components
      lab.fill(0); let id = 0, at = 0; const comps = [];
      for (let k = 0; k < openList.length; k++) {
        const c = openList[k]; if (type[c] || lab[c]) continue;
        id++; const end = flood(c, id, q => !type[q], lab, at); comps.push({ start: at, end, ch: cham[c] }); at = end;
      }
      if (comps.length < 2) return;
      const biggest = new Int32Array(nCh + 1).fill(-1);
      comps.forEach((cp, i) => { const b = biggest[cp.ch]; if (b < 0 || cp.end - cp.start > comps[b].end - comps[b].start) biggest[cp.ch] = i; });
      let bc = sm.fluidCount;
      comps.forEach((cp, i) => {
        if (i === biggest[cp.ch] || cp.end - cp.start > 0.35 * chSize[cp.ch]) return;
        for (let q = cp.start; q < cp.end; q++) { const c = order[q]; type[c] = 2; fluidList[bc++] = c; }
      });
      sm.bubbleCount = bc - sm.fluidCount;
    }
    function toGrid(sm) {
      const { n, x, y, vx, vy, ox, oy, h, nx, ny, S, u, v, du, dv, prevU, prevV, su, sv } = sm;
      u.fill(0); v.fill(0); du.fill(0); dv.fill(0);
      for (let comp = 0; comp < 2; comp++) {
        const f = comp ? v : u, d = comp ? dv : du, vel = comp ? vy : vx, offx = comp ? .5 : 0, offy = comp ? 0 : .5;
        for (let p = 0; p < n; p++) {
          const gx = (x[p] - ox) / h - offx, gy = (y[p] - oy) / h - offy, i0 = Math.floor(gx), j0 = Math.floor(gy);
          if (i0 < 0 || j0 < 0 || i0 >= nx || j0 >= ny) continue;
          const fx = gx - i0, fy = gy - j0, c0 = i0 * S + j0, vp = vel[p];
          const w0 = (1 - fx) * (1 - fy), w1 = fx * (1 - fy), w2 = (1 - fx) * fy, w3 = fx * fy;
          f[c0] += vp * w0; d[c0] += w0; f[c0 + S] += vp * w1; d[c0 + S] += w1; f[c0 + 1] += vp * w2; d[c0 + 1] += w2; f[c0 + S + 1] += vp * w3; d[c0 + S + 1] += w3;
        }
        for (let q = 0; q < f.length; q++) if (d[q] > 0) f[q] /= d[q];
      }
      for (let q = 0; q < u.length; q++) { if (!su[q]) u[q] = 0; if (!sv[q]) v[q] = 0; }
      prevU.set(u); prevV.set(v);
    }
    function solve(sm) {
      const { S, u, v, su, sv, density, restDensity, pressureIters, fluidList, fluidCount } = sm, total = fluidCount + (sm.bubbleCount || 0);
      for (let it = 0; it < pressureIters; it++) {
        for (let k = 0; k < total; k++) {
          const c = fluidList[k], r = c + S, t = c + 1;
          const sx0 = su[c], sx1 = su[r], sy0 = sv[c], sy1 = sv[t], s = sx0 + sx1 + sy0 + sy1;
          if (!s) continue;
          let div = u[r] - u[c] + v[t] - v[c];
          const comp = density[c] - restDensity;
          if (k >= fluidCount) div -= 0.5 * comp;          // trapped air cell: request gentle inflow
          else if (comp > 0) div -= 1.2 * comp;
          const p = -div / s * 1.9;
          u[c] -= sx0 * p; u[r] += sx1 * p; v[c] -= sy0 * p; v[t] += sy1 * p;
        }
      }
    }
    function toParticles(sm) {
      const { n, x, y, vx, vy, ox, oy, h, nx, ny, u, v, prevU, prevV, type, flip, S } = sm;
      for (let comp = 0; comp < 2; comp++) {
        const f = comp ? v : u, pf = comp ? prevV : prevU, vel = comp ? vy : vx, offx = comp ? .5 : 0, offy = comp ? 0 : .5, back = comp ? 1 : S;
        for (let p = 0; p < n; p++) {
          const gx = (x[p] - ox) / h - offx, gy = (y[p] - oy) / h - offy, i0 = Math.floor(gx), j0 = Math.floor(gy);
          if (i0 < 1 || j0 < 1 || i0 >= nx - 1 || j0 >= ny - 1) continue;
          const fx = gx - i0, fy = gy - j0, c0 = i0 * S + j0;
          let ws = 0, pic = 0, corr = 0;
          for (let q = 0; q < 4; q++) {
            const id = c0 + (q & 1 ? S : 0) + (q & 2 ? 1 : 0);
            if (type[id] !== 1 && type[id - back] !== 1) continue;
            const w = (q & 1 ? fx : 1 - fx) * (q & 2 ? fy : 1 - fy);
            ws += w; pic += w * f[id]; corr += w * (f[id] - pf[id]);
          }
          if (ws > 0) { pic /= ws; corr /= ws; vel[p] = (1 - flip) * pic + flip * (vel[p] + corr); }
        }
      }
    }
    function simulate(sm, dt) {
      // adaptive sub-stepping keeps each step under ~1 cell of motion
      // on slow devices the physics step is capped (slight slow motion) instead of adding sub-steps,
      // which would make a slow frame even slower (the classic "spiral of death")
      dt = Math.min(dt, sm.maxDt);
      let vmax2 = 0; for (let p = 0; p < sm.n; p += 7) { const v2 = sm.vx[p] ** 2 + sm.vy[p] ** 2; if (v2 > vmax2) vmax2 = v2; }
      const sub = Math.max(1, Math.min(sm.maxSub, Math.ceil(Math.sqrt(vmax2) * dt / (1.1 * sm.h))));
      const hdt = dt / sub;
      for (let k = 0; k < sub; k++) { integrate(sm, hdt); separate(sm, sm.sepIters); collide(sm); computeDensity(sm); if (k === sub - 1 && !NO_BUBBLE) markBubbles(sm); toGrid(sm); solve(sm); toParticles(sm); }
      sm.lastSub = sub;
    }

    // ---------------------------------------------------------- exact end state (per compartment)
    function buildExact(withCheck) {
      const total = dims.a * dims.a + dims.b * dims.b, open = gateP <= 0;
      let groups, vols;
      if (open) { groups = [[geo.legA, geo.legB, geo.main]]; vols = [total]; }
      else if (!everOpened) { groups = [[geo.legA], [geo.legB]]; vols = [dims.a * dims.a, dims.b * dims.b]; }
      else if (held) { groups = [[geo.legA], [geo.legB], [geo.main]]; vols = held.slice(); }
      else {
        const counts = [0, 0, 0];
        for (let p = 0; p < sim.n; p++) { const x = sim.x[p], y = sim.y[p]; counts[y < 0 && x >= 0 ? 0 : x < 0 && y >= 0 ? 1 : 2] += sim.mass[p]; }
        groups = [[geo.legA], [geo.legB], [geo.main]];
        vols = counts;
        // snap compartments that are (almost) full or empty to exactly full / empty
        const caps = [dims.a * dims.a, dims.b * dims.b, polygonArea(geo.main)];
        vols = vols.map((v, i) => v > caps[i] * 0.985 ? caps[i] : v < total * 0.004 ? 0 : v);
        const scale = total / (vols.reduce((s, v) => s + v, 0) || 1); vols = vols.map(v => v * scale);
      }
      const pieces = [], compVols = [0, 0, 0], region = poly => poly === geo.legA ? 0 : poly === geo.legB ? 1 : 2;
      groups.forEach((polys, g) => { if (vols[g] <= 1e-9) return; const L = solveLevel(polys, angle, vols[g]); polys.forEach(poly => { const cl = clipBelow(poly, L, angle); if (cl.length >= 3) { pieces.push(cl); compVols[region(poly)] += polygonArea(cl); } }); });
      let iou = 1;
      if (withCheck) {
        let inter = 0, uni = 0;
        const thr = sim.iso * sim.restDensity;
        for (let k = 0; k < sim.openList.length; k++) {
          const c = sim.openList[k], i = (c / sim.S) | 0, j = c - i * sim.S;
          const X = sim.ox + (i + .5) * sim.h, Y = sim.oy + (j + .5) * sim.h;
          const wet = sim.density[c] > thr, ex = pieces.some(pc => insidePoly(pc, X, Y));
          if (wet && ex) inter++; if (wet || ex) uni++;
        }
        iou = uni ? inter / uni : 1;
      }
      return { pieces, iou, compVols, hypFill: hypFill(pieces) };
    }
    function hypFill(pieces) {
      const nrm = { x: dims.b / dims.c, y: dims.a / dims.c }, d0 = geo.B.x * nrm.x + geo.B.y * nrm.y;
      let area = 0;
      for (const pc of pieces) {
        const cut = [];
        for (let i = 0; i < pc.length; i++) {
          const p = pc[i], q = pc[(i + 1) % pc.length], sp = p.x * nrm.x + p.y * nrm.y - d0, sq = q.x * nrm.x + q.y * nrm.y - d0;
          if (sp >= -1e-9) cut.push(p);
          if ((sp >= -1e-9) !== (sq >= -1e-9)) { const t = sp / (sp - sq); cut.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); }
        }
        if (cut.length >= 3) area += polygonArea(cut);
      }
      return area / (dims.c * dims.c);
    }

    // ---------------------------------------------------------- quality calibration
    function calibrate() {
      if (forcedTier !== null) return;
      for (let attempt = 0; attempt < 3; attempt++) {
        const t0 = performance.now();
        for (let k = 0; k < 6; k++) simulate(sim, 1 / 60);
        // resting water is cheaper than flowing water (sub-steps, more fluid cells): measured ≈1.7× in AIW-005-R2 tests
        const ms = 1.7 * (performance.now() - t0) / 6;
        if (ms > SIM_BUDGET && tier < TIERS.length - 1) { tier++; sim = createSim(dims.a, dims.b, dims.c, TIERS[tier]); continue; }
        if (ms < SIM_BUDGET * 0.4 && tier > 0 && attempt === 0) { tier--; const keep = sim; sim = createSim(dims.a, dims.b, dims.c, TIERS[tier]); const t1 = performance.now(); for (let k = 0; k < 4; k++) simulate(sim, 1 / 60); if ((performance.now() - t1) / 4 > SIM_BUDGET) { tier++; sim = keep; } }
        break;
      }
      // calibration steps let the resting water relax; rebuild cleanly at the chosen tier
      sim = createSim(dims.a, dims.b, dims.c, TIERS[tier]);
    }

    // ---------------------------------------------------------- rendering
    function layout() {
      const r = canvas.getBoundingClientRect(), nd = Math.min(window.devicePixelRatio || 1, 2);
      if (!r.width || !r.height) return false;
      if (Math.abs(r.width - W) < .5 && Math.abs(r.height - H) < .5 && nd === dpr) return false;
      W = r.width; H = r.height; dpr = nd; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); dirty = true; return true;
    }
    function view() {
      const pad = W < 500 ? 30 : 44;
      const scale = Math.max(.1, Math.min((W - pad * 2) / (2 * geo.radius), (H - pad * 2) / (2 * geo.radius)));
      return { scale, cx: W / 2, cy: H / 2, c: Math.cos(angle), s: Math.sin(angle) };
    }
    const toScreen = (V, x, y) => { const X = x - geo.pivot.x, Y = y - geo.pivot.y; return [V.cx + V.scale * (X * V.c - Y * V.s), V.cy - V.scale * (X * V.s + Y * V.c)]; };
    function pathPoly(V, poly) { ctx.beginPath(); poly.forEach((p, i) => { const [sx, sy] = toScreen(V, p.x, p.y); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); }); ctx.closePath(); }
    function buildField(sm) {
      const { nx, ny, S, density, restDensity, s, field, tmp, openList } = sm;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const c = i * S + j; field[c] = s[c] ? Math.min(1.5, density[c] / restDensity) : -1; }
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const c = i * S + j; if (field[c] !== -1) continue;
        let m = 0;
        for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue; const f = field[ii * S + jj]; if (f > m) m = f; }
        tmp[c] = m; field[c] = -2;
      }
      for (let q = 0; q < field.length; q++) if (field[q] === -2) field[q] = tmp[q];
      tmp.set(field);
      for (let i = 1; i < nx - 1; i++) for (let j = 1; j < ny - 1; j++) {
        const c = i * S + j;
        field[c] = (4 * tmp[c] + 2 * (tmp[c - 1] + tmp[c + 1] + tmp[c - S] + tmp[c + S]) + tmp[c - S - 1] + tmp[c - S + 1] + tmp[c + S - 1] + tmp[c + S + 1]) / 16;
      }
      // area-preserving iso: choose the threshold so that the open cells above it total a² + b²
      const bins = scratch.bins; bins.fill(0);
      for (let k = 0; k < openList.length; k++) { const f = field[openList[k]]; bins[Math.max(0, Math.min(149, (f * 100) | 0))]++; }
      let acc = 0, iso = 0.4;
      for (let bI = 149; bI >= 0; bI--) { acc += bins[bI]; if (acc >= sm.targetCells) { iso = (bI + .5) / 100; break; } }
      sm.iso = Math.max(0.14, Math.min(0.62, iso));
    }
    // ---------------------------------------------------------- R4 rendering (visual only; simulation untouched)
    const LIGHT = [-0.55, -0.835];                       // screen-space light direction (from upper left)
    let bgCanvas = null, bgKey = '';
    function drawBackground() {
      const key = `${W}x${H}@${dpr}`;
      if (key !== bgKey) {
        bgKey = key;
        if (!bgCanvas) {
          bgCanvas = document.createElement('canvas'); bgCanvas.setAttribute('aria-hidden', 'true');
          bgCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
          canvas.parentNode.insertBefore(bgCanvas, canvas); canvas.style.position = 'relative';
        }
        bgCanvas.width = Math.round(W * dpr); bgCanvas.height = Math.round(H * dpr);
        const g = bgCanvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
        const R = Math.max(W, H);
        const base = g.createRadialGradient(W / 2, H * .46, 0, W / 2, H * .46, R * .75);
        base.addColorStop(0, '#1d3649'); base.addColorStop(.55, '#0f2030'); base.addColorStop(1, '#070f19');
        g.fillStyle = base; g.fillRect(0, 0, W, H);
        // faint lab-bench grid
        g.strokeStyle = 'rgba(150,200,230,.045)'; g.lineWidth = 1; g.beginPath();
        const step = 28;
        for (let x = (W / 2) % step; x < W; x += step) { g.moveTo(Math.round(x) + .5, 0); g.lineTo(Math.round(x) + .5, H); }
        for (let y = (H / 2) % step; y < H; y += step) { g.moveTo(0, Math.round(y) + .5); g.lineTo(W, Math.round(y) + .5); }
        g.stroke();
        // soft spotlight behind the apparatus
        const spot = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.min(W, H) * .52);
        spot.addColorStop(0, 'rgba(130,200,235,.10)'); spot.addColorStop(1, 'rgba(130,200,235,0)');
        g.fillStyle = spot; g.fillRect(0, 0, W, H);
      }
    }
    function waterGradient() {
      const g = ctx.createLinearGradient(0, H * .12, 0, H * .94);
      g.addColorStop(0, 'rgba(140,232,240,.80)'); g.addColorStop(.35, 'rgba(62,184,214,.88)'); g.addColorStop(.75, 'rgba(27,120,170,.93)'); g.addColorStop(1, 'rgba(18,84,135,.96)');
      return g;
    }
    const surfBuf = new Float32Array(4 * 6000); let surfN = 0;
    const addSurf = (x0, y0, x1, y1) => { if (surfN < 6000) { const o = 4 * surfN++; surfBuf[o] = x0; surfBuf[o + 1] = y0; surfBuf[o + 2] = x1; surfBuf[o + 3] = y1; } };
    // fills the current path as water, then strokes the collected upward-facing surface segments
    function paintWater(alpha) {
      ctx.save(); ctx.globalAlpha = alpha;
      ctx.fillStyle = waterGradient(); ctx.fill('nonzero');
      ctx.beginPath(); for (let k = 0; k < surfN; k++) { const o = 4 * k; ctx.moveTo(surfBuf[o], surfBuf[o + 1]); ctx.lineTo(surfBuf[o + 2], surfBuf[o + 3]); }
      // surface highlight: a soft glow plus a crisp bright line along upward-facing water surfaces
      ctx.lineCap = 'butt';
      ctx.strokeStyle = 'rgba(226,252,255,.9)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
    }
    function drawParticleWater(V, sm, alpha) {
      buildField(sm);
      const { nx, ny, S, field, ox, oy, h } = sm, iso = sm.iso;
      ctx.save(); pathPoly(V, geo.outline); ctx.clip(); ctx.beginPath(); surfN = 0;
      // marching squares, emitting screen-space polygons directly
      const A = V.scale * V.c, Bs = V.scale * V.s, px0 = geo.pivot.x, py0 = geo.pivot.y;
      const sx = (x, y) => V.cx + A * (x - px0) - Bs * (y - py0), sy = (x, y) => V.cy - Bs * (x - px0) - A * (y - py0);
      const xs = scratch.xs, ys = scratch.ys, cxA = scratch.cx, cyA = scratch.cy, cfA = scratch.cf;
      for (let i = 0; i < nx - 1; i++) {
        const X0 = ox + (i + .5) * h, X1 = X0 + h;
        let run = -1;                                   // start row of a run of completely wet cells
        const flush = jEnd => {
          const Ya = oy + (run + .5) * h, Yb = oy + (jEnd + .5) * h;
          ctx.moveTo(sx(X0, Ya), sy(X0, Ya)); ctx.lineTo(sx(X1, Ya), sy(X1, Ya)); ctx.lineTo(sx(X1, Yb), sy(X1, Yb)); ctx.lineTo(sx(X0, Yb), sy(X0, Yb)); ctx.closePath();
          run = -1;
        };
        for (let j = 0; j < ny - 1; j++) {
          const c = i * S + j, f0 = field[c], f1 = field[c + S], f2 = field[c + S + 1], f3 = field[c + 1];
          const cs = (f0 > iso) | ((f1 > iso) << 1) | ((f2 > iso) << 2) | ((f3 > iso) << 3);
          if (cs === 15) { if (run < 0) run = j; continue; }
          if (run >= 0) flush(j);
          if (!cs) continue;
          const Y0 = oy + (j + .5) * h, Y1 = Y0 + h;
          let k = 0, n = 0, qx0 = 0, qy0 = 0, qx1 = 0, qy1 = 0;
          cxA[0] = X0; cxA[1] = X1; cxA[2] = X1; cxA[3] = X0; cyA[0] = Y0; cyA[1] = Y0; cyA[2] = Y1; cyA[3] = Y1;
          cfA[0] = f0; cfA[1] = f1; cfA[2] = f2; cfA[3] = f3;
          for (let e = 0; e < 4; e++) {
            const e2 = (e + 1) & 3, fa = cfA[e], fb = cfA[e2];
            if (fa > iso) { xs[k] = cxA[e]; ys[k] = cyA[e]; k++; }
            if ((fa > iso) !== (fb > iso)) {
              const t = (iso - fa) / (fb - fa), qx = cxA[e] + (cxA[e2] - cxA[e]) * t, qy = cyA[e] + (cyA[e2] - cyA[e]) * t;
              xs[k] = qx; ys[k] = qy; k++;
              if (n === 0) { qx0 = qx; qy0 = qy; } else { qx1 = qx; qy1 = qy; } n++;
            }
          }
          ctx.moveTo(sx(xs[0], ys[0]), sy(xs[0], ys[0]));
          for (let q = 1; q < k; q++) ctx.lineTo(sx(xs[q], ys[q]), sy(xs[q], ys[q]));
          ctx.closePath();
          if (n === 2) {
            // the water lies toward increasing field; keep the segment if that direction points down on screen
            const gx = (f1 + f2 - f0 - f3), gy = (f2 + f3 - f0 - f1), gl = Math.hypot(gx, gy);
            if (gl > 1e-6 && -(Bs * gx + A * gy) > .35 * V.scale * gl) addSurf(sx(qx0, qy0), sy(qx0, qy0), sx(qx1, qy1), sy(qx1, qy1));
          }
        }
        if (run >= 0) flush(ny - 1);
      }
      paintWater(alpha);
      ctx.restore();
    }
    function drawExact(V, alpha) {
      if (!exact || alpha <= 0) return;
      const sn = Math.sin(angle), cs = Math.cos(angle);
      ctx.save(); pathPoly(V, geo.outline); ctx.clip(); ctx.beginPath(); surfN = 0;
      exact.pieces.forEach(pc => {
        let top = -Infinity; pc.forEach(p => { top = Math.max(top, p.x * sn + p.y * cs); });
        pc.forEach((p, i) => { const [X, Y] = toScreen(V, p.x, p.y); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
        ctx.closePath();
        // the free surface = the edges lying on the water level
        const eps = 1e-6 * dims.c;
        pc.forEach((p, i) => {
          const q = pc[(i + 1) % pc.length];
          if (Math.abs(p.x * sn + p.y * cs - top) < eps && Math.abs(q.x * sn + q.y * cs - top) < eps && Math.hypot(p.x - q.x, p.y - q.y) > eps) {
            const [X0, Y0] = toScreen(V, p.x, p.y), [X1, Y1] = toScreen(V, q.x, q.y); addSurf(X0, Y0, X1, Y1);
          }
        });
      });
      paintWater(alpha); ctx.restore();
    }
    // glass walls: thickness grows outward only, so the inner (effective) volume is exactly the geometric one
    function offsetOutline(pts, t) {
      const n = pts.length, area = pts.reduce((s, p, i) => { const q = pts[(i + 1) % n]; return s + p[0] * q[1] - q[0] * p[1]; }, 0), sg = area > 0 ? 1 : -1;
      const nrm = pts.map((p, i) => { const q = pts[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1; return [sg * dy / L, -sg * dx / L]; });
      return pts.map((p, i) => {
        const n0 = nrm[(i - 1 + n) % n], n1 = nrm[i], bx = n0[0] + n1[0], by = n0[1] + n1[1], d = 1 + n0[0] * n1[0] + n0[1] * n1[1];
        const k = d > .05 ? t / d : t * 20;              // miter join
        return [p[0] + bx * k, p[1] + by * k];
      });
    }
    function drawGlass(V, front) {
      const pts = geo.outline.map(p => toScreen(V, p.x, p.y)), T = Math.max(6, Math.min(10, V.scale * .45)), outer = offsetOutline(pts, T), n = pts.length;
      const poly = (P, path) => { P.forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y)); path.closePath(); return path; };
      if (!front) {
        // faint tint of the empty glass compartments (keeps the three squares distinguishable)
        const R0 = geo.radius * V.scale, mk = (r, g, b, a) => { const s = ctx.createLinearGradient(V.cx - R0, V.cy - R0, V.cx + R0, V.cy + R0); s.addColorStop(0, `rgba(${r},${g},${b},${a})`); s.addColorStop(.27, `rgba(${r},${g},${b},${a})`); s.addColorStop(.31, `rgba(255,255,255,${a + .07})`); s.addColorStop(.36, `rgba(${r},${g},${b},${a})`); s.addColorStop(.42, `rgba(255,255,255,${a + .035})`); s.addColorStop(.46, `rgba(${r},${g},${b},${a})`); s.addColorStop(1, `rgba(${r},${g},${b},${a * .6})`); return s; };
        const cold = mk(170, 220, 240, .085), warm = mk(255, 232, 190, .07);
        [[geo.legA, cold], [geo.legB, cold], [geo.main, warm]].forEach(([p, f]) => { pathPoly(V, p); ctx.fillStyle = f; ctx.fill(); });
        return;
      }
      // wall body (between the inner outline and the outward offset)
      const body = poly(pts, poly(outer, new Path2D()));
      ctx.fillStyle = 'rgba(178,222,240,.20)'; ctx.fill(body, 'evenodd');
      // edge-lit highlights: walls facing the light catch a bright line, the others a darker edge
      // (edges are grouped into a few brightness buckets so each bucket is one stroke call)
      const buckets = [[], [], [], [], []];
      for (let i = 0; i < n; i++) {
        const p = pts[i], q = pts[(i + 1) % n], o0 = outer[i], o1 = outer[(i + 1) % n];
        const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 4) continue;
        const nx0 = (o0[0] + o1[0] - p[0] - q[0]) / 2, ny0 = (o0[1] + o1[1] - p[1] - q[1]) / 2, NL = Math.hypot(nx0, ny0) || 1;
        const lit = (nx0 / NL) * LIGHT[0] + (ny0 / NL) * LIGHT[1];
        const m = .5, ax = p[0] + nx0 * m, ay = p[1] + ny0 * m, bx = q[0] + nx0 * m, by = q[1] + ny0 * m, trim = Math.min(.12, 10 / L);
        const seg = [ax + (bx - ax) * trim, ay + (by - ay) * trim, bx - (bx - ax) * trim, by - (by - ay) * trim];
        buckets[lit <= -.25 ? 0 : lit <= .15 ? 1 : lit <= .5 ? 2 : lit <= .8 ? 3 : 4].push(seg);
      }
      const style = [['rgba(4,12,20,.22)', 2], ['rgba(255,255,255,.12)', 1.4], ['rgba(255,255,255,.28)', 2], ['rgba(255,255,255,.48)', 2.4], ['rgba(255,255,255,.68)', 2.8]];
      ctx.lineCap = 'round';
      buckets.forEach((segs, k) => { if (!segs.length) return; ctx.beginPath(); segs.forEach(s => { ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); }); ctx.strokeStyle = style[k][0]; ctx.lineWidth = style[k][1]; ctx.stroke(); });      // crisp inner and outer edges of the glass
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(214,240,250,.55)'; ctx.lineWidth = 1; ctx.stroke(poly(outer, new Path2D()));
      ctx.strokeStyle = 'rgba(236,250,255,.9)'; ctx.lineWidth = 1.6; ctx.stroke(poly(pts, new Path2D()));
    }
    // mechanical shutters: steel blades sliding out of a hinge housing at the right-angle vertex
    function drawGates(V) {
      const [ax, ay] = toScreen(V, 0, 0), u = Math.max(.8, Math.min(1.35, V.scale / 22));
      ctx.save();
      // faint guide rails along both legs (where the blades travel)
      for (const end of [geo.B, geo.C]) { const [ex, ey] = toScreen(V, end.x, end.y); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ex, ey); ctx.strokeStyle = 'rgba(210,235,245,.16)'; ctx.lineWidth = 1; ctx.setLineDash([2, 5]); ctx.stroke(); }
      ctx.setLineDash([]);
      if (gateP > 0.001) for (const end of [geo.B, geo.C]) {
        const [x1, y1] = toScreen(V, end.x * gateP, end.y * gateP), dx = x1 - ax, dy = y1 - ay, L = Math.hypot(dx, dy);
        if (L < 2) continue;
        ctx.save(); ctx.translate(ax, ay); ctx.rotate(Math.atan2(dy, dx));
        const t = 7 * u;
        ctx.fillStyle = 'rgba(0,0,0,.38)'; ctx.beginPath(); ctx.roundRect(1.5, -t / 2 + 2, L, t, 2); ctx.fill();
        const g = ctx.createLinearGradient(0, -t / 2, 0, t / 2);
        g.addColorStop(0, '#f3f6f8'); g.addColorStop(.3, '#c3ccd3'); g.addColorStop(.62, '#7f8c96'); g.addColorStop(1, '#b8c2c9');
        ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(0, -t / 2, L, t, 2); ctx.fill(); ctx.strokeStyle = '#38434b'; ctx.lineWidth = 1; ctx.stroke();
        // red index stripe keeps the closed gate easy to spot on a projector
        ctx.fillStyle = '#c8553a'; ctx.fillRect(6 * u, -.9 * u, Math.max(0, L - 14 * u), 1.8 * u);
        // rivets
        ctx.fillStyle = '#4c5860'; for (let s = 16 * u; s < L - 10 * u; s += 26 * u) { ctx.beginPath(); ctx.arc(s, -t * .28, 1.1 * u, 0, Math.PI * 2); ctx.arc(s, t * .28, 1.1 * u, 0, Math.PI * 2); ctx.fill(); }
        // pull tab at the leading edge
        ctx.fillStyle = '#5b6770'; ctx.beginPath(); ctx.roundRect(L - 4 * u, -t / 2 - 1.5 * u, 4 * u, t + 3 * u, 1.5 * u); ctx.fill();
        ctx.restore();
      }
      // hinge housing
      const r = 8.5 * u, hg = ctx.createRadialGradient(ax - r * .35, ay - r * .4, r * .1, ax, ay, r);
      hg.addColorStop(0, '#f5f7f8'); hg.addColorStop(.55, '#97a3ac'); hg.addColorStop(1, '#4d5860');
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.arc(ax + 1.5, ay + 2, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(ax, ay, r, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#2f383f'; ctx.lineWidth = 1.2; ctx.stroke();
      const sa = angle + Math.PI / 4; ctx.strokeStyle = '#39444b'; ctx.lineWidth = 1.6 * u; ctx.beginPath(); ctx.moveTo(ax - Math.cos(sa) * r * .5, ay + Math.sin(sa) * r * .5); ctx.lineTo(ax + Math.cos(sa) * r * .5, ay - Math.sin(sa) * r * .5); ctx.stroke();
      ctx.restore();
    }
    function badge(V, text, x, y, color, strong) {
      const [sx, sy] = toScreen(V, x, y), size = strong ? Math.max(14, Math.min(19, V.scale * 1.2)) : Math.max(13, Math.min(17, V.scale * 1.1));
      ctx.save(); ctx.font = `700 ${size}px system-ui,"Noto Sans TC",sans-serif`;
      const w = ctx.measureText(text).width + 18, hh = size + 11;
      const bx = Math.max(4 + w / 2, Math.min(W - 4 - w / 2, sx)), by = Math.max(4 + hh / 2, Math.min(H - 4 - hh / 2, sy));
      ctx.beginPath(); ctx.roundRect(bx - w / 2, by - hh / 2, w, hh, hh / 2);
      ctx.fillStyle = strong ? 'rgba(58,40,6,.88)' : 'rgba(8,22,34,.80)'; ctx.fill();
      ctx.strokeStyle = strong ? '#f2c65a' : 'rgba(170,220,240,.45)'; ctx.lineWidth = strong ? 1.8 : 1; ctx.stroke();
      // top inner highlight line for a slight glass-instrument look
      ctx.beginPath(); ctx.moveTo(bx - w / 2 + hh / 2, by - hh / 2 + 1.5); ctx.lineTo(bx + w / 2 - hh / 2, by - hh / 2 + 1.5); ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, bx, by + .5);
      ctx.restore();
    }
    function draw() {
      const V = view();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      drawBackground();
      drawGlass(V, false);
      if (exactAlpha < 1) drawParticleWater(V, sim, 1);
      drawExact(V, exactAlpha);
      pathPoly(V, geo.triangle); ctx.save(); ctx.setLineDash([4, 6]); ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(225,242,250,.55)'; ctx.stroke(); ctx.restore();
      const full = everOpened && exact && exactAlpha > .9 && exact.hypFill > .998;
      drawGlass(V, true);
      if (full) {
        const [x0, y0] = toScreen(V, geo.B.x, geo.B.y), [x1, y1] = toScreen(V, geo.C.x, geo.C.y);
        ctx.save(); ctx.strokeStyle = '#ffe28a'; ctx.shadowColor = '#ffd25a'; ctx.shadowBlur = 14; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.restore();
      }
      drawGates(V);
      const { a, b, c } = dims;
      // side lengths: inside each square, just beside the side it measures (never crowded inside a thin triangle)
      const off = 15 / V.scale;
      const lab = (t, p) => { const [sx, sy] = toScreen(V, p.x, p.y); ctx.save(); ctx.font = '700 13px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(6,18,28,.75)'; ctx.strokeText(t, sx, sy); ctx.fillStyle = '#eaf7fb'; ctx.fillText(t, sx, sy); ctx.restore(); };
      const hn = { x: b / c, y: a / c };
      lab(String(a), { x: a / 2, y: -off }); lab(String(b), { x: -off, y: b / 2 }); lab(String(c), { x: a / 2 + hn.x * off, y: b / 2 + hn.y * off });
      // area badges at the square centres; a square too small to hold its badge gets it just outside its far side
      const small = s => s * V.scale < 96, out = 26 / V.scale;
      badge(V, `a² = ${a * a}`, a / 2, small(a) ? -a - out : -a / 2, '#c9f1fb');
      badge(V, `b² = ${b * b}`, small(b) ? -b - out : -b / 2, b / 2, '#c9f1fb');
      const hc = geo.hyp.reduce((s, p) => ({ x: s.x + p.x / 4, y: s.y + p.y / 4 }), { x: 0, y: 0 });
      badge(V, full ? `c² = ${a * a} + ${b * b} = ${c * c}` : `c² = ${c * c}`, hc.x, hc.y, '#ffe3a6', full);
      dirty = false;
    }

    // ---------------------------------------------------------- state machine & loop
    const hypDown = () => -Math.PI / 2 - Math.atan2(dims.a, dims.b);
    const smooth = t => t * t * (3 - 2 * t);
    function frame(t) {
      requestAnimationFrame(frame);
      if (!active) { lastT = 0; return; }
      const dt = Math.min(1 / 30, lastT ? (t - lastT) / 1000 : 1 / 60);
      if (lastT) push(metrics.intervals, t - lastT);
      lastT = t;
      if (lastInput !== null) { push(metrics.latency, t - lastInput, 300); lastInput = null; }
      const w0 = performance.now();
      layout();
      if (tipAnim) {
        const k = Math.min(1, (performance.now() - tipAnim.t0) / tipAnim.ms), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        angle = tipAnim.from + (tipAnim.to - tipAnim.from) * e; if (k >= 1) tipAnim = null;
      }
      const nv = dt > 0 ? (angle - lastAngle) / dt : 0;
      angAcc += ((nv - angVel) / Math.max(dt, 1e-3) - angAcc) * .3; angVel += (nv - angVel) * .5;
      if (angle !== lastAngle) dirty = true;
      lastAngle = angle;
      if (gateLin !== gateTarget) { gateLin = gateTarget < gateLin ? Math.max(0, gateLin - dt / 0.8) : Math.min(1, gateLin + dt / 0.8); gateP = smooth(gateLin); updateFaces(sim); dirty = true;
        if (!held) wake();
        // once the shutters are fully shut, each compartment's volume is fixed: record it from the particles
        if (gateLin === 1 && !held && everOpened) held = particleVolumes();
      }
      const moving = Math.abs(angVel) > 0.03 || tipAnim || (gateLin !== gateTarget && !held) || drag;
      // before the first opening both squares are completely full: rotating them is a rigid motion, so the
      // exact picture stays on screen and the solver can keep sleeping
      if (moving && everOpened) { wake(); exactTarget = 0; idle = 0; } else if (!moving) idle += dt;
      sim.flip = idle < 0.4 ? 0.92 : Math.max(0.3, 0.92 - (idle - 0.4) * 0.75);
      sim.damp = idle < 0.7 ? 0 : Math.min(3.5, (idle - 0.7) * 2.6);
      let simMs = 0;
      if (!asleep) {
        const s0 = performance.now(); simulate(sim, dt); simMs = performance.now() - s0; push(metrics.sim, simMs);
        metrics.maxBubble = Math.max(metrics.maxBubble || 0, (sim.bubbleCount || 0) * sim.h * sim.h / (dims.c * dims.c));
        let e = 0, cnt = 0; for (let p = 0; p < sim.n; p += 5) { e += sim.vx[p] ** 2 + sim.vy[p] ** 2; cnt++; }
        sim.rms = Math.sqrt(e / cnt);
        settleClock += dt;
        if (!moving && idle > 1.2 && sim.rms < 0.22 * sim.c && exactTarget === 0 && settleClock > 0.3) {
          settleClock = 0;
          exact = buildExact(true); sim.lastIoU = exact.iou;
          if (exact.iou > 0.82) exactTarget = 1;
        }
        dirty = true;
        // runtime safety net: if frames stay slow while flowing, cheapen the solver instead of stuttering
        if (metrics.sim.length > 40 && metrics.sim.length % 30 === 0) {
          const buf = scratch.recent; for (let q = 0; q < 30; q++) buf[q] = metrics.sim[metrics.sim.length - 30 + q];
          buf.sort(); const recent = buf[24];
          if (recent > SIM_BUDGET * 1.6 && sim.pressureIters > 24) { sim.pressureIters -= 6; sim.sepIters = 1; }
        }
      }
      if (exactAlpha !== exactTarget) { exactAlpha += Math.sign(exactTarget - exactAlpha) * Math.min(Math.abs(exactTarget - exactAlpha), dt * 2.6); dirty = true; }
      if (exactAlpha >= 1 && exactTarget === 1 && !asleep) asleep = true;
      if (dirty) draw();
      push(metrics.work, performance.now() - w0);
      updateText();
    }
    function updateText() {
      angleOut.value = `${((Math.round(angle * 180 / Math.PI) % 360) + 360) % 360}°`;
      const full = everOpened && exact && exactAlpha > .9 && exact.hypFill > .998;
      let step = 1, msg;
      if (gateTarget === 1 && !everOpened) { step = 1; msg = `兩個小正方形各裝滿水：a² = ${dims.a * dims.a}、b² = ${dims.b * dims.b}。按「開啟水閘」，閘板會從斜邊端慢慢收回。`; }
      else if (full) { step = 3; msg = `水剛好裝滿斜邊上的正方形，兩個小正方形清空：${dims.a}² + ${dims.b}² = ${dims.c}²（${dims.a * dims.a} + ${dims.b * dims.b} = ${dims.c * dims.c}）。`; }
      else if (gateTarget === 1) { step = 2; msg = '水閘已關上，各區的水留在原處。再開啟水閘，水才會繼續流動。'; }
      else { step = 2; msg = '水受重力往低處流。按「倒向斜邊」，或拖曳旋轉容器，讓斜邊上的正方形轉到最下方。'; }
      if (noteEl.textContent !== msg) noteEl.textContent = msg;
      [...stepsEl.children].forEach((li, k) => li.classList.toggle('is-current', k + 1 === step));
      if (DEBUG && statsEl) statsEl.textContent = `畫質 ${tier}（N=${TIERS[tier]}）粒子 ${sim.n}｜模擬 ${(metrics.sim.at(-1) || 0).toFixed(1)} ms｜子步 ${sim.lastSub || 0}｜iso ${sim.iso.toFixed(2)}｜${asleep ? '靜止' : '流動'}`;
    }

    // ---------------------------------------------------------- controls
    let tripleIndex = 0;
    function setTriple(i) {
      tripleIndex = i; dims = { a: TRIPLES[i][0], b: TRIPLES[i][1], c: TRIPLES[i][2] }; geo = makeGeometry(dims.a, dims.b);
      angle = lastAngle = 0; angVel = angAcc = 0; tipAnim = null; drag = null;
      gateTarget = 1; gateLin = 1; gateP = 1; idle = 0; everOpened = false; held = null;
      sim = createSim(dims.a, dims.b, dims.c, TIERS[tier]);
      if (!interacted) calibrate();
      exact = buildExact(false); exactAlpha = 1; exactTarget = 1; asleep = true; dirty = true;
      [...triplesEl.querySelectorAll('button')].forEach((b, k) => { b.classList.toggle('is-selected', k === i); b.setAttribute('aria-pressed', String(k === i)); });
      gateBtn.textContent = '開啟水閘'; gateBtn.setAttribute('aria-pressed', 'false');
      metrics.sim.length = 0;
    }
    function wake() {
      // waking from the exact resting picture: the water really is at rest, so discard leftover particle velocity
      // (otherwise the residual slosh is released as a visible bounce)
      if (asleep && exactAlpha >= 1) { sim.vx.fill(0); sim.vy.fill(0); }
      asleep = false;
    }
    function particleVolumes() {
      const v = [0, 0, 0];
      for (let p = 0; p < sim.n; p++) { const x = sim.x[p], y = sim.y[p]; v[y < 0 && x >= 0 ? 0 : x < 0 && y >= 0 ? 1 : 2] += sim.mass[p]; }
      return v;
    }
    function toggleGates() {
      interacted = true;
      gateTarget = gateTarget === 1 ? 0 : 1; if (!gateTarget) everOpened = true;
      gateBtn.textContent = gateTarget ? '開啟水閘' : '關閉水閘'; gateBtn.setAttribute('aria-pressed', String(!gateTarget));
      if (gateTarget === 1 && asleep && exactAlpha >= 1 && exact && everOpened) {
        // closing over water at rest: a thin shutter displaces nothing, so the water stays exactly where it is
        held = exact.compVols.slice();
        return;
      }
      held = null; wake(); exactTarget = 0;
    }
    function tipToHyp() {
      interacted = true;
      const target = hypDown(), k = Math.round((angle - target) / (2 * Math.PI)), to = target + k * 2 * Math.PI;
      tipAnim = { from: angle, to, t0: performance.now(), ms: 1100 + Math.abs(to - angle) * 900 / Math.PI };
    }
    TRIPLES.forEach(([a, b, c], i) => { const btn = document.createElement('button'); btn.type = 'button'; btn.innerHTML = `<strong>${a}・${b}・${c}</strong>`; btn.addEventListener('click', () => setTriple(i)); triplesEl.appendChild(btn); });
    gateBtn.addEventListener('click', toggleGates);
    tipBtn.addEventListener('click', tipToHyp);
    resetBtn.addEventListener('click', () => setTriple(tripleIndex));
    canvas.addEventListener('pointerdown', e => {
      const r = canvas.getBoundingClientRect(); tipAnim = null; interacted = true;
      drag = { id: e.pointerId, th: Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!drag || drag.id !== e.pointerId) return;
      const r = canvas.getBoundingClientRect(), th = Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2);
      let d = th - drag.th; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      angle -= d; drag.th = th; lastInput = e.timeStamp;
    });
    const endDrag = e => {
      if (!drag || drag.id !== e.pointerId) return;
      drag = null;
      // snap: released within 7° of the hypotenuse-down pose -> glide into it
      const target = hypDown(), k = Math.round((angle - target) / (2 * Math.PI)), to = target + k * 2 * Math.PI;
      if (Math.abs(to - angle) < 7 * Math.PI / 180) tipAnim = { from: angle, to, t0: performance.now(), ms: 450 };
    };
    canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
    new ResizeObserver(() => { layout(); }).observe(canvas);

    setTriple(0);
    requestAnimationFrame(frame);

    const pct = (arr, p) => { if (!arr.length) return 0; const s = [...arr].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))]; };
    const api = {
      setActive(v) { active = v; if (v) { W = 0; dirty = true; } },
      setTriple, toggleGates, tipToHyp, reset: () => setTriple(tripleIndex),
      setAngleDeg(d) { angle = d * Math.PI / 180; },
      stats: () => ({ tier, N: TIERS[tier], particles: sim.n, iso: sim.iso, asleep, exactAlpha, hypFill: exact ? exact.hypFill : null, iou: sim.lastIoU ?? null, angleDeg: angle * 180 / Math.PI, hypDownDeg: hypDown() * 180 / Math.PI, gateP, everOpened, held: held && held.map(v => +v.toFixed(4)), rms: sim.rms, pressureIters: sim.pressureIters,
        compartments: (() => { const cn = [0, 0, 0]; for (let p = 0; p < sim.n; p++) { const x = sim.x[p], y = sim.y[p]; cn[y < 0 && x >= 0 ? 0 : x < 0 && y >= 0 ? 1 : 2]++; } return cn; })() }),
      metrics: () => {
        const iv = metrics.intervals, mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1), sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
        return { frames: iv.length, fps: 1000 / mean(iv), intervalMean: mean(iv), intervalSD: sd(iv), p50: pct(iv, 50), p95: pct(iv, 95), p99: pct(iv, 99), max: Math.max(0, ...iv), over33: iv.filter(v => v > 33.4).length / (iv.length || 1), over22: iv.filter(v => v > 22.2).length / (iv.length || 1), simMean: mean(metrics.sim), simP95: pct(metrics.sim, 95), workMean: mean(metrics.work), workP95: pct(metrics.work, 95), latencyMean: mean(metrics.latency), latencyP95: pct(metrics.latency, 95), latencyN: metrics.latency.length, maxBubbleOfC2: metrics.maxBubble || 0 };
      },
      resetMetrics() { for (const k in metrics) if (Array.isArray(metrics[k])) metrics[k].length = 0; metrics.maxBubble = 0; },
    };
    return api;
  }
  window.createFluidLab = createFluidLab;
})();
