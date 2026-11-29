/* Каталог деталей и создание физических тел Matter.js из описания объекта.
   Описание объекта (spec) — это простые данные, которые сохраняются в JSON:
   { id, type, x, y, angle, w, h, r, density, friction, restitution, isStatic, color, motor, ... }
   Тело Matter.js каждый раз строится заново из spec — так редактор и физика не расходятся. */
(function (Lab) {
  'use strict';
  const { Bodies, Body } = Matter;
  const U = Lab.U;

  const PARTS = {
    block: {
      name: 'Блок', icon: '▭', shape: 'rect',
      desc: 'Прямоугольник: падает, сталкивается, опирается.',
      defaults: { w: 80, h: 40, density: 0.002, friction: 0.5, restitution: 0.1, color: '#4f8cff' },
    },
    ball: {
      name: 'Шар', icon: '●', shape: 'circle',
      desc: 'Катится, отскакивает, сталкивается.',
      defaults: { r: 22, density: 0.002, friction: 0.05, restitution: 0.6, color: '#ff8a3d' },
    },
    platform: {
      name: 'Платформа', icon: '▬', shape: 'rect',
      desc: 'Неподвижная опора.',
      defaults: { w: 260, h: 20, density: 0.002, friction: 0.7, restitution: 0.05, isStatic: true, color: '#7d8aa6' },
    },
    weight: {
      name: 'Груз', icon: '⏹', shape: 'rect',
      desc: 'Тяжёлое тело для нагрузки и баланса.',
      defaults: { w: 50, h: 50, density: 0.012, friction: 0.6, restitution: 0.02, color: '#3b4254' },
    },
    wheel: {
      name: 'Колесо', icon: '◎', shape: 'circle',
      desc: 'Цепкое колесо. Крепи к корпусу осью (шарниром в центре).',
      defaults: { r: 28, density: 0.002, friction: 1.0, restitution: 0.15, color: '#2c3242',
        motor: { on: false, speed: 10, power: 60, keys: false } },
    },
    plank: {
      name: 'Балка', icon: '━', shape: 'rect',
      desc: 'Длинная тонкая балка для мостов и рычагов.',
      defaults: { w: 140, h: 14, density: 0.002, friction: 0.6, restitution: 0.05, color: '#c9a26b' },
    },
    wedge: {
      name: 'Клин', icon: '◢', shape: 'wedge',
      desc: 'Треугольная горка / пандус.',
      defaults: { w: 120, h: 60, density: 0.002, friction: 0.5, restitution: 0.05, isStatic: true, color: '#8b7fd6' },
    },
    goal: {
      name: 'Цель', icon: '⚑', shape: 'rect', hidden: true,
      desc: 'Зона цели испытания.',
      defaults: { w: 120, h: 90, isStatic: true, sensor: true, color: '#2bd47d' },
    },
  };

  const Parts = { PARTS };

  /** Новый объект указанного типа с параметрами по умолчанию. */
  Parts.make = (type, x, y, extra = {}) => {
    const def = PARTS[type];
    if (!def) throw new Error('Неизвестная деталь: ' + type);
    return Object.assign({ id: U.uid(type[0]), type, x, y, angle: 0, isStatic: false }, U.deepClone(def.defaults), extra);
  };

  Parts.isCircle = (obj) => PARTS[obj.type] && PARTS[obj.type].shape === 'circle';

  /** Площадь — чтобы показывать пользователю массу и пересчитывать её в плотность. */
  Parts.area = (obj) => {
    const shape = PARTS[obj.type].shape;
    if (shape === 'circle') return Math.PI * obj.r * obj.r;
    if (shape === 'wedge') return (obj.w * obj.h) / 2;
    return obj.w * obj.h;
  };
  Parts.mass = (obj) => Parts.area(obj) * (obj.density || 0.001);

  /** Вершины клина относительно его центра масс (Matter ставит позицию в центр масс). */
  Parts.wedgeVerts = (w, h, flip = false) => {
    // центроид прямоугольного треугольника смещён от центра рамки на (±w/6, h/6)
    const cx = flip ? -w / 6 : w / 6, cy = h / 6;
    const topX = flip ? -w / 2 : w / 2; // где находится вертикальная сторона
    return [
      { x: -w / 2 - cx, y: h / 2 - cy },
      { x: w / 2 - cx, y: h / 2 - cy },
      { x: topX - cx, y: -h / 2 - cy },
    ];
  };

  /** Габарит объекта в локальных координатах (для рамки выделения и ручек). */
  Parts.halfExtents = (obj) => (Parts.isCircle(obj) ? { x: obj.r, y: obj.r } : { x: obj.w / 2, y: obj.h / 2 });

  /** Создать тело Matter.js по описанию. */
  Parts.createBody = (obj, group = 0, airDefault = 0.004) => {
    const def = PARTS[obj.type];
    const opts = {
      angle: obj.angle || 0,
      friction: obj.friction ?? 0.5,
      frictionStatic: Math.max(0.5, (obj.friction ?? 0.5) * 1.2),
      restitution: obj.restitution ?? 0,
      frictionAir: obj.frictionAir ?? airDefault,
      density: obj.density || 0.001,
      isSensor: !!obj.sensor,
      collisionFilter: { group, category: 0x0001, mask: 0xFFFFFFFF },
      label: obj.type,
      slop: 0.03,
    };
    let body;
    if (def.shape === 'circle') {
      // много граней, иначе «шар» может улечься гранью на пологом склоне
      body = Bodies.circle(obj.x, obj.y, obj.r, opts, U.clamp(Math.round(obj.r * 1.2), 28, 56));
    } else if (def.shape === 'wedge') {
      const verts = Parts.wedgeVerts(obj.w, obj.h, obj.flip).map((v) => ({ x: v.x + obj.x, y: v.y + obj.y }));
      body = Bodies.fromVertices(obj.x, obj.y, [verts], opts);
      // fromVertices ставит тело в центр масс — подвинем обратно в точку объекта
      Body.setPosition(body, { x: obj.x, y: obj.y });
      Body.setAngle(body, obj.angle || 0);
    } else {
      body = Bodies.rectangle(obj.x, obj.y, obj.w, obj.h, opts);
    }
    // isStatic ставим после создания: иначе опция density вернёт телу массу
    if (obj.isStatic) Body.setStatic(body, true);
    body.plab = obj; // обратная ссылка: тело → описание
    return body;
  };

  Lab.Parts = Parts;
})(window.Lab);
