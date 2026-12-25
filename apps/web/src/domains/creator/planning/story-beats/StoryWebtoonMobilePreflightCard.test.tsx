// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { StoryWebtoonMobilePreflightCard } from "./StoryWebtoonMobilePreflightCard";

const downloads = vi.hoisted(() => ({ zip: vi.fn(), text: vi.fn() }));
vi.mock("./story-platform-submission-zip", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./story-platform-submission-zip")>()),
  triggerStoryZipDownload: downloads.zip,
}));
vi.mock("./story-motion-and-layered-export", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./story-motion-and-layered-export")>()),
  triggerStoryTextDownload: downloads.text,
}));

function showCard() {
  render(
    <StoryWebtoonMobilePreflightCard
      document={createPlotrDocumentFromTemplate("storyboard-wording", "rofan")}
      onUpdateDocument={vi.fn()}
    />,
  );
  return screen.getByTestId("story-webtoon-mobile-preflight-card");
}

beforeEach(() => useI18n.setState({ lang: "ko" }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  useI18n.setState({ lang: "ko" });
});

describe("이야기 화면의 콘티 저장", () => {
  it("연재처에 올릴 원고라고 하지 않고, 이야기 카드로 그린 작은 콘티라고 먼저 말한다", () => {
    // 여기서 나오는 그림은 폭 250px 안팎이고 말풍선 글자는 막대로 그린다.
    const card = showCard();

    expect(card.textContent).toContain("이야기 카드로 그린 작은 콘티예요. 말풍선 글자는 막대로 나와요.");
    expect(card.textContent).toContain("연재처에 올릴 원고는 편집기에서 내보내세요.");
    // 등급·판권 점검 줄(StoryCompliancePreflightBadge)은 따로 있는 칸이라 빼고 본다.
    const own = card.cloneNode(true) as HTMLElement;
    own.querySelector('[data-testid="story-compliance-preflight-bar"]')?.remove();
    expect(own.textContent).not.toMatch(/출고|마스터|상업 출고|통합 원고|출처 증명/u);
  });

  it("묶음과 세로 그림을 콘티라는 이름으로 저장한다", () => {
    const card = showCard();

    fireEvent.click(within(card).getByRole("button", { name: "콘티 묶음 ZIP 저장" }));
    expect(downloads.zip).toHaveBeenCalledWith(expect.stringMatching(/naver-690-storyboard\.zip$/u), expect.any(Uint8Array));
    expect(screen.getByRole("status").textContent).toMatch(/^콘티 묶음 ZIP\(파일 \d+개 · 나눈 그림 \d+장\)을 저장했어요\./u);

    fireEvent.click(within(card).getByRole("button", { name: "콘티 세로 미리보기" }));
    const preview = screen.getByTestId("story-vertical-strip-preview");
    expect(preview.textContent).toContain("콘티 세로 미리보기");
    expect(within(preview).getByRole("button", { name: "미리보기 PNG 저장" })).toBeTruthy();
  });

  it("SHA-256 값은 대조용일 뿐 누가 만들었는지 증명하지 않는다고 말한다", () => {
    showCard();
    fireEvent.click(screen.getByTestId("story-export-sha256-provenance-btn"));

    expect(downloads.text).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toContain("누가 만들었는지 증명하지는 않아요.");
  });

  it("영어 화면에서도 콘티라고 말한다", () => {
    useI18n.setState({ lang: "en" });
    const card = showCard();

    expect(card.textContent).toContain("small storyboards drawn from your story cards");
    expect(within(card).getByRole("button", { name: "Save storyboard ZIP" })).toBeTruthy();
  });
});
