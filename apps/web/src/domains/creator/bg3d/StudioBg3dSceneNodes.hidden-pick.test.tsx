// @vitest-environment jsdom
// 숨긴(visible:false) 도형은 클릭을 받지 않는다.
//
// 배경: three 의 Raycaster 는 visible 을 보지 않아, 자동 단면이나 눈 아이콘으로 숨긴 앞벽이 그대로 클릭을
// 가로챘다 — 보이는 책상을 눌러도 보이지 않는 벽이 선택됐다. 실제 BgPrimitiveMesh 를 R3F 에 올리고
// 포인터 이벤트를 보내 어느 도형이 선택되는지 본다(WebGL 은 쓰지 않고 렌더러만 가짜로 둔다).

import { createRoot, events, extend } from "@react-three/fiber";
import { useLayoutEffect, type ComponentProps } from "react";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { BgCustomModelMesh, BgPrimitiveMesh } from "./StudioBg3dSceneNodes";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { applyBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { readStageVerticalExtent, stageContactFootprint } from "./studio-stage-model-contact";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { stageBodySeat, stageModelSoleY } from "./studio-stage-floor-contact";
import { WORKSHOP_CAST } from "./studio-stage-workshop";

import type { BgPrimitive } from "../workspace/background-3d-metadata";

extend(THREE as never);

const noop = () => undefined;

function fakeRenderer(canvas: HTMLCanvasElement): never {
  return {
    domElement: canvas,
    render: noop,
    setSize: noop,
    setPixelRatio: noop,
    setClearAlpha: noop,
    setClearColor: noop,
    getPixelRatio: () => 1,
    getSize: (target: { set: (width: number, height: number) => void }) => target.set(100, 100),
    dispose: noop,
    forceContextLoss: noop,
    compile: noop,
    setAnimationLoop: noop,
    shadowMap: { enabled: false, type: 0 },
    xr: { enabled: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop, isPresenting: false },
    capabilities: {},
    info: { autoReset: true, reset: noop },
    outputColorSpace: "srgb",
    toneMapping: 0,
  } as never;
}

function pointerEvent(type: string, x: number, y: number, buttons = 0): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons });
  Object.defineProperty(event, "offsetX", { value: x });
  Object.defineProperty(event, "offsetY", { value: y });
  Object.defineProperty(event, "pointerId", { value: 1 });
  return event;
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 60));

// 카메라(z=8)에서 화면 가운데를 보면 앞벽(z=3)이 책상(z=0)보다 가깝고, 둘 다 가운데에 걸친다.
const wall = (visible: boolean): BgPrimitive =>
  ({
    id: "wall",
    kind: "box",
    name: "앞벽 벽체",
    position: [0, 0, 3],
    rotation: [0, 0, 0],
    scale: [8, 6, 0.15],
    color: "#ffffff",
    visible,
  }) as BgPrimitive;
const desk = {
  id: "desk",
  kind: "box",
  name: "책상 상판",
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
  color: "#d9c9a3",
} as BgPrimitive;

type SurfaceTools = Partial<Pick<ComponentProps<typeof BgPrimitiveMesh>,
  "onSurfacePick" | "onSurfacePreview" | "onPaintPointer" | "onSelect">>;
type Model = Pick<ComponentProps<typeof BgCustomModelMesh>, "instance" | "cachedRoot" | "contentHash">;

/** 숨긴 물체가 다시 보이거나 포인터 도구가 바뀌면 해당 렌더의 커밋까지 기다린다. */
function SceneCommit({ onCommit }: { onCommit: () => void }) {
  useLayoutEffect(onCommit, [onCommit]);
  return null;
}

