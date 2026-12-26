// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Bone, BoxGeometry, Group, Mesh, PerspectiveCamera, Scene, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n-core";

import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { StudioStageDialogueShots } from "./StudioStageDialogueShots";
import { StudioUnifiedStageFramingPanel } from "./StudioUnifiedStageCameraMatrixPanel";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { composeStageCamera, resolveStageCameraSubjects, stageActorsReversed } from "./studio-bg3d-camera-composition";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { applyOrDeferStudioBg3dHistoryCamera } from "./studio-bg3d-camera-history-transition";
import {
  canonicalSceneDocument,
  createStudioBg3dHistorySnapshot,
  type StudioBg3dHistorySnapshot,
} from "./studio-bg3d-editor-derivations";
import { attachStudioBg3dEditorShotHost } from "./studio-bg3d-editor-shot-host";
import {
  commitStudioBg3dHistoryTransition,
  stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { isStudioBg3dPhysicsTransientPhase } from "./studio-bg3d-physics-ui";
import {
  createDefaultStudioBg3dSceneDocument,
  type StudioBg3dCameraSettings,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

// 대화상자 전체와 일괄 내보내기는 불러오지 않고 카메라·이력 명령은 실제 구현을 쓴다.
vi.mock("./studio-bg3d-editor-runtime-bindings", () => ({}));
afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

const model = { id: "model", name: "선배", position: [2, 0, 2] as const };
const source = createStudioShared3dSceneSession([{
  elementId: "linked",
  label: "후배",
  scene: createStudioVrmSceneDocument(),
  stageTransform: { position: [2, 1, -2], rotationY: Math.PI / 2 },
}]).characters[0]!;

function setup(options: {
  solo?: "linked" | "model"; dialogue?: boolean; linked?: boolean; loading?: boolean;
  lock?: boolean; busy?: boolean; aspect?: number; reverse?: boolean;
} = {}) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1.5);
  const root = new Group();
  root.position.set(...model.position);
  root.rotation.y = Math.PI / 2;
  const body = new Mesh(new BoxGeometry(0.5, 2, 0.5));
  body.position.y = 1;
  root.add(body);

  const linked = new Group();
  const vrm = new Group();
  vrm.position.set(...source.stageTransform.position);
  vrm.userData.studioShared3dCharacterElementId = source.elementId;
  const linkedBody = new Mesh(new BoxGeometry(0.5, 3, 0.5));
  linkedBody.position.y = 1.5;
  vrm.add(linkedBody);
  // 선택용 상자와 같은 사용자 데이터를 담은 미등록 모델은 대상 경계에서 제외한다.
  const unregistered = vrm.clone();
  unregistered.position.set(100, 100, 100);
  linked.add(vrm, new Mesh(new BoxGeometry(30, 30, 30)));
  registerStudioSixPassActor(linked, source);
  scene.add(camera, unregistered, linked, root);

  const base = createDefaultStudioBg3dSceneDocument();
  const document = canonicalSceneDocument({
    ...base,
    output: { ...base.output, exportAspectRatio: options.aspect ?? 0.5 },
  })!;
  const before = { ...document.camera, position: [options.reverse ? -8 : 8, 3, 4] as const, zoom: 1.5 };
  let live: StudioBg3dCameraSettings = before;
  const applyView = vi.fn((view: StudioBg3dCameraSettings) => {
    if (!applyStudioBg3dViewToThreeCamera(camera, null, view)) return false;
    live = view;
    return true;
  });
  const viewport = {
    applyView,
    readView: () => live,
    readFramingState: () => ({ view: live, viewportAspect: camera.aspect }),
  };
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] },
    historyIndexRef: { current: -1 },
    historyCommandTimelineRef: { current: null },
  };
  const commit = vi.fn((
    primitives: StudioBg3dHistorySnapshot["primitives"],
    customModels: StudioBg3dHistorySnapshot["customModels"],
    next: StudioBg3dSceneDocument,
    previous: StudioBg3dHistorySnapshot,
  ) => {
    commitStudioBg3dHistoryTransition(refs, {
      before: previous,
      after: createStudioBg3dHistorySnapshot({ primitives, customModels, document: next }),
    });
  });
  const h: StudioUnifiedStageHostLike = {
    sceneBaseDocument: document,
    primitives: [],
    customModels: options.dialogue || options.solo === "model" ? [{ ...model, modelId: "lead", rotation: [0, 0, 0], scale: [1, 1, 1] }] : [],
    genericModelClassifications: new Map([["lead", "character"]]),
    selectedCustomModel: options.linked ? null : model,
    sharedCharacters: options.solo === "model" ? [] : [source],
    sharedCharacterStatuses: { [source.runtimeKey]: options.loading ? "loading" : "ready" },
    effectiveSelectedSharedCharacterElementId: source.elementId,
    primitiveObjectsRef: { current: new Map([[model.id, root]]) },
    viewportApiRef: { current: viewport },
    captureRef: { current: { camera } },
    captureInFlightRef: { current: Boolean(options.lock) },
    cameraLensGestureBeforeViewRef: { current: null },
    cameraLensGestureLatestViewRef: { current: null },
    cameraLensGestureTimerRef: { current: null },
    pendingInitialCameraRef: { current: null },
    physicsPhaseRef: { current: "idle" },
    canonicalSceneDocument,
    applyOrDeferStudioBg3dHistoryCamera,
    isStudioBg3dPhysicsTransientPhase,
    createStudioBg3dHistorySnapshot,
    createStudioBg3dShotBatchExportRunner: () => vi.fn(),
    setError: vi.fn(),
    setSceneBaseDocument: vi.fn(),
    commitImmediateHistoryTransition: commit,
  };
  attachStudioBg3dEditorShotHost(h as unknown as StudioBg3dEditorHostBag);
  const subjects = resolveStageCameraSubjects(h, [model]);
  render(options.dialogue || options.solo
    ? <StudioStageDialogueShots h={h} busy={!!options.busy} onApplied={vi.fn()} />
    : <StudioUnifiedStageFramingPanel h={h} subjects={subjects} busy={!!options.busy} onApplied={vi.fn()} />);
  return { before, root, linked, vrm, h, camera, applyView, commit, refs, read: () => live };
}

