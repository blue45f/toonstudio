import { Box3, BoxGeometry, Group, Mesh, Vector3 } from "three";
import { expect, it, vi } from "vitest";

import { createPrimitive } from "../studio-background-3d-primitives";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { BG_SCENE_TEMPLATES, instantiateSceneTemplate } from "../workspace/background-3d-scene-templates";
import { arrangeClassroomDesks } from "./studio-bg3d-classroom-seating";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { attachStudioBg3dEditorTemplateSwitchHost, type StudioBg3dEditorTemplateSwitchHost } from "./studio-bg3d-editor-template-switch-host";
import { commitStudioBg3dHistoryTransition, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { forgetStageModelFootprint, rememberStageModelFootprint } from "./studio-stage-model-contact";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

function classroom() {
  const template = BG_SCENE_TEMPLATES.find(item => item.id === "classroom");
  if (!template) throw new Error("교실 템플릿이 없습니다.");
  return instantiateSceneTemplate(template, 0);
}

function fixture(hollow = false) {
  const objects = new Map<string, Group>();
  const roles = new Map<string, "character" | "prop">();
  function add(id: string, x: number, z: number, root: Group, role: "character" | "prop", yaw = 0) {
    const model = createBgCustomModelInstance(id, 0);
    model.position = [x, 0, z];
    model.rotation[1] = yaw;
    const group = new Group();
    group.position.fromArray(model.position);
    group.rotation.set(...model.rotation);
    group.add(root);
    group.updateMatrixWorld(true);
    rememberStageModelFootprint(group, new Box3().setFromObject(root, true), root);
    objects.set(model.id, group);
    roles.set(id, role);
    return model;
  }
  function box(w: number, h: number, d: number, x: number, y: number) {
    const mesh = new Mesh(new BoxGeometry(w, h, d));
    mesh.position.set(x, y, 0);
    return mesh;
  }
  // 내 GLB의 중심이 원점과 달라도 복제본에서 측정한 실제 상판을 피한다.
  const root = new Group();
  if (hollow) root.add(box(0.05, 0.9, 0.6, -0.6, 0.45), box(0.05, 0.9, 0.6, 0.6, 0.45));
  else root.add(box(1.125, 0.05, 0.659, 1, 0.725), box(0.05, 0.7, 0.05, 1.5, 0.35));
  const yaw = hollow ? 0 : 0.205;
  const desk = add("desk", hollow ? 1.8 : 1.85 - Math.cos(yaw), hollow ? 0.4 : 0.34 + Math.sin(yaw), root, "prop", yaw);
  desk.locked = true;
  const actor = (id: string, x: number, z: number) =>
    add(id, x, z, new Group().add(box(0.65, 1.7, 0.4, 0, 0.85)), "character");
  const live: { current: StudioBg3dCanonicalDocumentSnapshot } = { current: {
    revision: 0, primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    customModels: [actor("eunha", -0.765, 0.34), actor("taeoh", 0.775, 0.46), desk],
  } };
  const history: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: 0 }, historyCommandTimelineRef: { current: null },
  };
  type Host = StudioBg3dEditorTemplateSwitchHost;
  const host: Host = {
    open: true, modelRenderer: {}, isRestoringScene: false, physicsPhaseRef: { current: "idle" },
    physicsRuntimeSourceRef: live, primitiveObjectsRef: { current: objects }, genericModelClassifications: roles,
    generateId: () => "classroom", setSelectedIds: vi.fn(), setError: vi.fn(), addSceneTemplate: vi.fn(),
    commitImmediateHistoryTransition: vi.fn<Host["commitImmediateHistoryTransition"]>((primitives, customModels, document, before) => {
      commitStudioBg3dHistoryTransition(history, {
        before: before ?? createStudioBg3dHistorySnapshot(live.current),
        after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }),
      });
    }),
    replaceCanonicalDocumentState: vi.fn<Host["replaceCanonicalDocumentState"]>(mutation => {
      live.current = {
        revision: live.current.revision + 1, primitives: [...(mutation.primitives ?? live.current.primitives)],
        customModels: [...(mutation.customModels ?? live.current.customModels)], document: mutation.document ?? live.current.document,
      };
      return live.current;
    }),
  };
  attachStudioBg3dEditorTemplateSwitchHost(host);
  const kept = { retainedCustomModels: live.current.customModels, retainedPrimitives: live.current.primitives };
  return { host, live, history, kept, desk, objects, actor };
}

