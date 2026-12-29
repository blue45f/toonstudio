// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  resetStudioDestructiveActionLedger,
  setStudioDestructiveConfirmPresenter,
  type StudioDestructiveActionRequest,
} from "../workspace/destructive-action-preview";

import { computeStudioMannequinJointFrames } from "./studio-mannequin-forward-kinematics";
import { STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, STUDIO_MANNEQUIN_JOINT_IDS, buildStudioMannequinSpec, type StudioMannequinJointId } from "./studio-mannequin-model";
import { STUDIO_MANNEQUIN_DEFAULT_LIGHTING_PLAN } from "./studio-mannequin-lighting";
import { groundStudioMannequinPresetPoseForBody, measureStudioMannequinBodyFloor } from "./studio-mannequin-pose-ground-contact";
import { STUDIO_MANNEQUIN_POSE_PRESETS, normalizeStudioMannequinPose, type StudioMannequinPose } from "./studio-mannequin-poses";

import { Studio3dPoseQuickGizmoBar } from "./Studio3dPoseQuickGizmoBar";
import { snapshotStudioMannequinLightingPlan, type StudioMannequinSceneHandle } from "./studio-mannequin-scene";
import { parseStudioMannequinImportedState, type StudioMannequinImportedState } from "./imported-rig/studio-mannequin-imported-state";
import { useI18n } from "@/shared/lib/i18n";

// Three.js 뷰포트는 jsdom 에서 만들 수 없으니 씬 계층 전체를 결정적 스텁으로 대체한다.
// (경로 계약: StudioMannequinPoserPanel 은 씬을 오직 이 모듈을 통해서만 만든다.)
const setEcorcheState = vi.fn<NonNullable<StudioMannequinSceneHandle["setEcorcheState"]>>();
const setPartner = vi.fn<NonNullable<StudioMannequinSceneHandle["setPartner"]>>();
const sceneHandle: StudioMannequinSceneHandle = {
  setEcorcheState,
  setPartner,
  setActiveFigure: vi.fn(),
  setBodySpec: vi.fn(),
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
    // 래스터는 dpr×배율 슈퍼샘플 — 논리 뷰 크기가 함께 전달돼야 캔버스에 논리 크기로 삽입된다.
    displayWidth: 320,
    displayHeight: 240,
  })),
  dispose: vi.fn(),
};

const createScene = vi.fn((_options: unknown) => sceneHandle);

const webcamRuntimeMocks = vi.hoisted(() => ({
  dispose: vi.fn(),
  init: vi.fn(),
}));
const handRuntimeMocks = vi.hoisted(() => ({
  dispose: vi.fn(),
  init: vi.fn(),
}));
const persistenceRuntimeMocks = vi.hoisted(() => ({
  load: vi.fn<() => Promise<unknown>>(async () => null),
  save: vi.fn(async (state: unknown) => state),
}));
const photoPoseScannerMocks = vi.hoisted(() => {
  const worldLandmarks = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
    presence: 0.95,
  }));
  Object.assign(worldLandmarks[11]!, { x: 0.4, y: 0.25 });
  Object.assign(worldLandmarks[12]!, { x: 0.6, y: 0.25 });
  Object.assign(worldLandmarks[13]!, { x: 0.3, y: 0.45 });
  Object.assign(worldLandmarks[14]!, { x: 0.7, y: 0.45 });
  Object.assign(worldLandmarks[15]!, { x: 0.2, y: 0.65 });
  Object.assign(worldLandmarks[16]!, { x: 0.8, y: 0.65 });
  Object.assign(worldLandmarks[23]!, { x: 0.44, y: 0.55 });
  Object.assign(worldLandmarks[24]!, { x: 0.56, y: 0.55 });
  Object.assign(worldLandmarks[25]!, { x: 0.43, y: 0.75 });
  Object.assign(worldLandmarks[26]!, { x: 0.57, y: 0.75 });
  Object.assign(worldLandmarks[27]!, { x: 0.42, y: 0.95 });
  Object.assign(worldLandmarks[28]!, { x: 0.58, y: 0.95 });
  Object.assign(worldLandmarks[29]!, { x: 0.42, y: 0.98, z: 0.08 });
  Object.assign(worldLandmarks[30]!, { x: 0.58, y: 0.98, z: 0.08 });
  const confidence = {
    overall: 0.9,
    coverage: 1,
    quality: "high" as const,
    groups: { torso: 0.9, leftArm: 0.9, rightArm: 0.9, leftLeg: 0.9, rightLeg: 0.9 },
    joints: {
      leftShoulder: 0.9,
      rightShoulder: 0.9,
      leftElbow: 0.9,
      rightElbow: 0.9,
      leftWrist: 0.9,
      rightWrist: 0.9,
      leftHip: 0.9,
      rightHip: 0.9,
      leftKnee: 0.9,
      rightKnee: 0.9,
      leftAnkle: 0.9,
      rightAnkle: 0.9,
    },
    lowConfidenceGroups: [] as const,
  };
  const payload = {
    sourceName: "photo-a.png",
    bones: {},
    landmarks: worldLandmarks,
    worldLandmarks,
    confidence,
    fingerEdits: {},
    detectedHandSides: [] as const,
  };
  // 손바닥이 화면 오른쪽을 향하도록 돌린 합성 손 21점.
  const palmPoints: Array<[number, number, number]> = [
    [0, 0, 0],
    [0.06, 0.02, -0.01], [0.09, 0.05, -0.02], [0.11, 0.08, -0.02], [0.13, 0.11, -0.02],
    [0.045, 0.1, 0], [0.045, 0.16, 0], [0.045, 0.21, 0], [0.045, 0.25, 0],
    [0, 0.11, 0], [0, 0.18, 0], [0, 0.24, 0], [0, 0.29, 0],
    [-0.015, 0.1, 0], [-0.015, 0.16, 0], [-0.015, 0.2, 0], [-0.015, 0.24, 0],
    [-0.045, 0.09, 0], [-0.045, 0.14, 0], [-0.045, 0.18, 0], [-0.045, 0.21, 0],
  ];
  const rotatedPalm = (side: "left" | "right") => {
    const sign = side === "left" ? 1 : -1;
    return palmPoints.map(([x, y, z]) => ({ x: -z, y, z: sign * x }));
  };
  // 뒷모습으로 의자에 앉듯 무릎을 굽힌 사람. 몸이 얼마나 내려왔는지는 사진 좌표에 없다.
  const crouching = worldLandmarks.map((point) => ({ ...point }));
  for (const [side, x] of [[0, 0.42], [1, 0.58]] as const) {
    Object.assign(crouching[25 + side]!, { x, y: 0.55, z: 0.2 });
    Object.assign(crouching[27 + side]!, { x, y: 0.75, z: 0.2 });
    Object.assign(crouching[29 + side]!, { x, y: 0.78, z: 0.15 });
    Object.assign(crouching[31 + side]!, { x, y: 0.78, z: 0.3 });
  }
  return {
    payload,
    crouching: { ...payload, landmarks: crouching, worldLandmarks: crouching },
    arms: { ...payload, applyScope: "arms" as const },
    upper: { ...payload, applyScope: "upper" as const },
    lowPayload: {
      ...payload,
      sourceName: "photo-low.png",
      confidence: { ...confidence, overall: 0.3, coverage: 0.25, quality: "low" as const },
    },
    handPayload: {
      ...payload,
      sourceName: "photo-hands.png",
      handDetections: [
        { side: "left", handedness: "Left", worldLandmarks: rotatedPalm("left") },
        { side: "right", handedness: "Right", worldLandmarks: rotatedPalm("right") },
      ],
    },
  };
});

vi.mock("./studio-mannequin-scene", () => ({
  createStudioMannequinScene: (options: unknown) => createScene(options),
}));

vi.mock("./studio-mannequin-webcam-tracking", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./studio-mannequin-webcam-tracking")>();
  return {
    ...actual,
    disposeStudioMannequinPoseLandmarker: webcamRuntimeMocks.dispose,
    initStudioMannequinPoseLandmarker: webcamRuntimeMocks.init,
  };
});

vi.mock("./studio-mannequin-hand-tracking", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./studio-mannequin-hand-tracking")>();
  return {
    ...actual,
    disposeStudioMannequinHandLandmarker: handRuntimeMocks.dispose,
    initStudioMannequinHandLandmarker: handRuntimeMocks.init,
  };
});

vi.mock("./imported-rig/studio-mannequin-imported-loader-lazy", async (importOriginal) => ({
  ...await importOriginal<typeof import("./imported-rig/studio-mannequin-imported-loader-lazy")>(),
  restoreStudioMannequinImportedModel: async ({ model }: { model: unknown }) => ({ model, dispose: () => undefined }),
}));

vi.mock("./studio-mannequin-bg3d-preset-sqlite-repository", () => ({
  getProductStudioMannequinStateSqliteRepository: () => ({
    authority: "sqlite",
    load: persistenceRuntimeMocks.load,
    save: persistenceRuntimeMocks.save,
  }),
}));

vi.mock("../vrm/StudioVrmPhotoPoseScanner", () => ({
  StudioVrmPhotoPoseScanner: ({ disabled, onApply }: {
    disabled?: boolean;
    onApply: (payload: (typeof photoPoseScannerMocks)[keyof typeof photoPoseScannerMocks]) => boolean;
  }) => (
    <div aria-label="사진 포즈 스캐너">
      <button type="button" disabled={disabled} onClick={() => onApply(photoPoseScannerMocks.payload)}>테스트 사진 포즈 적용</button>
      <button type="button" disabled={disabled} onClick={() => onApply(photoPoseScannerMocks.lowPayload)}>테스트 낮은 신뢰도 포즈 적용</button>
      <button type="button" disabled={disabled} onClick={() => onApply(photoPoseScannerMocks.handPayload)}>테스트 손 포함 사진 포즈 적용</button>
      <button type="button" disabled={disabled} onClick={() => onApply(photoPoseScannerMocks.crouching)}>무릎을 굽힌 사진 포즈 적용</button>
      <button type="button" disabled={disabled} onClick={() => onApply(photoPoseScannerMocks.arms)}>사진에서 팔만 적용</button>
      <button type="button" disabled={disabled} onClick={() => onApply(photoPoseScannerMocks.upper)}>사진에서 상체만 적용</button>
    </div>
  ),
}));

const { StudioMannequinPoserPanel } = await import("./StudioMannequinPoserPanel");

const originalMediaDevicesDescriptor = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
const originalSecureContextDescriptor = Object.getOwnPropertyDescriptor(window, "isSecureContext");

beforeEach(() => {
  persistenceRuntimeMocks.load.mockReset().mockResolvedValue(null);
  persistenceRuntimeMocks.save.mockReset().mockImplementation(async (state: unknown) => state);
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  localStorage.clear();
  vi.restoreAllMocks();
  resetStudioDestructiveActionLedger();
  vi.clearAllMocks();
  webcamRuntimeMocks.init.mockReset();
  webcamRuntimeMocks.dispose.mockReset();
  handRuntimeMocks.init.mockReset();
  handRuntimeMocks.dispose.mockReset();
  if (originalMediaDevicesDescriptor) {
    Object.defineProperty(navigator, "mediaDevices", originalMediaDevicesDescriptor);
  } else {
    Reflect.deleteProperty(navigator, "mediaDevices");
  }
  if (originalSecureContextDescriptor) {
    Object.defineProperty(window, "isSecureContext", originalSecureContextDescriptor);
  } else {
    Reflect.deleteProperty(window, "isSecureContext");
  }
});

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

function renderPanel(overrides: {
  onClose?: () => void;
  onInsert?: (result: unknown) => boolean | void | Promise<boolean | void>;
  presentation?: "modal" | "page";
  skipUnmountFlushRef?: { current: boolean };
} = {}) {
  return render(
    <StudioMannequinPoserPanel
      open
      presentation={overrides.presentation}
      onClose={overrides.onClose ?? vi.fn()}
      onInsert={overrides.onInsert ?? vi.fn()}
      skipUnmountFlushRef={overrides.skipUnmountFlushRef}
    />,
  );
}

