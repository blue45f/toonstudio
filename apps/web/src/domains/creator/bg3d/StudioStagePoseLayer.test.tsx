// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { StudioStagePoseLayer } from "./StudioStagePoseLayer";
import { planBgCustomModelPoseUpdate, type CustomModelPoseUpdateInput } from "./studio-bg3d-custom-model-updaters";
import { DEFAULT_STUDIO_BG3D_POSE_LAYER as initial, type StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { stageProtectedPoseReset } from "./studio-stage-grip-occupancy";

afterEach(() => { cleanup(); useI18n.getState().setLang("ko"); });

const joints = [
  "Spine", "LeftShoulder", "mixamorig:LeftArm", "LeftHand", "LeftHandThumb3",
  "mixamorigRightArm", "RightForeArm", "RightHand", "RightHandIndex3", "Neck", "mixamorig:Head",
].map((name, index) => ({ name, key: `skin-0:joint-${index}`, canonicalKey: `skin-0:joint-${index}` }));
const pose: StudioBg3dPoseLayer = {
  enabled: true, weight: 1, soleLift: 0.08,
  joints: joints.map(({ key }) => ({ jointKey: key, rotationOffset: [0, 0.6, 0, 0.8] as const })),
};
const actor: BgCustomModelInstance = {
  id: "cast", modelId: "seoyun", pose, position: [1, 0.08, 2], rotation: [0, 1, 0], scale: [1, 1, 1],
};
const cup: BgCustomModelInstance = {
  id: "cup", modelId: "drink", parentId: actor.id, position: [0.3, 1.1, 0.2], rotation: [0, 0.2, 0.3],
  scale: [0.12, 0.12, 0.12], handGrip: { side: "left", before: [pose.joints[3]] },
};

describe("손에 소품을 든 배역의 포즈 레이어", () => {
  it.each(["잠금", "숨김", "태그 숨김"])("%s 중인 왼손은 그대로 두고 고개와 오른팔만 한 번에 초기화한다", mode => {
    const held = { ...cup, locked: mode === "잠금", visible: mode !== "숨김" };
    const models = [actor, held];
    const visible = new Set(mode === "태그 숨김" ? [actor.id] : [actor.id, held.id]);
    const limited = stageProtectedPoseReset({ customModels: models, effectivelyVisibleLayerIds: visible }, actor, joints);
    const update = vi.fn<(next: CustomModelPoseUpdateInput) => boolean>(() => true);
    render(<StudioStagePoseLayer initial={initial} jointCount={joints.length} pose={pose} gripping protectedReset={limited} onChange={update}>
      <span>관절</span>
    </StudioStagePoseLayer>);
    const reset = screen.getByRole("button", { name: "고개와 오른팔 초기화" });
    expect(document.getElementById(reset.getAttribute("aria-describedby") ?? "")?.textContent).toContain("잠그거나 숨긴 소품");
    fireEvent.click(reset);
    expect(update).toHaveBeenCalledOnce();
    const action = update.mock.calls[0][0];
    const plan = planBgCustomModelPoseUpdate(models, actor.id, action);
    expect(plan?.command?.commandId).toBe("studio.bg3d.model.pose");
    expect(plan?.customModels[0]).toEqual({ ...actor, pose: { ...pose, joints: pose.joints.slice(0, 5) } });
    expect(plan?.customModels[1]).toBe(held);
    // 클릭 직전에 손에서 분리했다면 방금 복구한 손목 각도와 다른 자세에 이전 초기화를 적용하지 않는다.
    const detached = { ...pose, joints: pose.joints.slice(3) };
    if (typeof action !== "function") throw new Error("현재 자세를 확인하는 초기화 동작이 필요합니다.");
    expect(action(detached)).toBe(detached);
    expect(stageProtectedPoseReset({ customModels: [actor, cup] }, actor, joints)).toBeUndefined();
  });

  it("양손 중 하나만 잠겨도 두 팔을 지키고 고개를 초기화한 다음에는 이유와 함께 버튼을 비활성화한다", () => {
    const right = { ...cup, id: "phone", locked: true, handGrip: { side: "right" as const, before: [] } };
    const update = vi.fn<(next: CustomModelPoseUpdateInput) => boolean>(() => true);
    const panel = (current: StudioBg3dPoseLayer) => {
      const person = { ...actor, pose: current };
      const limited = stageProtectedPoseReset({ customModels: [person, cup, right] }, person, joints);
      return <StudioStagePoseLayer initial={initial} jointCount={joints.length} pose={current} gripping protectedReset={limited} onChange={update}>
        <span>관절</span>
      </StudioStagePoseLayer>;
    };
    const { rerender } = render(panel(pose));
    const reset = screen.getByRole<HTMLButtonElement>("button", { name: "고개 초기화" });
    fireEvent.click(reset);
    const next = planBgCustomModelPoseUpdate([actor, cup, right], actor.id, update.mock.calls[0][0]);
    const expected = { ...pose, joints: pose.joints.slice(0, -2) };
    expect(next?.customModels).toEqual([{ ...actor, pose: expected }, cup, right]);
    rerender(panel(expected));
    expect(reset.disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("초기화할 관절이 없어요");
    reset.click();
    expect(update).toHaveBeenCalledOnce();
  });

  it("편집기가 초기화를 거절하면 실패를 알리고 같은 화면에서 다시 시도할 수 있다", () => {
    const update = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    render(<StudioStagePoseLayer initial={initial} jointCount={joints.length} pose={pose} gripping onChange={update}>
      <span>관절</span>
    </StudioStagePoseLayer>);
    const reset = screen.getByRole("button", { name: "쥔 손 외 자세 초기화" });
    fireEvent.click(reset);
    expect(screen.getByRole("status").textContent).toContain("초기화하지 못했어요");
    fireEvent.click(reset);
    expect(update).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("레이어 제거·적용·강도만 잠그고 빈손을 조절하다가 마지막 소품을 놓으면 다시 편집한다", () => {
    const update = vi.fn(), finger = vi.fn();
    const panel = (gripping: boolean) => (
      <StudioStagePoseLayer initial={initial} jointCount={65} pose={initial} gripping={gripping} onChange={update}>
        <button type="button" onClick={finger}>약지 굽히기</button>
      </StudioStagePoseLayer>
    );
    const { rerender } = render(panel(true));
    const toggle = screen.getByRole<HTMLInputElement>("checkbox", { name: "비파괴 포즈 레이어" });
    const enabled = screen.getByRole<HTMLInputElement>("checkbox", { name: "레이어 적용" });
    const weight = screen.getByRole<HTMLInputElement>("slider", { name: "포즈 강도" });
    for (const input of [toggle, enabled, weight]) {
      expect(input.disabled).toBe(true);
      expect(document.getElementById(input.getAttribute("aria-describedby") ?? "")?.textContent).toContain("소품을 모두 분리");
      input.click();
    }
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "약지 굽히기" }));
    expect(finger).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "쥔 손 외 자세 초기화" }));
    expect(update).toHaveBeenCalledWith(initial);
    rerender(panel(false));
    for (const input of [toggle, enabled, weight]) {
      expect(input.disabled).toBe(false);
      expect(input.hasAttribute("aria-describedby")).toBe(false);
    }
    fireEvent.change(weight, { target: { value: "0.35" } });
    const change = update.mock.lastCall?.[0] as (pose: StudioBg3dPoseLayer) => StudioBg3dPoseLayer;
    expect(change(initial)).toEqual({ ...initial, weight: 0.35 });
    fireEvent.click(enabled);
    const disable = update.mock.lastCall?.[0] as (pose: StudioBg3dPoseLayer) => StudioBg3dPoseLayer;
    expect(disable(initial)).toEqual({ ...initial, enabled: false });
    fireEvent.click(toggle);
    expect(update).toHaveBeenLastCalledWith(null);
  });

  it("관절이 없는 모델에는 포즈 편집을 열지 않는다", () => {
    useI18n.getState().setLang("en");
    render(<StudioStagePoseLayer initial={initial} jointCount={0} gripping={false} onChange={vi.fn()}>
      <button type="button">Edit</button>
    </StudioStagePoseLayer>);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Non-destructive pose layer" }).disabled).toBe(true);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("This model has no editable joints.")).toBeTruthy();
  });
});
