/* Режим симуляции: взаимодействие с работающим миром.
   Инструменты: тянуть тело мышью, толкнуть импульсом, бросить новое тело,
   разрезать соединение, взрывная волна. Плюс телеметрия выбранного тела. */
(function (Lab) {
  'use strict';
  const { U, Parts, Physics, Render } = Lab;
  const { Constraint, Composite, Body, Query } = Matter;

  const Sim = {
    options: {
      impulse: 25, // множитель силы импульса
      spawnType: 'ball',
      spawnMass: 5,
      blast: 60,
    },
  };
  let gesture = null;
  let hover = null;

  const App = () => Lab.App;

  function bodyAt(world, p) {
    const hits = Query.point(Physics.allBodies(world), p).filter((b) => !b.isSensor);
    return hits.find((b) => !b.isStatic) || hits[0] || null;
  }

  function jointNear(world, p) {
    const tol = 10 / Render.camera.zoom;
    let best = null, bestD = tol;
    for (const [id, list] of world.constraints) {
      if (world.broken.has(id)) continue;
      for (const c of list) {
        const a = Constraint.pointAWorld(c), b = Constraint.pointBWorld(c);
        const d = U.distToSegment(p, a, b);
        if (d < bestD) { bestD = d; best = id; }
      }
    }
    return best;
  }

  Sim.pointerDown = (e, p) => {
    const app = App(), world = app.world, tool = app.simTool;
    if (tool === 'grab' || tool === 'impulse') {
      const b = bodyAt(world, p);
      if (b && b.plab) app.selectLive(b.plab.id);
      if (!b || b.isStatic) { if (!b) app.selectLive(null); return; }
      if (tool === 'grab') {
        const local = U.sub(p, b.position);
        const c = Constraint.create({ pointA: { x: p.x, y: p.y }, bodyB: b, pointB: local, stiffness: 0.08, damping: 0.08, length: 0 });
        c.isGrab = true;
        Composite.add(world.engine.world, c);
        world.grab = c;
        gesture = { kind: 'grab' };
      } else gesture = { kind: 'impulse', body: b, from: p, to: p };
    } else if (tool === 'spawn') {
      const type = Sim.options.spawnType;
      const obj = Parts.make(type, p.x, p.y, { id: U.uid('tmp') });
      obj.density = Sim.options.spawnMass / Parts.area(obj);
      Physics.addTemp(world, obj);
      gesture = { kind: 'spawn', body: world.bodies.get(obj.id), from: p, to: p };
    } else if (tool === 'cut') {
      gesture = { kind: 'cut', last: p };
      cutAt(p);
    } else if (tool === 'blast') {
      blast(world, p, Sim.options.blast);
      app.addSparks(p, 26, 1.4);
    }
  };

  function cutAt(p) {
    const app = App();
    const id = jointNear(app.world, p);
    if (id && Physics.removeJoint(app.world, id, 'cut')) app.toast('Соединение разрезано');
  }

  function blast(world, p, power) {
    const R = 260;
    for (const b of Physics.allBodies(world)) {
      if (b.isStatic) continue;
      const d = U.sub(b.position, p);
      const dist = Math.hypot(d.x, d.y);
      if (dist > R) continue;
      const k = (1 - dist / R) * power * 0.35; // импульс
      const dir = dist > 1 ? { x: d.x / dist, y: d.y / dist } : { x: 0, y: -1 };
      const v = Body.getVelocity(b);
      Body.setVelocity(b, { x: v.x + (dir.x * k) / Math.sqrt(b.mass), y: v.y + (dir.y * k) / Math.sqrt(b.mass) });
      Body.setAngularVelocity(b, Body.getAngularVelocity(b) + (Math.random() - 0.5) * 0.1);
    }
  }

  /** Импульс J = F·Δt: изменение скорости Δv = J / m. */
  function applyImpulse(body, vec, strength) {
    const J = { x: vec.x * strength * 0.02, y: vec.y * strength * 0.02 };
    const v = Body.getVelocity(body);
    Body.setVelocity(body, { x: v.x + J.x / body.mass, y: v.y + J.y / body.mass });
    return Math.hypot(J.x, J.y);
  }

  Sim.pointerMove = (e, p) => {
    hover = p;
    const app = App();
    if (!gesture) return;
    if (gesture.kind === 'grab' && app.world.grab) {
      app.world.grab.pointA.x = p.x;
      app.world.grab.pointA.y = p.y;
    } else if (gesture.kind === 'impulse' || gesture.kind === 'spawn') {
      gesture.to = p;
      if (gesture.kind === 'spawn' && gesture.body) {
        // пока держим — тело висит в точке броска
        Body.setPosition(gesture.body, gesture.from);
        Body.setVelocity(gesture.body, { x: 0, y: 0 });
      }
    } else if (gesture.kind === 'cut') {
      // режем всё, что пересекает путь пальца
      const steps = Math.ceil(U.dist(gesture.last, p) / 6);
      for (let i = 1; i <= steps; i++) cutAt(U.lerp2(gesture.last, p, i / steps));
      gesture.last = p;
    }
  };

  Sim.pointerUp = () => {
    const app = App(), world = app.world;
    if (!gesture) return;
    if (gesture.kind === 'grab' && world.grab) {
      Composite.remove(world.engine.world, world.grab);
      world.grab = null;
    } else if (gesture.kind === 'impulse') {
      const vec = U.sub(gesture.to, gesture.from);
      if (Math.hypot(vec.x, vec.y) * Render.camera.zoom > 6) {
        const J = applyImpulse(gesture.body, vec, Sim.options.impulse);
        app.toast(`Импульс ${J.toFixed(0)} Н·с → Δv = ${((J / gesture.body.mass) * 60 / U.PX_PER_M).toFixed(1)} м/с`);
      }
    } else if (gesture.kind === 'spawn' && gesture.body) {
      const vec = U.sub(gesture.from, gesture.to); // как рогатка: тянем назад — летит вперёд
      if (Math.hypot(vec.x, vec.y) * Render.camera.zoom > 6) Body.setVelocity(gesture.body, { x: vec.x * 0.12, y: vec.y * 0.12 });
    }
    gesture = null;
  };

  Sim.cancel = () => {
    const world = App()?.world;
    if (world && world.grab) { Composite.remove(world.engine.world, world.grab); world.grab = null; }
    gesture = null;
  };

  Sim.overlay = (ctx, px) => {
    const app = App();
    if (gesture && (gesture.kind === 'impulse' || gesture.kind === 'spawn')) {
      const a = gesture.kind === 'impulse' ? gesture.body.position : gesture.from;
      const vec = U.sub(gesture.to, gesture.from);
      const end = gesture.kind === 'impulse' ? U.add(a, vec) : U.sub(a, vec);
      if (Math.hypot(vec.x, vec.y) > 2) {
        Render.arrow(ctx, a, end, gesture.kind === 'impulse' ? '#ff6b8b' : '#62d6ff', px, 3);
        ctx.fillStyle = '#fff'; ctx.font = `600 ${12 * px}px system-ui, sans-serif`;
        const txt = gesture.kind === 'impulse'
          ? `J = ${(Math.hypot(vec.x, vec.y) * Sim.options.impulse * 0.02).toFixed(0)} Н·с`
          : `бросок ${(Math.hypot(vec.x, vec.y) * 0.12 * 60 / U.PX_PER_M).toFixed(1)} м/с`;
        ctx.fillText(txt, end.x + 8 * px, end.y - 8 * px);
      }
    }
    if (hover && app.simTool === 'blast' && !gesture) {
      ctx.strokeStyle = 'rgba(255,140,60,0.5)'; ctx.setLineDash([6 * px, 6 * px]); ctx.lineWidth = 1.5 * px;
      ctx.beginPath(); ctx.arc(hover.x, hover.y, 260, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    if (hover && app.simTool === 'cut') {
      const id = jointNear(app.world, hover);
      ctx.fillStyle = id ? '#ff6b8b' : 'rgba(255,255,255,0.4)';
      ctx.font = `${18 * px}px system-ui`; ctx.fillText('✂', hover.x + 6 * px, hover.y - 6 * px);
    }
    if (hover && app.simTool === 'spawn' && !gesture) {
      const o = Parts.make(Sim.options.spawnType, hover.x, hover.y);
      ctx.globalAlpha = 0.35; ctx.fillStyle = o.color; ctx.beginPath();
      if (Parts.isCircle(o)) ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2); else ctx.rect(o.x - o.w / 2, o.y - o.h / 2, o.w, o.h);
      ctx.fill(); ctx.globalAlpha = 1;
    }
  };

  Sim.cursor = (tool) => ({ grab: 'grab', impulse: 'crosshair', spawn: 'copy', cut: 'crosshair', blast: 'crosshair', simpan: 'move' })[tool] || 'default';

  Lab.Sim = Sim;
})(window.Lab);
