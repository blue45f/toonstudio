import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Raycaster, Texture, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { createStageActorRaycast } from "./studio-bg3d-actor-picking";
import {
  applyShadowPreservingWallCutaway,
  BG3D_CUTAWAY_NODE_NAMES,
  classifyBg3dCutawayWallRole,
  createBg3dWallCutawayRuntime,
  evaluateCameraWallCutaway,
  indexBg3dCutawayTargets,
  inferUnlabeledCutawayWallRole,
  type Bg3dCutawayMaterialLike,
  type Bg3dCutawayObjectLike,
} from "./studio-bg3d-wall-cutaway-runtime";

describe("가려진 벽 너머의 인물과 소품 선택", () => {
  const room = { center: [0, 1.5, 0] as const, size: [6, 3, 6] as const };
  const camera = { position: [0, 1.5, 6] as const, target: [0, 1.5, 0] as const };

  function scene() {
    const root = new Group(), wall = new Group(), actor = new Group(), hips = new Group();
    wall.name = "BG_Wall_South";
    const panel = new Mesh(new BoxGeometry(6, 3, 0.1), new MeshStandardMaterial());
    panel.position.set(0, 1.5, 3);
    wall.add(panel);
    hips.position.y = 1.5;
    actor.add(hips);
    actor.raycast = createStageActorRaycast(bone => bone === "hips" ? hips : null, actor);
    const prop = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshStandardMaterial());
    prop.position.set(0.55, 1.5, 0);
    root.add(wall, actor, prop);
    const ray = new Raycaster(new Vector3(...camera.position), new Vector3(0, 0, -1));
    ray.layers.enableAll();
    const pick = (x = 0) => {
      root.updateMatrixWorld(true);
      ray.ray.origin.x = x;
      return ray.intersectObject(root)[0]?.object;
    };
    const dispose = () => {
      for (const mesh of [panel, prop]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    };
    return { root, wall, panel, actor, prop, pick, dispose };
  }

  it.each(["shadow-preserving-material", "shadow-only-layer", "visibility-only"] as const)(
    "%s 방식에서 앞벽 아래의 메시를 통과하고 벽을 다시 보이면 원래 선택 순서를 복구한다", renderMode => {
      const { root, panel, actor, prop, pick, dispose } = scene();
      const runtime = createBg3dWallCutawayRuntime(root, indexBg3dCutawayTargets(root));
      try {
        expect(pick()).toBe(panel);
        expect(Object.hasOwn(panel, "raycast")).toBe(false);
        for (let frame = 0; frame < 2; frame++) {
          expect(runtime.update(camera, room, { renderMode }).evaluation.hiddenWalls).toContain("south");
          expect(pick()).toBe(actor);
          expect(pick(0.55)).toBe(prop);
        }
        runtime.update(camera, room, { lockedVisibleWalls: ["south"] });
        expect(pick()).toBe(panel);
        expect(Object.hasOwn(panel, "raycast")).toBe(false);
      } finally { runtime.restoreAll(); dispose(); }
    },
  );

  it.each([true, false])("미리보기와 출력이 겹치면 마지막 해제 때 기존 선택 함수를 복원한다 (미리보기 먼저 %s)", previewFirst => {
    const { root, panel, actor, pick, dispose } = scene();
    const material = panel.material;
    const custom = vi.fn(panel.raycast.bind(panel));
    panel.raycast = custom;
    const preview = createBg3dWallCutawayRuntime(root);
    preview.update(camera, room);
    const disposeShadow = vi.spyOn(panel.material, "dispose");
    const output = createBg3dWallCutawayRuntime(root);
    const [first, last] = previewFirst ? [preview, output] : [output, preview];
    try {
      output.update(camera, room, { renderMode: "shadow-only-layer" });
      first.restoreAll();
      first.restoreAll();
      expect(panel.layers.mask).toBe(previewFirst ? 1 << 2 : 1);
      expect(panel.castShadow).toBe(true);
      expect(pick()).toBe(actor);
      expect(custom).not.toHaveBeenCalled();
      last.restoreAll();
      expect(panel.raycast).toBe(custom);
      expect(panel.layers.mask).toBe(1);
      expect(panel.material).toBe(material);
      expect(panel.castShadow).toBe(false);
      expect(disposeShadow).toHaveBeenCalledTimes(1);
      expect(pick()).toBe(panel);
      expect(custom).toHaveBeenCalledTimes(1);
    } finally { preview.restoreAll(); output.restoreAll(); dispose(); }
  });

  it.each([true, false])("숨김 중 교체한 선택 함수를 보존한다 (다음 프레임 처리 %s)", renderAgain => {
    const { root, panel, actor, pick, dispose } = scene();
    const runtime = createBg3dWallCutawayRuntime(root);
    const next = vi.fn(panel.raycast.bind(panel));
    try {
      runtime.update(camera, room);
      panel.raycast = next;
      if (renderAgain) {
        runtime.update(camera, room);
        expect(pick()).toBe(actor);
        expect(next).not.toHaveBeenCalled();
      }
      runtime.restoreAll();
      expect(panel.raycast).toBe(next);
      expect(pick()).toBe(panel);
    } finally { runtime.restoreAll(); dispose(); }
  });

  it("다시 색인할 때 분리된 벽을 복구하고 교체한 벽에만 숨김을 적용한다", () => {
    const { root, wall, panel, actor, pick, dispose } = scene();
    const replacement = panel.clone();
    try {
      applyShadowPreservingWallCutaway(root, camera, room);
      wall.remove(panel).add(replacement);
      applyShadowPreservingWallCutaway(root, camera, room);
      const disposeShadow = vi.spyOn(replacement.material, "dispose");
      expect(Object.hasOwn(panel, "raycast")).toBe(false);
      expect(panel.material.colorWrite).toBe(true);
      expect(pick()).toBe(actor);
      applyShadowPreservingWallCutaway(root, camera, room, { enabled: false });
      expect(pick()).toBe(replacement);
      expect(disposeShadow).toHaveBeenCalledTimes(1);
    } finally { dispose(); }
  });
});