async function mountScene() {
  const canvas = document.createElement("canvas");
  document.body.appendChild(canvas);
  const root = createRoot(canvas);
  await root.configure({
    gl: fakeRenderer(canvas),
    size: { width: 100, height: 100, top: 0, left: 0 },
    events,
    frameloop: "never",
    dpr: 1,
    camera: { position: [0, 0, 8], fov: 50, near: 0.1, far: 100 },
  } as never);
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const pool = { get: () => ({ geometry, edges: new THREE.EdgesGeometry(geometry) }) };
  const selected: string[] = [];
  const groups = new Map<string, THREE.Object3D>();

  const registerRef = (id: string, group: THREE.Group | null) => {
    if (group) groups.set(id, group);
    else groups.delete(id);
  };
  const onSelect = (id: string) => selected.push(id);
  const onSurfacePick = () => false;
  async function render(prims: readonly BgPrimitive[], tools: SurfaceTools = {}, model?: Model, capturing = false) {
    let committed = false;
    root.render(
      <>
        <SceneCommit onCommit={() => { committed = true; }} />
        {model && (
          <BgCustomModelMesh
            {...model} {...tools} animations={[]} selected={false} capturing={capturing} targetFps={30} lodBias={1}
            onSelect={onSelect} onSurfacePick={onSurfacePick} registerRef={registerRef}
            registerAnimationTime={noop} registerRigBake={noop} onAnimationComplete={noop} onCloneStatus={noop}
          />
        )}
        {prims.map((prim) => (
          <BgPrimitiveMesh
            {...tools}
            key={prim.id}
            prim={prim}
            geometryPool={pool as never}
            lineArt={false}
            showEdges={false}
            selected={false}
            onSelect={tools.onSelect ?? onSelect}
            onSurfacePick={tools.onSurfacePick ?? onSurfacePick}
            registerRef={registerRef}
          />
        ))}
      </>,
    );
    await vi.waitFor(() => {
      expect(committed).toBe(true);
      if (model) expect(groups.get(model.instance.id)?.getObjectByProperty("isSkinnedMesh", true)).toBeDefined();
      for (const prim of prims) {
        if (prim.visible !== false) expect(groups.get(prim.id)?.getObjectByProperty("isMesh", true)).toBeDefined();
      }
    }, { timeout: 5_000 });
    // 렌더 루프를 돌리지 않으므로 월드 행렬을 직접 갱신해야 광선이 도형의 실제 위치에 닿는다.
    for (const group of groups.values()) {
      let top: THREE.Object3D = group;
      while (top.parent) top = top.parent;
      top.updateMatrixWorld(true);
    }
  }

  /** 화면 가운데를 눌러(포인터 다운 + 클릭) 선택된 id 를 돌려준다. */
  async function clickCenter(): Promise<readonly string[]> {
    selected.length = 0;
    canvas.dispatchEvent(pointerEvent("pointerdown", 50, 50));
    canvas.dispatchEvent(pointerEvent("click", 50, 50));
    await settle();
    return [...selected];
  }

  return {
    render,
    clickCenter,
    groups,
    pointer: (name: string, buttons = 0, x = 50) => canvas.dispatchEvent(pointerEvent(name, x, 50, buttons)),
    dispose: () => {
      root.unmount();
      canvas.remove();
    },
  };
}

