/* Инженерные испытания: цель, ограничения и подсчёт очков.
   Объекты испытания помечены locked — их нельзя двигать и удалять, и они не
   учитываются в лимите деталей. Пользователь достраивает механизм своими деталями. */
(function (Lab) {
  'use strict';
  const { U } = Lab;
  const GT = 380; // верх земли

  function base(name) {
    const s = Lab.Examples.builder(name);
    s.scene.objects[0].locked = true;
    const lock = (o) => ((o.locked = true), o);
    return Object.assign(s, {
      L: (type, x, y, extra) => lock(s.add(type, x, y, extra)),
      LW: (xl, yb, w, h, flip, extra) => lock(s.wedge(xl, yb, w, h, flip, extra)),
    });
  }

  const LIST = [
    {
      id: 'deliver', icon: '🎯', name: 'Доставить шар',
      goalText: 'Доставь оранжевый шар в корзину справа.',
      limits: { parts: 5, joints: 4, maxSize: 220 },
      allowStatic: true, allowWorldAnchor: true, timeLimit: 25,
      build() {
        const s = base('Испытание: доставить шар');
        s.L('plank', -430, 110, { w: 180, h: 14, angle: U.rad(8), isStatic: true, color: '#7d8aa6' });
        const ball = s.L('ball', -480, 80, { r: 18, color: '#ff8a3d', friction: 0.05, restitution: 0.2 });
        s.L('platform', 400, 340, { w: 200, h: 80, color: '#5b6680' });
        s.L('platform', 305, 265, { w: 10, h: 70 });
        s.L('platform', 495, 265, { w: 10, h: 70 });
        const goal = s.L('goal', 400, 265, { w: 180, h: 70, label: 'КОРЗИНА' });
        s.scene.challengeGoal = { type: 'reach', target: ball.id, zone: goal.id, hold: 0.5 };
        s.scene.buildZone = { x1: -560, y1: -150, x2: 290, y2: GT };
        return s.scene;
      },
    },
    {
      id: 'bridge', icon: '🌉', name: 'Построить мост',
      goalText: 'Сверху упадёт груз 60 кг. Мост через пропасть должен удержать его выше красной линии 6 секунд.',
      limits: { parts: 10, joints: 4, maxSize: 140 },
      allowStatic: false, allowWorldAnchor: false, timeLimit: 12, jointStrength: 2,
      build() {
        const s = base('Испытание: мост');
        s.scene.settings.jointStrength = 2;
        s.L('platform', -390, 315, { w: 420, h: 130 });
        s.L('platform', 390, 315, { w: 420, h: 130 });
        const wt = s.L('weight', 0, -160, { w: 56, h: 56, density: 0.019 });
        s.scene.challengeGoal = { type: 'hold', target: wt.id, lineY: 290, duration: 6 };
        s.scene.buildZone = { x1: -330, y1: 120, x2: 330, y2: GT };
        return s.scene;
      },
    },
    {
      id: 'chain', icon: '⚙️', name: 'Цепная реакция',
      goalText: 'Оранжевый шар скатится сам. Собери цепочку, которая столкнёт жёлтый шар с полки в зону цели. Стенка мешает катиться по земле.',
      limits: { parts: 8, joints: 4, maxSize: 240, minParts: 2 },
      allowStatic: true, allowWorldAnchor: true, timeLimit: 30,
      build() {
        const s = base('Испытание: цепная реакция');
        s.L('plank', -520, 0, { w: 160, h: 14, angle: U.rad(10), isStatic: true, color: '#7d8aa6' });
        s.L('ball', -565, -30, { r: 20, color: '#ff8a3d', density: 0.006, friction: 0.05 });
        s.L('platform', 0, 320, { w: 20, h: 120 });
        s.L('platform', 260, 216, { w: 80, h: 12 });
        const yb = s.L('ball', 262, 194, { r: 16, color: '#ffd166', friction: 0.05 });
        s.L('platform', 545, GT - 50, { w: 14, h: 100 });
        const goal = s.L('goal', 460, GT - 45, { w: 150, h: 90, label: 'ЦЕЛЬ' });
        s.scene.challengeGoal = { type: 'reach', target: yb.id, zone: goal.id, hold: 0.3 };
        s.scene.buildZone = { x1: -460, y1: -60, x2: 215, y2: GT };
        return s.scene;
      },
    },
    {
      id: 'vehicle', icon: '🚗', name: 'Создать транспорт',
      goalText: 'Собери машину, которая сама доедет до флага через горку и кочки. Нужен мотор на колёсах.',
      limits: { parts: 8, joints: 6, wheels: 2, maxSize: 200 },
      allowStatic: false, allowWorldAnchor: false, timeLimit: 40,
      build() {
        const s = base('Испытание: транспорт');
        s.scene.objects[0].w = 3200; s.scene.objects[0].x = 900;
        s.LW(300, GT, 240, 70);
        s.L('platform', 640, GT - 35, { w: 200, h: 70 });
        s.LW(740, GT, 240, 70, true);
        for (const x of [1120, 1220, 1320]) s.L('ball', x, GT + 8, { r: 22, isStatic: true, color: '#7d8aa6' });
        const goal = s.L('goal', 1650, GT - 60, { w: 140, h: 120, label: 'ФЛАГ' });
        s.scene.challengeGoal = { type: 'reach', target: 'user', zone: goal.id, hold: 0.3 };
        s.scene.buildZone = { x1: -300, y1: -50, x2: 180, y2: GT };
        return s.scene;
      },
    },
    {
      id: 'tower', icon: '🧲', name: 'Проверить устойчивость',
      goalText: 'Груз 70 кг упадёт сверху. Построй опору, которая удержит его выше линии 5 секунд.',
      limits: { parts: 6, joints: 4, maxSize: 120 },
      allowStatic: false, allowWorldAnchor: false, timeLimit: 10,
      build() {
        const s = base('Испытание: устойчивость');
        const wt = s.L('weight', 0, -140, { w: 60, h: 60, density: 0.0195 });
        s.scene.challengeGoal = { type: 'hold', target: wt.id, lineY: 200, duration: 5 };
        s.scene.buildZone = { x1: -220, y1: 0, x2: 220, y2: GT };
        return s.scene;
      },
    },
  ];

  const Challenges = { list: LIST, get: (id) => LIST.find((c) => c.id === id) };

  /** Пользовательские (не заблокированные) детали и соединения. */
  Challenges.usage = (scene) => {
    const user = scene.objects.filter((o) => !o.locked);
    const lockedIds = new Set(scene.objects.filter((o) => o.locked).map((o) => o.id));
    const joints = scene.joints.filter((j) => !(lockedIds.has(j.a) && (j.b == null || lockedIds.has(j.b))));
    return {
      parts: user.length,
      joints: joints.length,
      wheels: user.filter((o) => o.type === 'wheel').length,
      user,
    };
  };

  /** Проверка ограничений перед запуском. Возвращает список нарушений. */
  Challenges.validate = (ch, scene) => {
    const u = Challenges.usage(scene);
    const L = ch.limits;
    const errs = [];
    if (u.parts > L.parts) errs.push(`деталей ${u.parts} из ${L.parts}`);
    if (L.joints != null && u.joints > L.joints) errs.push(`соединений ${u.joints} из ${L.joints}`);
    if (L.wheels != null && u.wheels > L.wheels) errs.push(`колёс ${u.wheels} из ${L.wheels}`);
    if (L.minParts && u.parts < L.minParts) errs.push(`нужно хотя бы ${L.minParts} детали`);
    const z = scene.buildZone;
    for (const o of u.user) {
      const e = Lab.Parts.halfExtents(o);
      if (Math.max(e.x, e.y) * 2 > L.maxSize + 0.5) { errs.push(`«${Lab.Parts.PARTS[o.type].name}» больше ${L.maxSize} px`); break; }
    }
    if (z && u.user.some((o) => o.x < z.x1 || o.x > z.x2 || o.y < z.y1 || o.y > z.y2)) errs.push('есть детали вне зоны строительства');
    if (!ch.allowStatic && u.user.some((o) => o.isStatic)) errs.push('неподвижные детали запрещены');
    if (!ch.allowWorldAnchor && scene.joints.some((j) => !j.b)) errs.push('крепления к миру запрещены');
    return errs;
  };

  /** Создаёт «судью» испытания для одного запуска. */
  Challenges.judge = (ch, scene) => {
    const goal = scene.challengeGoal;
    const st = { status: 'running', inside: 0, held: 0, message: '', progress: 0 };
    const zoneObj = goal.zone ? scene.objects.find((o) => o.id === goal.zone) : null;
    const inZone = (body) => {
      if (!zoneObj || !body) return false;
      const l = U.toLocal(zoneObj, body.position);
      return Math.abs(l.x) <= zoneObj.w / 2 && Math.abs(l.y) <= zoneObj.h / 2;
    };
    st.update = (world) => {
      if (st.status !== 'running') return st;
      const t = world.time;
      if (goal.type === 'reach') {
        let bodies;
        if (goal.target === 'any') bodies = Lab.Physics.allBodies(world).filter((b) => !b.isStatic);
        else if (goal.target === 'user') bodies = Lab.Physics.allBodies(world).filter((b) => !b.isStatic && b.plab && !b.plab.locked && !b.plab.temp);
        else bodies = [world.bodies.get(goal.target)];
        const hit = bodies.some(inZone);
        st.inside = hit ? st.inside + 1 / 60 : 0;
        st.progress = U.clamp(st.inside / (goal.hold || 0.3), 0, 1);
        if (st.inside >= (goal.hold || 0.3)) { st.status = 'won'; st.time = t; }
      } else if (goal.type === 'hold') {
        const b = world.bodies.get(goal.target);
        if (b && b.position.y > goal.lineY) {
          st.status = 'lost'; st.message = 'Груз упал ниже линии';
        } else {
          st.progress = U.clamp(t / goal.duration, 0, 1);
          if (t >= goal.duration) { st.status = 'won'; st.time = t; }
        }
      }
      if (st.status === 'running' && t > ch.timeLimit) { st.status = 'lost'; st.message = 'Время вышло'; }
      return st;
    };
    st.goalHit = () => (goal.zone && st.inside > 0 ? new Set([goal.zone]) : null);
    st.lines = () => (goal.type === 'hold' ? [{ y: goal.lineY, x1: -2000, x2: 2000, label: 'Линия опасности: груз должен быть выше' }] : []);
    return st;
  };

  /** Очки: меньше деталей, соединений и времени — больше очков (оптимизация решения). */
  Challenges.score = (ch, scene, time) => {
    const u = Challenges.usage(scene);
    const raw = 1000 - u.parts * 45 - u.joints * 25 - Math.round(time * 8);
    const score = U.clamp(raw, 50, 1000);
    const stars = score >= 780 ? 3 : score >= 560 ? 2 : 1;
    return { score, stars, parts: u.parts, joints: u.joints, time };
  };

  Lab.Challenges = Challenges;
})(window.Lab);