function click(id: string) {
  fireEvent.click(screen.getByTestId(`unified-camera-${id}`));
}

/** 서로 다른 리그가 왼손을 머리 위로 들고 오른손은 허리 아래에 둔다. */
function addGesture(root: Group, linked: boolean) {
  const height = linked ? 3 : 2;
  const raw = new Map<string, Bone>();
  const add = (name: string, side: number, elevation: number) => {
    const joint = new Bone();
    joint.name = linked ? `원본_${raw.size}` : name;
    joint.position.set(linked ? 0 : -side * height, elevation * height, linked ? -side * height : 0);
    raw.set(name, joint);
    const marker = new Mesh(new BoxGeometry(0.04, 0.04, 0.04));
    marker.position.copy(joint.position);
    root.add(joint, marker);
    return joint;
  };
  const head = add("head", 0, 0.87);
  const left = add("leftHand", 0.33, 1.01);
  const tip = add("leftIndexDistal", 0.38, 1.11);
  const right = add("rightHand", -0.16, 0.39);
  if (linked) rememberStagePortraitRig(root, { getRawBoneNode: name => raw.get(name) ?? null });
  return { head, left, right, tip };
}

function expectGestureInOutput(gesture: ReturnType<typeof addGesture>, camera: PerspectiveCamera, aspect: number) {
  for (const joint of Object.values(gesture)) {
    const p = joint.getWorldPosition(new Vector3()).project(camera);
    expect(Math.abs(p.x)).toBeLessThan(Math.min(1, aspect / camera.aspect));
    expect(Math.abs(p.y)).toBeLessThan(Math.min(1, camera.aspect / aspect));
    expect(Math.abs(p.z)).toBeLessThan(1);
  }
}

