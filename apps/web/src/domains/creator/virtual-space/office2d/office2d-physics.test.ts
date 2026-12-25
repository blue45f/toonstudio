import { describe, expect, it } from "vitest";

import { studioOfficeEnvironmentManifest } from "../studio-virtual-space-office-environments";
import { studioWorldCanOccupy } from "../studio-virtual-space-world-pathfinding";
import { TOON_HQ_FURNITURE } from "./hq/toon-hq-blueprint";
import { studioVirtualToonHqManifest } from "./hq/toon-hq-manifest";
import { OFFICE2D_CATEGORY, Office2dPhysicsWorld, office2dCollide, Office2dBody } from "./office2d-physics";
import { office2dSceneFor } from "./office2d-scene";

function world(): Office2dPhysicsWorld {
  return new Office2dPhysicsWorld({ width: 800, height: 600 });
}

function runFor(physics: Office2dPhysicsWorld, seconds: number, frame = 1 / 60) {
  const impacts = [];
  for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += frame) impacts.push(...physics.step(frame).impacts);
  return impacts;
}

it("렌더 위치는 마지막 고정 스텝만 보간하고 순간이동한 자리에서 다시 시작한다", () => {
  const physics = world();
  const body = physics.addBody({ id: "local", kind: "dynamic", x: 100, y: 200,
    shape: { type: "circle", radius: 8 }, linearDamping: 0, quadraticDrag: 0 });
  physics.setVelocity(body.id, 120, 0);
  physics.step(2.5 / 120);
  expect(body.x).toBeCloseTo(102);
  expect(physics.presentationPoint(body).x).toBeCloseTo(101.5);
  physics.step(0.25 / 120);
  expect(body.x).toBeCloseTo(102);
  expect(physics.presentationPoint(body).x).toBeCloseTo(101.75);
  physics.teleport(body.id, 240, 280);
  expect(physics.presentationPoint(body)).toEqual({ x: 240, y: 280 });
});

it("소품은 180도 경계를 지날 때도 위치와 같은 시각의 회전·구름 각도로 그린다", () => {
  const physics = world();
  const cart = physics.addBody({ id: "cart", kind: "dynamic", shape: { type: "box", halfWidth: 12, halfHeight: 8 },
    x: 100, y: 200, linearDamping: 0, angularDamping: 0, quadraticDrag: 0 });
  cart.angle = Math.PI - 0.02;
  cart.angularVelocity = 6;
  physics.setVelocity(cart.id, 120, 0);
  physics.step(1.5 / 120);
  expect(cart.angle).toBeLessThan(0);
  const shown = physics.presentationProp(cart);
  expect(shown.angle).toBeCloseTo(Math.PI + 0.005);
  expect(shown.spin).toBeCloseTo(cart.spin / 2);
  expect(shown.x).toBeCloseTo(100.5);
  physics.teleport(cart.id, 425, 180);
  expect(physics.presentationProp(cart)).toEqual({ x: 425, y: 180, angle: cart.angle, spin: cart.spin });
});

