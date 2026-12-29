// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import { CreatorEarlyAccessPage } from "./CreatorEarlyAccessPage";

const sessionMock = vi.hoisted(() => ({
  current: {
    data: null as { user: { id: string } } | null,
    ready: false,
    status: "loading",
  },
}));

const upsertMock = vi.hoisted(() => vi.fn());

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => sessionMock.current,
}));

vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({
  requestAuthModalOpen: vi.fn(),
}));

const langMock = vi.hoisted(() => ({ current: "ko" }));

vi.mock("@/shared/lib/i18n", () => ({
  useT: () => (key: string) => key,
  getLang: () => langMock.current,
  registerI18nLocaleEntries: vi.fn(),
  registerI18nEnglishSourceEntries: vi.fn(),
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

const policiesMock = vi.hoisted(() => ({
  current: [] as readonly {
    id: string;
    creatorId: string;
    titleId: string;
    titleName: string;
    enabled: boolean;
    earlyAccessDays: number;
    previewCutCount?: number;
    createdAt: string;
    updatedAt: string;
  }[],
}));

vi.mock("../models/paywall-store", () => ({
  listEarlyAccessPolicies: () => policiesMock.current,
  getEarlyAccessPolicy: (_creatorId: string, titleId: string) =>
    policiesMock.current.find((policy) => policy.titleId === titleId) ?? null,
  subscribePaywallStore: () => () => {},
  upsertEarlyAccessPolicy: upsertMock,
  deleteEarlyAccessPolicy: vi.fn(),
}));

beforeEach(() => {
  window.localStorage.clear();
  langMock.current = "ko";
  setStudioUiExperienceLevel("simple");
});

afterEach(() => {
  cleanup();
  upsertMock.mockReset();
  window.localStorage.clear();
  langMock.current = "ko";
  setStudioUiExperienceLevel("simple");
});

describe("CreatorEarlyAccessPage", () => {
  it("세션을 확인하는 동안은 텍스트가 아니라 공용 로딩 상태를 보여준다", () => {
    sessionMock.current = { data: null, ready: false, status: "loading" };

    render(<CreatorEarlyAccessPage />);

    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(status.getAttribute("aria-label")).toBe("paywall.creatorPage.loading");
  });

  it("로그인하지 않았으면 로그인 안내와 버튼을 보여준다", () => {
    sessionMock.current = { data: null, ready: true, status: "unauthenticated" };

    render(<CreatorEarlyAccessPage />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("paywall.creatorPage.title");
    expect(screen.getByRole("button", { name: "paywall.creatorPage.login" })).toBeTruthy();
  });

  it("로그인했고 정책이 없으면 폼과 빈 상태를 함께 보여주고 무료 미리보기 컷 수를 저장한다", () => {
    sessionMock.current = {
      data: { user: { id: "creator-1" } },
      ready: true,
      status: "authenticated",
    };
    policiesMock.current = [];

    render(<CreatorEarlyAccessPage />);

    expect(screen.getByLabelText("paywall.creatorPage.titleNameLabel")).toBeTruthy();
    expect(screen.getByText("paywall.creatorPage.emptyTitle")).toBeTruthy();
    expect(screen.queryByText(/paywall\.creatorPage\.statusSummary/)).toBeNull();

    fireEvent.change(screen.getByLabelText("paywall.creatorPage.titleNameLabel"), {
      target: { value: "달빛 연대기" },
    });
    fireEvent.change(screen.getByLabelText("paywall.creatorPage.titleIdLabel"), {
      target: { value: "moonlight" },
    });
    fireEvent.change(screen.getByTestId("eap-preview-cuts-input"), {
      target: { value: "5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "paywall.creatorPage.save" }));

    expect(upsertMock).toHaveBeenCalledWith({
      creatorId: "creator-1",
      titleId: "moonlight",
      titleName: "달빛 연대기",
      enabled: true,
      earlyAccessDays: 14,
      previewCutCount: 5,
    });
  });

  it("정책이 있으면 첫 화면 상태 줄과 독자 프리뷰 컷 구분선 요약을 함께 보여준다", () => {
    sessionMock.current = {
      data: { user: { id: "creator-1" } },
      ready: true,
      status: "authenticated",
    };
    policiesMock.current = [
      { id: "p1", creatorId: "creator-1", titleId: "work-a", titleName: "작품 A", enabled: true, earlyAccessDays: 7, previewCutCount: 4, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
      { id: "p2", creatorId: "creator-1", titleId: "work-b", titleName: "작품 B", enabled: false, earlyAccessDays: 14, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
    ];

    render(<CreatorEarlyAccessPage />);

    expect(screen.getByText(/paywall\.creatorPage\.statusSummary/)).toBeTruthy();
    expect(screen.getByText(/paywall\.creatorPage\.statusDaysRange/)).toBeTruthy();
    expect(screen.queryByText(/paywall\.creatorPage\.statusDaysSingle/)).toBeNull();
    expect(screen.getByTestId("early-access-cut-divider-preview").textContent).toContain("1~4컷");
  });

  it("간편↔전문가 표시 밀도 전환 시 리마운트 없이 타임라인 공시와 폼 입력을 동기화한다", () => {
    sessionMock.current = {
      data: { user: { id: "creator-1" } },
      ready: true,
      status: "authenticated",
    };
    policiesMock.current = [
      { id: "p1", creatorId: "creator-1", titleId: "work-a", titleName: "작품 A", enabled: true, earlyAccessDays: 14, previewCutCount: 4, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
    ];

    const { container } = render(<CreatorEarlyAccessPage />);
    const root = container.querySelector("[data-ui-experience]");
    const disclosure = screen.getByTestId("eap-timeline-disclosure") as HTMLDetailsElement;
    const summary = disclosure.querySelector("summary");
    const titleInput = screen.getByLabelText("paywall.creatorPage.titleNameLabel") as HTMLInputElement;

    fireEvent.change(titleInput, { target: { value: "임시 입력 작품" } });

    expect(root?.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(summary?.className).toContain("min-h-11");
    expect(disclosure.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/eap-timeline:rotate-180");
    expect(disclosure.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");
    expect(container.querySelectorAll("details details")).toHaveLength(0);

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(root?.getAttribute("data-ui-experience")).toBe("expert");
    expect(screen.getByTestId("eap-timeline-disclosure")).toBe(disclosure);
    expect(disclosure.open).toBe(true);
    expect((screen.getByLabelText("paywall.creatorPage.titleNameLabel") as HTMLInputElement).value).toBe("임시 입력 작품");

    act(() => {
      setStudioUiExperienceLevel("simple");
    });

    expect(root?.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
  });

  it("오디오 토글·기간 프리셋·상태 필터 활성 칩은 부드러운 강조 스타일을 쓰고 히어로는 정책 폼 아래에 배치된다", () => {
    sessionMock.current = {
      data: { user: { id: "creator-1" } },
      ready: true,
      status: "authenticated",
    };
    policiesMock.current = [
      { id: "p1", creatorId: "creator-1", titleId: "work-a", titleName: "작품 A", enabled: true, earlyAccessDays: 14, previewCutCount: 4, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
    ];

    const { container } = render(<CreatorEarlyAccessPage />);

    const activePreset = screen.getByTestId("eap-preset-days-14");
    expect(activePreset.getAttribute("aria-pressed")).toBe("true");
    expect(activePreset.className).toContain("border-accent/60");
    expect(activePreset.className).toContain("bg-accent-soft");
    expect(activePreset.className).toContain("text-accent");
    expect(activePreset.className).not.toContain("text-on-accent");

    const activeFilter = screen.getByTestId("eap-filter-all");
    expect(activeFilter.getAttribute("aria-pressed")).toBe("true");
    expect(activeFilter.className).toContain("border-accent/60");
    expect(activeFilter.className).toContain("bg-accent-soft");
    expect(activeFilter.className).toContain("text-accent");
    expect(activeFilter.className).not.toContain("text-on-accent");

    const audioToggle = screen.getByTestId("eap-guide-audio-toggle");
    fireEvent.click(audioToggle);
    expect(audioToggle.getAttribute("aria-pressed")).toBe("true");
    expect(audioToggle.className).toContain("border-accent/60");
    expect(audioToggle.className).toContain("bg-accent-soft");
    expect(audioToggle.className).toContain("text-accent");
    expect(audioToggle.className).not.toContain("text-on-accent");

    const formSection = screen.getByRole("region", { name: "paywall.creatorPage.formTitle" });
    const heroAnchor = container.querySelectorAll("[data-page-extra-anchor]")[0];
    expect(heroAnchor).toBeTruthy();
    expect(Boolean(formSection.compareDocumentPosition(heroAnchor) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });

  it("영문 로케일에서는 타임라인 공시 요약에 한글이 섞이지 않는다", () => {
    langMock.current = "en";
    sessionMock.current = {
      data: { user: { id: "creator-1" } },
      ready: true,
      status: "authenticated",
    };
    policiesMock.current = [];

    render(<CreatorEarlyAccessPage />);
    const summaryText = screen.getByTestId("eap-timeline-disclosure").querySelector("summary")?.textContent ?? "";
    expect(summaryText).toContain("Live release timeline");
    expect(summaryText).not.toMatch(/[가-힣]/u);
  });
});