async function waitForPersistenceReady(): Promise<void> {
  await waitFor(() => {
    expect(
      (screen.getByRole("button", { name: "3D 데생 인형 닫기" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });
}

function installWebcamBrowserStubs(getUserMedia: ReturnType<typeof vi.fn>): void {
  Object.defineProperty(window, "isSecureContext", {
    configurable: true,
    value: true,
  });
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia },
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 17);
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);
}

function installHandWebcamStubs(getUserMedia: ReturnType<typeof vi.fn>): void {
  installWebcamBrowserStubs(getUserMedia);
  webcamRuntimeMocks.init.mockResolvedValue({ detectForVideo: vi.fn(() => ({ landmarks: [] })), close: vi.fn() });
  handRuntimeMocks.init.mockResolvedValue({ detectForVideo: vi.fn(() => ({ landmarks: [] })), close: vi.fn() });
}

function openPoseHandWebcamButton(): HTMLElement {
  const details = screen.getByText("손 포즈 프리셋").closest("details");
  if (!details) throw new Error("손 포즈 프리셋 영역이 없습니다.");
  details.open = true;
  return screen.getByRole("button", { name: "웹캠 손 인식 시작" });
}

/** 카메라 탭을 열고 웹캠(신체 추적)을 시작한 뒤, 손 토글 테스트의 전제 조건을 만든다. */
async function openCameraTabAndStartWebcam(): Promise<void> {
  const stream = {
    getTracks: () => [{ stop: vi.fn() }],
  } as unknown as MediaStream;
  installWebcamBrowserStubs(vi.fn().mockResolvedValue(stream));
  webcamRuntimeMocks.init.mockResolvedValue({
    detectForVideo: vi.fn(() => ({ landmarks: [] })),
    close: vi.fn(),
  });

  renderPanel();
  fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
  fireEvent.click(screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" }));

  await waitFor(() => {
    expect(screen.getByRole("button", { name: "실시간 동작 인식 중지" })).toBeTruthy();
  });
}

/** 웹캠(과 손 추적)을 켜고, 인식 결과를 주며 프레임을 넘기는 함수를 돌려준다. */
async function startTrackedWebcam(detectBody: () => unknown, detectHands?: () => unknown): Promise<(frames: number) => Promise<void>> {
  const scheduled: FrameRequestCallback[] = [];
  installWebcamBrowserStubs(vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }));
  vi.mocked(window.requestAnimationFrame).mockImplementation((callback) => scheduled.push(callback));
  webcamRuntimeMocks.init.mockResolvedValue({ detectForVideo: detectBody, close: vi.fn() });
  fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
  fireEvent.click(screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" }));
  await screen.findByRole("button", { name: "실시간 동작 인식 중지" });
  if (detectHands) {
    handRuntimeMocks.init.mockResolvedValue({ detectForVideo: detectHands, close: vi.fn() });
    fireEvent.click(screen.getByRole("button", { name: "라이브 손 트래킹" }));
    await screen.findByRole("button", { name: "라이브 손 트래킹 ON" });
  }
  const video = document.querySelector("video");
  if (!video) throw new Error("expected the hidden webcam video element");
  // 단추가 먼저 바뀌고 프레임 고리는 그다음에 걸린다.
  await waitFor(() => expect(scheduled).not.toHaveLength(0));
  let time = 0;
  Object.defineProperty(video, "readyState", { configurable: true, value: 4 });
  Object.defineProperty(video, "currentTime", { configurable: true, get: () => ++time });
  return async (frames) => {
    for (let frame = 0; frame < frames; frame += 1) {
      await act(async () => { for (const callback of scheduled.splice(0)) callback(performance.now()); });
    }
  };
}

/** 주인공이나 상대 자리에 가져온 모델이 바닥에서 12cm 떠 있는 장면을 연다. */
async function openImportedModel(figure: "lead" | "partner"): Promise<StudioMannequinPose> {
  const params = STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose = normalizeStudioMannequinPose({ joints: {}, pelvisOffset: [0, 0.12, 0] });
  const imported = parseStudioMannequinImportedState({ [figure]: {
    version: 1, calibration: "canonical-rest-v1", joints: Object.fromEntries(STUDIO_MANNEQUIN_JOINT_IDS.map((id, index) => [id, `0/${index}`])),
    model: { id: "model-1", name: "model.glb", mime: "model/gltf-binary", byteSize: 2000, hash: `sha256:${"a".repeat(64)}`,
      rights: { status: "unknown", commercialUse: false, attributionRequired: false }, source: "upload" },
  } });
  if (!imported) throw new Error("가져온 모델의 저장 형식이 맞지 않습니다.");
  let models: StudioMannequinImportedState | undefined;
  createScene.mockReturnValueOnce({ ...sceneHandle, importedModels: {
    getState: () => models, hasFigure: () => true, canEditJoint: () => true, loadContext: () => ({ host: document.createElement("div") }),
    apply: vi.fn(), remove: vi.fn(), restore: () => { models = imported; },
  } });
  persistenceRuntimeMocks.load.mockResolvedValueOnce({ params, pose, imported, partner: { params, pose, offset: [0.76, 0, 0], yawRad: 0 } });
  await act(async () => { renderPanel(); });
  await waitForPersistenceReady();
  return pose;
}

const shownPose = (): StudioMannequinPose => vi.mocked(sceneHandle.setPose).mock.lastCall![0];
const framesOf = (pose: StudioMannequinPose) => computeStudioMannequinJointFrames(buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS), pose);

/** 이 자세로 선 인형에서 두 관절을 잇는 방향. y는 위쪽이다. */
function limbOf(pose: StudioMannequinPose, from: StudioMannequinJointId, to: StudioMannequinJointId): number[] {
  const frames = framesOf(pose);
  const [start, end] = [frames.get(from)!.position, frames.get(to)!.position];
  const length = Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2]);
  return end.map((value, axis) => (value - start[axis]!) / length);
}

/** 손바닥이 화면 오른쪽을 보면 1, 왼쪽을 보면 -1. */
const palmToTheRight = (pose: StudioMannequinPose, side: "left" | "right"): number => framesOf(pose).get(`${side}Hand`)!.rotation[2];