describe("대화 구도 도구의 좌우 순서", () => {
  const a = [1.5, 1, -1] as const, b = [1.4, 1, 2] as const;
  const view = { position: [0, 1, 5], target: [0, 1, 0], fovDegrees: 48 } as const;

  it("화면에서 먼 인물과 가까운 인물을 실제 배치 순으로 표시하고 카메라를 바꾸면 다시 계산한다", () => {
    const readFramingState = vi.fn(() => ({ view, viewportAspect: 1.5 }));
    const h: StudioUnifiedStageHostLike = {
      updateCameraLens: vi.fn(),
      sceneBaseDocument: { camera: { ...view, projection: "orthographic" } },
      viewportApiRef: { current: { readView: () => view, readFramingState } },
      customModels: [{ id: "a", modelId: "far", name: "먼 인물", position: a },
        { id: "b", modelId: "near", name: "가까운 인물", position: b }],
      genericModelClassifications: new Map([["far", "character"], ["near", "character"]]),
    };
    const shots = (host: StudioUnifiedStageHostLike) =>
      <StudioStageDialogueShots h={host} busy={false} onApplied={vi.fn()} />;
    const panel = render(shots(h));
    const speakers = () => screen.getAllByRole("button", { name: /가슴 위로 담기/u })
      .map(button => button.getAttribute("aria-label"));
    expect(speakers()).toEqual(["먼 인물 가슴 위로 담기", "가까운 인물 가슴 위로 담기"]);
    expect(readFramingState).not.toHaveBeenCalled();
    panel.rerender(shots({ ...h, viewportApiRef: { current: null } }));
    expect(speakers()).toEqual(["가까운 인물 가슴 위로 담기", "먼 인물 가슴 위로 담기"]);
  });

  it("거리·수평 회전·더치 앵글이 다른 실제 카메라의 투영 순서와 일치한다", () => {
    for (const up of [[0, 1, 0], [0.4, 0.916515139, 0]] as const) {
      for (const position of [[0, 1, 5], [-3, 3, 7], [1, 1, -7]] as const) {
        const settings = { ...view, position, up };
        const camera = new PerspectiveCamera(view.fovDegrees, 1.4);
        expect(applyStudioBg3dViewToThreeCamera(camera, null, settings)).toBe(true);
        camera.updateMatrixWorld(true);
        for (const second of [b, [1.6, 3, 1] as const]) {
          const firstX = new Vector3(...a).project(camera).x;
          const secondX = new Vector3(...second).project(camera).x;
          expect(stageActorsReversed(a, second, settings)).toBe(secondX < firstX);
        }
      }
    }
    expect(stageActorsReversed(a, b)).toBe(true);
    expect(stageActorsReversed(a, b, { ...view, projection: "orthographic" })).toBe(true);
  });
});

