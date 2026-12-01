// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { EngineeringCompanionDevicesSection } from "./EngineeringCompanionDevicesSection";
import {
  COMPANION_DEVICE_MANUALS,
  COMPANION_HUB_ROUTE,
  INFRASTRUCTURE_ARCHITECTURE_ROUTE,
} from "./engineering-companion-devices-guide";

const SOURCE_FILES = [
  "apps/web/src/domains/legal/technology/engineering-companion-devices-guide.ts",
  "apps/web/src/domains/legal/technology/EngineeringCompanionDevicesSection.tsx",
] as const;

const FORBIDDEN_COPY =
  /무상\s*인프라|운영비\s*0원|\b(?:nanobanana|shaper|procreate|figma|photoshop|clip[-\s]?studio|canva|notion|plotr|creco)\b/iu;
const initialLang = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
});

function renderSection() {
  return render(
    <MemoryRouter initialEntries={["/about/technology/guides"]}>
      <EngineeringCompanionDevicesSection />
    </MemoryRouter>,
  );
}

describe("보조 디바이스 6대 연동 기술 매뉴얼 섹션", () => {
  it("6대 보조 디바이스 매뉴얼과 각 가이드 하단의 /devices · /about/technology/infrastructure 링크를 모두 렌더링한다", () => {
    renderSection();

    const cards = [...document.querySelectorAll<HTMLElement>("[data-companion-manual-card]")];
    expect(cards).toHaveLength(6);
    expect(COMPANION_DEVICE_MANUALS).toHaveLength(6);

    const expectedTitles = [
      "한손 다이얼 · 왼손 단축키패드",
      "펜 태블릿 · 액정 타블렛 · 스타일러스",
      "스마트폰 · 보조 태블릿 동반 팔레트 & 리모컨",
      "웹캠 · 모바일 카메라 실시간 VRM 표정·포즈 트래킹",
      "보조 모니터 · 듀얼 팝업 워크스페이스",
      "내 집 데스크톱 PC · 맥 홈 GPU 원격 렌더 노드 (WebRTC P2P)",
    ];
    for (const title of expectedTitles) {
      expect(screen.getByRole("heading", { level: 3, name: title })).toBeTruthy();
    }

    // 각 가이드 하단에 두 정본 바로가기 링크와 브라우저 지원 표가 존재한다.
    for (const card of cards) {
      expect(within(card).getByRole("link", { name: "멀티기기 연결 허브 열기" }).getAttribute("href")).toBe(
        COMPANION_HUB_ROUTE,
      );
      expect(within(card).getByRole("link", { name: "분산 인프라 구성도 보기" }).getAttribute("href")).toBe(
        INFRASTRUCTURE_ARCHITECTURE_ROUTE,
      );
      expect(card.querySelectorAll("table").length).toBeGreaterThanOrEqual(1);
    }

    // 6번 홈 GPU 원격 렌더 노드 매뉴얼 핵심 비교·페어링·안전핀 내용 검증
    const homeGpuCard = document.querySelector<HTMLElement>('[data-companion-manual-card="home-gpu-remote-render-node"]');
    if (!homeGpuCard) throw new Error("홈 GPU 원격 렌더 노드 카드가 필요합니다.");
    expect(homeGpuCard.textContent).toContain("Screen Wake Lock");
    expect(homeGpuCard.textContent).toContain("선택형 1클릭 경량 동반 앱");
    expect(homeGpuCard.textContent).toContain("동일 계정 원클릭");
    expect(homeGpuCard.textContent).toContain("10초 QR + 6자리 SAS");
    expect(homeGpuCard.textContent).toContain("동일 Wi-Fi 0ms LAN 직결");
    expect(homeGpuCard.textContent).toContain("로컬 WebGPU");
    expect(homeGpuCard.textContent).toContain("월 기본 크레딧 안전핀");
    expect(homeGpuCard.querySelectorAll("table")).toHaveLength(2);
  });

  it("WAI-ARIA 탭 클릭과 키보드 방향키(ArrowRight/ArrowLeft/Home/End)로 카테고리를 필터링한다", () => {
    renderSection();

    const tablist = screen.getByRole("tablist", { name: "보조 디바이스 매뉴얼 분류" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[0]?.getAttribute("tabindex")).toBe("0");
    expect(tabs[1]?.getAttribute("tabindex")).toBe("-1");

    const panel = screen.getByRole("tabpanel");
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0]?.id);
    expect(tabs[0]?.getAttribute("aria-controls")).toBe(panel.id);

    // ArrowRight -> 입력·펜·다이얼 (2종)
    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[1]);
    expect(document.querySelectorAll("[data-companion-manual-card]")).toHaveLength(2);
    expect(screen.getByRole("status").textContent).toContain("2종 표시 중 / 전체 6대");

    // End -> 홈 GPU 원격 렌더 (1종)
    fireEvent.keyDown(tabs[1]!, { key: "End" });
    expect(tabs[3]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[3]);
    expect(document.querySelectorAll("[data-companion-manual-card]")).toHaveLength(1);
    expect(document.querySelector('[data-companion-manual-card="home-gpu-remote-render-node"]')).not.toBeNull();

    // ArrowLeft -> 동반 화면·카메라 (3종)
    fireEvent.keyDown(tabs[3]!, { key: "ArrowLeft" });
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");
    expect(document.querySelectorAll("[data-companion-manual-card]")).toHaveLength(3);

    // Home -> 전체 (6종)
    fireEvent.keyDown(tabs[2]!, { key: "Home" });
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(document.querySelectorAll("[data-companion-manual-card]")).toHaveLength(6);
  });

  it("영어 모드에서는 한글이 남지 않으며 금지 문구·줄 수·도메인 경계 규칙을 지킨다", () => {
    renderSection();
    expect(document.body.textContent).not.toMatch(FORBIDDEN_COPY);

    cleanup();
    useI18n.setState({ lang: "en" });
    renderSection();
    expect(document.body.textContent).not.toMatch(/[가-힣]/u);
    expect(document.body.textContent).not.toMatch(FORBIDDEN_COPY);
    for (const element of document.querySelectorAll("[aria-label]")) {
      expect(element.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
    }

    for (const filePath of SOURCE_FILES) {
      const source = readFileSync(filePath, "utf8");
      expect(source.split(/\r?\n/u).length, `${filePath} <= 450줄`).toBeLessThanOrEqual(450);
      expect(source, `${filePath} 금지 문구`).not.toMatch(FORBIDDEN_COPY);
      expect(source, `${filePath} transition-all 금지`).not.toMatch(/transition-all|transition\s*:\s*all/u);
      expect(source, `${filePath} creator 도메인 deep-import 금지`).not.toContain("domains/creator/");
    }

    const sectionSource = readFileSync(SOURCE_FILES[1], "utf8");
    expect(sectionSource).toContain("forced-colors:");
    expect(sectionSource).toContain("motion-reduce:transition-none");
    expect(sectionSource).toContain("[word-break:keep-all]");
    expect(sectionSource).toContain("tabular-nums");
    expect(sectionSource).toContain("min-h-11");

    const guidesPageSource = readFileSync("apps/web/src/domains/legal/technology/EngineeringGuidesPage.tsx", "utf8");
    expect(guidesPageSource.split(/\r?\n/u).length).toBeLessThanOrEqual(650);
  });
});