describe("StudioMannequinPoserPanel", () => {
  it("닫혀 있으면 아무것도 렌더링하지 않는다", () => {
    render(<StudioMannequinPoserPanel open={false} onClose={vi.fn()} onInsert={vi.fn()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(createScene).not.toHaveBeenCalled();
  });

  it("열리면 다이얼로그·탭·뷰포트를 렌더링하고 씬을 한 번 만든다", () => {
    renderPanel();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("3D 데생 인형")).toBeTruthy();
    for (const label of ["인형 외형", "체형", "포즈", "관절", "카메라"]) {
      expect(screen.getByRole("button", { name: new RegExp(`^${label}`) })).toBeTruthy();
    }
    expect(createScene).toHaveBeenCalledTimes(1);
  });

  it("추가 포즈 도구를 접었다 열어도 손 프리셋과 조작 모드를 유지한다", () => {
    renderPanel();
    const toggle = screen.getByRole("button", { name: "추가 포즈 도구" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const targets = toggle.getAttribute("aria-controls")?.split(" ") ?? [];
    expect(targets).toHaveLength(2);
    expect(targets.every(id => document.getElementById(id))).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByTestId("quick-gizmo-mode-screen-drag-ik"));
    fireEvent.click(screen.getByText(/핀 고정 · 부위 · 손 파지/u));
    fireEvent.click(screen.getByTestId("quick-hand-grip-fist"));
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(screen.getByTestId("quick-hand-grip-fist").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("quick-gizmo-mode-screen-drag-ik").getAttribute("aria-pressed")).toBe("true");
    expect(createScene).toHaveBeenCalledTimes(1);
  });

  it("빠른 손 모양의 손목·마디·벌림과 선택 버튼을 한 단계로 되돌리고 복원한다", async () => {
    renderPanel();
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: "추가 포즈 도구" }));
    fireEvent.click(screen.getByText(/핀 고정 · 부위 · 손 파지/u));
    const open = screen.getByTestId("quick-hand-grip-open-hand");
    const coffee = screen.getByTestId("quick-hand-grip-coffee-cup");
    const sceneState = () => ({
      pose: vi.mocked(sceneHandle.setPose).mock.lastCall?.[0],
      hands: setEcorcheState.mock.lastCall?.[0],
    });
    fireEvent.click(open);
    fireEvent.click(screen.getByTestId("quick-region-btn-fingers"));
    fireEvent.click(screen.getByRole("button", { name: "선택 관절 위 회전" }));
    const spread = sceneState();
    expect(spread.hands?.leftSplayDeg?.index).toBe(9);
    fireEvent.click(coffee);
    const grip = sceneState();
    expect(grip.hands?.leftSplayDeg?.index ?? 0).toBe(0);
    expect(grip.hands?.fingerPose?.right?.index).toEqual([62, 62, 62]);
    expect(grip.pose?.joints.rightHand).not.toEqual(spread.pose?.joints.rightHand);
    expect(screen.getByText("되돌리기 3 · 다시실행 0")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "되돌리기 (3개 가능)" }));
    expect(sceneState()).toEqual(spread);
    expect(open.getAttribute("aria-pressed")).toBe("true");
    expect(coffee.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "다시실행 (1개 가능)" }));
    expect(sceneState()).toEqual(grip);
    expect(coffee.getAttribute("aria-pressed")).toBe("true");
  });

  it("독립 화면에서 상대의 발목을 회전하고 초기화해도 주인공과 고정 핀을 보존한다", async () => {
    const params = STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS;
    persistenceRuntimeMocks.load.mockResolvedValueOnce({
      params, pose: normalizeStudioMannequinPose({ joints: { head: [0.2, 0, 0] } }),
      partner: { params, pose: normalizeStudioMannequinPose({ joints: {} }), offset: [0.76, 0, 0], yawRad: -0.4, handPresetId: "hand-peace" },
    });
    render(<StudioMannequinPoserPanel open presentation="page" onClose={vi.fn()} onInsert={vi.fn()}
      renderPageQuickGizmoBar={controls => <Studio3dPoseQuickGizmoBar {...controls} />} />);
    const stage = document.querySelector<HTMLElement>('[data-studio-mannequin-stage="true"]');
    if (!stage) throw new Error("데생 인형 무대를 찾지 못했어요.");
    const partner = await within(stage).findByRole("button", { name: "상대" });
    // 저장된 포즈는 화면을 그린 다음에 무대로 넘어간다. 그 전에 읽으면 주인공의 처음 빈 포즈를 기준으로 삼는다.
    await waitFor(() => expect(vi.mocked(sceneHandle.setPose).mock.lastCall?.[0].joints.head?.[0]).toBeCloseTo(0.2));
    const leadPose = vi.mocked(sceneHandle.setPose).mock.lastCall;
    const pin = screen.getByTestId("quick-pin-feet-btn");
    fireEvent.click(pin);
    expect(pin.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(partner);
    expect(pin).toHaveProperty("disabled", true);
    expect(pin.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: /^관절/ }));
    fireEvent.change(screen.getByRole("combobox", { name: /관절 선택/u }), { target: { value: "leftFoot" } });
    expect(sceneHandle.selectJoint).toHaveBeenLastCalledWith("leftFoot", "partner");
    fireEvent.click(screen.getByRole("button", { name: "선택 관절 위 회전" }));
    const rotated = setPartner.mock.lastCall?.[0]?.pose.joints.leftFoot;
    expect(rotated?.[0]).toBeLessThan(0);
    fireEvent.click(screen.getByTestId("quick-gizmo-mode-screen-drag-ik"));
    fireEvent.click(screen.getByRole("button", { name: "선택 관절 위 회전" }));
    const moved = setPartner.mock.lastCall?.[0];
    expect(moved?.pose.joints.leftFoot).not.toEqual(rotated);
    expect(moved?.hands?.fingerPose.right?.ring).toEqual([100, 100, 100]);
    expect(moved?.hands?.leftSplayDeg.index).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^포즈$/u }));
    fireEvent.click(screen.getByTitle("모든 관절 초기화"));
    const reset = setPartner.mock.lastCall?.[0];
    expect(reset?.pose.joints.leftFoot?.[0] ?? 0).toBe(0);
    expect(reset?.hands?.fingerPose.right?.ring).toEqual([0, 0, 0]);
    expect(reset?.hands?.leftSplayDeg).toEqual({});
    fireEvent.click(screen.getByRole("button", { name: /^되돌리기 \(/u }));
    expect(setPartner.mock.lastCall?.[0]).toEqual(moved);
    fireEvent.click(screen.getByRole("button", { name: /^다시실행 \(/u }));
    expect(setPartner.mock.lastCall?.[0]).toEqual(reset);
    expect(vi.mocked(sceneHandle.setPose).mock.lastCall).toBe(leadPose);
    fireEvent.click(within(stage).getByRole("button", { name: "주인공" }));
    expect(pin.getAttribute("aria-pressed")).toBe("true");
  });

  it("공동 프리셋 뒤 한 인형의 검지만 드래그하면 상대를 되돌려도 그 손가락은 바뀌지 않는다", async () => {
    const actor = { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose: normalizeStudioMannequinPose({ joints: {} }) };
    persistenceRuntimeMocks.load.mockResolvedValueOnce({ ...actor, partner: { ...actor, offset: [0.76, 0, 0], yawRad: -0.4 } });
    renderPanel();
    await waitForPersistenceReady();
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    click("매직 포저");
    click("손");
    click("상대 오른손");
    click("손바닥 펼침");
    expect(setPartner.mock.lastCall?.[0]?.hands?.rightSplayDeg.index).toBe(9);
    click("주먹");
    expect(setPartner.mock.lastCall?.[0]?.hands?.rightSplayDeg).toEqual({});
    expect(setEcorcheState.mock.lastCall?.[0]?.rightSplayDeg).toEqual({});
    click("되돌리기 (2개 가능)");
    expect(setPartner.mock.lastCall?.[0]?.hands?.rightSplayDeg.index).toBe(9);
    expect(setEcorcheState.mock.lastCall?.[0]?.rightSplayDeg?.index).toBe(9);
    click("다시실행 (1개 가능)");
    click("상대 오른손");
    const slider = screen.getByLabelText(/검지/u);
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: "71" } });
    fireEvent.change(slider, { target: { value: "32" } });
    fireEvent.pointerUp(slider);
    expect(setEcorcheState.mock.lastCall?.[0]?.fingerPose?.right?.index).toEqual([32, 32, 32]);
    const settings = screen.getByRole("navigation", { name: "데생 인형 설정 탭" });
    fireEvent.click(within(settings).getByRole("button", { name: "포즈" }));
    click("상대 되돌리기");
    expect(setPartner.mock.lastCall?.[0]?.hands?.rightSplayDeg.index).toBe(9);
    expect(setEcorcheState.mock.lastCall?.[0]?.fingerPose?.right?.index).toEqual([32, 32, 32]);
    click("상대 다시 실행");
    click("되돌리기 (3개 가능)");
    expect(setEcorcheState.mock.lastCall?.[0]?.fingerPose?.right?.index).toEqual([100, 100, 100]);
    expect(setPartner.mock.lastCall?.[0]?.hands?.rightSplayDeg).toEqual({});
  });

  it("상대의 부위·회전·손 모양을 주인공과 구분하고 함께 적용을 켰을 때만 양쪽을 바꾼다", async () => {
    const actor = { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose: normalizeStudioMannequinPose({ joints: {} }) };
    persistenceRuntimeMocks.load.mockResolvedValueOnce({ ...actor, partner: { ...actor, offset: [0.76, 0, 0], yawRad: -0.4 } });
    renderPanel();
    await waitForPersistenceReady();
    const stage = document.querySelector<HTMLElement>('[data-studio-mannequin-stage="true"]');
    if (!stage) throw new Error("데생 인형 무대를 찾지 못했어요.");
    const switcher = within(stage).getByRole("group", { name: "조작할 인형" });
    fireEvent.click(within(switcher).getByRole("button", { name: "상대" }));
    fireEvent.click(screen.getByRole("button", { name: "추가 포즈 도구" }));
    fireEvent.click(screen.getByText(/핀 고정 · 부위 · 손 파지/u));
    const sync = screen.getByTestId("quick-multi-hand-sync-btn");
    expect(sync.getAttribute("aria-pressed")).toBe("false");
    const leadState = setEcorcheState.mock.lastCall;
    const leadPose = vi.mocked(sceneHandle.setPose).mock.lastCall;
    fireEvent.click(screen.getByTestId("quick-region-btn-fingers"));
    expect(sceneHandle.selectJoint).toHaveBeenLastCalledWith("rightHand", "partner");
    expect(screen.getByTestId("quick-body-region-select")).toHaveProperty("value", "fingers");
    fireEvent.click(screen.getByRole("button", { name: "선택 관절 위 회전" }));
    const rotated = setPartner.mock.lastCall?.[0]?.pose;
    expect(rotated?.joints.rightHand?.[0]).toBeLessThan(0);
    fireEvent.click(screen.getByTestId("quick-hand-grip-coffee-cup"));
    const partnerGrip = setPartner.mock.lastCall?.[0];
    expect(partnerGrip?.hands?.fingerPose?.left?.index).toEqual([62, 62, 62]);
    expect(setEcorcheState.mock.lastCall).toBe(leadState);
    expect(vi.mocked(sceneHandle.setPose).mock.lastCall).toBe(leadPose);
    fireEvent.click(screen.getByRole("button", { name: "상대 되돌리기" }));
    expect(setPartner.mock.lastCall?.[0]?.pose).toEqual(rotated);
    const redo = screen.getByRole("button", { name: "포즈 다시 실행" });
    expect(redo).toHaveProperty("disabled", false);
    fireEvent.click(redo);
    expect(setPartner.mock.lastCall?.[0]?.hands).toEqual(partnerGrip?.hands);
    expect(redo).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "포즈 되돌리기" }));
    expect(setPartner.mock.lastCall?.[0]?.pose).toEqual(rotated);
    expect(screen.getByTestId("quick-hand-grip-coffee-cup").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "상대 다시 실행" }));
    expect(setPartner.mock.lastCall?.[0]).toEqual(partnerGrip);
    fireEvent.click(sync);
    fireEvent.click(screen.getByTestId("quick-hand-grip-open-hand"));
    expect(setEcorcheState.mock.lastCall?.[0]?.leftSplayDeg).toEqual(setPartner.mock.lastCall?.[0]?.hands?.leftSplayDeg);
    expect(setEcorcheState.mock.lastCall?.[0]?.leftSplayDeg?.index).toBe(9);
    fireEvent.click(screen.getByRole("button", { name: "되돌리기 (3개 가능)" }));
    expect(setPartner.mock.lastCall?.[0]).toEqual(partnerGrip);
    expect(setEcorcheState.mock.lastCall?.[0]).toEqual(leadState?.[0]);
    fireEvent.click(screen.getByRole("button", { name: "다시실행 (1개 가능)" }));
    expect(setEcorcheState.mock.lastCall?.[0]?.leftSplayDeg?.index).toBe(9);
    expect(setPartner.mock.lastCall?.[0]?.hands?.leftSplayDeg.index).toBe(9);
    // 동기화 이후 따로 작업한 상대의 손을 주인공 쪽 되돌리기로 덮어쓰지 않는다.
    fireEvent.click(sync);
    fireEvent.click(screen.getByTestId("quick-hand-grip-phone-grip"));
    const separate = setPartner.mock.lastCall;
    fireEvent.click(within(switcher).getByRole("button", { name: "주인공" }));
    fireEvent.click(screen.getByRole("button", { name: "되돌리기 (1개 가능)" }));
    expect(setPartner.mock.lastCall).toBe(separate);
    expect(setEcorcheState.mock.lastCall?.[0]).toEqual(leadState?.[0]);
  });

  it("셰이퍼 탭은 독립 ToonStudio 레시피를 열고 지원되는 얼굴형을 씬에 반영한다", async () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /^인형 외형/ }));

    expect(screen.getByRole("tab", { name: "얼굴 레시피" })).toBeTruthy();
    expect(screen.queryByText("SHAPER")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "얼굴형" }));
    fireEvent.click(screen.getByRole("button", { name: /둥근 동안형/u }));
    await waitFor(() => {
      expect(sceneHandle.setBodySpec).toHaveBeenCalled();
    });
  });

  it("포즈 탭에 모든 프리셋 칩이 있고 클릭하면 씬에 포즈가 반영된다", async () => {
    renderPanel();
    for (const preset of STUDIO_MANNEQUIN_POSE_PRESETS) {
      expect(screen.getByRole("button", { name: preset.label })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("button", { name: "달리기" }));
    await waitFor(() => {
      expect(sceneHandle.setPose).toHaveBeenCalled();
    });
  });

  it("검증된 사진 landmark를 한 번의 포즈 스냅샷으로 적용하고 일반 되돌리기로 취소한다", async () => {
    renderPanel();
    await waitFor(() => expect(persistenceRuntimeMocks.load).toHaveBeenCalledTimes(1));
    vi.mocked(sceneHandle.setPose).mockClear();

    fireEvent.click(screen.getByRole("button", { name: "테스트 사진 포즈 적용" }));
    // 포즈 탭에는 프리셋 개수 안내(role=status)도 함께 있어 status 가 하나가 아니다 — 사진 포즈 결과는 내용으로 골라 읽는다.
    const photoPoseStatus = () =>
      screen.getAllByRole("status").find((node) => node.textContent?.includes("사진 포즈 적용됨"));
    await waitFor(() => {
      expect(photoPoseStatus()?.textContent).toContain("관절");
      expect(photoPoseStatus()?.textContent).toContain("신뢰도 90%");
      expect(sceneHandle.setPose).toHaveBeenCalledTimes(1);
    });
    const applied = vi.mocked(sceneHandle.setPose).mock.calls[0]?.[0];
    expect(applied?.joints.leftUpperArm).toBeDefined();
    expect(applied?.joints.rightUpperLeg).toBeDefined();

    // 사진 적용은 일반 포즈 히스토리에 기록되므로 상단 되돌리기 버튼으로 취소한다.
    expect(screen.getByText("되돌리기 1 · 다시실행 0")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /되돌리기/ }));
    await waitFor(() => expect(sceneHandle.setPose).toHaveBeenCalledTimes(2));
    expect(vi.mocked(sceneHandle.setPose).mock.calls[1]?.[0]).toEqual({
      joints: {},
      pelvisOffset: [0, 0, 0],
    });
    expect(screen.getByText("되돌리기 0 · 다시실행 1")).toBeTruthy();
  });

  it.each(["팔", "상체"])("상대에게 사진의 %s만 적용하고 해당 인물의 이력과 표시를 갱신한다", async (scope) => {
    const params = STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS;
    const pose = normalizeStudioMannequinPose({ joints: { spine: [0.2, 0, 0], leftUpperLeg: [0.3, 0, 0] }, pelvisOffset: [0, 0.12, 0] });
    persistenceRuntimeMocks.load.mockResolvedValueOnce({
      params, pose: normalizeStudioMannequinPose({ joints: {} }),
      partner: { params, pose, offset: [0.76, 0, 0], yawRad: -0.4, handPresetId: "hand-peace" },
    });
    // 복원 전 첫 프레임을 주연의 기준으로 잡지 않도록 저장소 응답과 장면 효과까지 마친다.
    await act(async () => { renderPanel(); });
    await waitForPersistenceReady();
    const stage = document.querySelector<HTMLElement>('[data-studio-mannequin-stage="true"]');
    if (!stage) throw new Error("인형 선택 영역이 없습니다.");
    const select = (name: string) => fireEvent.click(within(stage).getByRole("button", { name }));
    const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
    const before = setPartner.mock.lastCall?.[0];
    const lead = vi.mocked(sceneHandle.setPose).mock.lastCall;
    select("상대");
    click("테스트 낮은 신뢰도 포즈 적용");
    expect(setPartner.mock.lastCall?.[0]).toBe(before);
    click(`사진에서 ${scope}만 적용`);
    const applied = setPartner.mock.lastCall?.[0];
    expect(applied?.pose.joints.leftUpperArm).toBeDefined();
    expect(applied?.pose.joints.spine).toEqual(scope === "팔" ? pose.joints.spine : undefined);
    expect(applied?.pose.joints.leftUpperLeg).toEqual(pose.joints.leftUpperLeg);
    expect(applied?.pose.pelvisOffset).toEqual(pose.pelvisOffset);
    expect(applied?.hands).toEqual(before?.hands);
    expect(screen.getByText(/사진 포즈 적용됨/u).textContent).toContain(`관절 ${scope === "팔" ? 4 : 6}개`);
    select("주인공");
    expect(screen.queryByText(/사진 포즈 적용됨/u)).toBeNull();
    select("상대");
    click("되돌리기 (1개 가능)");
    expect(setPartner.mock.lastCall?.[0]).toEqual(before);
    expect(screen.queryByText(/사진 포즈 적용됨/u)).toBeNull();
    click("다시실행 (1개 가능)");
    expect(setPartner.mock.lastCall?.[0]).toEqual(applied);
    expect(vi.mocked(sceneHandle.setPose).mock.lastCall).toBe(lead);
  });

  it.each(["ON", "OFF"])("무릎을 굽힌 사진은 자동 접지가 %s여도 주인공과 상대를 각자의 체형대로 바닥에 놓는다", async (grounding) => {
    const params = STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, small = { ...params, heightCm: 120 };
    const pose = normalizeStudioMannequinPose({ joints: {} });
    persistenceRuntimeMocks.load.mockResolvedValueOnce({
      params, pose, partner: { params: small, pose, offset: [0.76, 0, 0], yawRad: 0, handPresetId: "hand-peace" },
    });
    await act(async () => { renderPanel(); });
    await waitForPersistenceReady();
    const stage = document.querySelector<HTMLElement>('[data-studio-mannequin-stage="true"]');
    if (!stage) throw new Error("인형 선택 영역이 없습니다.");
    if (grounding === "OFF") fireEvent.click(screen.getByRole("button", { name: /자동 접지 ON/ }));
    const apply = () => fireEvent.click(screen.getByRole("button", { name: "무릎을 굽힌 사진 포즈 적용" }));
    const lowest = (body: typeof params, shown: StudioMannequinPose) =>
      measureStudioMannequinBodyFloor(buildStudioMannequinSpec(body), shown).lowestY;

    apply();
    // 무릎을 굽히면 발이 골반 쪽으로 올라온다. 골반이 그만큼 내려와야 발이 바닥에 남는다.
    expect(shownPose().pelvisOffset[1]).toBeLessThan(-0.2);
    expect(lowest(params, shownPose())).toBeCloseTo(0, 6);
    fireEvent.click(within(stage).getByRole("button", { name: "상대" }));
    apply();
    const partner = setPartner.mock.lastCall?.[0];
    expect(partner?.pose.pelvisOffset[1]).toBeLessThan(-0.1);
    expect(lowest(small, partner!.pose)).toBeCloseTo(0, 6);
  });

  it.each(["lead", "partner"] as const)("가져온 모델(%s)은 인형의 체형으로 재지 않고, 무릎을 굽힌 사진을 입혀도 있던 높이에 둔다", async (figure) => {
    const pose = await openImportedModel(figure);
    const stage = document.querySelector<HTMLElement>('[data-studio-mannequin-stage="true"]');
    if (!stage) throw new Error("인형 선택 영역이 없습니다.");
    if (figure === "partner") fireEvent.click(within(stage).getByRole("button", { name: "상대" }));
    fireEvent.click(screen.getByRole("button", { name: "무릎을 굽힌 사진 포즈 적용" }));
    const shown = figure === "partner" ? setPartner.mock.lastCall?.[0]?.pose : shownPose();
    expect(shown?.joints.leftUpperLeg).toBeDefined();
    expect(shown?.pelvisOffset).toEqual(pose.pelvisOffset);
  });

  it("다리를 잠그고 무릎을 굽힌 사진을 입히면 주인공은 잠긴 다리로 바닥을 딛고, 상대는 잠금과 상관없이 두 다리를 굽힌다", async () => {
    const params = STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose = normalizeStudioMannequinPose({ joints: {} });
    persistenceRuntimeMocks.load.mockResolvedValueOnce({ params, pose, partner: { params, pose, offset: [0.76, 0, 0], yawRad: 0 } });
    await act(async () => { renderPanel(); });
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: /^관절/ }));
    for (const joint of ["leftUpperLeg", "leftLowerLeg", "leftFoot"]) {
      fireEvent.change(screen.getByRole("combobox", { name: /관절 선택/u }), { target: { value: joint } });
      fireEvent.click(screen.getByRole("button", { name: /선택 관절 잠금/u }));
    }
    fireEvent.click(screen.getByRole("button", { name: /^포즈/ }));
    fireEvent.click(screen.getByRole("button", { name: /자동 접지 ON/ }));
    fireEvent.click(screen.getByRole("button", { name: "무릎을 굽힌 사진 포즈 적용" }));
    expect(shownPose().joints.leftUpperLeg).toBeUndefined();
    expect(shownPose().joints.rightUpperLeg).toBeDefined();
    expect(shownPose().pelvisOffset[1]).toBeCloseTo(0, 6);
    const stage = document.querySelector<HTMLElement>('[data-studio-mannequin-stage="true"]');
    if (!stage) throw new Error("인형 선택 영역이 없습니다.");
    fireEvent.click(within(stage).getByRole("button", { name: "상대" }));
    fireEvent.click(screen.getByRole("button", { name: "무릎을 굽힌 사진 포즈 적용" }));
    const partner = setPartner.mock.lastCall?.[0]?.pose;
    expect(partner?.joints.leftUpperLeg).toBeDefined();
    expect(partner?.pelvisOffset[1]).toBeLessThan(-0.2);
  });

  it("낮은 신뢰도의 사진 포즈는 기존 마네킹 포즈를 변경하지 않는다", async () => {
    renderPanel();
    await waitFor(() => expect(persistenceRuntimeMocks.load).toHaveBeenCalledTimes(1));
    vi.mocked(sceneHandle.setPose).mockClear();

    fireEvent.click(screen.getByRole("button", { name: "테스트 낮은 신뢰도 포즈 적용" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("신뢰도가 낮아 적용하지 않았어요");
    });
    expect(sceneHandle.setPose).not.toHaveBeenCalled();
  });

  it("손 검출이 포함된 사진은 두 손바닥을 사진과 같은 쪽으로 돌린다", async () => {
    renderPanel();
    await waitFor(() => expect(persistenceRuntimeMocks.load).toHaveBeenCalledTimes(1));
    vi.mocked(sceneHandle.setPose).mockClear();

    fireEvent.click(screen.getByRole("button", { name: "테스트 손 포함 사진 포즈 적용" }));
    await waitFor(() => {
      expect(sceneHandle.setPose).toHaveBeenCalledTimes(1);
    });
    expect(palmToTheRight(shownPose(), "left")).toBeGreaterThan(0.99);
    expect(palmToTheRight(shownPose(), "right")).toBeGreaterThan(0.99);
  });

  it("포즈 손 웹캠은 첫 클릭에서 카메라 재생 후 손 추적을 시작하고 다시 누르면 손만 중지한다", async () => {
    const stream = { getTracks: () => [{ stop: vi.fn() }] } as unknown as MediaStream;
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    installHandWebcamStubs(getUserMedia);
    const playback = Promise.withResolvers<void>();
    vi.mocked(HTMLMediaElement.prototype.play).mockReturnValueOnce(playback.promise);
    renderPanel();

    fireEvent.click(openPoseHandWebcamButton());
    await waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce());
    expect(handRuntimeMocks.init).not.toHaveBeenCalled();
    await act(async () => { playback.resolve(); });

    await waitFor(() => expect(screen.getByRole("button", { name: "손 인식 중지" })).toBeTruthy());
    expect(webcamRuntimeMocks.init).toHaveBeenCalledOnce();
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(handRuntimeMocks.init).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "손 인식 중지" }));
    expect(screen.getByRole("button", { name: "웹캠 손 인식 시작" })).toBeTruthy();
    expect(handRuntimeMocks.dispose).toHaveBeenCalledOnce();
    expect(webcamRuntimeMocks.dispose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    expect(screen.getByRole("button", { name: "실시간 동작 인식 중지" })).toBeTruthy();
  });

  it("포즈 손 웹캠의 카메라 권한 거부는 손 엔진을 시작하지 않는다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const getUserMedia = vi.fn().mockRejectedValue(Object.assign(new Error("Permission denied"), { name: "NotAllowedError" }));
    installHandWebcamStubs(getUserMedia);
    renderPanel();

    fireEvent.click(openPoseHandWebcamButton());
    await waitFor(() => expect(webcamRuntimeMocks.dispose).toHaveBeenCalledOnce());
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(handRuntimeMocks.init).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "손 인식 중지" })).toBeNull();
    expect(screen.getByRole("button", { name: "웹캠 손 인식 시작" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    expect(screen.getByRole("alert").textContent).toContain("카메라 권한이 차단");
  });

  it.each(["취소", "언마운트"] as const)("포즈 손 웹캠의 권한 대기 중 %s는 늦은 스트림을 닫고 손 엔진을 시작하지 않는다", async (ending) => {
    const stopTrack = vi.fn();
    const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
    const camera = Promise.withResolvers<MediaStream>();
    const getUserMedia = vi.fn(() => camera.promise);
    installHandWebcamStubs(getUserMedia);
    const { unmount } = renderPanel();
    const start = openPoseHandWebcamButton();

    fireEvent.click(start);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce());
    if (ending === "취소") fireEvent.click(start);
    else unmount();
    await act(async () => { camera.resolve(stream); });

    expect(stopTrack).toHaveBeenCalledOnce();
    expect(handRuntimeMocks.init).not.toHaveBeenCalled();
    expect(webcamRuntimeMocks.dispose).toHaveBeenCalledOnce();
    if (ending === "취소") expect(screen.getByRole("button", { name: "웹캠 손 인식 시작" })).toBeTruthy();
  });

  it("포즈 손 웹캠의 취소된 재생 실패가 재시작한 세션의 손 추적을 끄지 않는다", async () => {
    const stream = { getTracks: () => [{ stop: vi.fn() }] } as unknown as MediaStream;
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    installHandWebcamStubs(getUserMedia);
    const abandonedPlayback = Promise.withResolvers<void>();
    vi.mocked(HTMLMediaElement.prototype.play).mockReturnValueOnce(abandonedPlayback.promise);
    renderPanel();
    const start = openPoseHandWebcamButton();

    fireEvent.click(start);
    await waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce());
    fireEvent.click(start);
    fireEvent.click(start);
    await waitFor(() => expect(screen.getByRole("button", { name: "손 인식 중지" })).toBeTruthy());
    expect(handRuntimeMocks.init).toHaveBeenCalledOnce();
    expect(handRuntimeMocks.dispose).toHaveBeenCalledOnce();

    await act(async () => { abandonedPlayback.reject(new Error("cancelled playback")); });

    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "손 인식 중지" })).toBeTruthy();
    expect(handRuntimeMocks.init).toHaveBeenCalledOnce();
    expect(handRuntimeMocks.dispose).toHaveBeenCalledOnce();
  });

  it("취소했던 웹캠의 재생이 늦게 시작되어도 현재 카메라 영상은 유지된다", async () => {
    const oldStop = vi.fn();
    const newStop = vi.fn();
    const oldStream = { getTracks: () => [{ stop: oldStop }] } as unknown as MediaStream;
    const newStream = { getTracks: () => [{ stop: newStop }] } as unknown as MediaStream;
    installHandWebcamStubs(vi.fn().mockResolvedValueOnce(oldStream).mockResolvedValueOnce(newStream));
    const pending = Promise.withResolvers<void>();
    vi.mocked(HTMLMediaElement.prototype.play).mockReturnValueOnce(pending.promise);
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    const start = screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" });
    fireEvent.click(start);
    await waitFor(() => expect(document.querySelector("video")?.srcObject).toBe(oldStream));
    fireEvent.click(start);
    fireEvent.click(start);
    await screen.findByRole("button", { name: "실시간 동작 인식 중지" });
    await act(async () => { pending.resolve(); });

    expect(document.querySelector("video")?.srcObject).toBe(newStream);
    expect(oldStop).toHaveBeenCalledOnce();
    expect(newStop).not.toHaveBeenCalled();
  });

  it("손 트래킹 토글은 준비 중 표시를 거쳐 켜지고 다시 누르면 손 엔진만 해제한다", async () => {
    await openCameraTabAndStartWebcam();
    handRuntimeMocks.init.mockResolvedValue({
      detectForVideo: vi.fn(() => ({ landmarks: [] })),
      close: vi.fn(),
    });

    fireEvent.click(screen.getByRole("button", { name: "라이브 손 트래킹" }));
    expect(screen.getByRole("button", { name: "손 인식 준비 중" })).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "라이브 손 트래킹 ON" })).toBeTruthy();
    });
    expect(handRuntimeMocks.init).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "라이브 손 트래킹 ON" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "라이브 손 트래킹" })).toBeTruthy();
    });
    expect(handRuntimeMocks.dispose).toHaveBeenCalledTimes(1);
    // 신체 웹캠은 계속 동작한다.
    expect(screen.getByRole("button", { name: "실시간 동작 인식 중지" })).toBeTruthy();
    expect(webcamRuntimeMocks.dispose).not.toHaveBeenCalled();
  });

  it("손 엔진 준비 실패는 한글 오류를 보여주고 신체 추적은 유지한다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await openCameraTabAndStartWebcam();
    handRuntimeMocks.init.mockRejectedValue(
      Object.assign(new Error("engine boom"), {
        name: "StudioMannequinHandEngineCreationError",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "라이브 손 트래킹" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("손 인식 엔진을 준비하지 못했어요");
    });
    expect(handRuntimeMocks.dispose).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "실시간 동작 인식 중지" })).toBeTruthy();
    expect(webcamRuntimeMocks.dispose).not.toHaveBeenCalled();
  });

  it("손 프레임이 반복 실패하면 손 추적만 중단하고 신체 웹캠은 유지한다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const handDetectForVideo = vi.fn(() => {
      throw new Error("hand frame boom");
    });
    renderPanel();
    const play = await startTrackedWebcam(() => ({ landmarks: [] }), handDetectForVideo);
    await play(20);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("반복적으로 실패해 손 추적을 중단했어요");
    });
    expect(handDetectForVideo).toHaveBeenCalledTimes(20);
    expect(handRuntimeMocks.dispose).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "실시간 동작 인식 중지" })).toBeTruthy();
    expect(webcamRuntimeMocks.dispose).not.toHaveBeenCalled();
  });

  it("웹캠은 화면 비율로 눌린 좌표가 아니라 실제 크기로 잰 좌표를 따라간다", async () => {
    const { worldLandmarks } = photoPoseScannerMocks.payload;
    const landmarks = worldLandmarks.map((point) => ({ ...point, x: point.x * 0.5 }));
    renderPanel();
    await waitForPersistenceReady();
    const play = await startTrackedWebcam(() => ({ landmarks: [landmarks], worldLandmarks: [worldLandmarks] }));
    // 한 프레임에 다 따라가면 인식이 흔들릴 때마다 인형이 떤다.
    await play(1);
    expect(limbOf(shownPose(), "rightUpperArm", "rightLowerArm")[0]).toBeLessThan(0.3);
    await play(40);
    // 사람의 왼팔은 화면에서 왼쪽으로 1, 아래로 2만큼 뻗었다. 거울 모드의 인형은 오른팔로 그 모습을 비춘다.
    const [x, y, z] = limbOf(shownPose(), "rightUpperArm", "rightLowerArm");
    expect(x).toBeCloseTo(1 / Math.sqrt(5), 2);
    expect(y).toBeCloseTo(-2 / Math.sqrt(5), 2);
    expect(z).toBeCloseTo(0, 2);
  });

  it("잠근 관절은 웹캠이 움직여도 그대로 둔다", async () => {
    renderPanel();
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: /^관절/ }));
    fireEvent.change(screen.getByRole("combobox", { name: /관절 선택/u }), { target: { value: "rightUpperArm" } });
    fireEvent.click(screen.getByRole("button", { name: /선택 관절 잠금/u }));
    const { landmarks, worldLandmarks } = photoPoseScannerMocks.payload;
    const play = await startTrackedWebcam(() => ({ landmarks: [landmarks], worldLandmarks: [worldLandmarks] }));
    await play(5);
    expect(shownPose().joints.rightUpperArm).toBeUndefined();
    expect(shownPose().joints.leftUpperArm).toBeDefined();
  });

  describe("웹캠 앞에서 무릎을 굽히면", () => {
    /** 몸이 화면에서 이만큼 내려와 보인다. 0.5만큼 내려오면 발목이 화면 밖으로 나간다. */
    const crouchingAt = (down: number) => {
      const { worldLandmarks } = photoPoseScannerMocks.crouching;
      return { landmarks: [worldLandmarks.map((point) => ({ ...point, y: point.y + down }))], worldLandmarks: [worldLandmarks] };
    };

    it("발이 화면 밖일 때는 높이를 그대로 두고, 두 다리가 다 보이면 부드럽게 바닥에 내려놓는다", async () => {
      const small = { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 120 };
      const lowest = () => measureStudioMannequinBodyFloor(buildStudioMannequinSpec(small), shownPose()).lowestY;
      let seen = crouchingAt(0.5);
      persistenceRuntimeMocks.load.mockResolvedValueOnce({ params: small, pose: normalizeStudioMannequinPose({ joints: {} }) });
      renderPanel();
      await waitForPersistenceReady();
      const play = await startTrackedWebcam(() => seen);
      await play(40);
      expect(shownPose().pelvisOffset).toEqual([0, 0, 0]);
      const floating = lowest();
      expect(floating).toBeGreaterThan(0.2);

      seen = crouchingAt(0);
      await play(1);
      expect(lowest()).toBeGreaterThan(floating * 0.5);
      expect(lowest()).toBeLessThan(floating * 0.9);
      // 내려앉는 사이 한쪽 발목이 가려져도 이어서 내려놓는다.
      seen.landmarks[0]![27]!.visibility = 0.1;
      await play(40);
      expect(lowest()).toBeCloseTo(0, 5);
    });

    it("가져온 모델은 인형의 체형으로 재지 않고 있던 높이에 둔다", async () => {
      const pose = await openImportedModel("lead");
      const play = await startTrackedWebcam(() => crouchingAt(0));
      await play(5);
      expect(shownPose().joints.leftUpperLeg).toBeDefined();
      expect(shownPose().pelvisOffset).toEqual(pose.pelvisOffset);
    });
  });

  it("손 트래킹은 손목이 붙은 팔의 손바닥을 비추고, 몸이 안 보이면 팔은 두고 손만 돌린다", async () => {
    const { landmarks, worldLandmarks, handDetections } = photoPoseScannerMocks.handPayload;
    const wrist = landmarks[15]!;
    // 인식기가 사람의 왼손을 오른손으로 잘못 보았다. 그러면 손 너비의 깊이가 앞뒤로 바뀐다.
    const palm = handDetections[0]!.worldLandmarks.map((point) => ({ ...point, z: -point.z }));
    const detectHands = () => ({
      landmarks: [palm.map((point) => ({ x: wrist.x + point.x, y: wrist.y + point.y, z: point.z }))], worldLandmarks: [palm],
      handedness: [[{ categoryName: "Right", score: 0.9 }]],
    });
    let bodies = { landmarks: [landmarks], worldLandmarks: [worldLandmarks] };
    renderPanel();
    await waitForPersistenceReady();
    const play = await startTrackedWebcam(() => bodies, detectHands);
    await play(40);
    // 거울 모드라 인형은 오른손으로 비춘다.
    const together = shownPose();
    expect(palmToTheRight(together, "right")).toBeLessThan(-0.99);
    expect(limbOf(together, "rightUpperArm", "rightLowerArm")[0]).toBeCloseTo(1 / Math.sqrt(5), 2);

    // 몸을 놓치면 라벨을 따른다. 오른손 라벨은 인형의 왼손이고, 팔은 놓친 자리에 남는다.
    bodies = { landmarks: [], worldLandmarks: [] };
    await play(40);
    expect(palmToTheRight(shownPose(), "left")).toBeLessThan(-0.99);
    for (const joint of ["leftUpperArm", "rightUpperArm", "rightLowerArm", "rightHand"] as const) {
      expect(shownPose().joints[joint], joint).toEqual(together.joints[joint]);
    }
  });

  it("체형 탭 슬라이더 조작이 새 스펙을 씬으로 보낸다", async () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /^체형/ }));
    const heightSlider = screen.getByLabelText(/신장/);
    fireEvent.change(heightSlider, { target: { value: "190" } });
    await waitFor(() => {
      expect(sceneHandle.setBodySpec).toHaveBeenCalled();
    });
  });

  it("셰이퍼 탭 체형 슬라이더가 인형에 실시간 반영되고 호스트 대기 안내가 사라진다", async () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /^인형 외형/ }));
    // onBodyParamsChange가 연결되면 "저장만 됨" 안내가 표시되지 않는다.
    expect(screen.queryByText(/호스트 연결을 기다리고 있어요/)).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "체형" }));
    vi.mocked(sceneHandle.setBodySpec).mockClear();
    const heightSlider = screen.getByRole("slider", { name: /^키/ });
    fireEvent.change(heightSlider, { target: { value: "190" } });
    await waitFor(() => {
      expect(sceneHandle.setBodySpec).toHaveBeenCalled();
    });
  });

  it("initialPosePresetId가 열릴 때 해당 포즈 프리셋을 자동 적용한다", async () => {
    const preset = STUDIO_MANNEQUIN_POSE_PRESETS.find((entry) => entry.id === "run");
    expect(preset).toBeTruthy();
    render(
      <StudioMannequinPoserPanel
        open
        onClose={vi.fn()}
        onInsert={vi.fn()}
        initialPosePresetId="run"
      />,
    );
    // 프리셋은 적용 시점에 지금 체형으로 접지된다(B-03) — 저작 골반 높이 그대로면 달리기가 23cm 떴다.
    const grounded = groundStudioMannequinPresetPoseForBody(
      normalizeStudioMannequinPose(preset!.pose),
      STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
      preset!.ground,
    );
    await waitFor(() => {
      expect(sceneHandle.setPose).toHaveBeenCalledWith(grounded);
    });
    const floor = measureStudioMannequinBodyFloor(buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS), grounded);
    expect(floor.lowestY).toBeCloseTo(0, 5);
  });

  it("알 수 없는 initialPosePresetId는 무시하고 빈 포저를 연다", async () => {
    render(
      <StudioMannequinPoserPanel
        open
        onClose={vi.fn()}
        onInsert={vi.fn()}
        initialPosePresetId="no-such-preset"
      />,
    );
    await waitForPersistenceReady();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("실제 카메라가 준비될 때까지 구도 생성을 비워두고 오빗 결과로 갱신한다", async () => {
    renderPanel();
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    expect(screen.getByTestId("composition-brief-empty")).toBeTruthy();
    const options = createScene.mock.calls.at(-1)?.[0] as import("./studio-mannequin-scene").StudioMannequinSceneOptions;
    act(() => options.onCaptureCameraChange?.({ azimuthDegrees: 180, elevationDegrees: 22, framing: "as-framed", fovDegrees: 72 }));
    const panel = screen.getByTestId("composition-brief-panel");
    expect(panel.textContent).toContain("화각 72도");
    expect(panel.textContent).toContain("뒷모습");
  });

  it("캡처 버튼은 씬 캡처 → onInsert → onClose 순으로 흐르고 논리 크기를 함께 전달한다", async () => {
    const onClose = vi.fn();
    const onInsert = vi.fn(() => true);
    renderPanel({ onClose, onInsert });
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: /카메라/ }));
    fireEvent.click(screen.getByRole("button", { name: /캔버스로 캡처/ }));
    await waitFor(() => {
      expect(onInsert).toHaveBeenCalledWith({
        pngDataUrl: "data:image/png;base64,AAAA",
        width: 640,
        height: 480,
        displayWidth: 320,
        displayHeight: 240,
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("display 쌍이 없는 캡처 결과(예산 축소 등)는 그대로 래스터 크기만 전달한다", async () => {
    vi.mocked(sceneHandle.captureDataUrl).mockResolvedValueOnce({
      pngDataUrl: "data:image/png;base64,BBBB",
      width: 500,
      height: 400,
    });
    const onInsert = vi.fn(() => true);
    renderPanel({ onInsert });
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: /카메라/ }));
    fireEvent.click(screen.getByRole("button", { name: /캔버스로 캡처/ }));
    await waitFor(() => {
      expect(onInsert).toHaveBeenCalledWith({
        pngDataUrl: "data:image/png;base64,BBBB",
        width: 500,
        height: 400,
      });
    });
  });

  it("same-origin 동작 인식 엔진이 준비되면 카메라를 시작하고 중지 시 모든 자원을 정리한다", async () => {
    const stopTrack = vi.fn();
    const stream = {
      getTracks: () => [{ stop: stopTrack }],
    } as unknown as MediaStream;
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    installWebcamBrowserStubs(getUserMedia);
    webcamRuntimeMocks.init.mockResolvedValue({
      detectForVideo: vi.fn(() => ({ landmarks: [] })),
      close: vi.fn(),
    });

    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    fireEvent.click(screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "실시간 동작 인식 중지" })).toBeTruthy();
    });
    expect(webcamRuntimeMocks.init).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: {
        width: { ideal: 640 },
        height: { ideal: 480 },
        facingMode: { ideal: "user" },
      },
    });

    fireEvent.click(screen.getByRole("button", { name: "실시간 동작 인식 중지" }));
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(webcamRuntimeMocks.dispose).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" })).toBeTruthy();
  });

  it("엔진 준비와 카메라 권한 대기를 구분해서 안내하고 권한 대기를 취소한다", async () => {
    const getUserMedia = vi.fn(
      () => new Promise<MediaStream>(() => undefined),
    );
    installWebcamBrowserStubs(getUserMedia);
    webcamRuntimeMocks.init.mockResolvedValue({
      detectForVideo: vi.fn(() => ({ landmarks: [] })),
      close: vi.fn(),
    });

    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    fireEvent.click(screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" }));

    await waitFor(() => {
      // 패널에는 AI 연결 상태 배지(role=status)도 함께 있어 status 가 하나가 아니다 — 카메라 안내는 내용으로 골라 읽는다.
      expect(
        screen.getAllByRole("status").find((node) => node.textContent?.includes("엔진 준비 완료")),
      ).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: "카메라 연결 취소" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "카메라 연결 취소" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" })).toBeTruthy();
    });
    expect(webcamRuntimeMocks.dispose).toHaveBeenCalledTimes(1);
  });

  it("카메라 트랙 하나의 종료 실패가 나머지 트랙과 인식 엔진 정리를 막지 않는다", async () => {
    const stopBrokenTrack = vi.fn(() => {
      throw new Error("track already closed");
    });
    const stopHealthyTrack = vi.fn();
    const stream = {
      getTracks: () => [
        { stop: stopBrokenTrack },
        { stop: stopHealthyTrack },
      ],
    } as unknown as MediaStream;
    installWebcamBrowserStubs(vi.fn().mockResolvedValue(stream));
    webcamRuntimeMocks.init.mockResolvedValue({
      detectForVideo: vi.fn(() => ({ landmarks: [] })),
      close: vi.fn(),
    });

    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    fireEvent.click(screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "실시간 동작 인식 중지" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "실시간 동작 인식 중지" }));
    expect(stopBrokenTrack).toHaveBeenCalledTimes(1);
    expect(stopHealthyTrack).toHaveBeenCalledTimes(1);
    expect(webcamRuntimeMocks.dispose).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" })).toBeTruthy();
  });

  it("웹캠 활성 상태에서 언마운트하면 프레임·스트림·인식 엔진을 모두 정리한다", async () => {
    const stopTrack = vi.fn();
    const stream = {
      getTracks: () => [{ stop: stopTrack }],
    } as unknown as MediaStream;
    installWebcamBrowserStubs(vi.fn().mockResolvedValue(stream));
    webcamRuntimeMocks.init.mockResolvedValue({
      detectForVideo: vi.fn(() => ({ landmarks: [] })),
      close: vi.fn(),
    });

    const { unmount } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    fireEvent.click(screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "실시간 동작 인식 중지" })).toBeTruthy();
    });

    unmount();
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(window.cancelAnimationFrame).toHaveBeenCalled();
    expect(webcamRuntimeMocks.dispose).toHaveBeenCalledTimes(1);
  });

  it("엔진 자산 로드 실패를 카메라 권한 오류와 구분하고 즉시 재시도 버튼을 제공한다", async () => {
    const getUserMedia = vi.fn();
    installWebcamBrowserStubs(getUserMedia);
    webcamRuntimeMocks.init.mockRejectedValue(
      Object.assign(new Error("Failed to load local Wasm loader."), {
        name: "StudioMannequinVisionWasmLoadError",
      }),
    );
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    fireEvent.click(screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("엔진 파일");
    });
    expect(screen.getByRole("button", { name: "웹캠 동작 인식 다시 시도" })).toBeTruthy();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(webcamRuntimeMocks.dispose).toHaveBeenCalledTimes(1);
  });

  it("카메라 권한 거부를 정확히 안내하고 준비 중 취소도 AbortSignal로 중단한다", async () => {
    const permissionDenied = Object.assign(new Error("Permission denied"), {
      name: "NotAllowedError",
    });
    const getUserMedia = vi.fn().mockRejectedValue(permissionDenied);
    installWebcamBrowserStubs(getUserMedia);
    webcamRuntimeMocks.init.mockResolvedValueOnce({
      detectForVideo: vi.fn(() => ({ landmarks: [] })),
      close: vi.fn(),
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    fireEvent.click(screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("카메라 권한이 차단");
    });
    expect(screen.getByRole("button", { name: "웹캠 동작 인식 다시 시도" })).toBeTruthy();

    let receivedSignal: AbortSignal | undefined;
    webcamRuntimeMocks.init.mockImplementationOnce(
      ({ signal }: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          receivedSignal = signal;
          signal?.addEventListener(
            "abort",
            () => reject(Object.assign(new Error("cancelled"), { name: "AbortError" })),
            { once: true },
          );
        }),
    );
    fireEvent.click(screen.getByRole("button", { name: "웹캠 동작 인식 다시 시도" }));
    expect(screen.getByRole("button", { name: "엔진 준비 취소" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "엔진 준비 취소" }));

    expect(receivedSignal?.aborted).toBe(true);
    expect(screen.getByRole("button", { name: "웹캠 실시간 동작 인식 시작" })).toBeTruthy();
  });

  it("onInsert 가 false 를 반환하면 닫지 않고 오류를 보여준다", async () => {
    const onClose = vi.fn();
    renderPanel({ onClose, onInsert: () => false });
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: /카메라/ }));
    fireEvent.click(screen.getByRole("button", { name: /캔버스로 캡처/ }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("삽입하지 않았어요");
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("언마운트 시 씬을 dispose 한다(rAF/GPU 정리 하우스 규칙)", () => {
    const { unmount } = renderPanel();
    unmount();
    expect(sceneHandle.dispose).toHaveBeenCalledTimes(1);
  });

  it("명시적 닫기 없이 언마운트돼도 마지막 체형·포즈를 SQLite 저장 큐에 넘긴다", async () => {
    const { unmount } = renderPanel();
    await waitFor(() => expect(persistenceRuntimeMocks.load).toHaveBeenCalledTimes(1));
    persistenceRuntimeMocks.save.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "테스트 사진 포즈 적용" }));
    await waitFor(() => expect(sceneHandle.setPose).toHaveBeenCalled());
    const appliedPose = vi.mocked(sceneHandle.setPose).mock.calls.at(-1)?.[0];
    expect(appliedPose).toBeDefined();

    unmount();

    await waitFor(() => expect(persistenceRuntimeMocks.save).toHaveBeenCalledWith({
      params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
      pose: appliedPose,
    }));
  });

  it("초기 SQLite 읽기가 끝나기 전 언마운트하면 기본값으로 기존 저장본을 덮지 않는다", () => {
    persistenceRuntimeMocks.load.mockReturnValueOnce(new Promise(() => undefined));
    const { unmount } = renderPanel();
    persistenceRuntimeMocks.save.mockClear();

    unmount();

    expect(persistenceRuntimeMocks.save).not.toHaveBeenCalled();
  });

  it("초기 SQLite 읽기가 해결된 같은 turn에 언마운트해도 저장본을 기본값으로 덮지 않는다", async () => {
    let resolveLoad!: (value: {
      params: typeof STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS;
      pose: { joints: Record<string, never>; pelvisOffset: [number, number, number] };
    }) => void;
    persistenceRuntimeMocks.load.mockReturnValueOnce(new Promise((resolve) => {
      resolveLoad = resolve;
    }));
    const stored = {
      params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 182 },
      pose: { joints: {}, pelvisOffset: [0, 0.25, 0] as [number, number, number] },
    };
    const { unmount } = renderPanel();
    persistenceRuntimeMocks.save.mockClear();

    resolveLoad(stored);
    await Promise.resolve();
    unmount();

    await waitFor(() => expect(persistenceRuntimeMocks.save).toHaveBeenCalledWith(stored));
  });

  it("닫기 버튼은 마지막 체형/포즈를 SQLite에 저장한 뒤 닫는다", async () => {
    const onClose = vi.fn();
    renderPanel({ onClose });
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: "3D 데생 인형 닫기" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(persistenceRuntimeMocks.save).toHaveBeenCalledWith({
      params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
      pose: { joints: {}, pelvisOffset: [0, 0, 0] },
    });
    expect(localStorage.getItem("toonstudio-studio-mannequin-state:v1")).toBeNull();
  });

  it("SQLite 저장 실패 시 닫지 않고 memory-only 경고와 JSON 탈출구를 유지한다", async () => {
    persistenceRuntimeMocks.save.mockRejectedValueOnce(new Error("quota exhausted"));
    const onClose = vi.fn();
    renderPanel({ onClose });

    await waitForPersistenceReady();

    fireEvent.click(screen.getByRole("button", { name: "3D 데생 인형 닫기" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("현재 탭 메모리 임시");
    });
    expect(screen.getByRole("button", { name: /^내보내기$/ })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("초기 SQLite 읽기 중에는 닫기·Escape·캡처가 기존 저장본을 덮거나 삽입하지 않는다", async () => {
    persistenceRuntimeMocks.load.mockReturnValueOnce(new Promise(() => undefined));
    const onClose = vi.fn();
    const onInsert = vi.fn();
    renderPanel({ onClose, onInsert });
    persistenceRuntimeMocks.save.mockClear();

    const closeButton = screen.getByRole("button", { name: "3D 데생 인형 닫기" }) as HTMLButtonElement;
    expect(closeButton.disabled).toBe(true);
    fireEvent.click(closeButton);
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    const captureButton = screen.getByRole("button", { name: /캔버스로 캡처/ }) as HTMLButtonElement;
    expect(captureButton.disabled).toBe(true);
    fireEvent.click(captureButton);

    expect(persistenceRuntimeMocks.save).not.toHaveBeenCalled();
    expect(sceneHandle.captureDataUrl).not.toHaveBeenCalled();
    expect(onInsert).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("초기 SQLite 읽기 실패 뒤에도 닫기·캡처가 알 수 없는 저장본을 기본값으로 덮지 않는다", async () => {
    persistenceRuntimeMocks.load.mockRejectedValueOnce(new Error("sqlite read failed"));
    const onClose = vi.fn();
    const onInsert = vi.fn();
    renderPanel({ onClose, onInsert });

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("불러오지 못해");
    });
    persistenceRuntimeMocks.save.mockClear();
    const approvals: StudioDestructiveActionRequest[] = [];
    let approveClose = false;
    setStudioDestructiveConfirmPresenter((request) => {
      approvals.push(request);
      return approveClose;
    });

    const closeButton = screen.getByRole("button", { name: "3D 데생 인형 닫기" }) as HTMLButtonElement;
    expect(closeButton.disabled).toBe(false);
    fireEvent.click(closeButton);
    await waitFor(() => expect(approvals).toHaveLength(1));
    expect(approvals[0]).toMatchObject({
      id: "studio.mannequin.discard-unpersisted-state",
      reversibility: "irreversible",
      confirmLabel: "저장하지 않고 닫기",
    });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    const captureButton = screen.getByRole("button", { name: /캔버스로 캡처/ }) as HTMLButtonElement;
    expect(captureButton.disabled).toBe(true);
    fireEvent.click(captureButton);

    expect(persistenceRuntimeMocks.save).not.toHaveBeenCalled();
    expect(sceneHandle.captureDataUrl).not.toHaveBeenCalled();
    expect(onInsert).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^내보내기$/ })).toBeTruthy();

    approveClose = true;
    fireEvent.click(closeButton);
    expect(persistenceRuntimeMocks.save).not.toHaveBeenCalled();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("늦은 SQLite hydration이 사용자가 먼저 바꾼 체형을 덮어쓰지 않는다", async () => {
    let resolveLoad!: (state: {
      params: typeof STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS;
      pose: {
        joints: Record<string, never>;
        pelvisOffset: readonly [number, number, number];
      };
    }) => void;
    persistenceRuntimeMocks.load.mockReturnValueOnce(new Promise((resolve) => {
      resolveLoad = resolve;
    }));
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /^체형/ }));
    const heightSlider = screen.getByLabelText(/신장/);
    fireEvent.change(heightSlider, { target: { value: "190" } });
    // Resolve the durable read immediately, before a passive React effect could observe the edit.
    // The mutation authority must advance synchronously in the input handler.
    resolveLoad({
      params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 150 },
      pose: { joints: {}, pelvisOffset: [0, 0, 0] },
    });
    await waitFor(() => expect((heightSlider as HTMLInputElement).value).toBe("190"));
  });

  it("exposes face proportion presets and morphing sliders", async () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /^체형/ }));

    expect(screen.getByText("얼굴 비율")).toBeDefined();
    expect(screen.getByRole("button", { name: /웹툰\/애니형/ })).toBeDefined();
    expect(screen.getByRole("button", { name: /날카로운 턱/ })).toBeDefined();

    // Click '날카로운 턱' preset
    fireEvent.click(screen.getByRole("button", { name: /날카로운 턱/ }));

    // Verify chin/face sliders exist
    const faceWidthSlider = screen.getByLabelText(/턱\/얼굴 너비/);
    expect(faceWidthSlider).toBeDefined();
    fireEvent.change(faceWidthSlider, { target: { value: "0.85" } });
    await waitFor(() => expect((faceWidthSlider as HTMLInputElement).value).toBe("0.85"));
  });

  it("포즈 라이브러리 첫 진입 가이드를 보여준다", () => {
    renderPanel();
    expect(
      screen.getByRole("note", { name: "포즈 라이브러리 10초 사용법 안내" }),
    ).toBeTruthy();
  });

  it("포즈 카드마다 관절 각도에서 그린 실루엣 SVG가 표시된다", () => {
    renderPanel();
    expect(screen.getByRole("img", { name: "달리기 포즈 실루엣" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "앉기(의자) 포즈 실루엣" })).toBeTruthy();
  });

  it("포즈 검색으로 그리드를 필터링한다", () => {
    renderPanel();
    // 웹툰 프리셋·데생 인형·손 포즈를 한 검색창으로 찾는다(B-07: 검색창을 하나로 합침).
    const search = screen.getByLabelText("포즈 라이브러리 검색") as HTMLInputElement;
    fireEvent.change(search, { target: { value: "달리기" } });
    expect(screen.getByRole("button", { name: "달리기" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "앉기(의자)" })).toBeNull();
    expect(screen.queryByText("검색 결과가 없어요. 다른 단어로 검색해 보세요.")).toBeNull();
    fireEvent.change(search, { target: { value: "없는포즈zzz" } });
    expect(
      screen.getByText("검색 결과가 없어요. 다른 단어로 검색해 보세요."),
    ).toBeTruthy();
  });

  it("매직 포저 탭에서 매직 패널이 씬 어댑터와 함께 마운트된다", async () => {
    // 웹툰 프리셋 즐겨찾기가 있으면 카드가 중복 렌더되므로 비운다.
    window.localStorage.clear();
    renderPanel();
    await waitForPersistenceReady();

    // 매직 포저 탭 진입 (고아 컴포넌트 해소 마운트).
    fireEvent.click(screen.getByRole("button", { name: "매직 포저" }));
    // 매직 패널 고유 탭들이 보인다.
    expect(screen.getByRole("button", { name: "핸들" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "복제" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "조명" })).toBeTruthy();
    // 씬 미연결 빈 상태가 아니다 — 호스트 어댑터가 주입됐다.
    expect(screen.queryByText("3D 씬이 연결되지 않았어요")).toBeNull();

    // B-07: 포즈 고르기는 포즈 탭의 통합 라이브러리 한 곳이 맡는다 — 매직 포저에 웹툰 카드 그리드를
    // 다시 두지 않고, 되돌리기 줄도 호스트 것 하나만 보인다.
    const applyButtons = screen
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label") ?? "")
      .filter((label) => label.endsWith("포즈 적용"));
    expect(applyButtons).toHaveLength(0);
    expect(screen.getAllByText(/되돌리기 \d+ · 다시실행 \d+/)).toHaveLength(1);

    // 매직 손 프리셋 적용 → 어댑터가 호스트 pose 상태로 전달 → effect가 실제 씬 핸들에 setPose한다.
    // 손목 관절 여러 개를 바꾸지만 클릭 한 번이므로 호스트 히스토리에 한 단계로 기록된다.
    vi.mocked(sceneHandle.setPose).mockClear();
    fireEvent.click(screen.getByRole("button", { name: "손" }));
    fireEvent.click(screen.getByRole("button", { name: "주먹" }));
    await waitFor(() => expect(sceneHandle.setPose).toHaveBeenCalled());
    expect(screen.getByText("되돌리기 1 · 다시실행 0")).toBeTruthy();
  });

  it("포즈 핀으로 즐겨찾기를 고정하고 localStorage에 유지된다", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "달리기 즐겨찾기 고정" }));
    expect(screen.getByText("즐겨찾기")).toBeTruthy();
    expect(
      window.localStorage.getItem("toonstudio.mannequin-pose-preset.favorites.v1"),
    ).toContain("run");
    expect(
      screen.getAllByRole("button", { name: "달리기 즐겨찾기 해제" }),
    ).toHaveLength(2); // 즐겨찾기 섹션 + 전체 그리드
  });

  it("포즈 적용 시 최근 사용에 기록되고 지우기로 비울 수 있다", async () => {
    renderPanel();
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: "달리기" }));
    await waitFor(() => {
      expect(sceneHandle.setPose).toHaveBeenCalled();
    });
    expect(screen.getByRole("button", { name: "달리기 포즈 적용" })).toBeTruthy();
    expect(screen.getByText(/달리기 포즈를 적용했어요/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    expect(screen.queryByRole("button", { name: "달리기 포즈 적용" })).toBeNull();
  });

  it("프리셋 적용·미러·초기화를 되돌리기·다시실행으로 되돌린다", async () => {
    renderPanel();
    await waitForPersistenceReady();
    vi.mocked(sceneHandle.setPose).mockClear();

    expect(screen.getByText("되돌리기 0 · 다시실행 0")).toBeTruthy();
    expect(screen.getByRole("button", { name: "되돌리기" })).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: "달리기" }));
    await waitFor(() => {
      expect(sceneHandle.setPose).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText("되돌리기 1 · 다시실행 0")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "미러" }));
    expect(screen.getByText("되돌리기 2 · 다시실행 0")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /되돌리기/ }));
    await waitFor(() => {
      expect(sceneHandle.setPose).toHaveBeenCalledTimes(3);
    });
    expect(screen.getByText("되돌리기 1 · 다시실행 1")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /다시실행/ }));
    await waitFor(() => {
      expect(sceneHandle.setPose).toHaveBeenCalledTimes(4);
    });
    expect(screen.getByText("되돌리기 2 · 다시실행 0")).toBeTruthy();
  });

  it("IK 드래그 종료(onPoseEdited)에서 발이 관통하면 자동 접지가 골반을 들어 씬에 다시 동기화한다", async () => {
    renderPanel();
    await waitForPersistenceReady();
    const options = vi.mocked(createScene).mock.calls[0]?.[0] as {
      onPoseEdited: (pose: StudioMannequinPose) => void;
    };
    vi.mocked(sceneHandle.setPose).mockClear();

    // 서 있는 자세에서 전체가 5cm 가라앉은 드래그 결과 — 발바닥 관통 구간이다.
    act(() => {
      options.onPoseEdited({ joints: {}, pelvisOffset: [0, -0.05, 0] });
    });
    await waitFor(() => {
      expect(sceneHandle.setPose).toHaveBeenCalledTimes(1);
    });
    const grounded = vi.mocked(sceneHandle.setPose).mock.calls[0]?.[0];
    expect(grounded?.pelvisOffset[1]).toBeCloseTo(0, 5);
    expect(screen.getByRole("button", { name: /자동 접지 ON/ })).toBeTruthy();
  });

  it("자동 접지 토글을 끄면 IK 드래그 종료에도 관통을 보정하지 않는다", async () => {
    renderPanel();
    await waitForPersistenceReady();
    const options = vi.mocked(createScene).mock.calls[0]?.[0] as {
      onPoseEdited: (pose: StudioMannequinPose) => void;
    };
    fireEvent.click(screen.getByRole("button", { name: /자동 접지 ON/ }));
    expect(screen.getByRole("button", { name: /자동 접지 OFF/ })).toBeTruthy();
    vi.mocked(sceneHandle.setPose).mockClear();

    act(() => {
      options.onPoseEdited({ joints: {}, pelvisOffset: [0, -0.05, 0] });
    });
    // 보정이 없으면 씬이 이미 그 포즈라 다시 동기화하지 않는다.
    expect(sceneHandle.setPose).not.toHaveBeenCalled();
  });
});

