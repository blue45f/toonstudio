// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { StudioArtworkSelectionContext, type StudioArtworkSelection } from "../cuttoon-editor/studio-artwork-selection";
import { renderStudioArtworkProp } from "../cuttoon-editor/studio-artwork-prop-source";
import { extractStagePictureBodies, type StagePictureBody } from "../reverse-kit/stage-picture-pose";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { motion } from "../vrm/studio-vrm-motion.test-fixture";
import { StudioStageMotionPosePicker } from "./StudioStageMotionPosePicker";
import { stagePictureBodyTurns } from "./studio-stage-picture-pose";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import type { StudioBg3dPoseLayer } from "./studio-bg3d-scene-document-types";
import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";

vi.mock("../reverse-kit/stage-picture-pose", async importOriginal => ({
  ...await importOriginal<typeof import("../reverse-kit/stage-picture-pose")>(),
  extractStagePictureBodies: vi.fn(),
}));
vi.mock("../cuttoon-editor/studio-artwork-prop-source", () => ({ renderStudioArtworkProp: vi.fn() }));

const { userId, authGeneration } = useApp.getState();
afterEach(() => {
  cleanup();
  useApp.setState({ userId, authGeneration });
  vi.mocked(extractStagePictureBodies).mockReset();
  vi.mocked(renderStudioArtworkProp).mockReset();
});

function standing(): StageJointDescriptorLike[] {
  const joint = (key: string, x: number, y: number, parentKey?: string): StageJointDescriptorLike => ({
    key, name: "mixamorig:" + key, restPosition: [x, y, 0], restWorldRotation: [0, 0, 0, 1],
    ...(parentKey && { parentKey }),
  });
  return [joint("Hips", 0, 0), joint("Spine", 0, 1, "Hips"), joint("Head", 0, 2.2, "Spine"),
    joint("LeftArm", 0.35, 1.7, "Spine"), joint("RightArm", -0.35, 1.7, "Spine"),
    joint("LeftForeArm", 0.9, 1.7, "LeftArm"), joint("RightForeArm", -0.9, 1.7, "RightArm"),
    joint("LeftHand", 1.4, 1.7, "LeftForeArm"), joint("RightHand", -1.4, 1.7, "RightForeArm")];
}

function sample() {
  const take = motion(["hips", "leftUpperArm", "rightUpperArm"]);
  const rest = [0, 0, 0, 1];
  const turn = [0, 0, 0.6, 0.8];
  take.track(1, [0, 0.4, 0.8], [rest, turn, rest]);
  take.track(2, [0, 0.4, 0.8], [turn, rest, turn]);
  return take.file();
}

const indexFinger = { jointKey: "LeftHandIndex1", rotationOffset: [0.6, 0, 0, 0.8] } as const;
const leftElbow = { jointKey: "LeftArm", rotationOffset: [0, 0.6, 0, 0.8] } as const;
function setup(hold = false, selection: StudioArtworkSelection | null = null) {
  const pose: StudioBg3dPoseLayer = { enabled: true, weight: 1, joints: [indexFinger, leftElbow], soleLift: 0.04 };
  const actor: BgCustomModelInstance = {
    id: "sol", modelId: "model-sol", name: "한솔", pose,
    position: [3, 0, 2], rotation: [0, 0.7, 0], scale: [0.8, 0.8, 0.8],
  };
  const cup: BgCustomModelInstance = { ...actor, id: "cup", modelId: "pottery", parentId: actor.id, handGrip: { side: "left", before: [] } };
  const ids = new Set([actor.id]);
  type Update = Parameters<NonNullable<StudioUnifiedStageHostLike["updateCustomModelPose"]>>[1];
  const commit = vi.fn<(actorId: string, next: ReturnType<Update>) => void>();
  const host: StudioUnifiedStageHostLike = {
    cutDocumentKey: "page-a", selectedCustomModel: actor, customModels: hold ? [actor, cup] : [actor],
    selectedIds: ids, selectedModelJoints: standing(), genericModelClassifications: new Map([[actor.modelId, "character"]]),
    updateCustomModelPose: (id, update) => { commit(id, update(pose)); return true; },
  };
  const view = (h: StudioUnifiedStageHostLike) => (
    <StudioArtworkSelectionContext.Provider value={selection}>
      <StudioStageMotionPosePicker h={{ ...host, ...h }} busy={false} />
    </StudioArtworkSelectionContext.Provider>
  );
  const { rerender } = render(view(host));
  fireEvent.click(screen.getByText("그림이나 동작 파일에서 자세 가져오기"));
  const choose = (file: File = sample()) => fireEvent.change(screen.getByLabelText("동작 파일"), { target: { files: [file] } });
  return { ids, actor, cup, commit, choose, draw: (h: StudioUnifiedStageHostLike) => rerender(view(h)) };
}