describe("office2dCollide", () => {
  it("원-원 겹침 법선은 a에서 b를 향한다", () => {
    const a = new Office2dBody({ id: "a", kind: "dynamic", shape: { type: "circle", radius: 10 }, x: 0, y: 0 });
    const b = new Office2dBody({ id: "b", kind: "dynamic", shape: { type: "circle", radius: 10 }, x: 15, y: 0 });
    const manifold = office2dCollide(a, b);
    expect(manifold).not.toBeNull();
    expect(manifold?.nx).toBeCloseTo(1);
    expect(manifold?.depth).toBeCloseTo(5);
  });

  it("원-상자와 상자-원은 같은 접촉을 반대 순서로 표현한다", () => {
    const circle = new Office2dBody({ id: "c", kind: "dynamic", shape: { type: "circle", radius: 10 }, x: 0, y: -18 });
    const box = new Office2dBody({ id: "b", kind: "static", shape: { type: "box", halfWidth: 20, halfHeight: 10 }, x: 0, y: 0 });
    const circleFirst = office2dCollide(circle, box);
    const boxFirst = office2dCollide(box, circle);
    expect(circleFirst?.ny).toBeCloseTo(1);
    expect(boxFirst?.ny).toBeCloseTo(-1);
    expect(circleFirst?.depth).toBeCloseTo(2);
  });

  it("중심이 상자 안에 들어간 원은 가장 얕은 면으로 밀려난다", () => {
    const circle = new Office2dBody({ id: "c", kind: "dynamic", shape: { type: "circle", radius: 5 }, x: 18, y: 0 });
    const box = new Office2dBody({ id: "b", kind: "static", shape: { type: "box", halfWidth: 20, halfHeight: 10 }, x: 0, y: 0 });
    const manifold = office2dCollide(box, circle);
    expect(manifold?.nx).toBe(1);
    expect(manifold?.depth).toBeCloseTo(7);
  });

  it("떨어진 상자끼리는 겹치지 않는다", () => {
    const a = new Office2dBody({ id: "a", kind: "static", shape: { type: "box", halfWidth: 5, halfHeight: 5 }, x: 0, y: 0 });
    const b = new Office2dBody({ id: "b", kind: "dynamic", shape: { type: "box", halfWidth: 5, halfHeight: 5 }, x: 11, y: 0 });
    expect(office2dCollide(a, b)).toBeNull();
  });
});