describe("StudioMannequinPoserPanel 실사용 감사 B 수정", () => {
  function sceneOptions(): { onPoseEdited: (pose: StudioMannequinPose) => void } {
    return vi.mocked(createScene).mock.calls[0]?.[0] as { onPoseEdited: (pose: StudioMannequinPose) => void };
  }

  function viewport(): HTMLElement {
    const element = document.querySelector<HTMLElement>('[data-studio-mannequin-viewport="true"]');
    if (!element) throw new Error("viewport missing");
    return element;
  }

  /** 뷰포트에서 누르고(제스처 경계) 씬이 드래그 종료 포즈를 알린 뒤 뗀다. */
  function dragInViewport(editedPose: StudioMannequinPose | null, to = { x: 60, y: 10 }): void {
    fireEvent.pointerDown(viewport(), { pointerId: 1, clientX: 10, clientY: 10, button: 0 });
    if (editedPose) {
      act(() => {
        sceneOptions().onPoseEdited(editedPose);
      });
    }
    fireEvent.pointerUp(viewport(), { pointerId: 1, clientX: to.x, clientY: to.y, button: 0 });
  }

  it("B-04: 뷰포트 드래그 1회가 되돌리기 1단계이고, 되돌리기는 마지막 드래그만 취소한다", async () => {
    renderPanel();
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: "달리기" }));
    expect(screen.getByText("되돌리기 1 · 다시실행 0")).toBeTruthy();

    const dragA = normalizeStudioMannequinPose({ joints: { rightUpperArm: [-0.6, 0, 0] }, pelvisOffset: [0, 0, 0] });
    const dragB = normalizeStudioMannequinPose({ joints: { ...dragA.joints, leftUpperLeg: [-0.4, 0, 0] }, pelvisOffset: [0, 0, 0] });
    const dragC = normalizeStudioMannequinPose({ joints: { ...dragB.joints, neck: [0.3, 0, 0] }, pelvisOffset: [0, 0, 0] });
    dragInViewport(dragA);
    expect(screen.getByText("되돌리기 2 · 다시실행 0")).toBeTruthy();
    dragInViewport(dragB);
    dragInViewport(dragC);
    expect(screen.getByText("되돌리기 4 · 다시실행 0")).toBeTruthy();

    vi.mocked(sceneHandle.setPose).mockClear();
    fireEvent.click(screen.getByRole("button", { name: /되돌리기/ }));
    await waitFor(() => expect(sceneHandle.setPose).toHaveBeenCalledTimes(1));
    // 직전 드래그(C)만 취소되고 B 포즈로 돌아간다 — 드래그 셋과 프리셋이 한꺼번에 사라지지 않는다.
    const restored = vi.mocked(sceneHandle.setPose).mock.calls[0]?.[0];
    expect(restored?.joints.neck).toBeUndefined();
    expect(restored?.joints.leftUpperLeg?.[0]).toBeCloseTo(-0.4, 6);
    expect(screen.getByText("되돌리기 3 · 다시실행 1")).toBeTruthy();
  });

  it("B-04: 움직이지 않은 핸들 클릭(포즈 그대로)은 되돌리기 단계를 만들지 않는다", async () => {
    renderPanel();
    await waitForPersistenceReady();
    dragInViewport({ joints: {}, pelvisOffset: [0, 0, 0] }, { x: 10, y: 10 });
    expect(screen.getByText("되돌리기 0 · 다시실행 0")).toBeTruthy();
  });

  it("B-13: 카메라 앵글 칩이 선택 상태를 보이고, 궤도 회전·리셋 뒤에는 선택이 풀린다", async () => {
    renderPanel();
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    const front = screen.getByRole("button", { name: "정면" });
    expect(front.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(front);
    expect(sceneHandle.setCameraPreset).toHaveBeenCalledWith("front");
    expect(screen.getByRole("button", { name: "정면" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "측면" }).getAttribute("aria-pressed")).toBe("false");

    // 빈 곳 드래그(포즈 편집 없음) = 궤도 회전 → 화면이 더는 '정면'이 아니다.
    dragInViewport(null);
    expect(screen.getByRole("button", { name: "정면" }).getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "하이앵글" }));
    expect(screen.getByRole("button", { name: "하이앵글" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "리셋" }));
    expect(screen.getByRole("button", { name: "하이앵글" }).getAttribute("aria-pressed")).toBe("false");
  });

  it.each([
    ["ko", "이 구도로 PNG 저장", "캡처 그대로 넣기", "PNG로 저장"],
    ["en", "Save this composition as PNG", "Insert capture as-is", "save it as a PNG"],
  ] as const)("구도 브리프의 %s 다운로드 동작은 PNG를 전달하고 포저를 유지한다", async (lang, label, insertLabel, hint) => {
    useI18n.setState({ lang });
    const onClose = vi.fn();
    const onInsert = vi.fn(() => true);
    const result = { pngDataUrl: "data:image/png;base64,AAAA", width: 640, height: 480 };
    vi.mocked(sceneHandle.captureDataUrl).mockResolvedValueOnce(result);
    render(<StudioMannequinPoserPanel open onClose={onClose} onInsert={onInsert} captureTarget="download" />);
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    const options = createScene.mock.calls.at(-1)?.[0] as import("./studio-mannequin-scene").StudioMannequinSceneOptions;
    act(() => options.onCaptureCameraChange?.({ azimuthDegrees: 0, elevationDegrees: 0, framing: "as-framed", fovDegrees: 35 }));

    const brief = within(screen.getByTestId("composition-brief-panel"));
    expect(brief.getByTestId("composition-brief-provider-pending").textContent).toContain(hint);
    expect(brief.queryByRole("button", { name: insertLabel })).toBeNull();
    fireEvent.click(brief.getByRole("button", { name: label }));
    await waitFor(() => expect(onInsert).toHaveBeenCalledExactlyOnceWith(result));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("B-01: 독립 진입점(PNG 저장)은 캡처 뒤에도 포저를 열어 두고 저장을 알린다", async () => {
    const onClose = vi.fn();
    const onInsert = vi.fn(() => true);
    render(
      <StudioMannequinPoserPanel open onClose={onClose} onInsert={onInsert} captureTarget="download" />,
    );
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    expect(screen.queryByRole("button", { name: /캔버스로 캡처/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /PNG로 저장/ }));
    await waitFor(() => {
      expect(onInsert).toHaveBeenCalledTimes(1);
      expect(screen.getByText("PNG로 저장했어요 (640×480)")).toBeTruthy();
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(persistenceRuntimeMocks.save).toHaveBeenCalled();
  });

  it("B-06: 휴대폰 폭에서도 파일·공유 동작이 ⋯ 메뉴로 열린다", async () => {
    renderPanel();
    await waitForPersistenceReady();
    fireEvent.click(screen.getByRole("button", { name: /^체형/ }));
    const trigger = screen.getByRole("button", { name: /데생 인형 파일·공유 메뉴/ });
    expect(trigger.closest('[data-studio-mannequin-header-actions="menu"]')).toBeTruthy();
    // 손가락 대상 크기: ⋯ 트리거는 44px, 히스토리 버튼은 굵은 포인터(터치)에서 44px 높이를 갖는다.
    expect(trigger.className).toContain("size-11");
    expect(screen.getByRole("button", { name: "3D 데생 인형 닫기" }).className).toContain("pointer-coarse:size-11");
    const historyButtons = [...(document.querySelector('[aria-label="포즈 변경 히스토리"]')?.querySelectorAll("button") ?? [])].slice(0, 2);
    expect(historyButtons.map((button) => button.textContent?.trim())).toEqual(["되돌리기", "다시실행"]);
    for (const button of historyButtons) expect(button.className).toContain("pointer-coarse:min-h-11");
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" });
    const menu = await screen.findByRole("menu");
    // 메뉴는 대화상자 안(aria-modal 범위)에 열린다.
    expect(screen.getByRole("dialog").contains(menu)).toBe(true);
    for (const label of ["내보내기", "가져오기", "공유", "사진 포즈"]) {
      expect(screen.getByRole("menuitem", { name: new RegExp(`^${label}`) })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("menuitem", { name: /^사진 포즈/ }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^포즈/ }).getAttribute("aria-pressed")).toBe("true");
    });
  });

  it("B-05: 머리글에 온라인 상태 알림 자리를 등록해 떠 있는 배너가 뷰포트를 가리지 않게 한다", async () => {
    const { getActiveModalStatusSlot } = await import("@/shared/lib/modal-status-slot");
    const view = renderPanel();
    await waitForPersistenceReady();
    const slot = document.querySelector('[data-studio-mannequin-header="true"] [data-modal-status-slot="true"]');
    expect(slot).toBeTruthy();
    expect(getActiveModalStatusSlot()).toBe(slot);
    view.unmount();
    expect(getActiveModalStatusSlot()).toBeNull();
  });

  it("B-07: 통합 라이브러리 — 출처 칩으로 나누고, 겹치는 웹툰 판은 '전체'에서 한 번만 보이며 웹툰 카드도 바로 적용된다", async () => {
    renderPanel();
    await waitForPersistenceReady();
    // 검색창은 하나뿐이다.
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "손잡고 걷기" })).toHaveLength(1);

    vi.mocked(sceneHandle.setPose).mockClear();
    fireEvent.click(screen.getByRole("button", { name: "일도양단 발도세" }));
    await waitFor(() => expect(sceneHandle.setPose).toHaveBeenCalled());
    expect(screen.getByText(/일도양단 발도세 포즈를 적용했어요/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^웹툰 프리셋 \d+$/ }));
    expect(screen.getByRole("button", { name: /^웹툰 프리셋 \d+$/ }).getAttribute("aria-pressed")).toBe("true");
    // 출처 칩과 분류 칩의 이름이 겹치지 않는다('웹툰 연출'은 분류 이름).
    expect(screen.queryAllByRole("button", { name: /^웹툰 프리셋 \d+$/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "손잡고 걷기" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "달리기" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^손 \d+$/ }));
    expect(screen.getByRole("button", { name: "주먹 (Fist)" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "일도양단 발도세" })).toBeNull();
  });
});