it("VRMA 원본을 돌려 보고 시점을 바꿔도 확인 때만 인물의 관절을 한 번 기록한다", async () => {
  const { choose, commit } = setup();
  choose();
  const sketch = await screen.findByRole("img", { name: /관절 미리보기/ }, { timeout: 8000 });
  const front = sketch.outerHTML;
  fireEvent.click(screen.getByRole("button", { name: "옆에서 보기" }));
  expect(sketch.outerHTML).not.toBe(front);
  fireEvent.click(screen.getByRole("button", { name: "다음 자세" }));
  expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toContain("2번째 자세");
  fireEvent.click(screen.getByRole("button", { name: "몸의 잔떨림 줄이기" }));
  expect(commit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /이 자세 적용/ }));
  expect(commit).toHaveBeenCalledOnce();
  const [id, delta] = commit.mock.calls[0];
  expect(id).toBe("sol");
  expect(Object.keys(delta)).toEqual(["joints"]);
  expect(delta.joints).toContainEqual(indexFinger);
  expect(delta.joints?.map(item => item.jointKey).sort()).toEqual(["LeftArm", "LeftHandIndex1", "RightArm"]);
  expect(delta.joints).not.toContainEqual(leftElbow);
  expect(screen.getByText("이 순간의 자세를 적용했어요.")).toBeTruthy();
});

it("소품을 들고 있는 팔은 원래 값으로 두고 반대쪽만 움직인다", async () => {
  const { choose, commit } = setup(true);
  choose();
  const apply = await screen.findByRole("button", { name: /이 자세 적용/ });
  expect(screen.getByText("소품을 쥔 팔과 손은 유지해요.")).toBeTruthy();
  fireEvent.click(apply);
  expect(commit.mock.calls[0][1].joints).toEqual([indexFinger, leftElbow, expect.objectContaining({ jointKey: "RightArm" })]);
});

it("촬영 중에는 적용을 막고 같은 인물 ID가 있어도 다른 원고로 미리보기를 넘기지 않는다", async () => {
  const { choose, commit, draw } = setup();
  choose();
  await screen.findByRole("slider");
  draw({ isCapturing: true });
  expect(screen.getByRole("button", { name: /이 자세 적용/ }).hasAttribute("disabled")).toBe(true);
  draw({ cutDocumentKey: "page-b" });
  expect(screen.queryByText("pose.vrma")).toBeNull();
  expect(commit).not.toHaveBeenCalled();
});

it("불러온 뒤 선택이 바뀌면 이전 배역에 남은 버튼으로 적용할 수 없다", async () => {
  const { choose, commit, ids } = setup();
  choose();
  const apply = await screen.findByRole("button", { name: /이 자세 적용/ });
  ids.add("other");
  fireEvent.click(apply);
  expect(screen.getByText(/인물 선택과 잠금을 확인/)).toBeTruthy();
  expect(commit).not.toHaveBeenCalled();
});