describe("한 인물의 구도", () => {
  it.each([0.5, 2])("출력 비율 %s에서 얼굴·양손을 함께 맞추고 한 번에 취소할 수 있다", aspect => {
    const { root, camera, before, commit, refs, read } = setup({ solo: "model", aspect });
    const gesture = addGesture(root, false);
    fireEvent.click(screen.getByRole("button", { name: "선배 얼굴과 손 담기" }));
    expectGestureInOutput(gesture, camera, aspect);
    expect(screen.queryByRole("status")).toBeNull();
    const view = read();
    const direction = (value: StudioBg3dCameraSettings) => new Vector3(...value.position).sub(new Vector3(...value.target)).normalize();
    expect(direction(view).distanceTo(direction(before))).toBeLessThan(1e-6);
    expect(view.zoom).toBe(before.zoom);
    expect(view.fovDegrees).toBe(before.fovDegrees);
    expect(commit).toHaveBeenCalledOnce();
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.document.camera).toMatchObject(before);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.document.camera).toMatchObject(view);
  });

  it("한쪽 손목이 보이는 모델 범위를 벗어나면 전신을 담고 다음 구도에서 안내를 지운다", () => {
    const { h, root, read } = setup({ solo: "model" });
    addGesture(root, false).left.position.y = 500;
    const figure = composeStageCamera(h, resolveStageCameraSubjects(h, [model]), "figure");
    if (!figure) throw new Error("기준 전신 구도를 만들 수 없습니다.");
    fireEvent.click(screen.getByRole("button", { name: "선배 얼굴과 손 담기" }));
    expect(screen.getByRole("status").textContent).toContain("전신");
    expect(read()).toMatchObject(figure);
    fireEvent.click(screen.getByRole("button", { name: "선배 얼굴 담기" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each(["linked", "model"] as const)("%s 한 명의 현재 시점과 세로 출력 영역을 지키고 한 단계씩 되돌린다", solo => {
    const { root, vrm, camera, before, commit, refs, read } = setup({ solo });
    const object = solo === "linked" ? vrm : root;
    const scale = solo === "linked" ? 3 : 2;
    const head = new Bone();
    head.name = solo === "linked" ? "원래 머리" : "Head";
    head.position.set(0.19, scale * 0.86, 0.04);
    const fake = new Bone();
    fake.name = "Normalized_Head";
    fake.position.set(-0.2, 0.76, -0.2);
    if (solo === "linked") {
      object.add(fake);
      rememberStagePortraitRig(object, { getRawBoneNode: bone => bone === "head" ? head : null });
    }
    object.add(head);
    const initial = object.position.clone();
    const direction = (view: StudioBg3dCameraSettings) => new Vector3(...view.position).sub(new Vector3(...view.target)).normalize();
    const shots: StudioBg3dCameraSettings[] = [before];
    const distances = [];
    for (const shot of ["얼굴", "상반신", "전신"]) {
      fireEvent.click(screen.getByRole("button", { name: new RegExp(shot + " 담기$") }));
      const view = read();
      expect(view.zoom).toBe(before.zoom);
      expect(view.fovDegrees).toBe(before.fovDegrees);
      expect(direction(view).distanceTo(direction(before))).toBeLessThan(1e-6);
      expect(object.position).toEqual(initial);
      const face = head.getWorldPosition(new Vector3()).project(camera);
      expect(Math.abs(face.x)).toBeLessThan(0.5 / camera.aspect);
      expect(Math.abs(face.y)).toBeLessThan(1);
      distances.push(camera.position.distanceTo(new Vector3(...view.target)));
      shots.push(view);
    }
    expect(distances[0]).toBeLessThan(distances[1]);
    expect(distances[1]).toBeLessThan(distances[2]);
    expect(commit).toHaveBeenCalledTimes(3);
    for (const view of shots.slice(0, -1).reverse()) {
      expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.document.camera).toMatchObject(view);
    }
  });

  it("평행 투영은 렌즈를 전환하지 않고 실제 프러스텀으로 확대한다", () => {
    const { h, before, vrm } = setup({ solo: "linked" });
    addGesture(vrm, true);
    const viewport = h.viewportApiRef?.current;
    if (!viewport) throw new Error("카메라가 필요합니다.");
    const view = { ...before, projection: "orthographic" as const, orthographicHeight: 8 };
    viewport.readFramingState = () => ({
      view, viewportAspect: 1.5, orthographicFrustumAtZoomOne: { width: 12, height: 8 },
    });
    const subjects = resolveStageCameraSubjects(h, []);
    const figure = composeStageCamera(h, subjects, "figure");
    const face = composeStageCamera(h, subjects, "headshot");
    const hands = composeStageCamera(h, subjects, "hands");
    expect(face?.projection).toBe("orthographic");
    expect(hands?.projection).toBe("orthographic");
    expect(hands?.zoom).toBeLessThan(face?.zoom ?? 0);
    expect(face?.zoom).toBeGreaterThan(figure?.zoom ?? Infinity);
  });

  it.each([{ loading: true }, { lock: true }, { busy: true }])("잠긴 카메라에 불완전한 구도를 적용하지 않는다 %o", options => {
    const { commit, applyView } = setup({ solo: "linked", ...options });
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(4);
    for (const button of buttons) fireEvent.click(button);
    expect(commit).not.toHaveBeenCalled();
    expect(applyView).not.toHaveBeenCalled();
  });
});

describe("대화 컷", () => {
  it.each([{ aspect: 0.5, reverse: false }, { aspect: 2, reverse: true }])(
    "화자를 바꿔도 같은 쪽에서 두 사람의 얼굴과 손을 각각 담는다 %o", ({ aspect, reverse }) => {
      const { root, vrm, camera, refs, commit, read } = setup({ dialogue: true, aspect, reverse });
      const lead = addGesture(root, false);
      const partner = addGesture(vrm, true);
      for (const [name, gesture] of [["선배", lead], ["후배", partner]] as const) {
        fireEvent.click(screen.getByRole("button", { name: name + " 가슴 위로 담기" }));
        const bust = read();
        fireEvent.click(screen.getByRole("button", { name: name + " 얼굴과 손 담기" }));
        expect(screen.queryByRole("status")).toBeNull();
        expectGestureInOutput(gesture, camera, aspect);
        expect(Math.sign(camera.position.x - 2)).toBe(reverse ? -1 : 1);
        const wide = read();
        const distance = (view: StudioBg3dCameraSettings) => new Vector3(...view.position).distanceTo(new Vector3(...view.target));
        expect(distance(wide)).toBeGreaterThan(distance(bust));
        expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.document.camera).toMatchObject(bust);
        expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.document.camera).toMatchObject(wide);
      }
      expect(commit).toHaveBeenCalledTimes(4);
      expect(root.position.toArray()).toEqual(model.position);
      expect(vrm.position.toArray()).toEqual(source.stageTransform.position);
    },
  );

  it("손 관절이 없는 화자는 영문 안내와 함께 같은 대화축에서 전신으로 담는다", () => {
    useI18n.getState().setLang("en");
    const { camera, commit, root } = setup({ dialogue: true });
    fireEvent.click(screen.getByRole("button", { name: "Frame 선배's face and hands" }));
    expect(screen.getByRole("status").textContent).toContain("whole actor");
    expect(camera.position.x).toBeGreaterThan(2);
    for (const y of [0, 2]) {
      const point = root.localToWorld(new Vector3(0, y, 0)).project(camera);
      expect(Math.abs(point.y)).toBeLessThan(1);
    }
    expect(commit).toHaveBeenCalledOnce();
  });

  it("공유 VRM과 직접 불러온 모델을 번갈아 담아도 시선축을 지키고 한 컷씩 되돌린다", () => {
    const { root, camera, before, commit, refs, read } = setup({ dialogue: true });
    const frames: StudioBg3dCameraSettings[] = [before];
    for (const name of ["선배 가슴 위로 담기", "후배 가슴 위로 담기", "두 사람 함께 담기"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      const current = read();
      frames.push(current);
      // 두 사람의 축은 X=2이고, 처음 카메라는 오른쪽에 있다.
      expect(camera.position.x).toBeGreaterThan(2);
      const first = new Vector3(2, 1.8, 2).project(camera);
      const second = new Vector3(2, 3.7, -2).project(camera);
      const faces = name.startsWith("선배") ? [first] : name.startsWith("후배") ? [second] : [first, second];
      for (const face of faces) {
        expect(Math.abs(face.x)).toBeLessThan(0.5 / camera.aspect);
        expect(Math.abs(face.y)).toBeLessThan(1);
      }
      expect(first.x).toBeLessThan(second.x);
      expect(root.position.toArray()).toEqual(model.position);
    }
    expect(commit).toHaveBeenCalledTimes(3);
    for (const view of frames.slice(0, -1).reverse()) {
      expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.document.camera).toMatchObject(view);
    }
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.status).toBe("empty");
    for (const view of frames.slice(1)) {
      expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.document.camera).toMatchObject(view);
    }
  });

  it("현재 머리 관절이 몸의 중심에서 벗어나도 세로 원고에 남긴다", () => {
    const { root, camera, read } = setup({ dialogue: true });
    const head = new Bone();
    head.name = "J_Bip_C_Head";
    head.position.set(0.22, 1.55, 0.2);
    root.add(head);
    fireEvent.click(screen.getByRole("button", { name: "선배 가슴 위로 담기" }));
    const face = head.getWorldPosition(new Vector3()).project(camera);
    expect(Math.abs(face.x)).toBeLessThan(0.5 / camera.aspect);
    expect(Math.abs(face.y)).toBeLessThan(1);
    expect(read().target[0]).toBeGreaterThan(2.09);
    expect(read().target[1]).toBeLessThan(1.6);
  });

  it("인물이 겹쳐 대화축이 불명확하면 원래 카메라와 이력을 지킨다", () => {
    const { root, applyView, commit, read, before } = setup({ dialogue: true });
    root.position.set(...source.stageTransform.position);
    fireEvent.click(screen.getByRole("button", { name: "두 사람 함께 담기" }));
    expect(screen.getByRole("status").textContent).toContain("떨어뜨려");
    expect(read()).toEqual(before);
    expect(applyView).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it.each([{ loading: true }, { busy: true }])("편집 불가 상태에서는 시점을 바꾸지 않는다 %o", options => {
    const { applyView, commit } = setup({ dialogue: true, ...options });
    const actions = screen.getAllByRole("button");
    expect(actions).toHaveLength(6);
    expect(actions).toContain(screen.getByRole("button", { name: "대화 3컷 저장" }));
    for (const button of actions) {
      expect(button.hasAttribute("disabled")).toBe(true);
      fireEvent.click(button);
    }
    expect(applyView).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });
});

