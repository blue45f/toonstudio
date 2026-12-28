// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PathCard, SkillCard } from "./LearningHomeCards";
import { emptyProgress } from "./learning-model";
import { LEARNING_PATHS, getSkillProgress } from "./learning-paths";
import type { LearningStore } from "./use-learning-progress";

function createStore(): LearningStore {
  return {
    progress: emptyProgress(),
    warning: "",
    toggleCheck: vi.fn(),
    setAnswer: vi.fn(),
    setNotes: vi.fn(),
    toggleBookmark: vi.fn(),
    reset: vi.fn(),
    importProgress: vi.fn(),
  } as unknown as LearningStore;
}

afterEach(cleanup);

describe("LearningHomeCards", () => {
  it("추천 시작 경로 카드에 검증된 작업대 삽화(home-daylight-desk.webp)와 안전 폴백을 적용한다", () => {
    const store = createStore();
    const path = LEARNING_PATHS[0]!;
    const { container, rerender } = render(
      <MemoryRouter>
        <PathCard path={path} store={store} recommended />
      </MemoryRouter>,
    );

    const img = container.querySelector('[data-learn-path-start-art="true"] img') as HTMLImageElement | null;
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("/brand/atelier-editorial/home-daylight-desk.webp");
    expect(img?.getAttribute("width")).toBe("1280");
    expect(img?.getAttribute("height")).toBe("720");
    expect(img?.className).toContain("object-cover");
    expect(img?.className).toContain("outline-1");
    expect(img?.className).toContain("[[data-theme=light]_&]:outline-black/10");
    expect(img?.className).toContain("[[data-theme=dark]_&]:outline-white/10");

    const viewLink = screen.getByRole("link", { name: /경로 보기/u });
    expect(viewLink.className).toContain("min-h-11");
    expect(viewLink.className).toContain("[word-break:keep-all]");

    fireEvent.error(img as HTMLImageElement);
    expect(container.querySelector('[data-learn-path-start-art="true"]')).toBeNull();

    rerender(
      <MemoryRouter>
        <PathCard path={LEARNING_PATHS[1]!} store={store} recommended={false} />
      </MemoryRouter>,
    );
    expect(container.querySelector('[data-learn-path-start-art="true"]')).toBeNull();
  });

  it("추천 시작 경로 삽화는 naturalWidth===0 디코드 실패에서도 깨끗이 숨긴다", () => {
    const store = createStore();
    const { container } = render(
      <MemoryRouter>
        <PathCard path={LEARNING_PATHS[0]!} store={store} recommended />
      </MemoryRouter>,
    );

    const img = container.querySelector('[data-learn-path-start-art="true"] img') as HTMLImageElement;
    Object.defineProperty(img, "naturalWidth", { configurable: true, value: 0 });
    fireEvent.load(img);
    expect(container.querySelector('[data-learn-path-start-art="true"]')).toBeNull();
  });

  it("SkillCard는 44px 터치 영역과 한국어 어절 줄바꿈을 유지하며 강좌 보기를 호출한다", () => {
    const store = createStore();
    const skill = getSkillProgress(store.progress)[0]!;
    const onBrowse = vi.fn();

    render(
      <MemoryRouter>
        <SkillCard skill={skill} index={0} maxTotal={skill.total} store={store} onBrowse={onBrowse} />
      </MemoryRouter>,
    );

    const button = screen.getByRole("button", { name: `${skill.label} 강좌 보기` });
    expect(button.className).toContain("min-h-11");
    expect(button.className).toContain("[word-break:keep-all]");
    fireEvent.click(button);
    expect(onBrowse).toHaveBeenCalledWith(skill.id);
  });
});
