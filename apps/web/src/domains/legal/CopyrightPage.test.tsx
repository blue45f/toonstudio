// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CopyrightPage } from "./CopyrightPage";

import { useToastStore } from "@/shared/lib/toast-store";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

describe("CopyrightPage 읽기 도구", () => {
  it("⋯ 안의 조항 바로가기가 본문 섹션과 1:1로 맞물린다", () => {
    render(
      <MemoryRouter>
        <CopyrightPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    // 삭제·정정 요청은 ⋯ 밖의 주 단추로 바로 보인다.
    const primary = document.querySelector('header a[href="#copyright-section-takedown"]');
    expect(primary?.textContent).toBe("삭제·정정 요청");
    const hrefs = [primary as HTMLElement, ...screen.getAllByRole("menuitem")]
      .map((item) => item.getAttribute("href"))
      .filter((href): href is string => !!href && href.startsWith("#copyright-section-"));
    expect(hrefs.length).toBeGreaterThanOrEqual(6);
    for (const href of hrefs) {
      expect(document.getElementById(href.slice(1))).toBeTruthy();
    }
  });

  it("삭제·정정 요청은 검색 중이거나 이미 그 자리에 있어도 닫힌 신청 방법을 편다", () => {
    window.history.replaceState(null, "", "/copyright");
    render(
      <MemoryRouter initialEntries={["/copyright?q=추정값"]}>
        <CopyrightPage />
      </MemoryRouter>,
    );
    expect(document.getElementById("copyright-section-takedown")).toBeNull();

    const request = screen.getByRole("link", { name: "삭제·정정 요청" });
    fireEvent.click(request);
    const fold = document.querySelector<HTMLDetailsElement>("#copyright-section-takedown details");
    if (!fold) throw new Error("삭제·정정 조항 누락");
    fold.open = false;
    window.history.replaceState(null, "", "/copyright#copyright-section-takedown");
    fireEvent.click(request);
    expect(fold.open).toBe(true);
  });

  it("주소 복사는 됐는지, 안 됐는지를 알림으로 알린다", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error("denied"));
    vi.stubGlobal("navigator", Object.assign(Object.create(window.navigator), { clipboard: { writeText } }));
    render(
      <MemoryRouter>
        <CopyrightPage />
      </MemoryRouter>,
    );
    for (const [message, tone] of [["주소를 복사했어요", "success"], ["주소창에서 직접 복사해 주세요", "error"]] as const) {
      fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
      fireEvent.click(screen.getByRole("menuitem", { name: "안내 주소 복사" }));
      await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message, tone }));
    }
    vi.unstubAllGlobals();
  });

  it("읽기 진행률과 관련 문서 이동을 제공한다", () => {
    render(
      <MemoryRouter>
        <CopyrightPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("progressbar", { name: /문서 읽기 진행률|Document reading progress/u })).toBeTruthy();

    const section = screen.getByRole("heading", { name: /관련 문서|Related documents/u }).closest("section");
    const hrefs = within(section as HTMLElement).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).not.toContain("/copyright");
    expect(hrefs).toContain("/terms");
    expect(hrefs).toContain("/about/crawler");
  });

  it("저작권법 제103조 복제·전송 중단 및 재개(Counter-Notice) 수령인 공지를 노출한다", () => {
    render(
      <MemoryRouter>
        <CopyrightPage />
      </MemoryRouter>,
    );

    const takedownSection = document.getElementById("copyright-section-takedown");
    expect(takedownSection).toBeTruthy();
    const text = takedownSection?.textContent ?? "";
    expect(text).toContain("저작권법 제103조");
    expect(text).toContain("김희준");
    expect(text).toContain("blue45f@gmail.com");
    expect(text).toContain("010-3873-4197");
    expect(text).toContain("24~48시간");
    expect(text).toContain("Counter-Notice");

    const walkthroughFold = screen.getByTestId("copyright-vids-walkthrough-fold") as HTMLDetailsElement;
    expect(walkthroughFold.open).toBe(false);
    expect(screen.getByTestId("google-vids-walkthrough-dock-vids-rights-safe-check")).toBeTruthy();
  });
});
