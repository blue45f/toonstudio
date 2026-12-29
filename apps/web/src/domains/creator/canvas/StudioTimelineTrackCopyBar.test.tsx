// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createEmptyAnimationTimelineDoc, type AnimationTimelineDoc } from "../timeline/anim-tracks";
import { StudioTimelineTrackCopyBar } from "./StudioTimelineTrackCopyBar";

afterEach(cleanup);

const source = { id: "ink", label: "선화", eligible: true, locked: false, hidden: false };
const coat = { ...source, id: "coat", label: "외투" };
const props = () => {
  const doc = createEmptyAnimationTimelineDoc(12, 12);
  doc.tracks.ink = [{ frameIndex: 2, frame: { id: "key", src: "data:stroke" } }];
  return { doc, focusedTrackId: "ink", onDocChange: vi.fn<(next: AnimationTimelineDoc) => void>() };
};

describe("타임라인에서 트랙 복사", () => {
  it("잠긴 레이어와 트랙을 담을 수 없는 레이어만 있으면 복사 도구를 띄우지 않는다", () => {
    const rows = [source, { ...coat, locked: true }, { ...coat, id: "text", eligible: false }];
    const { container } = render(<StudioTimelineTrackCopyBar {...props()} rows={rows} />);
    expect(container.childElementCount).toBe(0);
  });

  it("펼쳐서 고른 대상만 바꾸고 대상을 잠그면 이전 선택으로 복사할 수 없다", () => {
    const state = props();
    const other = { ...coat, id: "shade", label: "그림자" };
    const { rerender } = render(<StudioTimelineTrackCopyBar {...state} rows={[source, coat, other]} />);
    const summary = screen.getByText("다른 트랙으로 키프레임 복사");
    expect(summary.closest("details")?.open).toBe(false);
    fireEvent.click(summary);
    const copy = screen.getByRole("button", { name: "복사" });
    expect(copy.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "coat" } });
    fireEvent.click(copy);
    const next = state.onDocChange.mock.calls[0]?.[0];
    expect(next?.tracks.coat?.[0]?.frame.src).toBe("data:stroke");
    expect(next?.tracks.ink).toEqual(state.doc.tracks.ink);
    expect(state.doc.tracks.coat).toBeUndefined();
    rerender(<StudioTimelineTrackCopyBar {...state} rows={[source, { ...coat, locked: true }, other]} />);
    expect(copy.hasAttribute("disabled")).toBe(true);
    fireEvent.click(copy);
    expect(state.onDocChange).toHaveBeenCalledTimes(1);
  });
});