describe("숨긴 도형은 클릭을 가로채지 않는다", () => {
  it("같은 도형에서 바꾼 도구만 UV와 클릭을 받고, 표면 선택이 처리한 클릭은 뒤 도형으로 새지 않는다", async () => {
    const scene = await mountScene();
    const visible = wall(true);
    const before = { onSelect: vi.fn(), onSurfacePick: vi.fn(() => false), onPaintPointer: vi.fn() };
    const after = { onSelect: vi.fn(), onSurfacePick: vi.fn(() => true), onPaintPointer: vi.fn() };
    try {
      await scene.render([visible, desk], before);
      await scene.render([visible, desk], after);
      scene.pointer("pointermove", 1);
      expect(after.onPaintPointer).toHaveBeenCalledExactlyOnceWith(
        "wall", expect.objectContaining({ uv: expect.any(THREE.Vector2) }), "move",
      );
      await scene.clickCenter();
      expect(after.onSurfacePick).toHaveBeenCalledExactlyOnceWith("wall", expect.objectContaining({ uv: expect.any(THREE.Vector2) }));
      expect(after.onSelect).not.toHaveBeenCalled();
      expect(before.onPaintPointer).not.toHaveBeenCalled();
      expect(before.onSurfacePick).not.toHaveBeenCalled();
      expect(before.onSelect).not.toHaveBeenCalled();
      await scene.render([wall(false), desk], { onSelect: after.onSelect });
      await scene.clickCenter();
      expect(after.onSelect).toHaveBeenCalledExactlyOnceWith("desk", false);
    } finally { scene.dispose(); }
  });

  it("대조군: 보이는 앞벽은 뒤의 책상보다 먼저 클릭을 받는다(이 시험의 클릭이 실제로 도달한다)", async () => {
    const scene = await mountScene();
    try {
      await scene.render([wall(true), desk]);
      expect(await scene.clickCenter()).toEqual(["wall"]);
    } finally {
      scene.dispose();
    }
  });

  it("숨긴 앞벽(visible:false) 뒤의 보이는 책상이 선택된다", async () => {
    const scene = await mountScene();
    try {
      await scene.render([wall(false), desk]);
      expect(await scene.clickCenter()).toEqual(["desk"]);
    } finally {
      scene.dispose();
    }
  });

  it("같은 도형을 숨겼다 되살리면 클릭 대상이 따라 바뀐다(핸들러가 붙었다 떨어진다)", async () => {
    const scene = await mountScene();
    try {
      await scene.render([wall(true), desk]);
      expect(await scene.clickCenter()).toEqual(["wall"]);
      await scene.render([wall(false), desk]);
      expect(await scene.clickCenter()).toEqual(["desk"]);
      await scene.render([wall(true), desk]);
      expect(await scene.clickCenter()).toEqual(["wall"]);
    } finally {
      scene.dispose();
    }
  });

  it("숨긴 도형만 있는 곳을 눌러도 아무것도 선택되지 않는다", async () => {
    const scene = await mountScene();
    try {
      await scene.render([wall(false)]);
      expect(await scene.clickCenter()).toEqual([]);
    } finally {
      scene.dispose();
    }
  });
});

it("공방 인물을 처음부터 앉힌 채 열어도 실제 밑창을 재고, 촬영 전환 시 같은 측정값을 유지한다", async () => {
  const entry = WORKSHOP_CAST[0];
  const { root } = await loadStageMesh(entry.assetUrl);
  const joints = collectStudioBg3dThreeJoints(root);
  expect(joints).toHaveLength(53);
  const standing = createBgCustomModelInstance(entry.id, 0, [1, 1, 1]);
  const pose = (id: string) => {
    const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === id);
    if (!preset) throw new Error("공방 인물의 자세가 없습니다.");
    return applyBgCustomModelPoseUpdate(standing, { enabled: true, weight: 1, joints: buildStagePoseJointOverrides(joints, preset) });
  };
  const seated = pose("chair-seated"), greeting = pose("dialogue-explain");
  const scene = await mountScene();
  const show = (instance: Model["instance"], capturing = false) => scene.render([], {}, { instance, cachedRoot: root, contentHash: "sha256:" + entry.sha256 }, capturing);
  try {
    await show(seated);
    const group = scene.groups.get(seated.id);
    if (!group) throw new Error("공방 인물의 배치 그룹이 없습니다.");
    const measure = () => {
      const bounds = new THREE.Box3().setFromObject(group, true);
      expect(readStageVerticalExtent(group)?.base.y).toBeCloseTo(bounds.min.y, 5);
      return bounds.min.y;
    };
    const seatedY = measure();
    expect(stageBodySeat(group)?.floorY).toBeCloseTo(seatedY, 4);
    const initial = stageContactFootprint(group);
    await show(seated, true);
    expect(stageContactFootprint(group)).toBe(initial);
    await show(seated);
    expect(stageContactFootprint(group)).toBe(initial);
    await show(greeting);
    expect(stageContactFootprint(group)).toBe(initial);
    expect(stageBodySeat(group)).toBeNull();
    expect(stageModelSoleY(group, false)).toBeCloseTo(new THREE.Box3().setFromObject(group, true).min.y, 4);
    await show(greeting, true);
    expect(measure()).toBeLessThan(seatedY - 0.15);
    const updated = stageContactFootprint(group);
    expect(updated).not.toBe(initial);
    await show(greeting);
    expect(stageContactFootprint(group)).toBe(updated);
    await show(standing);
    expect(stageContactFootprint(group)).not.toBe(updated);
    expect(measure()).toBeLessThan(seatedY - 0.15);
    await show(seated);
    expect(measure()).toBeCloseTo(seatedY, 5);
  } finally {
    scene.dispose();
  }
}, 20_000);

