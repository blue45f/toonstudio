// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageHandProp } from "./StudioStageHandProp";
import type { StageHandPropRequest } from "./studio-stage-hand-prop";

afterEach(cleanup);

function fixture() {
  const actor = { id: "person", modelId: "webtoon-hajun" };
  const cup = { id: "item", modelId: "meshy-prop-iced-coffee-cup" };
  const duplicate = { ...cup, id: "other" };
  const selectedIdsRef = { current: new Set([actor.id]) };
  const current = [actor, cup, duplicate];
  const h = {
    customModels: [...current], getCustomModels: () => current, selectedCustomModel: actor, selectedIdsRef,
    genericModelClassifications: new Map([[actor.modelId, "character"]]),
    commitStageHandProp: vi.fn<(request: StageHandPropRequest) => boolean>(() => true),
  };
  const props = { h, actorId: actor.id, propId: duplicate.id, assetId: cup.modelId, label: "아이스 커피 2", busy: false };
  return { h, props, current };
}

describe("장면에서 손에 들 소품을 선택", () => {
  it("같은 소품이 둘이어도 고른 인스턴스와 손만 보낸다", () => {
    const { h, props } = fixture();
    const chosen = vi.fn();
    render(<StudioStageHandProp {...props} onChooseHand={chosen} />);
    const item = within(screen.getByRole("group", { name: props.label }));
    fireEvent.click(item.getByRole("button", { name: "왼손에 들기" }));
    fireEvent.click(item.getByRole("button", { name: "오른손에 들기" }));
    expect(h.commitStageHandProp.mock.calls.map(([request]) => [request.propId, request.hand]))
      .toEqual([["other", "left"], ["other", "right"]]);
    expect(chosen.mock.calls).toEqual([["left"], ["right"]]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("오른손에 소품을 들었어요");
    h.commitStageHandProp.mockReturnValueOnce(false);
    fireEvent.click(item.getByRole("button", { name: "왼손에 들기" }));
    expect(chosen).toHaveBeenCalledTimes(2);
  });

  it("정밀 편집에서도 포즈 적용과 강도를 확인하고 이미 든 소품은 분리할 수 있다", () => {
    const { props, h, current } = fixture();
    const chosen = vi.fn();
    const posed = { ...current[0], pose: { enabled: false, weight: 1, joints: [] } };
    const held = { ...current[2], parentId: props.actorId, handGrip: { side: "left" as const } };
    current[0] = posed;
    current[2] = held;
    const panel = render(<StudioStageHandProp {...props} gripSide="left" onChooseHand={chosen} />);
    const refit = screen.getByRole("button", { name: "왼손 다시 맞추기" });
    const move = screen.getByRole("button", { name: "오른손에 들기" });
    const hint = screen.getByText(/세부.*레이어 적용.*100%/u);
    expect(refit.getAttribute("aria-describedby")).toBe(hint.id);
    expect(move.getAttribute("aria-describedby")).toBe(hint.id);
    expect(refit.hasAttribute("disabled")).toBe(true);
    expect(move.hasAttribute("disabled")).toBe(true);
    posed.pose.enabled = true;
    posed.pose.weight = 0.5;
    panel.rerender(<StudioStageHandProp {...props} gripSide="left" onChooseHand={chosen} />);
    fireEvent.click(refit);
    fireEvent.click(move);
    expect(chosen).not.toHaveBeenCalled();
    expect(h.commitStageHandProp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "손에서 분리" }));
    expect(h.commitStageHandProp).toHaveBeenCalledWith(expect.objectContaining({ hand: "left", propId: props.propId, release: true }));
    posed.pose.weight = 1;
    current[2] = h.customModels[2];
    panel.rerender(<StudioStageHandProp {...props} onChooseHand={chosen} />);
    expect(screen.queryByText(/100%/u)).toBeNull();
    expect(move.hasAttribute("aria-describedby")).toBe(false);
    fireEvent.click(move);
    expect(chosen).toHaveBeenCalledWith("right");
    expect(h.commitStageHandProp).toHaveBeenLastCalledWith(expect.objectContaining({ hand: "right", propId: props.propId }));
  });

  it("선택 모델에만 포즈 정보가 있어도 강도를 반올림하지 않고 포즈가 없으면 빈 손만 허용한다", () => {
    const { props, h, current } = fixture();
    const occupied = { ...current[1], parentId: props.actorId, handGrip: { side: "left" as const } };
    current[1] = occupied;
    const selectedCustomModel = { ...h.selectedCustomModel, pose: { enabled: true, weight: 0.999, joints: [] } };
    const panel = render(<StudioStageHandProp {...props} h={{ ...h, selectedCustomModel }} />);
    const left = screen.getByRole("button", { name: "왼손에 들기" });
    const right = screen.getByRole("button", { name: "오른손에 들기" });
    expect(left.hasAttribute("disabled")).toBe(true);
    expect(right.hasAttribute("disabled")).toBe(true);
    panel.rerender(<StudioStageHandProp {...props} />);
    expect(left.hasAttribute("disabled")).toBe(true);
    expect(right.hasAttribute("disabled")).toBe(false);
    fireEvent.click(right);
    expect(h.commitStageHandProp).toHaveBeenCalledWith(expect.objectContaining({ hand: "right", propId: props.propId }));
  });

  it("편집 중에는 막고 인물이나 소품이 바뀌면 다시 고르도록 안내한다", () => {
    const { h, props, current } = fixture();
    const panel = render(<StudioStageHandProp {...props} busy />);
    const button = screen.getByRole("button", { name: "왼손에 들기" });
    fireEvent.click(button);
    expect(h.commitStageHandProp).not.toHaveBeenCalled();
    panel.rerender(<StudioStageHandProp {...props} />);
    h.selectedIdsRef.current.clear();
    fireEvent.click(button);
    expect(screen.getByRole("alert").textContent).toContain("소품을 들 수 없어요");
    h.selectedIdsRef.current.add(props.actorId);
    current.pop();
    fireEvent.click(button);
    expect(h.commitStageHandProp).not.toHaveBeenCalled();
  });
});
