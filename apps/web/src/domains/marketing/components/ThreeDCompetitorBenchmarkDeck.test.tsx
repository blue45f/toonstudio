// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ThreeDCompetitorBenchmarkDeck } from "./ThreeDCompetitorBenchmarkDeck";
import {
  THREE_D_BENCHMARK_AXES,
  THREE_D_BENCHMARK_HUB_LINKS,
  THREE_D_BENCHMARK_SNAPSHOT_DATE,
  THREE_D_COMPARE_PRESETS,
  THREE_D_INTERNALIZATION_TAKEAWAYS,
  THREE_D_SERVICE_CATEGORIES,
  computePeerAxisLeaders,
  deriveOfficialHostname,
  toggleServiceSelection,
} from "./three-d-competitor-benchmark-data";
import {
  THREE_D_BENCHMARK_SERVICES,
  THREE_D_VALID_SERVICE_IDS,
  getThreeDServiceById,
} from "./three-d-competitor-profiles-data";

import { ThreeDToolsBenchmarkPage } from "@/domains/showcase/public/three-d-tools-benchmark";
import { isPublicCreativeRoute } from "@/shared/components/site-public-routes";
import { resolveSeoRoutePolicy } from "@/shared/lib/seo-route-policy";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../..");
const HANGUL_RE = /[ㄱ-ㆎ가-힣]/u;

const REQUIRED_SERVICE_IDS = [
  "tooning-plus",
  "csp-3d",
  "character-sculpt-app",
  "vroid-studio",
  "abler",
  "snaptoon",
  "toonit",
  "magic-poser",
  "easy-poser",
  "poseit",
  "designdoll",
  "daz-cc",
  "tripo-studio",
  "meshy",
  "rodin-spline",
  "blender-gp3",
  "sketchup-acon3d",
  "shapr3d",
  "toonstudio",
] as const;

afterEach(() => {
  cleanup();
});

