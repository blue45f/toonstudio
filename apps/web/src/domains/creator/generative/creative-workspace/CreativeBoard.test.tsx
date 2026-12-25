// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreativeBoard } from "./CreativeBoard";
import type { CreativeWorkspace } from "./creative-workspace-model";

const language = vi.hoisted(() => ({ english: false }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string, en: string) => language.english ? en : ko,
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
  language.english = false;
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

describe("CreativeBoard의 항목과 댓글 검색", () => {
  it("다른 이미지 위에 올린 항목도 글자 뒤를 채우고 색에 따라 글자 대비를 바꾼다", () => {
    const initial = board();
    const items = initial.items.map((item, index) => ({ ...item, color: index ? "#777777" : "#757575" }));
    const { container } = render(<BoardHarness initial={{ ...initial, items }} onChange={async () => undefined} />);
    const text = container.querySelectorAll<HTMLElement>("[data-board-item] p");
    expect(text[0]?.style.backgroundColor).toBe("rgb(117, 117, 117)");
    expect(text[0]?.style.color).toBe("rgb(255, 255, 255)");
    expect(text[1]?.style.backgroundColor).toBe("rgb(119, 119, 119)");
    expect(text[1]?.style.color).toBe("rgb(0, 0, 0)");
  });

  it("일치하는 항목을 한 번씩 순환하고 모든 댓글 일치 건수를 따로 표시하며 원본과 배치를 유지한다", () => {
    const initial = board();
    initial.items[0].text = "숲 Sunset";
    initial.items[1].x = 820;
    initial.items[1].comments = ["다른 의견", "SUNSET 색감", "sunset 구도"].map((text, index) => ({
      id: String(index), text, createdAt: "2026-01-01T00:00:00.000Z",
    }));
    const snapshot = JSON.stringify(initial);
    const onChange = vi.fn<Change>().mockResolvedValue(undefined);
    render(<BoardHarness initial={initial} onChange={onChange} />);
    const canvas = screen.getByRole("region", { name: "보드 캔버스" });
    const search = screen.getByRole("searchbox", { name: "보드 항목과 댓글 검색" });
    const zoom = screen.getByRole("combobox", { name: "확대" });
    expect(zoom.hasAttribute("data-select-native")).toBe(true);
    expect(zoom.classList.contains("appearance-none")).toBe(true);
    expect(zoom.parentElement?.querySelector('svg[aria-hidden="true"]')?.classList.contains("pointer-events-none")).toBe(true);
    fireEvent.change(screen.getByLabelText("확대"), { target: { value: "2" } });
    fireEvent.change(search, { target: { value: "  suNseT  " } });
    expect(screen.getByRole("status").textContent).toBe("일치하는 항목 2 · 댓글 2");
    expect(screen.queryByLabelText("내용")).toBeNull();
    fireEvent.keyDown(search, { key: "Enter", isComposing: true });
    expect(screen.queryByLabelText("내용")).toBeNull();
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "숲 Sunset");
    fireEvent.click(screen.getByRole("button", { name: "다음 검색 결과" }));
    expect(screen.getByRole("status").textContent).toBe("일치하는 항목 2/2 · 댓글 2");
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "둘째 메모");
    expect(screen.getByText("SUNSET 색감").closest("mark")).toBeTruthy();
    expect(screen.getByText("다른 의견").closest("mark")).toBeNull();
    expect(canvas.scrollLeft).toBeGreaterThan(0);
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "숲 Sunset");
    fireEvent.click(screen.getByRole("button", { name: "이전 검색 결과" }));
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "둘째 메모");
    fireEvent.change(search, { target: { value: "숲".normalize("NFD") } });
    fireEvent.keyDown(search, { key: "Enter", shiftKey: true });
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "숲 Sunset");
    expect(screen.queryByRole("button", { name: /^둘째 메모/u })).toBeNull();
    expect(within(canvas).getByText("둘째 메모")).toBeTruthy();
    expect(canvas.querySelectorAll("[data-board-item]")).toHaveLength(2);
    expect(JSON.stringify(initial)).toBe(snapshot);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("선택한 항목을 숨기지 않고 Shift 다중 선택과 미저장 초안을 지우기 이후에도 보존한다", async () => {
    const onChange = vi.fn<Change>().mockRejectedValue(new Error("본문 저장 실패"));
    render(<BoardHarness initial={board()} onChange={onChange} />);
    select("first");
    writeComment("미제출 댓글");
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "복구할 내용" } });
    await act(async () => { fireEvent.blur(screen.getByLabelText("내용")); });
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "둘째" } });
    expect(screen.getByRole("status").textContent).toBe("일치하는 항목 1 · 댓글 0");
    expect(screen.getByRole("button", { name: /첫 메모.*검색 밖의 선택 항목/u, pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "둘째 메모" }), { shiftKey: true });
    fireEvent.change(search, { target: { value: "미제출 댓글" } });
    expect(screen.getByRole("status").textContent).toBe("일치하는 항목이나 댓글이 없어요.");
    expect(screen.getByRole("button", { name: "다음 검색 결과" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "보드 검색어 지우기" }));
    expect(search).toHaveProperty("value", "");
    expect(document.activeElement).toBe(search);
    expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "왼쪽" })).toHaveProperty("disabled", false);
    fireEvent.change(search, { target: { value: "메모" } });
    fireEvent.keyDown(search, { key: "Enter" });
    writeComment("둘째 초안");
    fireEvent.keyDown(search, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search).toHaveProperty("value", "");
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "복구할 내용");
    expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", "미제출 댓글");
    select("second");
    expect(screen.getByLabelText("메모 작성")).toHaveProperty("value", "둘째 초안");
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("영문 화면에서 검색 결과가 최신 저장본을 따르고 사라진 항목으로 이동하지 않는다", () => {
    language.english = true;
    const initial = board();
    const onChange = vi.fn<Change>().mockResolvedValue(undefined);
    const view = render(<CreativeBoard value={initial} busy={false} onChange={onChange} />);
    const search = screen.getByRole("searchbox", { name: "Search board items and comments" });
    fireEvent.change(search, { target: { value: "memo" } });
    expect(screen.getByRole("status").textContent).toBe("No matching items or comments.");
    const updated = board();
    updated.items[0].text = "Memo";
    view.rerender(<CreativeBoard value={updated} busy onChange={onChange} />);
    expect(screen.getByRole("button", { name: "Next search result" })).toHaveProperty("disabled", true);
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.queryByLabelText("Content")).toBeNull();
    view.rerender(<CreativeBoard value={updated} busy={false} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Previous search result" }));
    expect(screen.getByLabelText("Content")).toHaveProperty("value", "Memo");
    view.rerender(<CreativeBoard value={{ ...initial, items: [] }} busy={false} onChange={onChange} />);
    expect(screen.getByRole("status").textContent).toBe("No matching items or comments.");
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.queryByLabelText("Content")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear board search" }));
    expect(search).toHaveProperty("value", "");
    expect(onChange).not.toHaveBeenCalled();
  });
});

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

