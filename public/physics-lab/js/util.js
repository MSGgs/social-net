/* Общие помощники: математика, идентификаторы, мелочи DOM.
   Все модули лаборатории живут в одном пространстве имён window.Lab. */
window.Lab = window.Lab || {};

(function (Lab) {
  'use strict';

  const U = {};

  /** Масштаб: 100 пикселей мира = 1 метр. Нужен для скорости в м/с. */
  U.PX_PER_M = 100;
  /** Шаг Matter.js по умолчанию (мс). Physics всегда шагает ровно им. */
  U.BASE_DT = 1000 / 60;

  let idCounter = 0;
  U.uid = (prefix = 'o') =>
    prefix + Date.now().toString(36).slice(-4) + (idCounter++).toString(36) + Math.random().toString(36).slice(2, 5);

  U.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  U.rot = (p, ang) => {
    const c = Math.cos(ang), s = Math.sin(ang);
    return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
  };
  U.add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
  U.sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
  U.snap = (v, step) => Math.round(v / step) * step;
  U.deg = (rad) => (rad * 180) / Math.PI;
  U.rad = (deg) => (deg * Math.PI) / 180;
  U.round = (v, n = 2) => {
    const k = Math.pow(10, n);
    return Math.round(v * k) / k;
  };

  /** Расстояние от точки p до отрезка a–b. */
  U.distToSegment = (p, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
    t = U.clamp(t, 0, 1);
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  };

  /** Перевод точки мира в локальные координаты объекта (без поворота) и обратно. */
  U.toLocal = (obj, p) => U.rot({ x: p.x - obj.x, y: p.y - obj.y }, -obj.angle);
  U.toWorld = (obj, p) => U.add({ x: obj.x, y: obj.y }, U.rot(p, obj.angle));

  U.deepClone = (o) => JSON.parse(JSON.stringify(o));

  /** UTF-8 строка ⇄ base64 (для ссылок обмена). */
  U.toBase64 = (str) => {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  U.fromBase64 = (b64) => {
    b64 = b64.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  };

  /** Безопасный доступ к localStorage (в приватном режиме может бросать). */
  U.store = {
    get(key, fallback = null) {
      try {
        const v = localStorage.getItem(key);
        return v == null ? fallback : JSON.parse(v);
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
      } catch (e) {
        return false;
      }
    },
  };

  U.el = (tag, attrs = {}, children = []) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of [].concat(children)) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
    return e;
  };

  U.escape = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  Lab.U = U;
})(window.Lab);
