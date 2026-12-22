// @vitest-environment jsdom
/// <reference types="node" />
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ECOSYSTEM_BENCHMARK_SITES,
  ECOSYSTEM_BENCHMARK_VERIFIED_AT,
  ECOSYSTEM_CATEGORIES,
  ECOSYSTEM_RADAR_AXES,
  ECOSYSTEM_STATUS_LABELS,
  EPISODE_PIPELINE_STAGES,
  P2P_GPU_COMPARISON_ENTRIES,
  PIPELINE_HEATMAP_ROWS,
  TOONSTUDIO_CURRENT_RADAR_SCORES,
  TOONSTUDIO_RADAR_SCORES,
  buildEcosystemRadarPolygon,
  buildEcosystemRadarRing,
  computeEcosystemRadarGeometry,
  deriveOfficialHostname,
  getSitesByCategory,
} from "./ecosystem-benchmark-data";
import { EcosystemBenchmarkVisualDeck, type EcosystemVisualTabId } from "./EcosystemBenchmarkVisualDeck";
import { EXCLUSIVE_ARCHITECTURE_LAYERS, EXCLUSIVE_CAPABILITY_ITEMS } from "./exclusive-capabilities-data";
import { ExclusiveCapabilitiesPage } from "./ExclusiveCapabilitiesPage";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
const SHOWCASE_DIR = path.join(REPO_ROOT, "apps/web/src/domains/showcase");
const HANGUL_RE = /[\uAC00-\uD7A3]/u;

const REQUIRED_OFFICIAL_HOSTNAMES = [
  "clipstudio.net",
  "procreate.com",
  "adobe.com",
  "escapemotions.com",
  "blender.org",
  "ibispaint.com",
  "creco.so",
  "tooning.io",
  "gentoon.ai",
  "acon3d.com",
  "gather.town",
  "zep.us",
  "sowork.com",
  "figma.com",
  "notion.so",
  "shapr3d.com",
  "sketchup.com",
  "meshy.ai",
  "spline.design",
  "crowd-render.com",
  "sheepit-renderfarm.com",
  "moonlight-stream.org",
  "parsec.app",
  "github.com",
] as const;

afterEach(() => {
  cleanup();
});

