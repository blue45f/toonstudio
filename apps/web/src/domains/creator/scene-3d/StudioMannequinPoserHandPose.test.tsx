// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_MANNEQUIN_DEFAULT_LIGHTING_PLAN } from "./studio-mannequin-lighting";
import { STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, STUDIO_MANNEQUIN_JOINT_IDS } from "./studio-mannequin-model";
import {
  canonicalizeStudioMannequinPartner,
  createStudioMannequinRestPose,
  normalizeStudioMannequinPose,
  parseStudioMannequinState,
  serializeStudioMannequinState,
  type StudioMannequinPersistentState,
} from "./studio-mannequin-poses";
import { snapshotStudioMannequinLightingPlan } from "./studio-mannequin-scene";
import { resolveStudioMannequinLibraryHandState, useStudioMannequinHandPose } from "./use-studio-mannequin-hand-pose";

import { parseStudioMannequinImportedState } from "./imported-rig/studio-mannequin-imported-state";
import type { StudioMannequinImportedSceneApi } from "./imported-rig/studio-mannequin-imported-scene";
import type { StudioMannequinHandPadOutput } from "./studio-mannequin-ecorche-anatomy";
import type { StudioMannequinFingerPose, StudioMannequinSpec } from "./studio-mannequin-model";
import type { StudioMannequinSceneHandle, StudioMannequinSceneOptions } from "./studio-mannequin-scene";

const sceneMocks = vi.hoisted(() => {
  const setBodySpec = vi.fn<(spec: StudioMannequinSpec) => void>();
  const setEcorcheState = vi.fn<NonNullable<StudioMannequinSceneHandle["setEcorcheState"]>>();
  const setPartner = vi.fn<NonNullable<StudioMannequinSceneHandle["setPartner"]>>();
  return { setBodySpec, setEcorcheState, setPartner };
});

const sceneHandle: StudioMannequinSceneHandle = {
  setBodySpec: sceneMocks.setBodySpec,
  setEcorcheState: sceneMocks.setEcorcheState,
  setPartner: sceneMocks.setPartner,
  setPose: vi.fn(),
  getPose: vi.fn(() => ({ joints: {}, pelvisOffset: [0, 0, 0] as const })),
  setJointRotation: vi.fn(),
  getJointRotation: vi.fn(() => [0, 0, 0] as const),
  selectJoint: vi.fn(),
  setMaterialStyle: vi.fn(),
  getMaterialStyle: vi.fn(() => "wood" as const),
  setOutlineMode: vi.fn(),
  getOutlineMode: vi.fn(() => "auto" as const),
  setShowJointRangeArc: vi.fn(),
  getShowJointRangeArc: vi.fn(() => true),
  setLightingRig: vi.fn(),
  getLightingRig: vi.fn(() => null),
  getLightingPlan: vi.fn(() => STUDIO_MANNEQUIN_DEFAULT_LIGHTING_PLAN),
  getLightingSnapshot: vi.fn(() => snapshotStudioMannequinLightingPlan(STUDIO_MANNEQUIN_DEFAULT_LIGHTING_PLAN)),
  setCameraPreset: vi.fn(),
  setProjection: vi.fn(),
  getProjection: vi.fn(() => "perspective" as const),
  setQuadView: vi.fn(),
  setCameraFovDeg: vi.fn(),
  resetCamera: vi.fn(),
  resize: vi.fn(),
  invalidate: vi.fn(),
  captureOpenPoseDataUrl: vi.fn(async () => ({ pngDataUrl: "data:image/png;base64,AAAA", width: 640, height: 480 })),
  captureDataUrl: vi.fn(async () => ({
    pngDataUrl: "data:image/png;base64,AAAA",
    width: 640,
    height: 480,
    displayWidth: 320,
    displayHeight: 240,
  })),
  dispose: vi.fn(),
};

const createScene = vi.fn((_options: StudioMannequinSceneOptions) => sceneHandle);

vi.mock("./studio-mannequin-scene", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./studio-mannequin-scene")>();
  return {
    ...actual,
    createStudioMannequinScene: (options: StudioMannequinSceneOptions) => createScene(options),
  };
});

const loadRig = vi.hoisted(() => vi.fn(async () => ({ dispose: vi.fn() })));
vi.mock("./imported-rig/studio-mannequin-imported-loader-lazy", () => ({ restoreStudioMannequinImportedModel: loadRig }));

const storage = vi.hoisted(() => ({
  authority: "sqlite",
  load: vi.fn<() => Promise<StudioMannequinPersistentState | null>>(async () => null),
  save: vi.fn(async (state: StudioMannequinPersistentState) => state),
}));

vi.mock("./studio-mannequin-bg3d-preset-sqlite-repository", () => ({
  getProductStudioMannequinStateSqliteRepository: () => storage,
}));

const { StudioMannequinPoseSection } = await import("./StudioMannequinPoserPoseSection");
const { StudioMannequinPoserPanel } = await import("./StudioMannequinPoserPanel");

beforeEach(() => {
  createScene.mockClear();
  loadRig.mockClear();
  sceneMocks.setBodySpec.mockClear();
  sceneMocks.setEcorcheState.mockClear();
  sceneMocks.setPartner.mockClear();
  vi.mocked(sceneHandle.setPose).mockClear();
  storage.load.mockReset().mockResolvedValue(null);
  storage.save.mockClear();
});

afterEach(cleanup);

const actor = { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose: createStudioMannequinRestPose() };
const button = (name: string) => screen.getByRole("button", { name });
const clickButton = (name: string) => fireEvent.click(button(name));
const leadHands = () => sceneMocks.setEcorcheState.mock.lastCall?.[0];
const partnerHands = () => sceneMocks.setPartner.mock.lastCall?.[0]?.hands;

