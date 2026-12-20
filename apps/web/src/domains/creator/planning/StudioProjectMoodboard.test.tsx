// @vitest-environment jsdom
import { deviceKey, records, writeDevice } from "./__tests__/planning-device-database";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioProjectMoodboard } from "./StudioProjectMoodboard";
import { STUDIO_MOODBOARD_UPDATED_EVENT, addMoodboardCard, connectMoodboardCards, createDefaultStudioProjectMoodboard, deserializeMoodboard, serializeMoodboard, studioMoodboardStorageKey } from "./studio-moodboard";


beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function addNote(text: string) {
  const form = within(screen.getAllByRole("form", { name: "카드 더하기" })[0]!);
  fireEvent.change(form.getByLabelText("카드 종류"), { target: { value: "note" } });
  fireEvent.change(form.getByLabelText("내용"), { target: { value: text } });
  fireEvent.click(form.getByRole("button", { name: "카드 더하기" }));
}

function current(id: string) {
  const value = deserializeMoodboard(records.get(deviceKey("studio-project-moodboards", studioMoodboardStorageKey(id))) ?? "");
  if (!value?.ok) throw Error("저장한 보드가 없습니다.");
  return value.board;
}

describe("프로젝트 참고자료 보드", () => {
  it("자유 공간 카드와 하위 보드를 실행 취소·다시 실행하고 같은 작품에서 다시 연다", async () => {
    const room = render(<StudioProjectMoodboard projectId="spatial-A" />);
    await screen.findByText("이 기기에 저장됨");
    fireEvent.click(screen.getByRole("button", { name: "자유 공간 보드로 보기" }));
    const title = await screen.findByLabelText("공간 카드 제목", {}, { timeout: 5_000 });
    fireEvent.change(title, { target: { value: "옥상 장면 구도" } });
    fireEvent.click(screen.getByRole("button", { name: "카드 놓기" }));
    await waitFor(() => expect(current("spatial-A").spatialBoard?.nodes[0]?.titleKo).toBe("옥상 장면 구도"));
    fireEvent.click(screen.getByRole("button", { name: "오른쪽 이동" }));
    await waitFor(() => expect(current("spatial-A").spatialBoard?.nodes[0]?.x).toBe(68));
    fireEvent.click(screen.getByRole("button", { name: /^하위 보드$/u }));
    await waitFor(() => expect(Object.keys(current("spatial-A").spatialBoard!.boards)).toHaveLength(2));
    const stored = current("spatial-A").spatialBoard;
    const history = within(screen.getByRole("group", { name: "보드 변경 기록" }));
    fireEvent.click(history.getByRole("button", { name: "실행 취소" }));
    await waitFor(() => expect(Object.keys(current("spatial-A").spatialBoard!.boards)).toHaveLength(1));
    fireEvent.click(history.getByRole("button", { name: "다시 실행" }));
    await waitFor(() => expect(current("spatial-A").spatialBoard).toEqual(stored));
    room.rerender(<StudioProjectMoodboard projectId="spatial-B" />);
    await screen.findByText("이 기기에 저장됨");
    expect(current("spatial-B").spatialBoard).toBeUndefined();
    room.rerender(<StudioProjectMoodboard projectId="spatial-A" />);
    await screen.findByText("이 기기에 저장됨");
    fireEvent.click(screen.getByRole("button", { name: "자유 공간 보드로 보기" }));
    expect(await screen.findByText("옥상 장면 구도")).toBeTruthy();
    expect(current("spatial-A").spatialBoard).toEqual(stored);
    fireEvent.change(screen.getByLabelText("공간 카드 제목"), { target: { value: "두 번째 원고" } });
    fireEvent.click(screen.getByRole("button", { name: "카드 놓기" }));
    await waitFor(() => expect(current("spatial-A").spatialBoard?.nodes[2]?.titleKo).toBe("두 번째 원고"));
    fireEvent.click(screen.getByRole("button", { name: "화살표로 카드 잇기" }));
    fireEvent.click(screen.getByRole("button", { name: /옥상 장면 구도/ }));
    await waitFor(() => expect(current("spatial-A").spatialBoard?.arrows[0]?.toNodeId).toBe(stored?.nodes[0]?.id));
  });

  it("드래그는 마지막 위치를 한 번만 저장하고 도중에 취소하면 저장하지 않는다", async () => {
    render(<StudioProjectMoodboard projectId="drag-proof" />);
    await screen.findByText("이 기기에 저장됨");
    fireEvent.click(screen.getByRole("button", { name: "자유 공간 보드로 보기" }));
    fireEvent.change(await screen.findByLabelText("공간 카드 제목", {}, { timeout: 5_000 }), { target: { value: "길게 끄는 카드" } });
    fireEvent.click(screen.getByRole("button", { name: "카드 놓기" }));
    await waitFor(() => expect(current("drag-proof").spatialBoard?.nodes[0]?.x).toBe(36));
    const heading = screen.getByRole("heading", { name: "길게 끄는 카드" });
    const card = heading.closest("[data-mindmap-interactive]")!;
    const pointer = { pointerId: 1, isPrimary: true, button: 0, clientX: 20, clientY: 40 };
    const writes = writeDevice.mock.calls.length;
    fireEvent.pointerDown(card, pointer);
    fireEvent.pointerMove(card, { ...pointer, clientX: 100 });
    fireEvent.pointerCancel(card, pointer);
    expect(writeDevice.mock.calls).toHaveLength(writes);
    expect(current("drag-proof").spatialBoard?.nodes[0]?.x).toBe(36);
    fireEvent.pointerDown(card, pointer);
    fireEvent.pointerLeave(card, pointer);
    fireEvent.pointerDown(card, pointer);
    fireEvent.pointerMove(card, { ...pointer, clientX: 60 });
    fireEvent.pointerMove(card, { ...pointer, clientX: 80 });
    expect(writeDevice.mock.calls).toHaveLength(writes);
    fireEvent.pointerUp(card, { ...pointer, clientX: 80 });
    await waitFor(() => expect(current("drag-proof").spatialBoard?.nodes[0]?.x).toBe(96));
    expect(writeDevice.mock.calls).toHaveLength(writes + 1);
    fireEvent.click(within(screen.getByRole("group", { name: "보드 변경 기록" })).getByRole("button", { name: "실행 취소" }));
    await waitFor(() => expect(current("drag-proof").spatialBoard?.nodes[0]?.x).toBe(36));
  });

  it("긴 구형 카드의 원본은 유지하면서 공간 사본과 연결을 저장한다", async () => {
    const id = "legacy-spatial";
    const board = createDefaultStudioProjectMoodboard(id);
    const legacyId = "옛".repeat(260);
    const legacyText = "원본".repeat(100_001);
    const col = board.columns[0]!.id;
    const seeded = connectMoodboardCards(
      addMoodboardCard(addMoodboardCard(board, col, { id: legacyId, kind: "note", text: legacyText }),
        col, { id: "short", kind: "note", text: "짧은 카드" }),
      legacyId, "short",
    );
    records.set(deviceKey("studio-project-moodboards", studioMoodboardStorageKey(id)), serializeMoodboard(seeded));
    render(<StudioProjectMoodboard projectId={id} />);
    fireEvent.click(await screen.findByRole("button", { name: "자유 공간 보드로 보기" }));
    fireEvent.change(await screen.findByLabelText("공간 카드 제목", {}, { timeout: 5_000 }), { target: { value: "추가 장면" } });
    fireEvent.click(screen.getByRole("button", { name: "카드 놓기" }));
    await waitFor(() => expect(current(id).spatialBoard?.nodes[2]?.titleKo).toBe("추가 장면"));
    const stored = current(id);
    expect(stored.cards[legacyId]?.text).toBe(legacyText);
    expect(stored.spatialBoard?.nodes[0]?.bodyKo).toHaveLength(200_000);
    expect(stored.spatialBoard?.arrows[0]?.fromNodeId).toBe(stored.spatialBoard?.nodes[0]?.id);
  });

  it("다른 탭에 기록된 열 보드를 오래된 공간 보드가 덮어쓰지 않는다", async () => {
    const key = deviceKey("studio-project-moodboards", studioMoodboardStorageKey("spatial-conflict"));
    render(<StudioProjectMoodboard projectId="spatial-conflict" />);
    await screen.findByText("이 기기에 저장됨");
    fireEvent.click(screen.getByRole("button", { name: "자유 공간 보드로 보기" }));
    const title = await screen.findByLabelText("공간 카드 제목", {}, { timeout: 5_000 });
    const original = current("spatial-conflict");
    const otherTab = addMoodboardCard(original, original.columns[0]!.id, { id: "concurrent", kind: "note", text: "동시 작업" });
    records.set(key, serializeMoodboard(otherTab));
    fireEvent.change(title, { target: { value: "아직 저장하지 않은 공간 카드" } });
    fireEvent.click(screen.getByRole("button", { name: "카드 놓기" }));
    expect((await screen.findByRole("alert")).textContent).toContain("다른 탭에서 보드가 바뀌었어요");
    expect(records.get(key)).toBe(serializeMoodboard(otherTab));
    fireEvent.click(screen.getByRole("button", { name: "내 변경을 버리고 저장본 열기" }));
    expect(await screen.findByRole("heading", { name: "동시 작업" })).toBeTruthy();
    expect(screen.queryByText("아직 저장하지 않은 공간 카드", { exact: true })).toBeNull();
  });

  it("카드를 같은 id로 수정하고 Undo·Redo를 저장한 뒤 작품별로 다시 연다", async () => {
    const { rerender, unmount } = render(<StudioProjectMoodboard projectId="A" />);
    await screen.findByText("이 기기에 저장됨");
    addNote("새벽 복도");
    await screen.findByText("이 기기에 저장됨");
    const id = Object.keys(current("A").cards)[0]!;
    fireEvent.click(screen.getByRole("button", { name: "카드 수정" }));
    fireEvent.change(screen.getByLabelText("카드 내용"), { target: { value: "새벽 복도 · 2판" } });
    fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
    await screen.findByText("이 기기에 저장됨");
    expect(current("A").cards[id]?.text).toBe("새벽 복도 · 2판");
    fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
    await screen.findByText("이 기기에 저장됨");
    expect(current("A").cards[id]?.text).toBe("새벽 복도");
    fireEvent.click(screen.getByRole("button", { name: "다시 실행" }));
    await screen.findByText("이 기기에 저장됨");
    expect(current("A").cards[id]?.text).toBe("새벽 복도 · 2판");
    rerender(<StudioProjectMoodboard projectId="B" />);
    await screen.findByText("이 기기에 저장됨");
    expect(Object.keys(current("B").cards)).toEqual([]);
    expect(screen.getByRole("button", { name: "실행 취소" })).toHaveProperty("disabled", true);
    unmount();
    render(<StudioProjectMoodboard projectId="A" />);
    expect(await screen.findByText("새벽 복도 · 2판")).toBeTruthy();
  });

  it("키보드로 그린 두 획을 따로 수정하고 카드 연결·삭제·복원에 같은 id를 사용한다", async () => {
    const { unmount } = render(<StudioProjectMoodboard projectId="A" />);
    await screen.findByText("이 기기에 저장됨");
    addNote("복도");
    const form = within(screen.getAllByRole("form", { name: "카드 더하기" })[0]!);
    fireEvent.change(form.getByLabelText("카드 종류"), { target: { value: "sketch" } });
    fireEvent.change(form.getByLabelText("내용"), { target: { value: "구도" } });
    const draw = (surface: HTMLElement) => {
      for (const key of [" ", "ArrowRight", "ArrowDown", "Enter"]) fireEvent.keyDown(surface, { key });
    };
    draw(form.getByRole("application", { name: "새 카드 스케치" }));
    fireEvent.click(form.getByRole("button", { name: "카드 더하기" }));
    const sketch = screen.getByRole("img", { name: "구도 · 1획" }).closest("li")!;
    await screen.findByText("이 기기에 저장됨");
    const sketchId = Object.values(current("A").cards).find(card => card.kind === "sketch")!.id;
    fireEvent.click(within(sketch).getByRole("button", { name: "카드 수정" }));
    draw(screen.getByRole("application", { name: "카드 스케치 수정" }));
    fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
    await screen.findByText("이 기기에 저장됨");
    expect(current("A").cards[sketchId]?.strokes).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "카드 연결하기" }));
    await screen.findByText("이 기기에 저장됨");
    expect(current("A").connections?.[0]?.to).toBe(sketchId);
    const undo = within(screen.getByRole("group", { name: "보드 변경 기록" })).getByRole("button", { name: "실행 취소" });
    fireEvent.click(within(sketch).getByText("이동·삭제"));
    fireEvent.click(within(sketch).getByRole("button", { name: "삭제" }));
    await screen.findByText("이 기기에 저장됨");
    expect(current("A").connections).toEqual([]);
    fireEvent.click(undo);
    await screen.findByText("이 기기에 저장됨");
    expect(current("A").connections?.[0]?.to).toBe(sketchId);
    unmount();
    render(<StudioProjectMoodboard projectId="A" />);
    expect(await screen.findByRole("img", { name: "구도 · 2획" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /연결 해제/ }));
    await screen.findByText("이 기기에 저장됨");
    expect(current("A").connections).toEqual([]);
  });

  it("저장 실패 뒤 수정본을 탭에 남기고 같은 내용으로 다시 저장한다", async () => {
    render(<StudioProjectMoodboard projectId="A" />);
    await screen.findByText("이 기기에 저장됨");
    writeDevice.mockRejectedValueOnce(new Error("quota"));
    addNote("이번 주 스케치");
    expect((await screen.findByRole("alert")).textContent).toContain("수정한 카드는 이 탭에 남아");
    expect(screen.getByText("이번 주 스케치")).toBeTruthy();
    expect(Object.keys(current("A").cards)).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "다시 저장" }));
    await waitFor(() => expect(Object.values(current("A").cards)[0]?.text).toBe("이번 주 스케치"));
    expect(screen.getByText("이 기기에 저장됨")).toBeTruthy();
  });

  it("다른 탭이 쓴 보드 위로 저장하지 않고 사용자가 저장본을 선택하도록 한다", async () => {
    render(<StudioProjectMoodboard projectId="A" />);
    await screen.findByText("이 기기에 저장됨");
    const original = current("A");
    const external = addMoodboardCard(original, original.columns[0]!.id, { id: "other", kind: "note", text: "다른 탭의 메모" });
    records.set(deviceKey("studio-project-moodboards", studioMoodboardStorageKey("A")), serializeMoodboard(external));
    await screen.findByText("이 기기에 저장됨");
    addNote("로컬 메모");
    expect((await screen.findByRole("alert")).textContent).toContain("다른 탭");
    expect(Object.keys(current("A").cards)).toEqual(["other"]);
    act(() => window.dispatchEvent(new CustomEvent(STUDIO_MOODBOARD_UPDATED_EVENT, { detail: { projectId: "A" } })));
    expect(screen.getByText("로컬 메모")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "내 변경을 버리고 저장본 열기" }));
    expect(await screen.findByText("다른 탭의 메모")).toBeTruthy();
  });
  it("구 저장본이 깨졌을 때 복구 버튼으로 원본을 보존한 후에만 새 보드를 연다", async () => {
    const oldKey = studioMoodboardStorageKey("복도");
    const key = deviceKey("studio-project-moodboards", oldKey);
    localStorage.setItem(oldKey, "{손상된 원본");
    render(<StudioProjectMoodboard projectId="복도" />);
    const replace = await screen.findByRole("button", { name: "새 무드보드로 시작하기" });
    writeDevice.mockRejectedValueOnce(new Error("quota"));
    fireEvent.click(replace);
    await screen.findByText(/원래 보드를 보존하지 못했어요/);
    expect(records.get(key)).toBe("{손상된 원본");
    fireEvent.click(replace);
    await screen.findByText("이 기기에 저장됨");
    expect(current("복도").projectId).toBe("복도");
    expect([...records].filter(([id]) => id.startsWith(key + ":damaged:")).map(([, value]) => value)).toEqual(["{손상된 원본"]);
    expect(localStorage.getItem(oldKey)).toBe("{손상된 원본");
  });

});
