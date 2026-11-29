/* Ядро приложения: состояние, режимы «Конструктор» / «Симуляция», игровой цикл,
   маршрутизация ввода (мышь, касания, клавиатура) и испытания.

   Архитектура:
     App.scene  — описание конструкции (данные, сохраняются в JSON)
     App.world  — мир Matter.js, построенный из App.scene (Physics.build)
     Editor     — меняет App.scene в режиме конструктора
     Sim        — взаимодействует с App.world во время симуляции
     Render     — рисует App.world на canvas каждый кадр
     UI         — панели и окна                                                   */
(function (Lab) {
  'use strict';
  const { U, Physics, Render, Storage, Examples, Challenges, Editor, Sim, UI, History } = Lab;
  const $ = (id) => document.getElementById(id);

  const App = {
    scene: null,
    world: null,
    mode: 'edit', // 'edit' | 'sim'
    running: false,
    speed: 1,
    tool: 'select',
    simTool: 'grab',
    sel: { objs: new Set(), joints: new Set() },
    history: new History(),
    challenge: null,
    judge: null,
    view: Object.assign({ grid: true, snap: false, vectors: false, trail: true }, U.store.get('physlab.view.v1', {})),
    trail: [],
    speedHist: [],
    sparks: [],
    keys: { left: false, right: false },
    dirty: true,
    toast: (m, k) => UI.toast(m, k),
    ui: { refresh: () => UI.refresh() },
  };
  Lab.App = App;
  const cv = $('canvas');

  /* ---------- изменения сцены ---------- */
  /** Вызывать ДО изменения сцены: запоминает состояние для отмены. */
  App.beginChange = () => App.history.push(App.scene);
  /** Вызывать ПОСЛЕ изменения сцены. light — промежуточный шаг жеста (без автосохранения). */
  App.changed = (opts = {}) => {
    if (App.mode === 'edit') App.dirty = true;
    if (!opts.light) {
      if (!App.challenge) Storage.autosave(App.scene);
      if (opts.keepPanel) { UI.refreshBanner(); refreshButtons(); } else UI.refresh();
    } else UI.refreshBanner();
  };
  function refreshButtons() {
    $('btnUndo').disabled = App.mode !== 'edit' || !App.history.canUndo;
    $('btnRedo').disabled = App.mode !== 'edit' || !App.history.canRedo;
  }
  App.saveView = () => U.store.set('physlab.view.v1', App.view);
  Object.defineProperty(App, 'snap', { get: () => App.view.snap });

  App.rebuild = () => {
    App.world = Physics.build(App.scene, 'edit');
    App.dirty = false;
  };

  App.select = (ids) => {
    App.sel.objs = new Set(ids);
    App.sel.joints = new Set();
    UI.refreshProps();
  };
  App.toggleSelect = (id) => {
    App.sel.objs.has(id) ? App.sel.objs.delete(id) : App.sel.objs.add(id);
    UI.refreshProps();
  };
  App.selectJoint = (id, add = false) => {
    if (!add) App.sel.objs = new Set();
    if (!add) App.sel.joints = new Set();
    App.sel.joints.add(id);
    UI.refreshProps();
  };
  App.selectLive = (id) => {
    const prev = [...App.sel.objs][0];
    App.sel.objs = new Set(id ? [id] : []);
    App.sel.joints = new Set();
    if (prev !== id) { App.trail = []; App.speedHist = []; UI.refreshProps(); }
  };

  const narrow = () => window.matchMedia('(max-width: 860px)').matches;
  App.setTool = (t) => {
    // на телефоне шторка с деталями закрывает холст — убираем её после выбора инструмента
    if (narrow() && t !== 'select') $('leftPanel').classList.remove('open');
    if (App.mode === 'sim') { App.simTool = t; Sim.cancel(); }
    else { App.tool = t; Editor.cancel(); }
    cv.style.cursor = App.mode === 'sim' ? Sim.cursor(App.simTool) : t === 'pan' ? 'grab' : t === 'select' ? 'default' : 'crosshair';
    const hints = {
      hinge: 'Нажми там, где перекрываются два тела. У колеса шарнир «прилипает» к центру — получается ось.',
      weld: 'Нажми там, где перекрываются два тела — они станут единым жёстким узлом.',
      spring: 'Клик по первому телу, затем по второму телу или по пустому месту.',
      rope: 'Клик по телу, затем по точке подвеса или второму телу. Верёвка держит только на растяжение.',
    };
    $('jointHint').textContent = hints[t] || 'Колесо крепится к корпусу осью: выбери «Шарнир» и нажми на центр колеса поверх корпуса.';
    UI.refresh();
  };

  /* ---------- режимы ---------- */
  App.play = () => {
    if (App.mode === 'edit') {
      if (App.challenge) {
        const errs = Challenges.validate(App.challenge, App.scene);
        if (errs.length) { UI.toast('Нельзя запустить: ' + errs.join(', '), 'err'); return; }
      }
      Editor.cancel();
      App.world = Physics.build(U.deepClone(App.scene), 'sim');
      // в симуляции изменения мотора на ходу применяются и к конструкции
      for (const body of App.world.bodies.values()) {
        const orig = App.scene.objects.find((o) => o.id === body.plab.id);
        if (orig && orig.motor) body.plab.motor = orig.motor;
      }
      App.mode = 'sim';
      App.trail = []; App.speedHist = []; App.sparks = [];
      const keepSel = [...App.sel.objs].filter((id) => App.world.bodies.has(id)).slice(0, 1);
      App.sel = { objs: new Set(keepSel), joints: new Set() };
      if (!keepSel.length && App.scene.focus && App.world.bodies.has(App.scene.focus)) App.sel.objs.add(App.scene.focus);
      App.judge = App.challenge ? Challenges.judge(App.challenge, App.scene) : null;
      App.resultShown = false;
    }
    App.running = true;
    UI.refresh();
  };
  App.pause = () => { App.running = false; UI.refresh(); };
  App.togglePlay = () => (App.mode === 'sim' && App.running ? App.pause() : App.play());
  App.step = () => {
    if (App.mode === 'edit') { App.play(); App.running = false; }
    Physics.step(App.world, 1);
    afterStep();
    UI.refresh();
  };
  App.reset = () => {
    Sim.cancel();
    App.mode = 'edit';
    App.running = false;
    App.judge = null;
    App.rebuild();
    const keep = [...App.sel.objs].filter((id) => App.scene.objects.some((o) => o.id === id));
    App.sel = { objs: new Set(keep), joints: new Set() };
    UI.refresh();
  };

  App.setSpeed = (s) => { App.speed = s; UI.refresh(); };

  /* ---------- загрузка сцен ---------- */
  App.loadScene = (scene, { fit = true, keepChallenge = false } = {}) => {
    if (!scene) return;
    if (App.mode === 'sim') App.reset();
    if (!keepChallenge) { App.challenge = null; }
    App.history.clear();
    App.scene = scene;
    App.sel = { objs: new Set(), joints: new Set() };
    if (scene.focus) App.sel.objs.add(scene.focus);
    App.rebuild();
    if (fit) Render.fit(cv, scene);
    if (!App.challenge) Storage.autosave(scene);
    UI.refresh();
  };

  App.loadExample = (id) => {
    const ex = Examples.get(id);
    if (!ex) return;
    App.loadScene(ex.build());
    UI.toast(`Пример «${ex.name}» — нажми ▶ Запуск`);
  };

  App.newScene = () => {
    if (App.scene && App.scene.objects.length > 1 && !confirm('Начать новую конструкцию? Текущая будет закрыта — сохрани её, если она нужна.')) return;
    App.loadScene(Physics.emptyScene());
    Render.camera = Object.assign(Render.camera, { x: 0, y: 150, zoom: Math.min(1, cv.clientWidth / 1100) });
  };

  App.startChallenge = (id) => {
    const ch = Challenges.get(id);
    if (!ch) return;
    if (App.mode === 'sim') App.reset();
    App.challenge = ch;
    App.loadScene(ch.build(), { keepChallenge: true });
    App.setTool('select');
    UI.toast('Испытание: ' + ch.name);
  };
  App.exitChallenge = () => {
    App.challenge = null;
    App.loadScene(Storage.autoload() || Physics.emptyScene());
  };

  /* ---------- палитра: перетаскивание на холст ---------- */
  App.paletteDragStart = (type, e) => {
    if (App.mode !== 'edit') return;
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    const overCanvas = (ev) => {
      const r = cv.getBoundingClientRect();
      return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    };
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 6) {
        moved = true;
        if (narrow()) $('leftPanel').classList.remove('open');
      }
      Editor.setGhost(moved && overCanvas(ev) ? type : null, moved && overCanvas(ev) ? toWorld(ev) : null);
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      Editor.setGhost(null);
      if (moved && overCanvas(ev)) { Editor.addPart(type, toWorld(ev)); App.setTool('select'); }
      else if (!moved) App.setTool(App.tool === 'add:' + type ? 'select' : 'add:' + type);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /* ---------- ввод на холсте ---------- */
  function toWorld(ev) {
    const r = cv.getBoundingClientRect();
    return Render.screenToWorld(cv, { x: ev.clientX - r.left, y: ev.clientY - r.top });
  }
  const pointers = new Map();
  let pan = null, pinch = null, spaceDown = false;

  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      // два пальца — масштаб и сдвиг; отменяем начатый жест
      Editor.pointerUp(e, toWorld(e)); Sim.pointerUp(e, toWorld(e));
      const [a, b] = [...pointers.values()];
      pinch = { d: U.dist(a, b), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, cam: Object.assign({}, Render.camera) };
      return;
    }
    const isPan = e.button === 1 || e.button === 2 || spaceDown || (App.mode === 'edit' ? App.tool === 'pan' : App.simTool === 'simpan');
    if (isPan) { pan = { x: e.clientX, y: e.clientY, cam: Object.assign({}, Render.camera) }; cv.style.cursor = 'grabbing'; return; }
    if (e.button !== 0) return;
    const p = toWorld(e);
    if (App.mode === 'edit') Editor.pointerDown(e, p); else Sim.pointerDown(e, p);
  });
  cv.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = U.dist(a, b), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const z = U.clamp(pinch.cam.zoom * (d / pinch.d), 0.1, 4);
      Render.camera.zoom = z;
      Render.camera.x = pinch.cam.x - (mid.x - pinch.mid.x) / z;
      Render.camera.y = pinch.cam.y - (mid.y - pinch.mid.y) / z;
      return;
    }
    if (pan) {
      Render.camera.x = pan.cam.x - (e.clientX - pan.x) / Render.camera.zoom;
      Render.camera.y = pan.cam.y - (e.clientY - pan.y) / Render.camera.zoom;
      App.follow = false;
      return;
    }
    const p = toWorld(e);
    if (App.mode === 'edit') Editor.pointerMove(e, p); else Sim.pointerMove(e, p);
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (pinch) { if (pointers.size < 2) pinch = null; return; }
    if (pan) { pan = null; App.setTool(App.mode === 'sim' ? App.simTool : App.tool); return; }
    const p = toWorld(e);
    if (App.mode === 'edit') Editor.pointerUp(e, p); else Sim.pointerUp(e, p);
  };
  cv.addEventListener('pointerup', endPointer);
  cv.addEventListener('pointercancel', endPointer);
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = cv.getBoundingClientRect();
    const sp = { x: e.clientX - r.left, y: e.clientY - r.top };
    const before = Render.screenToWorld(cv, sp);
    Render.camera.zoom = U.clamp(Render.camera.zoom * Math.exp(-e.deltaY * 0.0015), 0.1, 4);
    const after = Render.screenToWorld(cv, sp);
    Render.camera.x += before.x - after.x;
    Render.camera.y += before.y - after.y;
  }, { passive: false });

  const zoomBy = (k) => (Render.camera.zoom = U.clamp(Render.camera.zoom * k, 0.1, 4));
  $('zoomIn').onclick = () => zoomBy(1.25);
  $('zoomOut').onclick = () => zoomBy(0.8);
  $('zoomFit').onclick = () => Render.fit(cv, App.scene);

  /* ---------- клавиатура ---------- */
  window.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if (!$('modalBack').hidden) { if (e.key === 'Escape') UI.closeModal(); return; }
    const k = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    if (k === 'arrowleft' || k === 'a') { App.keys.left = true; if (App.mode === 'sim') { e.preventDefault(); return; } }
    if (k === 'arrowright' || k === 'd') { if (!ctrl) { App.keys.right = true; if (App.mode === 'sim') { e.preventDefault(); return; } } }
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) App.togglePlay(); spaceDown = false; return; }
    if (ctrl && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (ctrl && k === 'y') { e.preventDefault(); redo(); return; }
    if (ctrl && k === 's') { e.preventDefault(); UI.showSave(); return; }
    if (App.mode === 'edit') {
      if (ctrl && k === 'd') { e.preventDefault(); Editor.duplicate(); return; }
      if (ctrl && k === 'c') { Editor.copy(); return; }
      if (ctrl && k === 'v') { Editor.paste(); return; }
      if (ctrl && k === 'a') { e.preventDefault(); App.select(App.scene.objects.filter((o) => !o.locked).map((o) => o.id)); return; }
      if (k === 'delete' || k === 'backspace') { e.preventDefault(); Editor.deleteSelection(); return; }
      if (k === 'escape') { Editor.cancel(); App.setTool('select'); App.select([]); return; }
      if (k === 'q') return Editor.rotateSelection(-15);
      if (k === 'e') return Editor.rotateSelection(15);
      if (k === 'g') { App.view.snap = !App.view.snap; App.saveView(); UI.toast('Привязка к сетке: ' + (App.view.snap ? 'вкл' : 'выкл')); UI.refreshProps(); return; }
      const tools = { v: 'select', h: 'hinge', s: 'spring', t: 'rope', w: 'weld' };
      if (tools[k] && !ctrl) return App.setTool(tools[k]);
      const step = e.shiftKey ? 10 : 1;
      if (k === 'arrowup') { e.preventDefault(); return Editor.nudge(0, -step); }
      if (k === 'arrowdown') { e.preventDefault(); return Editor.nudge(0, step); }
      if (k === 'arrowleft') { e.preventDefault(); return Editor.nudge(-step, 0); }
      if (k === 'arrowright') { e.preventDefault(); return Editor.nudge(step, 0); }
    } else {
      if (k === 'r') return App.reset();
      const tools = { 1: 'grab', 2: 'impulse', 3: 'spawn', 4: 'cut', 5: 'blast' };
      if (tools[k]) return App.setTool(tools[k]);
      if (k === 'escape') return App.reset();
    }
  });
  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'arrowleft' || k === 'a') App.keys.left = false;
    if (k === 'arrowright' || k === 'd') App.keys.right = false;
  });
  window.addEventListener('blur', () => { App.keys.left = App.keys.right = false; });

  // кнопки газа для телефона
  const hold = (id, key) => {
    const b = $(id);
    const on = (e) => { e.preventDefault(); App.keys[key] = true; };
    const off = () => (App.keys[key] = false);
    b.addEventListener('pointerdown', on);
    b.addEventListener('pointerup', off);
    b.addEventListener('pointerleave', off);
    b.addEventListener('pointercancel', off);
  };
  hold('driveLeft', 'left');
  hold('driveRight', 'right');

  function undo() {
    if (App.mode !== 'edit') return;
    const s = App.history.undo(App.scene);
    if (s) { App.scene = s; App.sel = { objs: new Set(), joints: new Set() }; App.changed(); App.dirty = true; }
  }
  function redo() {
    if (App.mode !== 'edit') return;
    const s = App.history.redo(App.scene);
    if (s) { App.scene = s; App.sel = { objs: new Set(), joints: new Set() }; App.changed(); App.dirty = true; }
  }

  /* ---------- кнопки ---------- */
  $('btnPlay').onclick = () => App.togglePlay();
  $('btnStep').onclick = () => App.step();
  $('btnReset').onclick = () => App.reset();
  $('btnUndo').onclick = undo;
  $('btnRedo').onclick = redo;
  $('btnGallery').onclick = () => UI.showGallery();
  $('btnChallenges').onclick = () => UI.showChallenges();
  for (const b of document.querySelectorAll('#speedSeg button')) b.onclick = () => App.setSpeed(+b.dataset.speed);
  for (const b of document.querySelectorAll('[data-tool]')) b.onclick = () => App.setTool(b.dataset.tool);
  $('modalClose').onclick = UI.closeModal;
  $('modalBack').addEventListener('pointerdown', (e) => e.target === $('modalBack') && UI.closeModal());

  const fileMenu = $('fileMenu');
  $('btnFile').onclick = (e) => { e.stopPropagation(); fileMenu.classList.toggle('open'); };
  document.addEventListener('click', () => fileMenu.classList.remove('open'));
  fileMenu.addEventListener('click', async (e) => {
    const act = e.target.dataset.act;
    if (!act) return;
    fileMenu.classList.remove('open');
    if (App.mode === 'sim' && act !== 'help' && act !== 'share' && act !== 'export') App.reset();
    if (act === 'new') App.newScene();
    if (act === 'save') UI.showSave();
    if (act === 'load') UI.showLoad();
    if (act === 'export') Storage.exportFile(App.scene);
    if (act === 'import') $('fileInput').click();
    if (act === 'help') UI.showHelp();
    if (act === 'share') {
      const link = Storage.shareLink(App.scene);
      try { await navigator.clipboard.writeText(link); UI.toast('Ссылка скопирована — отправь её другу', 'ok'); }
      catch (err) { prompt('Скопируй ссылку:', link); }
    }
  });
  $('fileInput').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try { App.loadScene(await Storage.importFile(f)); UI.toast('Конструкция загружена', 'ok'); }
    catch (err) { UI.toast('Ошибка импорта: ' + err.message, 'err'); }
  });

  $('toggleLeft').onclick = () => { $('leftPanel').classList.toggle('open'); $('rightPanel').classList.remove('open'); };
  $('toggleRight').onclick = () => { $('rightPanel').classList.toggle('open'); $('leftPanel').classList.remove('open'); };

  /* ---------- цикл ---------- */
  App.addSparks = (p, n = 12, power = 1) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = (1 + Math.random() * 4) * power;
      App.sparks.push({ x: p.x, y: p.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1 });
    }
  };

  function afterStep() {
    const w = App.world;
    for (const ev of w.events.splice(0)) {
      App.addSparks(ev.at, ev.type === 'break' ? 16 : 8);
      if (ev.type === 'break') UI.toast('Соединение не выдержало нагрузки!', 'err');
    }
    const id = [...App.sel.objs][0];
    const body = id && w.bodies.get(id);
    if (body) {
      if (App.view.trail) {
        App.trail.push({ x: body.position.x, y: body.position.y });
        if (App.trail.length > 360) App.trail.shift();
      }
      App.speedHist.push(Physics.telemetry(body).speed);
      if (App.speedHist.length > 360) App.speedHist.shift();
    }
    if (App.judge) {
      const prev = App.judge.status;
      App.judge.update(w);
      if (prev === 'running' && App.judge.status !== 'running' && !App.resultShown) {
        App.resultShown = true;
        if (App.judge.status === 'won') UI.showResult(true, Challenges.score(App.challenge, App.scene, App.judge.time));
        else UI.showResult(false, { message: App.judge.message });
        UI.refreshBanner();
      }
    }
  }

  let lastUi = 0, lastBanner = 0;
  function frame(t) {
    requestAnimationFrame(frame);
    resize();
    if (App.mode === 'edit' && App.dirty) App.rebuild();
    if (App.mode === 'sim' && App.running) {
      App.world.drive = (App.keys.right ? 1 : 0) - (App.keys.left ? 1 : 0);
      Physics.step(App.world, App.speed);
      afterStep();
      // камера следует за машиной в примере с транспортом
      const f = App.scene.follow && App.world.bodies.get(App.scene.follow);
      if (f && App.follow !== false) {
        Render.camera.x += (f.position.x - Render.camera.x) * 0.08;
        Render.camera.y += (f.position.y - 60 - Render.camera.y) * 0.05;
      }
    }
    for (const s of App.sparks) { s.x += s.vx; s.y += s.vy; s.vy += 0.2; s.life -= 0.03; }
    App.sparks = App.sparks.filter((s) => s.life > 0);

    const selId = [...App.sel.objs][0];
    const selBody = App.mode === 'sim' && selId ? App.world.bodies.get(selId) : null;
    const state = {
      showGrid: App.view.grid,
      showVectors: App.view.vectors && App.mode === 'sim',
      selObjs: App.sel.objs,
      selJoints: App.sel.joints,
      handles: App.mode === 'edit' ? Editor.handles() : null,
      trail: App.mode === 'sim' && App.view.trail ? App.trail : null,
      sparks: App.sparks,
      lines: App.judge ? App.judge.lines() : App.challenge && App.scene.challengeGoal?.type === 'hold' ? [{ y: App.scene.challengeGoal.lineY, x1: -2000, x2: 2000, label: 'Груз должен остаться выше этой линии' }] : null,
      goalHit: App.judge ? App.judge.goalHit() : null,
      overlay: App.mode === 'edit' ? Editor.overlay : Sim.overlay,
      speedLabel: selBody && !selBody.isStatic ? {
        pos: { x: selBody.position.x, y: selBody.bounds.min.y },
        text: Physics.telemetry(selBody).speed.toFixed(2) + ' м/с',
      } : null,
    };
    Render.draw(cv, App.world, state);

    if (t - lastUi > 100) { lastUi = t; UI.updateTelemetry(); updateHud(); }
    if (App.judge && App.judge.status === 'running' && t - lastBanner > 250) { lastBanner = t; UI.refreshBanner(); }
  }

  function updateHud() {
    $('simClock').textContent = (App.mode === 'sim' ? App.world.time : 0).toFixed(2) + ' с';
    const z = Math.round(Render.camera.zoom * 100);
    const info = App.mode === 'edit'
      ? `${App.scene.objects.length} дет. · ${App.scene.joints.length} соед. · ${z}%${App.view.snap ? ' · сетка' : ''}`
      : `${Physics.allBodies(App.world).length} тел · ${App.speed}× · ${z}%`;
    $('hudInfo').textContent = info;
  }

  let lastW = 0, lastH = 0;
  function resize() {
    const r = cv.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const top = document.querySelector('.topbar').getBoundingClientRect().height;
    document.documentElement.style.setProperty('--topbar-h', top + 'px');
    if (r.width === lastW && r.height === lastH) return;
    lastW = r.width; lastH = r.height;
    cv.style.width = r.width + 'px';
    cv.style.height = r.height + 'px';
    cv.width = Math.round(r.width * dpr);
    cv.height = Math.round(r.height * dpr);
  }

  /* ---------- старт ---------- */
  UI.buildPalette();
  resize();
  const fromLink = Storage.fromHash();
  if (fromLink) {
    App.loadScene(fromLink);
    history.replaceState(null, '', location.pathname);
    UI.toast('Конструкция загружена по ссылке', 'ok');
  } else {
    const auto = Storage.autoload();
    if (auto && auto.objects.length > 1) App.loadScene(auto);
    else App.loadExample('car');
  }
  requestAnimationFrame(frame);
})(window.Lab);