it("경계가 제공된 경우 형상이 다른 장식과 잘못된 상자를 위치만으로 숨기지 않는다", () => {
  const room = { center: [0, 1.5, 0] as const, size: [6, 3, 6] as const };
  for (const boundingBox of [
    { min: [-3, 2.75, -1.38], max: [3, 3.1, 1.38] },
    { min: [-5, 3.96, -0.32], max: [5, 4.04, 0.32] },
    { min: [2.9, 0, -0.08], max: [3.1, 3, 0.08] },
    { min: [0], max: [3] },
    { min: [-3, 2.8, -3], max: [Number.NaN, 3, 3] },
    { min: [3, 2.8, 3], max: [-3, 3, -3] },
  ]) {
    expect(inferUnlabeledCutawayWallRole({
      name: "장식", position: { x: 3, y: 3, z: 0 }, userData: { boundingBox },
    }, room)).toBeNull();
  }
});

it("천장과 높이가 같은 가구와 하위 장식은 배제하고 내부에 지정한 벽만 찾는다", () => {
  const room = { center: [0, 1.5, 0] as const, size: [6, 3, 6] as const };
  const furniture = new Group();
  furniture.name = "BG_Furniture_Hero";
  furniture.userData = { extras: { toonstudio_wall_id: "none" } };
  const ornament = new Mesh();
  ornament.position.y = 2.91;
  const canopy = new Mesh();
  canopy.position.y = 2.91;
  canopy.name = "BG_Ceiling";
  canopy.userData = { wallId: "none" };
  const wall = new Mesh();
  wall.name = "BG_Wall_North";
  furniture.add(ornament, canopy, wall);
  expect(classifyBg3dCutawayWallRole(canopy)).toBeNull();
  expect(inferUnlabeledCutawayWallRole(canopy, room)).toBeNull();
  expect(inferUnlabeledCutawayWallRole(ornament, room)).toBe("ceiling");
  expect(indexBg3dCutawayTargets(furniture, { includeUnlabeledWalls: true, room }))
    .toEqual([{ role: "north", object: wall }]);
});