describe("CreativeBoard의 본문 초안 보존", () => {
  it("본문을 입력해도 명시적으로 연결한 레이블의 텍스트에는 내용만 남는다", () => {
    const onChange = vi.fn<Change>().mockResolvedValue(undefined);
    render(<BoardHarness initial={board()} onChange={onChange} />); select("first");
    const input = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "내용" });
    const labels = Array.from(input.labels ?? []);
    expect(labels).toHaveLength(1);
    expect(labels[0].htmlFor).toBe(input.id);
    expect(labels[0].control).toBe(input);
    expect(labels[0].contains(input)).toBe(false);
    expect(labels[0].textContent).toBe("내용");
    expect(input.value).toBe("첫 메모");
    fireEvent.change(input, { target: { value: "레이블에 합쳐지지 않을 본문" } });
    expect(screen.getByLabelText("내용", { exact: true })).toBe(input);
    expect(labels[0].textContent).toBe("내용");
    expect(input.value).toBe("레이블에 합쳐지지 않을 본문");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("저장 실패와 항목 선택 전환 뒤에도 내용을 보존하고 같은 초안으로 재시도한다", async () => {
    const onChange = vi.fn<Change>().mockRejectedValueOnce(new Error("내용 저장 실패")).mockResolvedValue(undefined);
    render(<BoardHarness initial={board()} onChange={onChange} />);
    select("first");
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "복구할 본문" } });
    fireEvent.blur(screen.getByLabelText("내용"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveProperty("textContent", "내용 저장 실패"));
    select("second"); fireEvent.change(screen.getByLabelText("내용"), { target: { value: "둘째 본문 초안" } });
    select("first");
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "복구할 본문");
    fireEvent.blur(screen.getByLabelText("내용"));
    await screen.findByRole("button", { name: "복구할 본문" });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1]?.[0].items[0].text).toBe("복구할 본문");
    select("second"); expect(screen.getByLabelText("내용")).toHaveProperty("value", "둘째 본문 초안");
    expect(onChange.mock.calls[1]?.[0].items[1].text).toBe("둘째 메모");
  });

  it("저장 중 새로 작성한 본문은 이전 저장 성공으로 지우지 않는다", async () => {
    const pending = deferred(); const onChange = vi.fn<Change>().mockReturnValue(pending.promise);
    render(<BoardHarness initial={board()} onChange={onChange} />); select("first");
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "제출한 본문" } });
    fireEvent.blur(screen.getByLabelText("내용"));
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "첫 메모" } });
    await act(async () => { pending.resolve(); await pending.promise; });
    expect(screen.getByRole("button", { name: "제출한 본문" })).toBeTruthy();
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "첫 메모");
    select("second"); fireEvent.click(screen.getByRole("button", { name: "제출한 본문" }));
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "첫 메모");
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("성공한 본문 초안을 정리한 뒤 외부 undo·저장본 갱신을 즉시 표시한다", async () => {
    const initial = board(); const onChange = vi.fn<Change>().mockResolvedValue(undefined);
    const view = render(<CreativeBoard value={initial} busy={false} onChange={onChange} />); select("first");
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "저장할 본문" } });
    await act(async () => { fireEvent.blur(screen.getByLabelText("내용")); });
    const changed = onChange.mock.calls[0]?.[0]; if (!changed) throw new Error("본문 저장 호출 누락");
    view.rerender(<CreativeBoard value={changed} busy={false} onChange={onChange} />);
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "저장할 본문");
    view.rerender(<CreativeBoard value={initial} busy={false} onChange={onChange} />);
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "첫 메모");
    const refreshed = board(); refreshed.items[0].text = "다른 탭에서 저장한 본문";
    view.rerender(<CreativeBoard value={refreshed} busy={false} onChange={onChange} />);
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "다른 탭에서 저장한 본문");
  });

  it("저장하지 못한 본문은 외부 저장본 갱신으로 버리지 않고 최신 보드 위에 다시 저장한다", async () => {
    const onChange = vi.fn<Change>().mockRejectedValueOnce(new Error("오프라인")).mockResolvedValue(undefined);
    const view = render(<CreativeBoard value={board()} busy={false} onChange={onChange} />); select("first");
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "내 본문 초안" } });
    await act(async () => { fireEvent.blur(screen.getByLabelText("내용")); });
    const refreshed = board(); refreshed.items[0].text = "갱신된 원문"; refreshed.items[1].x = 555;
    view.rerender(<CreativeBoard value={refreshed} busy={false} onChange={onChange} />);
    expect(screen.getByLabelText("내용")).toHaveProperty("value", "내 본문 초안");
    await act(async () => { fireEvent.blur(screen.getByLabelText("내용")); });
    expect(onChange.mock.calls[1]?.[0].items[0].text).toBe("내 본문 초안");
    expect(onChange.mock.calls[1]?.[0].items[1].x).toBe(555);
  });
});