async function openWithHands(saved: StudioMannequinPersistentState) {
  storage.load.mockResolvedValueOnce(saved);
  const view = render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} />);
  await waitFor(() => expect(button("3D 데생 인형 닫기")).toHaveProperty("disabled", false));
  const stage = document.querySelector<HTMLElement>('[data-studio-mannequin-stage="true"]');
  if (!stage) throw new Error("데생 인형 무대가 없습니다.");
  const select = (name: string) => fireEvent.click(within(stage).getByRole("button", { name }));
  const apply = (id: string) => {
    fireEvent.change(screen.getByLabelText("포즈 라이브러리 검색"), { target: { value: id } });
    const card = document.querySelector(`[data-studio-pose-library-entry="mannequin:${id}"] button`);
    if (!card) throw new Error(`손 모양 카드가 없습니다. ${id}`);
    fireEvent.click(card);
  };
  expect(button("손가락 고정과 쥐기").getAttribute("aria-expanded")).toBe("false");
  clickButton("손가락 고정과 쥐기");
  return { ...view, select, apply };
}

describe("데생 인형 손가락 고정과 쥐기", () => {
  it.each(["modal", "page"] as const)("%s에서 시선을 맞춰도 양손·팔과 배치를 보존하고 함께 취소·재실행한 뒤 파일로 복원한다", async (presentation) => {
    const initial: StudioMannequinPersistentState = {
      ...actor,
      pose: normalizeStudioMannequinPose({
        joints: { rightUpperArm: [-0.3, 0, 0.2], rightHand: [0.1, 0, 0.1] }, pelvisOffset: [0.02, 0.06, 0],
      }),
      hands: resolveStudioMannequinLibraryHandState("hand-peace"),
      rig: { expression: "smile", projection: "orthographic", cameraFovDeg: 53, handContacts: { right: "hip" } },
      partner: canonicalizeStudioMannequinPartner({
        params: { ...actor.params, heightCm: 153, shoulderWidth: 1.12 },
        pose: normalizeStudioMannequinPose({ joints: { leftUpperArm: [-0.4, 0.1, 0] } }),
        offset: [0.3, 0, 1.1], yawRad: 2.95, handPresetId: "hand-fist",
      }),
    };
    const poses = () => [vi.mocked(sceneHandle.setPose).mock.lastCall?.[0], sceneMocks.setPartner.mock.lastCall?.[0]?.pose] as const;
    storage.load.mockResolvedValueOnce(initial);
    const view = render(<StudioMannequinPoserPanel open presentation={presentation} onClose={vi.fn()} onInsert={vi.fn()} />);
    const gaze = await screen.findByRole("button", { name: "서로 바라보기" });
    await waitFor(() => expect(gaze).toHaveProperty("disabled", false));
    expect(gaze.classList.contains("min-h-11")).toBe(true);
    expect(gaze.classList.contains("min-w-11")).toBe(true);
    const before = poses();
    const hands = [leadHands(), partnerHands()];
    expect(leadHands()?.expression).toBe("smile");
    const camera = [sceneHandle.setCameraPreset, sceneHandle.setProjection, sceneHandle.setCameraFovDeg, sceneHandle.resetCamera];
    const cameraCalls = () => camera.map(fn => fn && vi.mocked(fn).mock.calls.length);
    const expectCameraUnchanged = () => {
      expect(vi.mocked(sceneHandle.setPose).mock.lastCall?.[1]).toEqual({ preserveCamera: true });
      expect(sceneMocks.setPartner.mock.lastCall?.[1]).toEqual({ preserveCamera: true });
    };
    const initialCamera = cameraCalls();
    fireEvent.click(gaze);
    expectCameraUnchanged();
    const changed = poses();
    expect(changed[0]?.joints.head).toBeDefined();
    expect(changed[1]?.joints.head).toBeDefined();
    expect(changed[0]?.joints.rightUpperArm).toEqual(initial.pose.joints.rightUpperArm);
    expect(changed[0]?.joints.rightHand).toEqual(initial.pose.joints.rightHand);
    expect(changed[0]?.pelvisOffset).toEqual(initial.pose.pelvisOffset);
    expect(changed[1]?.joints.leftUpperArm).toEqual(initial.partner?.pose.joints.leftUpperArm);
    fireEvent.click(gaze);
    expect(screen.getByText("이미 서로 바라보고 있어요.")).toBeTruthy();
    expect(button("되돌리기 (1개 가능)")).toBeTruthy();
    clickButton("상대 되돌리기");
    expectCameraUnchanged();
    expect(poses()).toEqual(before);
    clickButton("다시실행 (1개 가능)");
    expectCameraUnchanged();
    expect(poses()).toEqual(changed);
    expect([leadHands(), partnerHands()]).toEqual(hands);
    expect(cameraCalls()).toEqual(initialCamera);
    view.unmount();
    const saved = storage.save.mock.lastCall?.[0];
    if (!saved) throw new Error("시선을 맞춘 두 인형을 저장하지 못했어요.");
    expect(saved.rig).toEqual(initial.rig);
    expect(saved.partner).toMatchObject({ offset: initial.partner?.offset, yawRad: initial.partner?.yawRad, handPresetId: "hand-fist" });
    const file = new File([serializeStudioMannequinState(saved)], "두 인형.mannequin", { type: "application/json" });
    render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} />);
    await waitFor(() => expect(button("3D 데생 인형 닫기")).toHaveProperty("disabled", false));
    const input = document.querySelector<HTMLInputElement>('input[accept=".mannequin,.json"]');
    if (!input) throw new Error("인형 파일 가져오기를 찾지 못했어요.");
    const beforeImport = sceneMocks.setPartner.mock.calls.length;
    fireEvent.change(input, { target: { files: [file] } });
    // 파일을 읽는 동안 모든 버튼의 접근 가능한 이름을 반복 계산하면 읽기 이벤트가 지연된다.
    await waitFor(() => {
      expect(sceneMocks.setPartner.mock.calls.length).toBeGreaterThan(beforeImport);
      expect(poses()).toEqual(changed);
      expect(leadHands()?.expression).toBe("smile");
      expect([leadHands(), partnerHands()]).toEqual(hands);
    });
    expect(screen.getByRole("button", { name: "서로 바라보기" })).toHaveProperty("disabled", false);
  });

  it("서로 등진 구도는 시선을 강제로 돌리거나 취소 이력을 만들지 않는다", async () => {
    await openWithHands({ ...actor, partner: { ...actor, offset: [0, 0, -1], yawRad: Math.PI } });
    const previous = sceneMocks.setPartner.mock.lastCall;
    clickButton("서로 바라보기");
    expect(screen.getByText(/시선을 맞출 수 없어요/u)).toBeTruthy();
    expect(sceneMocks.setPartner.mock.lastCall).toBe(previous);
    expect(button("상대 되돌리기")).toHaveProperty("disabled", true);
    expect(button("되돌리기")).toHaveProperty("disabled", true);
  });

  it("손 패드·직접 굽힘·벌림 조절에서 고정한 세 마디를 지키고 새 세션에서는 해제한다", () => {
    const { result, rerender } = renderHook((open: boolean) => useStudioMannequinHandPose(open), { initialProps: true });
    act(() => {
      result.current.setFingerPose({ right: { index: [11, 32, 46] } });
      result.current.setFingerSpread("right", { index: -12 });
      result.current.fingerLocks.toggle("lead-right-index");
    });
    act(() => {
      result.current.handleApplyHandPad("both", {
        segmentCurls: { thumb: [20, 30, 40], index: [40, 50, 60], middle: [60, 70, 80], ring: [30, 40, 50], little: [40, 50, 60] },
        splayDeg: { thumb: 0, index: 8, middle: 3, ring: -3, little: -8 },
      });
      result.current.setFingerCurls("right", { index: 80 });
      result.current.setFingerSpread("right", { index: 8, middle: -5 });
    });
    expect(result.current.fingerPose.right?.index).toEqual([11, 32, 46]);
    expect(result.current.rightSplayDeg.index).toBe(-12);
    expect(result.current.rightSplayDeg.middle).toBe(-5);
    expect(result.current.fingerPose.left?.index).toEqual([40, 50, 60]);
    rerender(false);
    rerender(true);
    expect(result.current.fingerLocks.locks.size).toBe(0);
    act(() => result.current.setFingerCurls("right", { index: 25 }));
    expect(result.current.fingerPose.right?.index).toEqual([25, 25, 25]);
  });

  it("한쪽 손가락을 모두 고정하면 그 손 쥐기만 막고 고정 해제는 현재 모양을 바꾸지 않는다", async () => {
    await openWithHands({ ...actor, hands: resolveStudioMannequinLibraryHandState("hand-peace") });
    const before = leadHands();
    clickButton("왼손 쥐기");
    const grip = screen.getByRole("slider", { name: "전체 쥐기" });
    for (const label of ["엄지", "검지", "중지", "약지", "새끼"]) {
      const lock = button(`주인공 왼손 ${label} 고정`);
      expect(lock.classList.contains("min-h-11")).toBe(true);
      expect(lock.classList.contains("min-w-11")).toBe(true);
      fireEvent.click(lock);
    }
    expect(grip).toHaveProperty("disabled", true);
    clickButton("오른손 쥐기");
    expect(grip).toHaveProperty("disabled", false);
    clickButton("손가락 고정 모두 해제");
    clickButton("왼손 쥐기");
    expect(grip).toHaveProperty("disabled", false);
    expect(leadHands()).toBe(before);
    expect(button("되돌리기")).toHaveProperty("disabled", true);
  });

  it("WebGL을 다시 연결하면 새 인형에 손 벌림과 화면 설정이 돌아오고 손 프리셋 이력이 이어진다", async () => {
    const { apply } = await openWithHands({
      ...actor, hands: resolveStudioMannequinLibraryHandState("hand-fist"),
      rig: { projection: "orthographic", cameraFovDeg: 53, quadView: true },
    });
    const original = leadHands();
    apply("hand-peace");
    const edited = leadHands();
    expect(edited?.leftSplayDeg?.index).toBe(15);
    expect(edited?.rightSplayDeg?.middle).toBe(-6);
    clickButton("체형");
    clickButton("클레이");
    clickButton("관절");
    fireEvent.change(screen.getByRole("combobox", { name: /관절 선택/u }), { target: { value: "leftFoot" } });
    clickButton("선택 관절 잠금");
    clickButton("견갑상완 리듬 ON");
    clickButton("루미스 두상선");
    clickButton("카메라·캡처");
    fireEvent.click(within(screen.getByRole("group", { name: "카메라 앵글" })).getByRole("button", { name: "측면" }));

    const retry = {
      ...sceneHandle, setEcorcheState: vi.fn<NonNullable<StudioMannequinSceneHandle["setEcorcheState"]>>(),
      setProjection: vi.fn(), setQuadView: vi.fn(), setCameraFovDeg: vi.fn(), setCameraPreset: vi.fn(),
      setMaterialStyle: vi.fn(), selectJoint: vi.fn(), setJointLocks: vi.fn(), setScapulohumeralRhythm: vi.fn(), setGuideVisibility: vi.fn(),
    };
    act(() => createScene.mock.lastCall?.[0].onContextLost?.());
    createScene.mockReturnValueOnce(retry);
    clickButton("다시 연결 시도");
    expect(retry.setEcorcheState).toHaveBeenLastCalledWith(edited);
    expect(retry.setProjection).toHaveBeenLastCalledWith("orthographic");
    expect(retry.setQuadView).toHaveBeenLastCalledWith(true);
    expect(retry.setCameraFovDeg).toHaveBeenLastCalledWith(53);
    expect(retry.setCameraPreset).toHaveBeenLastCalledWith("side");
    expect(retry.setMaterialStyle).toHaveBeenLastCalledWith("clay");
    expect(retry.selectJoint).toHaveBeenLastCalledWith("leftFoot", "lead");
    expect(retry.setJointLocks).toHaveBeenLastCalledWith({ leftFoot: true });
    expect(retry.setScapulohumeralRhythm).toHaveBeenLastCalledWith(false);
    expect(retry.setGuideVisibility).toHaveBeenLastCalledWith(expect.objectContaining({ loomisHead: false }));
    clickButton("되돌리기 (1개 가능)");
    expect(retry.setEcorcheState).toHaveBeenLastCalledWith(original);
    clickButton("다시실행 (1개 가능)");
    expect(retry.setEcorcheState).toHaveBeenLastCalledWith(edited);
    expect(createScene).toHaveBeenCalledTimes(2);
    expect(storage.load).toHaveBeenCalledTimes(1);
  });

  it("새 씬 설정 도중 실패하면 해당 씬을 해제하고 다음 연결에 편집 중인 손을 전달한다", async () => {
    const { apply } = await openWithHands({ ...actor, rig: { projection: "orthographic" } });
    apply("hand-open");
    const edited = leadHands();
    expect(edited?.rightSplayDeg?.index).toBe(9);
    const failed = {
      ...sceneHandle, dispose: vi.fn(),
      setProjection: () => { throw new Error("투영 설정 실패"); },
    };
    act(() => createScene.mock.lastCall?.[0].onContextLost?.());
    createScene.mockReturnValueOnce(failed);
    clickButton("다시 연결 시도");
    expect(failed.dispose).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("studio-poser-webgl-error-card").textContent).toContain("투영 설정 실패");

    sceneMocks.setEcorcheState.mockClear();
    fireEvent.click(screen.getByTestId("studio-poser-retry-webgl"));
    expect(leadHands()).toEqual(edited);
    expect(failed.dispose).toHaveBeenCalledTimes(1);
    expect(storage.load).toHaveBeenCalledTimes(1);
  });

  function importedPartnerScene() {
    const imported = parseStudioMannequinImportedState({ partner: {
      version: 1, calibration: "canonical-rest-v1", joints: Object.fromEntries(STUDIO_MANNEQUIN_JOINT_IDS.map((id, i) => [id, `0/${i}`])),
      model: { id: "partner", name: "partner.glb", mime: "model/gltf-binary", byteSize: 2000, hash: "sha256:" + "b".repeat(64),
        rights: { status: "unknown", commercialUse: false, attributionRequired: false }, source: "upload" },
    } });
    if (!imported) throw new Error("상대 모델 설정이 유효하지 않습니다.");
    const buildScene = () => {
      const restore = vi.fn<StudioMannequinImportedSceneApi["restore"]>();
      const importedModels: StudioMannequinImportedSceneApi = {
        restore, getState: () => restore.mock.calls.length ? imported : undefined, loadContext: () => ({ host: document.createElement("div") }),
        hasFigure: () => true, canEditJoint: () => true, apply: vi.fn(), remove: vi.fn(),
      };
      return { ...sceneHandle, importedModels, restore, dispose: vi.fn() };
    };
    const partner = { ...actor, offset: [0.77, 0, 0] as const, yawRad: -0.3 };
    const stored = { ...actor, partner, imported, hands: resolveStudioMannequinLibraryHandState("hand-peace") };
    return { stored, buildScene };
  }

  it("첫 모델 로딩 중 재연결하면 새 씬에만 원고를 복원하고 이전 모델을 해제한다", async () => {
    const { stored, buildScene } = importedPartnerScene();
    const first = buildScene(), retry = buildScene(), stale = { dispose: vi.fn() };
    const pending = Promise.withResolvers<typeof stale>();
    loadRig.mockReturnValueOnce(pending.promise);
    createScene.mockReturnValueOnce(first).mockReturnValueOnce(retry);
    storage.load.mockResolvedValueOnce(stored).mockResolvedValueOnce(stored);
    render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} />);
    await waitFor(() => expect(loadRig).toHaveBeenCalledTimes(1));
    act(() => createScene.mock.lastCall?.[0].onContextLost?.());
    clickButton("다시 연결 시도");
    await waitFor(() => expect(retry.restore).toHaveBeenCalledTimes(1));
    await act(async () => { pending.resolve(stale); await pending.promise; });
    expect(stale.dispose).toHaveBeenCalledTimes(1);
    expect(first.restore).not.toHaveBeenCalled();
    expect(storage.load).toHaveBeenCalledTimes(2);
    expect(leadHands()?.leftSplayDeg?.index).toBe(15);
    expect(button("3D 데생 인형 닫기")).toHaveProperty("disabled", false);
  });

  it("가져온 상대 모델 재연결 실패 후 직접 다시 시도해도 현재 자세와 손, 편집 이력이 남는다", async () => {
    const { stored, buildScene } = importedPartnerScene();
    const first = buildScene(), failed = buildScene(), recovered = buildScene();
    createScene.mockReturnValueOnce(first).mockReturnValueOnce(failed).mockReturnValueOnce(recovered);
    storage.load.mockResolvedValueOnce(stored);
    render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} />);
    await waitFor(() => expect(first.restore).toHaveBeenCalledTimes(1));
    const edit = normalizeStudioMannequinPose({ joints: { rightUpperArm: [-0.4, 0, 0] } });
    act(() => createScene.mock.lastCall?.[0].onPoseEdited?.(edit));
    expect(leadHands()?.leftSplayDeg?.index).toBe(15);

    loadRig.mockRejectedValueOnce(new Error("모델 로드 실패"));
    act(() => createScene.mock.lastCall?.[0].onContextLost?.());
    clickButton("다시 연결 시도");
    await screen.findByTestId("studio-poser-webgl-error-card");
    expect(failed.dispose).toHaveBeenCalledTimes(1);
    expect(loadRig).toHaveBeenCalledTimes(2);
    expect(recovered.restore).not.toHaveBeenCalled();
    sceneMocks.setEcorcheState.mockClear();

    fireEvent.click(screen.getByTestId("studio-poser-retry-webgl"));
    await waitFor(() => expect(recovered.restore).toHaveBeenCalledTimes(1));
    const mounted = recovered.restore.mock.lastCall?.[0];
    expect(mounted?.lead.pose.joints.rightUpperArm).toEqual(edit.joints.rightUpperArm);
    expect(mounted?.partner?.candidate).toBeDefined();
    expect(mounted?.partner?.offset).toEqual(stored.partner.offset);
    expect(leadHands()?.leftSplayDeg?.index).toBe(15);
    clickButton("되돌리기 (1개 가능)");
    expect(vi.mocked(sceneHandle.setPose).mock.lastCall?.[0].joints.rightUpperArm).toEqual(actor.pose.joints.rightUpperArm);
    clickButton("다시실행 (1개 가능)");
    expect(vi.mocked(sceneHandle.setPose).mock.lastCall?.[0].joints.rightUpperArm).toEqual(edit.joints.rightUpperArm);
    expect(storage.load).toHaveBeenCalledTimes(1);
    expect(loadRig).toHaveBeenCalledTimes(3);
  });

  it("손 모양을 바꿔도 고정한 손가락의 마디와 벌림을 유지하고 전체 초기화 때만 고정을 해제한다", async () => {
    const { apply } = await openWithHands({ ...actor, hands: resolveStudioMannequinLibraryHandState("hand-peace") });
    const original = leadHands();
    const key = "주인공 왼손 검지 고정";
    clickButton(key);
    expect(button("되돌리기")).toHaveProperty("disabled", true);
    expect(button(key).getAttribute("aria-pressed")).toBe("true");
    apply("hand-fist");
    const edited = leadHands();
    expect(edited?.fingerPose?.left?.index).toEqual([0, 0, 0]);
    expect(edited?.leftSplayDeg?.index).toBe(15);
    expect(edited?.fingerPose?.right?.index).toEqual([100, 100, 100]);
    expect(edited?.rightSplayDeg?.index ?? 0).toBe(0);
    clickButton("되돌리기 (1개 가능)");
    expect(leadHands()).toEqual(original);
    clickButton("다시실행 (1개 가능)");
    expect(leadHands()).toEqual(edited);
    expect(button(key).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTitle("모든 관절 초기화"));
    expect(button(key).getAttribute("aria-pressed")).toBe("false");
    expect(leadHands()?.leftSplayDeg).toEqual({});
    clickButton("되돌리기 (2개 가능)");
    expect(leadHands()).toEqual(edited);
    expect(button(key).getAttribute("aria-pressed")).toBe("false");
  });

  it("두 인물의 다른 손가락을 고정하고 함께 쥔 한 번의 드래그를 어느 쪽에서나 한 단계로 되돌린다", async () => {
    const { select } = await openWithHands({
      ...actor, hands: resolveStudioMannequinLibraryHandState("hand-peace"),
      partner: { ...actor, offset: [0.76, 0, 0], yawRad: -0.4, handPresetId: "hand-fist" },
    });
    const before = [leadHands(), partnerHands()];
    clickButton("주인공 왼손 검지 고정");
    select("상대");
    clickButton("상대 오른손 검지 고정");
    clickButton("두 인물 함께");
    const grip = screen.getByRole("slider", { name: "전체 쥐기" });
    fireEvent.pointerDown(grip);
    fireEvent.change(grip, { target: { value: "35" } });
    fireEvent.change(grip, { target: { value: "65" } });
    fireEvent.pointerUp(grip);
    expect(leadHands()?.fingerPose?.left?.index).toEqual([0, 0, 0]);
    expect(leadHands()?.fingerPose?.right?.index).toEqual([65, 65, 65]);
    expect(leadHands()?.leftSplayDeg?.index).toBe(15);
    expect(partnerHands()?.fingerPose.left?.index).toEqual([65, 65, 65]);
    expect(partnerHands()?.fingerPose.right?.index).toEqual([100, 100, 100]);
    const together = [leadHands(), partnerHands()];
    clickButton("되돌리기 (1개 가능)");
    expect([leadHands(), partnerHands()]).toEqual(before);
    select("주인공");
    clickButton("다시실행 (1개 가능)");
    expect([leadHands(), partnerHands()]).toEqual(together);
    clickButton("주인공만");
    clickButton("오른손 쥐기");
    fireEvent.pointerDown(grip);
    fireEvent.change(grip, { target: { value: "20" } });
    expect(leadHands()?.fingerPose?.right?.index).toEqual([20, 20, 20]);
    expect(leadHands()?.fingerPose?.left?.middle).toEqual([65, 65, 65]);
    expect(partnerHands()).toEqual(together[1]);
    clickButton("두 인물 고정 모두 해제");
    expect(button("주인공 왼손 검지 고정").getAttribute("aria-pressed")).toBe("false");
    select("상대");
    expect(button("상대 오른손 검지 고정").getAttribute("aria-pressed")).toBe("false");
    expect(partnerHands()).toEqual(together[1]);
  });

  it("상대에게 일부만 적용한 프리셋은 실제 손 모양으로 저장하고 다시 열 때 잠금을 남기지 않는다", async () => {
    const first = await openWithHands({
      ...actor, partner: { ...actor, offset: [0.76, 0, 0], yawRad: -0.4, handPresetId: "hand-peace" },
    });
    first.select("상대");
    clickButton("상대 오른손 검지 고정");
    first.apply("hand-fist");
    const edited = partnerHands();
    expect(edited?.fingerPose.right?.index).toEqual([0, 0, 0]);
    expect(edited?.rightSplayDeg.index).toBe(15);
    expect(edited?.fingerPose.left?.index).toEqual([100, 100, 100]);
    first.unmount();
    const saved = storage.save.mock.lastCall?.[0];
    if (!saved) throw new Error("상대 손이 저장되지 않았습니다.");
    expect(saved.partner?.handPresetId).toBeUndefined();
    expect(saved.partner?.hands).toEqual(edited);
    const parsed = parseStudioMannequinState(serializeStudioMannequinState(saved));
    if (!parsed) throw new Error("상대 손이 있는 원고를 복원하지 못했습니다.");
    const second = await openWithHands(parsed);
    second.select("상대");
    expect(partnerHands()).toEqual(edited);
    expect(button("상대 오른손 검지 고정").getAttribute("aria-pressed")).toBe("false");
  });
});

