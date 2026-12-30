// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { motion } from "../vrm/studio-vrm-motion.test-fixture";
import { StudioStageMotionPosePicker } from "./StudioStageMotionPosePicker";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import type { StudioBg3dPoseLayer } from "./studio-bg3d-scene-document-types";
import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";

afterEach(cleanup);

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
function setup(hold = false) {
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
  const { rerender } = render(<StudioStageMotionPosePicker h={host} busy={false} />);
  fireEvent.click(screen.getByText("동작 파일에서 한 컷 고르기"));
  const choose = (file: File = sample()) => fireEvent.change(screen.getByLabelText("동작 파일"), { target: { files: [file] } });
  return { ids, commit, choose, draw: (h: StudioUnifiedStageHostLike) => rerender(<StudioStageMotionPosePicker h={{ ...host, ...h }} busy={false} />) };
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
