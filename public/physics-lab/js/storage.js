/* Сохранение и загрузка конструкций: localStorage, файл .json и ссылка для обмена.
   Сохраняются и объекты, и соединения (с локальными точками крепления). */
(function (Lab) {
  'use strict';
  const U = Lab.U;
  const KEY_SAVES = 'physlab.saves.v1';
  const KEY_AUTO = 'physlab.autosave.v1';

  const Storage = {};

  /** Проверка и «починка» загруженной сцены, чтобы битый файл не уронил приложение. */
  Storage.validate = (data) => {
    if (!data || typeof data !== 'object' || !Array.isArray(data.objects)) throw new Error('Это не файл конструкции');
    const scene = {
      version: 1,
      name: String(data.name || 'Конструкция').slice(0, 80),
      objects: [],
      joints: [],
      settings: Object.assign(Lab.Physics.defaultSettings(), data.settings || {}),
      focus: typeof data.focus === 'string' ? data.focus : undefined,
      follow: typeof data.follow === 'string' ? data.follow : undefined,
      viewBox: data.viewBox && ['x1', 'y1', 'x2', 'y2'].every((k) => isFinite(data.viewBox[k])) ? data.viewBox : undefined,
    };
    const ids = new Set();
    for (const o of data.objects) {
      if (!o || !Lab.Parts.PARTS[o.type]) continue;
      const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
      const def = Lab.Parts.PARTS[o.type].defaults;
      const obj = Object.assign({}, U.deepClone(def), o);
      obj.id = String(o.id || U.uid());
      if (ids.has(obj.id)) obj.id = U.uid();
      obj.x = num(o.x, 0); obj.y = num(o.y, 0); obj.angle = num(o.angle, 0);
      if (obj.w != null) obj.w = U.clamp(num(obj.w, 40), 2, 5000);
      if (obj.h != null) obj.h = U.clamp(num(obj.h, 40), 2, 5000);
      if (obj.r != null) obj.r = U.clamp(num(obj.r, 20), 2, 1000);
      ids.add(obj.id);
      scene.objects.push(obj);
    }
    for (const j of data.joints || []) {
      if (!j || !Lab.Physics.JOINT_TYPES[j.type] || !ids.has(j.a) || (j.b && !ids.has(j.b))) continue;
      scene.joints.push(Object.assign({ collide: false, strength: null }, j, { id: String(j.id || U.uid('j')) }));
    }
    return scene;
  };

  Storage.listSaves = () => U.store.get(KEY_SAVES, {});

  Storage.save = (name, scene) => {
    const saves = Storage.listSaves();
    saves[name] = { date: Date.now(), scene: Object.assign(U.deepClone(scene), { name }) };
    return U.store.set(KEY_SAVES, saves);
  };

  Storage.load = (name) => {
    const s = Storage.listSaves()[name];
    return s ? Storage.validate(s.scene) : null;
  };

  Storage.remove = (name) => {
    const saves = Storage.listSaves();
    delete saves[name];
    U.store.set(KEY_SAVES, saves);
  };

  Storage.autosave = (scene) => U.store.set(KEY_AUTO, scene);
  Storage.autoload = () => {
    const s = U.store.get(KEY_AUTO);
    try { return s ? Storage.validate(s) : null; } catch (e) { return null; }
  };

  Storage.exportFile = (scene) => {
    const blob = new Blob([JSON.stringify(scene, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (scene.name || 'mechanism').replace(/[^\wа-яё\- ]+/gi, '_') + '.physlab.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };

  Storage.importFile = (file) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => {
        try { resolve(Storage.validate(JSON.parse(r.result))); } catch (e) { reject(e); }
      };
      r.onerror = () => reject(new Error('Не удалось прочитать файл'));
      r.readAsText(file);
    });

  /** Ссылка для обмена: сцена целиком кодируется в адресе после #scene= */
  Storage.shareLink = (scene) => {
    const compact = JSON.stringify(scene, (k, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v));
    return location.origin + location.pathname + '#scene=' + U.toBase64(compact);
  };
  Storage.fromHash = () => {
    const m = location.hash.match(/scene=([\w-]+)/);
    if (!m) return null;
    try { return Storage.validate(JSON.parse(U.fromBase64(m[1]))); } catch (e) { return null; }
  };

  Storage.bestScores = () => U.store.get('physlab.best.v1', {});
  Storage.setBest = (id, score) => {
    const b = Storage.bestScores();
    if (!b[id] || score > b[id]) { b[id] = score; U.store.set('physlab.best.v1', b); return true; }
    return false;
  };

  Lab.Storage = Storage;
})(window.Lab);
