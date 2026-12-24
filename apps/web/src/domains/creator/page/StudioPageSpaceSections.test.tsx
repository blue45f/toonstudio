// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { studioInspectorActions } from "../inspector/studio-inspector-actions";
import { requestStudioInspectorFocus, resetStudioInspectorFocusForTest, studioInspectorFocusSnapshot } from "../studio-inspector-focus";
import { StudioPageSpaceSections } from "./StudioPageSpaceSections";

beforeEach(() => { resetStudioInspectorFocusForTest(); });
afterEach(cleanup);

const sections = () => <StudioPageSpaceSections elements={[]} canvasWidth={720} canvasHeight={1080} onApplyMove={vi.fn(() => null)} />;
const detailsOf = (title: string) => screen.getByText(title).closest("details")!;

describe("찾기에서 고른 구역", () => {
  it.each([
    { id: "page-crop", target: "canvas.page-crop", title: "페이지 자르기·늘리기" },
    { id: "vertical-space", target: "canvas.vertical-space", title: "세로 스크롤 여백 벌리기·좁히기" },
  ] as const)("«$title»를 고르면 접힌 구역이 열리고 제목에 초점이 간다", async ({ id, target, title }) => {
    const found = studioInspectorActions({ hasSelection: false, selectedType: null, drawing: false }).find((entry) => entry.id === id);
    expect(found?.focusTarget).toBe(target);

    render(sections());
    const details = detailsOf(title);
    expect(details.open).toBe(false);
    const scrolled = vi.fn();
    details.scrollIntoView = scrolled;
    act(() => { requestStudioInspectorFocus(target); });
    expect(details.open).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(details.querySelector("summary")));
    await waitFor(() => expect(scrolled).toHaveBeenCalled());
    expect(studioInspectorFocusSnapshot()).toBeNull();
    // 작가가 접은 뒤에 다시 골라도 열린다.
    details.open = false;
    fireEvent(details, new Event("toggle"));
    act(() => { requestStudioInspectorFocus(target); });
    expect(details.open).toBe(true);
  });

  it("구역이 아직 실리지 않았으면 실린 뒤에 연다", () => {
    act(() => { requestStudioInspectorFocus("canvas.page-crop"); });
    render(sections());
    expect(detailsOf("페이지 자르기·늘리기").open).toBe(true);
    expect(detailsOf("세로 스크롤 여백 벌리기·좁히기").open).toBe(false);
  });
});