describe("StudioMannequinPoserPanel 손 접촉·콘트라포스토·사면도 영속 및 체형·Undo 일관성", () => {
  it("손 접촉·콘트라포스토·사면도·화각·정투영 설정을 SQLite v3 상태로 저장하고 재오픈 시 UI와 씬에 그대로 복원한다", async () => {
    let persistedSnapshot: unknown = null;
    persistenceRuntimeMocks.save.mockImplementation(async (state: unknown) => {
      persistedSnapshot = state;
      return state;
    });

    const onClose = vi.fn();
    const firstView = renderPanel({ onClose });
    await waitForPersistenceReady();

    fireEvent.click(screen.getByRole("button", { name: /^관절/ }));
    fireEvent.click(screen.getByRole("button", { name: "좌측 콘트라포스토" }));
    fireEvent.click(screen.getByRole("button", { name: "턱 괴기" }));
    expect(screen.getByRole("button", { name: "좌측 콘트라포스토" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "턱 괴기" }).getAttribute("aria-pressed")).toBe("true");

    // 카메라 탭에서 4분할 사면도 + 정투영 + 망원 18° 프리셋 설정
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    fireEvent.click(screen.getByRole("button", { name: /4분할 사면도/ }));
    fireEvent.click(screen.getByRole("button", { name: /망원 18°/ }));
    fireEvent.click(screen.getByRole("button", { name: "직교" }));

    fireEvent.click(screen.getByRole("button", { name: "3D 데생 인형 닫기" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(persistedSnapshot).toMatchObject({
      rig: {
        handContacts: { right: "chin" },
        contrapposto: "left",
        quadView: true,
        cameraFovDeg: 18,
        projection: "orthographic",
      },
    });
    firstView.unmount();

    vi.clearAllMocks();
    persistenceRuntimeMocks.load.mockResolvedValueOnce(persistedSnapshot);
    renderPanel();
    await waitForPersistenceReady();

    expect(sceneHandle.setProjection).toHaveBeenCalledWith("orthographic");
    expect(sceneHandle.setQuadView).toHaveBeenCalledWith(true);
    expect(sceneHandle.setCameraFovDeg).toHaveBeenCalledWith(18);

    fireEvent.click(screen.getByRole("button", { name: /^관절/ }));
    expect(screen.getByRole("button", { name: "좌측 콘트라포스토" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "턱 괴기" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    expect(screen.getByRole("button", { name: /4분할 사면도 ON/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("체형 변경 시 활성 손 접촉·콘트라포스토 목표를 새 체형에 맞춰 유지하고 Undo/Redo 시 토글 상태까지 일관되게 되돌린다", async () => {
    renderPanel();
    await waitForPersistenceReady();

    fireEvent.click(screen.getByRole("button", { name: /^관절/ }));
    fireEvent.click(screen.getByRole("button", { name: "좌측 콘트라포스토" }));
    fireEvent.click(screen.getByRole("button", { name: "턱 괴기" }));
    const poseBeforeBodyChange = vi.mocked(sceneHandle.setPose).mock.calls.at(-1)?.[0];
    expect(poseBeforeBodyChange).toBeDefined();

    vi.mocked(sceneHandle.setPose).mockClear();
    fireEvent.click(screen.getByRole("button", { name: /^체형/ }));
    fireEvent.click(screen.getByRole("button", { name: "5두신 SD" }));
    await waitFor(() => expect(sceneHandle.setPose).toHaveBeenCalled());
    const poseAfterSd = vi.mocked(sceneHandle.setPose).mock.calls.at(-1)?.[0];
    expect(poseAfterSd?.joints.rightUpperArm).not.toEqual(poseBeforeBodyChange?.joints.rightUpperArm);
    const sdSpec = vi.mocked(sceneHandle.setBodySpec).mock.calls.at(-1)?.[0];
    if (!sdSpec || !poseAfterSd) throw new Error("SD 체형과 리타깃 포즈가 필요합니다.");
    expect(sdSpec.params.headCount).toBe(5);
    expect(measureStudioMannequinBodyFloor(sdSpec, poseAfterSd).lowestY).toBeCloseTo(0, 3);

    fireEvent.click(screen.getByRole("button", { name: /^관절/ }));
    expect(screen.getByRole("button", { name: "턱 괴기" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "좌측 콘트라포스토" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: /되돌리기/ }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "턱 괴기" }).getAttribute("aria-pressed")).toBe("false");
      expect(screen.getByRole("button", { name: "좌측 콘트라포스토" }).getAttribute("aria-pressed")).toBe("true");
    });

    fireEvent.click(screen.getByRole("button", { name: /다시실행/ }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "턱 괴기" }).getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByRole("button", { name: "좌측 콘트라포스토" }).getAttribute("aria-pressed")).toBe("true");
    });
  });

  it("잘못된/미지원 JSON 가져오기는 기존 포즈를 보존한 채 오류를 안내하고, 구버전/부분 오염 JSON은 안전 복구 후 안내한다", async () => {
    renderPanel();
    await waitForPersistenceReady();

    fireEvent.click(screen.getByRole("button", { name: "달리기" }));
    await waitFor(() => expect(sceneHandle.setPose).toHaveBeenCalled());
    const runPose = vi.mocked(sceneHandle.setPose).mock.calls.at(-1)?.[0];
    vi.mocked(sceneHandle.setPose).mockClear();

    const fileInput = document.querySelector('input[accept=".mannequin,.json"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    // 1) 미지원 상위 버전(v99) 파일 → 기존 달리기 포즈 유지 + 명확한 한글 안내
    const futureFile = new File(
      [JSON.stringify({ kind: "studio-mannequin-state", version: 99, pose: { joints: {}, pelvisOffset: [0, 0, 0] } })],
      "future.mannequin",
      { type: "application/json" },
    );
    fireEvent.change(fileInput, { target: { files: [futureFile] } });
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("지원하지 않는 데생 인형 문서 버전");
    });
    expect(sceneHandle.setPose).not.toHaveBeenCalled();

    // 2) 비정상 rig 하위 필드가 섞인 v3 파일 → 유효한 체형·포즈·사면도는 살리고 복구 안내 표시
    const sitPreset = STUDIO_MANNEQUIN_POSE_PRESETS.find((p) => p.id === "sit-chair")!;
    const partialDirtyFile = new File(
      [
        JSON.stringify({
          kind: "studio-mannequin-state",
          version: 3,
          params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 175 },
          pose: sitPreset.pose,
          rig: { quadView: true, contrapposto: "invalid-dir", cameraFovDeg: 500 },
        }),
      ],
      "dirty.mannequin",
      { type: "application/json" },
    );
    fireEvent.change(fileInput, { target: { files: [partialDirtyFile] } });
    await waitFor(() => {
      expect(sceneHandle.setPose).toHaveBeenCalled();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText(/안전한 기본값으로 복구/)).toBeTruthy();
    });
    expect(sceneHandle.setQuadView).toHaveBeenCalledWith(true);
    expect(sceneHandle.setCameraFovDeg).toHaveBeenCalledWith(85);
    expect(runPose).toBeDefined();
  });

  it("WebGL 컨텍스트 손실 시 작업 중인 포즈를 유지한 채 재연결·2D 복귀 안내를 띄운다", async () => {
    const callsBefore = createScene.mock.calls.length;
    renderPanel();
    await waitForPersistenceReady();

    fireEvent.click(screen.getByRole("button", { name: /^체형/ }));
    fireEvent.change(screen.getByLabelText(/신장/), { target: { value: "178" } });

    const sceneOpts = createScene.mock.calls.at(-1)?.[0] as {
      onContextLost?: () => void;
      onContextRestored?: () => void;
    };
    act(() => {
      sceneOpts.onContextLost?.();
    });

    const recovery = screen.getByTestId("studio-mannequin-webgl-recovery");
    expect(recovery.textContent).toContain("포즈와 체형 비율은 그대로 보관");
    expect(screen.getByRole("button", { name: "2D 원고로 복귀" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "다시 연결 시도" }));
    await waitFor(() => {
      expect(createScene.mock.calls.length).toBeGreaterThan(callsBefore + 1);
    });
    expect(screen.queryByTestId("studio-mannequin-webgl-recovery")).toBeNull();
    expect((screen.getByLabelText(/신장/) as HTMLInputElement).value).toBe("178");
  });

  it("page 모드에서는 중복 닫기 X와 전역 Escape 종료를 끄고 flex-1 높이를 쓰며, modal에서는 포커스 격리와 상단 경고를 유지한다", async () => {
    const onPageClose = vi.fn();
    const { unmount: unmountPage } = renderPanel({ presentation: "page", onClose: onPageClose });
    const dialogEl = document.querySelector<HTMLElement>("[data-studio-mannequin-dialog='true']")!;
    const stageEl = document.querySelector<HTMLElement>("[data-studio-mannequin-stage='true']")!;
    expect(dialogEl.getAttribute("role")).toBe("region");
    expect(dialogEl.className).toContain("md:flex-1");
    expect(dialogEl.className).toContain("md:min-h-0");
    expect(stageEl.className).toContain("min-h-[16rem]");
    expect(dialogEl.className).not.toContain("h-[calc(100dvh-7.5rem)]");
    expect(screen.queryByRole("button", { name: "3D 데생 인형 닫기" })).toBeNull();

    await waitFor(() => {
      expect(persistenceRuntimeMocks.load).toHaveBeenCalled();
    });
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onPageClose).not.toHaveBeenCalled();
    unmountPage();

    const bgSibling = document.createElement("div");
    bgSibling.setAttribute("data-testid", "outside-sibling");
    document.body.append(bgSibling);
    const onModalClose = vi.fn();
    const { unmount: unmountModal } = renderPanel({ presentation: "modal", onClose: onModalClose });
    await waitForPersistenceReady();

    expect(bgSibling.hasAttribute("inert")).toBe(true);
    const modalRoot = document.querySelector<HTMLElement>("[data-studio-mannequin-dialog='true']")!;
    expect(modalRoot.querySelector(".overscroll-contain")).toBeTruthy();

    fireEvent.keyDown(modalRoot, { key: "Escape" });
    await waitFor(() => expect(onModalClose).toHaveBeenCalledOnce());
    unmountModal();
    expect(bgSibling.hasAttribute("inert")).toBe(false);
    bgSibling.remove();
  });

  it("외부 저장 직후 재마운트할 때 skipUnmountFlushRef가 켜져 있으면 이전 포즈 언마운트 flush를 건너뛰고 새 마운트에서 해제한다", async () => {
    const skipUnmountFlushRef = { current: false };
    const first = renderPanel({ skipUnmountFlushRef });
    await waitForPersistenceReady();
    persistenceRuntimeMocks.save.mockClear();

    skipUnmountFlushRef.current = true;
    first.unmount();
    expect(persistenceRuntimeMocks.save).not.toHaveBeenCalled();

    const second = renderPanel({ skipUnmountFlushRef });
    await waitForPersistenceReady();
    expect(skipUnmountFlushRef.current).toBe(false);
    persistenceRuntimeMocks.save.mockClear();

    second.unmount();
    expect(persistenceRuntimeMocks.save).toHaveBeenCalledTimes(1);
  });
});
