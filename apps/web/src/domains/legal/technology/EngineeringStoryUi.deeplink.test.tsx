// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { openMoreItem } from "./engineering-page-test-helpers";
import { ENGINEERING_PAGES } from "./engineering-tech-pages";
import { EngineeringPageFrame, EngineeringPageIntro } from "./EngineeringStoryUi";

import { useToastStore } from "@/shared/lib/toast-store";

afterEach(cleanup);

describe("문서 순서와 주소 복사", () => {
  it("순서(N / 전체)를 소개에 담고, 더보기에서 지금 거른 상태까지 담긴 주소를 복사해 결과를 알린다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/about/technology/story?status=live"]}>
        <EngineeringPageFrame pageId="story">
          <EngineeringPageIntro pageId="story" title="제작 스토리" description="워크플로 설명" />
        </EngineeringPageFrame>
      </MemoryRouter>,
    );

    const storyIndex = ENGINEERING_PAGES.findIndex((entry) => entry.id === "story");
    expect(screen.getByTestId("engineering-doc-position").textContent).toBe(`${storyIndex + 1} / ${ENGINEERING_PAGES.length}`);

    fireEvent.click(openMoreItem("주소 복사"));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const storyHref = ENGINEERING_PAGES[storyIndex]?.href ?? "/about/technology/story";
    expect(writeText.mock.calls[0]?.[0]).toBe(`${window.location.origin}${storyHref}?status=live`);
    await waitFor(() => {
      expect(useToastStore.getState().toasts.some((item) => item.message === "주소를 복사했어요")).toBe(true);
    });
  });
});