describe("통합 스테이지의 인물 구도", () => {
  it.each(["front", "threeQuarter", "high", "low", "dialogue", "reset"])(
    "%s 구도는 게스트도 한 번에 적용하고 직전 뷰포트까지 한 번에 취소한다",
    (id) => {
      const stage = setup();
      click(id);
      expect(stage.commit).toHaveBeenCalledOnce();
      expect(stage.applyView).toHaveBeenCalledOnce();
      const view = stage.read();
      expect(stage.camera.position.toArray()).toEqual(view.position);
      expect(stage.camera.fov).toEqual(view.fovDegrees);
      expect(stage.camera.zoom).toBe(1);
      expect(new Vector3(...view.target).project(stage.camera).x).toBeCloseTo(0);
      expect(new Vector3(...view.target).project(stage.camera).y).toBeCloseTo(0);
      if (id === "reset") expect(view).toMatchObject(createDefaultStudioBg3dSceneDocument().camera);
      if (id === "high") expect(view.position[1]).toBeGreaterThan(view.target[1]);
      if (id === "low") expect(view.position[1]).toBeLessThan(view.target[1]);
      if (id === "threeQuarter") expect(view.position[0] - 2).toBeCloseTo(2 - view.position[2], 2);
      const undo = stepStudioBg3dCommandHistory(stage.refs, "undo");
      expect(undo?.state.document.camera).toMatchObject(stage.before);
      expect(stepStudioBg3dCommandHistory(stage.refs, "undo")?.status).toBe("empty");
      expect(stepStudioBg3dCommandHistory(stage.refs, "redo")?.state.document.camera).toEqual(view);
    },
  );

  it("선택 모델이 움직이면 클릭 시점의 월드 경계와 회전으로 피사체를 다시 맞춘다", () => {
    const { root, read } = setup();
    expect(screen.getByTestId("unified-camera-subject").textContent).toContain("선배");
    root.position.set(4, -2, 5);
    root.scale.y = 2;
    click("front");
    expect(read().target).toEqual([4, 0, 5]);
    expect(read().position[0]).toBeGreaterThan(4);
    expect(read().position[2]).toBeCloseTo(5);
  });

  it("연결한 인물의 실제 키와 배치 방향으로 정면과 세부 샷을 맞춘다", () => {
    const { read, commit } = setup({ linked: true });
    expect(screen.getByTestId("unified-camera-subject").textContent).toContain("후배");
    click("front");
    expect(read().target).toEqual([2, 2.5, -2]);
    expect(read().position[0]).toBeGreaterThan(2);
    expect(read().position[2]).toBeCloseTo(-2);
    fireEvent.click(screen.getByTestId("unified-matrix-shot-bust"));
    expect(read().target[1]).toBeCloseTo(1 + 3 * 0.76);
    expect(commit).toHaveBeenCalledTimes(2);
  });

  it("앞뒤로 선 두 사람의 상반신이 세로 컷 안에 들고 카메라는 대화축을 넘지 않는다", () => {
    const { camera, root, read } = setup();
    click("dialogue");
    expect(read().target[0]).toBeCloseTo(2);
    expect(read().target[2]).toBeCloseTo(0);
    expect(camera.position.x).toBeGreaterThan(2);
    expect(camera.position.z).toBeCloseTo(0);
    expect(root.position.toArray()).toEqual(model.position);
    for (const [z, bottom, top] of [[2, 0.9, 2], [-2, 2.35, 4]] as const) {
      for (const x of [1.75, 2.25]) for (const y of [bottom, top]) for (const side of [-0.25, 0.25]) {
        const p = new Vector3(x, y, z + side).project(camera);
        expect(Math.abs(p.x)).toBeLessThan(0.5 / camera.aspect);
        expect(Math.abs(p.y)).toBeLessThan(1);
      }
    }
  });

  it("세로 컷에 폭이 넓은 인물을 담아도 낮은 시점이 바닥을 뚫지 않는다", () => {
    const { camera, root, read } = setup();
    // 이 인물은 Y축으로 90도 돌아 있어 로컬 X축이 화면 가로 방향(월드 Z축)이다.
    root.scale.x = 6;
    click("low");
    expect(camera.position.y).toBeGreaterThan(0);
    expect(camera.position.y).toBeLessThan(read().target[1]);
    for (const x of [-0.25, 0.25]) for (const y of [0, 2]) for (const z of [-0.25, 0.25]) {
      const corner = root.localToWorld(new Vector3(x, y, z)).project(camera);
      expect(Math.abs(corner.x)).toBeLessThan(0.5 / camera.aspect);
      expect(Math.abs(corner.y)).toBeLessThan(1);
    }
  });

  it("다중 선택한 두 인물을 우선하고 장면 속 소품은 대화 상대에서 제외한다", () => {
    const another = { ...model, id: "second" };
    const prop = { ...model, id: "prop" };
    const subjects = resolveStageCameraSubjects({
      selectedIds: new Set([model.id, another.id]),
      customModels: [prop, another, model],
      sharedCharacters: [source],
    }, [{ ...model, id: "first" }, another, model]);
    expect(subjects.pair.map((actor) => actor.model?.id)).toEqual([model.id, another.id]);
  });

  it("연결 모델이 로딩 중이면 카메라를 이동하거나 이력을 남기지 않는다", () => {
    const { commit, applyView } = setup({ linked: true, loading: true });
    click("front");
    click("dialogue");
    expect(commit).not.toHaveBeenCalled();
    expect(applyView).not.toHaveBeenCalled();
  });

  it("캡처가 시작된 뒤에는 세부 조정이 호스트 잠금을 우회하지 않는다", () => {
    const { commit, applyView } = setup({ lock: true });
    fireEvent.click(screen.getByTestId("unified-matrix-angle-high"));
    expect(screen.getByTestId("unified-matrix-angle-high").getAttribute("aria-pressed")).toBe("false");
    expect(commit).not.toHaveBeenCalled();
    expect(applyView).not.toHaveBeenCalled();
  });
});