describe("여러 벽과 바닥이 같은 재질을 쓰는 실내", () => {
  const room = { center: [0, 1.5, 0] as const, size: [9.6, 3, 9.2] as const };
  const camera = { position: [-3.26, 1.52, -0.76] as const, target: [4.57, 1.32, -0.77] as const };
  const config = { enabled: false, forcedHiddenWalls: ["west"] as const, preserveExteriorShadows: true };

  it.each([true, false])("서벽 뒤의 칠판과 바닥은 순서에 상관없이 그린다 (서벽 먼저 %s)", westFirst => {
    const texture = new Texture();
    const trim = new MeshStandardMaterial({ map: texture });
    const floor = new Mesh(undefined, trim), east = new Mesh(undefined, trim), west = new Mesh(undefined, trim);
    [floor.name, east.name, west.name] = ["BG_Floor", "BG_Wall_East", "BG_Wall_West"];
    const root = new Group();
    root.add(floor, ...(westFirst ? [west, east] : [east, west]));
    const runtime = createBg3dWallCutawayRuntime(root);
    const sharedVersion = trim.version;
    const disposeOriginal = vi.spyOn(trim, "dispose");
    const disposeAtlas = vi.spyOn(texture, "dispose");
    runtime.update(camera, room, config);
    const shadow = west.material;
    expect(shadow).not.toBe(trim);
    expect(shadow.map).toBe(trim.map);
    expect(shadow.colorWrite).toBe(false);
    expect(shadow.depthWrite).toBe(false);
    expect(west.castShadow).toBe(true);
    const disposeShadow = vi.spyOn(shadow, "dispose");
    runtime.update(camera, room, config);
    expect(west.material).toBe(shadow);
    for (const mesh of [floor, east]) {
      expect(mesh.material).toBe(trim);
      expect(mesh.material.colorWrite).toBe(true);
      expect(mesh.material.depthWrite).toBe(true);
    }
    expect(trim.version).toBe(sharedVersion);
    runtime.update(camera, room, { enabled: false, forcedHiddenWalls: ["east"] });
    expect(west.material).toBe(trim);
    expect(east.material.colorWrite).toBe(false);
    runtime.restoreAll();
    runtime.restoreAll();
    expect(east.material).toBe(trim);
    expect(disposeShadow).toHaveBeenCalledTimes(1);
    expect(disposeOriginal).not.toHaveBeenCalled();
    expect(disposeAtlas).not.toHaveBeenCalled();
    trim.map?.dispose();
    trim.dispose();
    for (const node of [floor, east, west]) node.geometry.dispose();
  });

  it("재질 배열을 원래대로 돌리고 숨김 중 사용자가 새로 지정한 재질을 덮어쓰지 않는다", () => {
    const atlas = new MeshStandardMaterial();
    const paint = new MeshStandardMaterial({ depthWrite: false });
    const source = [atlas, paint];
    const west = new Mesh(undefined, source);
    west.name = "BG_Wall_West";
    const runtime = createBg3dWallCutawayRuntime(west);
    runtime.update(camera, room, config);
    expect(west.material).not.toBe(source);
    expect(west.material.every(material => !material.colorWrite && !material.depthWrite)).toBe(true);
    expect(atlas.colorWrite).toBe(true);
    expect(paint.depthWrite).toBe(false);
    runtime.update(camera, room, { ...config, renderMode: "visibility-only" });
    expect(west.material).toBe(source);
    runtime.update(camera, room, config);
    const custom = [paint, atlas];
    west.material = custom;
    runtime.restoreAll();
    expect(west.material).toBe(custom);
    west.geometry.dispose();
    atlas.dispose();
    paint.dispose();
  });
});

