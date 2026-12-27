// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { MeshBasicMaterial, PerspectiveCamera } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Studio3dQuickPoseHandle, StudioMannequinApplyBody } from "./poser/studio-mannequin-poser-contracts";
import { STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "./studio-mannequin-model";
import { canonicalizeStudioMannequinPartner, type StudioMannequinPersistentState } from "./studio-mannequin-poses";
import { relaxedMannequinHands } from "./use-studio-mannequin-hand-pose";
import { readStudioMannequinCaptureCamera } from "./studio-mannequin-capture-camera";
import { STUDIO_MANNEQUIN_DEFAULT_LIGHTING_PLAN } from "./studio-mannequin-lighting";
import { resolveStudioMannequinCameraFrame, snapshotStudioMannequinLightingPlan, type StudioMannequinCameraPreset, type StudioMannequinSceneHandle, type StudioMannequinSceneOptions } from "./studio-mannequin-scene";
import {
  StudioMannequinWebglUnavailableError,
  probeStudioMannequinWebgl2Support,
} from "./studio-mannequin-webgl-probe";

const sceneHandle: StudioMannequinSceneHandle = {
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
    width: 320,
    height: 240,
    displayWidth: 320,
    displayHeight: 240,
  })),
  dispose: vi.fn(),
};

const mockCreateScene = vi.hoisted(() => vi.fn());
const mockLoadState = vi.hoisted(() => vi.fn<() => Promise<unknown>>(async () => null));
const mockSaveState = vi.hoisted(() => vi.fn(async (s: unknown) => s));

vi.mock("./studio-mannequin-scene", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./studio-mannequin-scene")>();
  return {
    ...actual,
    createStudioMannequinScene: (...args: unknown[]) => mockCreateScene(...args),
  };
});

vi.mock("./studio-mannequin-bg3d-preset-sqlite-repository", () => ({
  getProductStudioMannequinStateSqliteRepository: () => ({
    load: () => mockLoadState(),
    save: (s: unknown) => mockSaveState(s),
  }),
}));

const { StudioMannequinPoserPanel } = await import("./StudioMannequinPoserPanel");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  mockCreateScene.mockReset();
  mockCreateScene.mockImplementation(() => sceneHandle);
  mockLoadState.mockReset();
  mockLoadState.mockResolvedValue(null);
  mockSaveState.mockReset();
  vi.mocked(sceneHandle.setCameraFovDeg!).mockClear();
});

function renderObservedCamera(preset: StudioMannequinCameraPreset, fov: number) {
  const scene = mockCreateScene.mock.calls.at(-1)?.[0] as StudioMannequinSceneOptions;
  const frame = resolveStudioMannequinCameraFrame(1.7, preset);
  const camera = new PerspectiveCamera(fov, 1, 0.05, 60);
  camera.position.set(...frame.position);
  camera.lookAt(...frame.target);
  act(() => scene.onCaptureCameraChange?.(readStudioMannequinCaptureCamera(camera, true)));
}

