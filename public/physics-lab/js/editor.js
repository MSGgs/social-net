/* Режим конструктора: работа мышью/пальцем со сценой.
   Редактор меняет ТОЛЬКО описание сцены (App.scene). После каждого изменения
   мир Matter.js перестраивается из описания — так отображение не расходится с данными. */
(function (Lab) {
  'use strict';
  const { U, Parts, Physics, Render } = Lab;
  const Query = Matter.Query;

  const Editor = {};
  let drag = null; // текущий жест
  let pendingJoint = null; // первая точка пружины/верёвки
  let hover = null; // мировая точка курсора
  let ghost = null; // призрак детали при перетаскивании из палитры
  let clipboard = null;

  const App = () => Lab.App;
  const objById = (id) => App().scene.objects.find((o) => o.id === id);

  /* ---------- поиск под курсором ---------- */

  /** Тела под точкой, сверху вниз (верхнее — последнее в списке сцены). */
  Editor.objectsAt = (p, { includeGoals = false } = {}) => {
    const app = App();
    const bodies = [...app.world.bodies.values()];
    const hits = Query.point(bodies, p).map((b) => b.plab).filter((o) => o && (includeGoals || o.type !== 'goal'));
    const order = new Map(app.scene.objects.map((o, i) => [o.id, i]));
    return hits.sort((a, b) => order.get(b.id) - order.get(a.id));
  };

  Editor.jointAt = (p) => {
    const app = App();
    const tol = 9 / Render.camera.zoom;
    let best = null, bestD = tol;
    for (const j of app.scene.joints) {
      const ends = Physics.jointEndsFromSpec(app.scene, j);
      if (!ends) continue;
      let d;
      if (j.type === 'hinge' || j.type === 'weld') d = U.dist(p, ends.pa);
      else d = Math.min(U.distToSegment(p, ends.pa, ends.pb), U.dist(p, ends.pa) - 2, U.dist(p, ends.pb) - 2);
      if (d < bestD) { bestD = d; best = j; }
    }
    return best;
  };

  /** Ручки поворота и размера у одиночного выделенного объекта. */
  Editor.handles = () => {
    const app = App();
    if (app.mode !== 'edit' || app.sel.objs.size !== 1 || app.sel.joints.size) return [];
    const o = objById([...app.sel.objs][0]);
    if (!o || o.locked) return [];
    const z = Render.camera.zoom;
    const e = Parts.halfExtents(o);
    const top = U.toWorld(o, { x: 0, y: -e.y });
    const rotH = U.toWorld(o, { x: 0, y: -e.y - 28 / z });
    const list = [{ kind: 'rotate', x: rotH.x, y: rotH.y, from: top }];
    if (Parts.isCircle(o)) {
      const p = U.toWorld(o, { x: e.x, y: 0 });
      list.push({ kind: 'radius', x: p.x, y: p.y });
    } else {
      const p = U.toWorld(o, { x: e.x, y: e.y });
      list.push({ kind: 'size', x: p.x, y: p.y });
    }
    return list;
  };

  function handleAt(p) {
    const tol = 11 / Render.camera.zoom;
    return Editor.handles().find((h) => U.dist(p, h) < tol) || null;
  }

  /* ---------- связанные механизмы ---------- */

  /** Тела, жёстко связанные с выбранными (шарнир/сварка) — двигаются вместе. */
  function rigidGroup(ids) {
    const scene = App().scene;
    const out = new Set(ids);
    let grew = true;
    while (grew) {
      grew = false;
      for (const j of scene.joints) {
        if (!j.b || (j.type !== 'hinge' && j.type !== 'weld')) continue;
        if (out.has(j.a) && !out.has(j.b)) { out.add(j.b); grew = true; }
        if (out.has(j.b) && !out.has(j.a)) { out.add(j.a); grew = true; }
      }
    }
    return [...out].filter((id) => !objById(id)?.locked || ids.includes(id));
  }

  /** После перемещения части тел: шарниры, соединяющие сдвинутое и несдвинутое,
      «переезжают» вместе со сдвинутым телом, чтобы не было разрыва при запуске. */
  function reanchor(movedIds) {
    const moved = new Set(movedIds);
    const scene = App().scene;
    for (const j of scene.joints) {
      if (j.type !== 'hinge' && j.type !== 'weld') continue;
      const A = objById(j.a), B = j.b ? objById(j.b) : null;
      if (!A) continue;
      const aM = moved.has(j.a), bM = B ? moved.has(j.b) : false;
      if (aM && !B) {
        const w = U.toWorld(A, { x: j.ax, y: j.ay });
        j.bx = U.round(w.x, 2); j.by = U.round(w.y, 2);
      } else if (aM && !bM) {
        const l = U.toLocal(B, U.toWorld(A, { x: j.ax, y: j.ay }));
        j.bx = U.round(l.x, 2); j.by = U.round(l.y, 2);
      } else if (bM && !aM) {
        const l = U.toLocal(A, U.toWorld(B, { x: j.bx, y: j.by }));
        j.ax = U.round(l.x, 2); j.ay = U.round(l.y, 2);
      }
    }
  }

  /* ---------- операции ---------- */

  Editor.addPart = (type, p) => {
    const app = App();
    const ch = app.challenge;
    const sp = app.snap ? { x: U.snap(p.x, 10), y: U.snap(p.y, 10) } : p;
    app.beginChange();
    const obj = Parts.make(type, sp.x, sp.y);
    if (ch && !ch.allowStatic) obj.isStatic = false;
    if (ch && ch.limits.maxSize) {
      if (obj.w) obj.w = Math.min(obj.w, ch.limits.maxSize);
      if (obj.h) obj.h = Math.min(obj.h, ch.limits.maxSize);
      if (obj.r) obj.r = Math.min(obj.r, ch.limits.maxSize / 2);
    }
    // колесо поверх подвижного корпуса — сразу ставим ось
    let axled = null;
    if (type === 'wheel') {
      const under = Editor.objectsAt(sp).find((o) => !o.isStatic && o.type !== 'wheel');
      if (under) axled = under;
    }
    app.scene.objects.push(obj);
    if (axled) app.scene.joints.push(Physics.makeJoint('hinge', axled, sp, obj, sp));
    app.select([obj.id]);
    app.changed();
    app.toast(axled ? 'Колесо закреплено осью к корпусу' : `${Parts.PARTS[type].name} добавлен(а)`);
    return obj;
  };

  Editor.deleteSelection = () => {
    const app = App();
    const ids = new Set([...app.sel.objs].filter((id) => !objById(id)?.locked));
    const jids = new Set(app.sel.joints);
    if (!ids.size && !jids.size) return;
    app.beginChange();
    app.scene.objects = app.scene.objects.filter((o) => !ids.has(o.id));
    app.scene.joints = app.scene.joints.filter((j) => !jids.has(j.id) && !ids.has(j.a) && !(j.b && ids.has(j.b)));
    app.select([]);
    app.changed();
  };

  /** Снимок группы тел вместе с соединениями между ними (и креплениями к миру). */
  function snapshot(ids) {
    const scene = App().scene;
    const set = new Set(ids);
    return {
      objects: U.deepClone(scene.objects.filter((o) => set.has(o.id) && !o.locked)),
      joints: U.deepClone(scene.joints.filter((j) => set.has(j.a) && (!j.b || set.has(j.b)))),
    };
  }

  function pasteSnapshot(snap, offset) {
    const app = App();
    if (!snap || !snap.objects.length) return;
    app.beginChange();
    const map = {};
    const newIds = [];
    for (const o of snap.objects) {
      const c = Object.assign(U.deepClone(o), { id: U.uid(o.type[0]), x: o.x + offset.x, y: o.y + offset.y });
      delete c.locked;
      map[o.id] = c.id;
      newIds.push(c.id);
      app.scene.objects.push(c);
    }
    for (const j of snap.joints) {
      if (!map[j.a]) continue;
      const c = Object.assign(U.deepClone(j), { id: U.uid('j'), a: map[j.a], b: j.b ? map[j.b] : null });
      if (!j.b) { c.bx += offset.x; c.by += offset.y; }
      app.scene.joints.push(c);
    }
    app.select(newIds);
    app.changed();
    app.toast(`Скопировано: ${snap.objects.length} дет., ${snap.joints.length} соед.`);
  }

  /** Дублировать выделенное вместе с соединениями (дополнительное требование D). */
  Editor.duplicate = () => {
    const ids = [...App().sel.objs];
    if (!ids.length) return;
    pasteSnapshot(snapshot(ids), { x: 40, y: -40 });
  };
  Editor.copy = () => {
    const ids = [...App().sel.objs];
    if (ids.length) { clipboard = snapshot(ids); App().toast('Скопировано в буфер'); }
  };
  Editor.paste = () => pasteSnapshot(clipboard, { x: 60, y: -60 });

  Editor.rotateSelection = (deg) => {
    const app = App();
    const ids = [...app.sel.objs].filter((id) => !objById(id)?.locked);
    if (!ids.length) return;
    app.beginChange();
    for (const id of ids) {
      const o = objById(id);
      o.angle = U.round((o.angle || 0) + U.rad(deg), 4);
    }
    reanchor(ids);
    app.changed();
  };

  Editor.nudge = (dx, dy) => {
    const app = App();
    const ids = rigidGroup([...app.sel.objs].filter((id) => !objById(id)?.locked));
    if (!ids.length) return;
    app.beginChange();
    for (const id of ids) { const o = objById(id); o.x += dx; o.y += dy; }
    reanchor(ids);
    app.changed();
  };

  Editor.reorder = (toFront) => {
    const app = App();
    const ids = new Set(app.sel.objs);
    if (!ids.size) return;
    app.beginChange();
    const sel = app.scene.objects.filter((o) => ids.has(o.id));
    const rest = app.scene.objects.filter((o) => !ids.has(o.id));
    app.scene.objects = toFront ? rest.concat(sel) : sel.concat(rest);
    app.changed();
  };

  /* ---------- соединения ---------- */

  function snapToCenters(p, objs) {
    for (const o of objs) {
      if (Parts.isCircle(o) && U.dist(p, o) < o.r * 0.45) return { x: o.x, y: o.y };
    }
    return App().snap ? { x: U.snap(p.x, 5), y: U.snap(p.y, 5) } : p;
  }

  function placeHingeLike(type, p) {
    const app = App();
    const objs = Editor.objectsAt(p);
    if (!objs.length) { app.toast('Нажми на тело (или место, где перекрываются два тела)'); return; }
    const at = snapToCenters(p, objs);
    if (objs.length === 1) {
      if (app.challenge && !app.challenge.allowWorldAnchor) { app.toast('В этом испытании нельзя крепить к миру'); return; }
      app.beginChange();
      app.scene.joints.push(Physics.makeJoint(type, objs[0], at, null, at));
      app.changed();
      app.toast(type === 'hinge' ? 'Тело закреплено шарниром к миру' : 'Тело приварено к миру');
      return;
    }
    const top = objs[0], below = objs[1];
    app.beginChange();
    const j = Physics.makeJoint(type, below, at, top, at);
    app.scene.joints.push(j);
    app.selectJoint(j.id);
    app.changed();
    const isAxle = type === 'hinge' && (Parts.isCircle(top) || Parts.isCircle(below));
    app.toast(type === 'weld' ? 'Тела сварены' : isAxle ? 'Ось установлена: колесо вращается относительно корпуса' : 'Шарнир установлен');
  }

  function placeTwoPoint(type, p) {
    const app = App();
    const objs = Editor.objectsAt(p);
    const obj = objs[0] || null;
    const at = obj ? snapToCenters(p, objs) : app.snap ? { x: U.snap(p.x, 5), y: U.snap(p.y, 5) } : p;
    if (!obj && app.challenge && !app.challenge.allowWorldAnchor) { app.toast('В этом испытании нельзя крепить к миру'); return; }
    if (!pendingJoint) {
      pendingJoint = { type, obj, p: at };
      app.toast(type === 'spring' ? 'Теперь нажми на второе тело или пустое место' : 'Второй конец верёвки: тело или точка подвеса');
      return;
    }
    let A = pendingJoint.obj, pA = pendingJoint.p, B = obj, pB = at;
    pendingJoint = null;
    if (!A && !B) { app.toast('Хотя бы один конец должен быть на теле'); return; }
    if (A && B && A.id === B.id) { app.toast('Концы на одном теле — выбери другое'); return; }
    if (!A) { [A, B] = [B, A]; [pA, pB] = [pB, pA]; }
    if (U.dist(pA, pB) < 8) { app.toast('Слишком короткое соединение'); return; }
    app.beginChange();
    const j = Physics.makeJoint(type, A, pA, B, pB);
    app.scene.joints.push(j);
    app.selectJoint(j.id);
    app.changed();
  }

  Editor.cancel = () => {
    pendingJoint = null;
    drag = null;
    ghost = null;
  };

  /* ---------- указатель ---------- */

  Editor.pointerDown = (e, p) => {
    const app = App();
    const tool = app.tool;
    if (tool.startsWith('add:')) {
      Editor.addPart(tool.slice(4), p);
      if (!e.shiftKey) app.setTool('select');
      return;
    }
    if (tool === 'hinge' || tool === 'weld') return placeHingeLike(tool, p);
    if (tool === 'spring' || tool === 'rope') return placeTwoPoint(tool, p);

    // инструмент «Выбор»
    const h = handleAt(p);
    if (h) {
      const o = objById([...app.sel.objs][0]);
      drag = { kind: h.kind, obj: o, start: p, orig: U.deepClone(o), changed: false };
      return;
    }
    const j = Editor.jointAt(p);
    const objs = Editor.objectsAt(p, { includeGoals: true });
    const o = objs[0];
    // соединения лежат поверх тел и мелкие — у них приоритет при клике
    if (j) {
      app.selectJoint(j.id, e.shiftKey);
      return;
    }
    if (o) {
      if (e.shiftKey) app.toggleSelect(o.id);
      else if (!app.sel.objs.has(o.id)) app.select([o.id]);
      if (o.locked && app.sel.objs.size === 1) { app.ui.refresh(); return; }
      const base = [...app.sel.objs].filter((id) => !objById(id)?.locked);
      const ids = e.altKey ? base : rigidGroup(base);
      drag = {
        kind: 'move', start: p, ids, changed: false,
        orig: new Map(ids.map((id) => { const ob = objById(id); return [id, { x: ob.x, y: ob.y }]; })),
        jointOrig: new Map(app.scene.joints.filter((jj) => !jj.b && ids.includes(jj.a)).map((jj) => [jj.id, { x: jj.bx, y: jj.by }])),
      };
      return;
    }
    if (!e.shiftKey) app.select([]);
    drag = { kind: 'box', start: p, cur: p };
  };

  Editor.pointerMove = (e, p) => {
    hover = p;
    const app = App();
    if (!drag) return;
    if (drag.kind === 'move') {
      let dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (!drag.changed && Math.hypot(dx, dy) * Render.camera.zoom < 3) return;
      if (app.snap) { dx = U.snap(dx, 10); dy = U.snap(dy, 10); }
      if (!drag.changed) { app.beginChange(); drag.changed = true; }
      for (const id of drag.ids) {
        const o = objById(id), s = drag.orig.get(id);
        o.x = U.round(s.x + dx, 2); o.y = U.round(s.y + dy, 2);
      }
      reanchor(drag.ids);
      app.changed({ light: true });
    } else if (drag.kind === 'rotate') {
      const o = drag.obj;
      let ang = Math.atan2(p.y - o.y, p.x - o.x) + Math.PI / 2;
      if (app.snap || e.shiftKey) ang = U.rad(U.snap(U.deg(ang), 15));
      if (!drag.changed) { app.beginChange(); drag.changed = true; }
      o.angle = U.round(ang, 4);
      reanchor([o.id]);
      app.changed({ light: true });
    } else if (drag.kind === 'size' || drag.kind === 'radius') {
      const o = drag.obj;
      const l = U.toLocal(o, p);
      const max = app.challenge?.limits.maxSize || 5000;
      if (!drag.changed) { app.beginChange(); drag.changed = true; }
      const sn = (v) => (app.snap ? Math.max(5, U.snap(v, 5)) : Math.max(4, U.round(v, 1)));
      if (drag.kind === 'radius') o.r = Math.min(max / 2, sn(Math.hypot(l.x, l.y)));
      else { o.w = Math.min(max, sn(Math.abs(l.x) * 2)); o.h = Math.min(max, sn(Math.abs(l.y) * 2)); }
      app.changed({ light: true });
    } else if (drag.kind === 'box') {
      drag.cur = p;
    }
  };

  Editor.pointerUp = (e, p) => {
    const app = App();
    if (drag && drag.kind === 'box') {
      const x1 = Math.min(drag.start.x, drag.cur.x), x2 = Math.max(drag.start.x, drag.cur.x);
      const y1 = Math.min(drag.start.y, drag.cur.y), y2 = Math.max(drag.start.y, drag.cur.y);
      if ((x2 - x1) * Render.camera.zoom > 4 || (y2 - y1) * Render.camera.zoom > 4) {
        const ids = app.scene.objects.filter((o) => !o.locked && o.x >= x1 && o.x <= x2 && o.y >= y1 && o.y <= y2).map((o) => o.id);
        const jids = app.scene.joints.filter((j) => ids.includes(j.a) && (!j.b || ids.includes(j.b))).map((j) => j.id);
        app.select(e.shiftKey ? [...app.sel.objs, ...ids] : ids);
        if (jids.length && !ids.length) jids.forEach((id) => app.sel.joints.add(id));
      }
    }
    if (drag && drag.changed) app.changed();
    drag = null;
  };

  /* ---------- перетаскивание из палитры ---------- */
  Editor.setGhost = (type, p) => (ghost = type && p ? { type, p } : null);

  /** Рисование подсказок поверх мира (рамка, призрак, незаконченное соединение). */
  Editor.overlay = (ctx, px) => {
    const app = App();
    // зона строительства испытания
    const z = app.scene.buildZone;
    if (z && app.mode === 'edit') {
      ctx.save();
      ctx.fillStyle = 'rgba(98,214,255,0.05)';
      ctx.fillRect(z.x1, z.y1, z.x2 - z.x1, z.y2 - z.y1);
      ctx.strokeStyle = 'rgba(98,214,255,0.5)'; ctx.setLineDash([8 * px, 6 * px]); ctx.lineWidth = 1.5 * px;
      ctx.strokeRect(z.x1, z.y1, z.x2 - z.x1, z.y2 - z.y1);
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(98,214,255,0.8)'; ctx.font = `${12 * px}px system-ui, sans-serif`;
      ctx.fillText('зона строительства', z.x1 + 6 * px, z.y1 + 16 * px);
      ctx.restore();
    }
    if (drag && drag.kind === 'box') {
      ctx.fillStyle = 'rgba(255,209,102,0.08)'; ctx.strokeStyle = 'rgba(255,209,102,0.8)'; ctx.lineWidth = 1 * px;
      const x = Math.min(drag.start.x, drag.cur.x), y = Math.min(drag.start.y, drag.cur.y);
      const w = Math.abs(drag.cur.x - drag.start.x), h = Math.abs(drag.cur.y - drag.start.y);
      ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
    }
    const g = ghost || (app.tool.startsWith('add:') && hover ? { type: app.tool.slice(4), p: hover } : null);
    if (g) {
      const o = Parts.make(g.type, g.p.x, g.p.y);
      ctx.save(); ctx.globalAlpha = 0.45; ctx.fillStyle = o.color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1 * px;
      ctx.beginPath();
      if (Parts.isCircle(o)) ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
      else if (o.type === 'wedge') { const v = Parts.wedgeVerts(o.w, o.h); ctx.moveTo(o.x + v[0].x, o.y + v[0].y); v.forEach((q) => ctx.lineTo(o.x + q.x, o.y + q.y)); ctx.closePath(); }
      else ctx.rect(o.x - o.w / 2, o.y - o.h / 2, o.w, o.h);
      ctx.fill(); ctx.stroke(); ctx.restore();
    }
    if (pendingJoint && hover) {
      ctx.strokeStyle = pendingJoint.type === 'spring' ? '#62d6ff' : '#e0c48a';
      ctx.setLineDash([6 * px, 5 * px]); ctx.lineWidth = 2 * px;
      ctx.beginPath(); ctx.moveTo(pendingJoint.p.x, pendingJoint.p.y); ctx.lineTo(hover.x, hover.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(pendingJoint.p.x, pendingJoint.p.y, 5 * px, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    }
    if ((app.tool === 'hinge' || app.tool === 'weld') && hover) {
      const objs = Editor.objectsAt(hover);
      const at = objs.length ? snapToCenters(hover, objs) : hover;
      ctx.beginPath(); ctx.arc(at.x, at.y, 7 * px, 0, Math.PI * 2);
      ctx.strokeStyle = objs.length >= 2 ? '#2bd47d' : objs.length ? '#ffd166' : 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 2 * px; ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; ctx.font = `${11 * px}px system-ui, sans-serif`;
      ctx.fillText(objs.length >= 2 ? 'соединить 2 тела' : objs.length ? 'крепление к миру' : '', at.x + 10 * px, at.y - 8 * px);
    }
  };

  Editor.isBusy = () => !!drag;
  Editor.hasPendingJoint = () => !!pendingJoint;

  Lab.Editor = Editor;
})(window.Lab);
