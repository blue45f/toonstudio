// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import * as clipboard from "@/shared/lib/copy-text";
import { StudioDraftCollection } from "../planning/StudioDraftCollection";
import { createStudioStoryDevelopmentDocument, storyDevelopmentStorageKey, type StudioStoryDevelopmentDocument } from "../planning/story-adaptation";
import { readStudioProjectFeatureSuite, studioProjectFeatureSuiteStorageKey } from "../project/project-feature-suite-store";
import { StudioProjectFeatureSuitePanel } from "./StudioProjectFeatureSuitePanel";
import { StudioStoryDevelopmentPanel } from "./StudioStoryDevelopmentPanel";

const PROJECT = "focused-script-test";
const SOURCE = "비 오는 서점에서 학생이 고양이를 만난다. 학생은 고양이에게 담요를 덮어 준다.";

function seed() {
  const draft = createStudioStoryDevelopmentDocument();
  const chapter = draft.chapters[0];
  if (!chapter) throw new Error("초기 회차가 필요합니다.");
  const value = { ...draft, title: "서점 이야기", chapters: [{ ...chapter, body: SOURCE }] };
  window.localStorage.setItem(storyDevelopmentStorageKey(PROJECT), JSON.stringify(value));
  return value;
}

function openAnalysis() {
  fireEvent.click(screen.getByText("대본을 새 컷 계획으로 나누기 (선택)"));
}

function showSequence() {
  const draft = seed();
  const chapters = [2, 3, 4].map(episodeNumber => ({
    id: `chapter-${episodeNumber}`, episodeNumber, title: "서점", body: SOURCE,
    sequenceId: "bookshop", status: "draft", targetCutCount: 8,
  }));
  window.localStorage.setItem(storyDevelopmentStorageKey(PROJECT), JSON.stringify({
    ...draft, chapters: [...draft.chapters, ...chapters], lastEditedChapterId: "chapter-4",
  }));
  render(<StudioProjectFeatureSuitePanel projectId={PROJECT} section="story" view="script" locale="ko" focusedStory />);
}

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const count = () => screen.getByLabelText<HTMLInputElement>("이 대본으로 만들 컷 수");
const target = (value: string) => fireEvent.change(count(), { target: { value } });
const saved = (): StudioStoryDevelopmentDocument => JSON.parse(localStorage.getItem(storyDevelopmentStorageKey(PROJECT)) ?? "null");

