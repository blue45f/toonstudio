// @vitest-environment jsdom
import { createRoot, extend, getRootState } from "@react-three/fiber";
import { act } from "@testing-library/react";
import { StrictMode } from "react";
import {
  Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Scene, Vector3,
} from "three";
import { expect, it } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { StudioStageModelContacts } from "./StudioStageModelContacts";
import { hideStudioBg3dCaptureExcludedObjects, hideStudioBg3dDepthExcludedObjects } from "./studio-bg3d-capture-exclusion";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { createStudioBg3dThreeSixPassSceneGuard } from "./studio-bg3d-three-six-pass-scene-current";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";

extend({ InstancedMesh, PlaneGeometry, MeshBasicMaterial });

it("StrictMode에서 발밑만 그린다. 배경·손 소품을 빼고 컬러 패스에서만 유지한다", async () => {
  const canvas = document.createElement("canvas"), scene = new Scene();
  const root = createRoot(canvas), noop = () => undefined;
  const gl = {
    domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop, dispose: noop, forceContextLoss: noop,
    xr: { addEventListener: noop, removeEventListener: noop, isPresenting: false },
  };
  await root.configure({ gl, scene, size: { width: 320, height: 180, top: 0, left: 0 }, frameloop: "never", dpr: 1 });
  const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === "classroom_art_studio.glb");
  if (!asset) throw new Error("미술실이 없습니다.");
  const floor = new Mesh(new BoxGeometry(5, 0.12, 5));
  floor.position.y = 0.06;
  const room = new Group().add(floor), actor = new Group(), cup = new Group();
  room.updateMatrixWorld(true);
  rememberStageModelFootprint(room, new Box3(new Vector3(-3, 0, -3), new Vector3(3, 4, 3)), room);
  for (const item of [actor, cup]) {
    rememberStageModelFootprint(item, new Box3(new Vector3(-0.2, 0, -0.2), new Vector3(0.2, 1.7, 0.2)));
    item.position.y = 0.12;
  }
  const models: BgCustomModelInstance[] = ["room", "actor", "cup"].map(id => ({
    id, modelId: id === "room" ? asset.id : id, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
    ...(id === "cup" ? { parentId: "actor" } : {}),
  }));
  const objects = { current: new Map([["room", room], ["actor", actor], ["cup", cup]]) };
  const classes = new Map([[asset.id, "prop"], ["actor", "character"], ["cup", "prop"]]);
  const render = async (visible = ["room", "actor", "cup"]) => {
    let store: ReturnType<typeof root.render>;
    await act(async () => {
      store = root.render(<StrictMode><StudioStageModelContacts models={models} objects={objects}
        visibleIds={new Set(visible)} softOnly classes={classes} stagePlane={false} /></StrictMode>);
    });
    store!.getState().advance(performance.now(), false);
    const mesh = scene.children.find(item => item instanceof InstancedMesh);
    if (!(mesh instanceof InstancedMesh)) throw new Error("접촉 그림자가 없습니다.");
    return mesh;
  };

  try {
    const mesh = await render();
    expect(mesh.count).toBe(1);
    const matrix = new Matrix4();
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[13]).toBeCloseTo(0.122);
    expect(new Raycaster(new Vector3(0, 1, 0), new Vector3(0, -1, 0)).intersectObject(mesh)).toEqual([]);
    const restoreColor = hideStudioBg3dCaptureExcludedObjects(scene);
    expect(mesh.visible).toBe(true);
    const restoreDepth = hideStudioBg3dDepthExcludedObjects(scene);
    expect(mesh.visible).toBe(false);
    restoreDepth();
    restoreColor();
    expect(mesh.visible).toBe(true);
    const state = getRootState(mesh);
    if (!state) throw new Error("장면의 렌더 상태가 없습니다.");
    const guard = () => createStudioBg3dThreeSixPassSceneGuard(scene, state.gl, "원고 분할");
    const initial = guard();
    state.advance(performance.now(), false);
    expect(initial).not.toThrow();

    actor.position.x += 0.25;
    state.advance(performance.now(), false);
    expect(initial).toThrow(/장면이 변경/);
    const moved = guard();
    actor.scale.setScalar(1.5);
    state.advance(performance.now(), false);
    expect(moved).toThrow(/장면이 변경/);

    const scaled = guard();
    const version = mesh.instanceMatrix.version;
    expect((await render(["room", "cup"])).count).toBe(0);
    expect(mesh.instanceMatrix.version).toBe(version);
    expect(scaled).toThrow(/장면이 변경/);
    const hidden = guard();
    expect((await render(["actor", "cup"])).count).toBe(0);
    expect(hidden).not.toThrow();
    expect((await render()).count).toBe(1);
    expect(hidden).toThrow(/장면이 변경/);
    actor.position.y += 0.25;
    expect((await render()).count).toBe(0);
    await act(async () => { root.render(null); });
    actor.position.y -= 0.25;
    expect((await render()).count).toBe(1);
  } finally { await act(async () => { root.unmount(); }); }
});
