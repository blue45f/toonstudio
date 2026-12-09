// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import type { StudioComicWorldSelection } from "@toonstudio/contracts/studio-comic-world";
import type { StudioComicWorldLibraryController } from "./useStudioComicWorldLibrary";
import { initialStudioComicWorldState } from "./studio-comic-world-sync";
import { emptyStudioComicWorldSelection } from "./studio-comic-world-selection";
import { StudioComicWorldSelectionPanel } from "./StudioComicWorldSelectionPanel";
import { worldDocument } from "./studio-comic-world-test-support";

beforeEach(() => useApp.setState({ userId: null, sessionToken: null, authGeneration: 1 }));
afterEach(cleanup);
const library: StudioComicWorldLibraryController = { state: { ...initialStudioComicWorldState(null), ready: true, status: "local", document: worldDocument },
  saveDocument: vi.fn(), sync: vi.fn(), retry: vi.fn(), resolveConflict: vi.fn(), resolveDeviceConflict: vi.fn() };

it("작품별 선택만 바꾸고 계정 자료실에는 쓰지 않는다", async () => {
  const save = vi.fn();
  function Harness() {
    const [selection, setSelection] = useState(emptyStudioComicWorldSelection(null));
    return <StudioComicWorldSelectionPanel library={library} selection={selection} onChange={async next => { save(next); setSelection(next); }} />;
  }
  render(<Harness />);
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "별빛 항구" }).checked).toBe(false);
  fireEvent.click(screen.getByRole("checkbox", { name: "별빛 항구" }));
  await screen.findByRole("checkbox", { name: "별빛 항구", checked: true });
  expect(save.mock.calls[0]?.[0].places).toEqual([{ id: "harbor", instanceId: worldDocument.places[0]?.instanceId }]);
  expect(library.saveDocument).not.toHaveBeenCalled();
  expect(worldDocument.places[0]?.active).toBe(true);
});

it("작품 선택 저장 실패 뒤 체크 상태와 오류를 유지한다", async () => {
  function Harness() {
    const [selection, setSelection] = useState(emptyStudioComicWorldSelection(null));
    return <StudioComicWorldSelectionPanel library={library} selection={selection} onChange={async next => { setSelection(next); throw new Error("원고 저장 실패"); }} />;
  }
  render(<Harness />);
  fireEvent.click(screen.getByRole("checkbox", { name: "태양은 둘이다." }));
  await screen.findByText("원고 저장 실패");
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "태양은 둘이다." }).checked).toBe(true);
});

it("없는 규칙을 대체하지 않고 사용자 선택 해제로만 정리한다", async () => {
  const selection: StudioComicWorldSelection = { ...emptyStudioComicWorldSelection(null), ruleIds: ["deleted-rule"] };
  const change = vi.fn(async () => {});
  render(<StudioComicWorldSelectionPanel library={library} selection={selection} onChange={change} />);
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "없는 자료의 선택 해제" }));
  expect(change).toHaveBeenCalledWith(emptyStudioComicWorldSelection(null));
});

it("다른 계정의 선택은 표시하지 않고 명시적으로 현재 계정의 빈 선택을 만든다", () => {
  const change = vi.fn(async () => {});
  render(<StudioComicWorldSelectionPanel library={library} selection={{ ...emptyStudioComicWorldSelection("other"), ruleIds: ["private-rule"] }} onChange={change} />);
  expect(screen.queryByText("private-rule")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "현재 계정에서 다시 선택" }));
  expect(change).toHaveBeenCalledWith(emptyStudioComicWorldSelection(null));
});