beforeEach(() => { useI18n.getState().setLang("ko"); localStorage.clear(); sessionStorage.clear(); seed(); });
afterEach(() => {
  cleanup();
  window.dispatchEvent(new Event("pagehide"));
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("한 회차만 다른 전개로 비교하기", () => {
  const script = () => screen.getByLabelText<HTMLTextAreaElement>("회차별 대본").value;
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string) => fireEvent.click(button(name));
  const written = "소연이 편지 봉투를 내민다.";
  const twist = "지우: “잠깐, 이거 내 글씨잖아.”";
  const open = async () => {
    const view = render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused onApplyBeats={vi.fn()} />);
    click("여러 화 미리 짜기");
    await screen.findByRole("region", { name: "여러 화 미리 짜기" });
    return view;
  };
  const preview = async () => {
    const view = await open();
    click("5화");
    fill("한 화 기본 컷 수", "10");
    fill("중심인물", "지우");
    fill("회차별 사건", "책이 사라진다.\n\n" + written);
    click("전개와 대본 미리보기");
    click("4화 편집");
    fill("초안 제목", "편지의 주인");
    fill("이 화의 목표 컷 수", "14");
    return view;
  };

  it("선택한 다섯 화의 대본 뒤에 회차별 컷을 붙이고 채택한 대사와 바뀐 목표만 반영한다", async () => {
    const before = saved();
    await preview();
    const copy = vi.spyOn(clipboard, "copyText").mockResolvedValue(true);
    click("초안 5개 모아 보기");
    const all = () => screen.getByLabelText<HTMLTextAreaElement>("모아 둔 초안").value;
    const scripts = all();
    expect(scripts).not.toContain("\n컷 계획\n");
    click("컷 계획 함께 보기");
    const rows = all().split("\n\n────────\n\n");
    expect(rows.map(row => row.split("\n\n컷 계획\n")[0]).join("\n\n────────\n\n")).toBe(scripts);
    expect(rows.map(row => row.match(/^\d+컷 /gmu)?.length)).toEqual([10, 10, 14, 10, 10]);
    expect(rows.every(row => row.includes("\n컷 계획\n1컷 "))).toBe(true);
    expect(rows[2]).toContain("컷 (반응)");
    click("4화 다른 전개 보기");
    click("반전");
    expect(all()).not.toContain(twist);
    click("4화에 적용");
    expect(all().split(twist)).toHaveLength(3);
    click("대본과 컷 계획 복사");
    expect(await screen.findByText("대본 5편과 컷 계획을 복사했어요.")).toBeTruthy();
    expect(copy).toHaveBeenCalledWith(all(), expect.any(AbortSignal));
    fill("회차별 대본", "장면 1 — 역\n지우: “가자.”\n민아: “잠깐.”");
    fill("이 화의 목표 컷 수", "1");
    expect(screen.queryByText("대본 5편과 컷 계획을 복사했어요.")).toBeNull();
    const plan = all().split("\n\n────────\n\n")[2]?.split("\n컷 계획\n")[1];
    expect(plan).toBe("1컷 (1–2컷 합침)  지우: “가자.”\n    민아: “잠깐.”");
    const merged = screen.getByRole("list", { name: "컷 조절 미리보기" });
    expect(merged.textContent?.match(/가자\.|잠깐\./gu)).toEqual(["가자.", "잠깐."]);
    fill("이 화의 목표 컷 수", "");
    expect(screen.queryByRole("button", { name: "대본과 컷 계획 복사" })).toBeNull();
    expect(screen.getByText(/4화.*컷 계획을 만들 수 없어요/u)).toBeTruthy();
    click("대본만 보기");
    expect(all()).toContain("민아: “잠깐.”");
    expect(all()).not.toContain("\n컷 계획\n");
    expect(saved()).toEqual(before);
    expect(readStudioProjectFeatureSuite(localStorage, PROJECT)?.storyBeats ?? []).toEqual([]);
  });

  it("복사 실패 시 대본과 컷 계획을 함께 선택하고 뒤늦은 응답으로 새 편집의 초점을 바꾸지 않는다", async () => {
    await preview();
    const pending = Promise.withResolvers<boolean>();
    const copy = vi.spyOn(clipboard, "copyText").mockReturnValueOnce(pending.promise).mockResolvedValue(false);
    click("초안 5개 모아 보기");
    click("컷 계획 함께 보기");
    click("대본과 컷 계획 복사");
    expect(button("복사 중…").disabled).toBe(true);
    click("대본만 보기");
    expect(button("복사 중…").disabled).toBe(true);
    click("컷 계획 함께 보기");
    const input = screen.getByLabelText("이 화의 목표 컷 수");
    input.focus();
    fill("이 화의 목표 컷 수", "12");
    fill("이 화의 목표 컷 수", "14");
    await act(async () => { pending.resolve(false); await pending.promise; });
    expect(document.activeElement).toBe(input);
    expect(screen.queryByText(/자동 복사가 안 돼서/u)).toBeNull();
    click("대본과 컷 계획 복사");
    expect(await screen.findByText(/자동 복사가 안 돼서/u)).toBeTruthy();
    const area = screen.getByLabelText<HTMLTextAreaElement>("모아 둔 초안");
    expect(document.activeElement).toBe(area);
    expect(area.value.slice(area.selectionStart, area.selectionEnd)).toBe(copy.mock.calls[1]?.[0]);
    const delayed = Promise.withResolvers<boolean>();
    copy.mockReturnValueOnce(delayed.promise);
    click("대본과 컷 계획 복사");
    click("5화 편집");
    const other = screen.getByLabelText("회차별 대본");
    other.focus();
    await act(async () => { delayed.resolve(false); await delayed.promise; });
    expect(document.activeElement).toBe(other);
    expect(screen.getByText(/직접 선택해 복사하세요/u)).toBeTruthy();
  });

  it("이전 초안의 복사 요청이 늦게 거절돼도 새로 복사한 대본을 덮어쓰지 않는다", async () => {
    const first = Promise.withResolvers<void>();
    const changed = Promise.withResolvers<void>();
    const writeText = vi.fn<(value: string) => Promise<void>>()
      .mockReturnValueOnce(first.promise).mockResolvedValueOnce(undefined)
      .mockReturnValueOnce(changed.promise).mockRejectedValue(new Error("denied"));
    const retry = vi.fn(() => true);
    const previous = Object.getOwnPropertyDescriptor(document, "execCommand");
    const collection = (body: string) => <StudioDraftCollection drafts={[{
      label: "4화", draft: { title: "편지", body }, panelPlan: () => "컷 계획\n1컷 " + body,
    }]} />;
    const start = () => {
      click("초안 복사 준비");
      click("컷 계획 함께 보기");
      click("대본과 컷 계획 복사");
    };
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    Object.defineProperty(document, "execCommand", { configurable: true, value: retry });
    try {
      const original = render(collection("옛 대본"));
      start();
      original.unmount();
      const next = render(collection("새 대본"));
      start();
      expect(await screen.findByText("대본 1편과 컷 계획을 복사했어요.")).toBeTruthy();
      expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("1컷 새 대본"));
      await act(async () => { first.reject(new Error("denied")); });
      expect(retry).not.toHaveBeenCalled();

      click("대본과 컷 계획 복사");
      next.rerender(collection("고친 대본"));
      next.rerender(collection("새 대본"));
      await act(async () => { changed.reject(new Error("denied")); });
      expect(retry).not.toHaveBeenCalled();
      click("대본과 컷 계획 복사");
      expect(await screen.findByText("대본 1편과 컷 계획을 복사했어요.")).toBeTruthy();
      expect(retry).toHaveBeenCalledExactlyOnceWith("copy");
    } finally {
      vi.unstubAllGlobals();
      if (previous) Object.defineProperty(document, "execCommand", previous);
      else Reflect.deleteProperty(document, "execCommand");
    }
  });

  it("일반 초안은 컷 표시를 추가하지 않고 긴 원문은 줄바꿈만 화면에 맞춰 복사한다", async () => {
    const body = "첫 줄\r\n" + "봄".repeat(119_970) + "\r마지막 🚆";
    const draft = { title: "새벽", body };
    const copy = vi.spyOn(clipboard, "copyText").mockResolvedValue(true);
    render(<StudioDraftCollection drafts={[{ label: "반전", draft }]} />);
    click("초안 복사 준비");
    expect(screen.queryByText("컷 계획 함께 보기")).toBeNull();
    click("초안 복사");
    expect(await screen.findByText("초안 1개를 복사했어요.")).toBeTruthy();
    expect(copy).toHaveBeenCalledWith("[반전] 새벽\n\n" + body.replace(/\r\n?/gu, "\n"), expect.any(AbortSignal));
    expect(draft.body).toBe(body);
  });

  it("후보를 고르는 중에는 기존 대본만 복사하고 거절하거나 적용을 취소하면 원문이 남는다", async () => {
    const before = saved();
    await preview();
    const body = script();
    click("초안 5개 모아 보기");
    const all = () => screen.getByLabelText<HTMLTextAreaElement>("모아 둔 초안").value;
    const original = all();
    const copy = vi.spyOn(clipboard, "copyText").mockResolvedValue(true);
    click("4화 다른 전개 보기");
    click("반전");
    expect(screen.getByText(/내 글씨잖아/u)).toBeTruthy();
    expect(button("대본 5편 추가").disabled).toBe(true);
    click("초안 모두 복사");
    expect(await screen.findByText("초안 5개를 복사했어요.")).toBeTruthy();
    expect(copy).toHaveBeenCalledWith(original, expect.any(AbortSignal));
    expect(script()).toBe(body);
    click("기존 대본 유지");
    expect(document.activeElement).toBe(button("4화 다른 전개 보기"));
    expect(button("대본 5편 추가").disabled).toBe(false);
    expect(all()).toBe(original);
    click("4화 다른 전개 보기");
    click("반전");
    click("4화에 적용");
    expect(script()).toContain(written);
    expect(script()).toContain(twist);
    expect(all()).toBe(original.replace(body, script()));
    expect(screen.getByText("5편 · 총 54컷")).toBeTruthy();
    expect(saved()).toEqual(before);
    click("전개 변경 취소");
    expect(script()).toBe(body);
    expect(all()).toBe(original);
    expect(saved()).toEqual(before);
  });

  it("4화에서 원래 대사를 한 번 더 쓴 뒤 전개만 취소하면 두 대사와 목표 컷 수가 함께 저장된다", async () => {
    const before = saved();
    await preview();
    const body = script();
    const lines = body.split("\n");
    const original = lines[lines.indexOf(written) + 1];
    if (!original?.startsWith("지우:")) throw new Error("핵심 사건 다음에 지우의 대사가 필요해요.");
    const repeat = (text: string) => text.replace(/[^\n]+$/u, last => original + "\n" + last);
    click("4화 다른 전개 보기");
    click("반전");
    click("4화에 적용");
    expect(script()).toContain(twist);
    fill("회차별 대본", repeat(script()));
    click("전개 변경 취소");
    expect(script()).toBe(repeat(body));
    expect(screen.getByText("5편 · 총 54컷")).toBeTruthy();
    expect(saved()).toEqual(before);
    click("대본 5편 추가");
    const result = saved();
    expect(result.chapters[0]).toEqual(before.chapters[0]);
    expect(result.chapters[3]).toMatchObject({ title: "편지의 주인", body: repeat(body), targetCutCount: 14 });
  });

  it("편수를 다시 늘리고 탭에서 복구한 뒤 저장을 재시도해도 선택한 화에만 새 대사가 남는다", async () => {
    const before = saved();
    const view = await preview();
    const body = script();
    click("4화 다른 전개 보기");
    click("반전");
    click("4화에 적용");
    const accepted = script();
    fireEvent.click(screen.getByText("편수 조절"));
    fill("전체 편수", "2");
    click("편수 적용");
    click("5편으로 복원");
    click("4화 편집");
    view.unmount();
    await open();
    expect(script()).toBe(accepted);
    click("전개 변경 취소");
    expect(script()).toBe(body);
    click("4화 다른 전개 보기");
    click("반전");
    click("4화에 적용");
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    click("대본 5편 추가");
    expect(screen.getByText(/이 초안은 남아 있어요/u)).toBeTruthy();
    expect(saved()).toEqual(before);
    expect(script()).toBe(accepted);
    write.mockRestore();
    click("대본 5편 추가");
    const result = saved();
    expect(result.chapters).toHaveLength(6);
    expect(result.chapters[0]).toEqual(before.chapters[0]);
    expect(result.chapters[3]).toMatchObject({ title: "편지의 주인", body: accepted, targetCutCount: 14 });
    expect(result.chapters.filter(chapter => chapter.body.includes(twist))).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain('"reply":');
  });

  it("전체 편수와 같은 번호의 화를 열어도 편수 입력과 전개 비교는 따로 유지한다", async () => {
    const errors = vi.spyOn(console, "error");
    await preview();
    const original = script();
    fireEvent.click(screen.getByText("편수 조절"));
    fill("전체 편수", "3");
    click("5화 편집");
    click("5화 다른 전개 보기");
    click("반전");
    click("4화 편집");
    expect(screen.getByLabelText<HTMLInputElement>("전체 편수").value).toBe("3");
    expect(screen.queryByText("5화에 적용")).toBeNull();
    click("편수 적용");
    click("3화 편집");
    click("3화 다른 전개 보기");
    expect(button("단서 추적").getAttribute("aria-pressed")).toBe("true");
    click("기존 대본 유지");
    click("5편으로 복원");
    click("4화 편집");
    expect(script()).toBe(original);
    expect(screen.getByText("5편 · 총 54컷")).toBeTruthy();
    expect(errors).not.toHaveBeenCalled();
  });

  it("제안 뒤 회차·목표·본문을 바꾸거나 기준 언어가 달라지면 이전 확인을 이어 쓰지 않는다", async () => {
    await preview();
    const original = script();
    click("4화 다른 전개 보기");
    click("3화 편집");
    expect(screen.queryByText("4화에 적용")).toBeNull();
    click("4화 편집");
    expect(screen.queryByText("4화에 적용")).toBeNull();
    click("4화 다른 전개 보기");
    fill("이 화의 목표 컷 수", "9");
    expect(screen.queryByText("4화에 적용")).toBeNull();
    click("4화 다른 전개 보기");
    fill("회차별 대본", original + "\n직접 쓴 마지막 문장.");
    expect(screen.queryByText("4화에 적용")).toBeNull();
    click("4화 다른 전개 보기");
    act(() => useI18n.getState().setLang("en"));
    act(() => useI18n.getState().setLang("ko"));
    expect(screen.queryByText("4화에 적용")).toBeNull();
    expect(script()).toBe(original + "\n직접 쓴 마지막 문장.");
  });

  it("영문 화면에서 제목과 대사를 번역하고 선택한 화만 바꾼다", async () => {
    useI18n.getState().setLang("en");
    render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused onApplyBeats={vi.fn()} />);
    click("Plan several episodes");
    await screen.findByRole("region", { name: "Plan several episodes" });
    fill("Lead character", "Mina");
    fill("Events by episode", "A letter arrives.");
    click("Preview outline and scripts");
    click("Explore alternatives for episode 2");
    click("Twist");
    click("Apply to episode 2");
    const script = screen.getByLabelText<HTMLTextAreaElement>("Episode script");
    expect(script.value).toContain("Mina: “Wait. That’s my handwriting.”");
    click("Undo story change");
    expect(script.value).not.toContain("my handwriting");
  });
});

