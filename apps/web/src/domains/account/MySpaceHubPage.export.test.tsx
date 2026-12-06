// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MySpaceHubPage } from "./MySpaceHubPage";
import { buildMySpaceSummaryCsv } from "./my-space-summary-csv";

const fixtures = vi.hoisted(() => ({
  continuity: {
    version: 1 as const,
    recent: [{ id: "studio" as const, href: "/studio/p/proj-1", visitedAt: Date.parse("2026-12-01T00:00:00.000Z") }],
    plan: null,
  },
  app: {
    reads: { "wt-1": "done" } as Record<string, string>,
    ratings: { "wt-1": 5 } as Record<string, number>,
    collections: [{ id: "col-1" }] as unknown[],
  },
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  translateBilingualValueForActiveLocale: (_scope: string, ko: unknown) => ko,
  translateCurrentStaticSourceText: (_scope: string, _locale: string, value: string) => value,
  useBilingualI18nRevision: () => undefined,
}));

vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }),
}));

vi.mock("@/shared/lib/creator-continuity", () => ({
  subscribeCreatorContinuity: () => () => undefined,
  getCreatorContinuitySnapshot: () => fixtures.continuity,
  getCreatorContinuityServerSnapshot: () => fixtures.continuity,
  creatorDestinationLabel: () => "창작 스튜디오",
  creatorRecentDestinationDescription: () => "최근 작업 이어가기",
}));

vi.mock("@/shared/lib/store", () => ({
  useHydrated: () => true,
  useApp: (selector: (state: typeof fixtures.app) => unknown) => selector(fixtures.app),
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ status: "authenticated" }),
}));

vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));

vi.mock("@/shared/components/purpose-experience-stage", () => ({
  FriendlyQuickGuide: ({ title }: { title: string }) => <div>{title}</div>,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="my-space-loc">{`${location.pathname}${location.search}${location.hash}`}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MySpaceHubPage 활동·목록 CSV 내보내기 및 주소 복사", () => {
  it("buildMySpaceSummaryCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const csv = buildMySpaceSummaryCsv({
      exportedAt: "2026-12-05T00:00:00.000Z",
      roleFilter: "creator",
      searchQuery: "=inject",
      readsCount: 2,
      ratingsCount: 1,
      collectionsCount: 1,
      recentEntries: [{ id: "studio", href: "/studio", visitedAt: Date.parse("2026-12-05T00:00:00.000Z") }],
      destinations: [["@위험제목", "설명", "/studio", "creator"]],
    });

    expect(csv.startsWith("\uFEFFsection,key,value,detail\r\n")).toBe(true);
    expect(csv).toContain("filter,role,creator,'=inject");
    expect(csv).toContain("destination,'@위험제목,/studio,creator | 설명");
  });

  it("현재 필터 주소를 변조 없이 복사하고 활동·목록 CSV를 내려받는다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:myspace-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/my-space?role=creator&q=%EC%86%8C%EC%9E%AC"]}>
        <MySpaceHubPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    const copyBtn = screen.getByTestId("my-space-copy-view-link");
    const csvBtn = screen.getByTestId("my-space-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(csvBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    expect(screen.getByTestId("my-space-loc").textContent).toBe("/my-space?role=creator&q=%EC%86%8C%EC%9E%AC");
    expect(writeText).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(copyBtn.textContent).toContain("복사됨"));

    fireEvent.click(csvBtn);
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it("클립보드 쓰기가 실패하면 복사됨 상태를 거짓으로 표시하지 않는다", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(
      <MemoryRouter initialEntries={["/my-space"]}>
        <MySpaceHubPage />
      </MemoryRouter>,
    );
    const copyBtn = screen.getByTestId("my-space-copy-view-link");
    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(copyBtn.textContent).not.toContain("복사됨");
  });
});
