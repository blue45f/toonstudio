// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FanCafeIncomingDraft } from "./FanCafeIncomingDraft";
import { fanCafeDraftStorageKey } from "./fan-cafe-composer-draft";
import { canApplyIncomingFanCafeDraft, isValidIncomingFanCafeDraft, type IncomingFanCafeDraft } from "./fan-cafe-incoming-draft-model";
import { useFanCafeComposerDraft } from "./use-fan-cafe-composer-draft";

const incoming: IncomingFanCafeDraft = { id: "source-draft", title: "새로운 작품", text: "공유할 원문입니다.", images: [], composeKind: "fanart" };
const empty = { storageReady: true, pendingDraft: null, title: "", text: "", tags: "", images: [] };
beforeEach(() => localStorage.clear());
afterEach(cleanup);
describe("기존 보드 원고를 보존하는 가져오기", () => {
  it("작품 소개 양식을 붙였다 빼도 원문이 유지되며 편집한 소개는 자동 삭제하지 않는다", () => {
    const original = "한글 첫 줄\n\n두 번째 줄 🌊";
    render(<FanCafeIncomingDraft incoming={{ ...incoming, text: original }} blocked={false} applied={false} onApply={() => undefined} />);
    const content = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "공유할 본문" });
    fireEvent.click(screen.getByRole("button", { name: "작품 소개 양식 추가" }));
    expect(content.value).toContain("AI 활용 과정:");
    expect(content.value.endsWith(original)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "빈 소개 양식 빼기" }));
    expect(content.value).toBe(original);
    fireEvent.click(screen.getByRole("button", { name: "작품 소개 양식 추가" }));
    fireEvent.change(content, { target: { value: content.value.replace("주제: ", "주제: 바다") } });
    expect(screen.queryByRole("button", { name: "빈 소개 양식 빼기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "작품 소개 양식 추가" })).toBeNull();
    expect(content.value).toContain("주제: 바다");
  });

  it("공유 한도에 도달한 긴 원고는 양식 추가로 잘라내지 않고 TXT 저장만 제공한다", () => {
    const text = "가".repeat(10_000);
    render(<FanCafeIncomingDraft incoming={{ ...incoming, text }} blocked={false} applied={false} onApply={() => undefined} />);
    expect(screen.queryByRole("button", { name: "작품 소개 양식 추가" })).toBeNull();
    expect(screen.getByRole("button", { name: "본문 TXT 저장" })).toBeTruthy();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "공유할 본문" }).value).toBe(text);
  });
  it("복원 대기·공백 입력·첨부·초기 조회 중에는 적용하지 않는다", () => {
    for (const state of [
      { ...empty, storageReady: false }, { ...empty, pendingDraft: incoming },
      { ...empty, title: " " }, { ...empty, text: " " }, { ...empty, tags: " " },
      { ...empty, images: ["data:image/png;base64,aA=="] },
    ]) expect(canApplyIncomingFanCafeDraft(state)).toBe(false);
    expect(canApplyIncomingFanCafeDraft(empty)).toBe(true);
  });
  it("게시 한도와 허용 첨부 형식을 넘은 초안을 거절한다", () => {
    expect(isValidIncomingFanCafeDraft(incoming)).toBe(true);
    expect(isValidIncomingFanCafeDraft({ ...incoming, text: "가".repeat(1201) })).toBe(false);
    expect(isValidIncomingFanCafeDraft({ ...incoming, title: "가".repeat(81) })).toBe(false);
    expect(isValidIncomingFanCafeDraft({ ...incoming, images: ["https://example.com/image.png"] })).toBe(false);
  });
  it("복원할 기기 원고가 있으면 그대로 남겨 둔다", () => {
    const key = fanCafeDraftStorageKey("author", "cafe", "group");
    localStorage.setItem(key, JSON.stringify({ title: "이전 제목", text: "이전 본문", tags: "", composeKind: "talk", savedAt: "" }));
    const view = renderHook(() => useFanCafeComposerDraft("author", "cafe", "group", "talk"));
    act(() => view.result.current.applyIncomingDraft(incoming));
    expect(view.result.current.pendingDraft?.text).toBe("이전 본문");
    expect(view.result.current.text).toBe("");
    expect(localStorage.getItem(key)).toContain("이전 본문");
  });
  it("빈 작성기에 모든 필드를 한 번에 적용하고 이후 사용자 입력을 보존한다", () => {
    const view = renderHook(() => useFanCafeComposerDraft("author", "cafe", "group", "talk"));
    act(() => view.result.current.applyIncomingDraft(incoming));
    expect(view.result.current).toMatchObject({ title: incoming.title, text: incoming.text, composeKind: "fanart", previewing: true, incomingDraftId: incoming.id });
    act(() => {
      view.result.current.setText("이후 입력한 본문");
      view.result.current.applyIncomingDraft({ ...incoming, text: "다른 원본" });
    });
    expect(view.result.current.text).toBe("이후 입력한 본문");
  });
  it("공유 준비 화면이 긴 원문을 자르지 않고 명시적인 편집을 기다린다", () => {
    const long = { ...incoming, text: "가".repeat(1400) };
    let applied: IncomingFanCafeDraft | null = null;
    render(<FanCafeIncomingDraft incoming={long} blocked={false} applied={false} onApply={(value) => { applied = value; }} />);
    const content = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "공유할 본문" });
    expect(content.value).toBe(long.text);
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "작성 화면으로 가져오기" });
    expect(button.disabled).toBe(true);
    fireEvent.change(content, { target: { value: "선택해서 공유할 문장" } });
    fireEvent.click(button);
    expect(applied).toMatchObject({ text: "선택해서 공유할 문장", title: incoming.title });
  });
});
