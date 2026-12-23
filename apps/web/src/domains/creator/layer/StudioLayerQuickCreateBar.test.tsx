// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createLayerGroup, type LayerGroup } from "./layers";
import { setStudioActiveDrawingGroupId } from "./studio-active-layer-target-store";
import { StudioLayerNavigator } from "./StudioLayerNavigator";

import { useI18n } from "@/shared/lib/i18n";

const line = createLayerGroup("line", "선화");

function openPanel(groups: LayerGroup[], readOnly = false) {
  const onAction = vi.fn();
  render(
    <StudioLayerNavigator items={[]} groups={groups} selectedIds={[]} pageKey="page" readOnly={readOnly}
      localHiddenIds={new Set()} onToggleLocalHidden={() => {}} onSelectionChange={() => {}} onAction={onAction} />,
  );
  return onAction;
}

afterEach(() => {
  cleanup();
  setStudioActiveDrawingGroupId(null);
  useI18n.setState({ lang: "ko" });
});

describe("그리기 대상 레이어에서 나가기", () => {
  it.each([["ko", "레이어 밖에 그리기"], ["en", "Draw outside layers"]] as const)("대상이 있을 때만 단추가 보이고, 누르면 대상을 비운다 (%s)", (lang, name) => {
    useI18n.setState({ lang });
    const onAction = openPanel([line]);
    expect(screen.queryByRole("button", { name })).toBeNull();
    act(() => setStudioActiveDrawingGroupId("line"));
    fireEvent.click(screen.getByRole("button", { name }));
    expect(onAction).toHaveBeenCalledWith({ type: "activate-group", groupId: null });
  });

  it("이 페이지에 없거나 잠긴 레이어면 이미 레이어 밖에 그리므로 보이지 않는다", () => {
    setStudioActiveDrawingGroupId("other-page");
    openPanel([line]);
    expect(screen.queryByRole("button", { name: "레이어 밖에 그리기" })).toBeNull();
    cleanup();
    setStudioActiveDrawingGroupId("line");
    openPanel([{ ...line, locked: true }]);
    expect(screen.queryByRole("button", { name: "레이어 밖에 그리기" })).toBeNull();
  });

  it("읽기 전용이면 누를 수 없다", () => {
    setStudioActiveDrawingGroupId("line");
    openPanel([line], true);
    expect((screen.getByRole("button", { name: "레이어 밖에 그리기" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
