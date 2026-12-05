// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ENGINEERING_PAGES } from "./engineering-tech-pages";
import { EngineeringPageFrame, EngineeringPageIntro } from "./EngineeringStoryUi";

afterEach(cleanup);

describe("EngineeringStoryUi 문서 위치 배지 및 원클릭 문서 주소 복사", () => {
  it("레지스트리 문서의 순번 배지(N / 전체)를 표시하고 정본 경로 URL을 클립보드에 복사한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/story"]}>
        <EngineeringPageFrame pageId="story">
          <EngineeringPageIntro
            pageId="story"
            eyebrow="STORY"
            title="제작 스토리"
            description="워크플로 설명"
          />
        </EngineeringPageFrame>
      </MemoryRouter>,
    );

    expect(container.querySelector("[data-engineering-catalog-menu]")).toBeTruthy();

    const storyIndex = ENGINEERING_PAGES.findIndex((entry) => entry.id === "story");
    const posBadge = screen.getByTestId("engineering-doc-position");
    expect(posBadge.textContent).toBe(`${storyIndex + 1} / ${ENGINEERING_PAGES.length}`);

    const copyBtn = screen.getByTestId("engineering-copy-doc-link");
    expect(copyBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const storyHref = ENGINEERING_PAGES[storyIndex]?.href ?? "/about/technology/story";
    expect(String(writeText.mock.calls[0]?.[0])).toContain(storyHref);
    expect(copyBtn.textContent).toContain("문서 주소 복사됨");
  });
});
