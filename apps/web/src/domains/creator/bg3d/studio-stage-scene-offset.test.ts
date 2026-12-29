import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";

import type { StageSpawnSpec, StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { captureStageImportLayout, placeStageSetBehindCast, resolveStageSceneOffset, type StageImportLayout } from "./studio-stage-scene-offset";
import { planStageBundleLayout } from "./studio-stage-bundle-layout";
import { resolveGenreStarterBundleSpawnPlan, STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES } from "./studio-stage-mcp-asset-packs";
import { planWebtoonStageScene, WEBTOON_STAGE_SCENES, webtoonStageModel } from "./studio-stage-webtoon-scenes";

const character: StageSpawnSpec = {
  entry: webtoonStageModel("seoyun", "desktop"), footprintMeters: [0.7, 0.5],
};

describe("첫 장소를 인물 뒤에 놓기", () => {
  const stage: StageImportLayout = {
    role: "set", right: { x: 0, z: -1 }, nearPlane: 3, x: 1.6, z: -0.3,
    obstacles: [
      { cast: true, x: 0, z: 0, halfWidth: 0.24, halfDepth: 0.24 },
      { cast: true, x: 0.6, z: -0.1, halfWidth: 0.24, halfDepth: 0.32 },
    ],
  };

  it.each(["desktop", "mobile"] as const)("%s의 장소가 어느 방향에서도 두 사람과 겹치지 않고 소품 높이와 간격이 유지된다", profile => {
    for (const { id } of STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES) {
      const plan = planStageBundleLayout(resolveGenreStarterBundleSpawnPlan(id, [], profile));
      expect(plan.length).toBeGreaterThan(0);
      for (const angle of [0, Math.PI / 2, -Math.PI / 3, Math.PI]) {
        const c = Math.cos(angle), s = Math.sin(angle);
        const aligned = placeStageSetBehindCast({ ...stage, right: { x: c, z: -s } }, plan);
        if (!aligned) throw new Error(id);
        expect(aligned.map(item => item.entry)).toEqual(plan.map(item => item.entry));
        let depth: number | undefined;
        const edges: number[] = [];
        for (const [index, item] of aligned.entries()) {
          if (!item.positionOffset || !item.footprintMeters) throw new Error(id);
          const [x, y, z] = item.positionOffset;
          const source = plan[index];
          if (!source.positionOffset) throw new Error(id);
          const [px, py, pz] = source.positionOffset;
          const horizontal = (x - stage.x) * c - (z - stage.z) * s;
          const forward = (x - stage.x) * s + (z - stage.z) * c;
          const yaw = source.rotationYRadians ?? 0;
          expect(horizontal).toBeCloseTo(px + 0.3, 6);
          expect(y).toBe(py);
          expect(item.rotationYRadians).toBeCloseTo(yaw + angle, 6);
          depth ??= forward - pz;
          expect(forward - pz).toBeCloseTo(depth, 6);
          const [width, length] = item.footprintMeters;
          edges.push(forward + (width * Math.abs(Math.sin(yaw)) + length * Math.abs(Math.cos(yaw))) / 2);
        }
        expect(Math.max(...edges)).toBeCloseTo(-0.5, 6);
      }
    }
  });

  it("수직 구도, 수동 배치, 빈 장면이나 이미 가구가 있는 곳에는 적용하지 않는다", () => {
    const plan = planStageBundleLayout(resolveGenreStarterBundleSpawnPlan("rooftop-afterschool-breeze", []));
    expect(placeStageSetBehindCast(stage, plan)).toBeDefined();
    expect(placeStageSetBehindCast({ ...stage, nearPlane: undefined }, plan)).toBeUndefined();
    expect(placeStageSetBehindCast({ ...stage, obstacles: [] }, plan)).toBeUndefined();
    expect(placeStageSetBehindCast({ ...stage, obstacles: [{ ...stage.obstacles[0], cast: false }] }, plan)).toBeUndefined();
    expect(placeStageSetBehindCast(stage, [character])).toBeUndefined();
    expect(placeStageSetBehindCast(stage, [{ entry: plan[0].entry }])).toBeUndefined();
  });
});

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

  it("부모가 움직인 물체의 위아래를 월드 좌표로 전달하고 실측하지 못한 물체는 높이를 추정하지 않는다", () => {
    const box = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    const parent = new Group().add(box);
    parent.scale.setScalar(2);
    parent.position.y = 1.5;
    try {
      const layout = captureStageImportLayout({
        customModels: [{ id: "mounted" }, { id: "waiting" }],
        primitiveObjectsRef: { current: new Map([["mounted", box]]) },
      }, "set", undefined, () => "prop");
      expect(layout?.obstacles).toHaveLength(2);
      expect(layout?.obstacles[0]).toMatchObject({ bottom: .5, top: 2.5 });
      expect(layout?.obstacles[1].top).toBeUndefined();
    } finally { box.geometry.dispose(); box.material.dispose(); }
  });

  it("cm 반올림 뒤 작은 틈에 다시 걸리지 않는다", () => {
    const [x] = resolveStageSceneOffset({ customModels: [
      { id: "a", position: [-0.009, 0, 0] },
      { id: "b", position: [1.555, 0, 0] },
    ] }, [character]);
    expect(x).toBeCloseTo(-0.79);
  });
});