describe("카메라 회전과 표면 편집의 포인터 검사", () => {
  it.each(["도형", "시안"] as const)("%s에서 측정·페인트 중에만 포인터 이동으로 삼각형을 검사한다", async subject => {
    const actor = subject === "시안" ? await loadStageActor("sian", "mobile") : null;
    const model = actor && { instance: createBgCustomModelInstance(actor.entry.id, 0), cachedRoot: actor.root };
    // 화면 중앙에 시안의 상체를 둔다.
    if (model) model.instance.position = [-0.02, -1.18, 0];
    const scene = await mountScene();
    const id = model?.instance.id ?? desk.id;
    const render = (tools?: SurfaceTools) => scene.render(model ? [] : [desk], tools, model ?? undefined);
    try {
      await render();
      const mesh = scene.groups.get(id)?.getObjectByProperty("isMesh", true);
      if (!(mesh instanceof THREE.Mesh)) throw new Error("광선으로 검사할 메시가 없습니다.");
      // 먼저 클릭해 경계 계산을 마친 뒤 Three가 삼각형 하나당 읽는 정점 세 개를 센다.
      expect(await scene.clickCenter()).toEqual([id]);
      const read = mesh.getVertexAttribute.bind(mesh);
      let vertices = 0;
      mesh.getVertexAttribute = <T extends THREE.Vector2 | THREE.Vector3 | THREE.Vector4>(
        name: string, index: number, target: T,
      ): T => {
        // 교차점의 UV와 법선도 같은 경로로 읽으므로 위치만 센다.
        if (name === "position") vertices++;
        read(name, index, target);
        return target;
      };
      const drag = () => {
        vertices = 0;
        for (const x of [49, 50, 51]) scene.pointer("pointermove", 1, x);
        return vertices / 3;
      };
      expect(drag()).toBe(0);
      const onSurfacePreview = vi.fn();
      await render({ onSurfacePreview });
      scene.pointer("pointermove");
      expect(onSurfacePreview).toHaveBeenCalledWith(expect.objectContaining({ object: mesh }));
      const triangles = (mesh.geometry.index?.count ?? mesh.geometry.getAttribute("position").count) / 3;
      expect(drag()).toBe(3 * triangles);
      const phases: string[] = [];
      const onPaintPointer: SurfaceTools["onPaintPointer"] = (target, _event, phase) => phases.push(target + "/" + phase);
      onSurfacePreview.mockClear();
      await render({ onPaintPointer });
      scene.pointer("pointermove");
      scene.pointer("pointerdown", 1);
      scene.pointer("pointermove", 1);
      scene.pointer("pointerup");
      expect(phases).toEqual([id + "/down", id + "/move", id + "/up"]);
      expect(onSurfacePreview).not.toHaveBeenCalled();
      await render({ onSurfacePreview, onPaintPointer });
      scene.pointer("pointermove", 1);
      expect(onSurfacePreview).toHaveBeenCalledOnce();
      expect(phases.at(-1)).toBe(id + "/move");
      await render();
      expect(drag()).toBe(0);
      expect(await scene.clickCenter()).toEqual([id]);
    } finally {
      scene.dispose();
    }
  }, 20_000);
});
