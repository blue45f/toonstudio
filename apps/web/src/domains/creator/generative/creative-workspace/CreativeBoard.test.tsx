// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreativeBoard } from "./CreativeBoard";
import type { CreativeWorkspace } from "./creative-workspace-model";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
  translateBilingualPair: (_scope: string, ko: string) => ko,
}));

type Change = (next: CreativeWorkspace) => Promise<void>;
function board(): CreativeWorkspace {
  return {
    schemaVersion: 1, title: "보드 검증", assets: [],
    items: [
      { id: "first", kind: "note", text: "첫 메모", x: 20, y: 30, width: 100, height: 80, color: "#fff2b3", comments: [] },
      { id: "second", kind: "note", text: "둘째 메모", x: 400, y: 200, width: 120, height: 100, color: "#91b6ed", comments: [] },
    ],
  };
}
function BoardHarness({ initial, onChange }: { initial: CreativeWorkspace; onChange: Change }) {
  const [value, setValue] = useState(initial);
  return <CreativeBoard value={value} busy={false} onChange={async (next) => { await onChange(next); setValue(next); }} />;
}
function deferred() {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function select(id: "first" | "second") {
  fireEvent.click(screen.getByRole("button", { name: id === "first" ? /^첫 메모(?: · \d+)?$/u : /^둘째 메모(?: · \d+)?$/u }));
}
function writeComment(value: string) { fireEvent.change(screen.getByLabelText("메모 작성"), { target: { value } }); }
function submitComment() { fireEvent.click(screen.getByRole("button", { name: "메모 추가" })); }

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  });
  vi.stubGlobal("PointerEvent", class extends MouseEvent {
    readonly pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; }
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("CreativeBoard의 댓글 초안 보존", () => {
  it("선택을 바꿔도 각 항목의 작성 중인 댓글을 분리해 보존한다", () => {
    const onChange = vi.fn<Change>().mockResolvedValue(undefined);
    render(<BoardHarness initial={board()} onChange={onChange} />);
    select("first"); writeComment("첫 항목 초안");
    select("second");
    expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", "");
    writeComment("둘째 항목 초안");
    select("first");
    expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", "첫 항목 초안");
    select("second");
    expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", "둘째 항목 초안");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("저장 실패 후 두 항목의 초안을 유지하고 원래 항목에서 다시 저장한다", async () => {
    const pending = deferred();
    const onChange = vi.fn<Change>().mockResolvedValue(undefined).mockReturnValueOnce(pending.promise);
    const initial = board();
    render(<BoardHarness initial={initial} onChange={onChange} />);
    select("first"); writeComment("복구할 초안"); submitComment();
    select("second"); writeComment("다른 항목 초안");
    await act(async () => { pending.reject(new Error("저장 공간 부족")); await pending.promise.catch(() => undefined); });
    expect(screen.getByRole("alert")).toHaveProperty("textContent", "저장 공간 부족");
    expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", "다른 항목 초안");
    select("first");
    expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", "복구할 초안");
    expect(initial.items[0].comments).toEqual([]);
    submitComment();
    await waitFor(() => expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", ""));
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1]?.[0].items[0].comments.map((entry) => entry.text)).toEqual(["복구할 초안"]);
    select("second");
    expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", "다른 항목 초안");
  });

  it("저장 성공은 제출한 항목의 초안만 지우고 같은 내용의 다른 항목 초안은 남긴다", async () => {
    const pending = deferred();
    const onChange = vi.fn<Change>().mockReturnValue(pending.promise);
    render(<BoardHarness initial={board()} onChange={onChange} />);
    select("first"); writeComment("같은 초안"); submitComment();
    select("second"); writeComment("같은 초안");
    await act(async () => { pending.resolve(); await pending.promise; });
    expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", "같은 초안");
    select("first");
    expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", "");
    expect(screen.getByText("같은 초안")).toHaveProperty("isConnected", true);
    select("second");
    expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", "같은 초안");
    expect(onChange.mock.calls[0]?.[0].items[1].comments).toEqual([]);
  });

  it("저장 중 새로 입력한 같은 항목의 댓글은 이전 저장 성공으로 지우지 않는다", async () => {
    const pending = deferred();
    const onChange = vi.fn<Change>().mockReturnValue(pending.promise);
    render(<BoardHarness initial={board()} onChange={onChange} />);
    select("first"); writeComment("처음 작성한 메모"); submitComment();
    writeComment("추가 작성 중인 초안");
    await act(async () => { pending.resolve(); await pending.promise; });
    expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", "추가 작성 중인 초안");
    expect(screen.getByText("처음 작성한 메모")).toHaveProperty("isConnected", true);
    expect(onChange.mock.calls[0]?.[0].items[0].comments.map((entry) => entry.text)).toEqual(["처음 작성한 메모"]);
  });
});

describe("CreativeBoard의 이동 커밋", () => {
  it("한 렌더 사이에 move 후 바로 up해도 마지막 좌표를 화면 배율에 맞춰 한 번 저장한다", async () => {
    const initial = board();
    const onChange = vi.fn<Change>().mockResolvedValue(undefined);
    const view = render(<BoardHarness initial={initial} onChange={onChange} />);
    const item = view.container.querySelector<HTMLElement>('[data-board-item="first"]');
    if (!item) throw new Error("보드 항목 누락");
    const capture = vi.fn();
    Object.defineProperty(item, "setPointerCapture", { configurable: true, value: capture });
    act(() => {
      fireEvent.pointerDown(item, { pointerId: 7, button: 0, clientX: 100, clientY: 80 });
      fireEvent.pointerMove(item, { pointerId: 7, clientX: 140, clientY: 100 });
      fireEvent.pointerMove(item, { pointerId: 7, clientX: 170, clientY: 135 });
      fireEvent.pointerUp(item, { pointerId: 7, clientX: 170, clientY: 135 });
    });
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(capture).toHaveBeenCalledWith(7);
    expect(onChange.mock.calls[0]?.[0].items[0]).toMatchObject({ id: "first", x: 160, y: 140 });
    expect(onChange.mock.calls[0]?.[0].items[1]).toEqual(initial.items[1]);
    expect(initial.items[0]).toMatchObject({ x: 20, y: 30 });
  });

  it("방향키는 1px·Shift는 10px 이동하며 보드 경계와 다른 항목을 보존한다", async () => {
    const initial = board();
    initial.items[0].x = 1099; initial.items[0].y = 710;
    const onChange = vi.fn<Change>().mockResolvedValue(undefined);
    render(<BoardHarness initial={initial} onChange={onChange} />);
    select("first");
    for (const [key, shiftKey] of [["ArrowRight", true], ["ArrowDown", true], ["ArrowLeft", false], ["ArrowUp", false]] as const) {
      await act(async () => { fireEvent.keyDown(screen.getByRole("button", { name: "첫 메모" }), { key, shiftKey }); });
    }
    expect(onChange.mock.calls.map(([value]) => [value.items[0].x, value.items[0].y])).toEqual([
      [1100, 710], [1100, 720], [1099, 720], [1099, 719],
    ]);
    expect(onChange.mock.calls[3]?.[0].items[1]).toEqual(initial.items[1]);
    expect(initial.items[0]).toMatchObject({ x: 1099, y: 710 });
  });
});