describe("생태계 24개 벤치마킹 사이트 데이터 정합성 · 도메인 순수성 · 기하 방어", () => {
  it("24개 사이트의 공식 HTTPS URL, 순수 hostname 도출, 실존 구현 코드 경로와 KO/EN 사실 정합성을 검증한다", () => {
    expect(ECOSYSTEM_BENCHMARK_VERIFIED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    expect(ECOSYSTEM_BENCHMARK_SITES).toHaveLength(24);
    expect(ECOSYSTEM_CATEGORIES).toHaveLength(6);
    expect(getSitesByCategory("drawing-desktop")).toHaveLength(6);
    expect(getSitesByCategory("webtoon-saas")).toHaveLength(4);
    expect(getSitesByCategory("virtual-office")).toHaveLength(5);
    expect(getSitesByCategory("spatial-3d-ai")).toHaveLength(4);
    expect(getSitesByCategory("p2p-remote-gpu")).toHaveLength(5);

    const ids = new Set<string>();
    const hostnames = new Set<string>();

    for (const entry of ECOSYSTEM_BENCHMARK_SITES) {
      expect(ids.has(entry.id), `duplicate id: ${entry.id}`).toBe(false);
      ids.add(entry.id);
      hostnames.add(entry.officialDomain);

      expect(entry.officialUrl).toMatch(/^https:\/\//u);
      expect(entry.officialDomain).toBe(deriveOfficialHostname(entry.officialUrl));
      expect(entry.officialDomain).not.toContain("/");
      expect(entry.evidencePath).toMatch(/\.(?:ts|tsx)$/u);
      expect(existsSync(path.join(REPO_ROOT, entry.evidencePath)), entry.evidencePath).toBe(true);
      expect(HANGUL_RE.test(entry.competitorStrength.en), entry.id).toBe(false);
      expect(HANGUL_RE.test(entry.webtoonGap.en), entry.id).toBe(false);
      expect(HANGUL_RE.test(entry.toonstudioResponse.en), entry.id).toBe(false);
    }

    for (const host of REQUIRED_OFFICIAL_HOSTNAMES) {
      expect(hostnames.has(host), `missing hostname: ${host}`).toBe(true);
    }

    // Blender EEVEE 정확성 & ACON3D 과장 제거 확인
    const blender = ECOSYSTEM_BENCHMARK_SITES.find((s) => s.id === "blender")!;
    expect(blender.competitorStrength.ko).toContain("EEVEE 실시간 래스터");
    expect(blender.competitorStrength.en).toContain("EEVEE real-time rasterizer");
    const acon = ECOSYSTEM_BENCHMARK_SITES.find((s) => s.id === "acon3d-snaptoon")!;
    expect(acon.competitorStrength.en).not.toContain("Largest");
  });

  it("4종 상태 분리, NaN/빈 축 기하 방어, Tailwind v4 reduced-motion 및 전 파일 라인 상한을 준수한다", () => {
    expect(Object.keys(ECOSYSTEM_STATUS_LABELS)).toEqual([
      "current",
      "in-progress",
      "competitor-strength",
      "target",
    ]);
    expect(computeEcosystemRadarGeometry(TOONSTUDIO_CURRENT_RADAR_SCORES, 240, 192, 114, 30, [])).toEqual([]);
    expect(buildEcosystemRadarRing(0.5, 240, 192, 114, 0)).toBe("");
    expect(buildEcosystemRadarRing(Number.NaN)).toBe("");

    const nanGuarded = computeEcosystemRadarGeometry({
      ...TOONSTUDIO_RADAR_SCORES,
      "local-p2p-gpu": Number.NaN,
    });
    expect(nanGuarded.every((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y))).toBe(true);
    expect(buildEcosystemRadarPolygon(nanGuarded).split(" ")).toHaveLength(6);
    expect(ECOSYSTEM_RADAR_AXES).toHaveLength(6);
    expect(EPISODE_PIPELINE_STAGES).toHaveLength(8);
    expect(PIPELINE_HEATMAP_ROWS).toHaveLength(4);
    expect(P2P_GPU_COMPARISON_ENTRIES).toHaveLength(5);

    const productionFiles = [
      ["ecosystem-benchmark-data.ts", 550],
      ["ecosystem-pipeline-and-gpu-data.ts", 650],
      ["EcosystemBenchmarkCharts.tsx", 600],
      ["EcosystemP2pGpuChart.tsx", 650],
      ["EcosystemSiteCompareBoard.tsx", 650],
      ["EcosystemBenchmarkVisualDeck.tsx", 450],
      ["ecosystem-benchmark-visuals.css", 300],
      ["exclusive-capabilities-data.ts", 650],
      ["ExclusiveCapabilitiesPage.tsx", 550],
    ] as const;

    for (const [fileName, limit] of productionFiles) {
      const source = readFileSync(path.join(SHOWCASE_DIR, fileName), "utf8");
      expect(source.split("\n").length, fileName).toBeLessThanOrEqual(limit);
      expect(source, fileName).not.toMatch(/운영비\s*0원/u);
      expect(source, fileName).not.toMatch(/from-purple|via-violet|blur-3xl|backdrop-blur|transition-all|motion-reduce:transform-none/u);
      expect(source, fileName).not.toMatch(/:\s*any\b/u);
    }
  });
});

describe("EcosystemBenchmarkVisualDeck — WAI-ARIA 키보드·포커스·SVG 접근성·4대 차트", () => {
  it("수정키 가드, ArrowUp/Down/Left/Right/Home/End, initialTab 클램프, 레이더 전환 시 포커스 복구를 검증한다", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology/benchmarks"]}>
        <EcosystemBenchmarkVisualDeck locale="ko" initialTab={"invalid-tab" as EcosystemVisualTabId} />
      </MemoryRouter>,
    );

    const tabRadar = screen.getByTestId("ecosystem-deck-tab-radar");
    const tabPipeline = screen.getByTestId("ecosystem-deck-tab-pipeline");
    const tabBoard = screen.getByTestId("ecosystem-deck-tab-site-board");

    // 잘못된 initialTab -> radar 안전 폴백
    expect(tabRadar.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("ecosystem-deck-panel-radar").hidden).toBe(false);

    // Alt+ArrowRight 수정키 조합은 탭 전환 금지
    tabRadar.focus();
    fireEvent.keyDown(tabRadar, { key: "ArrowRight", altKey: true });
    expect(tabRadar.getAttribute("aria-selected")).toBe("true");

    // ArrowDown 세로 이동 -> pipeline
    fireEvent.keyDown(tabRadar, { key: "ArrowDown" });
    expect(tabPipeline.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabPipeline);

    // End -> site-board 후 '레이더 중첩' 버튼 클릭 -> radar 탭으로 포커스 복구
    fireEvent.keyDown(tabPipeline, { key: "End" });
    expect(tabBoard.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByTestId("ecosystem-compare-in-radar-creco"));
    expect(tabRadar.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabRadar);
    expect(screen.getByTestId("ecosystem-deck-live-summary").textContent).toContain("CRECO (크레코)");
    expect(screen.getByTestId("ecosystem-deck-live-summary").getAttribute("role")).toBeNull();
    expect(screen.getByTestId("ecosystem-deck-live-summary").getAttribute("aria-live")).toBe("polite");
  });

  it("레이더 현재/확장 분리, WCAG 2.5.3 셀렉트 라벨, 히트맵 행/열 키보드 접근, 외부 링크 rel/새창 힌트를 검증한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/benchmarks"]}>
        <EcosystemBenchmarkVisualDeck locale="ko" />
      </MemoryRouter>,
    );

    // <dl> 내 <dt>가 <dd>보다 먼저 마크업됐는지 확인
    for (const dlItem of container.querySelectorAll("dl > div")) {
      expect(dlItem.firstElementChild?.tagName).toBe("DT");
    }

    // 6축 레이더 현재 구현 솔리드 + 확장 점선 분리 + select 중복 aria-label 제거 + koName aria-label
    const radarSvg = screen.getByTestId("ecosystem-radar-svg");
    expect(radarSvg.getAttribute("role")).toBe("img");
    expect(screen.getByTestId("ecosystem-radar-polygon-toonstudio")).toBeTruthy();
    expect(screen.getByTestId("ecosystem-radar-polygon-toonstudio-expanding")).toBeTruthy();
    expect(screen.getByTestId("ecosystem-radar-polygon-competitor")).toBeTruthy();
    expect(screen.getByTestId("ecosystem-radar-select").getAttribute("aria-label")).toBeNull();

    fireEvent.click(screen.getByTestId("ecosystem-radar-preset-creco"));
    expect(radarSvg.getAttribute("aria-label")).toContain("CRECO (크레코)");

    // 8단계 파이프라인 히트맵 행/열 키보드 버튼 + sr-only 요약
    fireEvent.click(screen.getByTestId("ecosystem-deck-tab-pipeline"));
    expect(screen.getByTestId("ecosystem-pipeline-svg").getAttribute("aria-describedby")).toBeTruthy();
    fireEvent.click(screen.getByTestId("pipeline-row-btn-csp-row"));
    fireEvent.click(screen.getByTestId("pipeline-stage-btn-review"));
    expect(screen.getByTestId("ecosystem-pipeline-inspector").textContent).toContain("단절·파일 왕복");

    // P2P 3축 SVG
    fireEvent.click(screen.getByTestId("ecosystem-deck-tab-p2p-gpu"));
    expect(screen.getByTestId("ecosystem-p2p-svg").getAttribute("role")).toBe("img");
    expect(screen.getByTestId("p2p-row-toonstudio-p2p")).toBeTruthy();

    // 24개 사이트 보드 외부 링크 rel + 새 창 힌트 + 교차 링크
    fireEvent.click(screen.getByTestId("ecosystem-deck-tab-site-board"));
    const reviewLink = screen.getByTestId("ecosystem-site-url-creco");
    expect(reviewLink.getAttribute("rel")).toBe("noopener noreferrer");
    expect(reviewLink.textContent).toContain("새 창에서 열림");
    expect(screen.getByTestId("ecosystem-link-infrastructure").getAttribute("href")).toBe("/about/technology/infrastructure");
    expect(screen.getByTestId("ecosystem-link-devices").getAttribute("href")).toBe("/devices");
    expect(screen.getByTestId("ecosystem-link-guides").getAttribute("href")).toBe("/about/technology/guides");
  });

  it("영어 로케일 한글 누출 0건 및 모든 버튼/링크 min-h-11을 검증한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/benchmarks"]}>
        <EcosystemBenchmarkVisualDeck locale="en" />
      </MemoryRouter>,
    );
    expect(HANGUL_RE.test(container.textContent ?? "")).toBe(false);
    for (const el of container.querySelectorAll("button, a[href]")) {
      expect(el.className, el.textContent ?? "control").toContain("min-h-11");
    }
  });
});

