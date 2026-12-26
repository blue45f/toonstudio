// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as controls from "./studio-3d-tactile-pose-controls";
import { solveStudioMannequinDuoPlacement } from "./studio-mannequin-duo-composition";
import { STUDIO_MANNEQUIN_BODY_PRESETS, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "./studio-mannequin-model";
import {
  findStudioMannequinPosePreset, mirrorStudioMannequinPose,
  type StudioMannequinPersistentState,
} from "./studio-mannequin-poses";
import type { StudioMannequinSceneHandle } from "./studio-mannequin-scene";
import { applyRecommendedHandGrip } from "./studio-mannequin-quick-pose-edit";
import { highFiveHands, resolveStudioMannequinLibraryHandState } from "./use-studio-mannequin-hand-pose";
import { SessionContext } from "@/domains/auth/public/session/auth-session-store";

const scene = vi.hoisted(() => ({
  setPose: vi.fn<StudioMannequinSceneHandle["setPose"]>(),
  setBodySpec: vi.fn<StudioMannequinSceneHandle["setBodySpec"]>(),
  setPartner: vi.fn<NonNullable<StudioMannequinSceneHandle["setPartner"]>>(),
  setEcorcheState: vi.fn<NonNullable<StudioMannequinSceneHandle["setEcorcheState"]>>(),
  setCameraPreset: vi.fn<StudioMannequinSceneHandle["setCameraPreset"]>(),
  setLightingRig: vi.fn<StudioMannequinSceneHandle["setLightingRig"]>(),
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
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const hands = () => scene.setEcorcheState.mock.lastCall?.[0];
const snapshot = () => ({
  pose: scene.setPose.mock.lastCall?.[0], hands: hands(), partner: scene.setPartner.mock.lastCall?.[0],
});

async function openPanel() {
  const panel = render(<StudioMannequinPoserPanel open onClose={vi.fn()} onInsert={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "3D 데생 인형 닫기" })).toHaveProperty("disabled", false));
  return panel;
}

async function openPageQuickControls() {
  const { StudioPoserPage } = await import("./StudioPoserPage");
  render(
    <MemoryRouter initialEntries={["/studio/poser"]}>
      <SessionContext value={{ data: null, ready: true, status: "unauthenticated", update: async () => null }}>
        <StudioPoserPage />
      </SessionContext>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByRole("button", { name: "컷에 넣기" })).toHaveProperty("disabled", false));
  fireEvent.keyDown(screen.getByRole("button", { name: /더 많은 도구/u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "빠른 조절" }));
}

function applyPreset(id: string) {
  fireEvent.change(screen.getByLabelText("포즈 라이브러리 검색"), { target: { value: id } });
  const card = document.querySelector(`[data-studio-pose-library-entry="mannequin:${id}"] button`);
  if (!card) throw new Error(`포즈 카드를 찾지 못했습니다. ${id}`);
  fireEvent.click(card);
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

describe("두 인물 하이파이브", () => {
  it("컵을 잡다가 손을 맞대면 몸과 양손, 상대 배치, 빠른 조절 표시가 함께 바뀌고 한 번에 복원된다", async () => {
    const panel = await openPanel();
    click("추가 포즈 도구");
    fireEvent.click(screen.getByText(/핀 고정 · 부위 · 손 파지/u));
    const cup = () => screen.getByTestId("quick-hand-grip-coffee-cup");
    fireEvent.click(cup());
    const before = snapshot();
    expect(before.hands?.fingerPose?.right?.index).toEqual([62, 62, 62]);
    expect(cup().getAttribute("aria-pressed")).toBe("true");
    applyPreset("couple-high-five");
    const after = snapshot();
    const opened = resolveStudioMannequinLibraryHandState("high-five");
    expect(opened?.rightSplayDeg).toEqual({ thumb: 4, index: 9, middle: 2, ring: -5, little: -12 });
    expect(resolveStudioMannequinLibraryHandState("hand-open")?.rightSplayDeg.thumb).toBe(13);
    expect(after.pose?.joints.rightHand).not.toEqual(before.pose?.joints.rightHand);
    expect(after.hands?.fingerPose?.right).toEqual(opened?.fingerPose.right);
    expect(after.hands?.rightSplayDeg).toEqual(opened?.rightSplayDeg);
    expect(after.hands?.fingerPose?.left).toEqual(before.hands?.fingerPose?.left);
    expect(after.hands?.leftSplayDeg).toEqual(before.hands?.leftSplayDeg);
    expect(after.partner?.hands?.leftSplayDeg).toEqual(opened?.leftSplayDeg);
    expect(after.partner?.hands?.rightSplayDeg).toEqual({});
    expect(cup().getAttribute("aria-pressed")).toBe("false");
    click("되돌리기 (2개 가능)");
    expect(snapshot()).toEqual(before);
    expect(cup().getAttribute("aria-pressed")).toBe("true");
    click("다시실행 (1개 가능)");
    expect(snapshot()).toEqual(after);
    expect(cup().getAttribute("aria-pressed")).toBe("false");
    panel.unmount();
    const saved = storage.save.mock.lastCall?.[0];
    expect(saved?.hands?.rightSplayDeg).toEqual(opened?.rightSplayDeg);
    expect(saved?.partner?.hands).toEqual(after.partner?.hands);
  });

  it.each(["패널", "독립 화면"])("%s에서 일괄 적용한 하이파이브는 추천 주먹 대신 맞댄 손을 유지하고 수동 파지는 허용한다", async surface => {
    vi.spyOn(controls, "requestFreeGeminiSceneStaging").mockResolvedValueOnce({
      ...controls.recommendSceneStagingFromText("기쁨"), posePresetId: "couple-high-five", handGripId: "fist", expressionId: "calm",
    });
    if (surface === "독립 화면") await openPageQuickControls();
    else {
      await openPanel();
      click("추가 포즈 도구");
    }
    fireEvent.click(screen.getByText(/렌즈 프리셋/u));
    fireEvent.click(screen.getByTestId("quick-ai-recommend-btn"));
    fireEvent.click(await screen.findByTestId("quick-ai-apply-btn"));
    await waitFor(() => expect(hands()?.rightSplayDeg?.thumb).toBe(4));
    const after = snapshot();
    expect(after.hands?.fingerPose?.right?.index).toEqual([0, 0, 0]);
    expect(after.partner?.hands?.leftSplayDeg.thumb).toBe(4);
    expect(after.pose?.joints.rightHand).toBeDefined();
    expect(screen.getByText("되돌리기 1 · 다시실행 0")).toBeTruthy();
    fireEvent.click(screen.getByText(/핀 고정 · 부위 · 손 파지/u));
    fireEvent.click(screen.getByTestId("quick-hand-grip-fist"));
    expect(hands()?.fingerPose?.right?.index).toEqual([100, 100, 100]);
    click("포즈 되돌리기");
    expect(snapshot()).toEqual(after);
  });

  it("다른 구도와 일상 동작은 추천한 파지를 함께 적용한다", () => {
    const apply = vi.fn();
    applyRecommendedHandGrip({ posePresetId: "couple-hug-front", handGripId: "open-hand" }, apply);
    applyRecommendedHandGrip({ posePresetId: "sit-chair", handGripId: "coffee-cup" }, apply);
    expect(apply.mock.calls).toEqual([["open-hand"], ["coffee-cup"]]);
  });

  it("주먹에서 시작해도 고정한 손가락과 반대 손은 유지하고 적용 뒤에는 손을 다시 편집할 수 있다", async () => {
    await openPanel();
    applyPreset("hand-fist");
    click("손가락 고정과 쥐기");
    click("주인공 오른손 검지 고정");
    applyPreset("couple-high-five");
    expect(hands()?.fingerPose?.right?.index).toEqual([100, 100, 100]);
    expect(hands()?.rightSplayDeg?.index).toBeUndefined();
    expect(hands()?.fingerPose?.right?.middle).toEqual([0, 0, 0]);
    expect(hands()?.rightSplayDeg?.middle).toBe(2);
    expect(hands()?.fingerPose?.left?.middle).toEqual([100, 100, 100]);
    applyPreset("hand-fist");
    expect(hands()?.fingerPose?.right?.middle).toEqual([100, 100, 100]);
    applyPreset("couple-hug-front");
    expect(hands()?.fingerPose?.right?.middle).toEqual([100, 100, 100]);
  });

  it("왼손으로 맞대면 좌우가 바뀌며 접촉하지 못하면 양손을 그대로 둔다", () => {
    const preset = findStudioMannequinPosePreset("couple-high-five");
    const fist = resolveStudioMannequinLibraryHandState("hand-fist");
    if (!preset || !fist) throw new Error("손 모양 또는 포즈를 찾지 못했습니다.");
    const input = { presetId: preset.id, leadPose: mirrorStudioMannequinPose(preset.pose), leadBodyParams: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS };
    const plan = solveStudioMannequinDuoPlacement(input);
    const lead = highFiveHands(plan, "lead", fist);
    expect(lead?.fingerPose.left?.index).toEqual([0, 0, 0]);
    expect(lead?.fingerPose.right).toEqual(fist.fingerPose.right);
    expect(highFiveHands(plan, "partner")?.rightSplayDeg.index).toBe(9);
    const missed = solveStudioMannequinDuoPlacement({
      ...input, leadBodyParams: STUDIO_MANNEQUIN_BODY_PRESETS.fantasyGiant.params,
      partnerBodyParams: STUDIO_MANNEQUIN_BODY_PRESETS.chibi3.params,
    });
    expect(missed.warnings[0]).toContain("손바닥");
    expect(highFiveHands(missed, "lead", fist)).toBeUndefined();
    expect(highFiveHands(missed, "partner")).toBeUndefined();
  });
});
