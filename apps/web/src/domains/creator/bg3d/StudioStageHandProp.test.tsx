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