describe("ExclusiveCapabilitiesPage — 3상태 일관성 · 5계층 SVG 접근성 · 포커스 복구", () => {
  it("전 항목 실존 코드 경로, 5계층 3상태 SVG + sr-only, 필터 초기화 포커스 복구, lang 속성을 검증한다", () => {
    expect(EXCLUSIVE_ARCHITECTURE_LAYERS.some((l) => l.status === "current")).toBe(true);
    expect(EXCLUSIVE_ARCHITECTURE_LAYERS.some((l) => l.status === "in-progress")).toBe(true);
    expect(EXCLUSIVE_ARCHITECTURE_LAYERS.some((l) => l.status === "target")).toBe(true);

    for (const item of EXCLUSIVE_CAPABILITY_ITEMS) {
      expect(item.evidencePaths.length).toBeGreaterThan(0);
      for (const relPath of item.evidencePaths) {
        expect(existsSync(path.join(REPO_ROOT, relPath)), relPath).toBe(true);
      }
    }

    const { container, rerender } = render(
      <MemoryRouter initialEntries={["/about/technology/exclusive-capabilities"]}>
        <ExclusiveCapabilitiesPage localeOverride="ko" />
      </MemoryRouter>,
    );

    const pageRoot = screen.getByTestId("exclusive-capabilities-page");
    expect(pageRoot.getAttribute("lang")).toBe("ko");

    const archSvg = screen.getByTestId("exclusive-architecture-svg");
    const describedById = archSvg.getAttribute("aria-describedby");
    expect(describedById).toBeTruthy();
    expect(document.getElementById(describedById!)?.querySelectorAll("li")).toHaveLength(
      EXCLUSIVE_ARCHITECTURE_LAYERS.length,
    );

    // 빈 상태 진입 후 필터 초기화 클릭 시 첫 거르기 단추로 포커스 복구 + role=status 결과 수 알림
    const choose = (trigger: RegExp, item: string) => {
      fireEvent.keyDown(screen.getByRole("button", { name: trigger }), { key: "Enter" });
      fireEvent.click(screen.getByRole("menuitemcheckbox", { name: item }));
    };
    choose(/분야$/u, "분광 엔진·로컬 정본");
    choose(/구현 상태$/u, ECOSYSTEM_STATUS_LABELS.target.ko);
    expect(screen.getByTestId("exclusive-empty-state")).toBeTruthy();
    expect(screen.getByTestId("exclusive-result-status").textContent).toContain("0개");

    fireEvent.click(screen.getByTestId("exclusive-reset-filters"));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "모든 분야" }));
    expect(screen.getByTestId("exclusive-result-status").textContent).toContain(
      `${EXCLUSIVE_CAPABILITY_ITEMS.length}개`,
    );

    expect(screen.getByTestId("org-scale-3d-ecosystem-section")).toBeTruthy();
    fireEvent.click(screen.getByTestId("org-tier-tab-small-studio"));
    expect(screen.getByTestId("org-tier-panel-small-studio").textContent).toContain("조직 소유 세계관");

    for (const dlItem of container.querySelectorAll("dl > div")) {
      expect(dlItem.firstElementChild?.tagName).toBe("DT");
    }
    for (const el of container.querySelectorAll("button:not(.more-menu__trigger):not([class*='scene-']):not([class*='page-extras']), a[href]")) {
      expect(el.className, el.textContent ?? "control").toContain("min-h-11");
    }

    rerender(
      <MemoryRouter initialEntries={["/about/technology/exclusive-capabilities"]}>
        <ExclusiveCapabilitiesPage localeOverride="en" />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("exclusive-capabilities-page").getAttribute("lang")).toBe("en");
    expect(HANGUL_RE.test(container.textContent ?? "")).toBe(false);
    expect(within(container).getByTestId("exclusive-result-status").textContent).toContain("Showing");
  });
});