describe("Office2dPhysicsWorld", () => {
  it("가구 모서리의 미세 접촉을 현재 면에서만 보정하고 깊은 겹침은 거부한다", () => {
    const physics = world();
    physics.addBody({ id: "desk", kind: "static", shape: { type: "box", halfWidth: 20, halfHeight: 20 }, x: 120, y: 120 });
    for (let degrees = 0; degrees <= 90; degrees++) {
      const angle = degrees * Math.PI / 180;
      const point = { x: 100 - 11.96 * Math.cos(angle), y: 100 - 11.96 * Math.sin(angle) };
      expect(physics.canOccupyCircle(point.x, point.y, 12)).toBe(false);
      const start = physics.navigationStart(point, 12);
      if (!start) throw new Error(`모서리 ${degrees}도에서 경로를 시작할 수 없습니다.`);
      expect(physics.canOccupyCircle(start.x, start.y, 12)).toBe(true);
      expect(Math.hypot(start.x - point.x, start.y - point.y)).toBeCloseTo(0.04, 5);
    }
    expect(physics.navigationStart({ x: 120, y: 120 }, 12)).toBeNull();
  });

  it("정적 벽을 뚫지 않고 벽 앞에서 멈춘다", () => {
    const physics = world();
    physics.addBody({ id: "wall", kind: "static", shape: { type: "box", halfWidth: 8, halfHeight: 200 }, x: 400, y: 300 });
    const actor = physics.addBody({ id: "actor", kind: "dynamic", shape: { type: "circle", radius: 12 }, x: 300, y: 300, linearDamping: 0, maxSpeed: 2000 });
    for (let index = 0; index < 120; index += 1) {
      physics.setVelocity("actor", 600, 0);
      physics.step(1 / 60);
    }
    expect(actor.x).toBeLessThanOrEqual(400 - 8 - 12 + 0.5);
    expect(actor.x).toBeGreaterThan(370);
  });

  it("산호 테이블 북쪽으로 접근한 반경 12 캐릭터가 관측 상판 진입점 전에 멈춘다", () => {
    const manifest = studioOfficeEnvironmentManifest("tidal-atelier");
    if (!manifest) throw new Error("산호 사무실 manifest가 없습니다.");
    const physics = new Office2dPhysicsWorld({ width: manifest.width, height: manifest.height });
    office2dSceneFor(manifest).staticColliders.forEach((rect, index) => {
      physics.addBody({ id: `static:${index}`, kind: "static",
        shape: { type: "box", halfWidth: rect.width / 2, halfHeight: rect.height / 2 },
        x: rect.x + rect.width / 2, y: rect.y + rect.height / 2,
        category: OFFICE2D_CATEGORY.world, friction: 0.05 });
    });
    // 실제 self와 같은 actor 분류로 회전을 고정해 소품의 토크와 아바타 충돌을 구분한다.
    const actor = physics.addBody({ id: "actor", kind: "dynamic", shape: { type: "circle", radius: 12 },
      x: 889, y: 560, mass: 60, linearDamping: 0, restitution: 0, friction: 0.1,
      category: OFFICE2D_CATEGORY.actor, maxSpeed: 600 });
    let furthestY = actor.y;
    for (let index = 0; index < 120; index += 1) {
      physics.setVelocity("actor", 0, 210);
      physics.step(1 / 60);
      furthestY = Math.max(furthestY, actor.y);
    }
    expect(actor.x).toBeCloseTo(889, 5);
    expect(actor.y).toBeGreaterThan(583);
    expect(furthestY).toBeLessThanOrEqual(588.5);
  });

  it("벽에 비스듬히 부딪히면 벽을 따라 미끄러진다", () => {
    const physics = world();
    physics.addBody({ id: "wall", kind: "static", shape: { type: "box", halfWidth: 8, halfHeight: 280 }, x: 400, y: 300 });
    const actor = physics.addBody({ id: "actor", kind: "dynamic", shape: { type: "circle", radius: 12 }, x: 370, y: 200, linearDamping: 0, friction: 0 });
    for (let index = 0; index < 60; index += 1) {
      physics.setVelocity("actor", 200, 200);
      physics.step(1 / 60);
    }
    expect(actor.y).toBeGreaterThan(360);
    expect(actor.x).toBeLessThan(381);
  });

  it("무거운 아바타가 가벼운 짐볼을 밀면 운동량이 넘어가고 충돌이 보고된다", () => {
    const physics = world();
    const actor = physics.addBody({ id: "actor", kind: "dynamic", shape: { type: "circle", radius: 12 }, x: 200, y: 300, mass: 60, linearDamping: 0 });
    const ball = physics.addBody({ id: "ball", kind: "dynamic", shape: { type: "circle", radius: 10 }, x: 240, y: 300, mass: 2, restitution: 0.8, linearDamping: 0.6 });
    physics.setVelocity("actor", 240, 0);
    const impacts = runFor(physics, 0.5);
    expect(ball.vx).toBeGreaterThan(240);
    expect(actor.vx).toBeGreaterThan(150);
    expect(impacts.some((impact) => [impact.a, impact.b].includes("ball"))).toBe(true);
  });

  it("바닥 마찰로 굴러가던 소품이 멈추고 잠든다", () => {
    const physics = world();
    const chair = physics.addBody({ id: "chair", kind: "dynamic", shape: { type: "circle", radius: 14 }, x: 300, y: 300, linearDamping: 5 });
    physics.applyImpulse("chair", 300, 0);
    runFor(physics, 3);
    expect(chair.sleeping).toBe(true);
    expect(chair.vx).toBe(0);
    expect(chair.x).toBeGreaterThan(330);
  });

  it("returnHome 소품은 한동안 방치되면 원래 자리로 돌아간다", () => {
    const physics = world();
    const chair = physics.addBody({ id: "chair", kind: "dynamic", shape: { type: "circle", radius: 14 }, x: 300, y: 300, linearDamping: 6, returnHome: true });
    physics.applyImpulse("chair", 260, 0);
    runFor(physics, 1);
    expect(chair.x).toBeGreaterThan(320);
    runFor(physics, 9);
    expect(Math.hypot(chair.x - 300, chair.y - 300)).toBeLessThan(2);
    expect(chair.sleeping).toBe(true);
  });

  it("원래 자리(homeX, homeY) 위에 캐릭터가 서 있으면 returnHome 복원 스프링을 보류해 밀치지 않고, 비키면 제자리로 돌아간다", () => {
    const physics = world();
    const beanbag = physics.addBody({
      id: "prop:beanbag",
      kind: "dynamic",
      shape: { type: "circle", radius: 25 },
      x: 300,
      y: 300,
      mass: 14,
      linearDamping: 6.5,
      fixedRotation: true,
      category: OFFICE2D_CATEGORY.prop,
      returnHome: true,
    });
    const actor = physics.addBody({
      id: "actor:self",
      kind: "dynamic",
      shape: { type: "circle", radius: 12 },
      x: 200,
      y: 300,
      mass: 60,
      linearDamping: 8,
      category: OFFICE2D_CATEGORY.actor,
    });
    // 빈백을 충분히 옆(충돌 반경 37px 바깥)으로 밀어낸 뒤 캐릭터가 빈백의 원래 자리(300, 300)에 올라선다.
    physics.applyImpulse("prop:beanbag", 5200, 0);
    runFor(physics, 1.5);
    const displacedX = beanbag.x;
    expect(displacedX).toBeGreaterThan(345);

    physics.teleport("actor:self", 300, 300);
    runFor(physics, 6);
    // 캐릭터가 원래 자리를 점유하는 동안에는 빈백이 돌아와 캐릭터를 밀어내지 않는다.
    expect(Math.hypot(actor.x - 300, actor.y - 300)).toBeLessThan(1);
    expect(Math.abs(beanbag.x - displacedX)).toBeLessThan(2);

    // 캐릭터가 자리를 비키면 보류됐던 returnHome 스프링이 즉시 작동해 제자리로 복귀한다.
    physics.teleport("actor:self", 160, 300);
    runFor(physics, 6);
    expect(Math.hypot(beanbag.x - 300, beanbag.y - 300)).toBeLessThan(2);
  });

  it("정적 벽 너머에 끼인 returnHome 소품은 2.5초 이상 멈춰 있을 때 안전하게 제자리로 복귀해 잠든다", () => {
    const physics = world();
    // home(200, 300)과 갇힌 위치(340, 300) 사이를 정적 벽(x=270)으로 가로막는다.
    physics.addBody({
      id: "wall-trap",
      kind: "static",
      shape: { type: "box", halfWidth: 12, halfHeight: 160 },
      x: 270,
      y: 300,
      category: OFFICE2D_CATEGORY.world,
    });
    const cart = physics.addBody({
      id: "prop:trapped-cart",
      kind: "dynamic",
      shape: { type: "box", halfWidth: 24, halfHeight: 14 },
      x: 200,
      y: 300,
      mass: 16,
      restitution: 0.04,
      linearDamping: 5.5,
      fixedRotation: true,
      category: OFFICE2D_CATEGORY.prop,
      returnHome: true,
    });
    const actor = physics.addBody({
      id: "actor:blocker",
      kind: "dynamic",
      shape: { type: "circle", radius: 12 },
      x: 200,
      y: 300,
      mass: 60,
      category: OFFICE2D_CATEGORY.actor,
    });

    // 카트를 벽 반대편에 배치한다. 원래 자리에 캐릭터가 서 있으면 순간 복귀하지 않고 대기한다.
    physics.teleport("prop:trapped-cart", 320, 300);
    runFor(physics, 6.5);
    expect(cart.x).toBeGreaterThan(280);
    expect(Math.hypot(actor.x - 200, actor.y - 300)).toBeLessThan(2);

    // 캐릭터가 비키면 3초 유휴 + 2.5초 끼임 감지 후 원래 자리로 복귀해 잠든다.
    physics.teleport("actor:blocker", 80, 120);
    runFor(physics, 6.5);
    expect(Math.hypot(cart.x - 200, cart.y - 300)).toBeLessThan(0.5);
    expect(cart.sleeping).toBe(true);
  });

  it("원거리(400px+) 정적 벽에서 스프링 반발로 미세 진동하는 returnHome 소품도 복귀하며, 다른 소품이 원래 자리를 점유 중이면 겹치지 않고 대기한다", () => {
    const physics = world();
    physics.addBody({
      id: "wall-far",
      kind: "static",
      shape: { type: "box", halfWidth: 12, halfHeight: 200 },
      x: 560,
      y: 300,
      restitution: 0.2,
      category: OFFICE2D_CATEGORY.world,
    });
    const cart = physics.addBody({
      id: "prop:far-cart",
      kind: "dynamic",
      shape: { type: "box", halfWidth: 24, halfHeight: 14 },
      x: 160,
      y: 300,
      mass: 16,
      restitution: 0.15,
      linearDamping: 5.5,
      fixedRotation: true,
      category: OFFICE2D_CATEGORY.prop,
      returnHome: true,
    });
    const blockerProp = physics.addBody({
      id: "prop:resting-blocker",
      kind: "dynamic",
      shape: { type: "circle", radius: 16 },
      x: 160,
      y: 300,
      mass: 12,
      category: OFFICE2D_CATEGORY.prop,
      returnHome: false,
    });

    // 카트를 460px 떨어진 벽 너머에 두고, 원래 자리에 다른 정지 소품을 세워 둔다.
    physics.teleport("prop:far-cart", 620, 300);
    runFor(physics, 7);
    expect(cart.x).toBeGreaterThan(570);
    expect(Math.hypot(blockerProp.x - 160, blockerProp.y - 300)).toBeLessThan(2);

    // 점유하던 소품이 비키면 고거리 벽 반발이 있더라도 순진전이 없어 2.5초 후 안전하게 복귀한다.
    physics.teleport("prop:resting-blocker", 80, 120);
    runFor(physics, 6.5);
    expect(Math.hypot(cart.x - 160, cart.y - 300)).toBeLessThan(0.5);
    expect(cart.sleeping).toBe(true);
  });

  it("키네마틱 동료는 목표로 이동하며 길목의 소품을 밀고 자신은 밀리지 않는다", () => {
    const physics = world();
    const peer = physics.addBody({ id: "peer", kind: "kinematic", shape: { type: "circle", radius: 12 }, x: 100, y: 300, category: OFFICE2D_CATEGORY.actor });
    const box = physics.addBody({ id: "box", kind: "dynamic", shape: { type: "box", halfWidth: 10, halfHeight: 10 }, x: 140, y: 300, mass: 4 });
    for (let index = 0; index < 30; index += 1) {
      physics.setKinematicTarget("peer", 100 + (index + 1) * 4, 300);
      physics.step(1 / 60);
    }
    expect(peer.x).toBeCloseTo(220, 0);
    expect(box.x).toBeGreaterThan(220);
  });

  it("동료의 빠른 위치 보정도 중간 소품을 통과하지 않고 목표 지점에 도착한다", () => {
    const physics = world();
    const peer = physics.addBody({ id: "peer", kind: "kinematic", shape: { type: "circle", radius: 5 }, x: 100, y: 200 });
    const prop = physics.addBody({ id: "prop", kind: "dynamic", shape: { type: "circle", radius: 5 }, x: 119, y: 200 });
    physics.setKinematicTarget(peer.id, 140, 200);
    const report = physics.step(1 / 120);
    expect(peer.x).toBe(140);
    expect(prop.x).toBeGreaterThan(119);
    expect(report.impacts).toHaveLength(1);
  });

  it("같은 고스트 마스크를 매 프레임 적용해도 정지한 아바타가 잠들고, 마스크가 바뀌면 깨어난다", () => {
    const physics = world();
    const actor = physics.addBody({ id: "self", kind: "dynamic", shape: { type: "circle", radius: 12 }, x: 200, y: 300 });
    for (let frame = 0; frame < 90; frame++) {
      physics.setCollisionMask(actor.id, OFFICE2D_CATEGORY.world);
      physics.step(1 / 60);
    }
    expect(actor.sleeping).toBe(true);
    physics.setCollisionMask(actor.id, OFFICE2D_CATEGORY.world | OFFICE2D_CATEGORY.actor);
    expect(actor.sleeping).toBe(false);
  });

  it("같은 질량의 공이 운동량을 넘기고 거의 멈춰도 잠들었던 공이 굴러간다", () => {
    const physics = world();
    const ball = { kind: "dynamic", shape: { type: "circle", radius: 10 }, y: 300, restitution: 1, linearDamping: 0, quadraticDrag: 0 } as const;
    const resting = physics.addBody({ ...ball, id: "resting", x: 250 });
    const striker = physics.addBody({ ...ball, id: "striker", x: 200 });
    runFor(physics, 1);
    expect(resting.sleeping).toBe(true);
    physics.setVelocity(striker.id, 100, 0);
    runFor(physics, 0.65);
    expect(resting.x).toBeGreaterThan(275);
    expect(resting.sleeping).toBe(false);
  });

  it("마스크가 맞지 않으면 통과한다(고스트 모드)", () => {
    const physics = world();
    physics.addBody({ id: "chair", kind: "dynamic", shape: { type: "circle", radius: 12 }, x: 260, y: 300, category: OFFICE2D_CATEGORY.prop });
    const ghost = physics.addBody({
      id: "ghost", kind: "dynamic", shape: { type: "circle", radius: 12 }, x: 200, y: 300, linearDamping: 0,
      category: OFFICE2D_CATEGORY.actor, mask: OFFICE2D_CATEGORY.world,
    });
    for (let index = 0; index < 30; index += 1) {
      physics.setVelocity("ghost", 300, 0);
      physics.step(1 / 60);
    }
    expect(ghost.x).toBeGreaterThan(330);
    expect(physics.getBody("chair")?.x).toBe(260);
  });

  it("센서는 진입과 이탈을 한 번씩만 알리고 충돌 응답은 없다", () => {
    const physics = world();
    physics.addBody({ id: "booth", kind: "static", sensor: true, shape: { type: "box", halfWidth: 40, halfHeight: 40 }, x: 400, y: 300 });
    const actor = physics.addBody({ id: "actor", kind: "dynamic", shape: { type: "circle", radius: 10 }, x: 300, y: 300, linearDamping: 0 });
    const enters: string[] = [];
    const exits: string[] = [];
    for (let index = 0; index < 120; index += 1) {
      physics.setVelocity("actor", 150, 0);
      const report = physics.step(1 / 60);
      enters.push(...report.sensorEnters.map((event) => event.sensor));
      exits.push(...report.sensorExits.map((event) => event.sensor));
    }
    expect(actor.x).toBeGreaterThan(550);
    expect(enters).toEqual(["booth"]);
    expect(exits).toEqual(["booth"]);
  });

  it("동료가 퇴장하거나 센서를 제거한 뒤 같은 ID로 추가해도 제거된 몸체가 충돌 후보에 남지 않는다", () => {
    const physics = world();
    const shape = { type: "circle", radius: 12 } as const;
    const addSensor = () => physics.addBody({ id: "sensor", kind: "static", sensor: true, shape, x: 100, y: 100 });
    addSensor();
    physics.addBody({ id: "peer", kind: "kinematic", shape, x: 100, y: 100 });
    expect(physics.step(1 / 60).sensorEnters).toEqual([{ sensor: "sensor", body: "peer" }]);
    physics.removeBody("peer");
    physics.removeBody("sensor");
    physics.addBody({ id: "peer", kind: "kinematic", shape, x: 700, y: 500 });
    addSensor();
    expect(physics.step(1 / 60).sensorEnters).toEqual([]);
    physics.teleport("peer", 100, 100);
    expect(physics.step(1 / 60).sensorEnters).toEqual([{ sensor: "sensor", body: "peer" }]);
  });

  it("고정 간격 누산기로 프레임 분할과 무관하게 같은 결과를 낸다", () => {
    const simulate = (frame: number) => {
      const physics = world();
      const ball = physics.addBody({ id: "ball", kind: "dynamic", shape: { type: "circle", radius: 10 }, x: 100, y: 100, linearDamping: 1.5, restitution: 0.7 });
      physics.addBody({ id: "wall", kind: "static", shape: { type: "box", halfWidth: 10, halfHeight: 300 }, x: 500, y: 300 });
      physics.applyImpulse("ball", 700, 120);
      for (let elapsed = 0; elapsed < 2 - 1e-9; elapsed += frame) physics.step(frame);
      return { x: ball.x, y: ball.y };
    };
    const at60 = simulate(1 / 60);
    const at120 = simulate(1 / 120);
    expect(at60.x).toBeCloseTo(at120.x, 3);
    expect(at60.y).toBeCloseTo(at120.y, 3);
  });

  it("긴 정지 뒤의 거대한 프레임은 하위 단계 상한에서 잘린다", () => {
    const physics = world();
    physics.addBody({ id: "ball", kind: "dynamic", shape: { type: "circle", radius: 10 }, x: 100, y: 100 });
    expect(physics.step(5).subSteps).toBe(8);
    expect(physics.step(Number.NaN).subSteps).toBe(0);
  });

  it("월드 경계 밖으로 나가지 않는다", () => {
    const physics = world();
    const ball = physics.addBody({ id: "ball", kind: "dynamic", shape: { type: "circle", radius: 10 }, x: 20, y: 20, linearDamping: 0, restitution: 0.5 });
    physics.applyImpulse("ball", -500, -500);
    runFor(physics, 0.5);
    expect(ball.x).toBeGreaterThanOrEqual(10);
    expect(ball.y).toBeGreaterThanOrEqual(10);
  });

  it("점유 판정과 가장 가까운 빈 지점을 계산한다", () => {
    const physics = world();
    physics.addBody({ id: "desk", kind: "static", shape: { type: "box", halfWidth: 60, halfHeight: 20 }, x: 400, y: 300 });
    physics.addBody({ id: "zone", kind: "static", sensor: true, shape: { type: "box", halfWidth: 200, halfHeight: 200 }, x: 400, y: 300 });
    expect(physics.canOccupyCircle(400, 300, 10)).toBe(false);
    expect(physics.canOccupyCircle(400, 360, 10)).toBe(true);
    expect(physics.canOccupyCircle(5, 300, 10)).toBe(false);
    const free = physics.nearestFreePoint(400, 300, 10);
    expect(free).not.toBeNull();
    if (free) expect(physics.canOccupyCircle(free.x, free.y, 10)).toBe(true);
  });

  it("잘못된 입력을 거부한다", () => {
    const physics = world();
    expect(() => physics.addBody({ id: "", kind: "static", shape: { type: "circle", radius: 1 }, x: 0, y: 0 })).toThrow();
    expect(() => physics.addBody({ id: "x", kind: "static", shape: { type: "circle", radius: 0 }, x: 0, y: 0 })).toThrow();
    physics.addBody({ id: "x", kind: "static", shape: { type: "circle", radius: 2 }, x: 0, y: 0 });
    expect(() => physics.addBody({ id: "x", kind: "static", shape: { type: "circle", radius: 2 }, x: 0, y: 0 })).toThrow();
    expect(physics.removeBody("x")).toBe(true);
    expect(physics.removeBody("x")).toBe(false);
    expect(() => new Office2dPhysicsWorld({ width: 0, height: 10 })).toThrow();
  });

  it("오프센터 충돌 시 접촉점 지렛대 토크로 각속도(ω)와 회전각이 발생한다", () => {
    const physics = world();
    const cart = physics.addBody({
      id: "cart",
      kind: "dynamic",
      shape: { type: "box", halfWidth: 22, halfHeight: 16 },
      x: 340,
      y: 300,
      mass: 6,
      fixedRotation: false,
      friction: 0.6,
    });
    physics.addBody({
      id: "striker",
      kind: "dynamic",
      shape: { type: "circle", radius: 10 },
      x: 295,
      y: 286,
      mass: 40,
      linearDamping: 0,
    });
    physics.setVelocity("striker", 320, 0);
    runFor(physics, 0.25);
    expect(Math.abs(cart.angularVelocity)).toBeGreaterThan(0.1);
    expect(Math.abs(cart.angle)).toBeGreaterThan(0.01);
    expect(cart.impactSquash).toBeGreaterThan(0);
  });

  it("바닥 재질 구역에 따라 구름 저항이 달라 테라조 바닥에서 카펫보다 더 멀리 굴러간다", () => {
    const simulateOn = (material: "terrazzo" | "carpet-navy") => {
      const physics = world();
      physics.setSurfaceRegions([{ x: 0, y: 0, width: 800, height: 600, material }]);
      const ball = physics.addBody({
        id: "ball",
        kind: "dynamic",
        shape: { type: "circle", radius: 14 },
        x: 120,
        y: 300,
        mass: 3,
        linearDamping: 2.5,
      });
      physics.applyImpulse("ball", 600, 0);
      runFor(physics, 1.5);
      return ball.x;
    };
    const terrazzoX = simulateOn("terrazzo");
    const carpetX = simulateOn("carpet-navy");
    expect(terrazzoX).toBeGreaterThan(carpetX + 45);
  });

  it("회전하는 구체(rolls=true)는 마그누스 효과로 진행 방향 수직으로 궤적이 휜다", () => {
    const physics = world();
    const ball = physics.addBody({
      id: "ball",
      kind: "dynamic",
      shape: { type: "circle", radius: 14 },
      x: 150,
      y: 300,
      mass: 2,
      linearDamping: 0.5,
      angularDamping: 0.2,
      fixedRotation: false,
      rolls: true,
    });
    physics.applyImpulse("ball", 500, 0, { rx: 0, ry: -12 }, 180);
    runFor(physics, 0.8);
    expect(ball.x).toBeGreaterThan(280);
    expect(Math.abs(ball.y - 300)).toBeGreaterThan(8);
  });

  it("훅의 법칙 스프링 조인트로 연결된 물체는 탄성 복원력으로 끌려온다", () => {
    const physics = world();
    const tethered = physics.addBody({
      id: "tethered",
      kind: "dynamic",
      shape: { type: "circle", radius: 10 },
      x: 420,
      y: 300,
      mass: 2,
      linearDamping: 4,
    });
    physics.addSpringJoint({
      id: "spring-1",
      bodyA: "tethered",
      anchorPoint: { x: 300, y: 300 },
      restLength: 0,
      stiffness: 35,
      damping: 8,
    });
    runFor(physics, 2.5);
    expect(Math.hypot(tethered.x - 300, tethered.y - 300)).toBeLessThan(4);
    expect(physics.removeSpringJoint("spring-1")).toBe(true);
  });

  it("바닥 러그 존은 걸어 들어갈 수 있고(비충돌), 에스프레소 바·티 테이블·타블렛·리뷰 보드는 유효한 충돌체를 갖는다", () => {
    const manifest = studioVirtualToonHqManifest(false);
    const loungeRug = TOON_HQ_FURNITURE.find((item) => item.id === "hq-lounge-rug");
    const inkRug = TOON_HQ_FURNITURE.find((item) => item.id === "hq-ink-rug");
    const espresso = TOON_HQ_FURNITURE.find((item) => item.id === "hq-lounge-espresso-bar");
    const teaTable = TOON_HQ_FURNITURE.find((item) => item.id === "hq-lounge-tea-table");
    const tablet = TOON_HQ_FURNITURE.find((item) => item.id === "hq-story-tablet-desk");
    const board = TOON_HQ_FURNITURE.find((item) => item.id === "hq-bg3d-review-board");
    expect(loungeRug && inkRug && espresso && teaTable && tablet && board).toBeTruthy();

    expect(studioWorldCanOccupy(manifest, { x: loungeRug!.x, y: loungeRug!.y - 10 }, 10)).toBe(true);
    expect(studioWorldCanOccupy(manifest, { x: inkRug!.x, y: inkRug!.y - 10 }, 10)).toBe(true);
    expect(studioWorldCanOccupy(manifest, { x: espresso!.x, y: espresso!.y - 8 }, 10)).toBe(false);
    expect(studioWorldCanOccupy(manifest, { x: teaTable!.x, y: teaTable!.y - 8 }, 10)).toBe(false);
    expect(studioWorldCanOccupy(manifest, { x: tablet!.x, y: tablet!.y - 8 }, 10)).toBe(false);
    expect(studioWorldCanOccupy(manifest, { x: board!.x, y: board!.y - 8 }, 10)).toBe(false);
  });
});
