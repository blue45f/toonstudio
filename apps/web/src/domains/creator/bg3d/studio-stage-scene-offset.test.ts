import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";

import type { StageSpawnSpec, StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { resolveStageSceneOffset } from "./studio-stage-scene-offset";
import { planWebtoonStageScene, WEBTOON_STAGE_SCENES, webtoonStageModel } from "./studio-stage-webtoon-scenes";

const character: StageSpawnSpec = {
  entry: webtoonStageModel("seoyun", "desktop"), footprintMeters: [0.7, 0.5],
};

const writer: StudioStageSpawnerHostLike = {
  sharedCharacters: [{
    label: "주인공", elementId: "story", runtimeKey: "student", placementHash: "sha256:abc",
    stageTransform: { position: [0, 0, 0], rotationY: 0 },
  }],
};

describe("한 장면을 추가할 때 기존 캐릭터와 배경의 간격", () => {
  it("기존 인물은 그대로 두고 양옆 중 더 가까운 빈 곳을 찾는다", () => {
    const locked = { id: "desk", position: [0.61, 0, 0], locked: true } as const;
    const host = { ...writer, customModels: [locked] };
    const [x, y, z] = resolveStageSceneOffset(host, [character]);
    expect(x).toBeCloseTo(-0.78);
    expect([y, z]).toEqual([0, 0]);
    expect(locked.position).toEqual([0.61, 0, 0]);
    expect(writer.sharedCharacters?.[0]?.stageTransform.position).toEqual([0, 0, 0]);
  });

  it("숨긴 모델과 깊이가 겹치지 않는 모델은 피하지 않는다", () => {
    expect(resolveStageSceneOffset({
      customModels: [{ id: "stale" }],
      getCustomModels: () => [
        { id: "hidden", visible: false }, { id: "far", position: [0, 0, -3] },
      ],
    }, [character])).toEqual([0, 0, 0]);
  });

  it("기존 인물이 벽에 닿을 때 배경만 뒤로 물린다", () => {
    const scene = WEBTOON_STAGE_SCENES[0]!;
    const props = planWebtoonStageScene(scene, "mobile", false);
    const [x, y, z] = resolveStageSceneOffset(writer, props);
    expect([x, y]).toEqual([0, 0]);
    expect(z).toBeLessThan(-0.28);
    expect(z).toBeGreaterThan(-0.34);
  });

  it("이미 배치한 인물 묶음과 겹치면 새 묶음 전체를 옆으로 보낸다", () => {
    const group = planWebtoonStageScene(WEBTOON_STAGE_SCENES[0]!, "desktop", true);
    const first = group.map(({ entry, positionOffset }) => ({ id: entry.id, position: positionOffset }));
    const objects = new Map(group.map(({ entry, positionOffset, rotationYRadians, footprintMeters }) => {
      const mesh = new Mesh(new BoxGeometry(footprintMeters[0], 1, footprintMeters[1]), new MeshBasicMaterial());
      mesh.position.fromArray(positionOffset);
      mesh.rotation.y = rotationYRadians;
      return [entry.id, mesh] as const;
    }));
    const [x, y, z] = resolveStageSceneOffset({ customModels: first, primitiveObjectsRef: { current: objects } }, group);
    for (const mesh of objects.values()) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    expect(Math.abs(x)).toBeGreaterThan(5.4);
    expect([y, z]).toEqual([0, 0]);
  });

  it("원본의 상위 그룹 변환과 새 모델의 회전을 실제 차지하는 폭에 반영한다", () => {
    const group = new Group();
    const desk = new Mesh(new BoxGeometry(2, 1, 1), new MeshBasicMaterial());
    group.position.set(0.4, 0, 0);
    group.scale.setScalar(2);
    group.add(desk);
    const [x] = resolveStageSceneOffset({
      customModels: [{ id: "desk", position: [10, 0, -13] }],
      primitiveObjectsRef: { current: new Map([["desk", desk]]) },
    }, [{ ...character, footprintMeters: [1.2, 0.5], rotationYRadians: Math.PI / 2 }]);
    expect(x).toBeCloseTo(-1.93);
    desk.geometry.dispose();
    desk.material.dispose();
  });

  it("cm 반올림 뒤 작은 틈에 다시 걸리지 않는다", () => {
    const [x] = resolveStageSceneOffset({ customModels: [
      { id: "a", position: [-0.009, 0, 0] },
      { id: "b", position: [1.555, 0, 0] },
    ] }, [character]);
    expect(x).toBeCloseTo(-0.79);
  });
});
