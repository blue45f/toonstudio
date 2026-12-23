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

describe("보조 기기 안내", () => {
  it("지금 되는 네 가지만 싣고, 카드마다 보조 기기 페이지와 키보드로 넘기는 표를 둔다", () => {
    renderSection();

    expect(screen.getByRole("heading", { level: 2, name: "보조 기기 연결" })).toBeTruthy();

    const cards = [...document.querySelectorAll<HTMLElement>("[data-companion-manual-card]")];
    expect(COMPANION_DEVICE_MANUALS).toHaveLength(4);
    expect(cards).toHaveLength(4);
    for (const { title } of COMPANION_DEVICE_MANUALS) {
      expect(screen.getByRole("heading", { level: 3, name: title.ko })).toBeTruthy();
    }

    for (const card of cards) {
      expect(within(card).getByRole("link", { name: "보조 기기 페이지 열기" }).getAttribute("href")).toBe(
        COMPANION_HUB_ROUTE,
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

    const penManual = COMPANION_DEVICE_MANUALS.find((manual) => manual.id === "pen-tablet-stylus");
    const macSafariSupport = penManual?.browserSupport.find((entry) => entry.browser.ko === "Safari (macOS)");
    expect(macSafariSupport?.level).toBe("partial");
    expect(document.body.textContent).not.toMatch(UNQUALIFIED_GUARANTEE_COPY);
  });

  it("없는 기능의 설정 방법을 싣지 않고, 다른 기기에서는 조작할 수 없다고 알린다", () => {
    renderSection();
    const text = document.body.textContent ?? "";
    expect(text).toContain("휴대폰이나 스마트워치로 다른 기기의 편집기를 조작하는 기능은 아직 없습니다");
    expect(text).toContain("같은 기기의 같은 브라우저에서 연 창끼리만 이어집니다");
    expect(text).not.toMatch(/QR|페어링|SAS|E-Ink|원격 렌더|Face-Lock|워치 크라운/u);
  });

  it("WAI-ARIA 탭 aria-controls·roving tabIndex·수정키 가드(P2 #6)·비-live 패널을 지킨다", () => {
    renderSection();

    const tablist = screen.getByRole("tablist", { name: "보조 기기 안내 분류" });
    const tabs = within(tablist).getAllByRole("tab");
    const panel = screen.getByRole("tabpanel");
    expect(tabs).toHaveLength(3);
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

    // ArrowRight -> 입력 기기 (2종)
    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[0]?.getAttribute("tabindex")).toBe("-1");
    expect(tabs[1]?.getAttribute("tabindex")).toBe("0");
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[1]?.id);
    expect(document.activeElement).toBe(tabs[1]);
    expect(document.querySelectorAll("[data-companion-manual-card]")).toHaveLength(2);
    expect(screen.getByRole("status").textContent).toContain("전체 4종 가운데 2종 표시");

    // End -> 보조 화면·카메라 (2종), ArrowLeft -> 입력 기기, Home -> 전체
    fireEvent.keyDown(tabs[1]!, { key: "End" });
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[2]);
    expect(document.querySelectorAll("[data-companion-manual-card]")).toHaveLength(2);
    fireEvent.keyDown(tabs[2]!, { key: "ArrowLeft" });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tabs[1]!, { key: "Home" });
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(document.querySelectorAll("[data-companion-manual-card]")).toHaveLength(4);
  });

  it("영어 모드·forced-colors 포커스(P1 #1)·모션 감소(P2 #5)·라우트 상수 일치(P2 #9)·경계 규칙을 지킨다", () => {
    renderSection();
    expect(document.body.textContent).not.toMatch(FORBIDDEN_COPY);

    cleanup();
    useI18n.setState({ lang: "en" });
    renderSection();
    expect(screen.getByRole("heading", { level: 2, name: "Companion devices" })).toBeTruthy();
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

    // 홈이 이 경로 상수를 따로 복제해 두던 파일(home-identity-proof-data.ts)은 홈 개편으로 없어졌다.
    // 이제 정본은 이 도메인 하나뿐이라, 두 사본이 같은지 보던 검사는 필요 없다.

    const guidesPageSource = readFileSync("apps/web/src/domains/legal/technology/EngineeringGuidesPage.tsx", "utf8");
    expect(guidesPageSource.split(/\r?\n/u).length).toBeLessThanOrEqual(650);
  });
});
