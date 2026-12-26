// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { measureStudioMannequinBodyFloor } from "./studio-mannequin-pose-ground-contact";
import type { Studio3dQuickPoseHandle } from "./poser/studio-mannequin-poser-contracts";
import { STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "./studio-mannequin-model";
import * as poseIO from "./studio-mannequin-poser-io";
import {
  findStudioMannequinPosePreset, normalizeStudioMannequinPose, serializeStudioMannequinState,
  type StudioMannequinPersistentState,
} from "./studio-mannequin-poses";
import type { StudioMannequinSceneHandle } from "./studio-mannequin-scene";

const scene = vi.hoisted(() => ({
  setPose: vi.fn<StudioMannequinSceneHandle["setPose"]>(),
  setBodySpec: vi.fn<StudioMannequinSceneHandle["setBodySpec"]>(),
  setPartner: vi.fn<NonNullable<StudioMannequinSceneHandle["setPartner"]>>(),
  setProjection: vi.fn<StudioMannequinSceneHandle["setProjection"]>(),
  setCameraFovDeg: vi.fn<NonNullable<StudioMannequinSceneHandle["setCameraFovDeg"]>>(),
  setCameraPreset: vi.fn<StudioMannequinSceneHandle["setCameraPreset"]>(),
  setEcorcheState: vi.fn<NonNullable<StudioMannequinSceneHandle["setEcorcheState"]>>(),
  dispose: vi.fn(),
} satisfies Partial<StudioMannequinSceneHandle>));
vi.mock("./studio-mannequin-scene", () => ({ createStudioMannequinScene: () => scene }));
const storage = vi.hoisted(() => ({
  load: vi.fn<() => Promise<StudioMannequinPersistentState | null>>(async () => null),
  save: vi.fn(async (state: StudioMannequinPersistentState) => state),
}));
vi.mock("./studio-mannequin-bg3d-preset-sqlite-repository", () => ({
  getProductStudioMannequinStateSqliteRepository: () => ({ authority: "sqlite", ...storage }),
}));

const { StudioMannequinPoserPanel } = await import("./StudioMannequinPoserPanel");
const button = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));
const pose = () => scene.setPose.mock.lastCall![0];
const spec = () => scene.setBodySpec.mock.lastCall![0];
const hands = () => scene.setEcorcheState.mock.lastCall?.[0]?.fingerPose;

function selectFigure(figure: "lead" | "partner") {
  const target = document.querySelector(`[data-studio-mannequin-duo-figure="${figure}"]`);
  if (!target) throw new Error("인형을 선택할 수 없습니다.");
  fireEvent.click(target);
}

async function openDocument(state: StudioMannequinPersistentState) {
  const input = document.querySelector<HTMLInputElement>('input[accept=".mannequin,.json"]');
  if (!input) throw new Error("인형 파일 선택기가 없습니다.");
  const file = new File([serializeStudioMannequinState(state)], "포즈.mannequin", { type: "application/json" });
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() => expect(spec().params.heightCm).toBe(state.params.heightCm));
}

async function openShaper() {
  render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "3D 데생 인형 닫기" })).toHaveProperty("disabled", false));
  button(/^인형 외형/);
  tab("추천·포즈");
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

