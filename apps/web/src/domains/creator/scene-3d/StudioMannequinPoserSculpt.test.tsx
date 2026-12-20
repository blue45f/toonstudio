// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { measureStudioMannequinBodyFloor } from "./studio-mannequin-pose-ground-contact";
import { findStudioMannequinPosePreset, normalizeStudioMannequinPose } from "./studio-mannequin-poses";
import type { StudioMannequinSceneHandle } from "./studio-mannequin-scene";

const scene = vi.hoisted(() => ({
  setPose: vi.fn<StudioMannequinSceneHandle["setPose"]>(),
  setBodySpec: vi.fn<StudioMannequinSceneHandle["setBodySpec"]>(),
  setEcorcheState: vi.fn<NonNullable<StudioMannequinSceneHandle["setEcorcheState"]>>(),
  dispose: vi.fn(),
} satisfies Partial<StudioMannequinSceneHandle>));
vi.mock("./studio-mannequin-scene", () => ({ createStudioMannequinScene: () => scene }));
vi.mock("./studio-mannequin-bg3d-preset-sqlite-repository", () => ({
  getProductStudioMannequinStateSqliteRepository: () => ({
    authority: "sqlite", load: async () => null, save: async (state: unknown) => state,
  }),
}));

const { StudioMannequinPoserPanel } = await import("./StudioMannequinPoserPanel");
const button = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));
const pose = () => scene.setPose.mock.lastCall![0];
const spec = () => scene.setBodySpec.mock.lastCall![0];
const hands = () => scene.setEcorcheState.mock.lastCall?.[0]?.fingerPose;

async function openShaper() {
  render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "3D 데생 인형 닫기" })).toHaveProperty("disabled", false));
  button(/^인형 외형/);
  tab("추천·포즈");
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("인형 외형의 실제 셰이퍼 버튼", () => {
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
