// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { DEFAULT_BG3D_WALL_CUTAWAY_CONFIG, type Bg3dWallCutawayConfig } from "./studio-bg3d-wall-cutaway-runtime";
import { StudioBg3dWallCutawayController } from "./StudioBg3dWallCutawayController";

const fiber = vi.hoisted(() => ({
  state: null as { scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null,
  frame: (): void => { throw new Error("화면 갱신 함수가 등록되지 않았습니다."); },
}));

vi.mock("@react-three/fiber", () => ({
  useThree: (select: (state: typeof fiber.state) => unknown) => select(fiber.state),
  useFrame: (callback: () => void) => { fiber.frame = callback; },
}));

afterEach(() => {
  cleanup();
  fiber.state = null;
});

function room(id: string, halfWidth = 5) {
  const root = new THREE.Group();
  root.userData = { studioBg3dEntityKind: "model", studioBg3dEntityId: id };
  const wall = (role: string, x: number, z: number) => {
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(x ? 0.1 : halfWidth * 2, 3, z ? 0.1 : 8),
      new THREE.MeshStandardMaterial(),
    );
    panel.position.set(x, 1.5, z);
    panel.userData.toonstudio_wall_id = role;
    root.add(panel);
    return panel;
  };
  return {
    root, west: wall("west", -halfWidth, 0), east: wall("east", halfWidth, 0),
    north: wall("north", 0, -4), south: wall("south", 0, 4),
  };
}

function instance(id: string, modelId = id): BgCustomModelInstance {
  return { id, modelId, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
}

function runtime() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const target: [number, number, number] = [0, 1.5, 0];
  fiber.state = { scene, camera };
  function view(models: BgCustomModelInstance[], readyCloneIds: ReadonlySet<string>,
    config?: Partial<Bg3dWallCutawayConfig>) {
    const cutawayConfig = config ? { ...DEFAULT_BG3D_WALL_CUTAWAY_CONFIG, ...config } : DEFAULT_BG3D_WALL_CUTAWAY_CONFIG;
    return <StudioBg3dWallCutawayController target={target} models={models}
      readyCloneIds={readyCloneIds} cutawayConfig={cutawayConfig} />;
  }
  return { scene, camera, target, view };
}