describe("인형 외형의 실제 셰이퍼 버튼", () => {
  it("2인 프리셋을 한 단계로 되돌리면 원래 인원과 상대의 손 편집 이력이 돌아오고 바꾼 렌즈는 유지된다", async () => {
    const original: StudioMannequinPersistentState = {
      params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
      pose: { joints: { head: [0, 0.2, 0] }, pelvisOffset: [0, 0, 0] },
      hands: { fingerPose: { left: { index: [22, 34, 44] } }, leftSplayDeg: { index: 10 }, rightSplayDeg: {} },
      rig: { expression: "smile", cameraFovDeg: 55, handContacts: { left: "ground", right: "ground" } },
    };
    storage.load.mockResolvedValueOnce(original);
    const actions = createRef<Studio3dQuickPoseHandle>();
    const download = vi.spyOn(poseIO, "downloadTextBlob").mockImplementation(() => undefined);
    render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} quickActionRef={actions} />);
    await waitFor(() => expect(scene.setEcorcheState.mock.lastCall?.[0]?.expression).toBe("smile"));
    const snapshot = () => {
      fireEvent.click(screen.getByTitle("포즈 및 체형 JSON 다운로드"));
      return download.mock.lastCall?.[0];
    };
    const apply = (source: string, preset: string) => {
      fireEvent.change(screen.getByLabelText("포즈 라이브러리 검색"), { target: { value: preset } });
      const card = document.querySelector(`[data-studio-pose-library-entry="${source}:${preset}"] button`);
      if (!card) throw new Error(`두 인물 프리셋이 없습니다. ${preset}`);
      fireEvent.click(card);
    };
    expect(snapshot()).toBe(serializeStudioMannequinState(original));
    apply("mannequin", "couple-hug-front");
    expect(scene.setPartner.mock.lastCall?.[0]).toBeTruthy();
    act(() => actions.current?.applyCameraLens("tele-85mm"));
    const hug = snapshot();
    button(/^되돌리기 \(1개 가능\)$/);
    expect(scene.setPartner.mock.lastCall?.[0]).toBeNull();
    expect(snapshot()).toBe(serializeStudioMannequinState({ ...original, rig: { ...original.rig, cameraFovDeg: 22 } }));
    button(/^다시실행 \(1개 가능\)$/);
    expect(snapshot()).toBe(hug);

    selectFigure("partner");
    act(() => actions.current?.applyHandGrip("coffee-cup", false));
    const gripped = snapshot();
    expect(gripped).not.toBe(hug);
    apply("webtoon", "dramatic-wall-slam-kabe-don");
    const wall = snapshot();
    expect(wall).not.toBe(gripped);
    button(/^되돌리기 \(2개 가능\)$/);
    expect(snapshot()).toBe(gripped);
    button(/^다시실행 \(1개 가능\)$/);
    expect(snapshot()).toBe(wall);
    button(/^되돌리기 \(2개 가능\)$/);
    button(/^상대 되돌리기$/);
    expect(snapshot()).toBe(hug);
    expect(screen.getByRole("button", { name: "다시실행 (1개 가능)" })).toHaveProperty("disabled", false);
    button(/^상대 다시 실행$/);
    expect(snapshot()).toBe(gripped);
    selectFigure("partner");
    act(() => actions.current?.applyHandGrip("phone-grip", false));
    expect(snapshot()).not.toBe(gripped);
    selectFigure("lead");
    expect(screen.getByRole("button", { name: "다시실행" })).toHaveProperty("disabled", true);
    button(/^상대 되돌리기$/);
    expect(snapshot()).toBe(gripped);
  });

  it.each(["상대 손", "키", "렌즈"])("문서 교체를 되돌린 뒤 %s 변경 시 앞선 표정만 다시 실행한다", async edit => {
    const actor = { params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 160 },
      pose: normalizeStudioMannequinPose({ joints: { head: [0, 0.2, 0] } }) };
    storage.load.mockResolvedValueOnce({ ...actor, rig: { expression: "smile", cameraFovDeg: 55 },
      partner: { ...actor, offset: [0.75, 0, 0], yawRad: 0.6 } });
    const actions = createRef<Studio3dQuickPoseHandle>();
    render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} quickActionRef={actions} />);
    await waitFor(() => expect(scene.setEcorcheState.mock.lastCall?.[0]?.expression).toBe("smile"));
    act(() => actions.current?.applyExpression("surprise"));
    await openDocument({ ...actor, params: { ...actor.params, heightCm: 190 } });
    button(/^되돌리기 \(2개 가능\)$/);
    button(/^되돌리기 \(1개 가능\)$/);
    expect(screen.getByRole("button", { name: "다시실행 (2개 가능)" })).toHaveProperty("disabled", false);
    if (edit === "상대 손") {
      selectFigure("partner");
      act(() => actions.current?.applyHandGrip("coffee-cup", false));
      selectFigure("lead");
    } else if (edit === "키") {
      button(/^인형 외형/);
      tab("체형");
      fireEvent.change(screen.getByRole("slider", { name: /^키/ }), { target: { value: "180" } });
    } else {
      act(() => actions.current?.applyCameraLens("tele-85mm"));
    }
    const partner = scene.setPartner.mock.lastCall?.[0];
    expect(partner).toBeTruthy();
    if (edit === "상대 손") expect(partner?.hands).toBeDefined();
    button(/^다시실행 \(1개 가능\)$/);
    expect(scene.setEcorcheState.mock.lastCall?.[0]?.expression).toBe("surprise");
    expect(scene.setCameraFovDeg.mock.lastCall?.[0]).toBe(edit === "렌즈" ? 22 : 55);
    expect(spec().params.heightCm).toBe(edit === "키" ? 180 : 160);
    expect(scene.setPartner.mock.lastCall?.[0]).toEqual(partner);
    expect(screen.getByRole("button", { name: "다시실행" })).toHaveProperty("disabled", true);
    if (edit === "상대 손") {
      button(/^상대 되돌리기$/);
      expect(scene.setPartner.mock.lastCall?.[0]?.hands).toBeUndefined();
      button(/^상대 다시 실행$/);
      expect(scene.setPartner.mock.lastCall?.[0]).toEqual(partner);
    }
  });

  it("파일 교체 한 번을 되돌리고 다시 실행하면 체형·두 사람의 손·표정·렌즈가 내보내기와 저장까지 함께 바뀐다", async () => {
    const original: StudioMannequinPersistentState = {
      params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 160 },
      pose: { joints: { head: [0, 0.2, 0] }, pelvisOffset: [0, 0, 0] },
      hands: { fingerPose: { left: { index: [24, 36, 42] } }, leftSplayDeg: { index: 12 }, rightSplayDeg: {} },
      rig: { expression: "smile", cameraFovDeg: 22 },
    };
    const replacement: StudioMannequinPersistentState = {
      params: { ...original.params, heightCm: 190 },
      pose: { joints: { chest: [0.1, 0, 0] }, pelvisOffset: [0, 0.1, 0] },
      hands: { fingerPose: { right: { ring: [56, 68, 72] } }, leftSplayDeg: {}, rightSplayDeg: { ring: -8 } },
      rig: { expression: "sad", cameraFovDeg: 55, projection: "orthographic", handContacts: { left: "ground", right: "ground" } },
      partner: { params: original.params, pose: original.pose, hands: original.hands, offset: [0.75, 0.1, -0.25], yawRad: 0.6 },
    };
    storage.load.mockResolvedValueOnce(original);
    const download = vi.spyOn(poseIO, "downloadTextBlob").mockImplementation(() => undefined);
    const actions = createRef<Studio3dQuickPoseHandle>();
    const view = render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} quickActionRef={actions} />);
    await waitFor(() => expect(scene.setBodySpec.mock.lastCall?.[0].params.heightCm).toBe(160));
    function verify(state: StudioMannequinPersistentState) {
      expect(spec().params.heightCm).toBe(state.params.heightCm);
      expect(scene.setCameraFovDeg.mock.lastCall?.[0]).toBe(state.rig?.cameraFovDeg);
      expect(scene.setProjection.mock.lastCall?.[0]).toBe(state.rig?.projection ?? "perspective");
      expect(scene.setEcorcheState.mock.lastCall?.[0]).toMatchObject({ expression: state.rig?.expression, ...state.hands });
      const partner = scene.setPartner.mock.lastCall?.[0];
      if (state.partner) {
        expect(partner).toMatchObject({ offset: state.partner.offset, hands: state.partner.hands });
        expect(partner?.spec.params.heightCm).toBe(state.partner.params.heightCm);
      } else expect(partner).toBeNull();
      fireEvent.click(screen.getByTitle("포즈 및 체형 JSON 다운로드"));
      expect(download.mock.lastCall?.[0]).toBe(serializeStudioMannequinState(state));
    }
    verify(original);
    await openDocument(replacement);
    verify(replacement);
    act(() => actions.current?.applyHandGrip("coffee-cup", false));
    fireEvent.click(screen.getByTitle("포즈 및 체형 JSON 다운로드"));
    const gripped = download.mock.lastCall?.[0];
    expect(gripped).not.toBe(serializeStudioMannequinState(replacement));
    button(/^되돌리기 \(2개 가능\)$/);
    verify(replacement);
    button(/^다시실행 \(1개 가능\)$/);
    fireEvent.click(screen.getByTitle("포즈 및 체형 JSON 다운로드"));
    expect(download.mock.lastCall?.[0]).toBe(gripped);
    button(/^되돌리기 \(2개 가능\)$/);
    verify(replacement);
    act(() => actions.current?.applyExpression("surprise"));
    verify({ ...replacement, rig: { ...replacement.rig, expression: "surprise" } });
    button(/^되돌리기 \(2개 가능\)$/);
    verify(replacement);
    button(/^되돌리기 \(1개 가능\)$/);
    verify(original);
    button(/^다시실행 \(2개 가능\)$/);
    verify(replacement);
    view.unmount();
    const persisted = storage.save.mock.lastCall?.[0];
    if (!persisted) throw new Error("마지막 문서가 저장되지 않았습니다.");
    expect(serializeStudioMannequinState(persisted)).toBe(serializeStudioMannequinState(replacement));
  });

  it("빠른 표정과 페이지에서 지정한 표정을 손과 몸의 자세를 바꾸지 않고 장면에 보낸다", async () => {
    const actions = createRef<Studio3dQuickPoseHandle>();
    render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} quickActionRef={actions} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "3D 데생 인형 닫기" })).toHaveProperty("disabled", false));
    button(/^추가 포즈 도구$/);
    fireEvent.click(screen.getByText(/손 파지 · 체형/));
    const before = pose();
    const fingers = hands();
    const poseCalls = scene.setPose.mock.calls.length;
    fireEvent.click(screen.getByTestId("quick-expr-smile"));
    expect(screen.getByTestId("quick-expr-smile").getAttribute("aria-pressed")).toBe("true");
    expect(scene.setEcorcheState.mock.lastCall?.[0]?.expression).toBe("smile");
    act(() => actions.current?.applyExpression("sad"));
    expect(scene.setEcorcheState.mock.lastCall?.[0]?.expression).toBe("sad");
    expect(screen.getByTestId("quick-expr-sad").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("quick-expr-surprise"));
    expect(scene.setEcorcheState.mock.lastCall?.[0]?.expression).toBe("surprise");
    fireEvent.click(screen.getByTestId("quick-expr-surprise"));
    fireEvent.click(screen.getByTestId("quick-pose-undo"));
    expect(scene.setEcorcheState.mock.lastCall?.[0]?.expression).toBe("sad");
    fireEvent.click(screen.getByTestId("quick-pose-undo"));
    expect(scene.setEcorcheState.mock.lastCall?.[0]?.expression).toBe("smile");
    fireEvent.click(screen.getByTestId("quick-pose-redo"));
    expect(screen.getByTestId("quick-expr-sad").getAttribute("aria-pressed")).toBe("true");
    expect(scene.setPose).toHaveBeenCalledTimes(poseCalls);
    expect(pose()).toEqual(before);
    expect(hands()).toEqual(fingers);
  });

  it("달리기와 짝다리가 몸에 적용되며 양손을 덮어쓰지 않는다", async () => {
    await openShaper();
    button(/^손 포즈: 주먹 선택/);
    const wrist = pose().joints.rightHand;
    expect(wrist).toBeDefined();
    button(/역동적인 달리기 선택/);
    const run = normalizeStudioMannequinPose(findStudioMannequinPosePreset("run")!.pose);
    expect(pose().joints.leftUpperLeg).toEqual(run.joints.leftUpperLeg);
    expect(pose().joints.rightLowerLeg).toEqual(run.joints.rightLowerLeg);
    expect(pose().joints.rightHand).toEqual(wrist);
    expect(measureStudioMannequinBodyFloor(spec(), pose()).lowestY).toBeCloseTo(0, 5);
    button(/시크한 짝다리 선택/);
    expect(pose().joints.pelvis?.[2]).toBeGreaterThan(0);
    expect(pose().joints.leftUpperLeg).not.toEqual(pose().joints.rightUpperLeg);
    expect(pose().joints.rightHand).toEqual(wrist);
    expect(hands()?.right?.index).toEqual([100, 100, 100]);
    const hip = pose();
    tab("얼굴 레시피");
    tab("코");
    button(/귀여운 점코/);
    expect(spec().params.noseHeight).toBe(0.84);
    expect(pose()).toEqual(hip);
  });

  it("손만 바꿀 때 달리기를 유지하고 얼굴 변경은 손·포즈·수동 체형을 건드리지 않는다", async () => {
    await openShaper();
    tab("체형");
    button(/장신 8.5등신/);
    expect(spec().params.heightCm).toBe(186);
    fireEvent.change(screen.getByRole("slider", { name: /^키/ }), { target: { value: "190" } });
    tab("추천·포즈");
    button(/역동적인 달리기 선택/);
    expect(spec().params.heightCm).toBe(190);
    const running = pose();
    button(/^손 포즈: 주먹 선택/);
    expect(pose().joints.leftUpperLeg).toEqual(running.joints.leftUpperLeg);
    expect(pose().pelvisOffset).toEqual(running.pelvisOffset);
    const posed = pose();
    button(/^포즈$/);
    button(/^인형 외형/);
    const beforeFace = scene.setPose.mock.calls.length;
    tab("얼굴 레시피");
    tab("눈");
    button(/강렬한 소년만화눈/);
    tab("얼굴형");
    button(/둥근 동안형/);
    expect(spec().params).toMatchObject({ heightCm: 190, headCount: 8.5, eyeScale: 0.96, faceWidth: 1.15 });
    expect(scene.setPose).toHaveBeenCalledTimes(beforeFace);
    expect(pose()).toEqual(posed);
    expect(hands()?.left?.index).toEqual([100, 100, 100]);
    tab("체형");
    expect(screen.getByRole("slider", { name: /^키/ })).toHaveProperty("value", "190");
    button(/표준 7.5등신/);
    expect(spec().params).toMatchObject({ heightCm: 170, headCount: 7.5, eyeScale: 0.96 });
    expect(pose()).toEqual(posed);
    expect(hands()?.left?.index).toEqual([100, 100, 100]);
  });

  it("장르 레시피는 체형과 얼굴, 짝다리와 V 손을 함께 적용하고 슬라이더도 동기화한다", async () => {
    await openShaper();
    button(/학원 로맨스 주인공 지원 범주 적용/);
    expect(spec().params).toMatchObject({ heightCm: 165, noseHeight: 0.84, eyeScale: 1.16 });
    expect(pose().joints.pelvis?.[2]).toBeGreaterThan(0);
    expect(hands()?.right?.index).toEqual([0, 0, 0]);
    expect(hands()?.right?.ring).toEqual([100, 100, 100]);
    tab("체형");
    expect(screen.getByRole("slider", { name: /^키/ })).toHaveProperty("value", "165");
  });
});