it("이전 동작을 지우고 잘못된 파일을 안내한 뒤 같은 파일을 다시 열 수 있다", async () => {
  const { choose, commit } = setup();
  const take = sample();
  choose(take);
  await screen.findByRole("slider");
  choose(new File(["x"], "mood.png"));
  expect(screen.getByText(/32MB 이하/)).toBeTruthy();
  expect(screen.queryByRole("slider")).toBeNull();
  choose(take);
  await screen.findByRole("slider");
  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  expect(screen.queryByRole("slider")).toBeNull();
  expect(commit).not.toHaveBeenCalled();
});

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const picturePose: StagePictureBody = {
  x: 0.2, y: 0.45,
  confidence: {
    lowConfidenceGroups: ["leftLeg"],
    groups: { torso: 0.9, leftArm: 0.9, rightArm: 0.9, leftLeg: 0.14, rightLeg: 0.9 },
  },
  bones: {
    leftUpperArm: [0, 0, 0.8], rightUpperArm: [0, 0, -0.36], leftUpperLeg: [0, 0, -0.2], rightUpperLeg: [0, 0, 0.2],
    leftHand: [1, 0, 0], rightHand: [1, 0, 0], leftIndexProximal: [1, 0, 0],
  },
};

it("인물 기준 좌우 회전을 바꾸지 않고 손목·손가락과 가려진 다리는 건너뛴다", () => {
  const turns = stagePictureBodyTurns(picturePose);
  expect([...turns.keys()]).toEqual(["leftUpperArm", "rightUpperArm", "rightUpperLeg"]);
  expect(turns.get("leftUpperArm")?.[2]).toBeCloseTo(Math.sin(0.4));
  expect(turns.get("rightUpperArm")?.[2]).toBeCloseTo(Math.sin(-0.18));
  expect(stagePictureBodyTurns({ ...picturePose, bones: { leftUpperArm: [Number.NaN, 0, 0] } }).size).toBe(0);
});

function selectFile() {
  const bytes = Uint8Array.from(atob(png.split(",")[1]), char => char.charCodeAt(0));
  const file = new File([bytes], "pose.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("포즈 참고 그림"), { target: { files: [file] } });
}

async function analyze() {
  const confirm = await screen.findByRole("checkbox", { name: /직접 권리를/ });
  const scan = screen.getByRole("button", { name: "이 기기에서 자세 분석" });
  expect(scan.hasAttribute("disabled")).toBe(true);
  fireEvent.click(confirm);
  fireEvent.click(scan);
}

it("권리를 확인한 그림의 자세를 현재 배역에 미리 보고 표정과 손, 소품을 든 팔을 유지한다", async () => {
  vi.mocked(extractStagePictureBodies).mockResolvedValue([picturePose]);
  const { commit } = setup(true);
  selectFile();
  await screen.findByRole("img", { name: "자세를 읽을 원본 그림" });
  expect(screen.getByText(/여러 명이면/)).toBeTruthy();
  expect(extractStagePictureBodies).not.toHaveBeenCalled();
  await analyze();
  await screen.findByRole("img", { name: /관절 미리보기/ });
  expect(document.activeElement).toBe(screen.getByText(/적용할 인물 · 한솔/));
  expect(screen.getByText(/표정과 손 모양.*잘 보이지 않는 부위/)).toBeTruthy();
  expect(screen.getByText(/소품을 쥔 팔과 손/)).toBeTruthy();
  expect(screen.queryByRole("slider")).toBeNull();
  expect(commit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /이 자세 적용/ }));
  expect(commit).toHaveBeenCalledOnce();
  const [id, delta] = commit.mock.calls[0];
  expect(id).toBe("sol");
  expect(Object.keys(delta)).toEqual(["joints"]);
  expect(delta.joints).toEqual([indexFinger, leftElbow, expect.objectContaining({
    jointKey: "RightArm", rotationOffset: [expect.closeTo(0), expect.closeTo(0), expect.closeTo(Math.sin(-0.18)), expect.closeTo(Math.cos(-0.18))],
  })]);
  expect(screen.queryByRole("img")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "그림 한 장 열기" }));
});