function createMockMesh(name: string, userData?: Record<string, unknown>): Bg3dCutawayObjectLike & {
  material: Bg3dCutawayMaterialLike;
  layers: { mask: number; set: (channel: number) => void };
} {
  const material: Bg3dCutawayMaterialLike = { colorWrite: true, depthWrite: true, needsUpdate: false };
  const layers = {
    mask: 1,
    set(channel: number) {
      this.mask = 1 << channel;
    },
  };
  return {
    name,
    visible: true,
    castShadow: true,
    receiveShadow: true,
    isMesh: true,
    material,
    layers,
    ...(userData ? { userData } : {}),
  };
}

function createCanonicalRoomScene() {
  const floor = createMockMesh(BG3D_CUTAWAY_NODE_NAMES.floor);
  const northWindowFrame = createMockMesh("WindowFrame_North_01");
  const north = {
    ...createMockMesh(BG3D_CUTAWAY_NODE_NAMES.north),
    children: [northWindowFrame],
  };
  const southTrim = createMockMesh("Baseboard_South_01");
  const south = {
    ...createMockMesh(BG3D_CUTAWAY_NODE_NAMES.south),
    children: [southTrim],
  };
  const west = createMockMesh(BG3D_CUTAWAY_NODE_NAMES.west);
  const east = createMockMesh(BG3D_CUTAWAY_NODE_NAMES.east);
  const ceiling = createMockMesh(BG3D_CUTAWAY_NODE_NAMES.ceiling);
  const furniture = createMockMesh(BG3D_CUTAWAY_NODE_NAMES.furnitureHero);
  const props = createMockMesh(BG3D_CUTAWAY_NODE_NAMES.propsClutter);

  const root: Bg3dCutawayObjectLike = {
    name: "BG_Root_kr_modern_apartment_living",
    visible: true,
    children: [floor, north, south, west, east, ceiling, furniture, props],
  };

  return { root, floor, north, northWindowFrame, south, southTrim, west, east, ceiling, furniture, props };
}

