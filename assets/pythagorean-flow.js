(() => {
  const canvas = document.getElementById('pythagorean-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const choices = [...document.querySelectorAll('.triple-choice')];
  const gateButton = document.getElementById('water-gates');
  const resetButton = document.getElementById('reset-pythagorean');
  const angleOutput = document.getElementById('triangle-angle-value');
  const observation = document.getElementById('pythagorean-observation');

  let dims = { a: 3, b: 4, c: 5 };
  let angle = 0;
  let gatesOpen = false;
  let geometry = {};
  let viewTransform = { scale: 1, offsetX: 0, offsetY: 0 };
  let cssWidth = 0;
  let cssHeight = 0;
  let pixelRatio = 0;
  let lastTime = 0;
  let pointer = null;
  let lastNote = '';
  let liquidAngle = 0;
  let liquidAngularVelocity = 0;

  const add = (p, q) => ({ x: p.x + q.x, y: p.y + q.y });
  const mul = (p, k) => ({ x: p.x * k, y: p.y * k });

  function polygonArea(poly) {
    let sum = 0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      sum += p.x * q.y - q.x * p.y;
    }
    return Math.abs(sum) / 2;
  }

  function makeGeometry() {
    const { a, b } = dims;
    const A = { x: 0, y: 0 };
    const B = { x: a, y: 0 };
    const C = { x: 0, y: b };
    const legASquare = [A, B, { x: a, y: -a }, { x: 0, y: -a }];
    const legBSquare = [A, C, { x: -b, y: b }, { x: -b, y: 0 }];
    const outward = { x: b, y: a };
    const hypSquare = [C, B, add(B, outward), add(C, outward)];
    const triangle = [A, B, C];
    const D = add(B, outward), E = add(C, outward);
    const mainBasin = [A, B, D, E, C];
    const outline = [A, { x: 0, y: -a }, { x: a, y: -a }, B, D, E, C, { x: -b, y: b }, { x: -b, y: 0 }];
    const bounds = outline.reduce((box, point) => ({
      minX: Math.min(box.minX, point.x), maxX: Math.max(box.maxX, point.x),
      minY: Math.min(box.minY, point.y), maxY: Math.max(box.maxY, point.y)
    }), { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
    // This point is always mapped to the canvas center, so rotation never
    // makes the vessel orbit around a changing bounding-box center.
    const pivot = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
    geometry = { A, B, C, legASquare, legBSquare, hypSquare, triangle, mainBasin, outline, pivot };
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (Math.abs(rect.width - cssWidth) < .5 && Math.abs(rect.height - cssHeight) < .5 && pixelRatio === dpr) return;
    cssWidth = rect.width; cssHeight = rect.height;
    pixelRatio = dpr;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function transform(p, scale) {
    const x = p.x - geometry.pivot.x;
    const y = p.y - geometry.pivot.y;
    const c = Math.cos(angle), s = Math.sin(angle);
    const rx = x * c - y * s, ry = x * s + y * c;
    return { x: viewTransform.offsetX + scale * rx, y: viewTransform.offsetY - scale * ry };
  }

  function updateViewTransform() {
    // Fit the farthest corner so the vessel stays inside the canvas at every
    // angle without moving its rotation axis away from the canvas center.
    const radius = Math.max(...geometry.outline.map(p => Math.hypot(p.x - geometry.pivot.x, p.y - geometry.pivot.y)));
    const pad = 54;
    const scale = Math.max(.1, Math.min((cssWidth - pad * 2) / (2 * radius), (cssHeight - pad * 2) / (2 * radius)));
    viewTransform = {
      scale,
      offsetX: cssWidth / 2,
      offsetY: cssHeight / 2
    };
    return scale;
  }

  function path(poly, scale) {
    ctx.beginPath();
    poly.forEach((p, i) => { const s = transform(p, scale); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
    ctx.closePath();
  }

  function drawShape(scale, dt) {
    const { legASquare, legBSquare, mainBasin } = geometry;
    // The triangle and the c² square are one uninterrupted basin.
    [[legASquare, '#b7e8ed'], [legBSquare, '#b7e8ed'], [mainBasin, '#fff8e9']].forEach(([poly, fill]) => {
      path(poly, scale); ctx.fillStyle = fill; ctx.fill();
    });

    drawLiquid(scale, dt);

    // Only the outside wall is drawn; the triangle and hypotenuse square remain connected.
    path(geometry.outline, scale); ctx.lineWidth = 2.5; ctx.strokeStyle = '#355b4b'; ctx.stroke();
    // The triangle stays visible as a dashed guide. It never clips or divides
    // the shared water surface.
    path(geometry.triangle, scale);
    ctx.save(); ctx.setLineDash([4, 6]); ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(53,91,75,.72)'; ctx.stroke(); ctx.restore();

    // Gates sit on the two leg edges and visibly change state without drawing flow routes.
    drawGate(geometry.A, geometry.B, scale);
    drawGate(geometry.A, geometry.C, scale);
    drawMathLabels(scale);
  }

  function drawGate(p, q, scale) {
    if (gatesOpen) return;
    const a = transform(p, scale), b = transform(q, scale);
    ctx.save(); ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.strokeStyle = '#9b5947';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.stroke(); ctx.restore();
  }

  function textAt(text, p, scale, color = '#315644', fontSize = 15) {
    const s = transform(p, scale);
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(-angle);
    ctx.fillStyle = color; ctx.font = `700 ${Math.max(11, Math.min(fontSize, scale * 1.1))}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 0, 0); ctx.restore();
  }

  function areaBadge(text, p, scale, color) {
    const s = transform(p, scale);
    const size = Math.max(11, Math.min(17, scale * 1.1));
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(-angle);
    ctx.font = `700 ${size}px system-ui, sans-serif`;
    const width = ctx.measureText(text).width + 14, height = size + 10;
    ctx.beginPath(); ctx.roundRect(-width / 2, -height / 2, width, height, 7);
    ctx.fillStyle = 'rgba(255,255,250,.88)'; ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(49,86,68,.35)'; ctx.stroke();
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  function drawMathLabels(scale) {
    const { a, b, c } = dims;
    const g = geometry;
    areaBadge('a²', { x: a / 2, y: -a / 2 }, scale, '#175d71');
    areaBadge('b²', { x: -b / 2, y: b / 2 }, scale, '#175d71');
    const hypCenter = g.hypSquare.reduce((sum, p) => add(sum, mul(p, .25)), { x: 0, y: 0 });
    areaBadge('c²', hypCenter, scale, '#7b5b2d');

    // Put each side length close to its matching triangle edge.
    textAt(`${a}`, { x: a / 2, y: .25 }, scale, '#263c35', 14);
    textAt(`${b}`, { x: .25, y: b * .42 }, scale, '#263c35', 14);
    const cMid = { x: a / 2, y: b / 2 };
    const outsideNormal = { x: b / c, y: a / c };
    textAt(`${c}`, add(cMid, mul(outsideNormal, .8)), scale, '#263c35', 14);
  }

  function heightOnLiquidPlane(p) {
    return p.x * Math.sin(liquidAngle) + p.y * Math.cos(liquidAngle);
  }

  function clipBelowLevel(poly, level) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const hp = heightOnLiquidPlane(p), hq = heightOnLiquidPlane(q);
      const pIn = hp <= level, qIn = hq <= level;
      if (pIn) out.push(p);
      if (pIn !== qIn) {
        const t = (level - hp) / (hq - hp);
        out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      }
    }
    return out;
  }

  function settledWaterLevel() {
    const regions = [geometry.legASquare, geometry.legBSquare, geometry.mainBasin];
    const heights = regions.flatMap(poly => poly.map(heightOnLiquidPlane));
    let low = Math.min(...heights), high = Math.max(...heights);
    const wantedArea = dims.a * dims.a + dims.b * dims.b;
    for (let i = 0; i < 48; i++) {
      const middle = (low + high) / 2;
      const area = regions.reduce((sum, poly) => sum + polygonArea(clipBelowLevel(poly, middle)), 0);
      if (area < wantedArea) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  }

  function drawSettledLiquid(scale) {
    const level = settledWaterLevel();
    const water = ctx.createLinearGradient(0, cssHeight * .35, 0, cssHeight * .82);
    water.addColorStop(0, '#74d9df');
    water.addColorStop(.45, '#35aec2');
    water.addColorStop(1, '#207c9e');
    ctx.fillStyle = water;
    [geometry.legASquare, geometry.legBSquare, geometry.mainBasin].forEach(poly => {
      const liquid = clipBelowLevel(poly, level);
      if (liquid.length < 3) return;
      ctx.beginPath();
      liquid.forEach((p, i) => { const point = transform(p, scale); i ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y); });
      ctx.closePath();
      ctx.fill();
    });
  }

  function drawLiquid(scale, dt) {
    if (gatesOpen) {
      drawSettledLiquid(scale);
      return;
    }
    const water = ctx.createLinearGradient(0, cssHeight * .25, 0, cssHeight * .8);
    water.addColorStop(0, 'rgba(113,219,224,.94)');
    water.addColorStop(.48, 'rgba(46,167,194,.96)');
    water.addColorStop(1, 'rgba(25,120,161,.98)');
    ctx.fillStyle = water;
    [geometry.legASquare, geometry.legBSquare].forEach(poly => { path(poly, scale); ctx.fill(); });
  }

  function stepLiquid(dt) {
    const stiffness = 24, damping = 8.5;
    const difference = Math.atan2(Math.sin(angle - liquidAngle), Math.cos(angle - liquidAngle));
    liquidAngularVelocity += (difference * stiffness - liquidAngularVelocity * damping) * dt;
    liquidAngle += liquidAngularVelocity * dt;
  }

  function updateNote() {
    let msg;
    if (!gatesOpen) msg = `目前選擇 ${dims.a}、${dims.b}、${dims.c} 三角形。兩個小正方形各自蓄水，打開水閘後讓水進入連通容器。`;
    else msg = '兩條短邊整段開放，整個容器相通。水面先晃動，再依重力重新平衡。';
    if (msg !== lastNote && observation) { observation.textContent = msg; lastNote = msg; }
  }

  function draw(time) {
    resize();
    const dt = Math.min(.025, lastTime ? (time - lastTime) / 1000 : .016);
    lastTime = time;
    if (cssWidth && cssHeight) {
      stepLiquid(dt);
      ctx.clearRect(0, 0, cssWidth, cssHeight);
      drawShape(updateViewTransform(), dt);
    }
    requestAnimationFrame(draw);
  }

  function setTriple(button) {
    choices.forEach(item => item.classList.toggle('is-selected', item === button));
    dims = { a: Number(button.dataset.a), b: Number(button.dataset.b), c: Number(button.dataset.c) };
    angle = 0; gatesOpen = false;
    if (gateButton) { gateButton.setAttribute('aria-pressed', 'false'); gateButton.textContent = '開啟水閘'; }
    makeGeometry(); liquidAngle = 0; liquidAngularVelocity = 0; updateNote();
    if (angleOutput) angleOutput.value = '0°';
  }

  choices.forEach(button => button.addEventListener('click', () => setTriple(button)));
  gateButton?.addEventListener('click', () => {
    gatesOpen = !gatesOpen;
    if (gatesOpen) {
      // A brief surge gives the shared liquid surface visible motion, then
      // gravity settles it into one crisp level across the open container.
      liquidAngle = angle + .48;
      liquidAngularVelocity = 0;
    } else {
      liquidAngle = angle;
      liquidAngularVelocity = 0;
    }
    gateButton.setAttribute('aria-pressed', String(gatesOpen));
    gateButton.textContent = gatesOpen ? '關閉水閘' : '開啟水閘';
    updateNote();
  });
  resetButton?.addEventListener('click', () => {
    angle = 0; liquidAngle = 0; liquidAngularVelocity = 0;
    gatesOpen = false;
    if (gateButton) { gateButton.setAttribute('aria-pressed', 'false'); gateButton.textContent = '開啟水閘'; }
    if (angleOutput) angleOutput.value = '0°';
    updateNote();
  });

  canvas.addEventListener('pointerdown', event => {
    const rect = canvas.getBoundingClientRect();
    pointer = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top, theta: Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2) };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    const rect = canvas.getBoundingClientRect();
    const theta = Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2);
    let delta = theta - pointer.theta;
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    angle = ((angle - delta) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    pointer.theta = theta;
    const degrees = ((Math.round(angle * 180 / Math.PI) % 360) + 360) % 360;
    if (angleOutput) angleOutput.value = `${degrees}°`;
  });
  const endDrag = event => { if (pointer?.id === event.pointerId) pointer = null; };
  canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);

  makeGeometry();
  const sizeObserver = new ResizeObserver(resize);
  sizeObserver.observe(canvas);
  if (canvas.parentElement) sizeObserver.observe(canvas.parentElement);
  window.addEventListener('resize', resize);
  resize(); updateNote(); requestAnimationFrame(draw);
})();
