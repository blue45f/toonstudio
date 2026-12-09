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