describe("studio-bg3d-wall-cutaway-runtime", () => {
  it("classifies canonical 8-node names, userData metadata, and Korean wall names", () => {
    expect(classifyBg3dCutawayWallRole({ name: "BG_Wall_North" })).toBe("north");
    expect(classifyBg3dCutawayWallRole({ name: "BG_Wall_South" })).toBe("south");
    expect(classifyBg3dCutawayWallRole({ name: "BG_Wall_West" })).toBe("west");
    expect(classifyBg3dCutawayWallRole({ name: "BG_Wall_East" })).toBe("east");
    expect(classifyBg3dCutawayWallRole({ name: "BG_Ceiling" })).toBe("ceiling");
    expect(classifyBg3dCutawayWallRole({ name: "BG_Ceiling_Fixtures" })).toBe("ceiling");
    expect(classifyBg3dCutawayWallRole({ name: "BG_Floor" })).toBe("floor");
    expect(classifyBg3dCutawayWallRole({ name: "BG_Cutaway_Front" })).toBe("south");
    expect(classifyBg3dCutawayWallRole({ name: "CustomMesh", userData: { toonstudio_wall_id: "east" } })).toBe("east");
    expect(classifyBg3dCutawayWallRole({ name: "앞벽 벽체" })).toBe("south");
    expect(classifyBg3dCutawayWallRole({ name: "BG_Furniture_Hero" })).toBeNull();
  });

  it("propagates wall ownership from parent wall nodes to child trim/window meshes", () => {
    const scene = createCanonicalRoomScene();
    const indexed = indexBg3dCutawayTargets(scene.root);
    const rolesByName = new Map(indexed.map((entry) => [entry.object.name, entry.role]));

    expect(rolesByName.get("BG_Wall_North")).toBe("north");
    expect(rolesByName.get("WindowFrame_North_01")).toBe("north");
    expect(rolesByName.get("Baseboard_South_01")).toBe("south");
    expect(rolesByName.has("BG_Floor")).toBe(false);
    expect(rolesByName.has("BG_Furniture_Hero")).toBe(false);
  });

  it("hides camera-blocking south wall & ceiling from camera while preserving exterior shadow casting", () => {
    const scene = createCanonicalRoomScene();
    const runtime = createBg3dWallCutawayRuntime(scene.root);

    const room = { center: [0, 1.4, 0] as const, size: [8, 2.8, 6] as const };
    const camera = { position: [0, 4.2, 6.5] as const, target: [0, 1.2, 0] as const };

    const result = runtime.update(camera, room, {
      enabled: true,
      preserveExteriorShadows: true,
      autoHideCeiling: true,
    });

    expect(result.evaluation.hiddenWalls).toContain("south");
    expect(result.evaluation.hiddenWalls).toContain("ceiling");
    expect(result.evaluation.hiddenWalls).not.toContain("north");
    expect(result.shadowCasterPreservedMeshCount).toBeGreaterThanOrEqual(3);

    // 남벽과 그 하위 몰딩: 카메라 출력(colorWrite/depthWrite)은 끄되 shadow cast는 유지
    expect(scene.south.visible).toBe(true);
    expect(scene.south.castShadow).toBe(true);
    expect(scene.south.receiveShadow).toBe(false);
    expect(scene.south.material.colorWrite).toBe(false);
    expect(scene.south.material.depthWrite).toBe(false);
    expect(scene.southTrim.material.colorWrite).toBe(false);
    expect(scene.southTrim.castShadow).toBe(true);

    // 북벽·가구·바닥은 정상 표시
    expect(scene.north.material.colorWrite).toBe(true);
    expect(scene.northWindowFrame.material.colorWrite).toBe(true);
    expect(scene.floor.material.colorWrite).toBe(true);
    expect(scene.furniture.material.colorWrite).toBe(true);

    // restoreAll 호출 시 모든 메시·재질 원복
    runtime.restoreAll();
    expect(scene.south.material.colorWrite).toBe(true);
    expect(scene.south.material.depthWrite).toBe(true);
    expect(scene.south.receiveShadow).toBe(true);
    expect(scene.ceiling.material.colorWrite).toBe(true);
  });

  it("supports shadow-only-layer mode for zero-overdraw camera layer separation", () => {
    const scene = createCanonicalRoomScene();
    const room = { center: [0, 1.5, 0] as const, size: [6, 3, 6] as const };
    const camera = { position: [5.5, 1.6, 0] as const, target: [0, 1.5, 0] as const };

    const res = applyShadowPreservingWallCutaway(scene.root, camera, room, {
      enabled: true,
      preserveExteriorShadows: true,
      renderMode: "shadow-only-layer",
      shadowOnlyLayer: 4,
    });

    expect(res.evaluation.hiddenWalls).toContain("east");
    expect(scene.east.layers.mask).toBe(1 << 4);
    expect(scene.east.castShadow).toBe(true);
    expect(scene.west.layers.mask).toBe(1);
  });

  it("respects manual lockedVisibleWalls and forcedHiddenWalls overrides", () => {
    const evalResult = evaluateCameraWallCutaway({
      camera: { position: [0, 1.5, 6] as const, target: [0, 1.5, 0] as const },
      room: { center: [0, 1.5, 0] as const, size: [6, 3, 6] as const },
      config: {
        enabled: true,
        preserveExteriorShadows: true,
        lockedVisibleWalls: ["south"],
        forcedHiddenWalls: ["west"],
      },
    });

    expect(evalResult.hiddenWalls).not.toContain("south");
    expect(evalResult.hiddenWalls).toContain("west");
  });
});
