// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AiSettingsPage } from "@/domains/account/AiSettingsPage";
import { EducationHubPage } from "@/domains/creator-ecosystem/EducationHubPage";
import { FandomCosplayPage } from "@/domains/creator-ecosystem/FandomCosplayPage";
import { WatchCompanionPage } from "@/domains/devices/WatchCompanionPage";
import { NotificationSettingsPage } from "@/domains/engagement/NotificationSettingsPage";
import { DirectionLearningPage } from "@/domains/learn/direction/DirectionLearningPage";
import { LearningContractChecklistPage } from "@/domains/learn/LearningContractChecklistPage";
import { BenchmarkBrushesPage } from "@/domains/legal/technology/benchmarks/BenchmarkDetailPage";
import { BenchmarkHubPage } from "@/domains/legal/technology/benchmarks/BenchmarkHubPage";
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
    fireEvent.click(btn);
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
    fireEvent.click(screen.getByTestId("benchmark-detail-audio-btn"));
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
    fireEvent.click(btn);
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
    fireEvent.click(screen.getByTestId("fandom-cosplay-audio-btn"));
    expect(spokenUtterances.at(-1)?.text).toContain("팬덤 동의·크레딧 기준 현황");
    fandomView.unmount();

    render(
      <MemoryRouter initialEntries={["/ecosystem/education"]}>
        <EducationHubPage />
      </MemoryRouter>,
    );
    const eduHud = screen.getByTestId("education-hub-telemetry-hud");
    expect(eduHud.textContent).toContain("4개 기관");
    fireEvent.click(screen.getByRole("button", { name: "대학 · 학과" }));
    expect(eduHud.textContent).toContain("1개 기관");
    fireEvent.click(screen.getByTestId("education-hub-audio-btn"));
    expect(spokenUtterances.at(-1)?.lang).toBe("ko-KR");
  });

  it("NotificationSettingsPage 및 AiSettingsPage는 설정 상태 분포를 시각화하고 음성 브리핑한다", () => {
    const notifView = render(
      <MemoryRouter initialEntries={["/settings/notifications"]}>
        <NotificationSettingsPage />
      </MemoryRouter>,
    );

    const hud = screen.getByTestId("notification-settings-telemetry-hud");
    expect(hud.querySelectorAll("svg[viewBox='0 0 360 10'] rect").length).toBe(2);
    fireEvent.click(screen.getByTestId("notification-preset-mute-all"));
    expect(hud.querySelectorAll("svg[viewBox='0 0 360 10'] rect").length).toBe(1);
    fireEvent.click(within(hud).getByRole("button"));
    expect(spokenUtterances.at(-1)?.lang).toBe("ko-KR");
    notifView.unmount();

    render(
      <MemoryRouter initialEntries={["/settings/ai?section=assist"]}>
        <AiSettingsPage />
      </MemoryRouter>,
    );
    const aiHud = screen.getByTestId("ai-settings-telemetry-hud");
    expect(aiHud.textContent).toContain("어시스턴트");
    fireEvent.click(screen.getByTestId("ai-settings-audio-btn"));
    expect(spokenUtterances.at(-1)?.text).toContain("AI 설정 구역 현황");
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
    fireEvent.click(screen.getByTestId("contract-checklist-audio-btn"));
    expect(spokenUtterances.at(-1)?.text).toContain("60%");
    contractView.unmount();

    render(
      <MemoryRouter initialEntries={["/learn/direction"]}>
        <DirectionLearningPage />
      </MemoryRouter>,
    );
    const dirHud = screen.getByTestId("direction-learning-telemetry-hud");
    expect(dirHud.querySelectorAll("svg[viewBox='0 0 360 10'] rect").length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByTestId("direction-learning-audio-btn"));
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
    fireEvent.click(within(readerHud).getByRole("button"));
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
    fireEvent.click(screen.getByTestId("newsletter-compose-audio-btn"));
    expect(spokenUtterances.at(-1)?.text).toContain("발송 준비·수신 현황");
  });
});
