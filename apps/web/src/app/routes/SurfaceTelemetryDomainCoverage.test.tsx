// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AiSettingsPage } from "@/domains/account/AiSettingsPage";
import { MySpaceHubPage } from "@/domains/account/MySpaceHubPage";
import { SsoLoginCard } from "@/domains/auth/components/sso-login-card";
import { AuthorNoticeManager } from "@/domains/author-notices/AuthorNoticeManager";
import { RecommendPage } from "@/domains/catalog/RecommendPage";
import { EducationHubPage } from "@/domains/creator-ecosystem/EducationHubPage";
import { FandomCosplayPage } from "@/domains/creator-ecosystem/FandomCosplayPage";
import { CreatorMentorChatPanel } from "@/domains/creator-mentor-chat/CreatorMentorChatPanel";
import { OpenDataLabPage } from "@/domains/creator-resources/OpenDataLabPage";
import { CharacterShaperLandingPage } from "@/domains/creator/CharacterSculptLandingPage";
import { WatchCompanionPage } from "@/domains/devices/WatchCompanionPage";
import { CreatorGrowthLabPage } from "@/domains/engagement/CreatorGrowthLabPage";
import { NotificationCenterPage } from "@/domains/engagement/NotificationCenterPage";
import { NotificationSettingsPage } from "@/domains/engagement/NotificationSettingsPage";
import { DirectionLearningPage } from "@/domains/learn/direction/DirectionLearningPage";
import { LearningContractChecklistPage } from "@/domains/learn/LearningContractChecklistPage";
import { AccessibilityPage } from "@/domains/legal/AccessibilityPage";
import { TermsPage } from "@/domains/legal/PolicyPage";
import { ProductPrinciplesPage } from "@/domains/legal/ProductPrinciplesPage";
import { BenchmarkBrushesPage } from "@/domains/legal/technology/benchmarks/BenchmarkDetailPage";
import { BenchmarkHubPage } from "@/domains/legal/technology/benchmarks/BenchmarkHubPage";
import { MarketCartPage } from "@/domains/market/pages/MarketCartPage";
import { MarketSellerPage } from "@/domains/market/pages/MarketSellerPage";
import { BrandFilmPage } from "@/domains/marketing/BrandFilmPage";
import { CompetitorComparisonPage } from "@/domains/marketing/CompetitorComparisonPage";
import { IrPitchPage } from "@/domains/marketing/IrPitchPage";
import { MyNewslettersPage } from "@/domains/newsletter/MyNewslettersPage";
import { NewsletterComposePage } from "@/domains/newsletter/NewsletterComposePage";
import { useNewsletterStore } from "@/domains/newsletter/newsletter-store";
import { useI18n } from "@/shared/lib/i18n";

const authMock = vi.hoisted(() => ({ actorId: "reader-audit" as string | null }));

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => authMock.actorId,
}));

vi.mock("@/domains/community/public/fan-cafe-panel", () => ({
  FanCafePanel: () => <div data-testid="fan-cafe-panel-stub" />,
}));

vi.mock("@/shared/ai/UnifiedAiSettings", () => ({
  UnifiedAiSettings: () => <div data-testid="unified-ai-settings-stub" />,
}));

vi.mock("@/shared/ai/assist/AssistConnectionCard", () => ({
  AssistConnectionCard: () => <div data-testid="assist-connection-card-stub" />,
}));

vi.mock("@/shared/components/contract-review/LazyContractReviewChecklist", () => ({
  LazyContractReviewChecklist: () => <div data-testid="contract-review-checklist-stub" />,
}));

const spokenUtterances: Array<{ text: string; lang: string }> = [];

function openClosedTelemetryDisclosures(hud: HTMLElement): void {
  let details = hud.closest("details");
  while (details) {
    if (!details.open) {
      details.open = true;
      fireEvent(details, new Event("toggle"));
    }
    details = details.parentElement?.closest("details") ?? null;
  }
}

function clickTelemetryAudio(hud: HTMLElement, button?: HTMLElement): void {
  openClosedTelemetryDisclosures(hud);
  const previousCount = spokenUtterances.length;
  fireEvent.click(button ?? within(hud).getByRole("button"));
  expect(spokenUtterances.length).toBeGreaterThan(previousCount);
}