describe("3D 전용 서비스 상호 비교 데이터 무결성 · 네이밍·탈-AI 가드", () => {
  it("19개 3D 서비스, 10개 비교 축, 5개 프리셋, 6개 내재화 인사이트와 실존 코드 경로를 검증한다", () => {
    expect(THREE_D_BENCHMARK_SNAPSHOT_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    expect(THREE_D_BENCHMARK_SERVICES).toHaveLength(19);
    expect(THREE_D_BENCHMARK_AXES).toHaveLength(10);
    expect(THREE_D_SERVICE_CATEGORIES).toHaveLength(5);
    expect(THREE_D_COMPARE_PRESETS).toHaveLength(5);
    expect(THREE_D_INTERNALIZATION_TAKEAWAYS).toHaveLength(6);

    // 기본 추천 프리셋 1·2번 구성 검증 (웹툰 3D 보조 핵심 전면 배치)
    expect(THREE_D_COMPARE_PRESETS[0].serviceIds).toEqual([
      "tooning-plus",
      "csp-3d",
      "character-sculpt-app",
      "vroid-studio",
    ]);
    expect(THREE_D_COMPARE_PRESETS[1].serviceIds).toEqual([
      "abler",
      "snaptoon",
      "toonit",
      "csp-3d",
    ]);

    const seenIds = new Set<string>();
    for (const service of THREE_D_BENCHMARK_SERVICES) {
      expect(seenIds.has(service.id), `duplicate id: ${service.id}`).toBe(false);
      seenIds.add(service.id);
      expect(service.officialUrl).toMatch(/^https:\/\//u);
      expect(service.officialDomain).toBe(deriveOfficialHostname(service.officialUrl));
      expect(service.officialDomain).not.toContain("/");

      // 영문 로케일에 한글 누출 금지
      for (const text of [
        service.role,
        service.platforms,
        service.pricingModel,
        service.keyStrengths,
        service.honestTradeoffs,
        service.bestPairedWith,
      ]) {
        expect(text.ko.trim().length, service.id).toBeGreaterThan(0);
        expect(HANGUL_RE.test(text.en), `${service.id}: ${text.en}`).toBe(false);
      }

      for (const axis of THREE_D_BENCHMARK_AXES) {
        const cell = service.axes[axis.id];
        expect(cell, `${service.id}:${axis.id}`).toBeDefined();
        expect(cell.score).toBeGreaterThanOrEqual(0);
        expect(cell.score).toBeLessThanOrEqual(5);
        expect(cell.note.ko.trim().length, `${service.id}:${axis.id}`).toBeGreaterThan(0);
        expect(HANGUL_RE.test(cell.note.en), `${service.id}:${axis.id}`).toBe(false);
      }
    }

    for (const id of REQUIRED_SERVICE_IDS) {
      expect(seenIds.has(id), `missing required service: ${id}`).toBe(true);
    }

    for (const preset of THREE_D_COMPARE_PRESETS) {
      expect(preset.serviceIds.length).toBeGreaterThanOrEqual(2);
      expect(preset.serviceIds.length).toBeLessThanOrEqual(4);
      for (const id of preset.serviceIds) {
        expect(THREE_D_VALID_SERVICE_IDS.has(id), `${preset.id}:${id}`).toBe(true);
      }
    }

    // ToonStudio 정직한 Current/Target 분리 및 오프라인 내부 에셋 공장 원칙 + 실존 파일 확인
    const toonStudio = getThreeDServiceById("toonstudio");
    expect(toonStudio?.currentVsTarget).toBeDefined();
    expect(toonStudio?.currentVsTarget?.internalFactoryPrinciple.ko).toContain("내부 3D 에셋 공장");
    expect(toonStudio?.currentVsTarget?.internalFactoryPrinciple.ko).toContain("0원");
    for (const relPath of toonStudio?.currentVsTarget?.evidencePaths ?? []) {
      expect(existsSync(path.join(REPO_ROOT, relPath)), relPath).toBe(true);
    }

    for (const takeaway of THREE_D_INTERNALIZATION_TAKEAWAYS) {
      expect(takeaway.evidencePaths.length).toBeGreaterThan(0);
      for (const relPath of takeaway.evidencePaths) {
        expect(existsSync(path.join(REPO_ROOT, relPath)), relPath).toBe(true);
      }
      expect(HANGUL_RE.test(takeaway.title.en), takeaway.id).toBe(false);
      expect(HANGUL_RE.test(takeaway.peerMechanism.en), takeaway.id).toBe(false);
      expect(HANGUL_RE.test(takeaway.currentStatus.en), takeaway.id).toBe(false);
      expect(HANGUL_RE.test(takeaway.targetUpgrade.en), takeaway.id).toBe(false);
    }
  });

  it("신규 3D 벤치마크 소스 파일들이 750줄 이하, 금지 상표·AI-슬롭·any 0건을 준수한다", () => {
    const newFiles = [
      "apps/web/src/domains/marketing/components/three-d-competitor-benchmark.css",
      "apps/web/src/domains/marketing/components/three-d-competitor-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/three-d-competitor-profiles-core.ts",
      "apps/web/src/domains/marketing/components/three-d-competitor-profiles-extended.ts",
      "apps/web/src/domains/marketing/components/three-d-competitor-profiles-data.ts",
      "apps/web/src/domains/marketing/components/ThreeDCompetitorChartSection.tsx",
      "apps/web/src/domains/marketing/components/ThreeDCompetitorBenchmarkDeck.tsx",
      "apps/web/src/domains/marketing/public/three-d-competitor-benchmark.ts",
      "apps/web/src/domains/showcase/ThreeDToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/public/three-d-tools-benchmark.ts",
    ] as const;

    for (const relPath of newFiles) {
      const source = readFileSync(path.join(REPO_ROOT, relPath), "utf8");
      expect(source.split("\n").length, relPath).toBeLessThanOrEqual(750);
      expect(source, relPath).not.toMatch(/:\s*any\b/u);
      expect(source, relPath).not.toMatch(/3D\s*셰이퍼|나노\s*바나나|nano[-_]?banana/iu); // naming-hygiene-allow-test
      expect(source, relPath).not.toMatch(
        /Sparkles?|✨|bg-clip-text|transition-all|backdrop-blur|from-purple|via-violet|blur-3xl|motion-reduce:transform-none|극대화|압도적|혁신적|원활한\s+워크플로우|가능하게\s+합니다|경험을\s+제공합니다|차세대|초격차|독보적|패러다임/u,
      );
    }
  });

  it("2~4 슬롯 선택 토글과 축별 우위 판정이 결정론적으로 동작한다", () => {
    const minGuard = toggleServiceSelection(["tooning-plus", "csp-3d"], "csp-3d", THREE_D_VALID_SERVICE_IDS);
    expect(minGuard.event).toBe("min-locked");
    expect(minGuard.nextIds).toEqual(["tooning-plus", "csp-3d"]);

    const added = toggleServiceSelection(["tooning-plus", "csp-3d"], "abler", THREE_D_VALID_SERVICE_IDS);
    expect(added.event).toBe("added");
    expect(added.nextIds).toEqual(["tooning-plus", "csp-3d", "abler"]);

    const replaced = toggleServiceSelection(
      ["tooning-plus", "csp-3d", "character-sculpt-app", "vroid-studio"],
      "snaptoon",
      THREE_D_VALID_SERVICE_IDS,
    );
    expect(replaced.event).toBe("replaced-oldest");
    expect(replaced.replacedId).toBe("tooning-plus");
    expect(replaced.nextIds).toEqual(["csp-3d", "character-sculpt-app", "vroid-studio", "snaptoon"]);

    const leaders = computePeerAxisLeaders([
      getThreeDServiceById("abler")!,
      getThreeDServiceById("vroid-studio")!,
    ]);
    expect(leaders.bgSkp).toEqual(["abler"]);
    expect(leaders.characterVrm).toEqual(["vroid-studio"]);
  });
});

describe("ThreeDCompetitorBenchmarkDeck & ThreeDToolsBenchmarkPage — 상호 비교 인터랙션·접근성·로케일", () => {
  it("기본 프리셋 1(Tooning Plus vs CSP 3D vs 3D Shaper vs VRoid)을 렌더하고 프리셋 전환·개별 추가/제거·검색 초기화를 처리한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/3d-benchmarks"]}>
        <ThreeDCompetitorBenchmarkDeck locale="ko" currentPath="/about/technology/3d-benchmarks" />
      </MemoryRouter>,
    );

    // 상단 기술 벤치마크 허브 내비게이션 활성 표시
    expect(screen.getByTestId("three-d-hub-link-hub-3d-peers").getAttribute("aria-current")).toBe("page");
    expect(THREE_D_BENCHMARK_HUB_LINKS.length).toBeGreaterThanOrEqual(5);

    // 기본 프리셋 1번 4개 슬롯 활성화
    expect(screen.getByTestId("three-d-active-slot-tooning-plus")).toBeTruthy();
    expect(screen.getByTestId("three-d-active-slot-csp-3d")).toBeTruthy();
    expect(screen.getByTestId("three-d-active-slot-character-sculpt-app")).toBeTruthy();
    expect(screen.getByTestId("three-d-active-slot-vroid-studio")).toBeTruthy();

    // SVG 접근성 (<title>, <desc>, aria-describedby -> 10개 축 sr-only 목록)
    const svg = screen.getByTestId("three-d-peer-comparison-svg");
    expect(svg.getAttribute("role")).toBe("img");
    const describedBy = svg.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)?.querySelectorAll("li")).toHaveLength(10);

    // 프리셋 2번(ABLER vs Snaptoon vs Toonit vs CSP 3D) 전환
    fireEvent.click(screen.getByTestId("three-d-preset-bg-render-lt-four"));
    expect(screen.getByTestId("three-d-active-slot-abler")).toBeTruthy();
    expect(screen.getByTestId("three-d-active-slot-snaptoon")).toBeTruthy();
    expect(screen.getByTestId("three-d-active-slot-toonit")).toBeTruthy();
    expect(screen.getByTestId("three-d-active-slot-csp-3d")).toBeTruthy();

    // 슬롯 1개 제거 후(3개) 다시 1개 제거(2개) -> 2개에서는 제거 버튼 비활성화 확인
    fireEvent.click(screen.getByTestId("three-d-remove-slot-toonit"));
    fireEvent.click(screen.getByTestId("three-d-remove-slot-csp-3d"));
    expect(screen.getByTestId("three-d-remove-slot-abler").hasAttribute("disabled")).toBe(true);

    // 카탈로그에서 DesignDoll 직접 추가 -> 3개 활성화
    fireEvent.click(screen.getByTestId("three-d-toggle-compare-designdoll"));
    expect(screen.getByTestId("three-d-active-slot-designdoll")).toBeTruthy();
    expect(screen.getByTestId("three-d-compare-live-status").textContent).toContain("DesignDoll");

    // 카테고리 필터 + 빈 검색어 -> 필터 초기화 시 첫 카테고리 버튼 포커스 복구
    fireEvent.click(screen.getByTestId("three-d-category-ai-3d-factory"));
    expect(screen.getByTestId("three-d-catalog-status").textContent).toContain("3개");

    const searchInput = screen.getByTestId("three-d-search-input");
    fireEvent.change(searchInput, { target: { value: "없는서비스키워드xyz" } });
    expect(screen.getByTestId("three-d-empty-state")).toBeTruthy();

    fireEvent.click(screen.getByTestId("three-d-reset-filters"));
    expect(document.activeElement).toBe(screen.getByTestId("three-d-category-all"));
    expect(screen.getByTestId("three-d-catalog-status").textContent).toContain("19개");

    // <dl> > div 첫 자식은 <dt>, 모든 button/a[href]는 min-h-11
    for (const dlItem of container.querySelectorAll("dl > div")) {
      expect(dlItem.firstElementChild?.tagName).toBe("DT");
    }
    for (const control of container.querySelectorAll("button, a[href]")) {
      expect(control.className, control.textContent ?? "control").toContain("min-h-11");
    }

    // 외부 공식 링크 보안 속성 및 새 창 힌트
    const tooningLink = screen.getByTestId("three-d-official-link-tooning-plus");
    expect(tooningLink.getAttribute("rel")).toBe("noopener noreferrer");
    expect(tooningLink.getAttribute("target")).toBe("_blank");
    expect(tooningLink.textContent).toContain("새 탭에서 열림");

    // 내부 에셋 공장 정직 배너 & TOP 6 인사이트 렌더 확인
    expect(screen.getByTestId("three-d-factory-honesty-banner").textContent).toContain("오프라인 배치");
    expect(screen.getByTestId("three-d-self-position-section")).toBeTruthy();
    expect(within(screen.getByTestId("three-d-internalization-insights")).getAllByRole("article")).toHaveLength(6);
  });

  it("ThreeDToolsBenchmarkPage 영어 로케일에서 한글 누출 0건과 공개·SEO 계약을 검증한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/3d-benchmarks"]}>
        <ThreeDToolsBenchmarkPage localeOverride="en" />
      </MemoryRouter>,
    );

    const root = screen.getByTestId("three-d-tools-benchmark-page");
    expect(root.getAttribute("lang")).toBe("en");
    expect(HANGUL_RE.test(container.textContent ?? "")).toBe(false);
    expect(isPublicCreativeRoute("/about/technology/3d-benchmarks")).toBe(true);
    expect(resolveSeoRoutePolicy("/about/technology/3d-benchmarks").indexable).toBe(true);
  });
});