it("여럿이면 번호로 두 자세를 비교한 뒤 고른 자세만 한 번 적용하고 검출을 반복하지 않는다", async () => {
  vi.mocked(extractStagePictureBodies).mockResolvedValue([
    picturePose, { ...picturePose, x: 0.8, bones: { rightUpperArm: [0, 0, 0.84] } },
  ]);
  const { commit } = setup();
  selectFile();
  await analyze();
  const first = await screen.findByRole("button", { name: "1번 · 왼쪽" });
  const second = screen.getByRole("button", { name: "2번 · 오른쪽" });
  expect(screen.queryByTestId("stage-motion-sketch")).toBeNull();
  expect(screen.queryByRole("button", { name: /이 자세 적용/ })).toBeNull();
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: "ArrowRight" });
  expect(document.activeElement).toBe(second);
  expect(second.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(first);
  expect(first.getAttribute("aria-pressed")).toBe("true");
  const sketch = screen.getByTestId("stage-motion-sketch").innerHTML;
  fireEvent.click(second);
  expect(second.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("그림 속 2번 자세")).toBeTruthy();
  expect(first.getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByTestId("stage-motion-sketch").innerHTML).not.toEqual(sketch);
  expect(commit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /이 자세 적용/ }));
  expect(commit).toHaveBeenCalledOnce();
  expect(commit.mock.calls[0][1].joints).toEqual([indexFinger, leftElbow, expect.objectContaining({
    jointKey: "RightArm", rotationOffset: [expect.closeTo(0), expect.closeTo(0), expect.closeTo(Math.sin(0.42)), expect.closeTo(Math.cos(0.42))],
  })]);
  expect(extractStagePictureBodies).toHaveBeenCalledOnce();
  expect(screen.queryByRole("group", { name: "그림 속 인물" })).toBeNull();
});

it("1 대 4 세로 원고에서는 번호를 넓게 두고 선 끝점만 실제 그림의 좌우 여백 안에 맞춘다", async () => {
  vi.mocked(extractStagePictureBodies).mockResolvedValue([picturePose, { ...picturePose, x: 0.8 }]);
  setup();
  selectFile();
  const image = await screen.findByRole("img", { name: "자세를 읽을 원본 그림" });
  const rail = image.parentElement!;
  vi.spyOn(image, "getBoundingClientRect").mockReturnValue(new DOMRect(28, 28, 56, 224));
  vi.spyOn(rail, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 112, 252));
  await analyze();
  await screen.findByRole("group", { name: "그림 속 인물" });
  const guides = Array.from(rail.querySelectorAll("svg"));
  expect(guides.map(svg => svg.querySelector("line")?.getAttribute("x1"))).toEqual(["25%", "75%"]);
  for (const [index, expected] of [35, 65].entries()) {
    const marker = guides[index].querySelector("circle")!;
    expect(parseFloat(marker.getAttribute("cx")!)).toBeCloseTo(expected);
    expect(marker.getAttribute("cy")).toBe("45%");
    expect(guides[index].querySelector("line")?.getAttribute("x2")).toBe(marker.getAttribute("cx"));
  }
});

it("두 사람 중 한 사람의 자세만 보이더라도 자동으로 고르지 않고 닫을 수 있다", async () => {
  vi.mocked(extractStagePictureBodies).mockResolvedValue([{ ...picturePose, bones: {} }, { ...picturePose, x: 0.8 }]);
  const { commit } = setup();
  selectFile();
  await analyze();
  const unavailable = await screen.findByRole("button", { name: "1번 · 자세 불분명" });
  expect(unavailable.hasAttribute("disabled")).toBe(true);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "2번 · 오른쪽" }));
  expect(screen.queryByRole("button", { name: /이 자세 적용/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "그림 닫기" }));
  expect(screen.queryByRole("group", { name: "그림 속 인물" })).toBeNull();
  expect(commit).not.toHaveBeenCalled();
});