beforeEach(() => {
  window.localStorage.clear();
  useNewsletterStore.getState().resetForTests();
  authMock.actorId = "reader-audit";
  useI18n.getState().setLang("ko");
  spokenUtterances.length = 0;

  class MockSpeechUtterance {
    text: string;
    lang = "ko-KR";
    rate = 1;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(text: string) {
      this.text = text;
    }
  }

  vi.stubGlobal("SpeechSynthesisUtterance", MockSpeechUtterance);
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      cancel: vi.fn(),
      speak: vi.fn((utter: { text: string; lang: string }) => {
        spokenUtterances.push({ text: utter.text, lang: utter.lang });
      }),
    },
  });
});

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
  vi.unstubAllGlobals();
});

describe("전 도메인 시청각 텔레메트리 HUD 커버리지 검증", () => {
  it("BenchmarkHubPage 및 BenchmarkDetailPage는 한/영 양방향 SVG 분포 막대와 무누수 음성 브리핑을 제공한다", () => {
    useI18n.getState().setLang("en");
    const hubView = render(
      <MemoryRouter initialEntries={["/about/benchmarks"]}>
        <BenchmarkHubPage />
      </MemoryRouter>,
    );

    const hud = screen.getByTestId("benchmark-hub-telemetry-hud");
    expect(hud.textContent).not.toMatch(/[가-힣]/u);
    expect(hud.querySelectorAll("svg[viewBox='0 0 360 10'] rect").length).toBeGreaterThanOrEqual(1);

    const btn = screen.getByTestId("benchmark-hub-audio-btn");
    expect(btn.className).toContain("min-h-11");
    clickTelemetryAudio(hud, btn);
    expect(spokenUtterances.at(-1)?.lang).toBe("en-US");
    expect(spokenUtterances.at(-1)?.text).not.toMatch(/[가-힣]/u);
    hubView.unmount();

    const detailView = render(
      <MemoryRouter initialEntries={["/about/benchmarks/brushes"]}>
        <BenchmarkBrushesPage />
      </MemoryRouter>,
    );
    const detailHud = screen.getByTestId("benchmark-detail-telemetry-hud");
    expect(detailHud.textContent).not.toMatch(/[가-힣]/u);
    clickTelemetryAudio(detailHud, screen.getByTestId("benchmark-detail-audio-btn"));
    expect(spokenUtterances.at(-1)?.lang).toBe("en-US");
    expect(spokenUtterances.at(-1)?.text).not.toMatch(/[가-힣]/u);
    detailView.unmount();
  });

  it("WatchCompanionPage는 손목 알림 큐 분포 SVG와 44px 음성 브리핑을 제공한다", () => {
    render(
      <MemoryRouter initialEntries={["/watch"]}>
        <WatchCompanionPage />
      </MemoryRouter>,
    );

    const hud = screen.getByTestId("watch-companion-telemetry-hud");
    expect(hud.querySelectorAll("svg[viewBox='0 0 360 10'] rect").length).toBeGreaterThanOrEqual(1);
    const btn = within(hud).getByRole("button");
    expect(btn.className).toContain("min-h-11");
    clickTelemetryAudio(hud, btn);
    expect(spokenUtterances.at(-1)?.lang).toBe("ko-KR");
  });

  it("FandomCosplayPage 및 EducationHubPage는 필터·태그 변화에 반응하는 SVG 텔레메트리를 제공한다", () => {
    const fandomView = render(
      <MemoryRouter initialEntries={["/ecosystem/fandom#fandom-guide"]}>
        <FandomCosplayPage />
      </MemoryRouter>,
    );

    const hud = screen.getByTestId("fandom-cosplay-telemetry-hud");
    expect(hud.textContent).toContain("기본 범위");
    fireEvent.change(screen.getByTestId("fandom-work-tag-input"), { target: { value: "서코_행사" } });
    expect(hud.textContent).toContain("#서코_행사");
    clickTelemetryAudio(hud, screen.getByTestId("fandom-cosplay-audio-btn"));
    expect(spokenUtterances.at(-1)?.text).toContain("팬덤 동의·크레딧 기준 현황");
    fandomView.unmount();

    render(
      <MemoryRouter initialEntries={["/ecosystem/education"]}>
        <EducationHubPage />
      </MemoryRouter>,
    );
    const eduHud = screen.getByTestId("education-hub-telemetry-hud");
    expect(eduHud.textContent).toContain("4개 기관");
    fireEvent.keyDown(screen.getByRole("button", { name: /교육기관 유형/u }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "대학 · 학과" }));
    expect(screen.getByRole("button", { name: /교육기관 유형/u }).textContent).toBe("대학 · 학과");
    expect(eduHud.textContent).toContain("1개 기관");
    clickTelemetryAudio(eduHud, screen.getByTestId("education-hub-audio-btn"));
    expect(spokenUtterances.at(-1)?.lang).toBe("ko-KR");
  });

  it("NotificationSettingsPage, AiSettingsPage, MySpaceHubPage는 계정·내 공간 분포를 시각화하고 브리핑한다", () => {
    const notifView = render(
      <MemoryRouter initialEntries={["/settings/notifications"]}>
        <NotificationSettingsPage />
      </MemoryRouter>,
    );

    const hud = screen.getByTestId("notification-settings-telemetry-hud");
    expect(hud.querySelectorAll("svg[viewBox='0 0 360 10'] rect").length).toBe(2);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "모두 끄기" }));
    expect(hud.querySelectorAll("svg[viewBox='0 0 360 10'] rect").length).toBe(1);
    clickTelemetryAudio(hud);
    expect(spokenUtterances.at(-1)?.lang).toBe("ko-KR");
    notifView.unmount();

    const aiView = render(
      <MemoryRouter initialEntries={["/settings/ai?section=assist"]}>
        <AiSettingsPage />
      </MemoryRouter>,
    );
    const aiHud = screen.getByTestId("ai-settings-telemetry-hud");
    expect(aiHud.textContent).toContain("어시스턴트");
    clickTelemetryAudio(aiHud, screen.getByTestId("ai-settings-audio-btn"));
    expect(spokenUtterances.at(-1)?.text).toContain("AI 설정 구역 현황");
    aiView.unmount();

    useI18n.getState().setLang("en");
    render(
      <MemoryRouter initialEntries={["/my"]}>
        <MySpaceHubPage />
      </MemoryRouter>,
    );
    const spaceHud = screen.getByTestId("my-space-telemetry-hud");
    expect(spaceHud.textContent).not.toMatch(/[가-힣]/u);
    clickTelemetryAudio(spaceHud, screen.getByTestId("my-space-telemetry-audio-btn"));
    expect(spokenUtterances.at(-1)?.lang).toBe("en-US");
    expect(spokenUtterances.at(-1)?.text).not.toMatch(/[가-힣]/u);
  });

  it("LearningContractChecklistPage 및 DirectionLearningPage는 RS 비율·실습 진행도를 시각화하고 브리핑한다", () => {
    const contractView = render(
      <MemoryRouter initialEntries={["/learn/contract-checklist"]}>
        <LearningContractChecklistPage />
      </MemoryRouter>,
    );
    const contractHud = screen.getByTestId("contract-checklist-telemetry-hud");
    expect(contractHud.textContent).toContain("RS 70:30");
    fireEvent.click(screen.getByTestId("contract-rea-rs-60-40"));
    expect(contractHud.textContent).toContain("RS 60:40");
    clickTelemetryAudio(contractHud, screen.getByTestId("contract-checklist-audio-btn"));
    expect(spokenUtterances.at(-1)?.text).toContain("60%");
    contractView.unmount();

    render(
      <MemoryRouter initialEntries={["/learn/direction"]}>
        <DirectionLearningPage />
      </MemoryRouter>,
    );
    const dirHud = screen.getByTestId("direction-learning-telemetry-hud");
    expect(dirHud.querySelectorAll("svg[viewBox='0 0 360 10'] rect").length).toBeGreaterThanOrEqual(1);
    clickTelemetryAudio(dirHud, screen.getByTestId("direction-learning-audio-btn"));
    expect(spokenUtterances.at(-1)?.lang).toBe("ko-KR");
  });

  it("MyNewslettersPage 및 NewsletterComposePage는 구독·발송 준비 상태를 시청각 HUD로 브리핑한다", () => {
    useNewsletterStore.getState().subscribe("별빛작가", "reader-audit");
    const readerView = render(
      <MemoryRouter initialEntries={["/newsletter"]}>
        <MyNewslettersPage />
      </MemoryRouter>,
    );
    const readerHud = screen.getByTestId("my-newsletters-telemetry-hud");
    expect(readerHud.querySelectorAll("svg[viewBox='0 0 360 10'] rect").length).toBeGreaterThanOrEqual(1);
    clickTelemetryAudio(readerHud);
    expect(spokenUtterances.at(-1)?.lang).toBe("ko-KR");
    readerView.unmount();

    useNewsletterStore.getState().setPenName("별빛작가", "reader-audit");
    render(
      <MemoryRouter initialEntries={["/newsletter/compose"]}>
        <NewsletterComposePage />
      </MemoryRouter>,
    );
    const composeHud = screen.getByTestId("newsletter-compose-telemetry-hud");
    expect(composeHud.textContent).toContain("준비 1/3");
    clickTelemetryAudio(composeHud, screen.getByTestId("newsletter-compose-audio-btn"));
    expect(spokenUtterances.at(-1)?.text).toContain("발송 준비·수신 현황");
  });

  it("NotificationCenterPage 및 CreatorGrowthLabPage는 알림·실험 상태 분포를 SVG와 음성으로 브리핑한다", () => {
    const centerView = render(
      <MemoryRouter initialEntries={["/notifications"]}>
        <NotificationCenterPage />
      </MemoryRouter>,
    );
    const centerHud = screen.getByTestId("notification-center-telemetry-hud");
    expect(centerHud.querySelectorAll("svg[viewBox='0 0 360 10'] rect").length).toBeGreaterThanOrEqual(1);
    clickTelemetryAudio(centerHud);
    expect(spokenUtterances.at(-1)?.lang).toBe("ko-KR");
    centerView.unmount();

    render(
      <MemoryRouter initialEntries={["/creator/growth"]}>
        <CreatorGrowthLabPage />
      </MemoryRouter>,
    );
    const growthHud = screen.getByTestId("creator-growth-telemetry-hud");
    expect(growthHud.querySelectorAll("svg[viewBox='0 0 360 10'] rect").length).toBeGreaterThanOrEqual(1);
    clickTelemetryAudio(growthHud);
    expect(spokenUtterances.at(-1)?.text).toContain("성장 실험 상태 분포");
  });

  it("CompetitorComparisonPage, BrandFilmPage, IrPitchPage는 한/영 양방향 무누수 SVG·음성 HUD를 제공한다", () => {
    useI18n.getState().setLang("en");
    const compareView = render(
      <MemoryRouter initialEntries={["/compare/studio"]}>
        <CompetitorComparisonPage />
      </MemoryRouter>,
    );
    const compareHud = screen.getByTestId("competitor-comparison-telemetry-hud");
    expect(compareHud.textContent).not.toMatch(/[가-힣]/u);
    clickTelemetryAudio(compareHud);
    expect(spokenUtterances.at(-1)?.lang).toBe("en-US");
    expect(spokenUtterances.at(-1)?.text).not.toMatch(/[가-힣]/u);
    compareView.unmount();

    const filmView = render(
      <MemoryRouter initialEntries={["/brand-film"]}>
        <BrandFilmPage />
      </MemoryRouter>,
    );
    const filmHud = screen.getByTestId("brand-film-telemetry-hud");
    expect(filmHud.textContent).not.toMatch(/[가-힣]/u);
    filmView.unmount();

    render(
      <MemoryRouter initialEntries={["/ir"]}>
        <IrPitchPage />
      </MemoryRouter>,
    );
    const irHud = screen.getByTestId("ir-pitch-telemetry-hud");
    expect(irHud.textContent).not.toMatch(/[가-힣]/u);
    clickTelemetryAudio(irHud);
    expect(spokenUtterances.at(-1)?.lang).toBe("en-US");
  });

  it("MarketCartPage 및 MarketSellerPage는 마켓 수용량·활동 분포 HUD와 영문 무누수 브리핑을 제공한다", () => {
    useI18n.getState().setLang("en");
    const cartView = render(
      <MemoryRouter initialEntries={["/market/cart"]}>
        <MarketCartPage />
      </MemoryRouter>,
    );
    const cartHud = screen.getByTestId("market-cart-telemetry-hud");
    expect(cartHud.textContent).not.toMatch(/[가-힣]/u);
    clickTelemetryAudio(cartHud);
    expect(spokenUtterances.at(-1)?.lang).toBe("en-US");
    expect(spokenUtterances.at(-1)?.text).not.toMatch(/[가-힣]/u);
    cartView.unmount();

    useI18n.getState().setLang("ko");
    render(
      <MemoryRouter initialEntries={["/market/seller"]}>
        <MarketSellerPage />
      </MemoryRouter>,
    );
    const sellerHud = screen.getByTestId("market-seller-telemetry-hud");
    expect(sellerHud.querySelectorAll("svg[viewBox='0 0 360 10'] rect").length).toBeGreaterThanOrEqual(1);
    clickTelemetryAudio(sellerHud);
    expect(spokenUtterances.at(-1)?.lang).toBe("ko-KR");
  });

  it("SsoLoginCard, AuthorNoticeManager, CreatorMentorChatPanel은 신규 UI 도메인의 한/영 무누수 SVG·음성 브리핑을 제공한다", () => {
    useI18n.getState().setLang("en");
    const ssoView = render(
      <MemoryRouter>
        <SsoLoginCard />
      </MemoryRouter>,
    );
    const ssoHud = screen.getByTestId("sso-login-telemetry-hud");
    expect(ssoHud.textContent).not.toMatch(/[가-힣]/u);
    clickTelemetryAudio(ssoHud, screen.getByTestId("sso-login-telemetry-audio-btn"));
    expect(spokenUtterances.at(-1)?.lang).toBe("en-US");
    expect(spokenUtterances.at(-1)?.text).not.toMatch(/[가-힣]/u);
    ssoView.unmount();

    const noticeView = render(
      <MemoryRouter>
        <AuthorNoticeManager
          authorName="Starlight"
          actorId="reader-audit"
          works={[{ id: "w-1", title: "Moon Blade" }]}
        />
      </MemoryRouter>,
    );
    const noticeHud = screen.getByTestId("author-notices-telemetry-hud");
    expect(noticeHud.textContent).not.toMatch(/[가-힣]/u);
    clickTelemetryAudio(noticeHud, screen.getByTestId("author-notices-telemetry-audio-btn"));
    expect(spokenUtterances.at(-1)?.lang).toBe("en-US");
    expect(spokenUtterances.at(-1)?.text).not.toMatch(/[가-힣]/u);
    noticeView.unmount();

    render(
      <MemoryRouter>
        <CreatorMentorChatPanel />
      </MemoryRouter>,
    );
    const mentorHud = screen.getByTestId("creator-mentor-telemetry-hud");
    expect(mentorHud.textContent).not.toMatch(/[가-힣]/u);
    clickTelemetryAudio(mentorHud, screen.getByTestId("creator-mentor-telemetry-audio-btn"));
    expect(spokenUtterances.at(-1)?.lang).toBe("en-US");
    expect(spokenUtterances.at(-1)?.text).not.toMatch(/[가-힣]/u);
  });

  it("RecommendPage, OpenDataLabPage, AccessibilityPage, TermsPage, ProductPrinciplesPage, CharacterShaperLandingPage는 클릭 핀 고정 및 영문 무누수 HUD를 제공한다", () => {
    useI18n.getState().setLang("en");
    const recView = render(
      <MemoryRouter initialEntries={["/recommend"]}>
        <RecommendPage />
      </MemoryRouter>,
    );
    const recHud = screen.getByTestId("recommend-telemetry-hud");
    expect(recHud.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.click(recHud.querySelector("[data-segment-id='pool']")!);
    expect(screen.getByTestId("recommend-telemetry-hud-spotlight").getAttribute("data-pinned")).toBe("true");
    clickTelemetryAudio(recHud, screen.getByTestId("recommend-telemetry-audio-btn"));
    expect(spokenUtterances.at(-1)?.text).toContain("Focus Quick genre pool");
    expect(spokenUtterances.at(-1)?.text).not.toMatch(/[가-힣]/u);
    recView.unmount();

    const openDataView = render(
      <MemoryRouter initialEntries={["/research/open-data"]}>
        <OpenDataLabPage />
      </MemoryRouter>,
    );
    const openHud = screen.getByTestId("open-data-telemetry-hud");
    expect(openHud.textContent).not.toMatch(/[가-힣]/u);
    openDataView.unmount();

    const a11yView = render(
      <MemoryRouter initialEntries={["/accessibility"]}>
        <AccessibilityPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("accessibility-telemetry-hud").textContent).not.toMatch(/[가-힣]/u);
    a11yView.unmount();

    const termsView = render(
      <MemoryRouter initialEntries={["/terms"]}>
        <TermsPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("policy-telemetry-hud").textContent).not.toMatch(/[가-힣]/u);
    termsView.unmount();

    const principlesView = render(
      <MemoryRouter initialEntries={["/about/principles"]}>
        <ProductPrinciplesPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("product-principles-telemetry-hud").textContent).not.toMatch(/[가-힣]/u);
    principlesView.unmount();

    render(
      <MemoryRouter initialEntries={["/studio/assets/characters/new"]}>
        <CharacterShaperLandingPage />
      </MemoryRouter>,
    );
    const sculptHud = screen.getByTestId("character-sculpt-telemetry-hud");
    expect(sculptHud.textContent).not.toMatch(/[가-힣]/u);
    clickTelemetryAudio(sculptHud, screen.getByTestId("character-sculpt-telemetry-audio-btn"));
    expect(spokenUtterances.at(-1)?.lang).toBe("en-US");
    expect(spokenUtterances.at(-1)?.text).not.toMatch(/[가-힣]/u);
  });
});