describe("StudioMannequinPoseSection · StudioMannequinPoserPanel — 손 포즈 실시간 본 연동", () => {
  it("외부 손 포즈와 한쪽 손 패드 변경이 스캐너 표시로 이어지고 벌림 편집은 다른 마디를 보존한다", () => {
    const { result } = renderHook(useStudioMannequinHandPose);
    const asymmetric: StudioMannequinFingerPose = {
      left: { index: [10, 20, 30], middle: [12, 22, 32] },
      right: { index: [70, 50, 30], middle: [80, 60, 40] },
    };
    act(() => result.current.setFingerPose(asymmetric));
    expect(result.current.handScannerPose.index.flex).toBe(0.7);
    expect(result.current.handScannerPose.middle.flex).toBe(0.8);

    act(() => result.current.handleScannerHandPoseChange({
      ...result.current.handScannerPose,
      index: { ...result.current.handScannerPose.index, spread: 0.5 },
    }, { kind: "finger", finger: "index", field: "spread" }));
    expect(result.current.fingerPose).toBe(asymmetric);
    expect(result.current.leftSplayDeg.index).toBe(9);
    expect(result.current.rightSplayDeg.index).toBe(9);

    const pad: StudioMannequinHandPadOutput = {
      segmentCurls: {
        thumb: [1, 2, 3], index: [25, 35, 45], middle: [30, 40, 50],
        ring: [35, 45, 55], little: [40, 50, 60],
      },
      splayDeg: { thumb: 0, index: -9, middle: 0, ring: 3, little: 6 },
    };
    act(() => result.current.handleApplyHandPad("right", pad));
    expect(result.current.handScannerPose.index).toEqual({ flex: 0.25, spread: -0.5 });
    expect(result.current.fingerPose.right?.index).toEqual([25, 35, 45]);
    expect(result.current.fingerPose.left?.index).toEqual([10, 20, 30]);
    expect(result.current.leftSplayDeg.index).toBe(9);
  });

  it("손 포즈 패널은 프리셋·초기화와 개별 굽힘·벌림 편집 의도를 전달한다", () => {
    const onHandPoseChange = vi.fn();

    const { container } = render(
      <StudioMannequinPoseSection
        selectedCategory="all"
        onCategorySelect={vi.fn()}
        onApplyPreset={vi.fn()}
        onApplyWebtoonPreset={vi.fn()}
        onMirror={vi.fn()}
        onResetJoints={vi.fn()}
        onHandPoseChange={onHandPoseChange}
      />,
    );

    const details = container.querySelector("details");
    expect(details).toBeTruthy();
    expect(screen.getByText("손 포즈 프리셋")).toBeTruthy();

    if (details) details.open = true;
    fireEvent.click(screen.getByRole("button", { name: "주먹 쥐기" }));
    expect(onHandPoseChange).toHaveBeenCalledTimes(1);
    expect(onHandPoseChange.mock.calls[0]![0].index.flex).toBeCloseTo(0.95, 2);
    expect(onHandPoseChange.mock.calls[0]?.[1]).toEqual({ kind: "preset" });

    fireEvent.click(screen.getByRole("button", { name: /검지/ }));
    const sliders = screen.getAllByRole("slider");
    const flexSlider = sliders.find((el) => el.getAttribute("min") === "0");
    const spreadSlider = sliders.find((el) => el.getAttribute("min") === "-100");
    expect(flexSlider).toBeTruthy();
    expect(spreadSlider).toBeTruthy();
    if (flexSlider) fireEvent.change(flexSlider, { target: { value: "25" } });
    expect(onHandPoseChange.mock.calls.at(-1)?.[0].index.flex).toBe(0.25);
    expect(onHandPoseChange.mock.calls.at(-1)?.[1]).toEqual({ kind: "finger", finger: "index", field: "flex" });
    if (spreadSlider) fireEvent.change(spreadSlider, { target: { value: "-25" } });
    expect(onHandPoseChange.mock.calls.at(-1)?.[0].index.spread).toBe(-0.25);
    expect(onHandPoseChange.mock.calls.at(-1)?.[1]).toEqual({ kind: "finger", finger: "index", field: "spread" });
    fireEvent.click(screen.getByTitle("손 포즈 초기화"));
    expect(onHandPoseChange.mock.calls.at(-1)?.[1]).toEqual({ kind: "preset" });
  });

  it("마네킹 패널에서 손 포즈 프리셋 및 손가락 슬라이더 조작 시 실시간 손가락 본(setBodySpec · setEcorcheState)을 갱신한다", async () => {
    render(
      <StudioMannequinPoserPanel
        open
        presentation="page"
        onClose={vi.fn()}
        onInsert={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(sceneMocks.setBodySpec).toHaveBeenCalled();
    });

    const summary = screen.getByText("손 포즈 프리셋");
    const details = summary.closest("details");
    expect(details).toBeTruthy();
    if (details) details.open = true;

    sceneMocks.setBodySpec.mockClear();
    sceneMocks.setEcorcheState.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "주먹 쥐기" }));

    await waitFor(() => {
      expect(sceneMocks.setBodySpec).toHaveBeenCalled();
      expect(sceneMocks.setEcorcheState).toHaveBeenCalled();
    });

    const latestEcorcheCall = sceneMocks.setEcorcheState.mock.calls.at(-1)?.[0] as {
      fingerPose: Record<"left" | "right", { index: readonly [number, number, number] }>;
      rightSplayDeg: { index?: number };
    };
    expect(latestEcorcheCall.fingerPose.right.index[0]).toBe(95);
    expect(latestEcorcheCall.fingerPose.left.index).toEqual([95, 95, 95]);
    expect(sceneMocks.setBodySpec.mock.calls.at(-1)?.[0].fingerPose?.left.index).toEqual([95, 95, 95]);
    expect(sceneMocks.setBodySpec.mock.calls.at(-1)?.[0].fingerPose?.right.index).toEqual([95, 95, 95]);

    fireEvent.click(screen.getByRole("button", { name: /검지/ }));
    const sliders = screen.getAllByRole("slider");
    const spreadSlider = sliders.find((el) => el.getAttribute("min") === "-100");
    expect(spreadSlider).toBeTruthy();
    if (spreadSlider) {
      fireEvent.change(spreadSlider, { target: { value: "50" } });
    }

    await waitFor(() => {
      const updated = sceneMocks.setEcorcheState.mock.calls.at(-1)?.[0] as {
        leftSplayDeg: { index?: number };
        rightSplayDeg: { index?: number };
      };
      expect(updated.rightSplayDeg.index).toBe(9);
      expect(updated.leftSplayDeg.index).toBe(9);
    });

    fireEvent.click(screen.getByRole("button", { name: "되돌리기 (2개 가능)" }));
    expect(sceneMocks.setEcorcheState.mock.calls.at(-1)?.[0]?.rightSplayDeg).toEqual(latestEcorcheCall.rightSplayDeg);
    expect(sceneMocks.setBodySpec.mock.calls.at(-1)?.[0].fingerPose?.right.index).toEqual([95, 95, 95]);
    fireEvent.click(screen.getByRole("button", { name: "다시실행 (1개 가능)" }));
    expect(sceneMocks.setEcorcheState.mock.calls.at(-1)?.[0]?.rightSplayDeg?.index).toBe(9);
    const tabs = within(screen.getByRole("navigation", { name: "데생 인형 설정 탭" }));
    fireEvent.click(tabs.getByRole("button", { name: /^체형$/u }));
    fireEvent.click(tabs.getByRole("button", { name: /^포즈$/u }));
    const restoredDetails = screen.getByText("손 포즈 프리셋").closest("details");
    if (restoredDetails) restoredDetails.open = true;
    fireEvent.click(screen.getByRole("button", { name: /검지/ }));
    const restoredSliders = screen.getAllByRole<HTMLInputElement>("slider");
    expect(restoredSliders.find((slider) => slider.getAttribute("min") === "0")?.value).toBe("95");
    expect(restoredSliders.find((slider) => slider.getAttribute("min") === "-100")?.value).toBe("50");
  });

  it("벌림이 0인 상태에서 굽힘만 변경해도 실제 본 스펙에 양손 손가락 각도가 반영된다", async () => {
    render(<StudioMannequinPoserPanel open presentation="page" onClose={vi.fn()} onInsert={vi.fn()} />);
    await waitFor(() => expect(sceneMocks.setBodySpec).toHaveBeenCalled());
    const details = screen.getByText("손 포즈 프리셋").closest("details");
    if (details) details.open = true;
    fireEvent.click(screen.getByRole("button", { name: /검지/ }));
    const flexSlider = screen.getAllByRole("slider").find((el) => el.getAttribute("min") === "0");
    expect(flexSlider).toBeTruthy();
    sceneMocks.setBodySpec.mockClear();
    if (flexSlider) fireEvent.change(flexSlider, { target: { value: "37" } });

    await waitFor(() => {
      const spec = sceneMocks.setBodySpec.mock.calls.at(-1)?.[0];
      expect(spec?.fingerPose?.left.index).toEqual([37, 37, 37]);
      expect(spec?.fingerPose?.right.index).toEqual([37, 37, 37]);
      expect(spec?.fingerPose?.left.middle).toEqual([0, 0, 0]);
    });
    const ecorche = sceneMocks.setEcorcheState.mock.calls.at(-1)?.[0];
    expect(ecorche?.leftSplayDeg).toEqual({});
    expect(ecorche?.rightSplayDeg).toEqual({});
  });

  it("반대쪽 팔을 복사한 뒤 체형을 바꿔도 이전 오른손 접촉이 되살아나지 않는다", async () => {
    render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} />);
    await waitFor(() => expect(sceneMocks.setBodySpec).toHaveBeenCalled());
    const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
    const chin = () => screen.getByRole("button", { name: "턱 괴기" }).getAttribute("aria-pressed");
    const arm = () => vi.mocked(sceneHandle.setPose).mock.lastCall?.[0].joints.rightUpperArm;
    click(/^관절/u);
    click("턱 괴기");
    const touching = arm();
    expect(chin()).toBe("true");
    click("추가 포즈 도구");
    fireEvent.click(screen.getByTestId("quick-mirror-copy-lr-btn"));
    const copied = arm();
    expect(copied).not.toEqual(touching);
    expect(chin()).toBe("false");
    click(/^되돌리기 \(/u);
    expect(chin()).toBe("true");
    click(/^다시실행 \(/u);
    expect(chin()).toBe("false");
    expect(arm()).toEqual(copied);
    click(/^체형/u);
    click("5두신 SD");
    expect(sceneMocks.setBodySpec.mock.lastCall?.[0].params.headCount).toBe(5);
    expect(arm()).toEqual(copied);
    click(/^관절/u);
    expect(chin()).toBe("false");
  });

  it("모든 관절 초기화는 양손 굽힘·벌림까지 한 번에 복원하고 저장 후 다시 열어도 상대 손은 보존한다", async () => {
    storage.load.mockResolvedValueOnce({
      ...actor, hands: resolveStudioMannequinLibraryHandState("hand-peace"),
      partner: { ...actor, offset: [0.76, 0, 0], yawRad: -0.4, handPresetId: "hand-fist" },
    });
    const open = async () => {
      const view = render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} />);
      await waitFor(() => expect(screen.getByRole("button", { name: "3D 데생 인형 닫기" })).toHaveProperty("disabled", false));
      return view;
    };
    const hands = () => sceneMocks.setEcorcheState.mock.lastCall?.[0];
    const first = await open();
    // 닫기 버튼은 저장소 응답 시 열리지만, 손의 GPU 반영은 그 다음 효과에서 일어난다.
    await waitFor(() => expect(hands()?.fingerPose?.left?.ring).toEqual([100, 100, 100]));
    const peace = hands();
    expect(peace?.rightSplayDeg?.index).toBeTruthy();
    fireEvent.click(screen.getByTitle("모든 관절 초기화"));
    const reset = hands();
    expect(reset?.fingerPose?.left?.ring).toEqual([0, 0, 0]);
    expect(reset?.fingerPose?.right?.ring).toEqual([0, 0, 0]);
    expect(reset?.leftSplayDeg).toEqual({});
    expect(reset?.rightSplayDeg).toEqual({});
    fireEvent.click(screen.getByRole("button", { name: "되돌리기 (1개 가능)" }));
    expect(hands()).toEqual(peace);
    fireEvent.click(screen.getByRole("button", { name: "다시실행 (1개 가능)" }));
    expect(hands()).toEqual(reset);
    first.unmount();

    const saved = storage.save.mock.lastCall?.[0];
    if (!saved) throw new Error("초기화한 손이 저장되지 않았습니다.");
    expect(saved.hands).toBeUndefined();
    expect(saved.partner?.handPresetId).toBe("hand-fist");
    const restored = parseStudioMannequinState(serializeStudioMannequinState(saved));
    expect(restored?.partner?.handPresetId).toBe("hand-fist");
    storage.load.mockResolvedValueOnce(restored);
    sceneMocks.setEcorcheState.mockClear();
    await open();
    await waitFor(() => expect(hands()).toEqual(reset));
  });

  it("라이브러리 손 프리셋을 한 번에 취소·재실행해 양손 굽힘·벌림·손목과 접촉을 복원한다", async () => {
    const { container } = render(<StudioMannequinPoserPanel open presentation="page" onClose={vi.fn()} onInsert={vi.fn()} />);
    await waitFor(() => expect(sceneMocks.setBodySpec).toHaveBeenCalled());
    const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
    const tabs = within(screen.getByRole("navigation", { name: "데생 인형 설정 탭" }));
    const showTab = (name: string) => fireEvent.click(tabs.getByRole("button", { name }));
    const readHands = () => {
      const pose = vi.mocked(sceneHandle.setPose).mock.lastCall?.[0];
      const state = sceneMocks.setEcorcheState.mock.lastCall?.[0];
      if (!pose || !state) throw new Error("손 모양이 장면에 도달하지 않았습니다.");
      showTab("관절");
      const contact = screen.getByRole("button", { name: "턱 괴기" }).getAttribute("aria-pressed");
      showTab("포즈");
      return {
        bones: sceneMocks.setBodySpec.mock.lastCall?.[0].fingerPose,
        leftSplay: state.leftSplayDeg,
        rightSplay: state.rightSplayDeg,
        leftWrist: pose.joints.leftHand,
        rightWrist: pose.joints.rightHand,
        contact,
      };
    };
    const applyPreset = (id: string) => {
      fireEvent.change(screen.getByLabelText("포즈 라이브러리 검색"), { target: { value: id } });
      const card = container.querySelector(`[data-studio-pose-library-entry="mannequin:${id}"] button`);
      if (!card) throw new Error(`손 프리셋 카드가 없습니다: ${id}`);
      fireEvent.click(card);
    };

    showTab("매직 포저");
    click("손");
    click("왼손");
    click("손바닥 펼침");
    click("오른손");
    click("브이(피스)");
    showTab("관절");
    click("턱 괴기");
    const original = readHands();
    expect(original.bones?.left).not.toEqual(original.bones?.right);
    expect(original.leftSplay).not.toEqual(original.rightSplay);
    expect(original.contact).toBe("true");

    applyPreset("hand-fist");
    const fist = readHands();
    expect(fist.bones?.left.index).toEqual([100, 100, 100]);
    expect(fist.bones?.right.index).toEqual([100, 100, 100]);
    expect(fist.leftWrist).not.toEqual(original.leftWrist);
    expect(fist.contact).toBe("false");
    applyPreset("hand-peace");
    const peace = readHands();
    expect(peace.bones?.right.index).toEqual([0, 0, 0]);
    expect(peace.rightSplay).not.toEqual(fist.rightSplay);

    click(/^되돌리기/u);
    expect(readHands()).toEqual(fist);
    click(/^되돌리기/u);
    expect(readHands()).toEqual(original);
    click(/^다시실행/u);
    expect(readHands()).toEqual(fist);
    click(/^다시실행/u);
    expect(readHands()).toEqual(peace);
    click(/^되돌리기/u);
    applyPreset("hand-open");
    expect(screen.getByRole("button", { name: "다시실행" })).toHaveProperty("disabled", true);
  });
});