it.each(["취소", "다른 인물", "다른 원고", "세션 변경"] as const)("%s 뒤에 도착한 분석 결과를 폐기한다", async reason => {
  const pending = Promise.withResolvers<StagePictureBody[]>();
  vi.mocked(extractStagePictureBodies).mockReturnValueOnce(pending.promise);
  const { commit, draw, actor } = setup();
  selectFile();
  await analyze();
  await waitFor(() => expect(extractStagePictureBodies).toHaveBeenCalledOnce());
  const signal = vi.mocked(extractStagePictureBodies).mock.calls[0][3];
  if (reason === "취소") fireEvent.click(screen.getByRole("button", { name: "분석 취소" }));
  else if (reason === "세션 변경") act(() => { useApp.setState({ authGeneration: authGeneration + 1 }); });
  else if (reason === "다른 인물") {
    const other = { ...actor, id: "bom", name: "한봄" };
    draw({ selectedCustomModel: other, selectedIds: new Set([other.id]), customModels: [actor, other] });
  } else draw({ cutDocumentKey: "different" });
  expect(signal.aborted).toBe(true);
  await act(async () => { pending.resolve([picturePose]); await pending.promise; });
  expect(screen.queryByTestId("stage-motion-sketch")).toBeNull();
  expect(screen.queryByAltText("자세를 읽을 원본 그림")).toBeNull();
  expect(commit).not.toHaveBeenCalled();
});

it("인식 오류 뒤 재시도하고 적용 직전에 바뀐 소품이나 인물 선택을 재확인한다", async () => {
  vi.mocked(extractStagePictureBodies).mockRejectedValueOnce(new Error("decode")).mockResolvedValue([picturePose]);
  const { commit, draw, actor, cup, ids } = setup();
  const models = [actor];
  draw({ getCustomModels: () => models });
  selectFile();
  await analyze();
  await screen.findByText(/자세를 분석하지 못했어요/);
  expect(screen.queryByRole("button", { name: /이 자세 적용/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "이 기기에서 자세 분석" }));
  const apply = await screen.findByRole("button", { name: /이 자세 적용/ });
  models.push(cup);
  fireEvent.click(apply);
  expect(screen.getByText(/원고나 인물 상태가 달라졌어요/)).toBeTruthy();
  expect(commit).not.toHaveBeenCalled();
  selectFile();
  await analyze();
  const retry = await screen.findByRole("button", { name: /이 자세 적용/ });
  ids.add("other");
  fireEvent.click(retry);
  expect(screen.getByText(/인물 선택과 잠금/)).toBeTruthy();
  expect(commit).not.toHaveBeenCalled();
});

it("선택한 원고를 파일로 다시 열지 않고 미리 보되 영역이 바뀌면 적용하지 않는다", async () => {
  let valid = true;
  const selection: StudioArtworkSelection = {
    ownerId: useApp.getState().userId, documentKey: "work", pageId: "page", locked: false, groups: [],
    elements: [{ type: "draw", id: "sketch", stroke: "#222", strokeWidth: 1, points: [0, 0, 1, 1] }],
    ids: ["sketch"], hidden: new Set(), pixels: null, pixelOwner: () => "sketch", captureValidity: () => () => valid,
    rasterContext: () => { throw new Error("전체 원고 읽기 금지"); },
  };
  vi.mocked(renderStudioArtworkProp).mockResolvedValue({ ok: true, dataUrl: png });
  vi.mocked(extractStagePictureBodies).mockResolvedValue([picturePose]);
  const { commit } = setup(false, selection);
  fireEvent.click(screen.getByRole("button", { name: "원고에서 선택한 그림 사용" }));
  await analyze();
  const apply = await screen.findByRole("button", { name: /이 자세 적용/ });
  expect(renderStudioArtworkProp).toHaveBeenCalledOnce();
  expect(vi.mocked(extractStagePictureBodies).mock.calls[0][0].dataUrl).toBe(png);
  valid = false;
  fireEvent.click(apply);
  expect(screen.getByText(/원고나 인물 상태가 달라졌어요/)).toBeTruthy();
  expect(screen.queryByTestId("stage-motion-sketch")).toBeNull();
  expect(commit).not.toHaveBeenCalled();
});
