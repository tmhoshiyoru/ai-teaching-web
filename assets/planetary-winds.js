(() => {
  const canvas = document.querySelector('#earth-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const image = new Image();
  // A same-document data URL keeps the canvas exportable when this lesson is
  // opened directly from file:// as well as when it is hosted online.
  image.src = window.EARTH_TEXTURE_DATA || '../assets/earth-nasa-blue-marble.jpg';
  const tilt = document.querySelector('#tilt-control');
  const spin = document.querySelector('#spin-control');
  const orbit = document.querySelector('#orbit-control');
  const position = document.querySelector('#orbit-position');
  const tiltValue = document.querySelector('#tilt-value');
  const orbitValue = document.querySelector('#orbit-value');
  const observation = document.querySelector('#observation-text');
  const previewImage = document.querySelector('#earth-preview');
  document.querySelectorAll('.showcase-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.showcase-tab').forEach(item => item.setAttribute('aria-selected', String(item === tab)));
      document.querySelectorAll('.showcase-tab-panel').forEach(panel => { panel.hidden = panel.id !== tab.getAttribute('aria-controls'); });
      if (tab.id === 'tab-earth-winds') requestAnimationFrame(() => { resize(); drawEarth(performance.now()); });
    });
  });
  let yaw = -0.22;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let lastFrame = 0;
  let orbitAngle = 0;
  let spinAngle = 0;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const rotatePoint = (lon, lat, tiltRad, yawRad) => {
    const cLat = Math.cos(lat);
    const x0 = cLat * Math.sin(lon + yawRad);
    const y0 = Math.sin(lat);
    // Tip the complete globe in the screen plane. The geographic axis is part
    // of this rotation, so continents and every surface layer tilt together.
    const x = x0 * Math.cos(tiltRad) - y0 * Math.sin(tiltRad);
    const y = x0 * Math.sin(tiltRad) + y0 * Math.cos(tiltRad);
    const z = cLat * Math.cos(lon + yawRad);
    return [x, y, z];
  };

  const drawSunlight = (cx, cy, radius, target) => {
    // Keep the Sun and its rays in a fixed horizontal direction. The target
    // comes from the seasonal subsolar latitude projected onto the tilted globe.
    const directOffset = cy - target.y;
    const sunX = Math.max(30, cx - radius - 54);
    const sunY = cy - directOffset;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(255,199,105,.72)';
    ctx.shadowBlur = 9;
    const raySpread = Math.min(radius * .34, (radius - Math.abs(directOffset)) * .85);
    for (const fraction of [-.72, -.45, -.18, .12, .4, .68]) {
      const offset = directOffset + fraction * raySpread;
      const halfChord = Math.sqrt(Math.max(0, radius * radius - offset * offset));
      const startX = sunX + 23;
      const startY = cy - offset;
      const endX = cx - halfChord;
      const endY = cy - offset;
      ctx.strokeStyle = 'rgba(255,218,141,.42)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
    }
    const targetX = target.x;
    const targetY = target.y;
    ctx.strokeStyle = 'rgba(255,247,198,.98)';
    ctx.lineWidth = 3.4;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(sunX + 23, sunY);
    ctx.lineTo(targetX, targetY);
    ctx.stroke();
    const halo = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, 34);
    halo.addColorStop(0, 'rgba(255,250,221,1)');
    halo.addColorStop(.2, 'rgba(255,213,130,.98)');
    halo.addColorStop(.56, 'rgba(255,174,83,.38)');
    halo.addColorStop(1, 'rgba(255,174,83,0)');
    ctx.shadowBlur = 18;
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(sunX, sunY, 34, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff5c9';
    ctx.beginPath(); ctx.arc(sunX, sunY, 10, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tagX = sunX + 37, tagY = sunY - 16;
    ctx.fillStyle = 'rgba(255,248,225,.96)';
    ctx.beginPath(); ctx.roundRect(tagX - 24, tagY - 9, 48, 18, 7); ctx.fill();
    ctx.fillStyle = '#59452c'; ctx.fillText('直射光', tagX, tagY);
    ctx.restore();
    return { x: targetX, y: targetY, inwardX: (cx - targetX) / radius, inwardY: (cy - targetY) / radius };
  };

  const drawSubsolarMarker = (point, radius) => {
    ctx.save();
    ctx.setLineDash([]);
    ctx.shadowColor = 'rgba(255,211,112,.9)';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#fff7d2';
    ctx.strokeStyle = '#d58a37';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(point.x, point.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0;
    const label = '直射點';
    ctx.font = '700 12px system-ui, sans-serif';
    const width = ctx.measureText(label).width + 16;
    const x = point.x + point.inwardX * 22;
    const y = point.y + point.inwardY * 22;
    ctx.fillStyle = 'rgba(255,248,225,.96)';
    ctx.strokeStyle = 'rgba(143,91,39,.8)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x - width / 2, y - 10, width, 20, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#59452c';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y);
    ctx.restore();
  };

  const drawTriangle = (points, uvs) => {
    const [a, b, c] = points;
    const [ua, ub, uc] = uvs;
    const denom = ua[0] * (ub[1] - uc[1]) + ub[0] * (uc[1] - ua[1]) + uc[0] * (ua[1] - ub[1]);
    if (Math.abs(denom) < 0.0001) return;
    const ax = (a[0] * (ub[1] - uc[1]) + b[0] * (uc[1] - ua[1]) + c[0] * (ua[1] - ub[1])) / denom;
    const bx = (a[1] * (ub[1] - uc[1]) + b[1] * (uc[1] - ua[1]) + c[1] * (ua[1] - ub[1])) / denom;
    const ay = (a[0] * (uc[0] - ub[0]) + b[0] * (ua[0] - uc[0]) + c[0] * (ub[0] - ua[0])) / denom;
    const by = (a[1] * (uc[0] - ub[0]) + b[1] * (ua[0] - uc[0]) + c[1] * (ub[0] - ua[0])) / denom;
    const ac = (a[0] * (ub[0] * uc[1] - uc[0] * ub[1]) + b[0] * (uc[0] * ua[1] - ua[0] * uc[1]) + c[0] * (ua[0] * ub[1] - ub[0] * ua[1])) / denom;
    const bc = (a[1] * (ub[0] * uc[1] - uc[0] * ub[1]) + b[1] * (uc[0] * ua[1] - ua[0] * uc[1]) + c[1] * (ua[0] * ub[1] - ub[0] * ua[1])) / denom;
    const centerX = (a[0] + b[0] + c[0]) / 3;
    const centerY = (a[1] + b[1] + c[1]) / 3;
    const clipPoints = [a, b, c].map(([x, y]) => {
      const dx = x - centerX, dy = y - centerY, length = Math.hypot(dx, dy) || 1;
      return [x + dx / length * 1.15, y + dy / length * 1.15];
    });
    ctx.save();
    ctx.beginPath(); ctx.moveTo(...clipPoints[0]); ctx.lineTo(...clipPoints[1]); ctx.lineTo(...clipPoints[2]); ctx.closePath(); ctx.clip();
    ctx.transform(ax, bx, ay, by, ac, bc);
    ctx.drawImage(image, 0, 0);
    ctx.restore();
  };

  const drawPressureBand = (latStart, latEnd, fill, tiltRad, yawRad, cx, cy, radius) => {
    const points = [];
    const steps = 44;
    for (let i = 0; i <= steps; i++) {
      const lon = -1.56 + 3.12 * i / steps;
      const [x, y] = rotatePoint(lon, latEnd, tiltRad, yawRad);
      points.push([cx + radius * x, cy - radius * y]);
    }
    for (let i = steps; i >= 0; i--) {
      const lon = -1.56 + 3.12 * i / steps;
      const [x, y] = rotatePoint(lon, latStart, tiltRad, yawRad);
      points.push([cx + radius * x, cy - radius * y]);
    }
    ctx.beginPath(); ctx.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  };

  const drawPressureLabel = (lat, text, fill, tiltRad, yawRad, cx, cy, radius) => {
    const [x, y, z] = rotatePoint(0, lat, tiltRad, yawRad);
    if (z < .12) return;
    const px = cx + radius * x, py = cy - radius * y;
    ctx.save(); ctx.font = '700 9px Huninn, sans-serif';
    const width = ctx.measureText(text).width + 12;
    ctx.fillStyle = 'rgba(255,254,250,.9)'; ctx.strokeStyle = fill; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(px - width / 2, py - 8, width, 16, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#34483d'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, px, py + .4);
    ctx.restore();
  };

  const drawVerticalAir = (lat, lon, rising, tiltRad, yawRad, cx, cy, radius) => {
    const [x, y, z] = rotatePoint(lon, lat, tiltRad, yawRad);
    if (z < .16) return;
    const px = cx + radius * x, py = cy - radius * y;
    const nx = x / Math.hypot(x, y), ny = -y / Math.hypot(x, y);
    const length = Math.max(14, radius * .085);
    const startX = px + nx * (rising ? 1 : length);
    const startY = py + ny * (rising ? 1 : length);
    const endX = px + nx * (rising ? length : 1);
    const endY = py + ny * (rising ? length : 1);
    const color = rising ? '#c83c32' : '#167bb4';
    ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(startX, startY); ctx.lineTo(endX, endY); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(startX, startY); ctx.lineTo(endX, endY); ctx.stroke();
    const angle = Math.atan2(endY - startY, endX - startX);
    ctx.translate(endX, endY); ctx.rotate(angle); ctx.fillStyle = color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-5, -5); ctx.lineTo(-5, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  };

  const drawEarth = (time) => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    const radius = Math.min(w * 0.355, h * 0.405, 235);
    const cx = w * 0.52, cy = h * 0.48;
    const tiltRad = Number(tilt.value) * Math.PI / 180;
    const earthYaw = yaw + spinAngle;
    // The surface lesson overlay follows manual globe movement but does not
    // spin out of view when the automatic Earth rotation is running.
    const overlayYaw = yaw;
    const orbitDeg = Number(position.value);
    const orbitRad = orbitDeg * Math.PI / 180;
    // Seasonal migration is tied to axial tilt and orbital position. At 0° tilt,
    // the idealized belts stay centered; a larger tilt makes their shift visible.
    const solarDeclination = Math.asin(Math.sin(tiltRad) * Math.sin(orbitRad));
    const seasonalShift = solarDeclination * .58;
    const [subsolarX, subsolarY] = rotatePoint(-Math.PI / 2 - overlayYaw, solarDeclination, tiltRad, overlayYaw);
    const directPoint = drawSunlight(cx, cy, radius, { x: cx + radius * subsolarX, y: cy - radius * subsolarY });
    if (image.complete && image.naturalWidth) {
      const cols = 32, rows = 16;
      const vertices = [];
      for (let row = 0; row <= rows; row++) {
        const lat = Math.PI / 2 - row / rows * Math.PI;
        const line = [];
        for (let col = 0; col <= cols; col++) {
          const lon = -Math.PI + col / cols * Math.PI * 2;
          const [x, y, z] = rotatePoint(lon, lat, tiltRad, earthYaw);
          line.push({ x: cx + radius * x, y: cy - radius * y, z, u: col / cols, v: row / rows });
        }
        vertices.push(line);
      }
      // Paint far-side triangles first so the visible hemisphere remains continuous.
      const tris = [];
      for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
        const a = vertices[row][col], b = vertices[row][col + 1], c = vertices[row + 1][col], d = vertices[row + 1][col + 1];
        tris.push([a, c, b], [b, c, d]);
      }
      tris.sort((a, b) => (a[0].z + a[1].z + a[2].z) - (b[0].z + b[1].z + b[2].z));
      for (const tri of tris) {
        if ((tri[0].z + tri[1].z + tri[2].z) / 3 <= 0) continue;
        drawTriangle(tri.map(p => [p.x, p.y]), tri.map(p => [p.u * image.naturalWidth, p.v * image.naturalHeight]));
      }
    } else {
      ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.fillStyle = '#a7c7b0'; ctx.fill();
    }

    // Daylight changes as the tilted Earth moves around its orbit.
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.clip();
    const shade = ctx.createLinearGradient(cx - radius, cy, cx + radius, cy);
    shade.addColorStop(0, 'rgba(255,239,188,.03)');
    shade.addColorStop(.46, 'rgba(255,239,188,.02)');
    shade.addColorStop(.53, 'rgba(11,20,34,.14)');
    shade.addColorStop(.68, 'rgba(11,20,34,.32)');
    shade.addColorStop(1, 'rgba(5,12,26,.62)');
    ctx.fillStyle = shade; ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.clip();
    ctx.beginPath(); ctx.moveTo(cx, cy - radius); ctx.lineTo(cx, cy + radius);
    ctx.strokeStyle = 'rgba(255,235,185,.24)'; ctx.lineWidth = 1; ctx.setLineDash([4, 5]); ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();

    // Pressure belts are painted directly onto the globe, above the NASA map and below the wind arrows.
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.clip();
    const rad = degrees => degrees * Math.PI / 180;
    const clampLat = value => Math.max(-89, Math.min(89, value));
    const belt = (center, halfWidth, fill) => drawPressureBand(
      rad(clampLat(center - halfWidth)), rad(clampLat(center + halfWidth)), fill,
      tiltRad, overlayYaw, cx, cy, radius
    );
    [-1, 1].forEach(hemisphere => {
      belt(hemisphere * 80 + seasonalShift, 8, 'rgba(231,134,166,.28)');
      belt(hemisphere * 60 + seasonalShift, 8, 'rgba(84,192,224,.27)');
      belt(hemisphere * 30 + seasonalShift, 8, 'rgba(231,134,166,.30)');
    });
    belt(seasonalShift, 14, 'rgba(77,184,221,.34)');
    const label = (lat, text, color) => drawPressureLabel(rad(clampLat(lat)), text, color, tiltRad, overlayYaw, cx, cy, radius);
    label(seasonalShift, '赤道低壓', '#3999b7');
    [-1, 1].forEach(hemisphere => {
      label(hemisphere * 30 + seasonalShift, '高壓', '#cc6682');
      label(hemisphere * 60 + seasonalShift, '低壓', '#3999b7');
    });
    if (spin.checked) {
      [0, -60, 60].forEach((lat, index) => drawVerticalAir(rad(lat + seasonalShift), index === 0 ? -.82 : .92, true, tiltRad, overlayYaw, cx, cy, radius));
      [-90, -30, 30, 90].forEach(lat => drawVerticalAir(rad(clampLat(lat + seasonalShift)), lat % 60 ? -.92 : .92, false, tiltRad, overlayYaw, cx, cy, radius));
    } else {
      [-90, 90].forEach((lat, index) => drawVerticalAir(rad(clampLat(lat + seasonalShift)), index ? .86 : -.86, false, tiltRad, overlayYaw, cx, cy, radius));
      drawVerticalAir(rad(seasonalShift), 0, true, tiltRad, overlayYaw, cx, cy, radius);
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.clip();
    const drawFlow = (lat, direction, color, offset = 0) => {
      ctx.beginPath();
      let started = false;
      const steps = 70;
      for (let i = 0; i <= steps; i++) {
        const lon = -1.45 + (i / steps) * 2.9;
        const bend = spin.checked ? Math.sin(lon * 1.4 + offset) * 0.055 * Math.sign(lat) : Math.sin(lon * 2 + offset) * 0.025;
        const latAt = lat + bend + seasonalShift;
        const [x, y, z] = rotatePoint(lon, latAt, tiltRad, overlayYaw);
        if (z <= .03) { started = false; continue; }
        const px = cx + radius * x, py = cy - radius * y;
        if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
      }
      ctx.save(); ctx.strokeStyle = 'rgba(28,47,38,.82)'; ctx.lineWidth = Math.max(5, radius * .035); ctx.lineCap = 'round'; ctx.stroke();
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(3.2, radius * .022); ctx.stroke(); ctx.restore();
      // Several tangent-aligned arrowheads make the direction easy to read on the curved surface.
      for (const arrowLon of [-.62, -.05, .52]) {
        const [x1, y1, z1] = rotatePoint(arrowLon, lat + seasonalShift, tiltRad, overlayYaw);
        const [x2, y2, z2] = rotatePoint(arrowLon + direction * .045, lat + seasonalShift, tiltRad, overlayYaw);
        if (Math.min(z1, z2) <= .08) continue;
        const px = cx + radius * x1, py = cy - radius * y1;
        const angle = Math.atan2(-radius * (y2 - y1), radius * (x2 - x1));
        ctx.save(); ctx.translate(px, py); ctx.rotate(angle); ctx.fillStyle = '#fffdf4';
        ctx.strokeStyle = '#273c31'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, -5.5); ctx.lineTo(-6, 5.5); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      }
    };
    if (spin.checked) {
      [-.72, -.38, -.12, .12, .38, .72].forEach((lat, index) => drawFlow(lat, Math.abs(lat) > .55 || Math.abs(lat) < .22 ? -1 : 1, Math.abs(lat) > .55 ? '#f3b48d' : '#f6e6a8', index));
    } else {
      // With rotation removed, emphasize the simplified pole-to-equator surface return flow.
      [-1, 1].forEach(sign => {
        for (const lon of [-.8, -.35, .35, .8]) {
          ctx.beginPath();
          let started = false;
          for (let i = 0; i <= 35; i++) {
            const lat = sign * (.92 - i / 35 * .73) + seasonalShift;
            const [x, y, z] = rotatePoint(lon + Math.sin(i / 35 * Math.PI) * .08, lat, tiltRad, overlayYaw);
            if (z <= .03) { started = false; continue; }
            const px = cx + radius * x, py = cy - radius * y;
            if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = '#f5e8bd'; ctx.lineWidth = Math.max(1.5, radius * .012); ctx.stroke();
          const arrowIndex = 19;
          const arrowLatA = sign * (.92 - arrowIndex / 35 * .73) + seasonalShift;
          const arrowLatB = sign * (.92 - (arrowIndex + 1) / 35 * .73) + seasonalShift;
          const [ax, ay, az] = rotatePoint(lon + .08, arrowLatA, tiltRad, overlayYaw);
          const [bx, by, bz] = rotatePoint(lon + .08, arrowLatB, tiltRad, overlayYaw);
          if (Math.min(az, bz) > .12) {
            const px = cx + radius * (ax + bx) / 2, py = cy - radius * (ay + by) / 2;
            const angle = Math.atan2(-radius * (by - ay), radius * (bx - ax));
            ctx.save(); ctx.translate(px, py); ctx.rotate(angle); ctx.fillStyle = '#fffdf4';
            ctx.strokeStyle = '#34483d'; ctx.lineWidth = 1.2; ctx.beginPath();
            ctx.moveTo(7, 0); ctx.lineTo(-5, -4); ctx.lineTo(-5, 4); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
          }
        }
      });
    }
    ctx.restore();
    ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(39,61,51,.72)'; ctx.lineWidth = 2; ctx.stroke();
    // Axis indicator
    const axisLength = radius * 1.16;
    // Match the north pole's screen position after rotatePoint(): positive
    // tilt moves it toward the upper-left in canvas coordinates.
    const ax = -Math.sin(tiltRad) * axisLength, ay = Math.cos(tiltRad) * axisLength;
    ctx.beginPath(); ctx.moveTo(cx - ax, cy + ay); ctx.lineTo(cx + ax, cy - ay); ctx.strokeStyle = 'rgba(248,245,225,.95)'; ctx.lineWidth = 2.2; ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
    drawSubsolarMarker(directPoint, radius);
    if (previewImage && !previewImage.dataset.captured && image.complete && canvas.width > 0) {
      try {
        previewImage.src = canvas.toDataURL('image/png');
        previewImage.dataset.captured = 'true';
      } catch (error) {
        // A failed thumbnail must never interrupt the animation loop.
        previewImage.dataset.captureError = 'true';
      }
    }
  };

  const capturePreview = () => {
    if (!previewImage || previewImage.dataset.captured || !image.complete || !image.naturalWidth) return;
    const panel = document.querySelector('#panel-earth-winds');
    const wasHidden = Boolean(panel?.hidden);
    if (wasHidden) panel.hidden = false;
    resize();
    drawEarth(performance.now());
    if (wasHidden) panel.hidden = true;
  };

  const updateText = () => {
    const angle = Number(tilt.value);
    const deg = Number(position.value);
    const season = deg < 45 || deg >= 315 ? '春分附近' : deg < 135 ? '夏至附近' : deg < 225 ? '秋分附近' : '冬至附近';
    tiltValue.value = `${angle.toFixed(1)}°`;
    orbitValue.value = season;
    const rotationText = spin.checked ? '自轉開啟，地面風沿緯線呈東西向偏轉' : '自轉關閉，地面風改以由極地流向赤道的南北向箭線表示';
    const tiltText = angle < 2 ? '地軸接近垂直，公轉時日照與風帶南北移動很小' : `傾角 ${angle.toFixed(1)}°，公轉會讓日照集中區與理想化風帶南北移動`;
    observation.textContent = `${season}；${tiltText}。${rotationText}。${orbit.checked ? '公轉已啟動，觀察色帶和日照如何隨季節移動。' : '公轉暫停；拖曳公轉位置滑桿可比較季節。'}氣流只表示概念方向，不代表實際風速。`;
  };

  const frame = (time) => {
    const delta = Math.min((time - lastFrame) / 1000 || 0, .05); lastFrame = time;
    if (!dragging && spin.checked) spinAngle += delta * .22;
    if (orbit.checked) {
      orbitAngle += delta * 14.4;
      if (orbitAngle >= 360) {
        orbitAngle = 360;
        position.value = '360';
        orbit.checked = false;
      } else position.value = String(Math.round(orbitAngle));
      updateText();
    } else orbitAngle = Number(position.value);
    if (time - frame.lastDraw > 45 || !frame.lastDraw) { drawEarth(time); frame.lastDraw = time; }
    requestAnimationFrame(frame);
  };

  tilt.addEventListener('input', () => { updateText(); drawEarth(0); });
  spin.addEventListener('change', () => { updateText(); drawEarth(0); });
  orbit.addEventListener('change', () => {
    if (orbit.checked && orbitAngle >= 360) { orbitAngle = 0; position.value = '0'; }
    else orbitAngle = Number(position.value);
    updateText();
  });
  position.addEventListener('input', () => { orbitAngle = Number(position.value); updateText(); drawEarth(0); });
  document.querySelector('#reset-earth').addEventListener('click', () => { yaw = -.22; spinAngle = 0; tilt.value = '23.5'; spin.checked = true; orbit.checked = false; position.value = '0'; orbitAngle = 0; updateText(); drawEarth(0); });
  canvas.addEventListener('pointerdown', event => { dragging = true; lastX = event.clientX; lastY = event.clientY; canvas.setPointerCapture(event.pointerId); });
  canvas.addEventListener('pointermove', event => { if (!dragging) return; yaw += (event.clientX - lastX) * .009; lastX = event.clientX; lastY = event.clientY; drawEarth(0); });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  new ResizeObserver(() => { resize(); drawEarth(0); }).observe(canvas);
  image.addEventListener('load', () => { capturePreview(); resize(); drawEarth(0); });
  image.addEventListener('error', () => { canvas.setAttribute('aria-label', '地球底圖載入失敗，請檢查本機素材路徑'); });
  updateText(); resize(); requestAnimationFrame(frame);
})();
