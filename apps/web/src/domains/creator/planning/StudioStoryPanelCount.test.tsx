// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { readStudioProjectFeatureSuite, studioProjectFeatureSuiteStorageKey, updateStudioProjectFeatureSuite } from "../project/project-feature-suite-store";
import { StudioProjectFeatureSuitePanel } from "../studio-shell/StudioProjectFeatureSuitePanel";
import { createStudioStoryDevelopmentDocument, storyDevelopmentStorageKey } from "./story-adaptation";

const projectId = "chapter-panel-count";
const key = studioProjectFeatureSuiteStorageKey(projectId);
const scriptKey = storyDevelopmentStorageKey(projectId);
const read = () => readStudioProjectFeatureSuite(localStorage, projectId)!.storyBeats;
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const target = () => screen.getByLabelText<HTMLInputElement>("현재 계획의 목표 컷 수");
const type = (value: string) => fireEvent.change(target(), { target: { value } });
const show = async () => {
  render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory />);
  fireEvent.click(await screen.findByRole("button", { name: "컷 수 조절" }));
  expect(target().value).toBe("3");
  type("2");
  expect(button("컷 수 적용").disabled).toBe(false);
};

beforeEach(() => {
  useI18n.getState().setLang("ko");
  localStorage.clear();
  sessionStorage.clear();
  const doc = createStudioStoryDevelopmentDocument();
  const first = doc.chapters[0]!;
  const second = { ...first, id: "chapter-b", title: "2화", body: "작가가 고친 원고" };
  localStorage.setItem(scriptKey, JSON.stringify({ ...doc, chapters: [first, second] }));
  updateStudioProjectFeatureSuite(localStorage, projectId, current => ({
    ...current, storyBeats: Array.from({ length: 9 }, (_, order) => ({
      ...current.storyBeats[0]!, id: `beat-${order}`, order, summary: `${order + 1}컷 지문`,
      sourceChapterId: order < 3 ? first.id : second.id,
    })),
  }));
});

afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); });

describe("계획이 바뀐 뒤의 컷 조절", () => {
  it("다른 탭에서 현재 화의 컷이 사라져도 다른 회차에 기존 목표를 적용하지 않는다", async () => {
    await show();
    const script = localStorage.getItem(scriptKey);
    const other = read().slice(3).map((beat, order) => ({ ...beat, order }));
    updateStudioProjectFeatureSuite(localStorage, projectId, current => ({ ...current, storyBeats: other }));
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage })); });
    expect(screen.getByRole("alert").textContent).toContain("현재 회차에 남은 컷이 없어요");
    expect(screen.queryByRole("button", { name: "컷 수 적용" })).toBeNull();
    fireEvent.click(button("바뀐 컷 계획 확인"));
    expect(target().value).toBe("6");
    expect(button("컷 수 적용").disabled).toBe(true);
    expect(read()).toEqual(other);
    expect(localStorage.getItem(scriptKey)).toBe(script);
  });

  it("같은 수의 컷에서 지문만 바뀌어도 새 계획을 확인한 뒤 조절하고 그 지문으로 되돌린다", async () => {
    await show();
    act(() => {
      updateStudioProjectFeatureSuite(localStorage, projectId, current => ({
        ...current, storyBeats: current.storyBeats.map((beat, i) => i ? beat : { ...beat, summary: "새 지문" }),
      }), window);
    });
    const latest = read();
    expect(screen.queryByRole("button", { name: "컷 수 적용" })).toBeNull();
    fireEvent.click(button("바뀐 컷 계획 확인"));
    expect(target().value).toBe("3");
    type("2");
    fireEvent.click(button("컷 수 적용"));
    expect(read()).toHaveLength(8);
    expect(read()[0]?.summary).toContain("새 지문");
    fireEvent.click(button("컷 수 조절 취소"));
    expect(read()).toEqual(latest);
  });

  it("같은 계획을 다시 읽은 경우 입력한 목표를 유지한다", async () => {
    await show();
    act(() => { updateStudioProjectFeatureSuite(localStorage, projectId, current => current, window); });
    expect(target().value).toBe("2");
    expect(button("컷 수 적용").disabled).toBe(false);
  });
});
