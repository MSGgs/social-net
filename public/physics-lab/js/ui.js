/* Интерфейс: палитра деталей, панель свойств, телеметрия, окна (галерея, испытания,
   сохранения, справка) и всплывающие сообщения. Логику сцены не содержит —
   только вызывает методы App. */
(function (Lab) {
  'use strict';
  const { U, Parts, Physics, Render, Storage, Examples, Challenges } = Lab;
  const $ = (id) => document.getElementById(id);
  const el = U.el;

  const UI = {};
  const App = () => Lab.App;
  let editing = false; // идёт перетаскивание ползунка — история уже записана

  /* ---------- сообщения ---------- */
  UI.toast = (msg, kind = '') => {
    const t = el('div', { class: 'toast ' + kind, text: msg });
    $('toasts').append(t);
    setTimeout(() => t.classList.add('out'), 2400);
    setTimeout(() => t.remove(), 2900);
  };

  /* ---------- палитра ---------- */
  function partIcon(type) {
    const cv = document.createElement('canvas');
    const s = 44, dpr = window.devicePixelRatio || 1;
    cv.width = s * dpr; cv.height = s * dpr; cv.style.width = cv.style.height = s + 'px';
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr); ctx.translate(s / 2, s / 2);
    const o = Parts.make(type, 0, 0);
    const k = 30 / Math.max(Parts.halfExtents(o).x * 2, Parts.halfExtents(o).y * 2, 30);
    ctx.scale(Math.min(k, 0.9), Math.min(k, 0.9));
    ctx.fillStyle = o.color; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2;
    ctx.beginPath();
    if (type === 'wheel') {
      ctx.arc(0, 0, o.r, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(0, 0, o.r * 0.6, 0, 7); ctx.fillStyle = '#9aa6bd'; ctx.fill();
      ctx.beginPath(); ctx.arc(0, 0, o.r * 0.18, 0, 7); ctx.fillStyle = '#cfd6e4'; ctx.fill();
      return cv;
    }
    if (Parts.isCircle(o)) ctx.arc(0, 0, o.r, 0, 7);
    else if (type === 'wedge') { const v = Parts.wedgeVerts(o.w, o.h); ctx.moveTo(v[0].x, v[0].y); v.forEach((q) => ctx.lineTo(q.x, q.y)); ctx.closePath(); }
    else ctx.rect(-o.w / 2, -o.h / 2, o.w, o.h);
    ctx.fill(); ctx.stroke();
    return cv;
  }

  UI.buildPalette = () => {
    const box = $('partPalette');
    box.innerHTML = '';
    for (const [type, def] of Object.entries(Parts.PARTS)) {
      if (def.hidden) continue;
      const btn = el('button', { class: 'part', 'data-type': type, title: def.desc }, [partIcon(type), el('span', { text: def.name })]);
      box.append(btn);
      btn.addEventListener('pointerdown', (e) => App().paletteDragStart(type, e));
    }
  };

  /* ---------- виджеты свойств ---------- */
  function row(label, control, extra) {
    return el('label', { class: 'prop' }, [el('span', { class: 'prop-label', text: label }), control, extra || null]);
  }

  /** Ползунок с числовым полем. map/unmap — нелинейная шкала (например, для массы). */
  function slider(label, value, { min, max, step = 0.01, unit = '', digits = 2, map, unmap, onInput, disabled }) {
    const toS = unmap || ((v) => v), fromS = map || ((v) => v);
    const range = el('input', { type: 'range', min: toS(min), max: toS(max), step: map ? 0.001 : step, value: toS(value), disabled });
    const num = el('input', { type: 'number', step, value: U.round(value, digits), disabled });
    const commit = (v, final) => {
      if (!editing) { App().beginChange(); editing = true; }
      onInput(v);
      App().changed({ light: !final, keepPanel: true });
      if (final) editing = false;
    };
    range.addEventListener('input', () => { const v = U.round(fromS(+range.value), digits); num.value = v; commit(v, false); });
    range.addEventListener('change', () => commit(U.round(fromS(+range.value), digits), true));
    num.addEventListener('change', () => {
      const v = U.clamp(+num.value, min, max);
      if (!isFinite(v)) return;
      range.value = toS(v); commit(v, true);
    });
    const wrap = el('div', { class: 'slider' }, [range, num, unit ? el('em', { text: unit }) : null]);
    return row(label, wrap);
  }

  function checkbox(label, value, onChange, disabled) {
    const c = el('input', { type: 'checkbox', disabled });
    c.checked = !!value;
    c.addEventListener('change', () => { App().beginChange(); onChange(c.checked); App().changed(); });
    return el('label', { class: 'prop check' }, [c, el('span', { text: label })]);
  }

  function select(label, value, options, onChange) {
    const s = el('select');
    for (const [v, t] of options) s.append(el('option', { value: v, text: t, selected: String(v) === String(value) }));
    s.addEventListener('change', () => { App().beginChange(); onChange(s.value); App().changed(); });
    return row(label, s);
  }

  function color(label, value, onChange) {
    const c = el('input', { type: 'color', value });
    c.addEventListener('input', () => { if (!editing) { App().beginChange(); editing = true; } onChange(c.value); App().changed({ light: true, keepPanel: true }); });
    c.addEventListener('change', () => { editing = false; App().changed({ keepPanel: true }); });
    return row(label, c);
  }

  function buttons(list) {
    return el('div', { class: 'prop-buttons' }, list.map(([t, fn, cls]) => el('button', { class: 'btn ' + (cls || ''), text: t, onclick: fn })));
  }

  const massMap = (s) => 0.1 * Math.pow(10, s * 3.7); // 0.1 … 500 кг
  const massUnmap = (m) => Math.log10(Math.max(0.1, m) / 0.1) / 3.7;

  /* ---------- панель свойств ---------- */
  function objectPanel(o) {
    const app = App();
    const def = Parts.PARTS[o.type];
    const ch = app.challenge;
    const ro = !!o.locked;
    const box = el('div');
    box.append(el('h3', { class: 'panel-title' }, [el('span', { text: def.icon + ' ' + def.name }), ro ? el('small', { text: '🔒 часть испытания' }) : null]));
    if (o.type === 'goal') { box.append(el('p', { class: 'hint', text: 'Зона цели испытания. Объект должен оказаться внутри.' })); return box; }
    const max = ch?.limits.maxSize || 3000;
    box.append(slider('X', o.x, { min: -5000, max: 5000, step: 1, digits: 0, unit: 'px', onInput: (v) => (o.x = v), disabled: ro }));
    box.append(slider('Y', o.y, { min: -5000, max: 5000, step: 1, digits: 0, unit: 'px', onInput: (v) => (o.y = v), disabled: ro }));
    box.append(slider('Угол', U.deg(o.angle || 0), { min: -180, max: 180, step: 1, digits: 0, unit: '°', onInput: (v) => (o.angle = U.rad(v)), disabled: ro }));
    if (Parts.isCircle(o)) box.append(slider('Радиус', o.r, { min: 4, max: max / 2, step: 1, digits: 0, unit: 'px', onInput: (v) => (o.r = v), disabled: ro }));
    else {
      box.append(slider('Ширина', o.w, { min: 4, max, step: 1, digits: 0, unit: 'px', onInput: (v) => (o.w = v), disabled: ro }));
      box.append(slider('Высота', o.h, { min: 4, max, step: 1, digits: 0, unit: 'px', onInput: (v) => (o.h = v), disabled: ro }));
    }
    if (!o.isStatic) {
      box.append(slider('Масса', Parts.mass(o), { min: 0.1, max: 500, step: 0.1, digits: 1, unit: 'кг', map: massMap, unmap: massUnmap,
        onInput: (v) => (o.density = v / Parts.area(o)), disabled: ro }));
    }
    box.append(slider('Упругость', o.restitution ?? 0, { min: 0, max: 1.1, step: 0.01, onInput: (v) => (o.restitution = v), disabled: ro }));
    box.append(slider('Трение', o.friction ?? 0.5, { min: 0, max: 1.5, step: 0.01, onInput: (v) => (o.friction = v), disabled: ro }));
    box.append(slider('Сопр. воздуха', o.frictionAir ?? app.scene.settings.airFriction, { min: 0, max: 0.1, step: 0.001, digits: 3, onInput: (v) => (o.frictionAir = v), disabled: ro }));
    if (!ch || ch.allowStatic || o.isStatic) box.append(checkbox('Неподвижное (статичное) тело', o.isStatic, (v) => (o.isStatic = v), ro || (ch && !ch.allowStatic)));
    if (o.type === 'wedge') box.append(checkbox('Отразить по горизонтали', o.flip, (v) => (o.flip = v), ro));
    box.append(color('Цвет', o.color || '#888888', (v) => (o.color = v)));

    if (!o.isStatic && !ro) {
      // мотор — дополнительное требование E
      const m = o.motor || { on: false, speed: 10, power: 60, keys: false };
      const sec = el('details', { class: 'prop-section', open: o.motor?.on || o.type === 'wheel' }, [el('summary', { text: '⚙ Мотор' })]);
      sec.append(checkbox('Мотор включён', m.on, (v) => { o.motor = Object.assign({}, m, { on: v }); }));
      sec.append(slider('Скорость (± — направление)', m.speed, { min: -40, max: 40, step: 0.5, digits: 1, unit: 'рад/с', onInput: (v) => (o.motor = Object.assign({}, o.motor || m, { speed: v })) }));
      sec.append(slider('Мощность', m.power, { min: 1, max: 100, step: 1, digits: 0, unit: '%', onInput: (v) => (o.motor = Object.assign({}, o.motor || m, { power: v })) }));
      sec.append(checkbox('Управлять клавишами ← →', m.keys, (v) => { o.motor = Object.assign({}, o.motor || m, { keys: v }); }));
      box.append(sec);
      const sec2 = el('details', { class: 'prop-section', open: !!(o.spin || o.combustion) }, [el('summary', { text: '✦ Начальное движение и сгорание' })]);
      sec2.append(slider('Начальное вращение', o.spin || 0, { min: -30, max: 30, step: 0.5, digits: 1, unit: 'рад/с', onInput: (v) => (o.spin = v) }));
      if (!Parts.isCircle(o)) {
        sec2.append(slider('Сгорание (поршень ДВС)', o.combustion || 0, { min: 0, max: 60, step: 1, digits: 0, unit: 'g', onInput: (v) => (o.combustion = v) }));
        sec2.append(el('p', { class: 'hint', text: 'Толкает тело вдоль его оси «вниз» в первой половине хода от верхней точки — как вспышка топлива в цилиндре.' }));
      }
      box.append(sec2);
    }
    if (!ro) {
      box.append(buttons([
        ['⧉ Дублировать', () => Lab.Editor.duplicate()],
        ['⤒ Вперёд', () => Lab.Editor.reorder(true)],
        ['⤓ Назад', () => Lab.Editor.reorder(false)],
        ['🗑 Удалить', () => Lab.Editor.deleteSelection(), 'danger'],
      ]));
    }
    return box;
  }

  function jointPanel(j) {
    const app = App();
    const t = Physics.JOINT_TYPES[j.type];
    const box = el('div');
    const A = app.scene.objects.find((o) => o.id === j.a), B = j.b ? app.scene.objects.find((o) => o.id === j.b) : null;
    box.append(el('h3', { class: 'panel-title', text: t.icon + ' ' + t.name }));
    box.append(el('p', { class: 'hint', text: `${Parts.PARTS[A.type].name} ↔ ${B ? Parts.PARTS[B.type].name : 'точка мира'}` }));
    if (j.type === 'spring') {
      box.append(slider('Длина покоя', j.length, { min: 5, max: 1200, step: 1, digits: 0, unit: 'px', onInput: (v) => (j.length = v) }));
      box.append(slider('Жёсткость', j.stiffness, { min: 0.002, max: 0.6, step: 0.001, digits: 3, onInput: (v) => (j.stiffness = v) }));
      box.append(slider('Затухание', j.damping, { min: 0, max: 0.3, step: 0.005, digits: 3, onInput: (v) => (j.damping = v) }));
    }
    if (j.type === 'rope') box.append(slider('Длина', j.length, { min: 5, max: 1500, step: 1, digits: 0, unit: 'px', onInput: (v) => (j.length = v) }));
    if (j.type !== 'spring') {
      box.append(select('Прочность', j.strength == null ? 'scene' : j.strength,
        [['scene', 'Как в сцене'], ...Physics.STRENGTH_NAMES.map((n, i) => [i, n])],
        (v) => (j.strength = v === 'scene' ? null : +v)));
    }
    if (j.b) box.append(checkbox('Соединённые тела сталкиваются', j.collide, (v) => (j.collide = v)));
    box.append(el('p', { class: 'hint', text: {
      hinge: 'Шарнир держит тела в одной точке и позволяет вращаться. Это настоящая связь Matter.Constraint длиной 0.',
      weld: 'Сварка — две связи на расстоянии друг от друга: тела не могут вращаться относительно друг друга.',
      spring: 'Пружина тянет к длине покоя с силой, пропорциональной растяжению (закон Гука).',
      rope: 'Верёвка работает только на растяжение: когда провисает — сила равна нулю.',
    }[j.type] }));
    box.append(buttons([['🗑 Удалить соединение', () => Lab.Editor.deleteSelection(), 'danger']]));
    return box;
  }

  function scenePanel() {
    const app = App();
    const s = app.scene;
    const box = el('div');
    box.append(el('h3', { class: 'panel-title', text: '⌁ Сцена' }));
    const name = el('input', { type: 'text', value: s.name || '' });
    name.addEventListener('change', () => { app.beginChange(); s.name = name.value; app.changed({ keepPanel: true }); });
    box.append(row('Название', name));
    box.append(slider('Гравитация', s.settings.gravity, { min: -2, max: 3, step: 0.05, unit: 'g', onInput: (v) => (s.settings.gravity = v) }));
    box.append(slider('Сопр. воздуха', s.settings.airFriction, { min: 0, max: 0.05, step: 0.001, digits: 3, onInput: (v) => (s.settings.airFriction = v) }));
    if (!app.challenge) {
      box.append(select('Прочность соединений', s.settings.jointStrength, Physics.STRENGTH_NAMES.map((n, i) => [i, n]), (v) => (s.settings.jointStrength = +v)));
    }
    box.append(viewToggles());
    const n = s.objects.length, nj = s.joints.length;
    const mass = s.objects.filter((o) => !o.isStatic).reduce((a, o) => a + Parts.mass(o), 0);
    box.append(el('div', { class: 'stats' }, [
      el('div', {}, [el('b', { text: n }), ' деталей']),
      el('div', {}, [el('b', { text: nj }), ' соединений']),
      el('div', {}, [el('b', { text: mass.toFixed(1) }), ' кг подвижной массы']),
    ]));
    box.append(el('p', { class: 'hint', html:
      'Перетащи деталь из палитры на холст. Клик — выбрать, рамка — выделить группу. ' +
      'Тела на шарнирах двигаются вместе (<kbd>Alt</kbd> — по одному). <kbd>Ctrl+D</kbd> — дублировать механизм.' }));
    return box;
  }

  function viewToggles() {
    const app = App();
    const wrap = el('div', { class: 'toggles' });
    const t = (label, key) => {
      const c = el('input', { type: 'checkbox' });
      c.checked = !!app.view[key];
      c.addEventListener('change', () => { app.view[key] = c.checked; app.saveView(); });
      return el('label', { class: 'prop check' }, [c, el('span', { text: label })]);
    };
    wrap.append(t('Сетка', 'grid'), t('Привязка к сетке (G)', 'snap'), t('Векторы скорости', 'vectors'), t('След выбранного тела', 'trail'));
    return wrap;
  }

  /* ---------- телеметрия в симуляции ---------- */
  function simPanel() {
    const app = App();
    const box = el('div');
    const id = [...app.sel.objs][0];
    const body = id ? app.world.bodies.get(id) : null;
    if (body && !body.isStatic) {
      const o = body.plab;
      box.append(el('h3', { class: 'panel-title', text: '📈 ' + Parts.PARTS[o.type].name }));
      const grid = el('div', { class: 'telemetry' });
      for (const [k, label] of [['speed', 'Скорость'], ['vx', 'Vx'], ['vy', 'Vy'], ['omega', 'ω'], ['rpm', 'Обороты'], ['y', 'Высота'], ['mass', 'Масса'], ['ke', 'Кин. энергия']]) {
        grid.append(el('div', { class: 'tm' }, [el('span', { text: label }), el('b', { id: 'tm-' + k, text: '—' })]));
      }
      box.append(grid);
      box.append(el('div', { class: 'graph-label', text: 'Скорость, м/с — последние 6 с' }));
      box.append(el('canvas', { id: 'speedGraph', class: 'graph' }));
      if (o.motor && !o.temp) {
        const sec = el('div', { class: 'prop-section' }, [el('h4', { text: '⚙ Мотор (меняется на ходу)' })]);
        const m = o.motor;
        const live = (k) => (v) => (m[k] = v);
        sec.append(checkbox('Включён', m.on, (v) => (m.on = v)));
        sec.append(slider('Скорость', m.speed, { min: -40, max: 40, step: 0.5, digits: 1, unit: 'рад/с', onInput: live('speed') }));
        sec.append(slider('Мощность', m.power, { min: 1, max: 100, step: 1, digits: 0, unit: '%', onInput: live('power') }));
        box.append(sec);
      }
    } else {
      box.append(el('h3', { class: 'panel-title', text: '▶ Симуляция' }));
      box.append(el('p', { class: 'hint', text: 'Нажми на тело, чтобы увидеть его скорость, обороты и энергию. Инструменты слева позволяют вмешиваться в работу механизма.' }));
    }
    const g = el('div', { class: 'prop-section' }, [el('h4', { text: 'Мир' })]);
    g.append(slider('Гравитация', app.world.engine.gravity.y, { min: -2, max: 3, step: 0.05, unit: 'g',
      onInput: (v) => { app.world.engine.gravity.y = v; } }));
    g.append(viewToggles());
    box.append(g);
    const broken = app.world.broken.size;
    box.append(el('div', { class: 'stats' }, [
      el('div', {}, [el('b', { id: 'st-bodies', text: Physics.allBodies(app.world).length }), ' тел']),
      el('div', {}, [el('b', { id: 'st-broken', text: broken }), ' соед. разрушено']),
    ]));
    return box;
  }

  UI.updateTelemetry = () => {
    const app = App();
    if (app.mode !== 'sim') return;
    const id = [...app.sel.objs][0];
    const body = id ? app.world.bodies.get(id) : null;
    const set = (k, v) => { const e = $('tm-' + k); if (e) e.textContent = v; };
    if (body) {
      const t = Physics.telemetry(body);
      set('speed', t.speed.toFixed(2) + ' м/с');
      set('vx', t.vx.toFixed(2) + ' м/с');
      set('vy', t.vy.toFixed(2) + ' м/с');
      set('omega', t.omega.toFixed(2) + ' рад/с');
      set('rpm', Math.round(t.rpm) + ' об/мин');
      set('y', t.y.toFixed(2) + ' м');
      set('mass', t.mass.toFixed(2) + ' кг');
      set('ke', t.ke.toFixed(1) + ' Дж');
      drawGraph(app.speedHist);
    }
    const b = $('st-bodies'); if (b) b.textContent = Physics.allBodies(app.world).length;
    const br = $('st-broken'); if (br) br.textContent = app.world.broken.size;
  };

  function drawGraph(hist) {
    const cv = $('speedGraph');
    if (!cv) return;
    const w = cv.clientWidth, h = cv.clientHeight, dpr = window.devicePixelRatio || 1;
    if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(140,160,200,0.18)'; ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(0, (h * i) / 4); ctx.lineTo(w, (h * i) / 4); ctx.stroke(); }
    if (hist.length < 2) return;
    const max = Math.max(0.5, ...hist) * 1.1;
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2; ctx.beginPath();
    hist.forEach((v, i) => {
      const x = (i / 359) * w, y = h - (v / max) * (h - 4) - 2;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
    ctx.fillStyle = '#9fb0cc'; ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(max.toFixed(1) + ' м/с', 4, 12);
  }

  UI.refreshProps = () => {
    const app = App();
    const panel = $('propsPanel');
    panel.innerHTML = '';
    if (app.mode === 'sim') { panel.append(simPanel()); return; }
    const objs = [...app.sel.objs], joints = [...app.sel.joints];
    if (objs.length === 1 && !joints.length) {
      const o = app.scene.objects.find((x) => x.id === objs[0]);
      if (o) return panel.append(objectPanel(o));
    }
    if (joints.length === 1 && !objs.length) {
      const j = app.scene.joints.find((x) => x.id === joints[0]);
      if (j) return panel.append(jointPanel(j));
    }
    if (objs.length + joints.length > 1) {
      const box = el('div');
      box.append(el('h3', { class: 'panel-title', text: `⬚ Выделено: ${objs.length} дет., ${joints.length} соед.` }));
      box.append(el('p', { class: 'hint', text: 'Группу можно двигать, поворачивать (Q / E), дублировать вместе с соединениями или удалить.' }));
      box.append(buttons([
        ['⧉ Дублировать группу', () => Lab.Editor.duplicate()],
        ['⟲ −15°', () => Lab.Editor.rotateSelection(-15)],
        ['⟳ +15°', () => Lab.Editor.rotateSelection(15)],
        ['🗑 Удалить', () => Lab.Editor.deleteSelection(), 'danger'],
      ]));
      return panel.append(box);
    }
    panel.append(scenePanel());
  };

  /* ---------- окна ---------- */
  UI.modal = (title, body, { wide = false } = {}) => {
    $('modalTitle').textContent = title;
    const b = $('modalBody');
    b.innerHTML = '';
    b.append(body);
    $('modal').classList.toggle('wide', wide);
    $('modalBack').hidden = false;
  };
  UI.closeModal = () => ($('modalBack').hidden = true);

  UI.showGallery = () => {
    const grid = el('div', { class: 'cards' });
    for (const ex of Examples.list) {
      const scene = ex.build();
      const card = el('button', { class: 'card', onclick: () => { UI.closeModal(); App().loadExample(ex.id); } }, [
        Render.thumbnail(scene, 300, 160),
        el('div', { class: 'card-body' }, [el('h4', { text: ex.name }), el('small', { text: ex.tag }), el('p', { text: ex.desc })]),
      ]);
      grid.append(card);
    }
    UI.modal('Галерея механизмов — тесты физического движка', grid, { wide: true });
  };

  UI.showChallenges = () => {
    const best = Storage.bestScores();
    const grid = el('div', { class: 'cards' });
    for (const ch of Challenges.list) {
      const L = ch.limits;
      const lim = [`≤ ${L.parts} деталей`, L.joints != null ? `≤ ${L.joints} соед.` : null, L.wheels != null ? `≤ ${L.wheels} колёс` : null, `размер ≤ ${L.maxSize}`,
        !ch.allowStatic ? 'без статичных' : null].filter(Boolean).join(' · ');
      const card = el('button', { class: 'card', onclick: () => { UI.closeModal(); App().startChallenge(ch.id); } }, [
        Render.thumbnail(ch.build(), 300, 140),
        el('div', { class: 'card-body' }, [
          el('h4', { text: ch.icon + ' ' + ch.name }),
          el('p', { text: ch.goalText }),
          el('small', { text: lim }),
          el('div', { class: 'best', text: best[ch.id] ? `Рекорд: ${best[ch.id]} очков` : 'Ещё не пройдено' }),
        ]),
      ]);
      grid.append(card);
    }
    const intro = el('p', { class: 'hint', text: 'Каждое испытание — цель и ограничения. Очки: 1000 − 45 за деталь − 25 за соединение − 8 за секунду. Чем экономнее и быстрее решение, тем больше звёзд.' });
    UI.modal('Инженерные испытания', el('div', {}, [intro, grid]), { wide: true });
  };

  UI.showSave = () => {
    const app = App();
    const input = el('input', { type: 'text', value: app.scene.name || 'Моя конструкция' });
    const doSave = () => {
      const n = input.value.trim();
      if (!n) return;
      app.scene.name = n;
      if (Storage.save(n, app.scene)) { UI.toast('Сохранено: ' + n, 'ok'); UI.closeModal(); UI.refreshProps(); }
      else UI.toast('Не удалось сохранить (хранилище браузера недоступно)', 'err');
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && doSave());
    UI.modal('Сохранить конструкцию', el('div', { class: 'form' }, [
      row('Название', input),
      el('p', { class: 'hint', text: 'Сохраняются все детали, их параметры и соединения (с точками крепления). Хранится в этом браузере.' }),
      buttons([['💾 Сохранить', doSave, 'btn-primary']]),
    ]));
    setTimeout(() => input.select(), 50);
  };

  UI.showLoad = () => {
    const saves = Storage.listSaves();
    const names = Object.keys(saves).sort((a, b) => saves[b].date - saves[a].date);
    const list = el('div', { class: 'save-list' });
    if (!names.length) list.append(el('p', { class: 'hint', text: 'Пока нет сохранённых конструкций. Открой пример из галереи и сохрани его.' }));
    for (const n of names) {
      const s = saves[n];
      const item = el('div', { class: 'save-item' }, [
        Render.thumbnail(s.scene, 120, 70),
        el('div', { class: 'save-info' }, [el('b', { text: n }), el('small', { text: `${s.scene.objects.length} дет. · ${s.scene.joints.length} соед. · ${new Date(s.date).toLocaleString('ru-RU')}` })]),
        el('button', { class: 'btn btn-primary', text: 'Открыть', onclick: () => { UI.closeModal(); App().loadScene(Storage.load(n)); } }),
        el('button', { class: 'btn danger', text: '✕', title: 'Удалить', onclick: () => { if (confirm(`Удалить «${n}»?`)) { Storage.remove(n); UI.showLoad(); } } }),
      ]);
      list.append(item);
    }
    UI.modal('Сохранённые конструкции', list);
  };

  UI.showHelp = () => {
    const html = `
      <div class="help">
        <h4>Конструктор</h4>
        <ul>
          <li>Перетащи деталь из палитры на холст или выбери её и нажми на холст (<kbd>Shift</kbd> — поставить несколько).</li>
          <li>Клик — выбрать, <kbd>Shift</kbd>+клик — добавить к выделению, рамка по пустому месту — выбрать группу.</li>
          <li>Тяни тело — переместить. Тела на шарнирах и сварке едут вместе; <kbd>Alt</kbd> — двигать одно.</li>
          <li>Жёлтый кружок над телом — поворот, квадрат в углу — размер.</li>
          <li><b>Шарнир</b>: нажми там, где перекрываются два тела. Если тело одно — оно крепится к миру. У колеса шарнир прилипает к центру — это ось.</li>
          <li><b>Пружина / верёвка</b>: клик по первому телу, затем по второму телу или по пустому месту (точка подвеса).</li>
        </ul>
        <h4>Симуляция</h4>
        <ul>
          <li><b>Тянуть</b> — хватай тела мышью/пальцем. <b>Импульс</b> — потяни от тела: стрелка задаёт направление и силу.</li>
          <li><b>Бросить</b> — новые тела прямо в работающий мир (потяни назад, как рогатку). <b>Резать</b> — проведи по соединению.</li>
          <li><b>Взрыв</b> — радиальная волна. Скорость времени: ¼×, ½×, 1×, 2×.</li>
          <li>Моторы «по клавишам» управляются <kbd>←</kbd>/<kbd>→</kbd> или <kbd>A</kbd>/<kbd>D</kbd>.</li>
        </ul>
        <h4>Клавиши</h4>
        <div class="keys">
          <span><kbd>Пробел</kbd> запуск/пауза</span><span><kbd>R</kbd> сброс</span><span><kbd>Ctrl+Z</kbd>/<kbd>Ctrl+Y</kbd> отмена/повтор</span>
          <span><kbd>Del</kbd> удалить</span><span><kbd>Ctrl+D</kbd> дублировать</span><span><kbd>Ctrl+C</kbd>/<kbd>V</kbd> копировать</span>
          <span><kbd>Q</kbd>/<kbd>E</kbd> поворот 15°</span><span><kbd>G</kbd> привязка к сетке</span><span><kbd>V H S T W</kbd> инструменты</span>
          <span><kbd>1–5</kbd> инструменты симуляции</span><span>колесо мыши — масштаб</span><span>правая кнопка — двигать холст</span>
        </div>
        <h4>Как это устроено</h4>
        <p>Сцена хранится как данные (объекты + соединения в локальных координатах тел). При каждом изменении и при запуске
        мир Matter.js строится из этих данных заново, а кадр рисуется по положениям тел Matter.js. Шаг физики постоянный — 1/60 с;
        замедление меняет масштаб времени движка, ускорение делает два шага за кадр.</p>
      </div>`;
    UI.modal('Справка', el('div', { html }));
  };

  UI.showResult = (won, info) => {
    const app = App();
    const box = el('div', { class: 'result ' + (won ? 'won' : 'lost') });
    if (won) {
      const isBest = Storage.setBest(app.challenge.id, info.score);
      box.append(el('div', { class: 'stars', text: '★'.repeat(info.stars) + '☆'.repeat(3 - info.stars) }));
      box.append(el('h3', { text: `${info.score} очков${isBest ? ' — новый рекорд!' : ''}` }));
      box.append(el('p', { text: `Деталей: ${info.parts} · соединений: ${info.joints} · время: ${info.time.toFixed(1)} с` }));
      box.append(el('p', { class: 'hint', text: 'Попробуй решить задачу меньшим числом деталей или быстрее — это даст больше очков.' }));
    } else {
      box.append(el('div', { class: 'stars', text: '✕' }));
      box.append(el('h3', { text: info.message || 'Не получилось' }));
      box.append(el('p', { class: 'hint', text: 'Нажми «Сброс», доработай механизм и запусти снова.' }));
    }
    box.append(buttons([
      ['⟲ Доработать', () => { UI.closeModal(); app.reset(); }, 'btn-primary'],
      ['Смотреть дальше', () => UI.closeModal()],
      ['Все испытания', () => UI.showChallenges()],
    ]));
    UI.modal(won ? 'Испытание пройдено!' : 'Испытание провалено', box);
  };

  /* ---------- баннер испытания ---------- */
  UI.refreshBanner = () => {
    const app = App();
    const b = $('challengeBanner');
    const ch = app.challenge;
    if (!ch) { b.hidden = true; return; }
    b.hidden = false;
    const u = Challenges.usage(app.scene);
    const L = ch.limits;
    const cnt = (v, max) => `<span class="${v > max ? 'over' : ''}">${v}/${max}</span>`;
    const st = app.judge;
    let status = '';
    if (app.mode === 'sim' && st) {
      if (st.status === 'running') status = `<div class="progress"><i style="width:${Math.round(st.progress * 100)}%"></i></div>`;
      else if (st.status === 'won') status = '<b class="ok">✔ Цель достигнута</b>';
      else status = `<b class="bad">✕ ${U.escape(st.message)}</b>`;
    }
    b.innerHTML = `
      <div class="cb-head"><b>${ch.icon} ${U.escape(ch.name)}</b>
        <button class="btn icon" id="cbExit" title="Выйти из испытания">✕</button></div>
      <div class="cb-goal">${U.escape(ch.goalText)}</div>
      <div class="cb-limits">Детали ${cnt(u.parts, L.parts)}${L.joints != null ? ' · Соединения ' + cnt(u.joints, L.joints) : ''}${L.wheels != null ? ' · Колёса ' + cnt(u.wheels, L.wheels) : ''} · Время ≤ ${ch.timeLimit} с</div>
      ${status}`;
    $('cbExit').onclick = () => app.exitChallenge();
  };

  UI.refresh = () => {
    const app = App();
    document.getElementById('app').dataset.mode = app.mode;
    $('modeBadge').textContent = app.mode === 'edit' ? 'КОНСТРУКТОР' : app.running ? 'СИМУЛЯЦИЯ' : 'ПАУЗА';
    const play = $('btnPlay');
    play.innerHTML = app.mode === 'sim' && app.running ? '⏸ <span>Пауза</span>' : '▶ <span>Запуск</span>';
    $('btnUndo').disabled = app.mode !== 'edit' || !app.history.canUndo;
    $('btnRedo').disabled = app.mode !== 'edit' || !app.history.canRedo;
    for (const b of document.querySelectorAll('[data-tool]')) {
      const t = b.dataset.tool;
      b.classList.toggle('on', t === app.tool || t === app.simTool && app.mode === 'sim');
    }
    for (const b of document.querySelectorAll('#partPalette .part')) b.classList.toggle('on', app.tool === 'add:' + b.dataset.type);
    for (const b of document.querySelectorAll('#speedSeg button')) b.classList.toggle('on', +b.dataset.speed === app.speed);
    const hasKeys = app.mode === 'sim' && [...app.world.bodies.values()].some((b) => b.plab?.motor?.on && b.plab.motor.keys);
    $('driveCtrl').hidden = !hasKeys;
    UI.refreshSimToolOptions();
    UI.refreshBanner();
    UI.refreshProps();
  };

  UI.refreshSimToolOptions = () => {
    const app = App();
    const box = $('simToolOptions');
    box.innerHTML = '';
    const o = Lab.Sim.options;
    const sl = (label, key, min, max, step, unit) => {
      const r = el('input', { type: 'range', min, max, step, value: o[key] });
      const v = el('b', { text: o[key] + ' ' + unit });
      r.addEventListener('input', () => { o[key] = +r.value; v.textContent = o[key] + ' ' + unit; });
      return el('label', { class: 'prop' }, [el('span', { class: 'prop-label' }, [label + ': ', v]), r]);
    };
    if (app.simTool === 'impulse') box.append(sl('Сила импульса', 'impulse', 5, 200, 5, '×'), el('p', { class: 'hint', text: 'Нажми на тело и потяни — длина стрелки × сила = импульс J. Δv = J / m: лёгкое тело полетит быстрее.' }));
    if (app.simTool === 'spawn') {
      const s = el('select');
      for (const t of ['ball', 'block', 'weight', 'wheel']) s.append(el('option', { value: t, text: Parts.PARTS[t].name, selected: o.spawnType === t }));
      s.addEventListener('change', () => (o.spawnType = s.value));
      box.append(row('Что бросать', s), sl('Масса', 'spawnMass', 0.5, 100, 0.5, 'кг'));
    }
    if (app.simTool === 'blast') box.append(sl('Мощность', 'blast', 10, 200, 5, ''));
    if (app.simTool === 'grab') box.append(el('p', { class: 'hint', text: 'Хватай и тяни тела — механизм продолжает работать. Клик по телу показывает его скорость справа.' }));
    if (app.simTool === 'cut') box.append(el('p', { class: 'hint', text: 'Проведи по пружине, верёвке или шарниру, чтобы разрушить соединение.' }));
  };

  Lab.UI = UI;
})(window.Lab);
