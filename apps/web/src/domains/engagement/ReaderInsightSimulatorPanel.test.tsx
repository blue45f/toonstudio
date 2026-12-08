// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CreatorGrowthLabPage } from "./CreatorGrowthLabPage";
import { ReaderInsightSimulatorPanel } from "./ReaderInsightSimulatorPanel";

const panelSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/engagement/ReaderInsightSimulatorPanel.tsx"),
  "utf8",
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ReaderInsightSimulatorPanel", () => {
  it("기본 로맨스 프리셋·KPI·4종 독자 페르소나·점진적 공개·직접 링크를 렌더링하고 localStorage를 쓰지 않는다", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    render(
      <MemoryRouter initialEntries={["/studio/growth"]}>
        <ReaderInsightSimulatorPanel />
      </MemoryRouter>,
    );

    const panel = screen.getByTestId("reader-insight-simulator-panel");
    expect(panel.className).toContain("[word-break:keep-all]");

    // 3종 장르 프리셋 버튼 및 터치 영역 >= 44px(min-h-11) 확인
    for (const presetId of ["romance", "daily-comedy", "fantasy-twist"]) {
      const btn = screen.getByTestId(`reader-insight-preset-${presetId}`);
      expect(btn.className).toContain("min-h-11");
    }
    expect(screen.getByTestId("reader-insight-preset-romance").getAttribute("aria-pressed")).toBe("true");

    // 3종 KPI 스트립 확인
    expect(screen.getByTestId("reader-insight-kpi-hook").textContent).toContain("/100");
    expect(screen.getByTestId("reader-insight-kpi-completion").textContent).toContain("%");
    expect(screen.getByTestId("reader-insight-kpi-eyeflow").textContent).toContain("/100");

    // 4종 독자 페르소나 예상 베스트 댓글 확인
    const personaList = screen.getByTestId("reader-insight-persona-list");
    expect(personaList.textContent).toContain("로맨스 정주행 독자");
    expect(personaList.textContent).toContain("액션 전개 중시 독자");
    expect(personaList.textContent).toContain("일상툰 공감사냥꾼");
    expect(personaList.textContent).toContain("판타지 설정 덕후");

    // 점진적 공개(<details>) 기본 접힘 및 직접 링크 확인
    const aiPackDetails = screen.getByTestId("reader-insight-ai-pack-details") as HTMLDetailsElement;
    expect(aiPackDetails.open).toBe(false);

    const easyComicLink = screen.getByTestId("reader-insight-link-easy-comic");
    expect(easyComicLink.getAttribute("href")).toBe("/studio/easy-comic");
    expect(easyComicLink.className).toContain("min-h-11");

    const promoLink = screen.getByTestId("reader-insight-link-promo");
    expect(promoLink.getAttribute("href")).toBe("/showcase/promo");
    expect(promoLink.className).toContain("min-h-11");

    const aiLabLink = screen.getByTestId("reader-insight-link-ai-lab");
    expect(aiLabLink.getAttribute("href")).toBe("/studio/ai-lab");

    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("3종 장르 프리셋 전환 및 채팅 대본 직접 편집 시 컷 호흡과 유지율이 실시간 갱신된다", () => {
    render(
      <MemoryRouter initialEntries={["/studio/growth"]}>
        <ReaderInsightSimulatorPanel />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("reader-insight-preset-daily-comedy"));
    expect(screen.getByTestId("reader-insight-preset-daily-comedy").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("reader-insight-dropoff-flag-3")).toBeTruthy();

    fireEvent.click(screen.getByTestId("reader-insight-preset-fantasy-twist"));
    expect(screen.getByTestId("reader-insight-cut-5").textContent).toContain("1120px");
    expect(screen.getByTestId("reader-insight-cut-5").textContent).toContain("260px");

    const textarea = screen.getByTestId("reader-insight-chat-input") as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: { value: "지수: 오늘 진짜 지각이다!!\n민호: 조심해, 모퉁이!" },
    });

    expect(screen.getByTestId("reader-insight-cut-1").textContent).toContain("640px");
    expect(screen.getByTestId("reader-insight-cut-1").textContent).toContain("120px");
    expect(screen.getByTestId("reader-insight-cut-2").textContent).toContain("우측 화자");
  });

  it("개선안 자동 반영 버튼이 이탈 주의 컷을 해소하고 상태 안내를 노출한다", () => {
    render(
      <MemoryRouter initialEntries={["/studio/growth"]}>
        <ReaderInsightSimulatorPanel />
      </MemoryRouter>,
    );

    // 로맨스 기본 프리셋은 4컷 대사가 65자를 넘어 이탈 주의 플래그가 뜬다
    expect(screen.getByTestId("reader-insight-dropoff-flag-4")).toBeTruthy();

    const autoApplyBtn = screen.getByTestId("reader-insight-auto-apply-btn") as HTMLButtonElement;
    expect(autoApplyBtn.className).toContain("min-h-11");
    expect(autoApplyBtn.disabled).toBe(false);

    fireEvent.click(autoApplyBtn);

    const status = screen.getByTestId("reader-insight-status");
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent).toContain("65자 초과 대사");
    expect(status.textContent).toContain("클리프행어 강조");
    expect(autoApplyBtn.disabled).toBe(true);
  });

  it("AI 랩 프롬프트 팩 복사와 빈 입력 안전 안내를 처리한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(
      <MemoryRouter initialEntries={["/studio/growth"]}>
        <ReaderInsightSimulatorPanel />
      </MemoryRouter>,
    );

    const details = screen.getByTestId("reader-insight-ai-pack-details") as HTMLDetailsElement;
    details.open = true;
    expect(screen.getByTestId("reader-insight-prompt-preview").textContent).toContain(
      "ToonStudio 독자 반응 심층 검증 프롬프트",
    );

    fireEvent.click(screen.getByTestId("reader-insight-copy-pack-btn"));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("reader-insight-copy-pack-btn").textContent).toContain(
        "프롬프트 팩 복사 완료",
      );
    });

    const textarea = screen.getByTestId("reader-insight-chat-input") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "" } });
    expect(screen.getByText(/한 줄 이상 입력하면/u)).toBeTruthy();
  });

  it("/studio/growth(CreatorGrowthLabPage)에 통합되어 기존 페이지 기능과 함께 렌더링된다", () => {
    render(
      <MemoryRouter initialEntries={["/studio/growth"]}>
        <CreatorGrowthLabPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "성장 실험과 독자 전환 흐름" })).toBeTruthy();
    expect(screen.getByTestId("reader-insight-simulator-panel")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "채팅 대본 호흡 · 독자 반응 시뮬레이터" })).toBeTruthy();
  });

  it("Calm Atelier 표면 클래스·스냅 레일·썸네일 안전 폴백을 적용하고 Sparkles를 제거한다", () => {
    expect(panelSource).not.toMatch(/\bSparkles\b/u);
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/growth"]}>
        <ReaderInsightSimulatorPanel />
      </MemoryRouter>,
    );
    const panel = screen.getByTestId("reader-insight-simulator-panel");
    expect(panel.className).toContain("atelier-surface-card");
    expect(panel.className).toContain("ink-frame");
    expect(panel.getAttribute("data-ink")).toBe("panel");
    expect(panel.querySelector(".fx-swipe-snap-rail")).not.toBeNull();

    const img = container.querySelector<HTMLImageElement>('img[src="/images/onboarding-taste-spectrum.webp"]');
    expect(img).not.toBeNull();
    expect(img?.getAttribute("width")).toBe("176");
    expect(img?.getAttribute("height")).toBe("99");
    expect(img?.getAttribute("decoding")).toBe("async");

    fireEvent.error(img!);
    expect(img?.style.display).toBe("none");
  });
});