describe("실내 장면의 가림 벽", () => {
  it("빈 장면에 늦게 추가한 방과 같은 ID로 교체한 방의 폭을 다시 측정하고 제거한 방은 복구한다", () => {
    const { scene, camera, view } = runtime();
    const ready = new Set(["room"]);
    const first = room("room");
    const firstMaterial = first.west.material;
    const ui = render(view([], new Set()));
    scene.add(first.root);
    camera.position.set(-1.4, 1.5, 0);
    ui.rerender(view([instance("room")], ready));
    fiber.frame();
    expect(first.west.material.colorWrite).toBe(true);
    camera.position.x = -2.5;
    fiber.frame();
    expect(first.west.material.colorWrite).toBe(false);

    const next = room("room", 9);
    const nextMaterial = next.east.material;
    scene.remove(first.root);
    scene.add(next.root);
    ui.rerender(view([instance("room", "wide")], ready));
    fiber.frame();
    expect(first.west.material).toBe(firstMaterial);
    expect(firstMaterial.colorWrite).toBe(true);
    expect(next.west.material.colorWrite).toBe(true);
    camera.position.x = 4;
    fiber.frame();
    expect(next.east.material.colorWrite).toBe(false);
    scene.remove(next.root);
    ui.rerender(view([], new Set()));
    expect(next.east.material).toBe(nextMaterial);
    expect(nextMaterial.colorWrite).toBe(true);
  });

  it("모델 목록이 같은 상태에서 복제가 끝나면 새 벽만 반영하고 해제 시 그림자를 복구한다", () => {
    const { scene, camera, target, view } = runtime();
    const models = [instance("room")];
    const a = room("room");
    a.root.position.set(20, 8, -2);
    a.root.rotation.y = Math.PI / 4;
    a.root.scale.set(2, 0.75, 1.2);
    scene.add(a.root);
    const material = a.south.material;
    const waiting = new Set<string>();
    const ui = render(view(models, waiting));
    camera.position.copy(a.root.localToWorld(new THREE.Vector3(0, 1.5, 3)));
    a.root.localToWorld(new THREE.Vector3(0, 1.5, 0)).toArray(target);
    fiber.frame();
    expect(a.south.material.colorWrite).toBe(true);
    ui.rerender(view(models, new Set(["room"])));
    fiber.frame();
    expect(a.south.material.colorWrite).toBe(false);
    expect(a.south.castShadow).toBe(true);
    expect(a.east.material.colorWrite).toBe(true);
    ui.rerender(view(models, waiting));
    fiber.frame();
    expect(a.south.material).toBe(material);
    expect(a.south.castShadow).toBe(false);
  });

  it("중첩된 두 방의 서로 다른 로컬 방위를 적용하고 이동·회전·배율 변경도 따른다", () => {
    const { scene, camera, target, view } = runtime();
    const outer = room("hall");
    const inner = room("balcony");
    inner.root.rotation.y = Math.PI / 2;
    outer.root.add(inner.root);
    scene.add(outer.root);
    camera.position.set(-3, 1.5, 0);
    const ui = render(view([instance("hall"), instance("balcony")], new Set(["hall", "balcony"])));
    fiber.frame();
    expect(outer.west.material.colorWrite).toBe(false);
    expect(outer.north.material.colorWrite).toBe(true);
    expect(inner.north.material.colorWrite).toBe(false);
    expect(inner.west.material.colorWrite).toBe(true);

    outer.root.position.set(12, 3, -7);
    outer.root.rotation.y = Math.PI / 3;
    outer.root.scale.set(1.5, 2, 0.6);
    camera.position.copy(outer.root.localToWorld(new THREE.Vector3(4, 1.5, 0)));
    outer.root.localToWorld(new THREE.Vector3(0, 1.5, 0)).toArray(target);
    fiber.frame();
    expect(outer.west.material.colorWrite).toBe(true);
    expect(outer.east.material.colorWrite).toBe(false);
    expect(inner.south.material.colorWrite).toBe(false);
    expect(inner.north.material.colorWrite).toBe(true);
    ui.unmount();
    expect(outer.east.material.colorWrite).toBe(true);
    expect(inner.south.material.colorWrite).toBe(true);
  });

  it("자동 숨김을 끄더라도 수동 가림을 적용하고 잠금이 우선한다", () => {
    const { scene, camera, view } = runtime();
    const a = room("a");
    scene.add(a.root);
    const ready = new Set(["a"]);
    const models = [instance("a")];
    camera.position.set(-3, 1.5, 0);
    const ui = render(view(models, ready, { enabled: false, forcedHiddenWalls: ["east"] }));
    fiber.frame();
    expect(a.east.material.colorWrite).toBe(false);
    expect(a.west.material.colorWrite).toBe(true);
    ui.rerender(view(models, ready, { forcedHiddenWalls: ["west"], lockedVisibleWalls: ["west"] }));
    fiber.frame();
    expect(a.west.material.colorWrite).toBe(true);
    expect(a.east.material.colorWrite).toBe(true);
    ui.rerender(view(models, ready));
    fiber.frame();
    expect(a.west.material.colorWrite).toBe(false);
    ui.rerender(view(models, ready, { enabled: false }));
    fiber.frame();
    expect(a.west.material.colorWrite).toBe(true);
  });

  it("이름 없는 실내 벽은 한 번 추론하고 매 프레임이나 좌표 변경마다 전체 장면을 훑지 않는다", () => {
    const { scene, camera, view } = runtime();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3, 6), new THREE.MeshStandardMaterial());
    wall.position.set(3, 1.5, 0);
    const probe = new THREE.Group();
    const reads = vi.fn(() => undefined);
    Object.defineProperty(probe.userData, "toonstudio_wall_id", { get: reads });
    scene.add(wall, probe);
    const ready = new Set(["other"]);
    const ui = render(view([instance("other")], ready));
    camera.position.set(2.2, 1.5, 0);
    fiber.frame();
    expect(wall.material.colorWrite).toBe(false);
    expect(reads).toHaveBeenCalled();
    reads.mockClear();
    for (let i = 0; i < 8; i++) {
      camera.position.x += 0.01;
      const model = instance("other");
      model.position[0] = i;
      ui.rerender(view([model], ready));
      fiber.frame();
    }
    expect(reads).not.toHaveBeenCalled();
    ui.rerender(view([instance("other")], ready, { autoDetectUnlabeledWalls: false }));
    fiber.frame();
    expect(wall.material.colorWrite).toBe(true);
  });
});
