// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { StudioStagePoseLayer } from "./StudioStagePoseLayer";
import { DEFAULT_STUDIO_BG3D_POSE_LAYER as initial, type StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";

afterEach(() => { cleanup(); useI18n.getState().setLang("ko"); });

describe("손에 소품을 든 배역의 포즈 레이어", () => {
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
