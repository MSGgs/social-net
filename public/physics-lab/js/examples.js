/* Галерея готовых механизмов. Каждый пример — обычная сцена из тех же деталей и
   соединений, что доступны пользователю, поэтому их можно открыть, изменить и сохранить.
   Заодно это набор тестов физического движка: машина, ДВС, маятники, мост и т.д. */
(function (Lab) {
  'use strict';
  const { Parts, Physics, U } = Lab;

  /** Небольшой конструктор сцен для читаемости примеров. */
  function builder(name, opts = {}) {
    const scene = Physics.emptyScene(name);
    if (opts.noGround) scene.objects = [];
    const b = {
      scene,
      add(type, x, y, extra = {}) {
        const o = Parts.make(type, x, y, extra);
        scene.objects.push(o);
        return o;
      },
      /** Клин по левому нижнему углу: удобно ставить на землю. */
      wedge(xLeft, yBottom, w, h, flip = false, extra = {}) {
        return b.add('wedge', flip ? xLeft + w / 3 : xLeft + (2 * w) / 3, yBottom - h / 3, Object.assign({ w, h, flip }, extra));
      },
      joint(type, A, pA, B, pB, extra) {
        const j = Physics.makeJoint(type, A, pA, B || null, pB || pA, extra);
        scene.joints.push(j);
        return j;
      },
      hinge(A, p, B, extra) { return b.joint('hinge', A, p, B, p, extra); },
      weld(A, p, B, extra) { return b.joint('weld', A, p, B, p, extra); },
    };
    return b;
  }

  const GROUND_TOP = 380;

  const EXAMPLES = [
    {
      id: 'car',
      name: 'Машина на колёсах',
      tag: 'колёса · оси · моторы',
      desc: 'Корпус из двух сваренных блоков и два колеса на осях с моторами. Управление: ← → (или кнопки на экране). Проверь, заедет ли машина на горку и переедет ли кочки.',
      build() {
        const s = builder('Машина на колёсах');
        s.scene.objects[0].w = 4200; s.scene.objects[0].x = 1300;
        // корпус
        const body = s.add('block', 0, 300, { w: 170, h: 30, color: '#e8553d', density: 0.0025 });
        const cab = s.add('block', -10, 270, { w: 80, h: 32, color: '#f0805f', density: 0.001 });
        s.weld(body, { x: -10, y: 286 }, cab);
        // колёса на осях
        const motor = { on: true, speed: 16, power: 70, keys: true };
        const w1 = s.add('wheel', -58, 322, { r: 27, motor: U.deepClone(motor) });
        const w2 = s.add('wheel', 58, 322, { r: 27, motor: U.deepClone(motor) });
        s.hinge(body, { x: -58, y: 322 }, w1);
        s.hinge(body, { x: 58, y: 322 }, w2);
        // трасса: горка, плато, спуск, кочки, ещё горка
        s.wedge(350, GROUND_TOP, 220, 60);
        s.add('platform', 680, GROUND_TOP - 50, { w: 220, h: 100 });
        s.wedge(790, GROUND_TOP, 220, 60, true);
        for (const x of [1150, 1260, 1370]) s.add('ball', x, GROUND_TOP + 6, { r: 22, isStatic: true, color: '#7d8aa6' });
        s.wedge(1600, GROUND_TOP, 320, 110);
        s.add('platform', 2040, GROUND_TOP - 55, { w: 240, h: 110 });
        // ящики, которые можно растолкать
        s.add('block', 2010, GROUND_TOP - 130, { w: 40, h: 40, color: '#c9a26b', density: 0.0008 });
        s.add('block', 2010, GROUND_TOP - 170, { w: 40, h: 40, color: '#c9a26b', density: 0.0008 });
        s.add('goal', 2110, GROUND_TOP - 160, { w: 90, h: 90, label: 'ФИНИШ' });
        s.add('platform', 2900, GROUND_TOP - 100, { w: 30, h: 200 });
        s.scene.focus = body.id;
        s.scene.follow = body.id;
        s.scene.viewBox = { x1: -260, y1: 120, x2: 760, y2: 420 };
        return s.scene;
      },
    },
    {
      id: 'engine',
      name: 'Поршень ДВС',
      tag: 'кривошипно-шатунный механизм',
      desc: 'Цилиндр, поршень, шатун и коленвал с маховиком. В верхней мёртвой точке «вспыхивает» топливо и толкает поршень вниз — шатун превращает поступательное движение во вращение. Выбери поршень, чтобы увидеть график его скорости.',
      build() {
        const s = builder('Поршень ДВС', { noGround: true });
        const C = { x: 0, y: 200 }; // ось коленвала
        const R = 50; // радиус кривошипа
        const L = 160; // длина шатуна
        const pinCrank = { x: 0, y: C.y - R };
        const pinPiston = { x: 0, y: C.y - R - L };
        // станина и цилиндр
        s.add('platform', 0, 330, { w: 360, h: 24, color: '#5b6680' });
        s.add('platform', -41, -45, { w: 12, h: 250, color: '#8a96ad' });
        s.add('platform', 41, -45, { w: 12, h: 250, color: '#8a96ad' });
        s.add('platform', 0, -180, { w: 100, h: 20, color: '#8a96ad' });
        // маховик на коленвале — крепится к миру шарниром
        const fly = s.add('wheel', C.x, C.y, { r: 74, color: '#454e63', density: 0.0012, friction: 0.3, spin: 10, frictionAir: 0.005,
          motor: { on: false, speed: 12, power: 40, keys: false } });
        s.hinge(fly, C, null);
        // шатун
        const rod = s.add('plank', 0, (pinCrank.y + pinPiston.y) / 2, { w: L, h: 14, angle: Math.PI / 2, color: '#b8c2d6', density: 0.0015 });
        s.hinge(fly, pinCrank, rod);
        // поршень со «сгоранием»
        const piston = s.add('block', 0, pinPiston.y, { w: 66, h: 40, color: '#d9dee8', friction: 0, density: 0.002, combustion: 22 });
        s.hinge(rod, pinPiston, piston);
        s.scene.focus = piston.id;
        return s.scene;
      },
    },
    {
      id: 'cradle',
      name: 'Колыбель Ньютона',
      tag: 'верёвки · упругие удары',
      desc: 'Пять шаров на верёвках. Импульс крайнего шара передаётся через цепочку — отлетает противоположный. Отклони другой шар инструментом «Тянуть» прямо во время симуляции.',
      build() {
        const s = builder('Колыбель Ньютона');
        s.add('platform', 0, 80, { w: 600, h: 16 });
        s.add('platform', -292, 230, { w: 16, h: 300 });
        s.add('platform', 292, 230, { w: 16, h: 300 });
        const L = 200, r = 20, gap = 40.4;
        for (let i = 0; i < 5; i++) {
          const ax = (i - 2) * gap;
          const anchor = { x: ax, y: 90 };
          let pos = { x: ax, y: 90 + L };
          if (i === 0) pos = { x: ax - L * Math.sin(U.rad(55)), y: 90 + L * Math.cos(U.rad(55)) };
          const ball = s.add('ball', pos.x, pos.y, { r, restitution: 1, friction: 0, frictionAir: 0, density: 0.004, color: '#c7cfdc' });
          s.joint('rope', ball, pos, null, anchor);
        }
        return s.scene;
      },
    },
    {
      id: 'double',
      name: 'Двойной маятник',
      tag: 'шарниры · хаос',
      desc: 'Два звена на шарнирах. Движение хаотично: крошечное изменение начального положения даёт совсем другую траекторию. Жёлтый след показывает путь конца маятника.',
      build() {
        const s = builder('Двойной маятник');
        const O = { x: 0, y: 40 };
        const r1 = s.add('plank', 70, O.y, { w: 150, h: 12, color: '#4f8cff', frictionAir: 0 });
        const r2 = s.add('plank', 140 + 60, O.y, { w: 130, h: 12, color: '#ff8a3d', frictionAir: 0 });
        const bob = s.add('ball', 270, O.y, { r: 14, color: '#ffd166', frictionAir: 0 });
        s.hinge(r1, { x: 0, y: O.y }, null);
        s.hinge(r1, { x: 140, y: O.y }, r2);
        s.weld(r2, { x: 262, y: O.y }, bob);
        s.add('platform', 0, 30, { w: 40, h: 8 });
        s.scene.focus = bob.id;
        return s.scene;
      },
    },
    {
      id: 'catapult',
      name: 'Катапульта',
      tag: 'рычаг · противовес',
      desc: 'Тяжёлый груз падает на короткое плечо рычага, длинное плечо описывает дугу и забрасывает шар в башню из ящиков. Попробуй поменять массу груза или точку опоры.',
      build() {
        const s = builder('Катапульта');
        s.scene.objects[0].w = 3000; s.scene.objects[0].x = -300;
        const P = { x: 0, y: 300 };
        const ang = -Math.asin(72 / 230); // длинное плечо опущено к земле
        // точка на рычаге: d — вдоль балки от опоры, n — поперёк (минус — вверх)
        const at = (d, n = 0) => U.add(P, U.rot({ x: d, y: n }, -ang));
        const lever = s.add('plank', at(80).x, at(80).y, { w: 300, h: 14, angle: -ang, color: '#c9a26b', density: 0.002 });
        s.hinge(lever, P, null);
        s.add('block', 0, 348, { w: 26, h: 64, isStatic: true, color: '#7d8aa6' });
        const stopper = s.add('block', at(222, -16).x, at(222, -16).y, { w: 8, h: 26, angle: -ang, color: '#a8865a' });
        s.weld(lever, at(222, -10), stopper);
        s.add('ball', at(196, -26).x, at(196, -26).y, { r: 18, color: '#ff8a3d', restitution: 0.3, density: 0.003 });
        s.add('weight', at(-62, -40).x, -120, { w: 60, h: 60, density: 0.02 });
        // мишень — башня из ящиков. Длинное плечо описывает дугу через верх,
        // поэтому шар летит в сторону короткого плеча (влево).
        for (let i = 0; i < 5; i++) s.add('block', -515, GROUND_TOP - 32 - i * 64, { w: 28, h: 64, color: i % 2 ? '#3f73d6' : '#4f8cff', density: 0.0004 });
        for (let i = 0; i < 3; i++) s.add('block', -560, GROUND_TOP - 32 - i * 64, { w: 28, h: 64, color: i % 2 ? '#4f8cff' : '#3f73d6', density: 0.0004 });
        return s.scene;
      },
    },
    {
      id: 'bridge',
      name: 'Подвесной мост',
      tag: 'шарниры · верёвки · нагрузка',
      desc: 'Настил из балок на шарнирах держат верёвки от пилонов. Сверху падает груз 54 кг — соединения окрашиваются от нагрузки. Поставь в настройках сцены «Хрупкое» и посмотри, где мост порвётся.',
      build() {
        const s = builder('Подвесной мост');
        s.scene.settings.jointStrength = 1;
        const deckY = 250, span = 400, n = 8, seg = span / n;
        const left = s.add('platform', -350, deckY + 70, { w: 300, h: 140 });
        const right = s.add('platform', 350, deckY + 70, { w: 300, h: 140 });
        const towerL = s.add('platform', -210, deckY - 90, { w: 20, h: 180, color: '#8a96ad' });
        const towerR = s.add('platform', 210, deckY - 90, { w: 20, h: 180, color: '#8a96ad' });
        const planks = [];
        for (let i = 0; i < n; i++) {
          planks.push(s.add('plank', -span / 2 + seg * (i + 0.5), deckY + 8, { w: seg, h: 16, density: 0.006, color: '#c9a26b' }));
        }
        s.hinge(left, { x: -span / 2, y: deckY + 8 }, planks[0]);
        s.hinge(planks[n - 1], { x: span / 2, y: deckY + 8 }, right);
        for (let i = 1; i < n; i++) s.hinge(planks[i - 1], { x: -span / 2 + seg * i, y: deckY + 8 }, planks[i]);
        for (let i = 1; i < n; i++) {
          const p = { x: -span / 2 + seg * i, y: deckY + 8 };
          const tower = p.x < 0 ? towerL : towerR;
          const top = { x: tower.x, y: deckY - 176 };
          s.joint('rope', planks[p.x < 0 ? i - 1 : i], p, tower, top);
        }
        s.add('weight', 60, -60, { w: 48, h: 48, density: 0.0235 });
        return s.scene;
      },
    },
    {
      id: 'domino',
      name: 'Цепная реакция',
      tag: 'домино · передача импульса',
      desc: 'Шар скатывается с горки, роняет ряд костяшек, последняя толкает шар в корзину. Классическая машина Голдберга из простых деталей.',
      build() {
        const s = builder('Цепная реакция');
        // горка и полка, с которой стартует шар
        s.add('platform', -470, 270, { w: 140, h: 220 });
        s.wedge(-400, 300, 150, 140, true);
        s.add('ball', -366.4, 164.1, { r: 20, color: '#ff8a3d', density: 0.004, friction: 0.3 });
        // приподнятая дорожка с костяшками домино
        s.add('platform', 25, 340, { w: 550, h: 80 });
        for (let i = 0; i < 10; i++) {
          s.add('block', -78 + i * 36, 260, { w: 12, h: 80, color: i % 2 ? '#4f8cff' : '#6fa0ff', density: 0.002, friction: 0.4 });
        }
        // последняя костяшка сталкивает жёлтый шар с края — он скатывается в корзину
        s.add('ball', 296, 284, { r: 16, color: '#ffd166', friction: 0.05 });
        s.wedge(300, GROUND_TOP, 200, 80, true);
        s.add('platform', 696, GROUND_TOP - 45, { w: 12, h: 90 });
        s.add('goal', 620, GROUND_TOP - 30, { w: 120, h: 60, label: 'ФИНИШ' });
        return s.scene;
      },
    },
    {
      id: 'springs',
      name: 'Пружины и батут',
      tag: 'упругость · колебания',
      desc: 'Слева — три груза разной массы на одинаковых пружинах (тяжёлый растягивает сильнее и колеблется медленнее). Справа — батут на пружинах, на который падают шары.',
      build() {
        const s = builder('Пружины и батут');
        s.add('platform', -250, 20, { w: 300, h: 16 });
        [10, 20, 40].forEach((m, i) => {
          const x = -340 + i * 90;
          const wt = s.add('weight', x, 170, { w: 44, h: 44, density: m / (44 * 44) });
          s.joint('spring', wt, { x, y: 148 }, null, { x, y: 30 }, { length: 100, stiffness: 0.03, damping: 0.01 });
        });
        // батут
        const tramp = s.add('plank', 250, 300, { w: 260, h: 12, color: '#62d6ff' });
        for (const dx of [-110, 0, 110]) {
          s.joint('spring', tramp, { x: 250 + dx, y: 306 }, null, { x: 250 + dx, y: GROUND_TOP }, { length: 74, stiffness: 0.08, damping: 0.004 });
        }
        s.add('platform', 105, 330, { w: 14, h: 100 });
        s.add('platform', 395, 330, { w: 14, h: 100 });
        s.add('ball', 220, 60, { r: 18, restitution: 0.4, color: '#ff8a3d' });
        s.add('ball', 290, -40, { r: 14, restitution: 0.4, color: '#ffd166' });
        s.add('block', 250, -150, { w: 40, h: 40, color: '#e8553d' });
        return s.scene;
      },
    },
    {
      id: 'mill',
      name: 'Водяная мельница',
      tag: 'сварка · вращение · поток',
      desc: 'Колесо с лопастями (лопасти приварены к ступице) вращается на оси под потоком шариков из воронки. Выбери колесо, чтобы увидеть его обороты в минуту.',
      build() {
        const s = builder('Водяная мельница');
        const C = { x: 60, y: 210 };
        const hub = s.add('wheel', C.x, C.y, { r: 26, color: '#5d6880', density: 0.002, friction: 0.5 });
        s.hinge(hub, C, null);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const p = U.add(C, U.rot({ x: 70, y: 0 }, a));
          const paddle = s.add('plank', p.x, p.y, { w: 96, h: 10, angle: a, color: '#c9a26b', density: 0.001 });
          s.weld(hub, U.add(C, U.rot({ x: 30, y: 0 }, a)), paddle);
        }
        // воронка
        s.add('plank', -105, -120, { w: 170, h: 12, angle: U.rad(35), isStatic: true, color: '#7d8aa6' });
        s.add('plank', 85, -120, { w: 170, h: 12, angle: U.rad(-35), isStatic: true, color: '#7d8aa6' });
        for (let row = 0; row < 7; row++) {
          for (let col = 0; col < 6; col++) {
            s.add('ball', -70 + col * 26 + (row % 2) * 13, -230 - row * 26, { r: 10, color: row % 2 ? '#62d6ff' : '#4f8cff', restitution: 0.2, friction: 0.02 });
          }
        }
        s.add('platform', 60, 360, { w: 20, h: 40 });
        s.scene.focus = hub.id;
        return s.scene;
      },
    },
  ];

  Lab.Examples = {
    list: EXAMPLES,
    get: (id) => EXAMPLES.find((e) => e.id === id),
    builder,
    GROUND_TOP,
  };
})(window.Lab);
