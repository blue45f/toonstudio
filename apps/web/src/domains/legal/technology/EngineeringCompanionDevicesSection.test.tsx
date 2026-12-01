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
  /무상\s*인프라|운영비\s*0원|\b(?:nanobanana|shaper|procreate|figma|photoshop|clip[-\s]?studio|canva|notion|plotr|creco)\b/iu; // naming-hygiene-allow-test
const UNQUALIFIED_GUARANTEE_COPY =
  /10초\s*이내\s*페어링\s*완료|within 10 seconds|절대\s*업로드하지|표시등이\s*남지\s*않도록\s*보장/u;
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
  it("6대 보조 디바이스 매뉴얼·키보드 스크롤 가능 표·정직한 Safari/TTL 사실·정본 링크를 렌더링한다", () => {
    renderSection();

    expect(screen.getByText("보조 디바이스 연동 매뉴얼")).toBeTruthy();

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

    // 각 가이드 하단 정본 링크 + 키보드 접근 가능한 스크롤 표 래퍼 검증(P2 #7)
    for (const card of cards) {
      expect(within(card).getByRole("link", { name: "멀티기기 연결 허브 열기" }).getAttribute("href")).toBe(
        COMPANION_HUB_ROUTE,
      );
      expect(within(card).getByRole("link", { name: "분산 인프라 구성도 보기" }).getAttribute("href")).toBe(
        INFRASTRUCTURE_ARCHITECTURE_ROUTE,
      );
      const tables = [...card.querySelectorAll("table")];
      expect(tables.length).toBeGreaterThanOrEqual(1);
      for (const table of tables) {
        const caption = table.querySelector("caption")?.textContent?.trim() ?? "";
        expect(caption.length).toBeGreaterThan(0);
        const scrollRegion = table.parentElement;
        expect(scrollRegion?.getAttribute("role")).toBe("region");
        expect(scrollRegion?.getAttribute("tabindex")).toBe("0");
        expect(scrollRegion?.getAttribute("aria-label")).toBe(caption);
      }
    }

    // P1 #3: macOS Safari 펜 입력 partial 하향 · 30초 TTL 정합 · 보증 문구 제거
    const penManual = COMPANION_DEVICE_MANUALS.find((manual) => manual.id === "pen-tablet-stylus");
    const macSafariSupport = penManual?.browserSupport.find((entry) => entry.browser.ko === "Safari (macOS)");
    expect(macSafariSupport?.level).toBe("partial");
    expect(document.body.textContent).toContain("30초 TTL");
    expect(document.body.textContent).not.toMatch(UNQUALIFIED_GUARANTEE_COPY);

    // P2 #10: ASCII ">=" 대신 "82% 이상" 표기, HomeNodeDetailBlocks 단계·순위 번호 명시 렌더링
    const dualMonitorCard = document.querySelector<HTMLElement>('[data-companion-manual-card="dual-monitor-popup-workspace"]');
    expect(dualMonitorCard?.textContent).toContain("82% 이상");
    expect(dualMonitorCard?.textContent).not.toContain(">=");

    const homeGpuCard = document.querySelector<HTMLElement>('[data-companion-manual-card="home-gpu-remote-render-node"]');
    if (!homeGpuCard) throw new Error("홈 GPU 원격 렌더 노드 카드가 필요합니다.");
    expect(homeGpuCard.textContent).toContain("Screen Wake Lock");
    expect(homeGpuCard.textContent).toContain("선택형 1클릭 경량 동반 앱");
    expect(homeGpuCard.textContent).toContain("1단계");
    expect(homeGpuCard.textContent).toContain("2단계");
    expect(homeGpuCard.textContent).toContain("3단계");
    expect(homeGpuCard.textContent).toContain("1순위");
    expect(homeGpuCard.textContent).toContain("2순위");
    expect(homeGpuCard.textContent).toContain("3순위");
    expect(homeGpuCard.textContent).toContain("동일 계정 원클릭");
    expect(homeGpuCard.textContent).toContain("약 10초 QR + 6자리 SAS");
    expect(homeGpuCard.textContent).toContain("동일 Wi-Fi 저지연 LAN 직결");
    expect(homeGpuCard.textContent).toContain("로컬 WebGPU");
    expect(homeGpuCard.textContent).toContain("월 기본 크레딧 안전핀");
    expect(homeGpuCard.querySelectorAll("table")).toHaveLength(2);
  });

  it("WAI-ARIA 탭 aria-controls·roving tabIndex·수정키 가드(P2 #6)·비-live 패널을 지킨다", () => {
    renderSection();

    const tablist = screen.getByRole("tablist", { name: "보조 디바이스 매뉴얼 분류" });
    const tabs = within(tablist).getAllByRole("tab");
    const panel = screen.getByRole("tabpanel");
    expect(tabs).toHaveLength(4);
    expect(panel.getAttribute("tabindex")).toBe("0");
    expect(panel.getAttribute("aria-live")).toBeNull();
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0]?.id);

    // 모든 탭의 aria-controls가 실제 panel.id를 가리키고 roving tabIndex를 지킨다.
    for (const [index, tab] of tabs.entries()) {
      expect(tab.getAttribute("aria-controls")).toBe(panel.id);
      expect(tab.getAttribute("tabindex")).toBe(index === 0 ? "0" : "-1");
      expect(tab.getAttribute("aria-selected")).toBe(index === 0 ? "true" : "false");
    }

    // 수정키(Alt/Ctrl/Meta/Shift) 조합은 브라우저 단축키를 가로채지 않는다(P2 #6).
    for (const modifier of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
      const notPrevented = fireEvent.keyDown(tabs[0]!, { key: "ArrowRight", ...modifier });
      expect(notPrevented).toBe(true);
      expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    }

    // ArrowRight -> 입력·펜·다이얼 (2종)
    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[0]?.getAttribute("tabindex")).toBe("-1");
    expect(tabs[1]?.getAttribute("tabindex")).toBe("0");
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[1]?.id);
    expect(document.activeElement).toBe(tabs[1]);
    expect(document.querySelectorAll("[data-companion-manual-card]")).toHaveLength(2);
    expect(screen.getByRole("status").textContent).toContain("2종 표시 중 / 전체 6대");

    // End -> 홈 GPU 원격 렌더 (1종)
    fireEvent.keyDown(tabs[1]!, { key: "End" });
    expect(tabs[3]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[3]);
    expect(document.querySelectorAll("[data-companion-manual-card]")).toHaveLength(1);

    // ArrowLeft -> 동반 화면·카메라 (3종)
    fireEvent.keyDown(tabs[3]!, { key: "ArrowLeft" });
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");
    expect(document.querySelectorAll("[data-companion-manual-card]")).toHaveLength(3);

    // Home -> 전체 (6종)
    fireEvent.keyDown(tabs[2]!, { key: "Home" });
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(document.querySelectorAll("[data-companion-manual-card]")).toHaveLength(6);
  });

  it("영어 모드·forced-colors 포커스(P1 #1)·모션 감소(P2 #5)·라우트 상수 일치(P2 #9)·경계 규칙을 지킨다", () => {
    renderSection();
    expect(document.body.textContent).not.toMatch(FORBIDDEN_COPY);

    cleanup();
    useI18n.setState({ lang: "en" });
    renderSection();
    expect(screen.getByText("COMPANION DEVICES MANUAL")).toBeTruthy();
    expect(document.body.textContent).toContain("≥ 82%");
    expect(document.body.textContent).not.toContain(">=");
    expect(document.body.textContent).not.toMatch(/[가-힣]/u);
    expect(document.body.textContent).not.toMatch(FORBIDDEN_COPY);
    expect(document.body.textContent).not.toMatch(UNQUALIFIED_GUARANTEE_COPY);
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
    expect(sectionSource).toContain("forced-colors:focus-visible:outline");
    expect(sectionSource).toContain("forced-colors:focus-visible:outline-2");
    expect(sectionSource).toContain("forced-colors:focus-visible:outline-[Highlight]");
    expect(sectionSource).toContain("motion-reduce:transition-none");
    expect(sectionSource).toContain("motion-reduce:active:scale-100");
    expect(sectionSource).toContain("[word-break:keep-all]");
    expect(sectionSource).toContain("tabular-nums");
    expect(sectionSource).toContain("min-h-11");

    // P2 #9: legal과 marketing의 정본 라우트 상수가 동일 경로를 가리킨다.
    const marketingDataSource = readFileSync(
      "apps/web/src/domains/marketing/home-identity-proof/home-identity-proof-data.ts",
      "utf8",
    );
    expect(marketingDataSource).toContain(`COMPANION_DEVICES_ROUTE = "${COMPANION_HUB_ROUTE}"`);
    expect(marketingDataSource).toContain(`INFRASTRUCTURE_ARCHITECTURE_ROUTE = "${INFRASTRUCTURE_ARCHITECTURE_ROUTE}"`);
    expect(marketingDataSource).toContain('COMPANION_DEVICES_MANUAL_ROUTE = "/about/technology/guides#companion-devices"');

    const guidesPageSource = readFileSync("apps/web/src/domains/legal/technology/EngineeringGuidesPage.tsx", "utf8");
    expect(guidesPageSource.split(/\r?\n/u).length).toBeLessThanOrEqual(650);
  });
});