describe("StudioMannequinEngineReadiness & Poser page/WebGL2 recovery", () => {
  it("저장한 인형이 복원되기 전에 기본 인형을 읽지 않고 복원 뒤에도 바뀐 포즈를 전송하지 않는다", async () => {
    let restore: (state: StudioMannequinPersistentState) => void = () => { throw new Error("저장소가 아직 열리지 않았습니다."); };
    const pending = new Promise<StudioMannequinPersistentState>(resolve => { restore = resolve; });
    mockLoadState.mockReturnValueOnce(pending);
    const material = new MeshBasicMaterial();
    const readStageFigures = vi.fn<NonNullable<StudioMannequinSceneHandle["readStageFigures"]>>(() => ({
      bodies: [], palette: { body: material, joint: material, landmark: material, eye: material },
      view: { position: [0, 1, 4], target: [0, 1, 0], fovDegrees: 22 },
    }));
    mockCreateScene.mockReturnValue({ ...sceneHandle, readStageFigures });
    const actions = createRef<Studio3dQuickPoseHandle>();
    const panel = render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} quickActionRef={actions} />);
    try {
      expect(mockLoadState).toHaveBeenCalled();
      expect(actions.current?.readStageFigures).toBeTypeOf("function");
      expect(actions.current?.readStageFigures?.()).toBeUndefined();
      expect(readStageFigures).not.toHaveBeenCalled();
      await act(async () => {
        restore({ params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 185 },
          pose: { joints: { head: [0.1, 0, 0] }, pelvisOffset: [0, 0, 0] }, rig: { expression: "sad", cameraFovDeg: 22 } });
        await pending;
      });
      const restored = actions.current?.readStageFigures?.();
      if (!restored) throw new Error("복원한 인형을 불러오지 못했습니다.");
      expect(restored.isCurrent()).toBe(true);
      expect(vi.mocked(sceneHandle.setBodySpec).mock.lastCall?.[0].params.heightCm).toBe(185);
      act(() => actions.current?.applyExpression("smile"));
      expect(restored.isCurrent()).toBe(false);
      const changed = actions.current?.readStageFigures?.();
      expect(changed?.isCurrent()).toBe(true);
      panel.unmount();
      expect(changed?.isCurrent()).toBe(false);
    } finally {
      material.dispose();
    }
  });

  it("저장 중에 표정만 다시 바꾸면 같은 포즈와 렌즈로 최신 표정까지 저장한다", async () => {
    let release: () => void = () => { throw new Error("저장 대기가 시작되지 않았습니다."); };
    const pending = new Promise<void>(resolve => { release = resolve; });
    mockSaveState.mockImplementationOnce(async state => { await pending; return state; });
    const actions = createRef<Studio3dQuickPoseHandle>();
    const body = createRef<StudioMannequinApplyBody>();
    render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} applyBodyRef={body} quickActionRef={actions} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "3D 데생 인형 닫기" })).toHaveProperty("disabled", false));
    let result: Promise<boolean> | undefined;
    act(() => {
      actions.current?.applyCameraLens("tele-85mm");
      actions.current?.applyExpression("angry");
      result = body.current?.({});
    });
    const first = mockSaveState.mock.calls[0]?.[0];
    if (!first || typeof first !== "object") throw new Error("첫 저장본이 없습니다.");
    expect(first).toMatchObject({ rig: { expression: "angry", cameraFovDeg: 22 } });
    act(() => actions.current?.applyExpression("surprise"));
    await act(async () => { release(); expect(await result).toBe(true); });
    expect(mockSaveState).toHaveBeenCalledTimes(2);
    expect(mockSaveState.mock.lastCall?.[0]).toEqual({
      ...first, rig: { expression: "surprise", cameraFovDeg: 22 },
    });
  });

  it("콘티 적용 전 편집한 체형·손·관절과 두 인물을 같은 저장소에 복원하고 카메라를 마지막에 맞춘다", async () => {
    const restoreCamera = vi.fn();
    const setEcorcheState = vi.fn<NonNullable<StudioMannequinSceneHandle["setEcorcheState"]>>();
    mockCreateScene.mockReturnValue({ ...sceneHandle, setEcorcheState, captureStoryboardCamera: () => restoreCamera });
    const params = { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 183, headCount: 8.1 };
    const original: StudioMannequinPersistentState = {
      params,
      pose: { joints: { head: [0.12, -0.13, 0.16], leftUpperArm: [0.2, 0.1, 0.08] }, pelvisOffset: [0.01, 0.03, 0] },
      hands: { ...relaxedMannequinHands(), leftSplayDeg: { index: 7 }, rightSplayDeg: { little: -6 } },
      rig: { expression: "sad", cameraFovDeg: 51, projection: "orthographic" },
      partner: canonicalizeStudioMannequinPartner({
        params, pose: { joints: { neck: [0, 0.15, 0] }, pelvisOffset: [0, 0, 0] },
        hands: { ...relaxedMannequinHands(), rightSplayDeg: { middle: 5 } },
        offset: [0.82, 0, -0.12], yawRad: 0.6,
      }),
    };
    mockLoadState.mockResolvedValueOnce(original);
    const actions = createRef<Studio3dQuickPoseHandle>();
    const body = createRef<StudioMannequinApplyBody>();
    const view = render(<StudioMannequinPoserPanel open presentation="page" onClose={vi.fn()} onInsert={vi.fn()}
      applyBodyRef={body} quickActionRef={actions} />);
    const restore = await waitFor(() => {
      const undo = actions.current?.captureStoryboardUndo?.();
      if (!undo) throw new Error("콘티를 적용할 인형이 아직 준비되지 않았습니다.");
      return undo;
    });
    await waitFor(() => expect(setEcorcheState.mock.lastCall?.[0]?.expression).toBe("sad"));
    act(() => actions.current?.applyHandGrip("fist", true));
    await act(async () => {
      actions.current?.applyExpression("smile");
      expect(await body.current?.({ heightCm: 174, headCount: 7.7 }, "dramatic")).toBe(true);
    });
    const staged = mockSaveState.mock.calls.at(-1)?.[0];
    expect(staged).toMatchObject({ params: { heightCm: 174, headCount: 7.7 } });
    expect(staged).toMatchObject({ rig: { expression: "smile", cameraFovDeg: 51, projection: "orthographic" } });
    expect(staged).not.toMatchObject({ hands: original.hands });
    expect(staged).not.toMatchObject({ partner: { hands: original.partner?.hands } });

    mockSaveState.mockRejectedValueOnce(new Error("저장 공간이 부족합니다."));
    await act(async () => { expect(await restore()).toBe(false); });
    await act(async () => { expect(await restore()).toBe(true); });
    expect(mockSaveState.mock.calls.at(-1)?.[0]).toEqual(original);
    expect(setEcorcheState.mock.lastCall?.[0]?.expression).toBe("sad");
    expect(sceneHandle.setPose).toHaveBeenLastCalledWith(original.pose);
    expect(restoreCamera.mock.invocationCallOrder.at(-1)).toBeGreaterThan(vi.mocked(sceneHandle.setPose).mock.invocationCallOrder.at(-1) ?? 0);
    expect(await restore()).toBe(false);
    const stale = actions.current?.captureStoryboardUndo?.();
    if (!stale) throw new Error("복원한 포저를 다시 편집할 수 없습니다.");
    view.unmount();
    const count = mockSaveState.mock.calls.length;
    expect(await stale()).toBe(false);
    expect(mockSaveState).toHaveBeenCalledTimes(count);
  });

  it("포저의 체형·포즈·재질과 캡처 카메라가 실제 구도 브리프에 함께 표시된다", async () => {
    render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} initialPosePresetId="run" />);
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    expect(screen.getByTestId("composition-brief-empty")).toBeTruthy();
    renderObservedCamera("home", 47);
    const panel = screen.getByTestId("composition-brief-panel");
    await waitFor(() => expect(panel.textContent).toContain("pose:run"));
    expect(panel.textContent).toContain("신장 170cm");
    expect(panel.textContent).toContain("목조 인형");
    expect(panel.textContent).toContain("화각 47도");
  });

  it("프리셋과 리셋 명령 뒤 프레임이 관찰되면 현재 방향을 브리프에 반영한다", () => {
    render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    renderObservedCamera("home", 40);
    const brief = screen.getByTestId("composition-brief-text");
    const initial = brief.textContent;
    expect(initial).toContain("오른쪽 3/4 앞모습");
    fireEvent.click(screen.getByRole("button", { name: "측면" }));
    expect(sceneHandle.setCameraPreset).toHaveBeenCalledWith("side");
    expect(brief.textContent).toEqual(initial);
    renderObservedCamera("side", 40);
    expect(brief.textContent).toContain("오른쪽 옆모습");
    fireEvent.click(screen.getByRole("button", { name: "리셋" }));
    expect(sceneHandle.resetCamera).toHaveBeenCalled();
    expect(brief.textContent).toContain("오른쪽 옆모습");
    renderObservedCamera("home", 40);
    expect(brief.textContent).toEqual(initial);
  });

  it("probeStudioMannequinWebgl2Support가 WebGL2 컨텍스트를 확인하고 즉시 반환한다", () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Chromium Headless QA");
    const loseContext = vi.fn();
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation(((contextId: string) =>
        contextId === "webgl2" ? { getExtension: () => ({ loseContext }) } : null) as HTMLCanvasElement["getContext"]);

    expect(probeStudioMannequinWebgl2Support()).toBe(true);
    expect(getContext).toHaveBeenCalledWith("webgl2");
    expect(loseContext).toHaveBeenCalledTimes(1);

    getContext.mockImplementation((() => null) as HTMLCanvasElement["getContext"]);
    expect(probeStudioMannequinWebgl2Support()).toBe(false);
  });

  it("presentation='page'에서 포털 덮개 대신 인라인 영역으로 렌더링하고 외부 카메라 렌즈 요청을 3D FOV에 반영한다", async () => {
    const view = render(
      <div data-testid="poser-host">
        <StudioMannequinPoserPanel
          open
          presentation="page"
          onClose={vi.fn()}
          onInsert={vi.fn()}
          captureTarget="download"
          externalCameraRequest={{ fovDeg: 64, nonce: 0 }}
        />
      </div>,
    );

    const host = screen.getByTestId("poser-host");
    const region = host.querySelector('[data-studio-mannequin-dialog="true"]');
    expect(region).not.toBeNull();
    expect(region?.getAttribute("data-studio-mannequin-presentation")).toBe("page");
    expect(region?.getAttribute("role")).toBe("region");
    expect(screen.getByTestId("studio-poser-engine-status").getAttribute("data-engine-state")).toBe("ready");

    view.rerender(
      <div data-testid="poser-host">
        <StudioMannequinPoserPanel
          open
          presentation="page"
          onClose={vi.fn()}
          onInsert={vi.fn()}
          captureTarget="download"
          externalCameraRequest={{ fovDeg: 22, nonce: 1 }}
        />
      </div>,
    );

    await waitFor(() => {
      expect(sceneHandle.setCameraFovDeg).toHaveBeenCalledWith(22);
    });
  });

  it("사진 구도를 한 번만 적용하고 수동 방향·화각과 뒤이은 렌즈 변경을 구별한다", async () => {
    const orbit = { cameraXDeg: 2, cameraYDeg: 86 };
    const request = { fovDeg: 30, orbit, nonce: 1, quickLensId: "tele-85mm" as const };
    const onCameraChange = vi.fn();
    const props = { open: true, onInsert: vi.fn(), onClose: vi.fn(), onCameraChange };
    const view = render(<StudioMannequinPoserPanel {...props} externalCameraRequest={request} />);
    const apply = vi.mocked(sceneHandle.setCameraFovDeg!);
    await waitFor(() => expect(apply).toHaveBeenCalledWith(30, orbit));
    expect(apply).not.toHaveBeenCalledWith(22);
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    fireEvent.click(screen.getByRole("button", { name: "후면" }));
    fireEvent.click(screen.getByRole("button", { name: "광각 58°" }));
    expect(sceneHandle.setCameraPreset).toHaveBeenLastCalledWith("back");
    expect(apply).toHaveBeenLastCalledWith(58);
    renderObservedCamera("back", 58);
    expect(onCameraChange).toHaveBeenLastCalledWith({ cameraXDeg: 3, cameraYDeg: 180, fovDeg: 58 });

    apply.mockClear();
    view.rerender(<StudioMannequinPoserPanel {...props} externalCameraRequest={{ ...request }} />);
    expect(apply).not.toHaveBeenCalled();
    view.rerender(<StudioMannequinPoserPanel {...props} externalCameraRequest={{ fovDeg: 38, nonce: 2 }} />);
    expect(apply).toHaveBeenCalledWith(38);
    expect(apply).not.toHaveBeenCalledWith(30, orbit);
    expect(sceneHandle.setCameraPreset).toHaveBeenLastCalledWith("back");
  });

  it("4방향 버튼은 표시한 각도와 렌즈를 함께 적용하고 일반 앵글은 현재 렌즈를 유지한다", () => {
    render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    const apply = vi.mocked(sceneHandle.setCameraFovDeg!);
    for (const [id, yaw, fov] of [["front", 0, 28], ["three_quarter", 32, 30], ["side", 90, 26], ["face", 0, 20]] as const) {
      const button = screen.getByTestId(`mannequin-vrm-cam-${id}`);
      expect(button.textContent).toContain(`${fov}°`);
      fireEvent.click(button);
      expect(apply).toHaveBeenCalledWith(fov, {
        cameraXDeg: 0, cameraYDeg: yaw, ...(id === "face" ? { focus: "face" } : {}),
      });
      expect(button.getAttribute("aria-pressed")).toBe("true");
    }
    apply.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "측면" }));
    expect(sceneHandle.setCameraPreset).toHaveBeenLastCalledWith("side");
    expect(screen.getByTestId("mannequin-vrm-cam-face").getAttribute("aria-pressed")).toBe("false");
    expect(apply).not.toHaveBeenCalled();
  });

  it("WebGL2 미지원 시 원시 영문 예외 대신 한국어 호환 안내·오류 배지·캡처 비활성화·안전 복귀·재시도 복구를 제공한다", async () => {
    mockCreateScene.mockImplementationOnce(() => {
      throw new StudioMannequinWebglUnavailableError();
    });
    // SQLite 로딩 지연 중에도 WebGL2 미지원 시 기존 저장본을 덮지 않고 즉시 복귀 가능해야 함
    mockLoadState.mockReturnValueOnce(new Promise(() => undefined));
    const onClose = vi.fn();

    render(
      <StudioMannequinPoserPanel
        open
        presentation="page"
        onClose={onClose}
        onInsert={vi.fn()}
        captureTarget="download"
      />,
    );

    const badge = screen.getByTestId("studio-poser-engine-status");
    expect(badge.getAttribute("data-engine-state")).toBe("error");

    const errorCard = screen.getByTestId("studio-poser-webgl-error-card");
    expect(errorCard.textContent).toContain("이 브라우저에서는 3D 데생 인형 화면을 열 수 없어요");
    expect(errorCard.textContent).not.toContain("Error creating WebGL context");

    fireEvent.click(screen.getByRole("button", { name: "카메라·캡처" }));
    const captureBtn = screen.getByRole("button", { name: /PNG로 저장/u }) as HTMLButtonElement;
    expect(captureBtn.disabled).toBe(true);

    // 2D 원고 스튜디오 복귀 버튼이 저장소를 덮지 않고 즉시 닫기를 호출
    fireEvent.click(screen.getByTestId("studio-poser-return-studio"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockSaveState).not.toHaveBeenCalled();

    // 다시 확인 클릭 시 WebGL2 복구 -> ready 전환
    mockCreateScene.mockImplementationOnce(() => sceneHandle);
    fireEvent.click(screen.getByTestId("studio-poser-retry-webgl"));

    await waitFor(() => {
      expect(screen.getByTestId("studio-poser-engine-status").getAttribute("data-engine-state")).toBe("ready");
    });
    expect(screen.queryByTestId("studio-poser-webgl-error-card")).toBeNull();
  });
});
