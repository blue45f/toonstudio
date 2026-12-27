import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  createStudioBg3dImportedInstances, planStudioBg3dImportPlacements, snapshotStudioBg3dImportPlacements,
  studioBg3dPlacementIngress, type StudioBg3dImportPlacement,
} from "./studio-bg3d-import-placement";
import { fitStudioStageInitialCamera, type StudioStageInitialCamera } from "./studio-bg3d-stage-import";
import { isStudioStageCastModel } from "./studio-stage-actor-catalog";
import { findStageActorSpace, readStageImportLayout, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { StudioBg3dModelMetricPolicyError } from "./studio-bg3d-model-metric-policy";

const lead = {
  elementId: "lead", runtimeKey: "lead", placementHash: "sha256:lead", label: "주인공", locked: true,
  stageTransform: { position: [2, 0, -3], rotationY: 0.45 },
} as const;
const side = {
  projection: "perspective", up: [0, 1, 0], position: [10, 2, -3], target: [2, 1, -3], fovDegrees: 35,
} as const;
const host = {
  sharedCharacters: [lead], viewportApiRef: { current: { readView: () => side } },
} satisfies StudioStageSpawnerHostLike;

function prepare(role: "set" | "prop", source: "studio-generated" | "user-file", heightMeters: number) {
  const stageLayout = readStageImportLayout(host, role);
  if (!stageLayout) throw new Error("연결한 배역을 찾지 못했습니다.");
  const request = { classification: "prop", source, stageLayout, heightMeters } as const;
  return { request, plan: planFile };
}

function wallScene(wall: Mesh) {
  const model = { id: "wall", modelId: "studio-model", locked: true, position: wall.position.toArray() } as const;
  const view = { ...side, position: [0, 1, 5], target: [0, 1, 0], nearClip: 0.35 } as const;
  return {
    customModels: [model], genericModelClassifications: new Map([[model.modelId, "prop"]]),
    primitiveObjectsRef: { current: new Map([[model.id, wall]]) },
    attachmentByStorageModelIdRef: { current: new Map([[model.modelId, { hash: "sha256:" + "a".repeat(64) }]]) },
    viewportApiRef: { current: { readView: () => view } },
  } satisfies StudioStageSpawnerHostLike;
}

function planFile(request: StudioBg3dImportPlacement) {
  const file = new File([new Uint8Array(20)], "model.glb", { type: "model/gltf-binary" });
  const item = { primary: file, primaryPath: file.name, format: "glb" } as const;
  return planStudioBg3dImportPlacements([file], new Set(), [item], [request]);
}

function measurePlacedFile(root: Mesh | Group, request: StudioBg3dImportPlacement, count = 1) {
  const [placement] = snapshotStudioBg3dImportPlacements(planFile(request), ["glb"]);
  expect(studioBg3dPlacementIngress(placement)).toEqual({ kind: request.source, modelFileExport: "unknown" });
  const [instance] = createStudioBg3dImportedInstances("model", count, [1, 1, 1],
    { root, joints: [], normalizationScale: 1 }, "floor", placement);
  expect(instance).not.toHaveProperty("stageLayout");
  expect(instance).not.toHaveProperty("yawOffsetRadians");
  const wrapper = new Group();
  wrapper.add(root.clone());
  wrapper.position.set(...instance.position);
  wrapper.rotation.y = instance.rotation[1];
  wrapper.scale.set(...instance.scale);
  return new Box3().setFromObject(wrapper, true);
}

describe("같은 컷의 외부 모델 배치", () => {
  it("직접 인물로 정한 파일은 이름보다 분류를 우선하고 등록된 소품은 보호한다", () => {
    const cast = new Map([["local-1", "character"], ["stage-prop-table", "character"]]);
    expect(isStudioStageCastModel({ id: "one", modelId: "local-1", name: "prop-hero.glb 1" }, cast)).toBe(true);
    expect(isStudioStageCastModel({ id: "two", modelId: "stage-prop-table", name: "주연" }, cast)).toBe(false);
  });

  it.each([0.5, 1, 1.6])("화면 비율 %s에서 GLB의 바닥과 폭을 기준으로 첫 구도를 잡는다", aspect => {
    const mesh = new Mesh(new BoxGeometry(4, 2, 0.6), new MeshBasicMaterial());
    mesh.position.set(-3, 2.5, 8);
    const root = new Group();
    root.add(mesh);
    const cameras: StudioStageInitialCamera[] = [];
    try {
      const cache = { root, normalizationScale: 1, joints: [] };
      const plan = { classification: "prop", heightMeters: 1, position: [3, 0, 5], rotationYRadians: Math.PI / 2 } as const;
      createStudioBg3dImportedInstances("prop", 0, [1, 1, 1], cache, "floor", plan, item => cameras.push(item));
      expect(cameras).toHaveLength(0);
      createStudioBg3dImportedInstances("prop", 0, [1, 1, 1], cache, "floor",
        { ...plan, source: "user-file" }, item => cameras.push(item));
      expect(cameras).toHaveLength(1);
      const view = fitStudioStageInitialCamera(cameras[0], aspect);
      if (!view) throw new Error("빈 무대에 적용할 구도를 찾지 못했습니다.");
      expect(view.target[0]).toBeCloseTo(3);
      expect(view.target[1]).toBeCloseTo(0.5);
      expect(view.target[2]).toBeCloseTo(5);
      expect(view.position[2]).toBeCloseTo(5);
      const distance = view.position[0] - view.target[0] - 0.15;
      const halfHeight = distance * Math.tan(view.fovDegrees * Math.PI / 360) / (view.zoom ?? 1);
      expect(halfHeight * aspect).toBeCloseTo(1.25);
      expect(halfHeight).toBeGreaterThan(0.5);
    } finally {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });

  it.each([0, Math.PI / 2, -Math.PI / 2, Math.PI, -Math.PI])(
    "정면을 %s 라디안 보정해도 지정석과 첫 카메라 방향을 지키고 회전한 긴 모델을 담는다", yawOffsetRadians => {
      const root = new Mesh(new BoxGeometry(0.5, 1, 4), new MeshBasicMaterial());
      root.position.set(-3, 2.5, 8);
      const cameras: StudioStageInitialCamera[] = [];
      try {
        const [plan] = planFile({
          source: "user-file", classification: "prop", heightMeters: 1, position: [3, 0.25, 5],
          rotationYRadians: Math.PI / 2, yawOffsetRadians,
        });
        const [model] = createStudioBg3dImportedInstances("model", 0, [1, 1, 1], { root, normalizationScale: 1, joints: [] },
          "floor", plan, camera => cameras.push(camera));
        expect(model.rotation[1]).toBeCloseTo(Math.PI / 2 + yawOffsetRadians);
        const foot = new Vector3(-3, 2, 8).applyAxisAngle(new Vector3(0, 1, 0), model.rotation[1])
          .add(new Vector3(...model.position));
        expect(foot.distanceTo(new Vector3(3, 0.25, 5))).toBeLessThan(0.00001);
        expect(cameras).toHaveLength(1);
        const view = fitStudioStageInitialCamera(cameras[0], 0.5);
        if (!view) throw new Error("보정한 모델의 첫 구도를 찾지 못했습니다.");
        expect(view.target[0]).toBeCloseTo(3);
        expect(view.target[1]).toBeCloseTo(0.75);
        expect(view.target[2]).toBeCloseTo(5);
        expect(view.position[2]).toBeCloseTo(5);
        const sideways = Math.abs(yawOffsetRadians) === Math.PI / 2;
        const near = view.position[0] - 3 - (sideways ? 0.25 : 2);
        const halfWidth = near * Math.tan(view.fovDegrees * Math.PI / 360) * 0.5 / (view.zoom ?? 1);
        expect(halfWidth).toBeCloseTo((sideways ? 4 : 0.5) * 0.625);
      } finally {
        root.geometry.dispose();
        root.material.dispose();
      }
    },
  );

  it("측면 구도에서 90도 돌린 소품과 배경은 각각 실제 폭과 깊이만큼 주연을 피한다", () => {
    const root = new Mesh(new BoxGeometry(0.5, 1, 4), new MeshBasicMaterial());
    root.position.set(2, 1.5, -4);
    try {
      const prop = measurePlacedFile(root, { ...prepare("prop", "user-file", 1).request, yawOffsetRadians: Math.PI / 2 });
      const halfDepth = 0.25 * Math.cos(0.45) + 0.35 * Math.sin(0.45);
      const gap = -3 - halfDepth - prop.max.z;
      expect(gap).toBeGreaterThanOrEqual(0.08);
      expect(gap).toBeLessThan(0.09);
      expect(prop.max.z - prop.min.z).toBeCloseTo(4);
      expect(prop.getCenter(new Vector3()).x).toBeCloseTo(2);
      const set = measurePlacedFile(root, { ...prepare("set", "studio-generated", 1).request, yawOffsetRadians: -Math.PI / 2 });
      const halfWidth = 0.35 * Math.cos(0.45) + 0.25 * Math.sin(0.45);
      expect(set.max.x).toBeCloseTo(2 - halfWidth - 0.08);
      expect(set.max.x - set.min.x).toBeCloseTo(0.5);
      expect(set.min.y).toBeCloseTo(0);
      expect(lead.stageTransform).toEqual({ position: [2, 0, -3], rotationY: 0.45 });
      expect(side.position).toEqual([10, 2, -3]);
      expect(root.position.toArray()).toEqual([2, 1.5, -4]);
    } finally {
      root.geometry.dispose();
      root.material.dispose();
    }
  });

  it("장면이 정해 준 방향에 보정 각도를 더하고 1cm 소품의 바닥과 높이를 지킨다", () => {
    const root = new Mesh(new BoxGeometry(1, 2, 3), new MeshBasicMaterial());
    root.position.set(-1, 4, 2);
    const { request } = prepare("prop", "user-file", 0.01);
    const stageLayout = { ...request.stageLayout, rotationYRadians: 0.4 };
    const rotated = { ...request, stageLayout, yawOffsetRadians: -Math.PI / 2 };
    try {
      const [model] = createStudioBg3dImportedInstances("tiny", 1, [1, 1, 1],
        { root, normalizationScale: 1, joints: [] }, "floor", planFile(rotated)[0]);
      expect(model.rotation[1]).toBeCloseTo(0.4 - Math.PI / 2);
      expect(stageLayout.rotationYRadians).toBe(0.4);
      const bounds = measurePlacedFile(root, rotated);
      expect(bounds.min.y).toBeCloseTo(0, 6);
      expect(bounds.max.y).toBeCloseTo(0.01, 6);
    } finally {
      root.geometry.dispose();
      root.material.dispose();
    }
  });

  it.each(["studio-generated", "user-file"] as const)("%s의 실제 크기를 반영해 배경은 주연 뒤, 소품은 옆에 놓는다", source => {
    // GLB 원점과 바닥 중심이 다른 모델을 측면에서 본다. 기존 모델 수에 따른 임의 이동은 없어야 한다.
    const root = new Group();
    const mesh = new Mesh(new BoxGeometry(4, 2, 0.6), new MeshBasicMaterial());
    mesh.position.set(2, 1.5, -4);
    root.add(mesh);
    function place(role: "set" | "prop", height: number, count: number) {
      const { request } = prepare(role, source, height);
      const bounds = measurePlacedFile(root, request, count);
      expect(bounds.min.y).toBeCloseTo(0);
      expect(bounds.max.y).toBeCloseTo(height);
      return bounds;
    }
    try {
      const set = place("set", 3, 0);
      expect(set.getCenter(new Vector3()).z).toBeCloseTo(-3);
      const halfWidth = 0.35 * Math.cos(0.45) + 0.25 * Math.sin(0.45);
      expect(set.max.x).toBeCloseTo(2 - halfWidth - 0.08);
      const prop = place("prop", 0.4, 4);
      expect(prop.getCenter(new Vector3()).x).toBeCloseTo(2);
      expect(prop.max.z).toBeLessThanOrEqual(-3 - 0.25 - 0.079);
      expect(lead.stageTransform).toEqual({ position: [2, 0, -3], rotationY: 0.45 });
      expect(side.position).toEqual([10, 2, -3]);
      expect(root.position.toArray()).toEqual([0, 0, 0]);
    } finally {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });

  it("측면에서 두 번째 배역은 주연의 앞뒤가 아닌 화면 옆 빈자리에 선다", () => {
    const mark = findStageActorSpace(host, 1.7);
    const root = new Mesh(new BoxGeometry(0.6, 1.7, 0.4), new MeshBasicMaterial());
    try {
      const [actor] = createStudioBg3dImportedInstances("guest", 1, [1, 1, 1], { root, joints: [], normalizationScale: 1 },
        "floor", { ...mark, classification: "character", source: "user-file", heightMeters: 1.7 });
      expect(actor.position[0]).toBeCloseTo(2);
      expect(actor.position[2]).toBeLessThan(-3.6);
      expect(actor.rotation[1]).toBeCloseTo(Math.PI / 2);
    } finally {
      root.geometry.dispose();
      root.material.dispose();
    }
  });

  it("모델을 읽는 동안의 위치 변경은 반영하지 않고 명시적 좌표·회전과 자동 배치를 섞지 않는다", () => {
    const { request, plan } = prepare("set", "user-file", 3);
    const [snapshot] = plan(request);
    expect(snapshot?.stageLayout).toEqual(request.stageLayout);
    expect(snapshot?.stageLayout?.obstacles[0]).not.toBe(request.stageLayout.obstacles[0]);
    for (const conflict of [{ position: [1, 0, 0] as const }, { rotationYRadians: 0 }, { classification: "character" as const }]) {
      expect(() => plan({ ...request, ...conflict })).toThrow(StudioBg3dModelMetricPolicyError);
    }
  });

  it("외부 GLB 한 건에만 90도 단위의 정면 보정을 허용하고 생략한 값은 추가하지 않는다", () => {
    const { request, plan } = prepare("prop", "user-file", 0.01);
    expect(plan(request)[0]).not.toHaveProperty("yawOffsetRadians");
    for (const yawOffsetRadians of [NaN, Infinity, -Infinity, Math.PI / 4, -Math.PI / 3, 2 * Math.PI]) {
      expect(() => plan({ ...request, yawOffsetRadians })).toThrow(StudioBg3dModelMetricPolicyError);
    }
    const rotated = { ...request, yawOffsetRadians: Math.PI / 2 };
    expect(() => snapshotStudioBg3dImportPlacements([rotated], ["obj"])).toThrow(StudioBg3dModelMetricPolicyError);
    expect(() => snapshotStudioBg3dImportPlacements([rotated, rotated], ["glb", "glb"])).toThrow(StudioBg3dModelMetricPolicyError);
    expect(() => plan({ classification: "prop", heightMeters: 1, yawOffsetRadians: 0 })).toThrow(StudioBg3dModelMetricPolicyError);
  });

  it.each(["studio-generated", "user-file"] as const)("%s 소품은 카메라 뒤의 벽을 무시하고, 앞쪽 여백이 부족하면 옆으로 옮긴다", source => {
    const wall = new Mesh(new BoxGeometry(3, 3, 1), new MeshBasicMaterial());
    const prop = new Mesh(new BoxGeometry(0.4, 0.4, 0.4), new MeshBasicMaterial());
    const place = (z: number) => {
      wall.position.set(0, 1.5, z);
      const scene = wallScene(wall);
      const actor = { ...lead, stageTransform: { position: [0, 0, 0], rotationY: 0 } } as const;
      const stageLayout = readStageImportLayout({ ...scene, sharedCharacters: [actor] }, "prop");
      const bounds = measurePlacedFile(prop, { classification: "prop", source, stageLayout, heightMeters: 0.4 });
      expect(scene.viewportApiRef.current.readView().position).toEqual([0, 1, 5]);
      expect(wall.position.toArray()).toEqual([0, 1.5, z]);
      expect(bounds.max.z).toBeLessThan(5 - 0.35);
      return bounds;
    };
    try {
      const behind = place(7);
      expect(behind.min.x).toBeCloseTo(0.43);
      expect(behind.getCenter(new Vector3()).z).toBeCloseTo(0);
      expect(findStageActorSpace(wallScene(wall), 1.7)?.stageLayout?.obstacles).toEqual([]);
      // 벽 앞면 4.3 m에서 40 cm 소품은 카메라 앞 절단면(4.65 m)을 넘는다.
      const near = place(3.8);
      expect(near.min.x).toBeGreaterThanOrEqual(1.5 + 0.079);
      expect(near.getCenter(new Vector3()).z).toBeCloseTo(0);
      // 여유가 있는 벽은 기존처럼 그 앞을 쓴다.
      expect(place(1).min.z).toBeCloseTo(1.58);
    } finally {
      wall.geometry.dispose();
      wall.material.dispose();
      prop.geometry.dispose();
      prop.material.dispose();
    }
  });

  it.each(["studio-generated", "user-file"] as const)("%s 인물의 실제 깊이를 반영해 측면 배경 앞에 접지하고 숨긴 벽은 무시한다", source => {
    const set = new Mesh(new BoxGeometry(0.8, 3, 6), new MeshBasicMaterial());
    set.position.set(2, 1.5, -3);
    const reopened = { ...wallScene(set), viewportApiRef: host.viewportApiRef };
    const [model] = reopened.customModels;
    const actor = new Mesh(new BoxGeometry(0.3, 0.85, 0.6), new MeshBasicMaterial());
    actor.position.set(1.2, 0.4, -0.2);
    try {
      const mark = findStageActorSpace(reopened, 1.7);
      // 2배로 확대하면 앞뒤 길이가 1.2 m가 된다. 고정 반지름 32 cm로는 벽에 28 cm 파묻힌다.
      const bounds = measurePlacedFile(actor, { ...mark, classification: "character", source, heightMeters: 1.7 });
      expect(bounds.min.x).toBeCloseTo(2.4 + 0.08);
      expect(bounds.max.x - bounds.min.x).toBeCloseTo(1.2);
      expect(bounds.min.y).toBeCloseTo(0);
      expect(bounds.max.y).toBeCloseTo(1.7);
      expect(bounds.getCenter(new Vector3()).z).toBeCloseTo(-3);
      expect(findStageActorSpace({ ...reopened, customModels: [{ ...model, visible: false }] }, 1.7)?.stageLayout?.obstacles)
        .toEqual([]);
      expect(set.position.toArray()).toEqual([2, 1.5, -3]);
      expect(actor.position.toArray()).toEqual([1.2, 0.4, -0.2]);
    } finally {
      set.geometry.dispose();
      set.material.dispose();
      actor.geometry.dispose();
      actor.material.dispose();
    }
  });

  it("이미 서 있는 주연 옆에서 카메라를 향해 돌아선 배역의 넓은 팔도 배경에 닿지 않는다", () => {
    const wall = new Mesh(new BoxGeometry(6, 3, 0.8), new MeshBasicMaterial());
    wall.position.set(1.15, 1.5, 0);
    const actor = new Mesh(new BoxGeometry(1.8, 1.7, 0.4), new MeshBasicMaterial());
    const main = { ...lead, stageTransform: { position: [0, 0, 0], rotationY: 0 } } as const;
    const scene = { ...wallScene(wall), sharedCharacters: [main] };
    try {
      const mark = findStageActorSpace(scene, 1.7);
      const bounds = measurePlacedFile(actor, { ...mark, classification: "character", source: "user-file", heightMeters: 1.7 });
      expect(bounds.max.z - bounds.min.z).toBeGreaterThan(0.6);
      expect(bounds.min.z).toBeCloseTo(0.4 + 0.08);
      expect(bounds.min.x).toBeGreaterThanOrEqual(0.35 + 0.079);
      expect(main.stageTransform.position).toEqual([0, 0, 0]);
    } finally {
      wall.geometry.dispose();
      wall.material.dispose();
      actor.geometry.dispose();
      actor.material.dispose();
    }
  });
});
