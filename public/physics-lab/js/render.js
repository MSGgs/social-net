/* Отрисовка мира на Canvas. Рисуем сами (не Matter.Render), чтобы колёса, пружины,
   верёвки и грузы выглядели как детали, а не как отладочные контуры.
   Позиции всегда берутся из тел Matter.js — так картинка синхронна с физикой. */
(function (Lab) {
  'use strict';
  const { Constraint } = Matter;
  const U = Lab.U;

  const Render = {};

  Render.camera = { x: 0, y: 0, zoom: 1 }; // x,y — мировая точка в центре экрана

  Render.palette = {
    bg: '#0e1420', grid: 'rgba(120,150,200,0.07)', gridMajor: 'rgba(120,150,200,0.14)',
    select: '#ffd166', joint: '#e7ecf5', spring: '#62d6ff', rope: '#e0c48a', goal: '#2bd47d',
    text: '#c7d2e6',
  };

  Render.worldToScreen = (cv, p) => {
    const c = Render.camera;
    return { x: (p.x - c.x) * c.zoom + cv.clientWidth / 2, y: (p.y - c.y) * c.zoom + cv.clientHeight / 2 };
  };
  Render.screenToWorld = (cv, p) => {
    const c = Render.camera;
    return { x: (p.x - cv.clientWidth / 2) / c.zoom + c.x, y: (p.y - cv.clientHeight / 2) / c.zoom + c.y };
  };

  /** Подогнать камеру так, чтобы была видна вся сцена. */
  Render.fit = (cv, scene, pad = 60) => {
    pad = Math.min(pad, cv.clientWidth * 0.04 + 6);
    if (scene.viewBox) {
      // сцена может подсказать, какую область показать сначала (например, длинная трасса)
      const v = scene.viewBox;
      const zoom = Math.min((cv.clientWidth - pad * 2) / (v.x2 - v.x1), (cv.clientHeight - pad * 2) / (v.y2 - v.y1));
      Render.camera.zoom = U.clamp(zoom, 0.15, 2.2);
      Render.camera.x = (v.x1 + v.x2) / 2;
      Render.camera.y = (v.y1 + v.y2) / 2;
      return;
    }
    const objs = scene.objects.filter((o) => !(o.id === 'ground' && o.w > 1500));
    const list = objs.length ? objs : scene.objects;
    if (!list.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const o of list) {
      const e = Lab.Parts.halfExtents(o);
      const r = Math.hypot(e.x, e.y);
      minX = Math.min(minX, o.x - r); maxX = Math.max(maxX, o.x + r);
      minY = Math.min(minY, o.y - r); maxY = Math.max(maxY, o.y + r);
    }
    const ground = scene.objects.find((o) => o.id === 'ground');
    if (ground) maxY = Math.max(maxY, ground.y + 10);
    const w = Math.max(200, maxX - minX), h = Math.max(150, maxY - minY);
    const zoom = Math.min((cv.clientWidth - pad * 2) / w, (cv.clientHeight - pad * 2) / h);
    Render.camera.zoom = U.clamp(zoom, 0.15, 2.2);
    Render.camera.x = (minX + maxX) / 2;
    Render.camera.y = (minY + maxY) / 2;
  };

  function shade(hex, k) {
    // k > 0 — светлее, k < 0 — темнее
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const f = (c) => Math.round(k >= 0 ? c + (255 - c) * k : c * (1 + k));
    r = f(r); g = f(g); b = f(b);
    return `rgb(${r},${g},${b})`;
  }

  function drawGrid(ctx, cv) {
    const c = Render.camera, z = c.zoom;
    const w = cv.clientWidth, h = cv.clientHeight;
    let step = 50;
    while (step * z < 18) step *= 2;
    const tl = Render.screenToWorld(cv, { x: 0, y: 0 });
    const br = Render.screenToWorld(cv, { x: w, y: h });
    ctx.lineWidth = 1;
    for (let x = Math.floor(tl.x / step) * step; x <= br.x; x += step) {
      const sx = Math.round((x - c.x) * z + w / 2) + 0.5;
      ctx.strokeStyle = Math.round(x / step) % 5 === 0 ? Render.palette.gridMajor : Render.palette.grid;
      ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, h); ctx.stroke();
    }
    for (let y = Math.floor(tl.y / step) * step; y <= br.y; y += step) {
      const sy = Math.round((y - c.y) * z + h / 2) + 0.5;
      ctx.strokeStyle = Math.round(y / step) % 5 === 0 ? Render.palette.gridMajor : Render.palette.grid;
      ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(w, sy); ctx.stroke();
    }
  }

  function pathVerts(ctx, verts) {
    ctx.beginPath();
    ctx.moveTo(verts[0].x, verts[0].y);
    for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
    ctx.closePath();
  }

  function drawBody(ctx, body, opts) {
    const obj = body.plab;
    if (!obj) return;
    const color = obj.color || '#888';
    const z = Render.camera.zoom;
    const px = 1 / z;
    const isCircle = Lab.Parts.isCircle(obj);
    ctx.save();

    if (obj.type === 'goal') {
      pathVerts(ctx, body.vertices);
      ctx.fillStyle = opts.goalHit ? 'rgba(43,212,125,0.35)' : 'rgba(43,212,125,0.12)';
      ctx.fill();
      ctx.setLineDash([8 * px, 6 * px]);
      ctx.strokeStyle = Render.palette.goal; ctx.lineWidth = 2 * px; ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = Render.palette.goal;
      ctx.font = `${14 * px}px system-ui, sans-serif`; ctx.textAlign = 'center';
      ctx.fillText('⚑ ' + (obj.label || 'ЦЕЛЬ'), body.position.x, body.position.y + 5 * px);
      ctx.restore();
      return;
    }

    if (isCircle) {
      const r = obj.r;
      ctx.translate(body.position.x, body.position.y);
      ctx.rotate(body.angle);
      if (obj.type === 'wheel') {
        // шина
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fillStyle = color; ctx.fill();
        ctx.lineWidth = 2 * px; ctx.strokeStyle = '#11151f'; ctx.stroke();
        // протектор
        ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = Math.max(1 * px, r * 0.08);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86);
          ctx.lineTo(Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98);
          ctx.stroke();
        }
        // диск и спицы
        ctx.beginPath(); ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
        ctx.fillStyle = '#9aa6bd'; ctx.fill();
        ctx.strokeStyle = '#5d6880'; ctx.lineWidth = Math.max(1.5 * px, r * 0.09);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6); ctx.stroke();
        }
        ctx.beginPath(); ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
        ctx.fillStyle = obj.motor && obj.motor.on ? '#ffb020' : '#cfd6e4'; ctx.fill();
      } else {
        const g = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r);
        g.addColorStop(0, shade(color, 0.45)); g.addColorStop(1, shade(color, -0.25));
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = shade(color, -0.45); ctx.lineWidth = 1.5 * px; ctx.stroke();
        // полоса — видно вращение
        ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = Math.max(1 * px, r * 0.12);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r * 0.8, 0); ctx.stroke();
      }
    } else {
      pathVerts(ctx, body.vertices);
      if (obj.isStatic) {
        ctx.fillStyle = shade(color, -0.35); ctx.fill();
        ctx.save(); ctx.clip();
        ctx.strokeStyle = shade(color, 0.05); ctx.lineWidth = 2 * px;
        const b = body.bounds;
        const step = 14;
        for (let x = b.min.x - (b.max.y - b.min.y); x < b.max.x; x += step) {
          ctx.beginPath(); ctx.moveTo(x, b.max.y); ctx.lineTo(x + (b.max.y - b.min.y), b.min.y); ctx.stroke();
        }
        ctx.restore();
        pathVerts(ctx, body.vertices);
        ctx.strokeStyle = shade(color, 0.25); ctx.lineWidth = 1.5 * px; ctx.stroke();
      } else {
        ctx.fillStyle = color; ctx.fill();
        ctx.strokeStyle = shade(color, -0.45); ctx.lineWidth = 1.5 * px; ctx.stroke();
        // блик сверху
        ctx.save();
        ctx.translate(body.position.x, body.position.y); ctx.rotate(body.angle);
        if (obj.w && obj.h) {
          ctx.fillStyle = 'rgba(255,255,255,0.13)';
          ctx.fillRect(-obj.w / 2 + 2 * px, -obj.h / 2 + 2 * px, obj.w - 4 * px, Math.min(obj.h * 0.3, 8));
          if (obj.type === 'weight') {
            ctx.fillStyle = 'rgba(255,255,255,0.75)';
            ctx.font = `bold ${Math.min(obj.w, obj.h) * 0.32}px system-ui, sans-serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(Math.round(body.mass) + ' кг', 0, 1);
          }
        }
        ctx.restore();
      }
      if (opts.firing) {
        // вспышка сгорания над поршнем
        ctx.save();
        ctx.translate(body.position.x, body.position.y); ctx.rotate(body.angle);
        const h = obj.h || 20, w = obj.w || 40;
        const g = ctx.createRadialGradient(0, -h / 2 - 18, 2, 0, -h / 2 - 18, w * 0.7);
        g.addColorStop(0, 'rgba(255,240,150,0.95)'); g.addColorStop(0.5, 'rgba(255,120,30,0.6)'); g.addColorStop(1, 'rgba(255,60,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(0, -h / 2 - 18, w * 0.55, 26, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function zigzag(ctx, a, b, coils, amp) {
    const d = U.sub(b, a), len = Math.hypot(d.x, d.y) || 1;
    const n = { x: -d.y / len, y: d.x / len };
    ctx.beginPath(); ctx.moveTo(a.x, a.y);
    const lead = 0.12;
    ctx.lineTo(a.x + d.x * lead, a.y + d.y * lead);
    for (let i = 0; i <= coils * 2; i++) {
      const t = lead + (1 - 2 * lead) * (i / (coils * 2));
      const s = i === 0 || i === coils * 2 ? 0 : i % 2 ? 1 : -1;
      ctx.lineTo(a.x + d.x * t + n.x * amp * s, a.y + d.y * t + n.y * amp * s);
    }
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  function stressColor(s) {
    if (s < 0.35) return null;
    const t = U.clamp((s - 0.35) / 0.65, 0, 1);
    const r = 255, g = Math.round(220 - 180 * t), bl = Math.round(80 - 60 * t);
    return `rgb(${r},${g},${bl})`;
  }

  function drawJoint(ctx, j, pa, pb, opts) {
    const z = Render.camera.zoom, px = 1 / z;
    const sel = opts.selected;
    const sc = stressColor(opts.stress || 0);
    ctx.save();
    if (j.type === 'spring') {
      const d = U.dist(pa, pb);
      const rest = j.length || d;
      const amp = U.clamp(10 * Math.sqrt(rest / Math.max(d, 1)), 4, 16);
      ctx.strokeStyle = sel ? Render.palette.select : sc || Render.palette.spring;
      ctx.lineWidth = 2.2 * px; ctx.lineJoin = 'round';
      zigzag(ctx, pa, pb, U.clamp(Math.round(rest / 14), 4, 14), amp);
    } else if (j.type === 'rope') {
      const d = U.dist(pa, pb), L = j.length || d;
      ctx.strokeStyle = sel ? Render.palette.select : sc || Render.palette.rope;
      ctx.lineWidth = 2.5 * px; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y);
      if (d < L - 1) {
        const sag = Math.sqrt(Math.max(0, L * L - d * d)) * 0.5;
        const mid = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 + sag };
        ctx.quadraticCurveTo(mid.x, mid.y, pb.x, pb.y);
      } else ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    // точки крепления
    const r = (j.type === 'hinge' || j.type === 'weld' ? 6 : 4) * px;
    for (const [p, isWorld] of [[pa, false], [pb, !j.b]]) {
      if (j.type === 'hinge' || j.type === 'weld') { if (p === pb && !isWorld) continue; }
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = sel ? Render.palette.select : sc || (j.type === 'weld' ? '#ff6b8b' : Render.palette.joint);
      ctx.fill();
      ctx.lineWidth = 1.5 * px; ctx.strokeStyle = '#0b0f18'; ctx.stroke();
      if (j.type === 'hinge') {
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.38, 0, Math.PI * 2); ctx.fillStyle = '#0b0f18'; ctx.fill();
      } else if (j.type === 'weld') {
        ctx.strokeStyle = '#0b0f18'; ctx.lineWidth = 1.5 * px;
        ctx.beginPath(); ctx.moveTo(p.x - r * 0.6, p.y); ctx.lineTo(p.x + r * 0.6, p.y);
        ctx.moveTo(p.x, p.y - r * 0.6); ctx.lineTo(p.x, p.y + r * 0.6); ctx.stroke();
      }
      if (isWorld) {
        // значок крепления к миру — «земля»
        ctx.strokeStyle = sel ? Render.palette.select : '#9fb0cc'; ctx.lineWidth = 1.5 * px;
        ctx.beginPath(); ctx.moveTo(p.x - 9 * px, p.y - 10 * px); ctx.lineTo(p.x + 9 * px, p.y - 10 * px); ctx.stroke();
        for (let i = -2; i <= 2; i++) {
          ctx.beginPath(); ctx.moveTo(p.x + i * 4 * px, p.y - 10 * px); ctx.lineTo(p.x + i * 4 * px - 3 * px, p.y - 14 * px); ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  /** Главный кадр. state — всё, что нужно нарисовать поверх мира (выделение, подсказки). */
  Render.draw = (cv, world, state) => {
    const ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = Render.palette.bg;
    ctx.fillRect(0, 0, cv.clientWidth, cv.clientHeight);
    if (state.showGrid !== false) drawGrid(ctx, cv);

    const c = Render.camera;
    ctx.save();
    ctx.translate(cv.clientWidth / 2, cv.clientHeight / 2);
    ctx.scale(c.zoom, c.zoom);
    ctx.translate(-c.x, -c.y);
    const px = 1 / c.zoom;

    // линии испытаний (уровень, ниже которого груз не должен падать)
    if (state.lines) {
      for (const ln of state.lines) {
        ctx.strokeStyle = ln.color || 'rgba(255,90,90,0.7)'; ctx.lineWidth = 2 * px;
        ctx.setLineDash([10 * px, 8 * px]);
        ctx.beginPath(); ctx.moveTo(ln.x1, ln.y); ctx.lineTo(ln.x2, ln.y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = ln.color || 'rgba(255,90,90,0.9)';
        ctx.font = `${12 * px}px system-ui, sans-serif`; ctx.textAlign = 'left';
        ctx.fillText(ln.label || '', ln.x1 + 6 * px, ln.y - 6 * px);
      }
    }

    // след выбранного тела
    if (state.trail && state.trail.length > 1) {
      ctx.lineWidth = 2 * px; ctx.lineCap = 'round';
      for (let i = 1; i < state.trail.length; i++) {
        ctx.strokeStyle = `rgba(255,209,102,${(i / state.trail.length) * 0.8})`;
        ctx.beginPath(); ctx.moveTo(state.trail[i - 1].x, state.trail[i - 1].y); ctx.lineTo(state.trail[i].x, state.trail[i].y); ctx.stroke();
      }
    }

    const bodies = Lab.Physics.allBodies(world);
    // статичные — первыми, чтобы подвижные были поверх
    const ordered = bodies.slice().sort((a, b) => (b.plab?.type === 'goal') - (a.plab?.type === 'goal') || b.isStatic - a.isStatic);
    for (const body of ordered) {
      const rt = world.runtime.get(body.plab?.id);
      drawBody(ctx, body, { firing: rt && rt.firing, goalHit: state.goalHit && state.goalHit.has(body.plab?.id) });
    }

    // соединения
    for (const [id, list] of world.constraints) {
      if (world.broken.has(id)) continue;
      const j = list[0].plab;
      let pa, pb;
      if (j.type === 'weld') {
        pa = U.lerp2(Constraint.pointAWorld(list[0]), Constraint.pointAWorld(list[1]), 0.5);
        pb = U.lerp2(Constraint.pointBWorld(list[0]), Constraint.pointBWorld(list[1]), 0.5);
      } else {
        pa = Constraint.pointAWorld(list[0]);
        pb = Constraint.pointBWorld(list[0]);
      }
      drawJoint(ctx, j, pa, pb, { selected: state.selJoints && state.selJoints.has(id), stress: world.stress.get(id) });
    }
    if (world.grab) {
      const g = world.grab;
      const a = g.pointA, b = Constraint.pointBWorld(g);
      ctx.strokeStyle = 'rgba(255,209,102,0.9)'; ctx.lineWidth = 1.5 * px; ctx.setLineDash([5 * px, 4 * px]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(b.x, b.y, 4 * px, 0, Math.PI * 2); ctx.fillStyle = '#ffd166'; ctx.fill();
    }

    // выделение
    if (state.selObjs) {
      for (const id of state.selObjs) {
        const body = world.bodies.get(id);
        if (!body) continue;
        ctx.save();
        ctx.strokeStyle = Render.palette.select; ctx.lineWidth = 2 * px; ctx.setLineDash([6 * px, 4 * px]);
        if (Lab.Parts.isCircle(body.plab)) {
          ctx.beginPath(); ctx.arc(body.position.x, body.position.y, body.plab.r + 4 * px, 0, Math.PI * 2); ctx.stroke();
        } else {
          ctx.translate(body.position.x, body.position.y); ctx.rotate(body.angle);
          const e = Lab.Parts.halfExtents(body.plab);
          const off = body.plab.type === 'wedge' ? Lab.Parts.wedgeVerts(body.plab.w, body.plab.h, body.plab.flip) : null;
          if (off) {
            ctx.beginPath(); ctx.moveTo(off[0].x, off[0].y); off.forEach((v) => ctx.lineTo(v.x, v.y)); ctx.closePath(); ctx.stroke();
          } else ctx.strokeRect(-e.x - 3 * px, -e.y - 3 * px, e.x * 2 + 6 * px, e.y * 2 + 6 * px);
        }
        ctx.restore();
      }
    }
    if (state.handles) {
      for (const h of state.handles) {
        ctx.beginPath();
        if (h.kind === 'rotate') {
          ctx.strokeStyle = Render.palette.select; ctx.lineWidth = 1.5 * px;
          ctx.moveTo(h.from.x, h.from.y); ctx.lineTo(h.x, h.y); ctx.stroke();
          ctx.beginPath(); ctx.arc(h.x, h.y, 7 * px, 0, Math.PI * 2);
        } else ctx.rect(h.x - 6 * px, h.y - 6 * px, 12 * px, 12 * px);
        ctx.fillStyle = '#0e1420'; ctx.fill();
        ctx.strokeStyle = Render.palette.select; ctx.lineWidth = 2 * px; ctx.stroke();
      }
    }

    // векторы скорости
    if (state.showVectors) {
      ctx.lineWidth = 2 * px;
      for (const body of bodies) {
        if (body.isStatic) continue;
        const v = Matter.Body.getVelocity(body);
        const sp = Math.hypot(v.x, v.y);
        if (sp < 0.3) continue;
        const k = 6;
        const e = { x: body.position.x + v.x * k, y: body.position.y + v.y * k };
        arrow(ctx, body.position, e, '#62d6ff', px);
      }
    }

    // подпись скорости выбранного тела
    if (state.speedLabel) {
      const { pos, text } = state.speedLabel;
      ctx.font = `600 ${13 * px}px ui-monospace, monospace`;
      const w = ctx.measureText(text).width + 12 * px;
      ctx.fillStyle = 'rgba(10,14,22,0.85)';
      ctx.fillRect(pos.x - w / 2, pos.y - 22 * px, w, 18 * px);
      ctx.fillStyle = '#ffd166'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, pos.x, pos.y - 13 * px);
    }

    // временные подсказки инструмента: стрелка импульса, рамка выбора, призрак детали
    if (state.overlay) state.overlay(ctx, px);

    // искры разрывов
    if (state.sparks) {
      for (const s of state.sparks) {
        ctx.fillStyle = `rgba(255,${120 + Math.round(100 * s.life)},60,${s.life})`;
        ctx.beginPath(); ctx.arc(s.x, s.y, (2 + 3 * s.life) * px, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  };

  function arrow(ctx, a, b, color, px, width = 2) {
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width * px;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    const h = 9 * px;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - Math.cos(ang - 0.4) * h, b.y - Math.sin(ang - 0.4) * h);
    ctx.lineTo(b.x - Math.cos(ang + 0.4) * h, b.y - Math.sin(ang + 0.4) * h);
    ctx.closePath(); ctx.fill();
  }
  Render.arrow = arrow;

  /** Мини-превью сцены для галереи. */
  Render.thumbnail = (scene, w = 280, h = 150) => {
    const cv = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = h * dpr;
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    // clientWidth у неприкреплённого холста = 0 — подменим размеры
    Object.defineProperty(cv, 'clientWidth', { value: w });
    Object.defineProperty(cv, 'clientHeight', { value: h });
    const saved = Object.assign({}, Render.camera);
    try {
      const world = Lab.Physics.build(scene, 'edit');
      Render.fit(cv, scene, 14);
      Render.draw(cv, world, { showGrid: true });
    } catch (e) {
      console.warn('thumbnail', e);
    }
    Object.assign(Render.camera, saved);
    return cv;
  };

  U.lerp2 = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

  Lab.Render = Render;
})(window.Lab);
