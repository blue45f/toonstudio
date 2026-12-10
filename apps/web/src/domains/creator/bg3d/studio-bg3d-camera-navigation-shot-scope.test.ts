import { describe, expect, it } from "vitest";
import { createCameraNavigationFixture } from "./studio-bg3d-camera-navigation.test-fixture";

const shots = [{ id: "a" }, { id: "b" }] as const;

describe("컷마다 분리한 실제 카메라 이력", () => {
  it("컷을 바꿔도 다른 컷의 이동·앞으로 가기를 섞지 않고 각각 64개를 유지한다", () => {
    const f = createCameraNavigationFixture(); f.setShotScope({ activeShotId: "a", shots }); f.controller.connect(f.owner); f.frames();
    const initial = f.read();
    for (let i = 0; i < 70; i++) { f.apply({ ...initial, position: [i + 3, 3, 10] }); f.frames(100 + i * 80); }
    expect(f.controller.getSnapshot()).toMatchObject({ activeShotId: "a", count: 64, index: 63 });
    expect(f.controller.step(-1, 6_000)).toBe(true); f.frames(6_016); const savedA = f.read();
    expect(f.controller.getSnapshot().canForward).toBe(true);
    f.setShotScope({ activeShotId: "b", shots }); f.apply({ ...initial, position: [-10, 3, 8] });
    expect(f.controller.step(-1, 6_100)).toBe(false); // 전환 직후 옛 컷 이력을 적용하지 않는다.
    expect(f.controller.getSnapshot().ready).toBe(false); f.frames(6_200);
    expect(f.controller.getSnapshot()).toMatchObject({ activeShotId: "b", count: 1, canBack: false });
    f.apply({ ...initial, position: [-20, 3, 8] }); f.frames(6_300); const savedB = f.read();
    f.setShotScope({ activeShotId: "a", shots }); f.apply(savedA); f.frames(6_400);
    expect(f.controller.getSnapshot()).toMatchObject({ activeShotId: "a", count: 64, index: 62, canForward: true });
    expect(f.controller.step(1, 6_500)).toBe(true); f.frames(6_516);
    f.setShotScope({ activeShotId: "b", shots }); f.apply(savedB); f.frames(6_700);
    expect(f.controller.getSnapshot()).toMatchObject({ activeShotId: "b", count: 2, index: 1, canForward: false });
    f.dispose();
  });

  it("썸네일·배치의 임시 컷과 카메라는 이력을 만들거나 과거 컷의 분기를 지우지 않는다", () => {
    const f = createCameraNavigationFixture(); f.setShotScope({ activeShotId: "a", shots }); f.controller.connect(f.owner); f.frames();
    const original = f.read(); f.apply({ ...original, position: [8, 3, 10] }); f.frames(100);
    expect(f.controller.step(-1, 200)).toBe(true); f.frames(216); const before = f.read();
    f.setBlocked(true); f.setShotScope({ activeShotId: "b", shots }); f.apply({ ...original, position: [-30, 8, 2] }); f.frames(400, 20);
    expect(f.controller.getSnapshot()).toMatchObject({ activeShotId: "a", count: 2, index: 0, canForward: true });
    f.setShotScope({ activeShotId: "a", shots }); f.apply(before); f.setBlocked(false); f.frames(800);
    expect(f.controller.getSnapshot()).toMatchObject({ activeShotId: "a", count: 2, index: 0, canForward: true });
    f.setShotScope({ activeShotId: "b", shots }); f.apply({ ...original, position: [-3, 3, 10] }); f.frames(900);
    expect(f.controller.getSnapshot()).toMatchObject({ activeShotId: "b", count: 1, canBack: false }); f.dispose();
  });

  it("삭제된 컷 이력을 정리하고 새 세션은 미니맵 높이 고정까지 초기화한다", () => {
    const f = createCameraNavigationFixture(); f.setShotScope({ activeShotId: "a", shots }); f.controller.connect(f.owner); f.frames();
    const initial = f.read(); f.apply({ ...initial, position: [8, 3, 10] }); f.frames(100);
    f.setShotScope({ activeShotId: "b", shots: [shots[1]] }); f.apply(initial); f.frames(200);
    f.setShotScope({ activeShotId: "a", shots }); f.frames(300);
    expect(f.controller.getSnapshot()).toMatchObject({ activeShotId: "a", count: 1, canBack: false });
    f.controller.setMapHeight(3); expect(f.controller.getSnapshot().mapHeight).toBe(3);
    f.controller.setMapHeight(Infinity); expect(f.controller.getSnapshot().mapHeight).toBe(3);
    f.controller.reset(); expect(f.controller.getSnapshot()).toMatchObject({ activeShotId: null, count: 0, ready: false, mapHeight: null });
    f.frames(400); expect(f.controller.getSnapshot()).toMatchObject({ activeShotId: "a", count: 1, canBack: false }); f.dispose();
  });
});
