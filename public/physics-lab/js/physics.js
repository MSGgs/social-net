/* Физический мир: строится из описания сцены, шагает с постоянным шагом времени.
   Здесь же — «живые» механики поверх Matter.js: моторы, односторонние верёвки,
   сгорание в цилиндре, начальное вращение и разрушение перегруженных соединений. */
(function (Lab) {
  'use strict';
  const { Engine, Composite, Constraint, Body, Vector } = Matter;
  const U = Lab.U, Parts = Lab.Parts;

  /** Пороги разрыва по уровню прочности (оценка силы в соединении, ≈ кг·g). */
  const BREAK_LOAD = { 0: Infinity, 1: 200, 2: 70, 3: 30 };
  const STRENGTH_NAMES = ['Неразрушимое', 'Прочное', 'Среднее', 'Хрупкое'];

  const JOINT_TYPES = {
    hinge: { name: 'Шарнир', icon: '◉' },
    spring: { name: 'Пружина', icon: '〰' },
    rope: { name: 'Верёвка', icon: '⌇' },
    weld: { name: 'Сварка', icon: '✚' },
  };

  const Physics = { BREAK_LOAD, STRENGTH_NAMES, JOINT_TYPES };

  Physics.defaultSettings = () => ({ gravity: 1, jointStrength: 0, airFriction: 0.004 });

  Physics.emptyScene = (name = 'Новая конструкция') => ({
    version: 1,
    name,
    objects: [Parts.make('platform', 0, 400, { id: 'ground', w: 2400, h: 40, color: '#5b6680' })],
    joints: [],
    settings: Physics.defaultSettings(),
  });

  /** Создание описания соединения. Точки задаются в мировых координатах и
      переводятся в локальные координаты тел (чтобы соединение «ехало» вместе с телом). */
  Physics.makeJoint = (type, objA, pA, objB, pB, extra = {}) => {
    const j = {
      id: U.uid('j'), type,
      a: objA.id, ax: 0, ay: 0,
      b: objB ? objB.id : null, bx: 0, by: 0,
      collide: false,
      strength: null, // null = как в настройках сцены
    };
    const la = U.toLocal(objA, pA);
    j.ax = U.round(la.x, 2); j.ay = U.round(la.y, 2);
    if (objB) {
      const lb = U.toLocal(objB, pB);
      j.bx = U.round(lb.x, 2); j.by = U.round(lb.y, 2);
    } else {
      j.bx = U.round(pB.x, 2); j.by = U.round(pB.y, 2);
    }
    if (type === 'spring') Object.assign(j, { length: U.round(U.dist(pA, pB), 1), stiffness: 0.04, damping: 0.02 });
    if (type === 'rope') Object.assign(j, { length: U.round(Math.max(10, U.dist(pA, pB)), 1) });
    return Object.assign(j, extra);
  };

  /** Мировые координаты концов соединения по описанию сцены (для редактора). */
  Physics.jointEndsFromSpec = (scene, j) => {
    const A = scene.objects.find((o) => o.id === j.a);
    const B = j.b ? scene.objects.find((o) => o.id === j.b) : null;
    if (!A) return null;
    const pa = U.toWorld(A, { x: j.ax, y: j.ay });
    const pb = B ? U.toWorld(B, { x: j.bx, y: j.by }) : { x: j.bx, y: j.by };
    return { pa, pb, A, B };
  };

  /** Группы столкновений: тела, связанные соединениями с collide=false, не сталкиваются
      друг с другом (иначе колесо «врезается» в корпус, на котором висит). */
  function collisionGroups(scene) {
    const parent = {};
    const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
    scene.objects.forEach((o) => (parent[o.id] = o.id));
    scene.joints.forEach((j) => {
      if (j.collide || !j.b || !(j.a in parent) || !(j.b in parent)) return;
      parent[find(j.a)] = find(j.b);
    });
    const sizes = {};
    scene.objects.forEach((o) => (sizes[find(o.id)] = (sizes[find(o.id)] || 0) + 1));
    const groupIds = {};
    let next = 1;
    const result = {};
    scene.objects.forEach((o) => {
      const root = find(o.id);
      if (sizes[root] < 2) result[o.id] = 0;
      else result[o.id] = -(groupIds[root] || (groupIds[root] = next++));
    });
    return result;
  }

  function buildConstraints(world, j) {
    const A = world.bodies.get(j.a);
    const B = j.b ? world.bodies.get(j.b) : null;
    if (!A || (j.b && !B)) return [];
    const objA = A.plab;
    const pA = U.rot({ x: j.ax, y: j.ay }, objA.angle || 0);
    const pB = B ? U.rot({ x: j.bx, y: j.by }, B.plab.angle || 0) : { x: j.bx, y: j.by };
    const base = { bodyA: A, pointA: pA, bodyB: B || undefined, pointB: pB };
    const list = [];
    if (j.type === 'hinge') {
      list.push(Constraint.create(Object.assign({}, base, { length: 0, stiffness: 1, damping: 0 })));
    } else if (j.type === 'weld') {
      // Две точки крепления на расстоянии друг от друга запрещают взаимный поворот.
      const off = U.rot({ x: 14, y: 0 }, objA.angle || 0);
      for (const s of [-1, 1]) {
        const d = { x: off.x * s, y: off.y * s };
        list.push(
          Constraint.create({
            bodyA: A, pointA: U.add(pA, d),
            bodyB: B || undefined, pointB: B ? U.add(pB, d) : U.add(pB, d),
            length: 0, stiffness: 1, damping: 0,
          })
        );
      }
    } else if (j.type === 'spring') {
      list.push(Constraint.create(Object.assign({}, base, {
        length: Math.max(1, j.length), stiffness: U.clamp(j.stiffness ?? 0.04, 0.001, 0.9), damping: j.damping ?? 0.02,
      })));
    } else if (j.type === 'rope') {
      const c = Constraint.create(Object.assign({}, base, { length: Math.max(1, j.length), stiffness: 0.9, damping: 0.01 }));
      c.isRope = true;
      list.push(c);
    }
    list.forEach((c) => (c.plab = j));
    return list;
  }

  /** Построить мир Matter.js из сцены. mode: 'edit' (статичная картинка) или 'sim'. */
  Physics.build = (scene, mode = 'edit') => {
    const engine = Engine.create({
      positionIterations: 10,
      velocityIterations: 8,
      constraintIterations: 6,
      enableSleeping: false,
    });
    engine.gravity.y = scene.settings?.gravity ?? 1;
    engine.gravity.x = 0;

    const world = {
      engine, scene, mode,
      bodies: new Map(), // id объекта → тело
      constraints: new Map(), // id соединения → [Constraint]
      broken: new Set(),
      stress: new Map(), // id соединения → 0..1+ (доля от предела прочности)
      load: new Map(), // id соединения → оценка силы
      runtime: new Map(), // id тела → служебные данные (сгорание и т.п.)
      temp: [], // тела, брошенные во время симуляции
      time: 0,
      events: [],
      grab: null,
      drive: 0,
    };

    const groups = collisionGroups(scene);
    const air = scene.settings?.airFriction ?? 0.004;
    for (const obj of scene.objects) {
      const body = Parts.createBody(obj, groups[obj.id] || 0, air);
      world.bodies.set(obj.id, body);
      Composite.add(engine.world, body);
      if (mode === 'sim' && obj.spin && !obj.isStatic) Body.setAngularVelocity(body, obj.spin / 60);
    }
    // Нагрузку меряем ПОСЛЕ интегрирования и ДО решения связей: насколько тела «хотят»
    // разойтись за шаг, умноженное на приведённую массу, — это оценка силы в соединении.
    Matter.Events.on(engine, 'beforeSolve', () => measureLoad(world));
    for (const j of scene.joints) {
      const list = buildConstraints(world, j);
      if (list.length) {
        world.constraints.set(j.id, list);
        Composite.add(engine.world, list);
      }
    }
    return world;
  };

  /** Добавить тело во время симуляции (инструмент «Бросить»). */
  Physics.addTemp = (world, obj) => {
    const body = Parts.createBody(obj, 0);
    obj.temp = true;
    world.temp.push(body);
    world.bodies.set(obj.id, body);
    Composite.add(world.engine.world, body);
    return body;
  };

  Physics.allBodies = (world) => Composite.allBodies(world.engine.world);

  Physics.removeJoint = (world, jointId, reason = 'cut') => {
    const list = world.constraints.get(jointId);
    if (!list || world.broken.has(jointId)) return false;
    Composite.remove(world.engine.world, list);
    world.broken.add(jointId);
    const at = Constraint.pointAWorld(list[0]);
    world.events.push({ type: reason, jointId, at });
    return true;
  };

  function jointStrength(world, j) {
    const lvl = j.strength == null ? world.scene.settings?.jointStrength ?? 0 : j.strength;
    return BREAK_LOAD[lvl] ?? Infinity;
  }

  /** Механики, которых нет в Matter.js «из коробки». Вызывается перед каждым шагом. */
  function preStep(world, dtSec) {
    for (const body of world.bodies.values()) {
      const obj = body.plab;
      if (!obj || body.isStatic) continue;

      // Мотор: стремится разогнать тело до заданной угловой скорости с ограниченным ускорением.
      const m = obj.motor;
      if (m && m.on) {
        let target = m.speed;
        let active = true;
        if (m.keys) {
          target = Math.abs(m.speed) * world.drive * Math.sign(m.speed || 1);
          active = world.drive !== 0;
        }
        if (active) {
          const now = Body.getAngularVelocity(body) * 60; // рад/с
          const maxDv = (m.power ?? 50) * 1.5 * dtSec;
          const next = now + U.clamp(target - now, -maxDv, maxDv);
          Body.setAngularVelocity(body, next / 60);
        }
      }

      // Сгорание (модель ДВС): толкает тело вдоль его локальной оси «вниз»,
      // пока оно движется от верхней мёртвой точки в первой половине хода.
      if (obj.combustion > 0) {
        let rt = world.runtime.get(obj.id);
        if (!rt) world.runtime.set(obj.id, (rt = { min: Infinity, max: -Infinity, firing: false, fires: 0 }));
        const dir = U.rot({ x: 0, y: 1 }, body.angle);
        const proj = body.position.x * dir.x + body.position.y * dir.y;
        rt.min = Math.min(rt.min, proj);
        rt.max = Math.max(rt.max, proj);
        const range = rt.max - rt.min;
        const vel = body.velocity.x * dir.x + body.velocity.y * dir.y;
        const wasFiring = rt.firing;
        rt.firing = range > 8 && vel > 0.02 && proj < rt.min + range * 0.5;
        if (rt.firing && !wasFiring) rt.fires++;
        if (rt.firing) {
          const f = body.mass * obj.combustion * 0.001;
          Body.applyForce(body, body.position, { x: dir.x * f, y: dir.y * f });
        }
      }
    }

    // Верёвка работает только на растяжение: пока она провисает — сила равна нулю.
    for (const list of world.constraints.values()) {
      const c = list[0];
      if (!c.isRope) continue;
      const d = Vector.magnitude(Vector.sub(Constraint.pointAWorld(c), Constraint.pointBWorld(c)));
      c.stiffness = d >= c.length ? 0.9 : 0;
      c.damping = d >= c.length ? 0.02 : 0;
    }
  }

  function effMass(c) {
    const ma = c.bodyA && !c.bodyA.isStatic ? c.bodyA.mass : Infinity;
    const mb = c.bodyB && !c.bodyB.isStatic ? c.bodyB.mass : Infinity;
    if (!isFinite(ma) && !isFinite(mb)) return 0;
    if (!isFinite(ma)) return mb;
    if (!isFinite(mb)) return ma;
    return (ma * mb) / (ma + mb);
  }

  /** Оценка силы в каждом соединении (условные единицы ≈ «кг·g»). */
  function measureLoad(world) {
    const g = 0.001 * U.BASE_DT * U.BASE_DT * world.engine.timing.timeScale * world.engine.timing.timeScale; // смещение за шаг от g
    for (const [id, list] of world.constraints) {
      if (world.broken.has(id)) continue;
      const j = list[0].plab;
      let f = 0;
      for (const c of list) {
        const d = Vector.magnitude(Vector.sub(Constraint.pointAWorld(c), Constraint.pointBWorld(c)));
        let stretch = 0;
        if (j.type === 'hinge' || j.type === 'weld') stretch = d;
        else if (j.type === 'rope') stretch = Math.max(0, d - c.length);
        else continue;
        f = Math.max(f, (stretch * effMass(c)) / g / (j.type === 'weld' ? 2 : 1));
      }
      const prev = world.load.get(id) || 0;
      world.load.set(id, prev * 0.6 + f * 0.4); // сглаживание, чтобы не рвать на единичном всплеске
    }
  }

  /** После шага: разрушение перегруженных соединений и цвет нагрузки. */
  function postStep(world) {
    for (const [id, list] of world.constraints) {
      if (world.broken.has(id)) continue;
      const j = list[0].plab;
      if (j.type === 'spring') {
        const c = list[0];
        const d = Vector.magnitude(Vector.sub(Constraint.pointAWorld(c), Constraint.pointBWorld(c)));
        world.stress.set(id, Math.abs(d - c.length) / Math.max(30, c.length));
        continue;
      }
      const f = world.load.get(id) || 0;
      const limit = jointStrength(world, j);
      world.stress.set(id, isFinite(limit) ? f / limit : f / 150);
      if (f > limit) Physics.removeJoint(world, id, 'break');
    }
  }

  /** Один кадр симуляции. speed: 0.25 / 0.5 / 1 / 2. */
  Physics.step = (world, speed = 1) => {
    const steps = speed > 1 ? Math.round(speed) : 1;
    const timeScale = speed > 1 ? 1 : speed;
    world.engine.timing.timeScale = timeScale;
    const dtSec = (U.BASE_DT * timeScale) / 1000;
    for (let i = 0; i < steps; i++) {
      preStep(world, dtSec);
      Engine.update(world.engine, U.BASE_DT);
      postStep(world);
      world.time += dtSec;
      // убираем улетевшие в бездну временные тела
      for (let k = world.temp.length - 1; k >= 0; k--) {
        const b = world.temp[k];
        if (b.position.y > 6000) {
          Composite.remove(world.engine.world, b);
          world.bodies.delete(b.plab.id);
          world.temp.splice(k, 1);
        }
      }
    }
  };

  /** Скорость тела в м/с и угловая в рад/с. */
  Physics.telemetry = (body) => {
    const v = Body.getVelocity(body); // px за базовый шаг
    const vx = (v.x * 60) / U.PX_PER_M, vy = (-v.y * 60) / U.PX_PER_M;
    const speed = Math.hypot(vx, vy);
    const omega = Body.getAngularVelocity(body) * 60;
    const massKg = body.mass;
    return {
      vx, vy, speed, omega,
      rpm: (omega * 60) / (2 * Math.PI),
      x: body.position.x / U.PX_PER_M, y: -body.position.y / U.PX_PER_M,
      mass: massKg,
      ke: 0.5 * massKg * speed * speed + 0.5 * body.inertia / (U.PX_PER_M * U.PX_PER_M) * omega * omega,
    };
  };

  Lab.Physics = Physics;
})(window.Lab);
