// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioLooksPanel } from "../StudioLooksPanel";

afterEach(() => {
  cleanup();
});

function renderPanel() {
  const onApplyLook = vi.fn();
  const onResetAll = vi.fn();
  const onPaste = vi.fn();
  render(
    <StudioLooksPanel
      onApplyLook={onApplyLook}
      onCopy={vi.fn()}
      onPaste={onPaste}
      onResetAll={onResetAll}
      canPaste
      favoriteState={{ version: 1, favorites: [], recent: [] }}
      onToggleFavorite={vi.fn()}
    />,
  );
  return { onApplyLook, onResetAll, onPaste };
}

describe("원클릭 룩 강도 슬라이더", () => {
  it("룩은 지금 강도로 적용하고, 강도를 바꾸면 마지막 룩을 새 강도로 다시 적용한다", () => {
    const { onApplyLook } = renderPanel();
    const slider = screen.getByRole("slider", { name: /룩 강도/u });
    fireEvent.change(slider, { target: { value: "60" } });
    expect(onApplyLook).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "클래식 만화" }));
    expect(onApplyLook).toHaveBeenLastCalledWith(expect.objectContaining({ id: "classic-manga" }), 0.6);
    expect(screen.getByText("마지막에 적용한 룩(클래식 만화)에 바로 반영돼요.")).toBeTruthy();
    fireEvent.change(slider, { target: { value: "25" } });
    expect(onApplyLook).toHaveBeenLastCalledWith(expect.objectContaining({ id: "classic-manga" }), 0.25);
  });

  it("전체 초기화·붙여넣기 뒤에는 강도를 바꿔도 룩을 다시 적용하지 않는다", () => {
    const { onApplyLook, onResetAll, onPaste } = renderPanel();
    const slider = screen.getByRole("slider", { name: /룩 강도/u });
    fireEvent.click(screen.getByRole("button", { name: "클래식 만화" }));
    fireEvent.click(screen.getByRole("button", { name: /전체 초기화/u }));
    expect(onResetAll).toHaveBeenCalledOnce();
    fireEvent.change(slider, { target: { value: "40" } });
    expect(onApplyLook).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "클래식 만화" }));
    fireEvent.click(screen.getByRole("button", { name: "붙여넣기" }));
    expect(onPaste).toHaveBeenCalledOnce();
    fireEvent.change(slider, { target: { value: "80" } });
    expect(onApplyLook).toHaveBeenCalledTimes(2);
  });
});