describe("집중 대본 화면", () => {
  it("교체 확인 중 다른 탭에서 같은 수의 컷에 대사를 고치면 다시 확인받는다", async () => {
    showSequence();
    await screen.findByText("이 회차 컷 나누기");
    openAnalysis();
    fireEvent.click(button("새 컷 계획으로 교체"));
    expect(button("확인하고 교체")).toBeTruthy();
    const key = studioProjectFeatureSuiteStorageKey(PROJECT);
    const state = readStudioProjectFeatureSuite(localStorage, PROJECT);
    if (!state?.storyBeats.length) throw new Error("기존 컷이 필요해요.");
    const oldValue = localStorage.getItem(key);
    const storyBeats = state.storyBeats.map((beat, i) => i ? beat : { ...beat, dialogue: "다른 탭에서 쓴 대사" });
    const newValue = JSON.stringify({ ...state, storyBeats });
    localStorage.setItem(key, newValue);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage, oldValue, newValue })); });
    expect(screen.queryByRole("button", { name: "확인하고 교체" })).toBeNull();
    expect(screen.getByText(/확인하는 동안 컷 계획이 바뀌었어요/u)).toBeTruthy();
    expect(localStorage.getItem(key)).toBe(newValue);
    fireEvent.click(button("새 컷 계획으로 교체"));
    fireEvent.click(button("취소"));
    expect(localStorage.getItem(key)).toBe(newValue);
  });

  it("대본을 교정해도 입력한 목표가 남고 저장 전에는 이전 목표로 여러 화를 추가할 수 없다", async () => {
    showSequence();
    await screen.findByText("3편 · 24컷을 계획에 추가");
    target("14");
    const revised = SOURCE.replace("학생", "은서");
    fireEvent.change(screen.getByLabelText("대본"), { target: { value: revised } });
    expect(count().value).toBe("14");
    expect(button("3편 · 24컷을 계획에 추가").disabled).toBe(true);
    fireEvent.click(button("목표 컷 수 저장"));
    expect(button("3편 · 30컷을 계획에 추가").disabled).toBe(false);
    expect(saved().chapters.slice(1))
      .toMatchObject([{ targetCutCount: 8 }, { targetCutCount: 8 }, { body: revised, targetCutCount: 14 }]);
  });

  it.each(["다음 화 초안 만들기", "여러 화 미리 짜기"])("%s 중에는 회차 이동과 추가·삭제로 작성 중인 초안을 닫지 않는다", async action => {
    showSequence();
    const before = saved();
    fireEvent.click(await screen.findByRole("button", { name: "회차 삭제" }));
    expect(button("대본만 삭제")).toBeTruthy();
    fireEvent.click(button(action));
    const cancel = await screen.findByRole("button", { name: "취소" });
    expect(screen.queryByRole("button", { name: "대본만 삭제" })).toBeNull();
    const controls = [button(/^2화 · 서점 /u), button("회차 추가"), button("회차 삭제")];
    for (const control of controls) {
      expect(control.disabled).toBe(true);
      fireEvent.click(control);
    }
    expect(saved()).toEqual(before);
    fireEvent.click(cancel);
    for (const control of controls) expect(control.disabled).toBe(false);
    expect(saved()).toEqual(before);
  });

  it("묶음에 속하지 않은 확정 대본의 미저장 목표도 다른 회차에서 찾아서 복원한다", () => {
    const doc = saved();
    const fixed = { id: "fixed", episodeNumber: 2, title: "우산", body: SOURCE, targetCutCount: 8, status: "locked" };
    localStorage.setItem(storyDevelopmentStorageKey(PROJECT), JSON.stringify({
      ...doc, chapters: [...doc.chapters, fixed], lastEditedChapterId: fixed.id,
    }));
    render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused onApplyBeats={vi.fn()} fromSeason={{ editingPanel: false }} />);
    const before = saved();
    target("");
    fireEvent.click(button(/^1화 /u));
    fireEvent.click(button("목표 확인 · 2화 · 우산"));
    expect(count().value).toBe("");
    expect(screen.queryByText("목표 컷 수 저장")).toBeNull();
    fireEvent.click(button("저장한 8컷으로 되돌리기"));
    expect(count().value).toBe("8");
    expect(saved()).toEqual(before);
  });

  it("같은 묶음의 회차를 오가며 저장하지 않은 목표를 각각 확인하고 복원한다", async () => {
    showSequence();
    const add = await screen.findByRole<HTMLButtonElement>("button", { name: "3편 · 24컷을 계획에 추가" });
    target("14");
    fireEvent.click(button(/^2화 · 서점 /u));
    expect(count().value).toBe("8");
    expect(add.disabled).toBe(true);
    target("6");
    expect(screen.getByText("목표 컷 수를 저장하지 않은 회차가 2편 있어요.")).toBeTruthy();
    fireEvent.click(button("목표 확인 · 4화 · 서점"));
    expect(count().value).toBe("14");
    fireEvent.click(button("저장한 8컷으로 되돌리기"));
    expect(add.disabled).toBe(true);
    fireEvent.click(button(/^2화 · 서점 /u));
    expect(count().value).toBe("6");
    fireEvent.click(button("목표 컷 수 저장"));
    expect(button("3편 · 22컷을 계획에 추가").disabled).toBe(false);
  });

  it("빈 목표가 남은 회차를 찾아 복원하고 일괄 추가 취소 뒤에도 새 입력을 보존한다", async () => {
    showSequence();
    const add = await screen.findByRole<HTMLButtonElement>("button", { name: "3편 · 24컷을 계획에 추가" });
    target("");
    fireEvent.click(button(/^3화 · 서점 /u));
    expect(add.disabled).toBe(true);
    fireEvent.click(button("목표 확인 · 4화 · 서점"));
    expect(count().value).toBe("");
    fireEvent.click(button("저장한 8컷으로 되돌리기"));
    fireEvent.click(add);
    target("11");
    fireEvent.click(button(/^3화 · 서점 /u));
    fireEvent.click(button("여러 화 컷 추가 취소"));
    expect(button("3편 · 24컷을 계획에 추가").disabled).toBe(true);
    fireEvent.click(button("목표 확인 · 4화 · 서점"));
    expect(count().value).toBe("11");
  });

  it("저장된 목표가 없는 대본은 직접 입력과 자동 계산을 오갈 수 있다", () => {
    render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused onApplyBeats={vi.fn()} />);
    openAnalysis();
    const initial = count().value;
    target("12");
    fireEvent.change(screen.getByLabelText("대본"), { target: { value: SOURCE + " 서점 문이 열린다." } });
    expect(count().value).toBe("12");
    fireEvent.click(button("대본에서 계산한 컷 수로 되돌리기"));
    expect(Number(count().value)).toBeGreaterThan(Number(initial));
  });

  it("기존 한 화에 처음 정한 목표를 다시 열고 자동 계산으로 바꿔도 다른 원고와 컷은 그대로다", () => {
    const doc = saved();
    const original = doc.chapters[0];
    if (!original) throw new Error("첫 대본이 필요해요.");
    const metadata = { notes: ["편집자 메모"], version: 1 };
    const first = { ...original, metadata };
    const last = { ...original, id: "last", title: "2화", targetCutCount: 9 };
    localStorage.setItem(storyDevelopmentStorageKey(PROJECT), JSON.stringify({
      ...doc, metadata, chapters: [first, last], lastEditedChapterId: first.id,
    }));
    const apply = vi.fn();
    const show = () => render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused onApplyBeats={apply} />);
    const view = show();
    openAnalysis();
    const automatic = count().value;
    target("11");
    expect(saved().chapters).toEqual([first, last]);
    fireEvent.click(button("목표 컷 수 저장"));
    expect(saved()).toMatchObject({ metadata, chapters: [{ ...first, targetCutCount: 11 }, last] });
    view.unmount();
    show();
    openAnalysis();
    expect(count().value).toBe("11");
    target("181");
    expect(button("목표 컷 수 저장").disabled).toBe(true);
    expect(screen.queryByText("자동 계산으로 저장")).toBeNull();
    fireEvent.click(button("저장한 11컷으로 되돌리기"));
    fireEvent.click(button("자동 계산으로 저장"));
    expect(count().value).toBe(automatic);
    expect(saved().chapters).toEqual([first, last]);
    expect(saved()).toMatchObject({ metadata });
    expect(apply).not.toHaveBeenCalled();
  });

  it("처음 정한 목표를 저장하지 못하면 입력을 남기고 같은 숫자로 재시도한다", () => {
    render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused onApplyBeats={vi.fn()} />);
    openAnalysis();
    const before = saved();
    target("13");
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new DOMException("공간 부족", "QuotaExceededError"); });
    fireEvent.click(button("목표 컷 수 저장"));
    expect(saved()).toEqual(before);
    expect(screen.getByRole("alert").textContent).toContain("목표 컷 수를 저장하지 못했어요");
    expect(count().value).toBe("13");
    fireEvent.click(button("목표 컷 수 저장"));
    expect(saved().chapters[0]?.targetCutCount).toBe(13);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("다른 탭에서 대본을 고치면 첫 목표도 저장하지 않고 새 원고와 입력한 숫자를 남긴다", () => {
    render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused onApplyBeats={vi.fn()} />);
    openAnalysis();
    target("17");
    const other = JSON.stringify({ ...saved(), title: "다른 탭에서 붙인 제목" });
    localStorage.setItem(storyDevelopmentStorageKey(PROJECT), other);
    fireEvent.click(button("목표 컷 수 저장"));
    expect(screen.getByText("이 기기 저장 실패")).toBeTruthy();
    expect(count().value).toBe("17");
    expect(localStorage.getItem(storyDevelopmentStorageKey(PROJECT))).toBe(other);
  });

  it("대본과 현재 컷 수를 먼저 보여 주고 재분석·작품 설정을 접어 둔다", () => {
    render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused currentPanelCount={8} onApplyBeats={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "내 대본" })).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "대본" }) as HTMLTextAreaElement).value).toBe(SOURCE);
    expect(screen.getByText("컷 계획 8컷 준비됨")).toBeTruthy();
    expect(screen.getByText("이 기기에 대본 저장됨")).toBeTruthy();
    expect(screen.getByRole("button", { name: "새 컷 계획으로 교체" }).closest("details")?.open).toBe(false);
    expect(screen.getByRole("textbox", { name: "작품명" }).closest("details")?.open).toBe(false);
    expect(screen.getByText("작품 정보·줄거리 수정").closest("details")?.open).toBe(false);
    expect(screen.getByText("대본을 새 컷 계획으로 나누기 (선택)").closest("details")?.open).toBe(false);
  });

  it("기존 컷 계획 교체는 확인 후 실행하고 취소·본문 편집 시 확인을 초기화한다", () => {
    const apply = vi.fn();
    render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused currentPanelCount={4} onApplyBeats={apply} />);
    openAnalysis();
    fireEvent.click(screen.getByRole("button", { name: "새 컷 계획으로 교체" }));
    expect(apply).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "컷 계획 교체 확인" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "새 컷 계획으로 교체" }));
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("group", { name: "컷 계획 교체 확인" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "새 컷 계획으로 교체" }));
    fireEvent.change(screen.getByRole("textbox", { name: "대본" }), { target: { value: SOURCE + " 서점 주인이 문을 연다." } });
    expect(screen.queryByRole("group", { name: "컷 계획 교체 확인" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "새 컷 계획으로 교체" }));
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "확인하고 교체" }));
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0]?.[0].length).toBeGreaterThan(0);
    expect(apply.mock.calls[0]?.[1]).toBe("replace");
    expect((screen.getByRole("textbox", { name: "대본" }) as HTMLTextAreaElement).value).toContain(SOURCE);
  });

  it("저장 실패를 알리고 본문을 유지하며 재시도로 실제 기기 저장을 복구한다", () => {
    const writes = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    const view = render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused currentPanelCount={4} onApplyBeats={vi.fn()} />);
    expect(screen.getByRole("alert").textContent).toContain("대본을 저장하지 못했어요");
    expect(screen.queryByText("이 기기에 대본 저장됨")).toBeNull();
    const revised = SOURCE + " 고양이가 안심하고 눈을 감는다.";
    fireEvent.change(screen.getByRole("textbox", { name: "대본" }), { target: { value: revised } });
    expect((screen.getByRole("textbox", { name: "대본" }) as HTMLTextAreaElement).value).toBe(revised);
    writes.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "저장 다시 시도" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("이 기기에 대본 저장됨")).toBeTruthy();
    view.unmount();
    render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused onApplyBeats={vi.fn()} />);
    expect((screen.getByRole("textbox", { name: "대본" }) as HTMLTextAreaElement).value).toBe(revised);
  });

  it("프로젝트를 바꾸면 이전 프로젝트의 교체 확인과 내용을 전달하지 않는다", () => {
    const other = { ...seed(), title: "다른 이야기" };
    const chapter = other.chapters[0];
    if (!chapter) throw new Error("초기 회차가 필요합니다.");
    other.chapters = [{ ...chapter, body: "다른 프로젝트의 대본." }];
    window.localStorage.setItem(storyDevelopmentStorageKey("other"), JSON.stringify(other));
    const apply = vi.fn();
    const view = render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused currentPanelCount={4} onApplyBeats={apply} />);
    openAnalysis();
    fireEvent.click(screen.getByRole("button", { name: "새 컷 계획으로 교체" }));
    view.rerender(<StudioStoryDevelopmentPanel projectId="other" focused currentPanelCount={8} onApplyBeats={apply} />);
    expect(screen.queryByRole("group", { name: "컷 계획 교체 확인" })).toBeNull();
    expect((screen.getByRole("textbox", { name: "대본" }) as HTMLTextAreaElement).value).toBe("다른 프로젝트의 대본.");
    expect(apply).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(storyDevelopmentStorageKey(PROJECT))).toContain(SOURCE);
  });

  it("다른 탭에서 대본을 고쳤다면 작성 중인 장면과 외부 저장본을 모두 남긴다", async () => {
    const stored = seed();
    render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused onApplyBeats={vi.fn()} />);
    fireEvent.click(await screen.findByText("장면 구성"));
    const title = screen.getByRole("textbox", { name: "장면 제목 또는 장소·시간" }) as HTMLInputElement;
    const action = screen.getByRole("textbox", { name: "행동, 대사, 연출 메모" }) as HTMLTextAreaElement;
    fireEvent.change(title, { target: { value: "옥상 · 저녁" } });
    fireEvent.change(action, { target: { value: "소녀가 창문을 연다." } });
    const external = { ...stored, chapters: stored.chapters.map(item => ({ ...item, body: "다른 탭에서 수정한 회차" })) };
    const raw = JSON.stringify(external);
    window.localStorage.setItem(storyDevelopmentStorageKey(PROJECT), raw);
    fireEvent.click(screen.getByRole("button", { name: "대본 끝에 장면 추가" }));
    expect(screen.getByText(/대본 저장본이 달라졌어요/u)).toBeTruthy();
    expect(title.value).toBe("옥상 · 저녁");
    expect(action.value).toBe("소녀가 창문을 연다.");
    expect((screen.getByRole("textbox", { name: /^대본$/u }) as HTMLTextAreaElement).value).toBe(SOURCE);
    expect(window.localStorage.getItem(storyDevelopmentStorageKey(PROJECT))).toBe(raw);
  });

  it("빈 컷 계획을 준비 완료로 표시하지 않는다", () => {
    render(<StudioStoryDevelopmentPanel projectId={PROJECT} focused currentPanelCount={0} onApplyBeats={vi.fn()} />);
    expect(screen.queryByText(/컷 준비됨/u)).toBeNull();
    expect(screen.getByText("컷 계획 전")).toBeTruthy();
  });

  it("전체 도구 화면의 기존 적용 동작과 추가 모드를 유지한다", () => {
    const apply = vi.fn();
    render(<StudioStoryDevelopmentPanel projectId={PROJECT} onApplyBeats={apply} />);
    fireEvent.click(screen.getByRole("button", { name: "컷 계획으로 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "기존 계획 뒤에 추가" }));
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply.mock.calls.map((call) => call[1])).toEqual(["replace", "append"]);
  });
});