it("카페에서 교실로 바꾸면 내 책상과 겹친 책걸상 11개 부품만 같은 줄로 옮기고 한 번에 되돌린다", () => {
  const { host, history, live } = fixture();
  expect(host.addSceneTemplate("cafe")).toBe(true);
  const before = createStudioBg3dHistorySnapshot(live.current);
  const initial = classroom();
  const start = initial.findIndex(({ position: [x, y, z] }) => x === 1.8 && y === 0.732 && z === 0.4);
  expect(start).toBeGreaterThan(0);
  expect(host.addSceneTemplate("classroom")).toBe(true);
  const after = createStudioBg3dHistorySnapshot(live.current);
  expect(after.primitives).toHaveLength(111);
  expect(after.customModels).toEqual(before.customModels);
  expect(after.document.camera).toEqual(before.document.camera);
  after.primitives.forEach((part, i) => {
    const delta = new Vector3(...part.position).sub(new Vector3(...initial[i].position));
    expect(delta.x).toBeCloseTo(i >= start && i < start + 11 ? 1.2 : 0);
    expect([delta.y, delta.z]).toEqual([0, 0]);
  });
  expect(host.commitImmediateHistoryTransition).toHaveBeenCalledTimes(2);
  expect(stepStudioBg3dCommandHistory(history, "undo")?.state).toEqual(before);
  expect(stepStudioBg3dCommandHistory(history, "redo")?.state).toEqual(after);
});

it("선반의 빈 공간·상판 위 접촉·아직 갱신되지 않은 측정값으로는 배치를 바꾸지 않는다", () => {
  const parts = classroom();
  const empty = fixture(true);
  expect(arrangeClassroomDesks(parts, empty.kept, empty.host)).toBe(parts);
  const { host, kept, objects, desk } = fixture();
  const group = objects.get(desk.id);
  if (!group) throw new Error("책상 복제본이 없습니다.");
  desk.position[1] = group.position.y = 0.75;
  expect(arrangeClassroomDesks(parts, kept, host)).toBe(parts);
  desk.position[1] = group.position.y = 0;
  group.position.x += 1;
  expect(arrangeClassroomDesks(parts, kept, host)).toBe(parts);
  group.position.fromArray(desk.position);
  forgetStageModelFootprint(group);
  expect(arrangeClassroomDesks(parts, kept, host)).toBe(parts);
});

it("창가에 사람이 서 있으면 다른 줄을 쓰고 어느 줄에도 자리가 없으면 기존 장면과 선택·이력을 유지한다", () => {
  const { host, kept, live, actor } = fixture();
  const extra = actor("guest", 3, 0.4);
  live.current.customModels.push(extra);
  const parts = classroom();
  const adjusted = arrangeClassroomDesks(parts, kept, host);
  const moved = adjusted?.find(({ position: [x, y] }) => x === 3 && y === 0.732);
  expect(moved).toBeDefined();
  expect(moved?.position[2]).not.toBe(0.4);
  for (const x of [-3, 3]) {
    const partition = createPrimitive("box", 0);
    partition.position = [x, 0.5, 0.4];
    partition.scale = [0.6, 1, 4];
    live.current.primitives.push(partition);
  }
  const before = createStudioBg3dHistorySnapshot(live.current);
  expect(host.addSceneTemplate("classroom")).toBe(false);
  expect(host.setError).toHaveBeenCalledWith(expect.stringContaining("책걸상"));
  expect(host.setSelectedIds).not.toHaveBeenCalled();
  expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
  expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  expect(createStudioBg3dHistorySnapshot(live.current)).toEqual(before);
});
